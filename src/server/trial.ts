import crypto from 'crypto';
import type { DB } from '../db/connection.ts';
import { SEED_IMAGES } from '../db/seed.ts';
import type { TrialStatus } from '../lib/trial.ts';
import { getBatchBreakEven } from './breakEven.ts';
import { atomicCheckout, createWhatsAppOrder, DomainError, submitPayment } from './domain.ts';

/**
 * Mode coba: setiap pengunjung mendapat dapur contoh miliknya sendiri, lalu menjalankan alur PO
 * lewat fungsi yang sama dengan toko sungguhan. Tokonya tidak tampil di katalog publik.
 */

const MAX_TRIALS = 200;
// Sama dengan masa berlaku sesi login.
const TRIAL_DAYS = 7;
// Domain .invalid tidak pernah bisa dimiliki siapa pun, jadi tidak ada email sungguhan yang terpakai.
const TRIAL_DOMAIN = 'coba.invalid';

const PAID_STATUSES = `('dp_paid', 'paid', 'ready', 'picked_up')`;

const BUYERS = [
  { key: 'nadia', name: 'Nadia Kusuma' },
  { key: 'andi', name: 'Andi Pratama' },
  { key: 'dewi', name: 'Dewi Lestari' },
] as const;

type BuyerKey = (typeof BUYERS)[number]['key'];

/** `qty` berurutan sesuai produk di PO: [produk pertama, produk kedua]. */
type SampleOrder = { key: string; qty: [number, number] } & (
  | { via: 'whatsapp'; name: string; received: 'dp' | 'full' }
  | { via: 'app'; buyer: BuyerKey; mode: 'dp' | 'full'; short?: boolean }
);

const SAMPLE_ORDERS: SampleOrder[] = [
  { key: 'ratna', via: 'whatsapp', name: 'Ibu Ratna', received: 'dp', qty: [4, 0] },
  { key: 'budi', via: 'whatsapp', name: 'Pak Budi', received: 'full', qty: [2, 1] },
  { key: 'nadia', via: 'app', buyer: 'nadia', mode: 'dp', qty: [0, 2] },
  { key: 'andi', via: 'app', buyer: 'andi', mode: 'full', qty: [5, 0] },
  // Bukti transfernya sengaja kurang, supaya pemeriksaan pembayaran benar-benar perlu dilakukan.
  { key: 'dewi', via: 'app', buyer: 'dewi', mode: 'dp', qty: [0, 3], short: true },
];
const SHORT_SUFFIX = ':kurang';
const SHORT_BY = 50000;

const emailOf = (key: string, token: string) => `${key}-${token}@${TRIAL_DOMAIN}`;

/** Menghapus toko coba beserta isinya. Urutannya mengikuti relasi RESTRICT di skema. */
function deleteTrialStore(db: DB, storeId: number) {
  const store = db
    .prepare(
      `SELECT s.id, u.email FROM stores s JOIN users u ON u.id = s.owner_id WHERE s.id = ? AND s.is_trial = 1`,
    )
    .get(storeId) as { id: number; email: string } | undefined;
  if (!store) return;

  db.prepare('DELETE FROM orders WHERE batch_id IN (SELECT id FROM batches WHERE store_id = ?)').run(store.id);
  db.prepare('DELETE FROM batches WHERE store_id = ?').run(store.id);
  db.prepare('DELETE FROM recipes WHERE product_id IN (SELECT id FROM products WHERE store_id = ?)').run(store.id);
  db.prepare('DELETE FROM products WHERE store_id = ?').run(store.id);
  db.prepare('DELETE FROM ingredients WHERE store_id = ?').run(store.id);
  db.prepare('DELETE FROM stores WHERE id = ?').run(store.id);

  // Akun coba yang sempat memesan di toko sungguhan dibiarkan, supaya pesanan toko itu tidak ikut hilang.
  const removeUser = db.prepare(
    'DELETE FROM users WHERE email = ? AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.buyer_id = users.id)',
  );
  const token = store.email.slice(store.email.indexOf('-') + 1, store.email.indexOf('@'));
  for (const key of ['juri', ...BUYERS.map((b) => b.key)]) removeUser.run(emailOf(key, token));
}

function removeOldTrials(db: DB, now: Date) {
  const cutoff = new Date(now.getTime() - TRIAL_DAYS * 24 * 3600 * 1000).toISOString();
  const old = db
    .prepare(
      `SELECT id FROM stores
       WHERE is_trial = 1
         AND (created_at < ? OR id NOT IN (SELECT id FROM stores WHERE is_trial = 1 ORDER BY id DESC LIMIT ?))`,
    )
    .all(cutoff, MAX_TRIALS - 1) as Array<{ id: number }>;
  for (const { id } of old) deleteTrialStore(db, id);
}

/** Membuat dapur contoh berisi bahan, resep, dan produk, tetapi belum ada PO. Mengembalikan id pemiliknya. */
export function startTrial(db: DB, replaceStoreId: number | null = null, now: Date = new Date()): number {
  const nowIso = now.toISOString();
  const token = crypto.randomBytes(6).toString('hex');

  const tx = db.transaction((): number => {
    if (replaceStoreId) deleteTrialStore(db, replaceStoreId);
    removeOldTrials(db, now);

    // Kata sandi kosong tidak pernah lolos verifyPassword, jadi akun ini hanya bisa dipakai lewat sesinya.
    const insertUser = db.prepare(
      `INSERT INTO users (email, password_hash, name, role, phone, created_at) VALUES (?, '', ?, ?, ?, ?)`,
    );
    const ownerId = Number(insertUser.run(emailOf('juri', token), 'Penjual Coba', 'admin', '', nowIso).lastInsertRowid);
    for (const buyer of BUYERS) insertUser.run(emailOf(buyer.key, token), buyer.name, 'buyer', '', nowIso);

    const storeId = Number(
      db
        .prepare(
          `INSERT INTO stores (owner_id, name, slug, city, description, whatsapp, logo_url, dp_percentage, bank_info, is_trial, created_at)
           VALUES (?, 'Dapur Coba', ?, 'Bandung', 'Dapur contoh untuk mencoba BatchRapi.', '', ?, 50, 'BCA 0000000000 a.n. Dapur Coba (contoh)', 1, ?)`,
        )
        .run(ownerId, `coba-${token}`, SEED_IMAGES.dimsumAyam, nowIso).lastInsertRowid,
    );

    const insertIngredient = db.prepare(
      `INSERT INTO ingredients (store_id, name, unit, current_stock, unit_cost, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const ingredient = (name: string, unit: string, stock: number, unitCost: number) => ({
      id: Number(insertIngredient.run(storeId, name, unit, stock, unitCost, nowIso).lastInsertRowid),
      unit,
    });
    const ayam = ingredient('Paha Ayam Giling', 'gram', 1000, 68);
    const udang = ingredient('Udang Kupas', 'gram', 400, 145);
    const kulit = ingredient('Kulit Dimsum', 'lembar', 100, 350);
    const tapioka = ingredient('Tepung Tapioka', 'gram', 500, 20);
    const telur = ingredient('Telur Ayam', 'butir', 12, 2600);
    const terigu = ingredient('Tepung Terigu', 'gram', 1000, 18);
    const gula = ingredient('Gula Halus', 'gram', 500, 22);
    const santan = ingredient('Santan Kental', 'ml', 200, 35);
    const pandan = ingredient('Pasta Pandan', 'ml', 50, 180);

    const product = (
      name: string,
      description: string,
      unit: string,
      price: number,
      image: string,
      recipe: Array<[{ id: number; unit: string }, number]>,
    ) => {
      const productId = Number(
        db
          .prepare(
            `INSERT INTO products (store_id, name, description, unit, price, image_url, is_active, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
          )
          .run(storeId, name, description, unit, price, image, nowIso).lastInsertRowid,
      );
      const recipeId = Number(
        db.prepare('INSERT INTO recipes (product_id, yield_qty, yield_unit) VALUES (?, 1, ?)').run(productId, unit)
          .lastInsertRowid,
      );
      const insertRow = db.prepare(
        'INSERT INTO recipe_ingredients (recipe_id, ingredient_id, qty, unit) VALUES (?, ?, ?, ?)',
      );
      for (const [ing, qty] of recipe) insertRow.run(recipeId, ing.id, qty, ing.unit);
    };
    product('Dimsum Ayam Udang (Isi 10)', 'Dimsum ayam udang dengan chili oil.', 'pack', 48000, SEED_IMAGES.dimsumAyam, [
      [ayam, 250],
      [udang, 100],
      [kulit, 10],
      [tapioka, 60],
    ]);
    product('Bolu Pandan Chiffon', 'Bolu pandan utuh ukuran 20 cm.', 'loyang', 85000, SEED_IMAGES.boluPandan, [
      [telur, 6],
      [terigu, 150],
      [gula, 140],
      [santan, 180],
      [pandan, 20],
    ]);

    return ownerId;
  });

  return tx.immediate();
}

export function isTrialStore(db: DB, storeId: number | null): boolean {
  if (!storeId) return false;
  return Boolean(db.prepare('SELECT 1 FROM stores WHERE id = ? AND is_trial = 1').get(storeId));
}

interface TrialBatch {
  id: number;
  name: string;
  status: string;
}

const latestBatch = (db: DB, storeId: number) =>
  db.prepare('SELECT id, name, status FROM batches WHERE store_id = ? ORDER BY id DESC LIMIT 1').get(storeId) as
    | TrialBatch
    | undefined;

const sampleKey = (batchId: number, key: string) => `coba:${batchId}:${key}`;

/** Memasukkan pesanan contoh lewat checkout yang asli, jadi kuota, slot, dan DP-nya ikut dihitung. */
export function addSampleOrders(db: DB, storeId: number): { batchId: number; created: number } {
  const tx = db.transaction(() => {
    const store = db
      .prepare('SELECT s.owner_id, u.email FROM stores s JOIN users u ON u.id = s.owner_id WHERE s.id = ? AND s.is_trial = 1')
      .get(storeId) as { owner_id: number; email: string } | undefined;
    if (!store) throw new DomainError('Pesanan contoh hanya tersedia di mode coba.', 403, 'NOT_TRIAL');
    const batch = latestBatch(db, storeId);
    if (!batch) throw new DomainError('Buat PO dulu sebelum mendatangkan pesanan.', 409, 'NO_BATCH');
    if (batch.status !== 'open') throw new DomainError('PO ini sudah ditutup. Buka lagi untuk menerima pesanan.', 409, 'BATCH_CLOSED');

    const token = store.email.slice(store.email.indexOf('-') + 1, store.email.indexOf('@'));
    let created = 0;

    for (const sample of SAMPLE_ORDERS) {
      const key = sampleKey(batch.id, sample.key) + (sample.via === 'app' && sample.short ? SHORT_SUFFIX : '');
      if (db.prepare('SELECT 1 FROM orders WHERE idempotency_key = ?').get(key)) continue;

      // Juri bebas mengubah kuota dan produknya, jadi jumlah pesanan menyesuaikan sisa yang ada.
      const current = db.prepare('SELECT status, max_quota - booked_quota as rest FROM batches WHERE id = ?').get(batch.id) as {
        status: string;
        rest: number;
      };
      const slot = db
        .prepare('SELECT id FROM pickup_slots WHERE batch_id = ? AND booked_count < capacity ORDER BY start_time LIMIT 1')
        .get(batch.id) as { id: number } | undefined;
      if (current.status !== 'open' || !slot) break;

      const products = db
        .prepare('SELECT id, quota - booked_qty as rest FROM batch_products WHERE batch_id = ? ORDER BY id LIMIT 2')
        .all(batch.id) as Array<{ id: number; rest: number }>;
      const wanted = products.length === 1 ? [sample.qty[0] + sample.qty[1]] : sample.qty;
      let rest = current.rest;
      const items = products.flatMap((p, i) => {
        const qty = Math.min(wanted[i], p.rest, rest);
        if (qty <= 0) return [];
        rest -= qty;
        return [{ batchProductId: p.id, qty }];
      });
      if (items.length === 0) continue;

      const base = { batchId: batch.id, pickupSlotId: slot.id, items, idempotencyKey: key };
      if (sample.via === 'whatsapp') {
        createWhatsAppOrder(db, store.owner_id, {
          ...base,
          customerName: sample.name,
          customerPhone: '',
          received: sample.received,
        });
      } else {
        const buyer = db.prepare('SELECT id FROM users WHERE email = ?').get(emailOf(sample.buyer, token)) as { id: number };
        const order = atomicCheckout(db, buyer.id, { ...base, paymentMode: sample.mode });
        submitPayment(db, buyer.id, order.orderId, {
          type: sample.mode === 'dp' ? 'dp' : 'settlement',
          proofUrl: `/api/trial/proofs/${order.orderId}`,
        });
      }
      created += 1;
    }
    return { batchId: batch.id, created };
  });

  const result = tx.immediate();
  if (result.created === 0) {
    throw new DomainError('Tidak ada kuota atau jam ambil yang tersisa untuk pesanan contoh.', 409, 'QUOTA_EXCEEDED');
  }
  return result;
}

export function getTrialStatus(db: DB, storeId: number): TrialStatus {
  const batch = latestBatch(db, storeId);
  if (!batch) {
    return {
      batch: null,
      orders: 0,
      paidOrders: 0,
      samplesLoaded: false,
      pendingPayments: 0,
      hasShoppingList: false,
      unlistedOrders: 0,
      soldItems: 0,
      profit: null,
    };
  }

  const counts = db
    .prepare(
      `SELECT COUNT(*) as orders,
              COALESCE(SUM(status IN ${PAID_STATUSES}), 0) as paidOrders,
              COALESCE(SUM(idempotency_key LIKE ? || '%'), 0) as samples
       FROM orders WHERE batch_id = ? AND status != 'cancelled'`,
    )
    .get(sampleKey(batch.id, ''), batch.id) as { orders: number; paidOrders: number; samples: number };
  const { pending } = db
    .prepare(
      `SELECT COUNT(*) as pending FROM payments p JOIN orders o ON o.id = p.order_id
       WHERE o.batch_id = ? AND p.status = 'pending' AND o.status != 'cancelled'`,
    )
    .get(batch.id) as { pending: number };
  const list = db
    .prepare('SELECT generated_at FROM shopping_lists WHERE batch_id = ? ORDER BY generated_at DESC LIMIT 1')
    .get(batch.id) as { generated_at: string } | undefined;
  const breakEven = getBatchBreakEven(db, batch.id);

  return {
    batch,
    orders: counts.orders,
    paidOrders: counts.paidOrders,
    samplesLoaded: counts.samples > 0,
    pendingPayments: pending,
    hasShoppingList: Boolean(list),
    unlistedOrders: list ? countOrdersPaidAfter(db, batch.id, list.generated_at) : 0,
    soldItems: breakEven.soldItems,
    profit: breakEven.current?.profit ?? null,
  };
}

/** Pesanan yang pembayaran pertamanya baru diterima setelah daftar belanja dibuat, jadi bahannya belum ikut dihitung. */
export function countOrdersPaidAfter(db: DB, batchId: number, since: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM orders o
       WHERE o.batch_id = ? AND o.status IN ${PAID_STATUSES}
         AND (SELECT MIN(p.verified_at) FROM payments p WHERE p.order_id = o.id AND p.status = 'verified') > ?`,
    )
    .get(batchId, since) as { cnt: number };
  return row.cnt;
}

const escapeXml = (value: string) =>
  value.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
const rupiah = (value: number) => `Rp ${value.toLocaleString('id-ID')}`;

/** Gambar bukti transfer untuk pesanan contoh; null jika pesanannya bukan milik toko coba ini. */
export function renderSampleProof(db: DB, storeId: number, orderId: number): string | null {
  const row = db
    .prepare(
      `SELECT o.code, o.idempotency_key as key, p.amount, p.created_at, u.name
       FROM orders o
       JOIN payments p ON p.order_id = o.id
       JOIN users u ON u.id = o.buyer_id
       JOIN batches b ON b.id = o.batch_id
       WHERE o.id = ? AND b.store_id = ? AND o.idempotency_key LIKE 'coba:%'
       ORDER BY p.id LIMIT 1`,
    )
    .get(orderId, storeId) as { code: string; key: string; amount: number; created_at: string; name: string } | undefined;
  if (!row) return null;

  const transferred = row.key.endsWith(SHORT_SUFFIX) ? Math.max(1000, row.amount - SHORT_BY) : row.amount;
  const time = new Date(row.created_at).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const line = (y: number, label: string, value: string) =>
    `<text x="32" y="${y}" fill="#6b7280" font-size="15">${label}</text>` +
    `<text x="368" y="${y}" fill="#10201a" font-size="15" font-weight="600" text-anchor="end">${escapeXml(value)}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400" font-family="Arial, Helvetica, sans-serif">
<rect width="400" height="400" fill="#ffffff"/>
<rect width="400" height="64" fill="#1f6b3a"/>
<text x="32" y="40" fill="#ffffff" font-size="19" font-weight="700">Transfer Berhasil</text>
<text x="368" y="40" fill="#ffffff" font-size="14" font-weight="700" text-anchor="end">CONTOH</text>
<text x="200" y="116" fill="#6b7280" font-size="15" text-anchor="middle">Nominal transfer</text>
<text x="200" y="164" fill="#10201a" font-size="40" font-weight="700" text-anchor="middle">${rupiah(transferred)}</text>
<line x1="32" y1="200" x2="368" y2="200" stroke="#e3e5d8"/>
${line(238, 'Pengirim', row.name)}
${line(272, 'Penerima', 'Dapur Coba')}
${line(306, 'Berita', row.code)}
${line(340, 'Waktu', time)}
</svg>`;
}
