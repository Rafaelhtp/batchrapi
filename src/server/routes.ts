import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router, type NextFunction, type Response } from 'express';
import type { ZodError } from 'zod';
import type { DB } from '../db/connection.ts';
import { refreshDemoDates, restoreDemoData } from '../db/seed.ts';
import { isStoragePermanent } from '../db/storage.ts';
import {
  createAuthMiddleware,
  hashPassword,
  loadUserById,
  endSession,
  startSession,
  verifyPassword,
  type AuthedRequest,
} from './auth.ts';
import { isDemoAccount } from '../lib/demo.ts';
import { unitCostFromPack } from '../lib/profit.ts';
import { changeBatchStatus } from './batchStatus.ts';
import { getBatchBreakEven } from './breakEven.ts';
import { AttemptLimiter, visitorAddress } from './rateLimit.ts';
import { renderSampleProof } from './sampleProof.ts';
import {
  addSampleOrders,
  countOrdersPaidAfter,
  getTrialStatus,
  isTrialStore,
  startTrial,
} from './trial.ts';
import {
  atomicCheckout,
  cancelOrderBySeller,
  closeEndedBatches,
  createWhatsAppOrder,
  DomainError,
  ensureClosingSoonNotifications,
  expireUnpaidOrders,
  generateShoppingList,
  getShoppingListGaps,
  getStoreSetup,
  recordPayment,
  submitPayment,
  verifyPayment,
  verifyPickupCode,
  startOfTodayWib,
  updateBatch,
} from './domain.ts';
import {
  changePasswordSchema,
  checkoutSchema,
  createBatchSchema,
  ingredientSchema,
  loginSchema,
  productSchema,
  registerSchema,
  stockOpnameSchema,
  storeUpdateSchema,
  submitPaymentSchema,
  updateBatchSchema,
  updateBatchStatusSchema,
  estimatedCostSchema,
  operatingCostsSchema,
  recordPaymentSchema,
  updateOrderStatusSchema,
  uploadImageSchema,
  verifyPaymentSchema,
  verifyPickupSchema,
  whatsappOrderSchema,
} from './validation.ts';

function slugify(value: string): string {
  const base = value
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return base || `toko-${crypto.randomBytes(3).toString('hex')}`;
}

function sendZodError(res: Response, error: ZodError) {
  const first = error.issues[0];
  res.status(400).json({
    error: first ? first.message : 'Isian tidak valid.',
    issues: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  });
}

function handleError(res: Response, err: unknown) {
  if (err instanceof DomainError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  console.error('[API Error]', err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server. Silakan coba lagi.' });
}

function isSafeMediaUrl(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('/uploads/') || url.startsWith('/src/assets/images/')) {
    return !url.includes('..');
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function validateImageMagicBytes(buf: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

const MINUTE = 60 * 1000;
// Penyimpanan di hosting 500 MB dan dipakai bersama database, jadi gambar tidak boleh menghabiskannya.
const MAX_UPLOADS_BYTES = 300 * 1024 * 1024;

function folderSize(dir: string): number {
  return fs.readdirSync(dir).reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);
}

function sendTooMany(res: Response, waitMs: number, message: string) {
  res.setHeader('Retry-After', Math.ceil(waitMs / 1000));
  res.status(429).json({ error: `${message} Coba lagi dalam ${Math.ceil(waitMs / MINUTE)} menit.` });
}

const PACK_UNIT_ERROR = 'Satuan kemasan tidak cocok dengan satuan stok. Contoh yang benar: beli per kg, stok dalam gram.';

/** `restoreDemo`: kembalikan toko contoh setiap hari. Dinyalakan di hosting saja, supaya data uji di laptop tidak hilang. */
export function createApiRouter(db: DB, uploadsDir: string, options: { restoreDemo?: boolean } = {}) {
  const router = Router();
  const { optionalAuth, requireAuth, requireAdmin } = createAuthMiddleware(db);

  // Login dihitung per alamat dan email, jadi orang iseng tidak bisa mengunci akun orang lain.
  const failedLogins = new AttemptLimiter(10, 15 * MINUTE);
  // Dapur coba dihitung per alamat; cukup longgar untuk satu ruangan yang memakai Wi-Fi yang sama.
  const newTrials = new AttemptLimiter(30, 60 * MINUTE);
  const newAccounts = new AttemptLimiter(20, 60 * MINUTE);
  const newUploads = new AttemptLimiter(40, 60 * MINUTE);

  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  // Rapikan data yang bergantung waktu sebelum melayani permintaan, jadi kuota dan status yang tampil selalu terbaru.
  // Tanggal data contoh digeser lebih dulu supaya PO contoh tidak ikut tertutup.
  router.use((_req, _res, next) => {
    try {
      if (options.restoreDemo) restoreDemoData(db);
      refreshDemoDates(db);
      expireUnpaidOrders(db);
      closeEndedBatches(db);
    } catch (err) {
      console.error('[Pembaruan berkala]', err);
    }
    next();
  });

  // ==================== HEALTH ====================
  router.get('/health', (_req, res) => {
    try {
      const row = db.prepare('SELECT 1 as ok').get() as { ok: number };
      const counts = db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM stores) as stores,
            (SELECT COUNT(*) FROM batches) as batches,
            (SELECT COUNT(*) FROM orders) as orders`,
        )
        .get() as { stores: number; batches: number; orders: number };
      res.json({
        status: row.ok === 1 ? 'ok' : 'degraded',
        database: 'connected',
        engine: 'sqlite-wal',
        permanentStorage: isStoragePermanent(),
        version: '1.0.0',
        counts,
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ status: 'error', database: 'disconnected', version: '1.0.0' });
    }
  });

  // ==================== AUTH ====================
  router.post('/auth/register', (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    const { email, password, name, phone, role, storeName, storeCity } = parsed.data;
    const normalizedEmail = email.toLowerCase();
    const address = visitorAddress(req);
    const waitMs = newAccounts.waitMs(address);
    if (waitMs > 0) {
      sendTooMany(res, waitMs, 'Terlalu banyak akun didaftarkan dari jaringan ini.');
      return;
    }

    try {
      const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
      if (exists) {
        res.status(409).json({ error: 'Email sudah terdaftar. Silakan masuk.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const passHash = hashPassword(password);

      const tx = db.transaction(() => {
        const userRes = db
          .prepare(
            `INSERT INTO users (email, password_hash, name, role, phone, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(normalizedEmail, passHash, name, role, phone, nowIso);
        const userId = Number(userRes.lastInsertRowid);

        if (role === 'admin') {
          const finalStoreName = storeName && storeName.trim().length >= 2 ? storeName.trim() : `Dapur ${name}`;
          let candidateSlug = slugify(finalStoreName);
          const slugExists = db.prepare('SELECT id FROM stores WHERE slug = ?').get(candidateSlug);
          if (slugExists) {
            candidateSlug = `${candidateSlug}-${crypto.randomBytes(2).toString('hex')}`;
          }
          db.prepare(
            `INSERT INTO stores (owner_id, name, slug, city, description, whatsapp, logo_url, dp_percentage, bank_info, created_at)
             VALUES (?, ?, ?, ?, '', ?, '', 50, '', ?)`,
          ).run(userId, finalStoreName, candidateSlug, storeCity ?? 'Bandung', phone, nowIso);
        }

        return userId;
      });

      const userId = tx.immediate();
      newAccounts.record(address);
      const user = loadUserById(db, userId)!;
      startSession(req, res, user);

      res.status(201).json({ user });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/auth/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    const normalizedEmail = parsed.data.email.toLowerCase();
    const attemptKey = `${visitorAddress(req)}|${normalizedEmail}`;
    const waitMs = failedLogins.waitMs(attemptKey);
    if (waitMs > 0) {
      sendTooMany(res, waitMs, 'Terlalu banyak percobaan masuk yang salah.');
      return;
    }
    try {
      const row = db
        .prepare('SELECT id, password_hash FROM users WHERE email = ?')
        .get(normalizedEmail) as { id: number; password_hash: string } | undefined;

      if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
        failedLogins.record(attemptKey);
        res.status(401).json({ error: 'Email atau kata sandi salah.' });
        return;
      }
      failedLogins.clear(attemptKey);

      const user = loadUserById(db, row.id)!;
      startSession(req, res, user);
      res.json({ user });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/auth/password', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    // Dapur coba tidak punya kata sandi, dan kata sandi akun contoh dipakai semua pengunjung.
    if (user.isTrial || isDemoAccount(user.email)) {
      res.status(403).json({ error: 'Kata sandi akun contoh tidak bisa diganti.' });
      return;
    }
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    const attemptKey = `${visitorAddress(req)}|${user.email}`;
    const waitMs = failedLogins.waitMs(attemptKey);
    if (waitMs > 0) {
      sendTooMany(res, waitMs, 'Terlalu banyak kata sandi yang salah.');
      return;
    }
    try {
      const currentHash = db.prepare('SELECT password_hash FROM users WHERE id = ?').pluck().get(user.id) as string;
      if (!verifyPassword(parsed.data.currentPassword, currentHash)) {
        failedLogins.record(attemptKey);
        res.status(400).json({ error: 'Kata sandi sekarang salah.' });
        return;
      }
      failedLogins.clear(attemptKey);
      db.prepare('UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?').run(
        hashPassword(parsed.data.newPassword),
        new Date().toISOString(),
        user.id,
      );
      startSession(req, res, user);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Dipanggil saat halaman dimuat; tamu mendapat user: null, bukan error.
  router.get('/auth/me', optionalAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.authUser ?? null });
  });

  router.post('/auth/logout', (req, res) => {
    endSession(req, res);
    res.json({ ok: true });
  });

  // ==================== MODE COBA ====================
  // Membuat dapur contoh milik pengunjung ini saja, lalu langsung masuk ke dalamnya.
  router.post('/trial/start', optionalAuth, (req: AuthedRequest, res) => {
    try {
      const current = req.authUser?.storeId ?? null;
      const ownTrialId = isTrialStore(db, current) ? current : null;
      // Mengulang dapur sendiri tidak menambah dapur baru, jadi tidak ikut dibatasi.
      if (!ownTrialId) {
        const waitMs = newTrials.waitMs(visitorAddress(req));
        if (waitMs > 0) {
          sendTooMany(res, waitMs, 'Terlalu banyak dapur contoh dibuat dari jaringan ini.');
          return;
        }
        newTrials.record(visitorAddress(req));
      }
      const ownerId = startTrial(db, ownTrialId);
      const user = loadUserById(db, ownerId)!;
      startSession(req, res, user);
      res.status(201).json({ user });
    } catch (err) {
      handleError(res, err);
    }
  });

  const requireTrial = (req: AuthedRequest, res: Response, next: NextFunction) => {
    requireAdmin(req, res, () => {
      if (!req.authUser!.isTrial) {
        res.status(403).json({ error: 'Hanya tersedia di mode coba.' });
        return;
      }
      next();
    });
  };

  router.get('/trial/status', requireTrial, (req: AuthedRequest, res) => {
    try {
      res.json({ status: getTrialStatus(db, req.authUser!.storeId!) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/trial/orders', requireTrial, (req: AuthedRequest, res) => {
    try {
      res.status(201).json(addSampleOrders(db, req.authUser!.storeId!));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Bukti transfer untuk pesanan contoh digambar saat dibuka, supaya tanggal dan nominalnya selalu cocok.
  router.get('/sample-proofs/:orderId/:type', requireAuth, (req: AuthedRequest, res) => {
    const svg = renderSampleProof(db, req.authUser!, Number(req.params.orderId), req.params.type);
    if (!svg) {
      res.status(404).json({ error: 'Bukti transfer tidak ditemukan.' });
      return;
    }
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(svg);
  });

  // ==================== SAFE IMAGE UPLOAD ====================
  router.post('/uploads', requireAuth, (req: AuthedRequest, res) => {
    const parsed = uploadImageSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    const address = visitorAddress(req);
    const waitMs = newUploads.waitMs(address);
    if (waitMs > 0) {
      sendTooMany(res, waitMs, 'Terlalu banyak gambar diunggah dari jaringan ini.');
      return;
    }

    try {
      const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(parsed.data.dataUrl);
      if (!match) {
        res.status(400).json({ error: 'Format file harus gambar PNG, JPG, atau WEBP.' });
        return;
      }

      const rawBuf = Buffer.from(match[2], 'base64');
      if (rawBuf.length > 4 * 1024 * 1024) {
        res.status(400).json({ error: 'Ukuran gambar maksimal 4 MB.' });
        return;
      }

      const detectedExt = validateImageMagicBytes(rawBuf);
      if (!detectedExt) {
        res.status(400).json({ error: 'Isi file bukan gambar PNG/JPG/WEBP yang valid.' });
        return;
      }

      const filename = `${crypto.randomUUID()}.${detectedExt}`;
      const targetPath = path.resolve(uploadsDir, filename);
      if (!targetPath.startsWith(path.resolve(uploadsDir) + path.sep)) {
        res.status(400).json({ error: 'Lokasi file tidak valid.' });
        return;
      }

      if (folderSize(uploadsDir) + rawBuf.length > MAX_UPLOADS_BYTES) {
        res.status(507).json({ error: 'Penyimpanan gambar sedang penuh. Hubungi pengelola TAKAR.' });
        return;
      }

      fs.writeFileSync(targetPath, rawBuf);
      newUploads.record(address);
      res.status(201).json({ url: `/uploads/${filename}` });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== PUBLIC STORES & BATCHES ====================
  router.get('/stores', (req, res) => {
    const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
    try {
      const stores = db
        .prepare(
          `SELECT s.id, s.name, s.slug, s.city, s.description, s.whatsapp, s.logo_url, s.dp_percentage,
                  (SELECT COUNT(*) FROM batches b WHERE b.store_id = s.id AND b.status = 'open') as open_batch_count,
                  (SELECT COUNT(*) FROM products p WHERE p.store_id = s.id AND p.is_active = 1) as product_count
           FROM stores s
           WHERE s.is_trial = 0
             AND (? = '' OR LOWER(s.city) = LOWER(?))
           ORDER BY open_batch_count DESC, s.name ASC`,
        )
        .all(city, city);
      res.json({ stores });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/stores/:slug', (req, res) => {
    try {
      const store = db
        .prepare(
          `SELECT id, name, slug, city, description, whatsapp, logo_url, dp_percentage, bank_info
           FROM stores WHERE slug = ?`,
        )
        .get(req.params.slug) as Record<string, unknown> | undefined;

      if (!store) {
        res.status(404).json({ error: 'Toko UMKM tidak ditemukan.' });
        return;
      }

      const batches = db
        .prepare(
          `SELECT b.id, b.name, b.open_at, b.close_at, b.pickup_start, b.pickup_end,
                  b.max_quota, b.booked_quota, b.dp_percentage, b.status, b.notes,
                  s.name as store_name, s.slug as store_slug, s.city as store_city
           FROM batches b
           JOIN stores s ON s.id = b.store_id
           WHERE b.store_id = ?
           ORDER BY CASE b.status WHEN 'open' THEN 1 WHEN 'closed' THEN 2 WHEN 'production' THEN 3 ELSE 4 END, b.close_at ASC`,
        )
        .all(store.id) as Array<Record<string, unknown>>;

      const batchesWithProducts = batches.map((b) => {
        const products = db
          .prepare(
            `SELECT bp.id, bp.product_id, bp.quota, bp.booked_qty,
                    COALESCE(bp.price_override, p.price) as effective_price,
                    p.name, p.unit, p.image_url
             FROM batch_products bp
             JOIN products p ON p.id = bp.product_id
             WHERE bp.batch_id = ?
             ORDER BY bp.id`,
          )
          .all(b.id);
        return { ...b, products };
      });

      const products = db
        .prepare(
          `SELECT id, name, description, unit, price, image_url
           FROM products WHERE store_id = ? AND is_active = 1 ORDER BY name ASC`,
        )
        .all(store.id);

      res.json({ store, batches: batchesWithProducts, products });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/batches', (req, res) => {
    const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    try {
      const batches = db
        .prepare(
          `SELECT b.id, b.store_id, b.name, b.open_at, b.close_at, b.pickup_start, b.pickup_end,
                  b.max_quota, b.booked_quota, b.dp_percentage, b.status, b.notes,
                  s.name as store_name, s.slug as store_slug, s.city as store_city, s.whatsapp as store_whatsapp
           FROM batches b
           JOIN stores s ON s.id = b.store_id
           WHERE s.is_trial = 0
             AND (? = '' OR LOWER(s.city) = LOWER(?))
             AND (? = '' OR b.status = ?)
             AND (? = '' OR LOWER(b.name) LIKE '%' || LOWER(?) || '%' OR LOWER(s.name) LIKE '%' || LOWER(?) || '%')
           ORDER BY CASE b.status WHEN 'open' THEN 1 WHEN 'closed' THEN 2 WHEN 'production' THEN 3 ELSE 4 END, b.close_at ASC`,
        )
        .all(city, city, status, status, search, search, search) as Array<Record<string, unknown>>;

      const enriched = batches.map((b) => {
        const products = db
          .prepare(
            `SELECT bp.id, bp.product_id, bp.quota, bp.booked_qty,
                    COALESCE(bp.price_override, p.price) as effective_price,
                    p.name, p.unit, p.image_url
             FROM batch_products bp
             JOIN products p ON p.id = bp.product_id
             WHERE bp.batch_id = ?
             ORDER BY bp.id`,
          )
          .all(b.id);
        return { ...b, products };
      });

      const cities = db
        .prepare('SELECT DISTINCT city FROM stores WHERE is_trial = 0 ORDER BY city ASC')
        .all() as Array<{ city: string }>;

      res.json({ batches: enriched, cities: cities.map((c) => c.city) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/batches/:id', (req, res) => {
    const batchId = Number(req.params.id);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      res.status(400).json({ error: 'Alamat PO tidak valid.' });
      return;
    }

    try {
      const batch = db
        .prepare(
          `SELECT b.id, b.store_id, b.name, b.open_at, b.close_at, b.pickup_start, b.pickup_end,
                  b.max_quota, b.booked_quota, b.dp_percentage, b.dp_deadline_hours, b.status, b.notes,
                  s.name as store_name, s.slug as store_slug, s.city as store_city,
                  s.whatsapp as store_whatsapp, s.bank_info as store_bank_info, s.description as store_description
           FROM batches b
           JOIN stores s ON s.id = b.store_id
           WHERE b.id = ?`,
        )
        .get(batchId);

      if (!batch) {
        res.status(404).json({ error: 'PO tidak ditemukan.' });
        return;
      }

      const products = db
        .prepare(
          `SELECT bp.id, bp.batch_id, bp.product_id, bp.price_override, bp.quota, bp.booked_qty,
                  COALESCE(bp.price_override, p.price) as effective_price,
                  p.name, p.description, p.unit, p.price as base_price, p.image_url
           FROM batch_products bp
           JOIN products p ON p.id = bp.product_id
           WHERE bp.batch_id = ?
           ORDER BY bp.id ASC`,
        )
        .all(batchId);

      const pickupSlots = db
        .prepare(
          `SELECT id, batch_id, start_time, end_time, capacity, booked_count
           FROM pickup_slots
           WHERE batch_id = ?
           ORDER BY start_time ASC`,
        )
        .all(batchId);

      res.json({ batch, products, pickupSlots });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== BUYER CHECKOUT & ORDERS ====================
  router.post('/checkout', requireAuth, (req: AuthedRequest, res) => {
    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    if (parsed.data.proofUrl && !isSafeMediaUrl(parsed.data.proofUrl)) {
      res.status(400).json({ error: 'URL bukti transfer tidak valid.' });
      return;
    }

    try {
      const result = atomicCheckout(db, req.authUser!.id, parsed.data);
      res.status(result.replayed ? 200 : 201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/orders', requireAuth, (req: AuthedRequest, res) => {
    try {
      const orders = db
        .prepare(
          `SELECT o.id, o.batch_id, o.code, o.status, o.payment_mode,
                  o.total_amount, o.dp_amount, o.paid_amount,
                  o.pickup_slot_id, o.pickup_code, o.buyer_note, o.payment_due_at, o.created_at,
                  b.name as batch_name, b.close_at as batch_close_at, b.pickup_start, b.pickup_end,
                  s.name as store_name, s.slug as store_slug, s.whatsapp as store_whatsapp, s.bank_info as store_bank_info,
                  ps.start_time as slot_start, ps.end_time as slot_end
           FROM orders o
           JOIN batches b ON b.id = o.batch_id
           JOIN stores s ON s.id = b.store_id
           JOIN pickup_slots ps ON ps.id = o.pickup_slot_id
           WHERE o.buyer_id = ? AND o.source = 'app'
           ORDER BY o.created_at DESC`,
        )
        .all(req.authUser!.id) as Array<Record<string, unknown>>;

      const enriched = orders.map((o) => {
        const items = db
          .prepare(
            `SELECT oi.id, oi.qty, oi.unit_price, oi.subtotal, p.name as product_name, p.unit, p.image_url
             FROM order_items oi
             JOIN batch_products bp ON bp.id = oi.batch_product_id
             JOIN products p ON p.id = bp.product_id
             WHERE oi.order_id = ?`,
          )
          .all(o.id);
        const payments = db
          .prepare(
            `SELECT id, type, amount, proof_url, status, verified_at, note, created_at
             FROM payments WHERE order_id = ? ORDER BY created_at DESC`,
          )
          .all(o.id);
        return { ...o, items, payments };
      });

      res.json({ orders: enriched });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/orders/:id', requireAuth, (req: AuthedRequest, res) => {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'ID pesanan tidak valid.' });
      return;
    }

    try {
      const order = db
        .prepare(
          `SELECT o.id, o.batch_id, o.buyer_id, o.code, o.status, o.payment_mode,
                  o.total_amount, o.dp_amount, o.paid_amount,
                  o.pickup_slot_id, o.pickup_code, o.buyer_note, o.source, o.payment_due_at, o.created_at,
                  COALESCE(o.customer_name, u.name) as buyer_name, COALESCE(o.customer_phone, u.phone) as buyer_phone,
                  CASE o.source WHEN 'app' THEN u.email END as buyer_email,
                  b.name as batch_name, b.close_at as batch_close_at, b.pickup_start, b.pickup_end,
                  s.id as store_id, s.owner_id as store_owner_id, s.name as store_name, s.slug as store_slug,
                  s.whatsapp as store_whatsapp, s.bank_info as store_bank_info, s.city as store_city,
                  ps.start_time as slot_start, ps.end_time as slot_end
           FROM orders o
           JOIN users u ON u.id = o.buyer_id
           JOIN batches b ON b.id = o.batch_id
           JOIN stores s ON s.id = b.store_id
           JOIN pickup_slots ps ON ps.id = o.pickup_slot_id
           WHERE o.id = ?`,
        )
        .get(orderId) as
        | (Record<string, unknown> & { buyer_id: number; store_owner_id: number })
        | undefined;

      if (!order) {
        res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
        return;
      }

      // RBAC: buyer can view own order; store admin can view store's order
      if (order.buyer_id !== req.authUser!.id && order.store_owner_id !== req.authUser!.id) {
        res.status(403).json({ error: 'Anda tidak memiliki akses ke pesanan ini.' });
        return;
      }

      const items = db
        .prepare(
          `SELECT oi.id, oi.qty, oi.unit_price, oi.subtotal, p.name as product_name, p.unit, p.image_url
           FROM order_items oi
           JOIN batch_products bp ON bp.id = oi.batch_product_id
           JOIN products p ON p.id = bp.product_id
           WHERE oi.order_id = ?`,
        )
        .all(orderId);

      const payments = db
        .prepare(
          `SELECT p.id, p.type, p.amount, p.proof_url, p.status, p.verified_at, p.note, p.created_at,
                  v.name as verified_by_name
           FROM payments p
           LEFT JOIN users v ON v.id = p.verified_by
           WHERE p.order_id = ?
           ORDER BY p.created_at DESC`,
        )
        .all(orderId);

      res.json({ order, items, payments });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/orders/:id/payments', requireAuth, (req: AuthedRequest, res) => {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'ID pesanan tidak valid.' });
      return;
    }

    const parsed = submitPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    if (!isSafeMediaUrl(parsed.data.proofUrl)) {
      res.status(400).json({ error: 'URL bukti transfer tidak valid.' });
      return;
    }

    try {
      const payment = submitPayment(db, req.authUser!.id, orderId, parsed.data);
      res.status(201).json({ payment });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== NOTIFICATIONS ====================
  router.get('/notifications', requireAuth, (req: AuthedRequest, res) => {
    try {
      ensureClosingSoonNotifications(db, req.authUser!.id);
      const notifications = db
        .prepare(
          `SELECT id, type, title, message, link, is_read, created_at
           FROM notifications
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT 30`,
        )
        .all(req.authUser!.id);
      res.json({ notifications });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
    try {
      db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.authUser!.id);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== ADMIN ROUTES ====================
  router.get('/admin/store', requireAdmin, (req: AuthedRequest, res) => {
    try {
      const store = db.prepare('SELECT * FROM stores WHERE owner_id = ?').get(req.authUser!.id);
      res.json({ store });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.put('/admin/store', requireAdmin, (req: AuthedRequest, res) => {
    // Kata sandi akun contoh diketahui semua orang, jadi rekening dan nama tokonya tidak boleh diganti.
    if (isDemoAccount(req.authUser!.email)) {
      res.status(403).json({ error: 'Profil toko contoh tidak bisa diubah. Daftarkan toko sendiri untuk mengisinya.' });
      return;
    }
    const parsed = storeUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    if (parsed.data.logoUrl && !isSafeMediaUrl(parsed.data.logoUrl)) {
      res.status(400).json({ error: 'URL logo tidak valid.' });
      return;
    }
    try {
      db.prepare(
        `UPDATE stores
         SET name = ?, city = ?, description = ?, whatsapp = ?, logo_url = ?, dp_percentage = ?, bank_info = ?
         WHERE owner_id = ?`,
      ).run(
        parsed.data.name,
        parsed.data.city,
        parsed.data.description,
        parsed.data.whatsapp,
        parsed.data.logoUrl ?? '',
        parsed.data.dpPercentage,
        parsed.data.bankInfo,
        req.authUser!.id,
      );
      const store = db.prepare('SELECT * FROM stores WHERE owner_id = ?').get(req.authUser!.id);
      res.json({ store });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/admin/dashboard', requireAdmin, (req: AuthedRequest, res) => {
    const storeId = req.authUser!.storeId;
    if (!storeId) {
      res.status(404).json({ error: 'Toko UMKM belum dibuat.' });
      return;
    }

    try {
      const summary = db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM orders o JOIN batches b ON b.id = o.batch_id WHERE b.store_id = ? AND o.created_at >= ? AND o.status != 'cancelled') as orders_today,
            (SELECT COALESCE(SUM(o.paid_amount), 0) FROM orders o JOIN batches b ON b.id = o.batch_id WHERE b.store_id = ? AND o.status != 'cancelled') as total_revenue,
            (SELECT COALESCE(SUM(booked_quota), 0) FROM batches WHERE store_id = ? AND status IN ('open', 'closed', 'production')) as quota_used,
            (SELECT COALESCE(SUM(max_quota), 0) FROM batches WHERE store_id = ? AND status IN ('open', 'closed', 'production')) as quota_total,
            (SELECT COUNT(*) FROM payments p JOIN orders o ON o.id = p.order_id JOIN batches b ON b.id = o.batch_id WHERE b.store_id = ? AND p.status = 'pending') as pending_payments,
            (SELECT COUNT(*) FROM shopping_lists sl JOIN batches b ON b.id = sl.batch_id WHERE b.store_id = ?) as shopping_lists_count`,
        )
        .get(storeId, startOfTodayWib(), storeId, storeId, storeId, storeId, storeId);

      const activeShoppingList = db
        .prepare(
          `SELECT sl.id, sl.batch_id, sl.generated_at, sl.total_estimated_cost, b.name as batch_name,
                  (SELECT COUNT(*) FROM shopping_list_items sli WHERE sli.shopping_list_id = sl.id AND sli.to_buy_qty > 0) as deficit_count
           FROM shopping_lists sl
           JOIN batches b ON b.id = sl.batch_id
           WHERE b.store_id = ?
           ORDER BY sl.generated_at DESC
           LIMIT 1`,
        )
        .get(storeId);

      const recentOrders = db
        .prepare(
          `SELECT o.id, o.code, o.status, o.payment_mode, o.total_amount, o.paid_amount, o.pickup_code, o.source, o.created_at,
                  EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status = 'pending') as has_pending_proof,
                  COALESCE(o.customer_name, u.name) as buyer_name, COALESCE(o.customer_phone, u.phone) as buyer_phone,
                  b.id as batch_id, b.name as batch_name,
                  ps.start_time as slot_start, ps.end_time as slot_end
           FROM orders o
           JOIN users u ON u.id = o.buyer_id
           JOIN batches b ON b.id = o.batch_id
           JOIN pickup_slots ps ON ps.id = o.pickup_slot_id
           WHERE b.store_id = ?
           ORDER BY o.created_at DESC
           LIMIT 50`,
        )
        .all(storeId);

      res.json({
        summary,
        activeShoppingList: activeShoppingList ?? null,
        orders: recentOrders,
        setup: getStoreSetup(db, storeId),
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== ADMIN INGREDIENTS ====================
  router.get('/admin/ingredients', requireAdmin, (req: AuthedRequest, res) => {
    try {
      const ingredients = db
        .prepare(
          `SELECT id, store_id, name, unit, current_stock, unit_cost, pack_qty, pack_unit, pack_price, created_at
           FROM ingredients
           WHERE store_id = ?
           ORDER BY name ASC`,
        )
        .all(req.authUser!.storeId);
      res.json({ ingredients });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/admin/ingredients', requireAdmin, (req: AuthedRequest, res) => {
    const parsed = ingredientSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    const unitCost = unitCostFromPack(parsed.data.pack, parsed.data.unit);
    if (unitCost === null) {
      res.status(400).json({ error: PACK_UNIT_ERROR });
      return;
    }
    try {
      const r = db
        .prepare(
          `INSERT INTO ingredients (store_id, name, unit, current_stock, unit_cost, pack_qty, pack_unit, pack_price, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          req.authUser!.storeId,
          parsed.data.name,
          parsed.data.unit,
          parsed.data.currentStock,
          unitCost,
          parsed.data.pack.qty,
          parsed.data.pack.unit,
          parsed.data.pack.price,
          new Date().toISOString(),
        );
      const ingredient = db.prepare('SELECT * FROM ingredients WHERE id = ?').get(r.lastInsertRowid);
      res.status(201).json({ ingredient });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.put('/admin/ingredients/:id', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const parsed = ingredientSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    const unitCost = unitCostFromPack(parsed.data.pack, parsed.data.unit);
    if (unitCost === null) {
      res.status(400).json({ error: PACK_UNIT_ERROR });
      return;
    }
    try {
      const upd = db
        .prepare(
          `UPDATE ingredients
           SET name = ?, unit = ?, current_stock = ?, unit_cost = ?, pack_qty = ?, pack_unit = ?, pack_price = ?
           WHERE id = ? AND store_id = ?`,
        )
        .run(
          parsed.data.name,
          parsed.data.unit,
          parsed.data.currentStock,
          unitCost,
          parsed.data.pack.qty,
          parsed.data.pack.unit,
          parsed.data.pack.price,
          id,
          req.authUser!.storeId,
        );
      if (upd.changes === 0) {
        res.status(404).json({ error: 'Bahan baku tidak ditemukan.' });
        return;
      }
      const ingredient = db.prepare('SELECT * FROM ingredients WHERE id = ?').get(id);
      res.json({ ingredient });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.delete('/admin/ingredients/:id', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    try {
      if (!db.prepare('SELECT 1 FROM ingredients WHERE id = ? AND store_id = ?').get(id, req.authUser!.storeId)) {
        res.status(404).json({ error: 'Bahan baku tidak ditemukan.' });
        return;
      }
      const used = db.prepare('SELECT id FROM recipe_ingredients WHERE ingredient_id = ? LIMIT 1').get(id);
      if (used) {
        res.status(409).json({ error: 'Bahan baku sedang dipakai di resep produk. Hapus dari resep terlebih dahulu.' });
        return;
      }
      const listedIn = db
        .prepare(
          `SELECT b.name FROM shopping_list_items sli
           JOIN shopping_lists sl ON sl.id = sli.shopping_list_id JOIN batches b ON b.id = sl.batch_id
           WHERE sli.ingredient_id = ? ORDER BY sl.id DESC LIMIT 1`,
        )
        .pluck()
        .get(id);
      if (listedIn) {
        res.status(409).json({ error: `Bahan ini tercatat di daftar belanja "${listedIn}", jadi disimpan sebagai riwayat dan tidak bisa dihapus.` });
        return;
      }
      db.prepare('DELETE FROM ingredients WHERE id = ?').run(id);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/admin/ingredients/stock-opname', requireAdmin, (req: AuthedRequest, res) => {
    const parsed = stockOpnameSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    try {
      const tx = db.transaction(() => {
        const stmt = db.prepare('UPDATE ingredients SET current_stock = ? WHERE id = ? AND store_id = ?');
        let updated = 0;
        for (const adj of parsed.data.adjustments) {
          const r = stmt.run(adj.currentStock, adj.ingredientId, req.authUser!.storeId);
          updated += r.changes;
        }
        return updated;
      });
      const updatedCount = tx.immediate();
      res.json({ updatedCount });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== ADMIN PRODUCTS & RECIPES (BoM) ====================
  router.get('/admin/products', requireAdmin, (req: AuthedRequest, res) => {
    try {
      const products = db
        .prepare(
          `SELECT id, store_id, name, description, unit, price, image_url, is_active, estimated_cost, created_at
           FROM products
           WHERE store_id = ?
           ORDER BY created_at DESC`,
        )
        .all(req.authUser!.storeId) as Array<Record<string, unknown>>;

      const enriched = products.map((p) => {
        const recipe = db
          .prepare('SELECT id, product_id, yield_qty, yield_unit, notes FROM recipes WHERE product_id = ?')
          .get(p.id) as { id: number; product_id: number; yield_qty: number; yield_unit: string; notes: string } | undefined;

        const ingredients = recipe
          ? db
              .prepare(
                `SELECT ri.id, ri.ingredient_id, ri.qty, ri.unit, ing.name as ingredient_name, ing.unit_cost, ing.unit as stock_unit
                 FROM recipe_ingredients ri
                 JOIN ingredients ing ON ing.id = ri.ingredient_id
                 WHERE ri.recipe_id = ?`,
              )
              .all(recipe.id)
          : [];

        return {
          ...p,
          is_active: Boolean(p.is_active),
          recipe: recipe ? { ...recipe, ingredients } : null,
        };
      });

      res.json({ products: enriched });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/admin/products', requireAdmin, (req: AuthedRequest, res) => {
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    if (parsed.data.imageUrl && !isSafeMediaUrl(parsed.data.imageUrl)) {
      res.status(400).json({ error: 'URL foto produk tidak valid.' });
      return;
    }

    try {
      const storeId = req.authUser!.storeId!;
      const tx = db.transaction(() => {
        const pRes = db
          .prepare(
            `INSERT INTO products (store_id, name, description, unit, price, image_url, is_active, estimated_cost, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            storeId,
            parsed.data.name,
            parsed.data.description,
            parsed.data.unit,
            parsed.data.price,
            parsed.data.imageUrl ?? '',
            parsed.data.isActive ? 1 : 0,
            parsed.data.estimatedCost ?? null,
            new Date().toISOString(),
          );
        const productId = Number(pRes.lastInsertRowid);

        if (parsed.data.recipe) {
          const rRes = db
            .prepare(`INSERT INTO recipes (product_id, yield_qty, yield_unit, notes) VALUES (?, ?, ?, ?)`)
            .run(
              productId,
              parsed.data.recipe.yieldQty,
              parsed.data.recipe.yieldUnit,
              parsed.data.recipe.notes ?? '',
            );
          const recipeId = Number(rRes.lastInsertRowid);
          const insertRi = db.prepare(
            `INSERT INTO recipe_ingredients (recipe_id, ingredient_id, qty, unit) VALUES (?, ?, ?, ?)`,
          );
          for (const ri of parsed.data.recipe.ingredients) {
            const ing = db
              .prepare('SELECT id FROM ingredients WHERE id = ? AND store_id = ?')
              .get(ri.ingredientId, storeId);
            if (!ing) {
              throw new DomainError('Bahan baku pada resep bukan milik toko Anda.', 400);
            }
            insertRi.run(recipeId, ri.ingredientId, ri.qty, ri.unit);
          }
        }
        return productId;
      });

      const productId = tx.immediate();
      res.status(201).json({ id: productId });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.put('/admin/products/:id', requireAdmin, (req: AuthedRequest, res) => {
    const productId = Number(req.params.id);
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    if (parsed.data.imageUrl && !isSafeMediaUrl(parsed.data.imageUrl)) {
      res.status(400).json({ error: 'URL foto produk tidak valid.' });
      return;
    }

    try {
      const storeId = req.authUser!.storeId!;
      const tx = db.transaction(() => {
        const upd = db
          .prepare(
            `UPDATE products
             SET name = ?, description = ?, unit = ?, price = ?, image_url = ?, is_active = ?
             WHERE id = ? AND store_id = ?`,
          )
          .run(
            parsed.data.name,
            parsed.data.description,
            parsed.data.unit,
            parsed.data.price,
            parsed.data.imageUrl ?? '',
            parsed.data.isActive ? 1 : 0,
            productId,
            storeId,
          );
        if (upd.changes === 0) {
          throw new DomainError('Produk tidak ditemukan.', 404);
        }

        // undefined = tidak diubah, null = dikosongkan
        if (parsed.data.estimatedCost !== undefined) {
          db.prepare('UPDATE products SET estimated_cost = ? WHERE id = ?').run(parsed.data.estimatedCost, productId);
        }
        if (parsed.data.recipe === null) {
          db.prepare('DELETE FROM recipes WHERE product_id = ?').run(productId);
        }

        if (parsed.data.recipe) {
          const existingRec = db.prepare('SELECT id FROM recipes WHERE product_id = ?').get(productId) as
            | { id: number }
            | undefined;
          let recipeId: number;
          if (existingRec) {
            recipeId = existingRec.id;
            db.prepare('UPDATE recipes SET yield_qty = ?, yield_unit = ?, notes = ? WHERE id = ?').run(
              parsed.data.recipe.yieldQty,
              parsed.data.recipe.yieldUnit,
              parsed.data.recipe.notes ?? '',
              recipeId,
            );
            db.prepare('DELETE FROM recipe_ingredients WHERE recipe_id = ?').run(recipeId);
          } else {
            const rRes = db
              .prepare('INSERT INTO recipes (product_id, yield_qty, yield_unit, notes) VALUES (?, ?, ?, ?)')
              .run(
                productId,
                parsed.data.recipe.yieldQty,
                parsed.data.recipe.yieldUnit,
                parsed.data.recipe.notes ?? '',
              );
            recipeId = Number(rRes.lastInsertRowid);
          }

          const insertRi = db.prepare(
            'INSERT INTO recipe_ingredients (recipe_id, ingredient_id, qty, unit) VALUES (?, ?, ?, ?)',
          );
          for (const ri of parsed.data.recipe.ingredients) {
            const ing = db
              .prepare('SELECT id FROM ingredients WHERE id = ? AND store_id = ?')
              .get(ri.ingredientId, storeId);
            if (!ing) {
              throw new DomainError('Bahan baku pada resep bukan milik toko Anda.', 400);
            }
            insertRi.run(recipeId, ri.ingredientId, ri.qty, ri.unit);
          }
        }
      });

      tx.immediate();
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Mode cepat: isi perkiraan modal langsung dari form buat PO
  router.patch('/admin/products/:id/estimated-cost', requireAdmin, (req: AuthedRequest, res) => {
    const parsed = estimatedCostSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    try {
      const upd = db
        .prepare('UPDATE products SET estimated_cost = ? WHERE id = ? AND store_id = ?')
        .run(parsed.data.estimatedCost, Number(req.params.id), req.authUser!.storeId);
      if (upd.changes === 0) {
        res.status(404).json({ error: 'Produk tidak ditemukan.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.delete('/admin/products/:id', requireAdmin, (req: AuthedRequest, res) => {
    const productId = Number(req.params.id);
    try {
      const used = db.prepare('SELECT id FROM batch_products WHERE product_id = ? LIMIT 1').get(productId);
      if (used) {
        db.prepare('UPDATE products SET is_active = 0 WHERE id = ? AND store_id = ?').run(
          productId,
          req.authUser!.storeId,
        );
        res.json({ ok: true, archived: true });
        return;
      }
      db.prepare('DELETE FROM products WHERE id = ? AND store_id = ?').run(productId, req.authUser!.storeId);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== ADMIN BATCHES & SHOPPING LIST ====================
  router.get('/admin/batches', requireAdmin, (req: AuthedRequest, res) => {
    try {
      const batches = db
        .prepare(
          `SELECT b.*,
                  (SELECT COUNT(*) FROM orders o WHERE o.batch_id = b.id AND o.status != 'cancelled') as order_count,
                  (SELECT COALESCE(SUM(o.paid_amount), 0) FROM orders o WHERE o.batch_id = b.id AND o.status != 'cancelled') as revenue,
                  (SELECT COUNT(*) FROM shopping_lists sl WHERE sl.batch_id = b.id) as shopping_list_count
           FROM batches b
           WHERE b.store_id = ?
           ORDER BY b.created_at DESC`,
        )
        .all(req.authUser!.storeId);
      res.json({ batches, setup: getStoreSetup(db, req.authUser!.storeId!) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/admin/batches', requireAdmin, (req: AuthedRequest, res) => {
    const parsed = createBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    const d = parsed.data;
    if (Date.parse(d.closeAt) <= Date.parse(d.openAt)) {
      res.status(400).json({ error: 'Waktu tutup PO harus setelah waktu buka PO.' });
      return;
    }
    if (Date.parse(d.closeAt) > Date.parse(d.pickupStart)) {
      res.status(400).json({ error: 'PO harus ditutup sebelum jam ambil dimulai.' });
      return;
    }
    if (Date.parse(d.pickupEnd) <= Date.parse(d.pickupStart)) {
      res.status(400).json({ error: 'Waktu selesai pengambilan harus setelah waktu mulainya.' });
      return;
    }
    if (Date.parse(d.closeAt) <= Date.now()) {
      res.status(400).json({ error: 'Waktu tutup PO sudah lewat, jadi tidak ada yang bisa memesan. Pilih waktu yang akan datang.' });
      return;
    }
    for (const [i, slot] of d.pickupSlots.entries()) {
      const [start, end] = [Date.parse(slot.startTime), Date.parse(slot.endTime)];
      if (end <= start) {
        res.status(400).json({ error: `Jam ambil ke-${i + 1} terbalik: jam selesainya harus setelah jam mulainya.` });
        return;
      }
      if (start < Date.parse(d.pickupStart) || end > Date.parse(d.pickupEnd)) {
        res.status(400).json({ error: `Jam ambil ke-${i + 1} berada di luar waktu pengambilan PO.` });
        return;
      }
    }

    try {
      const storeId = req.authUser!.storeId!;
      if (!getStoreSetup(db, storeId).hasBankInfo) {
        res.status(409).json({ error: 'Isi rekening toko dulu, supaya pembeli tahu harus transfer ke mana.' });
        return;
      }
      const tx = db.transaction(() => {
        const bRes = db
          .prepare(
            `INSERT INTO batches (
              store_id, name, open_at, close_at, pickup_start, pickup_end,
              max_quota, booked_quota, dp_percentage, status, notes,
              cost_utilities, cost_labor, cost_other, dp_deadline_hours, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'open', ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            storeId,
            d.name,
            d.openAt,
            d.closeAt,
            d.pickupStart,
            d.pickupEnd,
            d.maxQuota,
            d.dpPercentage,
            d.notes ?? '',
            d.costs.utilities,
            d.costs.labor,
            d.costs.other,
            d.dpDeadlineHours,
            new Date().toISOString(),
          );
        const batchId = Number(bRes.lastInsertRowid);

        const insertBp = db.prepare(
          `INSERT INTO batch_products (batch_id, product_id, price_override, quota, booked_qty)
           VALUES (?, ?, ?, ?, 0)`,
        );
        for (const prod of d.products) {
          const owned = db
            .prepare('SELECT price FROM products WHERE id = ? AND store_id = ?')
            .get(prod.productId, storeId) as { price: number } | undefined;
          if (!owned) {
            throw new DomainError('Produk yang dipilih bukan milik toko Anda.', 400);
          }
          // Harga disalin ke PO, supaya mengubah harga produk hanya berlaku untuk PO berikutnya.
          insertBp.run(batchId, prod.productId, prod.priceOverride ?? owned.price, prod.quota);
        }

        const insertSlot = db.prepare(
          `INSERT INTO pickup_slots (batch_id, start_time, end_time, capacity, booked_count)
           VALUES (?, ?, ?, ?, 0)`,
        );
        for (const slot of d.pickupSlots) {
          insertSlot.run(batchId, slot.startTime, slot.endTime, slot.capacity);
        }

        return batchId;
      });

      const batchId = tx.immediate();
      res.status(201).json({ id: batchId });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/admin/batches/:id', requireAdmin, (req: AuthedRequest, res) => {
    const batchId = Number(req.params.id);
    try {
      const batch = db
        .prepare('SELECT * FROM batches WHERE id = ? AND store_id = ?')
        .get(batchId, req.authUser!.storeId);
      if (!batch) {
        res.status(404).json({ error: 'PO tidak ditemukan.' });
        return;
      }

      const products = db
        .prepare(
          `SELECT bp.*, COALESCE(bp.price_override, p.price) as effective_price,
                  p.name, p.unit, p.image_url,
                  (SELECT COUNT(*) FROM recipes r WHERE r.product_id = p.id) as has_recipe
           FROM batch_products bp
           JOIN products p ON p.id = bp.product_id
           WHERE bp.batch_id = ?`,
        )
        .all(batchId);

      const pickupSlots = db
        .prepare('SELECT * FROM pickup_slots WHERE batch_id = ? ORDER BY start_time ASC')
        .all(batchId);

      const orders = db
        .prepare(
          `SELECT o.*, COALESCE(o.customer_name, u.name) as buyer_name, COALESCE(o.customer_phone, u.phone) as buyer_phone,
                  EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status = 'pending') as has_pending_proof,
                  ps.start_time as slot_start, ps.end_time as slot_end
           FROM orders o
           JOIN users u ON u.id = o.buyer_id
           JOIN pickup_slots ps ON ps.id = o.pickup_slot_id
           WHERE o.batch_id = ?
           ORDER BY o.created_at DESC`,
        )
        .all(batchId);

      const latestShoppingList = db
        .prepare('SELECT * FROM shopping_lists WHERE batch_id = ? ORDER BY generated_at DESC LIMIT 1')
        .get(batchId);

      res.json({
        batch,
        products,
        pickupSlots,
        orders,
        latestShoppingList: latestShoppingList ?? null,
        breakEven: getBatchBreakEven(db, batchId),
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.put('/admin/batches/:id', requireAdmin, (req: AuthedRequest, res) => {
    const batchId = Number(req.params.id);
    const parsed = updateBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    try {
      updateBatch(db, req.authUser!.storeId!, batchId, parsed.data);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/admin/batches/:id/status', requireAdmin, (req: AuthedRequest, res) => {
    const batchId = Number(req.params.id);
    const parsed = updateBatchStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    try {
      changeBatchStatus(db, req.authUser!.storeId!, batchId, parsed.data.status);
      res.json({ ok: true, status: parsed.data.status });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/admin/batches/:id/costs', requireAdmin, (req: AuthedRequest, res) => {
    const batchId = Number(req.params.id);
    const parsed = operatingCostsSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    try {
      const upd = db
        .prepare('UPDATE batches SET cost_utilities = ?, cost_labor = ?, cost_other = ? WHERE id = ? AND store_id = ?')
        .run(parsed.data.utilities, parsed.data.labor, parsed.data.other, batchId, req.authUser!.storeId);
      if (upd.changes === 0) {
        res.status(404).json({ error: 'PO tidak ditemukan.' });
        return;
      }
      res.json({ breakEven: getBatchBreakEven(db, batchId) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/admin/batches/:id/shopping-list', requireAdmin, (req: AuthedRequest, res) => {
    const batchId = Number(req.params.id);
    try {
      const snapshot = generateShoppingList(db, req.authUser!.id, batchId);
      res.status(201).json({ shoppingList: snapshot });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/admin/batches/:id/shopping-list', requireAdmin, (req: AuthedRequest, res) => {
    const batchId = Number(req.params.id);
    try {
      const batch = db
        .prepare('SELECT id, name, status, close_at, pickup_start FROM batches WHERE id = ? AND store_id = ?')
        .get(batchId, req.authUser!.storeId);
      if (!batch) {
        res.status(404).json({ error: 'PO tidak ditemukan.' });
        return;
      }

      const lists = db
        .prepare('SELECT * FROM shopping_lists WHERE batch_id = ? ORDER BY generated_at DESC')
        .all(batchId) as Array<{ id: number; batch_id: number; generated_at: string; total_estimated_cost: number }>;

      const latest = lists[0] ?? null;
      const items = latest
        ? db
            .prepare(
              `SELECT sli.id, sli.ingredient_id, sli.required_qty, sli.stock_qty, sli.reserved_qty, sli.to_buy_qty, sli.estimated_cost,
                      ing.name as ingredient_name, ing.unit, ing.unit_cost, ing.current_stock as live_stock
               FROM shopping_list_items sli
               JOIN ingredients ing ON ing.id = sli.ingredient_id
               WHERE sli.shopping_list_id = ?
               ORDER BY sli.to_buy_qty DESC, ing.name ASC`,
            )
            .all(latest.id)
        : [];

      const activeOrderCount = (
        db
          .prepare(
            `SELECT COUNT(*) as cnt FROM orders WHERE batch_id = ? AND status IN ('dp_paid', 'paid', 'ready', 'picked_up')`,
          )
          .get(batchId) as { cnt: number }
      ).cnt;

      res.json({
        batch,
        activeOrderCount,
        shoppingList: latest ? { ...latest, items } : null,
        historyCount: lists.length,
        unlistedOrders: latest ? countOrdersPaidAfter(db, batchId, latest.generated_at) : 0,
        gaps: getShoppingListGaps(db, batchId),
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== ADMIN ORDERS & PAYMENTS ====================
  router.post('/admin/batches/:id/whatsapp-orders', requireAdmin, (req: AuthedRequest, res) => {
    const parsed = whatsappOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    try {
      const result = createWhatsAppOrder(db, req.authUser!.id, { ...parsed.data, batchId: Number(req.params.id) });
      res.status(result.replayed ? 200 : 201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/admin/orders/:id/record-payment', requireAdmin, (req: AuthedRequest, res) => {
    const parsed = recordPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }
    try {
      res.json(recordPayment(db, req.authUser!.id, Number(req.params.id), parsed.data.kind));
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/admin/orders/:id/status', requireAdmin, (req: AuthedRequest, res) => {
    const orderId = Number(req.params.id);
    const parsed = updateOrderStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const order = db
        .prepare(
          `SELECT o.id, o.code, o.buyer_id, o.source, o.status, o.pickup_code, b.store_id
           FROM orders o
           JOIN batches b ON b.id = o.batch_id
           WHERE o.id = ? AND b.store_id = ?`,
        )
        .get(orderId, req.authUser!.storeId) as
        | { id: number; code: string; buyer_id: number; source: string; status: string; pickup_code: string; store_id: number }
        | undefined;

      if (!order) {
        res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
        return;
      }

      if (order.status === 'cancelled') {
        res.status(409).json({ error: 'Pesanan ini sudah dibatalkan.' });
        return;
      }

      if (parsed.data.status === 'picked_up') {
        // Aturannya sama dengan kode ambil: harus lunas dan belum pernah diambil.
        verifyPickupCode(db, req.authUser!.id, order.pickup_code);
        res.json({ ok: true, status: 'picked_up' });
        return;
      }

      if (parsed.data.status === 'ready' && order.status !== 'paid') {
        res.status(409).json({ error: 'Pesanan hanya bisa ditandai Siap Diambil setelah status Lunas.' });
        return;
      }

      if (parsed.data.status === 'cancelled') {
        if (!cancelOrderBySeller(db, orderId)) {
          res.status(409).json({ error: 'Pesanan yang sudah diambil tidak bisa dibatalkan.' });
          return;
        }
      } else {
        db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(parsed.data.status, orderId);
      }

      if (parsed.data.status === 'ready' && order.source === 'app') {
        db.prepare(
          `INSERT INTO notifications (user_id, type, title, message, link, is_read, created_at)
           VALUES (?, 'order_ready', ?, ?, ?, 0, ?)`,
        ).run(
          order.buyer_id,
          `Pesanan ${order.code} siap diambil!`,
          `Tunjukkan kode ambil ${order.pickup_code} kepada penjual saat pengambilan.`,
          `/orders/${order.id}`,
          new Date().toISOString(),
        );
      }

      res.json({ ok: true, status: parsed.data.status });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/admin/payments', requireAdmin, (req: AuthedRequest, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    try {
      const payments = db
        .prepare(
          `SELECT p.id, p.order_id, p.type, p.amount, p.proof_url, p.status, p.verified_at, p.note, p.created_at,
                  o.code as order_code, o.status as order_status, o.total_amount, o.paid_amount,
                  COALESCE(o.customer_name, u.name) as buyer_name, COALESCE(o.customer_phone, u.phone) as buyer_phone,
                  b.id as batch_id, b.name as batch_name
           FROM payments p
           JOIN orders o ON o.id = p.order_id
           JOIN users u ON u.id = o.buyer_id
           JOIN batches b ON b.id = o.batch_id
           WHERE b.store_id = ?
             AND (? = '' OR p.status = ?)
           ORDER BY CASE p.status WHEN 'pending' THEN 1 ELSE 2 END, p.created_at DESC`,
        )
        .all(req.authUser!.storeId, status, status);
      res.json({ payments });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/admin/payments/:id/verify', requireAdmin, (req: AuthedRequest, res) => {
    const paymentId = Number(req.params.id);
    const parsed = verifyPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const result = verifyPayment(db, req.authUser!.id, paymentId, parsed.data.decision, parsed.data.note);
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== ADMIN PICKUP SCHEDULE ====================
  router.get('/admin/pickup', requireAdmin, (req: AuthedRequest, res) => {
    const batchIdFilter = req.query.batchId ? Number(req.query.batchId) : null;
    try {
      const batches = db
        .prepare('SELECT id, name, status, pickup_start, pickup_end FROM batches WHERE store_id = ? ORDER BY pickup_start DESC')
        .all(req.authUser!.storeId) as Array<{ id: number; name: string; status: string; pickup_start: string; pickup_end: string }>;

      const selectedBatchId = batchIdFilter || batches[0]?.id || null;
      if (!selectedBatchId) {
        res.json({ batches: [], selectedBatchId: null, slots: [] });
        return;
      }

      const slots = db
        .prepare('SELECT * FROM pickup_slots WHERE batch_id = ? ORDER BY start_time ASC')
        .all(selectedBatchId) as Array<Record<string, unknown>>;

      const enrichedSlots = slots.map((slot) => {
        const orders = db
          .prepare(
            `SELECT o.id, o.code, o.status, o.pickup_code, o.total_amount, o.paid_amount, o.buyer_note,
                    COALESCE(o.customer_name, u.name) as buyer_name, COALESCE(o.customer_phone, u.phone) as buyer_phone
             FROM orders o
             JOIN users u ON u.id = o.buyer_id
             WHERE o.pickup_slot_id = ? AND o.status != 'cancelled'
             ORDER BY o.created_at ASC`,
          )
          .all(slot.id) as Array<Record<string, unknown>>;

        const ordersWithItems = orders.map((ord) => {
          const items = db
            .prepare(
              `SELECT oi.qty, p.name as product_name, p.unit
               FROM order_items oi
               JOIN batch_products bp ON bp.id = oi.batch_product_id
               JOIN products p ON p.id = bp.product_id
               WHERE oi.order_id = ?`,
            )
            .all(ord.id);
          return { ...ord, items };
        });

        return { ...slot, orders: ordersWithItems };
      });

      res.json({ batches, selectedBatchId, slots: enrichedSlots });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/admin/pickup/verify-code', requireAdmin, (req: AuthedRequest, res) => {
    const parsed = verifyPickupSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const result = verifyPickupCode(db, req.authUser!.id, parsed.data.pickupCode);
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.use((_req, res) => {
    res.status(404).json({ error: 'Alamat API tidak ditemukan.' });
  });

  return router;
}
