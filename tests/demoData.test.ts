import { mkdtempSync, rmSync } from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import path from 'path';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, type DB } from '../src/db/connection.ts';
import { refreshDemoDates, seedDatabase } from '../src/db/seed.ts';
import { getBatchBreakEven } from '../src/server/breakEven.ts';
import { createApiRouter } from '../src/server/routes.ts';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const START = Date.parse('2027-01-06T03:17:00Z');

const seededAt = (ms: number): DB => {
  const db = createDatabase(':memory:');
  seedDatabase(db, { now: new Date(ms) });
  return db;
};
const openPos = (db: DB) =>
  db.prepare(`SELECT open_at, close_at, pickup_start FROM batches WHERE status = 'open'`).all() as Array<{
    open_at: string;
    close_at: string;
    pickup_start: string;
  }>;

describe('Data contoh', () => {
  it('PO contoh tetap bisa dipesan kapan pun juri membukanya', () => {
    const db = seededAt(START);
    // Termasuk server yang tertidur beberapa hari di antara dua kunjungan.
    for (const hours of [1, 30, 31, 100, 24 * 14 + 5, 24 * 22]) {
      const now = START + hours * HOUR;
      refreshDemoDates(db, new Date(now));
      const pos = openPos(db);
      expect(pos).toHaveLength(2);
      for (const po of pos) {
        expect(Date.parse(po.open_at)).toBeLessThanOrEqual(now);
        expect(Date.parse(po.close_at)).toBeGreaterThan(now + 12 * HOUR);
        expect(Date.parse(po.close_at)).toBeLessThan(now + 3 * DAY);
        expect(Date.parse(po.pickup_start)).toBeGreaterThan(Date.parse(po.close_at));
      }
    }
  });

  it('riwayat pesanan contoh ikut maju, tetapi tidak pernah melewati waktu sekarang', () => {
    const db = seededAt(START);
    const now = new Date(START + 14 * DAY);
    refreshDemoDates(db, now);
    const times = db
      .prepare(
        `SELECT created_at as t FROM orders UNION ALL SELECT created_at FROM payments
         UNION ALL SELECT verified_at FROM payments WHERE verified_at IS NOT NULL
         UNION ALL SELECT generated_at FROM shopping_lists UNION ALL SELECT created_at FROM notifications`,
      )
      .all() as Array<{ t: string }>;
    expect(times.length).toBeGreaterThan(10);
    for (const { t } of times) {
      expect(Date.parse(t)).toBeLessThanOrEqual(now.getTime());
      expect(Date.parse(t)).toBeGreaterThan(now.getTime() - 5 * DAY);
    }
  });

  it('PO toko lain dan pesanan pembeli sungguhan tidak ikut digeser', () => {
    const db = seededAt(START);
    const created = new Date(START + HOUR).toISOString();
    const { id: userId } = db.prepare(`SELECT id FROM users WHERE email = 'nadia@pembeli.id'`).get() as { id: number };
    const storeId = db
      .prepare(`INSERT INTO stores (owner_id, name, slug, created_at) VALUES (?, 'Dapur Lain', 'dapur-lain', ?)`)
      .run(userId, created).lastInsertRowid;
    const insertBatch = db.prepare(
      `INSERT INTO batches (store_id, name, open_at, close_at, pickup_start, pickup_end, max_quota, status, created_at)
       SELECT ?, name, open_at, close_at, pickup_start, pickup_end, max_quota, status, created_at FROM batches ORDER BY id LIMIT 1`,
    );
    const otherId = insertBatch.run(storeId).lastInsertRowid;
    const other = () => db.prepare('SELECT * FROM batches WHERE id = ?').get(otherId);
    const orderId = db
      .prepare(
        `INSERT INTO orders (batch_id, buyer_id, code, status, payment_mode, total_amount, dp_amount, pickup_slot_id, pickup_code, idempotency_key, created_at)
         SELECT batch_id, buyer_id, 'PO-JURI', 'dp_paid', payment_mode, total_amount, dp_amount, pickup_slot_id, 'JURI01', 'juri-1', ? FROM orders ORDER BY id LIMIT 1`,
      )
      .run(created).lastInsertRowid;

    const before = other();
    refreshDemoDates(db, new Date(START + 14 * DAY));
    expect(other()).toEqual(before);
    expect(db.prepare('SELECT created_at FROM orders WHERE id = ?').get(orderId)).toEqual({ created_at: created });
  });

  it('kuota dan jam ambil yang terisi sama dengan jumlah pesanannya', () => {
    const db = seededAt(START);
    const live = `o.status != 'cancelled'`;
    const rows = db
      .prepare(
        `SELECT b.name, b.booked_quota as filled,
                (SELECT COALESCE(SUM(oi.qty), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.batch_id = b.id AND ${live}) as ordered
         FROM batches b
         UNION ALL
         SELECT 'produk ' || bp.id, bp.booked_qty,
                (SELECT COALESCE(SUM(oi.qty), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.batch_product_id = bp.id AND ${live})
         FROM batch_products bp
         UNION ALL
         SELECT 'jam ' || ps.id, ps.booked_count, (SELECT COUNT(*) FROM orders o WHERE o.pickup_slot_id = ps.id AND ${live})
         FROM pickup_slots ps`,
      )
      .all() as Array<{ name: string; filled: number; ordered: number }>;
    expect(rows).toHaveLength(3 + 6 + 9);
    for (const row of rows) expect(row, row.name).toMatchObject({ filled: row.ordered });
    // Satu jam ambil sengaja penuh supaya tampilannya terlihat, dan tidak ada yang melebihi kapasitas.
    const slots = db.prepare('SELECT booked_count as n, capacity as cap FROM pickup_slots').all() as Array<{ n: number; cap: number }>;
    expect(slots.filter((s) => s.n === s.cap)).toHaveLength(1);
    expect(slots.every((s) => s.n > 0 && s.n <= s.cap)).toBe(true);
  });

  it('uang yang tercatat di pesanan contoh sama dengan pembayaran dan isi pesanannya', () => {
    const db = seededAt(START);
    const orders = db
      .prepare(
        `SELECT o.code, o.total_amount as total, o.paid_amount as paid,
                (SELECT SUM(subtotal) FROM order_items WHERE order_id = o.id) as items,
                (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE order_id = o.id AND status = 'verified') as verified
         FROM orders o`,
      )
      .all() as Array<{ code: string; total: number; paid: number; items: number; verified: number }>;
    for (const o of orders) expect(o, o.code).toMatchObject({ items: o.total, verified: o.paid });
  });

  it('PO contoh yang sedang buka sudah untung, karena itu yang pertama dilihat juri', () => {
    const db = seededAt(START);
    const open = db.prepare(`SELECT id FROM batches WHERE status = 'open'`).all() as Array<{ id: number }>;
    expect(open).toHaveLength(2);
    for (const { id } of open) expect(getBatchBreakEven(db, id).current!.profit).toBeGreaterThan(0);
  });

  it('jam ambil selalu bulat dan di jam kerja, jam berapa pun datanya dibuat', () => {
    for (const hour of [0, 5, 11, 18, 23]) {
      const db = seededAt(START + hour * HOUR);
      const slots = db.prepare('SELECT start_time, end_time FROM pickup_slots').all() as Array<{ start_time: string; end_time: string }>;
      for (const iso of slots.flatMap((s) => [s.start_time, s.end_time])) {
        const wib = new Date(Date.parse(iso) + 7 * HOUR);
        expect(wib.getUTCMinutes()).toBe(0);
        expect(wib.getUTCHours()).toBeGreaterThanOrEqual(9);
        expect(wib.getUTCHours()).toBeLessThanOrEqual(21);
      }
    }
  });
});

describe('Data contoh lewat API', () => {
  let server: Server | undefined;
  let uploads: string;
  let base: string;

  afterEach(async () => {
    await new Promise((resolve) => server!.close(resolve));
    rmSync(uploads, { recursive: true, force: true });
  });

  const serve = async (db: DB) => {
    uploads = mkdtempSync(path.join(tmpdir(), 'takar-'));
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter(db, uploads));
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  };
  const get = async (db: DB, url: string) => {
    await serve(db);
    const res = await fetch(`${base}/api${url}`);
    return (await res.json()) as { batches: Array<{ close_at: string; products: Array<{ image_url: string }> }> };
  };
  const login = async (email: string) => {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'demo1234' }),
    });
    return res.headers.get('set-cookie')!.split(';')[0];
  };

  it('bukti transfer contoh berupa struk sesuai nominalnya, dan hanya bisa dibuka penjual dan pembelinya', async () => {
    const db = seededAt(Date.now());
    await serve(db);
    const [sari, rina, andi, nadia] = await Promise.all(
      ['sari@takar.test', 'rina@takar.test', 'andi@pembeli.id', 'nadia@pembeli.id'].map(login),
    );
    const open = (url: string, cookie = '') => fetch(base + url, { headers: { Cookie: cookie } });

    const { payments } = (await (await open('/api/admin/payments', sari)).json()) as {
      payments: Array<{ order_code: string; type: string; amount: number; proof_url: string }>;
    };
    const proofs = payments.filter((p) => p.proof_url);
    expect(proofs.length).toBeGreaterThanOrEqual(6);
    for (const p of proofs) {
      const res = await open(p.proof_url, sari);
      expect(res.headers.get('content-type')).toContain('image/svg+xml');
      const svg = await res.text();
      expect(svg).toContain(`Rp ${p.amount.toLocaleString('id-ID')}<`);
      expect(svg).toContain('Dapur Bu Sari');
    }
    // DP dan pelunasan pesanan yang sama punya struknya masing-masing.
    const d404 = proofs.filter((p) => p.order_code === 'PO-20261224-D404');
    expect(new Set(d404.map((p) => p.proof_url)).size).toBe(2);

    const andiProof = proofs.find((p) => p.order_code === 'PO-20261224-A101')!.proof_url;
    expect((await open(andiProof, andi)).status).toBe(200);
    expect((await open(andiProof, nadia)).status).toBe(404);
    expect((await open(andiProof, rina)).status).toBe(404);
    expect((await open(andiProof)).status).toBe(401);
  });

  it('beranda menampilkan PO yang masih buka walau datanya dibuat dua minggu lalu', async () => {
    const { batches } = await get(seededAt(Date.now() - 14 * DAY), '/batches?status=open');
    expect(batches).toHaveLength(2);
    for (const b of batches) expect(Date.parse(b.close_at)).toBeGreaterThan(Date.now());
  });

  it('kartu PO di beranda tidak memakai foto sampul yang sama', async () => {
    const { batches } = await get(seededAt(Date.now()), '/batches');
    const covers = batches.map((b) => b.products[0].image_url);
    expect(covers).toHaveLength(3);
    expect(new Set(covers).size).toBe(3);
  });
});
