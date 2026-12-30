import crypto from 'crypto';
import type { DB } from '../db/connection.ts';
import { convertQty } from '../lib/profit.ts';
import type { StoreSetup } from '../lib/setup.ts';
import type { ShoppingListGap } from '../lib/types.ts';

export class DomainError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 400, code = 'DOMAIN_ERROR') {
    super(message);
    this.name = 'DomainError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

const PICKUP_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function calculateDpAmount(totalAmount: number, dpPercentage: number): number {
  const totalBig = BigInt(Math.round(totalAmount));
  const pctBig = BigInt(Math.round(dpPercentage));
  // Round up to nearest Rupiah using pure BigInt math (no floating-point drift)
  const dpBig = (totalBig * pctBig + 99n) / 100n;
  return Number(dpBig);
}

export function generateUniqueOrderCode(db: DB, now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const datePart = `${y}${m}${d}`;

  for (let attempt = 0; attempt < 25; attempt++) {
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const candidate = `PO-${datePart}-${suffix}`;
    const existing = db.prepare('SELECT id FROM orders WHERE code = ?').get(candidate);
    if (!existing) return candidate;
  }
  throw new DomainError('Gagal menghasilkan kode pesanan unik.', 500, 'CODE_GEN_FAILED');
}

export function generateUniquePickupCode(db: DB): string {
  for (let attempt = 0; attempt < 30; attempt++) {
    const bytes = crypto.randomBytes(6);
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += PICKUP_CHARS[bytes[i] % PICKUP_CHARS.length];
    }
    const existing = db.prepare('SELECT id FROM orders WHERE pickup_code = ?').get(code);
    if (!existing) return code;
  }
  throw new DomainError('Gagal menghasilkan kode ambil unik.', 500, 'PICKUP_CODE_FAILED');
}

export function createNotification(
  db: DB,
  userId: number,
  type: string,
  title: string,
  message: string,
  link: string,
  createdAt?: string,
) {
  db.prepare(
    `INSERT INTO notifications (user_id, type, title, message, link, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`,
  ).run(userId, type, title, message, link, createdAt ?? new Date().toISOString());
}

const addHours = (from: Date, hours: number) => new Date(from.getTime() + hours * 3600 * 1000).toISOString();

// Waktu minimal untuk mengunggah ulang setelah bukti transfer ditolak.
const REUPLOAD_HOURS = 3;

export interface CheckoutItemInput {
  batchProductId: number;
  qty: number;
}

export interface CheckoutInput {
  batchId: number;
  pickupSlotId: number;
  paymentMode: 'dp' | 'full';
  items: CheckoutItemInput[];
  buyerNote?: string;
  proofUrl?: string;
  idempotencyKey?: string;
  /** Diisi untuk pesanan WhatsApp yang dicatat penjual; buyerId-nya adalah akun penjual itu. */
  customer?: { name: string; phone: string };
  now?: Date;
}

export interface CheckoutResult {
  orderId: number;
  code: string;
  pickupCode: string;
  status: string;
  paymentMode: 'dp' | 'full';
  totalAmount: number;
  dpAmount: number;
  paidAmount: number;
  batchClosed: boolean;
  replayed: boolean;
}

export function atomicCheckout(db: DB, buyerId: number, input: CheckoutInput): CheckoutResult {
  if (!input.items || input.items.length === 0) {
    throw new DomainError('Pilih minimal 1 produk untuk dipesan.', 400, 'EMPTY_ITEMS');
  }

  const nowDate = input.now ?? new Date();
  const nowIso = nowDate.toISOString();

  const tx = db.transaction((): CheckoutResult => {
    // 1. Idempotency check (anti double-submit)
    if (input.idempotencyKey) {
      const existingOrder = db
        .prepare(
          `SELECT id, code, pickup_code, status, payment_mode, total_amount, dp_amount, paid_amount, batch_id
           FROM orders WHERE idempotency_key = ?`,
        )
        .get(input.idempotencyKey) as
        | {
            id: number;
            code: string;
            pickup_code: string;
            status: string;
            payment_mode: 'dp' | 'full';
            total_amount: number;
            dp_amount: number;
            paid_amount: number;
            batch_id: number;
          }
        | undefined;

      if (existingOrder) {
        const b = db.prepare('SELECT status FROM batches WHERE id = ?').get(existingOrder.batch_id) as {
          status: string;
        };
        return {
          orderId: existingOrder.id,
          code: existingOrder.code,
          pickupCode: existingOrder.pickup_code,
          status: existingOrder.status,
          paymentMode: existingOrder.payment_mode,
          totalAmount: existingOrder.total_amount,
          dpAmount: existingOrder.dp_amount,
          paidAmount: existingOrder.paid_amount,
          batchClosed: b.status === 'closed',
          replayed: true,
        };
      }
    }

    // 2. Load & validate batch status + open/close window
    const batch = db
      .prepare(
        `SELECT b.id, b.store_id, b.name, b.open_at, b.close_at, b.max_quota, b.booked_quota, b.dp_percentage, b.dp_deadline_hours, b.status,
                s.owner_id
         FROM batches b
         JOIN stores s ON s.id = b.store_id
         WHERE b.id = ?`,
      )
      .get(input.batchId) as
      | {
          id: number;
          store_id: number;
          name: string;
          open_at: string;
          close_at: string;
          max_quota: number;
          booked_quota: number;
          dp_percentage: number;
          dp_deadline_hours: number;
          status: string;
          owner_id: number;
        }
      | undefined;

    if (!batch) {
      throw new DomainError('PO tidak ditemukan.', 404, 'BATCH_NOT_FOUND');
    }
    if (input.customer && batch.owner_id !== buyerId) {
      throw new DomainError('PO tidak ditemukan.', 404, 'BATCH_NOT_FOUND');
    }

    if (batch.status !== 'open') {
      throw new DomainError('PO ini sudah ditutup dan tidak menerima pesanan baru.', 409, 'BATCH_CLOSED');
    }

    const nowMs = nowDate.getTime();
    const openMs = Date.parse(batch.open_at);
    const closeMs = Date.parse(batch.close_at);

    if (nowMs < openMs) {
      throw new DomainError('PO ini belum dibuka.', 409, 'BATCH_NOT_OPEN_YET');
    }

    if (nowMs > closeMs) {
      db.prepare(`UPDATE batches SET status = 'closed' WHERE id = ? AND status = 'open'`).run(batch.id);
      throw new DomainError('Batas waktu pemesanan PO ini sudah berakhir.', 409, 'BATCH_EXPIRED');
    }

    // 3. Validate & merge duplicate batchProductIds in request
    const mergedMap = new Map<number, number>();
    for (const item of input.items) {
      if (!Number.isInteger(item.qty) || item.qty <= 0) {
        throw new DomainError('Jumlah produk harus berupa bilangan bulat positif.', 400, 'INVALID_QTY');
      }
      mergedMap.set(item.batchProductId, (mergedMap.get(item.batchProductId) ?? 0) + item.qty);
    }

    let totalQtyRequested = 0;
    const resolvedItems: Array<{
      batchProductId: number;
      productName: string;
      qty: number;
      unitPrice: number;
      subtotal: number;
    }> = [];

    for (const [bpId, qty] of mergedMap.entries()) {
      const bp = db
        .prepare(
          `SELECT bp.id, bp.batch_id, bp.price_override, bp.quota, bp.booked_qty,
                  p.name as product_name, p.price as default_price
           FROM batch_products bp
           JOIN products p ON p.id = bp.product_id
           WHERE bp.id = ?`,
        )
        .get(bpId) as
        | {
            id: number;
            batch_id: number;
            price_override: number | null;
            quota: number;
            booked_qty: number;
            product_name: string;
            default_price: number;
          }
        | undefined;

      if (!bp || bp.batch_id !== batch.id) {
        throw new DomainError('Produk tidak tersedia di PO ini. Satu pesanan hanya untuk satu PO.', 400, 'BATCH_MISMATCH');
      }

      const remainingProductQuota = bp.quota - bp.booked_qty;
      if (qty > remainingProductQuota) {
        throw new DomainError(
          remainingProductQuota <= 0
            ? `Kuota habis untuk ${bp.product_name}.`
            : `Kuota ${bp.product_name} tersisa ${remainingProductQuota}.`,
          409,
          'QUOTA_EXCEEDED',
        );
      }

      const unitPrice = bp.price_override !== null ? bp.price_override : bp.default_price;
      const subtotal = Number(BigInt(unitPrice) * BigInt(qty));
      totalQtyRequested += qty;
      resolvedItems.push({
        batchProductId: bp.id,
        productName: bp.product_name,
        qty,
        unitPrice,
        subtotal,
      });
    }

    // 4. Validate batch-level quota
    const remainingBatchQuota = batch.max_quota - batch.booked_quota;
    if (totalQtyRequested > remainingBatchQuota) {
      throw new DomainError(
        remainingBatchQuota <= 0
          ? 'Kuota PO ini sudah habis.'
          : `Kuota PO tersisa ${remainingBatchQuota}, tidak mencukupi untuk ${totalQtyRequested} item.`,
        409,
        'QUOTA_EXCEEDED',
      );
    }

    // 5. Validate pickup slot capacity atomically
    const slot = db
      .prepare(
        `SELECT id, batch_id, capacity, booked_count
         FROM pickup_slots
         WHERE id = ?`,
      )
      .get(input.pickupSlotId) as
      | { id: number; batch_id: number; capacity: number; booked_count: number }
      | undefined;

    if (!slot || slot.batch_id !== batch.id) {
      throw new DomainError('Jam ambil tidak ditemukan di PO ini.', 400, 'SLOT_NOT_FOUND');
    }

    if (slot.booked_count >= slot.capacity) {
      throw new DomainError('Jam ambil yang dipilih sudah penuh.', 409, 'SLOT_FULL');
    }

    // 6. Compute integer Rupiah totals
    const totalAmount = resolvedItems.reduce((acc, item) => acc + item.subtotal, 0);
    const dpAmount =
      input.paymentMode === 'dp'
        ? calculateDpAmount(totalAmount, batch.dp_percentage)
        : totalAmount;

    const code = generateUniqueOrderCode(db, nowDate);
    const pickupCode = generateUniquePickupCode(db);

    // 7. Insert order & items
    const orderRes = db
      .prepare(
        `INSERT INTO orders (
          batch_id, buyer_id, code, status, payment_mode,
          total_amount, dp_amount, paid_amount, pickup_slot_id,
          pickup_code, buyer_note, idempotency_key,
          source, customer_name, customer_phone, payment_due_at, created_at
        ) VALUES (?, ?, ?, 'pending_payment', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        batch.id,
        buyerId,
        code,
        input.paymentMode,
        totalAmount,
        dpAmount,
        slot.id,
        pickupCode,
        input.buyerNote?.trim() ?? '',
        input.idempotencyKey ?? null,
        input.customer ? 'whatsapp' : 'app',
        input.customer?.name ?? null,
        input.customer?.phone ?? null,
        addHours(nowDate, batch.dp_deadline_hours),
        nowIso,
      );

    const orderId = Number(orderRes.lastInsertRowid);

    const insertItemStmt = db.prepare(
      `INSERT INTO order_items (order_id, batch_product_id, qty, unit_price, subtotal)
       VALUES (?, ?, ?, ?, ?)`,
    );
    const updateBpStmt = db.prepare(
      `UPDATE batch_products
       SET booked_qty = booked_qty + ?
       WHERE id = ? AND booked_qty + ? <= quota`,
    );

    for (const item of resolvedItems) {
      insertItemStmt.run(orderId, item.batchProductId, item.qty, item.unitPrice, item.subtotal);
      const upd = updateBpStmt.run(item.qty, item.batchProductId, item.qty);
      if (upd.changes !== 1) {
        throw new DomainError(`Kuota habis untuk ${item.productName}.`, 409, 'QUOTA_EXCEEDED');
      }
    }

    // 8. Atomic increment pickup slot & batch booked_quota
    const slotUpd = db
      .prepare(
        `UPDATE pickup_slots
         SET booked_count = booked_count + 1
         WHERE id = ? AND booked_count < capacity`,
      )
      .run(slot.id);
    if (slotUpd.changes !== 1) {
      throw new DomainError('Jam ambil yang dipilih sudah penuh.', 409, 'SLOT_FULL');
    }

    const batchUpd = db
      .prepare(
        `UPDATE batches
         SET booked_quota = booked_quota + ?
         WHERE id = ? AND booked_quota + ? <= max_quota`,
      )
      .run(totalQtyRequested, batch.id, totalQtyRequested);
    if (batchUpd.changes !== 1) {
      throw new DomainError('Kuota PO ini sudah habis.', 409, 'QUOTA_EXCEEDED');
    }

    // 9. Optional initial payment proof attached during checkout
    if (input.proofUrl && input.proofUrl.trim().length > 0) {
      const paymentType = input.paymentMode === 'dp' ? 'dp' : 'settlement';
      const paymentAmount = input.paymentMode === 'dp' ? dpAmount : totalAmount;
      db.prepare(
        `INSERT INTO payments (order_id, type, amount, proof_url, status, note, created_at)
         VALUES (?, ?, ?, ?, 'pending', 'Upload bukti transfer saat checkout', ?)`,
      ).run(orderId, paymentType, paymentAmount, input.proofUrl.trim(), nowIso);
    }

    // 10. Auto-close batch if quota exhausted
    const updatedBatch = db
      .prepare('SELECT max_quota, booked_quota FROM batches WHERE id = ?')
      .get(batch.id) as { max_quota: number; booked_quota: number };

    const remainingAnyProduct = db
      .prepare('SELECT COUNT(*) as cnt FROM batch_products WHERE batch_id = ? AND booked_qty < quota')
      .get(batch.id) as { cnt: number };

    let batchClosed = false;
    if (updatedBatch.booked_quota >= updatedBatch.max_quota || remainingAnyProduct.cnt === 0) {
      db.prepare(`UPDATE batches SET status = 'closed', closed_by_quota = 1 WHERE id = ?`).run(batch.id);
      batchClosed = true;
    }

    // 11. Notify store admin
    if (!input.customer) {
      const buyer = db.prepare('SELECT name FROM users WHERE id = ?').get(buyerId) as { name: string } | undefined;
      createNotification(
        db,
        batch.owner_id,
        'new_order',
        `Pesanan baru ${code}`,
        `${buyer?.name ?? 'Pembeli'} memesan ${totalQtyRequested} item di ${batch.name}.`,
        `/admin/batches/${batch.id}`,
        nowIso,
      );
    }

    return {
      orderId,
      code,
      pickupCode,
      status: 'pending_payment',
      paymentMode: input.paymentMode,
      totalAmount,
      dpAmount,
      paidAmount: 0,
      batchClosed,
      replayed: false,
    };
  });

  // SQLite BEGIN IMMEDIATE acquires an exclusive write lock before reading quota,
  // guaranteeing strict serializability against concurrent checkouts.
  return tx.immediate();
}

export interface WhatsAppOrderInput {
  batchId: number;
  customerName: string;
  customerPhone: string;
  pickupSlotId: number;
  items: CheckoutItemInput[];
  note?: string;
  /** Pembayaran yang sudah diterima penjual saat pesanan dicatat */
  received: 'none' | 'dp' | 'full';
  idempotencyKey?: string;
  now?: Date;
}

/** Pesanan dari chat, dicatat oleh penjual. Memakai checkout yang sama supaya kuota dan slotnya ikut terkunci. */
export function createWhatsAppOrder(db: DB, adminUserId: number, input: WhatsAppOrderInput): CheckoutResult {
  const tx = db.transaction((): CheckoutResult => {
    const order = atomicCheckout(db, adminUserId, {
      batchId: input.batchId,
      pickupSlotId: input.pickupSlotId,
      paymentMode: input.received === 'full' ? 'full' : 'dp',
      items: input.items,
      buyerNote: input.note,
      idempotencyKey: input.idempotencyKey,
      customer: { name: input.customerName, phone: input.customerPhone },
      now: input.now,
    });
    if (order.replayed || input.received === 'none') return order;
    const paid = recordPayment(db, adminUserId, order.orderId, input.received);
    return { ...order, status: paid.orderStatus, paidAmount: paid.paidAmount };
  });
  return tx.immediate();
}

/** Penjual mencatat uang yang sudah ia terima untuk pesanan WhatsApp; tidak perlu bukti transfer. */
export function recordPayment(db: DB, adminUserId: number, orderId: number, kind: 'dp' | 'full') {
  const nowIso = new Date().toISOString();

  const tx = db.transaction(() => {
    const order = db
      .prepare(
        `SELECT o.id, o.status, o.source, o.payment_mode, o.total_amount, o.dp_amount, o.paid_amount
         FROM orders o
         JOIN batches b ON b.id = o.batch_id
         JOIN stores s ON s.id = b.store_id
         WHERE o.id = ? AND s.owner_id = ?`,
      )
      .get(orderId, adminUserId) as
      | {
          id: number;
          status: string;
          source: 'app' | 'whatsapp';
          payment_mode: 'dp' | 'full';
          total_amount: number;
          dp_amount: number;
          paid_amount: number;
        }
      | undefined;

    if (!order) {
      throw new DomainError('Pesanan tidak ditemukan.', 404, 'ORDER_NOT_FOUND');
    }
    if (order.source !== 'whatsapp') {
      throw new DomainError(
        'Pembayaran pesanan dari aplikasi diproses lewat Verifikasi Pembayaran.',
        409,
        'NOT_WHATSAPP_ORDER',
      );
    }
    if (order.status === 'cancelled') {
      throw new DomainError('Pesanan yang dibatalkan tidak bisa dibayar.', 409, 'ORDER_CANCELLED');
    }
    if (order.status !== 'pending_payment' && order.status !== 'dp_paid') {
      throw new DomainError('Pesanan ini sudah lunas.', 409, 'ALREADY_PAID');
    }
    if (kind === 'dp' && order.status === 'dp_paid') {
      throw new DomainError('DP pesanan ini sudah dicatat.', 409, 'DP_ALREADY_PAID');
    }

    const amount = kind === 'dp' ? order.dp_amount : order.total_amount - order.paid_amount;
    const paidAmount = order.paid_amount + amount;
    const orderStatus = paidAmount >= order.total_amount ? 'paid' : 'dp_paid';

    if (amount > 0) {
      db.prepare(
        `INSERT INTO payments (order_id, type, amount, proof_url, status, verified_by, verified_at, note, created_at)
         VALUES (?, ?, ?, '', 'verified', ?, ?, 'Dicatat penjual (pesanan WhatsApp)', ?)`,
      ).run(order.id, kind === 'dp' ? 'dp' : 'settlement', amount, adminUserId, nowIso, nowIso);
    }
    db.prepare('UPDATE orders SET paid_amount = ?, status = ? WHERE id = ?').run(paidAmount, orderStatus, order.id);

    return { orderId: order.id, orderStatus, paidAmount, remainingAmount: order.total_amount - paidAmount };
  });

  return tx.immediate();
}

/**
 * Membatalkan pesanan dan mengembalikan kuota produk, kuota PO, serta slot pengambilannya.
 * PO yang tertutup karena kuota habis dibuka lagi, kecuali sudah lewat waktu tutup atau daftar belanjanya sudah dibuat.
 * Mengembalikan null jika pesanan memang tidak bisa dibatalkan (sudah batal atau sudah diambil).
 */
export function cancelOrder(db: DB, orderId: number, now: Date = new Date()): { batchReopened: boolean } | null {
  const tx = db.transaction(() => {
    const cancelled = db
      .prepare(`UPDATE orders SET status = 'cancelled' WHERE id = ? AND status NOT IN ('cancelled', 'picked_up')`)
      .run(orderId);
    if (cancelled.changes !== 1) return null;

    const order = db.prepare('SELECT batch_id, pickup_slot_id FROM orders WHERE id = ?').get(orderId) as {
      batch_id: number;
      pickup_slot_id: number;
    };
    const items = db.prepare('SELECT batch_product_id, qty FROM order_items WHERE order_id = ?').all(orderId) as Array<{
      batch_product_id: number;
      qty: number;
    }>;

    const releaseProduct = db.prepare('UPDATE batch_products SET booked_qty = MAX(0, booked_qty - ?) WHERE id = ?');
    for (const item of items) releaseProduct.run(item.qty, item.batch_product_id);
    db.prepare('UPDATE batches SET booked_quota = MAX(0, booked_quota - ?) WHERE id = ?').run(
      items.reduce((sum, item) => sum + item.qty, 0),
      order.batch_id,
    );
    db.prepare('UPDATE pickup_slots SET booked_count = MAX(0, booked_count - 1) WHERE id = ?').run(order.pickup_slot_id);

    const batch = db
      .prepare(
        `SELECT status, closed_by_quota, close_at,
                (SELECT COUNT(*) FROM shopping_lists sl WHERE sl.batch_id = b.id) as list_count
         FROM batches b WHERE id = ?`,
      )
      .get(order.batch_id) as { status: string; closed_by_quota: number; close_at: string; list_count: number };
    const batchReopened =
      batch.status === 'closed' &&
      batch.closed_by_quota === 1 &&
      batch.list_count === 0 &&
      Date.parse(batch.close_at) > now.getTime();
    if (batchReopened) {
      db.prepare(`UPDATE batches SET status = 'open', closed_by_quota = 0 WHERE id = ?`).run(order.batch_id);
    }
    return { batchReopened };
  });

  return tx.immediate();
}

/**
 * Pembatalan oleh penjual: bukti transfer yang belum dicek dikeluarkan dari antrean verifikasi, dan pembeli diberi tahu.
 * Mengembalikan false jika pesanan memang tidak bisa dibatalkan.
 */
export function cancelOrderBySeller(db: DB, orderId: number, now: Date = new Date()): boolean {
  const nowIso = now.toISOString();
  const tx = db.transaction(() => {
    if (!cancelOrder(db, orderId, now)) return false;
    const pending = db
      .prepare(
        `UPDATE payments SET status = 'rejected', verified_at = ?, note = 'Pesanan dibatalkan penjual'
         WHERE order_id = ? AND status = 'pending'`,
      )
      .run(nowIso, orderId).changes;
    const order = db
      .prepare(
        `SELECT o.code, o.buyer_id, o.source, o.paid_amount, s.name as store_name
         FROM orders o JOIN batches b ON b.id = o.batch_id JOIN stores s ON s.id = b.store_id WHERE o.id = ?`,
      )
      .get(orderId) as { code: string; buyer_id: number; source: string; paid_amount: number; store_name: string };
    // Pembeli WhatsApp tidak punya akun; penjual mengabarinya lewat chat.
    if (order.source === 'app') {
      createNotification(
        db,
        order.buyer_id,
        'order_cancelled',
        `Pesanan ${order.code} dibatalkan penjual`,
        order.paid_amount > 0 || pending > 0
          ? `Hubungi ${order.store_name} untuk pengembalian uang yang sudah Anda transfer.`
          : 'Anda tidak perlu membayar pesanan ini.',
        `/orders/${orderId}`,
        nowIso,
      );
    }
    return true;
  });
  return tx.immediate();
}

/** Menghapus semua isi sebuah toko, tetapi tokonya tetap ada. Urutannya mengikuti relasi RESTRICT di skema. */
export function clearStore(db: DB, storeId: number) {
  db.prepare('DELETE FROM orders WHERE batch_id IN (SELECT id FROM batches WHERE store_id = ?)').run(storeId);
  db.prepare('DELETE FROM batches WHERE store_id = ?').run(storeId);
  db.prepare('DELETE FROM recipes WHERE product_id IN (SELECT id FROM products WHERE store_id = ?)').run(storeId);
  db.prepare('DELETE FROM products WHERE store_id = ?').run(storeId);
  db.prepare('DELETE FROM ingredients WHERE store_id = ?').run(storeId);
}

/**
 * Membatalkan pesanan yang belum dibayar sampai batas waktunya. Pesanan dengan bukti transfer
 * yang masih menunggu dicek penjual tidak dibatalkan. Mengembalikan jumlah pesanan yang dibatalkan.
 */
export function expireUnpaidOrders(db: DB, now: Date = new Date()): number {
  const nowIso = now.toISOString();
  const expired = db
    .prepare(
      `SELECT o.id, o.code, o.buyer_id, o.source, o.batch_id, b.name as batch_name, s.owner_id,
              COALESCE(o.customer_name, u.name) as buyer_name
       FROM orders o
       JOIN users u ON u.id = o.buyer_id
       JOIN batches b ON b.id = o.batch_id
       JOIN stores s ON s.id = b.store_id
       WHERE o.status = 'pending_payment'
         AND o.payment_due_at <= ?
         AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status = 'pending')`,
    )
    .all(nowIso) as Array<{
    id: number;
    code: string;
    buyer_id: number;
    source: 'app' | 'whatsapp';
    batch_id: number;
    batch_name: string;
    owner_id: number;
    buyer_name: string;
  }>;
  if (expired.length === 0) return 0;

  const tx = db.transaction(() => {
    let count = 0;
    for (const order of expired) {
      const result = cancelOrder(db, order.id, now);
      if (!result) continue;
      count += 1;
      if (order.source === 'app') {
        createNotification(
          db,
          order.buyer_id,
          'order_expired',
          `Pesanan ${order.code} dibatalkan otomatis`,
          'Batas waktu pembayaran sudah lewat. Silakan pesan lagi selama kuota masih ada.',
          `/orders/${order.id}`,
          nowIso,
        );
      }
      createNotification(
        db,
        order.owner_id,
        'order_expired',
        `Pesanan ${order.code} dibatalkan otomatis`,
        `${order.buyer_name} belum membayar sampai batas waktu. Kuota ${order.batch_name} sudah dikembalikan${
          result.batchReopened ? ' dan PO dibuka lagi' : ''
        }.`,
        `/admin/batches/${order.batch_id}`,
        nowIso,
      );
    }
    return count;
  });
  return tx.immediate();
}

/** Kesiapan toko untuk panduan penjual baru. */
export function getStoreSetup(db: DB, storeId: number): StoreSetup {
  const row = db
    .prepare(
      `SELECT s.bank_info != '' as bank,
              EXISTS (SELECT 1 FROM products p WHERE p.store_id = s.id AND p.is_active = 1) as product,
              EXISTS (SELECT 1 FROM batches b WHERE b.store_id = s.id) as batch
       FROM stores s WHERE s.id = ?`,
    )
    .get(storeId) as { bank: number; product: number; batch: number };
  return { hasBankInfo: row.bank === 1, hasProduct: row.product === 1, hasBatch: row.batch === 1 };
}

export interface UpdateBatchInput {
  name: string;
  closeAt: string;
  maxQuota: number;
  dpPercentage: number;
  notes: string;
  products: Array<{ batchProductId: number; quota: number }>;
}

/** Mengubah PO yang belum diproduksi. Kuota tidak bisa lebih kecil dari yang sudah dipesan. */
export function updateBatch(db: DB, storeId: number, batchId: number, input: UpdateBatchInput, now: Date = new Date()) {
  const tx = db.transaction(() => {
    const batch = db
      .prepare('SELECT status, open_at, close_at, pickup_start, booked_quota FROM batches WHERE id = ? AND store_id = ?')
      .get(batchId, storeId) as
      | { status: string; open_at: string; close_at: string; pickup_start: string; booked_quota: number }
      | undefined;
    if (!batch) throw new DomainError('PO tidak ditemukan.', 404, 'BATCH_NOT_FOUND');
    if (batch.status !== 'open' && batch.status !== 'closed') {
      throw new DomainError('PO yang sudah diproduksi atau selesai tidak bisa diubah.', 409, 'BATCH_LOCKED');
    }
    if (input.maxQuota < batch.booked_quota) {
      throw new DomainError(`Kuota PO tidak boleh kurang dari ${batch.booked_quota} item yang sudah dipesan.`);
    }

    // Waktu tutup lama yang sudah lewat tetap boleh dibiarkan, supaya nama dan catatannya masih bisa diperbaiki.
    const closeAt = Date.parse(input.closeAt);
    if (closeAt !== Date.parse(batch.close_at)) {
      if (closeAt <= now.getTime()) {
        throw new DomainError('Waktu tutup itu sudah lewat. Untuk menutup PO sekarang, pakai tombol PO Ditutup.');
      }
      if (closeAt <= Date.parse(batch.open_at)) throw new DomainError('Waktu tutup PO harus setelah waktu buka PO.');
      if (closeAt > Date.parse(batch.pickup_start)) throw new DomainError('PO harus ditutup sebelum jam ambil dimulai.');
    }

    const findProduct = db.prepare(
      `SELECT p.name, bp.booked_qty FROM batch_products bp JOIN products p ON p.id = bp.product_id
       WHERE bp.id = ? AND bp.batch_id = ?`,
    );
    const setQuota = db.prepare('UPDATE batch_products SET quota = ? WHERE id = ?');
    for (const { batchProductId, quota } of input.products) {
      const product = findProduct.get(batchProductId, batchId) as { name: string; booked_qty: number } | undefined;
      if (!product) throw new DomainError('Produk tidak ada di PO ini.');
      if (quota < product.booked_qty) {
        throw new DomainError(`Kuota ${product.name} tidak boleh kurang dari ${product.booked_qty} yang sudah dipesan.`);
      }
      setQuota.run(quota, batchProductId);
    }

    db.prepare('UPDATE batches SET name = ?, close_at = ?, max_quota = ?, dp_percentage = ?, notes = ? WHERE id = ?').run(
      input.name,
      new Date(closeAt).toISOString(),
      input.maxQuota,
      input.dpPercentage,
      input.notes,
      batchId,
    );
    // Sama seperti saat checkout: PO tanpa sisa kuota langsung tertutup.
    db.prepare(
      `UPDATE batches SET status = 'closed', closed_by_quota = 1 WHERE id = ? AND status = 'open' AND booked_quota >= max_quota`,
    ).run(batchId);
  });
  tx.immediate();
}

/** Pukul 00.00 WIB hari ini, dalam UTC seperti waktu yang tersimpan di database. */
export function startOfTodayWib(now: Date = new Date()): string {
  const day = 24 * 3600 * 1000;
  const offset = 7 * 3600 * 1000;
  return new Date(Math.floor((now.getTime() + offset) / day) * day - offset).toISOString();
}

/** Menutup PO yang waktu tutupnya sudah lewat, supaya label, filter, dan jumlah "PO Buka" sesuai kenyataan. */
export function closeEndedBatches(db: DB, now: Date = new Date()): number {
  return db
    .prepare(`UPDATE batches SET status = 'closed', closed_by_quota = 0 WHERE status = 'open' AND close_at <= ?`)
    .run(now.toISOString()).changes;
}

export interface SubmitPaymentInput {
  type: 'dp' | 'settlement';
  amount?: number;
  proofUrl: string;
  note?: string;
}

export function submitPayment(db: DB, buyerId: number, orderId: number, input: SubmitPaymentInput) {
  if (!input.proofUrl || !input.proofUrl.trim()) {
    throw new DomainError('Bukti transfer wajib diunggah.', 400, 'PROOF_REQUIRED');
  }

  const nowIso = new Date().toISOString();

  const tx = db.transaction(() => {
    const order = db
      .prepare(
        `SELECT o.id, o.code, o.buyer_id, o.source, o.status, o.payment_mode, o.total_amount, o.dp_amount, o.paid_amount,
                b.store_id, s.owner_id
         FROM orders o
         JOIN batches b ON b.id = o.batch_id
         JOIN stores s ON s.id = b.store_id
         WHERE o.id = ?`,
      )
      .get(orderId) as
      | {
          id: number;
          code: string;
          buyer_id: number;
          source: 'app' | 'whatsapp';
          status: string;
          payment_mode: 'dp' | 'full';
          total_amount: number;
          dp_amount: number;
          paid_amount: number;
          store_id: number;
          owner_id: number;
        }
      | undefined;

    if (!order) {
      throw new DomainError('Pesanan tidak ditemukan.', 404, 'ORDER_NOT_FOUND');
    }
    if (order.buyer_id !== buyerId || order.source !== 'app') {
      throw new DomainError('Anda tidak berhak mengunggah pembayaran untuk pesanan ini.', 403, 'FORBIDDEN');
    }
    if (order.status === 'cancelled') {
      throw new DomainError('Pesanan yang dibatalkan tidak bisa dibayar.', 409, 'ORDER_CANCELLED');
    }
    if (order.status === 'paid' || order.status === 'ready' || order.status === 'picked_up') {
      throw new DomainError('Pesanan ini sudah lunas.', 409, 'ALREADY_PAID');
    }

    // Critical Business Rule #4: Order tidak bisa lanjut pelunasan sebelum DP verified (jika mode DP)
    if (order.payment_mode === 'dp' && input.type === 'settlement' && order.status !== 'dp_paid') {
      throw new DomainError(
        'Pelunasan hanya bisa diunggah setelah pembayaran DP diverifikasi oleh penjual.',
        409,
        'DP_NOT_VERIFIED',
      );
    }

    if (order.payment_mode === 'dp' && input.type === 'dp' && order.status === 'dp_paid') {
      throw new DomainError('DP sudah diverifikasi. Silakan lanjutkan dengan pelunasan.', 409, 'DP_ALREADY_PAID');
    }

    const pendingSame = db
      .prepare(`SELECT id FROM payments WHERE order_id = ? AND type = ? AND status = 'pending'`)
      .get(order.id, input.type);
    if (pendingSame) {
      throw new DomainError('Masih ada bukti pembayaran yang menunggu dicek penjual.', 409, 'PAYMENT_PENDING');
    }

    const remaining = order.total_amount - order.paid_amount;
    let expectedAmount: number;
    if (input.type === 'dp') {
      expectedAmount = order.dp_amount;
    } else {
      expectedAmount = remaining;
    }

    const amount = input.amount && input.amount > 0 ? Math.round(input.amount) : expectedAmount;
    if (amount > remaining) {
      throw new DomainError(`Nominal pembayaran melebihi sisa tagihan (Rp ${remaining}).`, 400, 'AMOUNT_EXCEEDS');
    }

    const res = db
      .prepare(
        `INSERT INTO payments (order_id, type, amount, proof_url, status, note, created_at)
         VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .run(order.id, input.type, amount, input.proofUrl.trim(), input.note?.trim() ?? '', nowIso);

    createNotification(
      db,
      order.owner_id,
      'payment_submitted',
      `Bukti ${input.type === 'dp' ? 'DP' : 'Pelunasan'} masuk (${order.code})`,
      `Menunggu verifikasi sebesar Rp ${amount.toLocaleString('id-ID')}.`,
      `/admin/payments`,
      nowIso,
    );

    return {
      id: Number(res.lastInsertRowid),
      orderId: order.id,
      type: input.type,
      amount,
      proofUrl: input.proofUrl.trim(),
      status: 'pending' as const,
      createdAt: nowIso,
    };
  });

  return tx.immediate();
}

export function verifyPayment(
  db: DB,
  adminUserId: number,
  paymentId: number,
  decision: 'verified' | 'rejected',
  note = '',
) {
  const trimmedNote = note.trim();
  if (decision === 'rejected' && trimmedNote.length < 3) {
    throw new DomainError('Alasan penolakan pembayaran wajib diisi minimal 3 karakter.', 400, 'REJECT_NOTE_REQUIRED');
  }

  const nowIso = new Date().toISOString();

  const tx = db.transaction(() => {
    const payment = db
      .prepare(
        `SELECT p.id, p.order_id, p.type, p.amount, p.status,
                o.code as order_code, o.buyer_id, o.status as order_status, o.total_amount, o.paid_amount,
                o.payment_due_at, b.dp_deadline_hours, s.owner_id as store_owner_id
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         JOIN batches b ON b.id = o.batch_id
         JOIN stores s ON s.id = b.store_id
         WHERE p.id = ?`,
      )
      .get(paymentId) as
      | {
          id: number;
          order_id: number;
          type: 'dp' | 'settlement';
          amount: number;
          status: 'pending' | 'verified' | 'rejected';
          order_code: string;
          buyer_id: number;
          order_status: string;
          total_amount: number;
          paid_amount: number;
          payment_due_at: string | null;
          dp_deadline_hours: number;
          store_owner_id: number;
        }
      | undefined;

    if (!payment) {
      throw new DomainError('Data pembayaran tidak ditemukan.', 404, 'PAYMENT_NOT_FOUND');
    }

    if (payment.store_owner_id !== adminUserId) {
      throw new DomainError('Anda tidak berhak memverifikasi pembayaran toko lain.', 403, 'FORBIDDEN');
    }

    // Critical Business Rule #2: No double payment verification
    if (payment.status !== 'pending') {
      throw new DomainError('Pembayaran ini sudah diproses sebelumnya dan tidak bisa diverifikasi ulang.', 409, 'ALREADY_PROCESSED');
    }
    // Kuota pesanan yang batal sudah dikembalikan, jadi tidak boleh hidup lagi lewat verifikasi.
    if (decision === 'verified' && payment.order_status === 'cancelled') {
      throw new DomainError('Pesanan ini sudah dibatalkan. Tolak bukti pembayarannya dan hubungi pembeli.', 409, 'ORDER_CANCELLED');
    }

    db.prepare(
      `UPDATE payments
       SET status = ?, verified_by = ?, verified_at = ?, note = ?
       WHERE id = ? AND status = 'pending'`,
    ).run(decision, adminUserId, nowIso, trimmedNote || (decision === 'verified' ? 'Diverifikasi penjual' : ''), payment.id);

    let newOrderStatus = payment.order_status;
    let newPaidAmount = payment.paid_amount;

    if (decision === 'verified') {
      newPaidAmount = payment.paid_amount + payment.amount;
      if (newPaidAmount >= payment.total_amount) {
        newOrderStatus = 'paid';
      } else if (payment.type === 'dp') {
        newOrderStatus = 'dp_paid';
      }

      db.prepare(`UPDATE orders SET paid_amount = ?, status = ? WHERE id = ?`).run(
        newPaidAmount,
        newOrderStatus,
        payment.order_id,
      );

      createNotification(
        db,
        payment.buyer_id,
        'payment_verified',
        `Pembayaran ${payment.type === 'dp' ? 'DP' : 'Pelunasan'} diterima`,
        newOrderStatus === 'paid'
          ? `Pesanan ${payment.order_code} sudah LUNAS. Siap diproduksi!`
          : `DP pesanan ${payment.order_code} telah diverifikasi. Sisa tagihan: Rp ${(payment.total_amount - newPaidAmount).toLocaleString('id-ID')}.`,
        `/orders/${payment.order_id}`,
        nowIso,
      );
    } else {
      // Bukti bisa saja baru ditolak setelah batas waktu lewat; beri waktu untuk mengunggah ulang.
      if (payment.order_status === 'pending_payment' && payment.payment_due_at) {
        const retryUntil = addHours(new Date(nowIso), Math.min(REUPLOAD_HOURS, payment.dp_deadline_hours));
        if (retryUntil > payment.payment_due_at) {
          db.prepare('UPDATE orders SET payment_due_at = ? WHERE id = ?').run(retryUntil, payment.order_id);
        }
      }
      createNotification(
        db,
        payment.buyer_id,
        'payment_rejected',
        `Bukti pembayaran ditolak (${payment.order_code})`,
        `Alasan: ${trimmedNote}. Silakan unggah ulang bukti transfer yang valid.`,
        `/orders/${payment.order_id}`,
        nowIso,
      );
    }

    return {
      paymentId: payment.id,
      paymentStatus: decision,
      orderId: payment.order_id,
      orderStatus: newOrderStatus,
      paidAmount: newPaidAmount,
      remainingAmount: Math.max(0, payment.total_amount - newPaidAmount),
    };
  });

  return tx.immediate();
}

export interface ShoppingListSnapshotItem {
  ingredientId: number;
  ingredientName: string;
  unit: string;
  unitCost: number;
  requiredQty: number;
  /** Stok yang bisa dipakai PO ini, sudah dikurangi reservedQty */
  stockQty: number;
  /** Stok yang sudah dijatah untuk PO lain */
  reservedQty: number;
  toBuyQty: number;
  estimatedCost: number;
}

export interface ShoppingListSnapshot {
  id: number;
  batchId: number;
  generatedAt: string;
  totalEstimatedCost: number;
  activeOrderCount: number;
  items: ShoppingListSnapshotItem[];
}

export function roundQty(val: number): number {
  return Math.round(val * 10000) / 10000;
}

interface BomRow {
  product_name: string;
  ordered_qty: number;
  yield_qty: number;
  recipe_qty: number;
  recipe_unit: string;
  ingredient_id: number;
  ingredient_name: string;
  ingredient_unit: string;
  stock_qty: number;
  unit_cost: number;
  required_qty: number;
}

/** Satu baris per produk terpesan x bahan resepnya, hanya dari pesanan yang DP-nya terverifikasi. */
function listBomRows(db: DB, batchId: number): BomRow[] {
  return db
    .prepare(
      `SELECT p.name as product_name, SUM(oi.qty) as ordered_qty, r.yield_qty,
              ri.qty as recipe_qty, ri.unit as recipe_unit,
              ing.id as ingredient_id, ing.name as ingredient_name, ing.unit as ingredient_unit,
              ing.current_stock as stock_qty, ing.unit_cost, 0 as required_qty
       FROM orders o
       JOIN order_items oi ON oi.order_id = o.id
       JOIN batch_products bp ON bp.id = oi.batch_product_id
       JOIN products p ON p.id = bp.product_id
       JOIN recipes r ON r.product_id = p.id
       JOIN recipe_ingredients ri ON ri.recipe_id = r.id
       JOIN ingredients ing ON ing.id = ri.ingredient_id
       WHERE o.batch_id = ?
         AND o.status IN ('dp_paid', 'paid', 'ready', 'picked_up')
       GROUP BY ri.id`,
    )
    .all(batchId) as BomRow[];
}

/** Kebutuhan per bahan dalam satuan stok. Satuan yang tidak cocok dilaporkan getShoppingListGaps. */
export function listIngredientNeeds(db: DB, batchId: number): BomRow[] {
  const needs = new Map<number, BomRow>();
  for (const row of listBomRows(db, batchId)) {
    const perRecipe = convertQty(row.recipe_qty, row.recipe_unit, row.ingredient_unit);
    if (perRecipe === null) continue;
    const current = needs.get(row.ingredient_id) ?? { ...row, required_qty: 0 };
    current.required_qty += (row.ordered_qty / row.yield_qty) * perRecipe;
    needs.set(row.ingredient_id, current);
  }
  return [...needs.values()].sort((a, b) => a.ingredient_name.localeCompare(b.ingredient_name));
}

/**
 * Stok yang sudah dijatah untuk PO lain yang belum dimasak. PO yang daftar belanjanya lebih dulu dibuat didahulukan,
 * supaya kekurangan yang sama tidak masuk ke dua daftar belanja.
 */
function listReservedStock(db: DB, storeId: number, batchId: number): Map<number, number> {
  const rows = db
    .prepare(
      `WITH lists AS (SELECT batch_id, MIN(id) as first_id, MAX(id) as latest_id FROM shopping_lists GROUP BY batch_id)
       SELECT sli.ingredient_id, SUM(sli.required_qty) as qty
       FROM batches b
       JOIN lists l ON l.batch_id = b.id
       JOIN shopping_list_items sli ON sli.shopping_list_id = l.latest_id
       WHERE b.store_id = ? AND b.id != ? AND b.status != 'done'
         AND NOT EXISTS (SELECT 1 FROM batch_stock_usage u WHERE u.batch_id = b.id)
         AND l.first_id < COALESCE((SELECT first_id FROM lists WHERE batch_id = ?), l.first_id + 1)
       GROUP BY sli.ingredient_id`,
    )
    .all(storeId, batchId, batchId) as Array<{ ingredient_id: number; qty: number }>;
  return new Map(rows.map((r) => [r.ingredient_id, r.qty]));
}

/** Produk terpesan yang bahannya tidak ikut terhitung di daftar belanja, supaya tidak terlewat diam-diam. */
export function getShoppingListGaps(db: DB, batchId: number): ShoppingListGap[] {
  const products = db
    .prepare(
      `SELECT p.id, p.name, p.unit, SUM(oi.qty) as qty,
              (SELECT COUNT(*) FROM recipes r JOIN recipe_ingredients ri ON ri.recipe_id = r.id
               WHERE r.product_id = p.id) as ingredient_count
       FROM orders o
       JOIN order_items oi ON oi.order_id = o.id
       JOIN batch_products bp ON bp.id = oi.batch_product_id
       JOIN products p ON p.id = bp.product_id
       WHERE o.batch_id = ?
         AND o.status IN ('dp_paid', 'paid', 'ready', 'picked_up')
       GROUP BY p.id
       ORDER BY p.name ASC`,
    )
    .all(batchId) as Array<{ name: string; unit: string; qty: number; ingredient_count: number }>;

  const missing = products
    .filter((p) => p.ingredient_count === 0)
    .map((p) => ({ name: p.name, qty: p.qty, unit: p.unit, reason: 'resepnya belum diisi' }));
  const units = new Map(products.map((p) => [p.name, p.unit]));
  const mismatched = listBomRows(db, batchId)
    .filter((row) => convertQty(row.recipe_qty, row.recipe_unit, row.ingredient_unit) === null)
    .map((row) => ({
      name: row.product_name,
      qty: row.ordered_qty,
      unit: units.get(row.product_name) ?? 'item',
      reason: `satuan ${row.ingredient_name} tidak cocok (resep: ${row.recipe_unit}, stok: ${row.ingredient_unit})`,
    }));
  return [...missing, ...mismatched];
}

export function generateShoppingList(
  db: DB,
  adminUserId: number,
  batchId: number,
  now: Date = new Date(),
): ShoppingListSnapshot {
  const nowIso = now.toISOString();

  const tx = db.transaction((): ShoppingListSnapshot => {
    const batch = db
      .prepare(
        `SELECT b.id, b.store_id, b.status, s.owner_id
         FROM batches b
         JOIN stores s ON s.id = b.store_id
         WHERE b.id = ?`,
      )
      .get(batchId) as { id: number; store_id: number; status: string; owner_id: number } | undefined;

    if (!batch) {
      throw new DomainError('PO tidak ditemukan.', 404, 'BATCH_NOT_FOUND');
    }
    if (batch.owner_id !== adminUserId) {
      throw new DomainError('Anda tidak berhak mengakses PO toko lain.', 403, 'FORBIDDEN');
    }
    if (batch.status !== 'closed' && batch.status !== 'production') {
      throw new DomainError(
        'Daftar belanja baru bisa dibuat setelah PO ditutup.',
        409,
        'BATCH_NOT_CLOSED',
      );
    }

    const activeOrdersRow = db
      .prepare(
        `SELECT COUNT(*) as cnt
         FROM orders
         WHERE batch_id = ? AND status IN ('dp_paid', 'paid', 'ready', 'picked_up')`,
      )
      .get(batch.id) as { cnt: number };

    const reserved = listReservedStock(db, batch.store_id, batch.id);
    // Bahan yang sudah dipotong saat produksi PO ini dimulai tetap dihitung sebagai miliknya.
    const ownTaken = db
      .prepare('SELECT taken_qty FROM batch_stock_usage WHERE batch_id = ? AND ingredient_id = ?')
      .pluck();

    let totalEstimatedCost = 0;
    const computedItems: ShoppingListSnapshotItem[] = listIngredientNeeds(db, batch.id).map((row) => {
      const requiredQty = roundQty(row.required_qty);
      const ownedQty = row.stock_qty + ((ownTaken.get(batch.id, row.ingredient_id) as number | undefined) ?? 0);
      const reservedQty = roundQty(Math.min(ownedQty, reserved.get(row.ingredient_id) ?? 0));
      const stockQty = roundQty(ownedQty - reservedQty);
      const toBuyQty = roundQty(Math.max(0, requiredQty - stockQty));
      // Integer Rupiah rounded up so UMKM never under-budgets
      const estimatedCost = toBuyQty > 0 ? Math.ceil(toBuyQty * row.unit_cost) : 0;
      totalEstimatedCost += estimatedCost;

      return {
        ingredientId: row.ingredient_id,
        ingredientName: row.ingredient_name,
        unit: row.ingredient_unit,
        unitCost: row.unit_cost,
        requiredQty,
        stockQty,
        reservedQty,
        toBuyQty,
        estimatedCost,
      };
    });

    const slRes = db
      .prepare(
        `INSERT INTO shopping_lists (batch_id, generated_at, total_estimated_cost)
         VALUES (?, ?, ?)`,
      )
      .run(batch.id, nowIso, totalEstimatedCost);

    const shoppingListId = Number(slRes.lastInsertRowid);

    const insertItemStmt = db.prepare(
      `INSERT INTO shopping_list_items (
         shopping_list_id, ingredient_id, required_qty, stock_qty, reserved_qty, to_buy_qty, estimated_cost
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const item of computedItems) {
      insertItemStmt.run(
        shoppingListId,
        item.ingredientId,
        item.requiredQty,
        item.stockQty,
        item.reservedQty,
        item.toBuyQty,
        item.estimatedCost,
      );
    }

    return {
      id: shoppingListId,
      batchId: batch.id,
      generatedAt: nowIso,
      totalEstimatedCost,
      activeOrderCount: activeOrdersRow.cnt,
      items: computedItems,
    };
  });

  return tx.immediate();
}

export function verifyPickupCode(db: DB, adminUserId: number, rawCode: string) {
  const code = rawCode.trim().toUpperCase();
  if (!code || code.length !== 6) {
    throw new DomainError('Kode ambil terdiri dari 6 huruf atau angka.', 400, 'INVALID_PICKUP_CODE');
  }

  const nowIso = new Date().toISOString();

  const tx = db.transaction(() => {
    const order = db
      .prepare(
        `SELECT o.id, o.code, o.buyer_id, o.source, o.status, o.pickup_code, o.total_amount, o.paid_amount,
                COALESCE(o.customer_name, u.name) as buyer_name,
                s.owner_id as store_owner_id
         FROM orders o
         JOIN users u ON u.id = o.buyer_id
         JOIN batches b ON b.id = o.batch_id
         JOIN stores s ON s.id = b.store_id
         WHERE o.pickup_code = ?`,
      )
      .get(code) as
      | {
          id: number;
          code: string;
          buyer_id: number;
          source: 'app' | 'whatsapp';
          status: string;
          pickup_code: string;
          total_amount: number;
          paid_amount: number;
          buyer_name: string;
          store_owner_id: number;
        }
      | undefined;

    if (!order) {
      throw new DomainError(`Kode ambil "${code}" tidak ditemukan.`, 404, 'PICKUP_NOT_FOUND');
    }
    if (order.store_owner_id !== adminUserId) {
      throw new DomainError('Kode ambil ini bukan milik toko Anda.', 403, 'FORBIDDEN');
    }
    if (order.status === 'picked_up') {
      throw new DomainError(`Pesanan ${order.code} sudah ditandai diambil sebelumnya.`, 409, 'ALREADY_PICKED_UP');
    }
    if (order.status === 'cancelled') {
      throw new DomainError(`Pesanan ${order.code} sudah dibatalkan.`, 409, 'ORDER_CANCELLED');
    }
    if (order.status === 'pending_payment' || order.status === 'dp_paid') {
      throw new DomainError(
        `Pesanan ${order.code} belum lunas (sisa Rp ${(order.total_amount - order.paid_amount).toLocaleString('id-ID')}).`,
        409,
        'ORDER_NOT_PAID',
      );
    }

    db.prepare(`UPDATE orders SET status = 'picked_up' WHERE id = ?`).run(order.id);

    if (order.source === 'app') {
      createNotification(
        db,
        order.buyer_id,
        'order_picked_up',
        `Pesanan ${order.code} telah diambil`,
        'Terima kasih telah memesan! Selamat menikmati hidangan.',
        `/orders/${order.id}`,
        nowIso,
      );
    }

    return {
      orderId: order.id,
      orderCode: order.code,
      pickupCode: order.pickup_code,
      buyerName: order.buyer_name,
      status: 'picked_up' as const,
    };
  });

  return tx.immediate();
}

/**
 * Generates dynamic closing-soon (< 1 hour) notifications for buyers who placed orders
 * on currently open batches approaching close_at. Idempotent per (user, batch).
 */
export function ensureClosingSoonNotifications(db: DB, userId: number, now: Date = new Date()) {
  const nowIso = now.toISOString();
  const oneHourLaterIso = new Date(now.getTime() + 60 * 60 * 1000).toISOString();

  const closingBatches = db
    .prepare(
      `SELECT DISTINCT b.id, b.name, b.close_at
       FROM orders o
       JOIN batches b ON b.id = o.batch_id
       WHERE o.buyer_id = ?
         AND o.source = 'app'
         AND o.status != 'cancelled'
         AND b.status = 'open'
         AND b.close_at > ?
         AND b.close_at <= ?`,
    )
    .all(userId, nowIso, oneHourLaterIso) as Array<{ id: number; name: string; close_at: string }>;

  for (const b of closingBatches) {
    const link = `/batches/${b.id}`;
    const existing = db
      .prepare(`SELECT id FROM notifications WHERE user_id = ? AND type = 'batch_closing_soon' AND link = ?`)
      .get(userId, link);
    if (!existing) {
      createNotification(
        db,
        userId,
        'batch_closing_soon',
        'PO segera tutup dalam < 1 jam!',
        `${b.name} akan segera ditutup. Pastikan pesanan dan bukti transfer Anda sudah lengkap.`,
        link,
        nowIso,
      );
    }
  }
}
