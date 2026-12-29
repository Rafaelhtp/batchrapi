import { mkdtempSync, rmSync } from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import path from 'path';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, type DB } from '../src/db/connection.ts';
import { refreshDemoDates, seedDatabase } from '../src/db/seed.ts';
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

  afterEach(async () => {
    await new Promise((resolve) => server!.close(resolve));
    rmSync(uploads, { recursive: true, force: true });
  });

  const get = async (db: DB, url: string) => {
    uploads = mkdtempSync(path.join(tmpdir(), 'takar-'));
    const app = express();
    app.use(createApiRouter(db, uploads));
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const res = await fetch(`http://127.0.0.1:${(server!.address() as AddressInfo).port}${url}`);
    return (await res.json()) as { batches: Array<{ close_at: string; products: Array<{ image_url: string }> }> };
  };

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
