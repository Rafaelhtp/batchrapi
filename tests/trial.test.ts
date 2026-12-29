import { mkdtempSync, rmSync } from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import path from 'path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, type DB } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { currentStep, type TrialStatus } from '../src/lib/trial.ts';
import { atomicCheckout } from '../src/server/domain.ts';
import { createApiRouter } from '../src/server/routes.ts';
import { startTrial } from '../src/server/trial.ts';

const HOUR = 3600 * 1000;
const inHours = (h: number) => new Date(Date.now() + h * HOUR).toISOString();

let db: DB;
let uploads: string;
let server: Server;
let base: string;

beforeEach(async () => {
  db = createDatabase(':memory:');
  seedDatabase(db);
  uploads = mkdtempSync(path.join(tmpdir(), 'takar-'));
  const app = express();
  app.use(express.json());
  app.use(createApiRouter(db, uploads));
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(uploads, { recursive: true, force: true });
});

const request = (method: string, url: string, cookie?: string, body?: unknown) =>
  fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const call = async (method: string, url: string, cookie?: string, body?: unknown) => {
  const res = await request(method, url, cookie, body);
  return { status: res.status, body: await res.json() };
};
const start = async (cookie?: string) =>
  (await request('POST', '/trial/start', cookie)).headers.getSetCookie()[0].split(';')[0];
const status = async (cookie: string): Promise<TrialStatus> => (await call('GET', '/trial/status', cookie)).body.status;
const count = (table: string) => (db.prepare(`SELECT COUNT(*) as n FROM ${table}`).get() as { n: number }).n;

const createBatch = async (cookie: string, over: { maxQuota?: number; quota?: number; only?: number } = {}) => {
  const { products } = (await call('GET', '/admin/products', cookie)).body;
  const chosen = products.sort((a: { id: number }, b: { id: number }) => a.id - b.id).slice(0, over.only ?? 2);
  const res = await call('POST', '/admin/batches', cookie, {
    name: 'Open PO Akhir Pekan',
    openAt: inHours(-1),
    closeAt: inHours(48),
    pickupStart: inHours(64),
    pickupEnd: inHours(68),
    maxQuota: over.maxQuota ?? 40,
    dpPercentage: 50,
    costs: { utilities: 50000, labor: 100000, other: 30000 },
    products: chosen.map((p: { id: number }) => ({ productId: p.id, quota: over.quota ?? 20 })),
    pickupSlots: [{ startTime: inHours(64), endTime: inHours(66), capacity: 10 }],
  });
  expect(res.status).toBe(201);
  return res.body.id as number;
};

describe('Mode coba', () => {
  it('menjalankan alur penuh: PO, pesanan, pembayaran, bahan, lalu laba', async () => {
    const juri = await start();
    expect(currentStep(await status(juri))).toBe('buat');

    const id = await createBatch(juri);
    expect(currentStep(await status(juri))).toBe('terima');

    expect((await call('POST', '/trial/orders', juri)).body).toEqual({ batchId: id, created: 5 });
    expect(await status(juri)).toMatchObject({ orders: 5, paidOrders: 2, pendingPayments: 3, samplesLoaded: true });
    expect(currentStep(await status(juri))).toBe('bayar');

    const { payments } = (await call('GET', '/admin/payments?status=pending', juri)).body;
    expect(payments).toHaveLength(3);
    for (const p of payments) {
      const proof = await (await request('GET', p.proof_url.replace('/api', ''), juri)).text();
      const matches = proof.includes(`Rp ${p.amount.toLocaleString('id-ID')}`);
      expect(matches).toBe(p.buyer_name !== 'Dewi Lestari');
      const decision = matches ? { decision: 'verified' } : { decision: 'rejected', note: 'Nominal kurang' };
      expect((await call('POST', `/admin/payments/${p.id}/verify`, juri, decision)).status).toBe(200);
    }
    expect(currentStep(await status(juri))).toBe('bahan');

    expect((await call('POST', `/admin/batches/${id}/shopping-list`, juri)).status).toBe(409);
    await call('PATCH', `/admin/batches/${id}/status`, juri, { status: 'closed' });
    const list = (await call('POST', `/admin/batches/${id}/shopping-list`, juri)).body.shoppingList;
    const need = (rows: typeof list.items, name: string) => rows.find((i: { ingredientName: string }) => i.ingredientName === name);
    // 11 dimsum yang sudah dibayar x 250 gram, stok 1.000 gram
    expect(need(list.items, 'Paha Ayam Giling')).toMatchObject({ requiredQty: 2750, toBuyQty: 1750, estimatedCost: 119000 });

    const end = await status(juri);
    expect(currentStep(end)).toBe('laba');
    // 11 dimsum dan 3 bolu: 11 x 11.800 + 3 x 53.720 - 180.000. Semua pesanan yang dibayar sudah masuk daftar belanja.
    expect(end).toMatchObject({ profit: 110960, soldItems: 14, pendingPayments: 0, unlistedOrders: 0 });
  });

  it('pesanan yang dibayar setelah daftar belanja dibuat dilaporkan sampai bahannya dihitung ulang', async () => {
    const juri = await start();
    const id = await createBatch(juri);
    await call('POST', '/trial/orders', juri);
    await call('PATCH', `/admin/batches/${id}/status`, juri, { status: 'closed' });
    await call('POST', `/admin/batches/${id}/shopping-list`, juri);
    const { payments } = (await call('GET', '/admin/payments?status=pending', juri)).body;
    await call('POST', `/admin/payments/${payments[0].id}/verify`, juri, { decision: 'verified' });
    expect((await call('GET', `/admin/batches/${id}/shopping-list`, juri)).body.unlistedOrders).toBe(1);
    await call('POST', `/admin/batches/${id}/shopping-list`, juri);
    expect((await status(juri)).unlistedOrders).toBe(0);
  });

  it('tidak tampil di katalog publik, tetapi halaman PO-nya tetap bisa dibuka', async () => {
    const before = (await call('GET', '/stores')).body.stores.length;
    const batches = (await call('GET', '/batches')).body.batches.length;
    const id = await createBatch(await start());
    expect((await call('GET', '/stores')).body.stores).toHaveLength(before);
    expect((await call('GET', '/batches')).body.batches).toHaveLength(batches);
    expect((await call('GET', `/batches/${id}`)).status).toBe(200);
  });

  it('data tiap juri terpisah dan bukti transfernya tidak bisa dibuka juri lain', async () => {
    const [a, b] = [await start(), await start()];
    const id = await createBatch(a);
    await call('POST', '/trial/orders', a);
    expect((await status(b)).batch).toBeNull();
    expect((await call('GET', `/admin/batches/${id}`, b)).status).toBe(404);
    const proof = (await call('GET', '/admin/payments?status=pending', a)).body.payments[0].proof_url.replace('/api', '');
    expect((await request('GET', proof, a)).headers.get('content-type')).toContain('image/svg+xml');
    expect((await request('GET', proof, b)).status).toBe(404);
    expect((await request('GET', proof)).status).toBe(401);
  });

  it('toko sungguhan tidak bisa mendatangkan pesanan contoh, dan akun coba tidak bisa dimasuki dengan kata sandi', async () => {
    const res = await request('POST', '/auth/login', undefined, { email: 'sari@takar.test', password: 'demo1234' });
    const sari = res.headers.getSetCookie()[0].split(';')[0];
    expect((await call('POST', '/trial/orders', sari)).status).toBe(403);
    expect((await call('POST', '/trial/orders')).status).toBe(401);

    const juri = await start();
    const { email } = (await call('GET', '/auth/me', juri)).body.user;
    expect((await call('POST', '/auth/login', undefined, { email, password: 'x' })).status).toBe(401);
  });

  it('pesanan contoh menyesuaikan kuota kecil dan tidak masuk dua kali', async () => {
    const juri = await start();
    expect((await call('POST', '/trial/orders', juri)).status).toBe(409);
    const id = await createBatch(juri, { only: 1, quota: 8, maxQuota: 7 });
    expect((await call('POST', '/trial/orders', juri)).body.created).toBe(2);
    const { batch } = (await call('GET', `/admin/batches/${id}`, juri)).body;
    expect(batch).toMatchObject({ booked_quota: 7, status: 'closed' });
    expect(currentStep(await status(juri))).toBe('bahan');
    expect((await call('POST', '/trial/orders', juri)).status).toBe(409);
    expect((await status(juri)).orders).toBe(2);
  });

  it('memulai ulang menghapus dapur coba lama tanpa menyentuh data toko lain', async () => {
    const tables = ['users', 'stores', 'batches', 'orders', 'payments', 'ingredients', 'recipes', 'shopping_lists', 'notifications'];
    const fresh = tables.map(count);
    let juri = await start();
    const trialOnly = tables.map(count);
    const id = await createBatch(juri);
    await call('POST', '/trial/orders', juri);
    await call('PATCH', `/admin/batches/${id}/status`, juri, { status: 'closed' });
    await call('POST', `/admin/batches/${id}/shopping-list`, juri);
    juri = await start(juri);
    expect(tables.map(count)).toEqual(trialOnly);
    expect((await status(juri)).batch).toBeNull();

    // Setelah 7 hari, dapur coba lama ikut dibersihkan saat ada yang mulai mencoba.
    startTrial(db, null, new Date(Date.now() + 8 * 24 * HOUR));
    expect(tables.map(count)).toEqual(trialOnly);
    expect(count('stores')).toBe(fresh[1] + 1);
  });

  it('pesanan akun coba di toko sungguhan tidak ikut terhapus', async () => {
    const ownerId = startTrial(db);
    const batch = db.prepare(`SELECT id FROM batches WHERE status = 'open' ORDER BY id LIMIT 1`).get() as { id: number };
    const item = db.prepare('SELECT id FROM batch_products WHERE batch_id = ? LIMIT 1').get(batch.id) as { id: number };
    const slot = db.prepare('SELECT id FROM pickup_slots WHERE batch_id = ? AND booked_count < capacity LIMIT 1').get(batch.id) as { id: number };
    const { orderId } = atomicCheckout(db, ownerId, {
      batchId: batch.id,
      pickupSlotId: slot.id,
      paymentMode: 'dp',
      items: [{ batchProductId: item.id, qty: 1 }],
    });
    const { id: storeId } = db.prepare('SELECT id FROM stores WHERE owner_id = ?').get(ownerId) as { id: number };
    startTrial(db, storeId);
    expect(db.prepare('SELECT 1 FROM stores WHERE id = ?').get(storeId)).toBeUndefined();
    expect(db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId)).toEqual({ status: 'pending_payment' });
  });
});
