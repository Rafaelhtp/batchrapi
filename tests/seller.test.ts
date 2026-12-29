import { mkdtempSync, rmSync } from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import path from 'path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase, type DB } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { nextSetupStep } from '../src/lib/setup.ts';
import { recordPayment } from '../src/server/domain.ts';
import { createApiRouter } from '../src/server/routes.ts';

const HOUR = 3600 * 1000;
const inHours = (h: number) => new Date(Date.now() + h * HOUR).toISOString();

let db: DB;
let server: Server;
let base: string;
let uploads: string;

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

const call = async (method: string, url: string, cookie = '', body?: unknown) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
};
const login = async (email: string) => (await call('POST', '/auth/login', '', { email, password: 'demo1234' })).cookie;
const registerSeller = async () =>
  (
    await call('POST', '/auth/register', '', {
      email: 'dewi@contoh.test',
      password: 'rahasia123',
      name: 'Ibu Dewi',
      phone: '081234567890',
      role: 'admin',
      storeName: 'Dapur Dewi',
      storeCity: 'Semarang',
    })
  ).cookie;
const product = (over = {}) => ({ name: 'Nastar', unit: 'toples', price: 60000, estimatedCost: 25000, ...over });
const batch = (productId: number, over = {}) => ({
  name: 'PO Nastar',
  openAt: inHours(-1),
  closeAt: inHours(48),
  pickupStart: inHours(64),
  pickupEnd: inHours(68),
  maxQuota: 20,
  products: [{ productId, quota: 20, ...over }],
  pickupSlots: [{ startTime: inHours(64), endTime: inHours(66), capacity: 10 }],
});
const profile = (bankInfo: string) => ({
  name: 'Dapur Dewi',
  city: 'Semarang',
  whatsapp: '6281234567890',
  dpPercentage: 50,
  bankInfo,
});

describe('Penjual baru', () => {
  it('tidak bisa membuka PO sebelum rekeningnya diisi, jadi pembeli selalu tahu harus transfer ke mana', async () => {
    const dewi = await registerSeller();
    expect((await call('GET', '/admin/store', dewi)).body.store.bank_info).toBe('');
    const { id } = (await call('POST', '/admin/products', dewi, product())).body;

    const blocked = await call('POST', '/admin/batches', dewi, batch(id));
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toContain('rekening');

    expect((await call('PUT', '/admin/store', dewi, profile('BCA 111222333 a.n. Dewi'))).status).toBe(200);
    const opened = await call('POST', '/admin/batches', dewi, batch(id));
    expect(opened.status).toBe(201);
    expect((await call('GET', `/batches/${opened.body.id}`)).body.batch.store_bank_info).toBe('BCA 111222333 a.n. Dewi');
  });

  it('diarahkan langkah demi langkah: rekening, produk, lalu PO', async () => {
    const dewi = await registerSeller();
    const setup = async () => (await call('GET', '/admin/dashboard', dewi)).body.setup;
    expect(await setup()).toEqual({ hasBankInfo: false, hasProduct: false, hasBatch: false });
    expect(nextSetupStep(await setup())).toBe('rekening');

    await call('PUT', '/admin/store', dewi, profile('BCA 111222333 a.n. Dewi'));
    expect(nextSetupStep(await setup())).toBe('produk');

    const { id } = (await call('POST', '/admin/products', dewi, product())).body;
    expect(nextSetupStep(await setup())).toBe('po');
    expect((await call('GET', '/admin/batches', dewi)).body.setup).toEqual(await setup());

    await call('POST', '/admin/batches', dewi, batch(id));
    expect(nextSetupStep(await setup())).toBeNull();
  });

  it('teks pengganti rekening dari versi lama dikosongkan, rekening asli tidak disentuh', () => {
    db.prepare(`UPDATE stores SET bank_info = 'Silakan lengkapi info rekening di pengaturan toko' WHERE slug = 'dimsum-mbak-rina'`).run();
    migrateDatabase(db);
    expect(db.prepare('SELECT bank_info FROM stores ORDER BY id').all()).toEqual([
      { bank_info: 'BCA 7770123456 a.n. Sari Rahmawati' },
      { bank_info: '' },
    ]);
  });

  it('harga yang kelebihan angka ditolak, baik di produk maupun harga khusus PO', async () => {
    const sari = await login('sari@takar.test');
    const tooHigh = await call('POST', '/admin/products', sari, product({ price: 3_500_060_000 }));
    expect(tooHigh.status).toBe(400);
    expect(tooHigh.body.error).toContain('Harga terlalu besar');

    const { id } = (await call('POST', '/admin/products', sari, product({ price: 5_000_000 }))).body;
    expect((await call('POST', '/admin/batches', sari, batch(id, { priceOverride: 3_500_060_000 }))).status).toBe(400);
    expect((await call('POST', '/admin/batches', sari, batch(id, { priceOverride: 4_500_000 }))).status).toBe(201);
  });
});

describe('Pembatalan oleh penjual', () => {
  const placeOrder = async (andi: string) => {
    const { batches } = (await call('GET', '/batches?status=open')).body;
    const { batch: po, products, pickupSlots } = (await call('GET', `/batches/${batches[0].id}`)).body;
    const res = await call('POST', '/checkout', andi, {
      batchId: po.id,
      pickupSlotId: pickupSlots[0].id,
      paymentMode: 'dp',
      items: [{ batchProductId: products[0].id, qty: 1 }],
    });
    return res.body.orderId as number;
  };
  const cancelNotice = async (andi: string) =>
    (await call('GET', '/notifications', andi)).body.notifications.find((n: { type: string }) => n.type === 'order_cancelled');

  it('pembeli diberi tahu, dan bukti yang belum dicek keluar dari antrean', async () => {
    const [andi, rina] = [await login('andi@pembeli.id'), await login('rina@takar.test')];
    const id = await placeOrder(andi);
    await call('POST', `/orders/${id}/payments`, andi, { type: 'dp', proofUrl: '/uploads/bukti.jpg' });
    const pending = async () => (await call('GET', '/admin/dashboard', rina)).body.summary.pending_payments;
    expect(await pending()).toBe(1);

    expect((await call('PATCH', `/admin/orders/${id}/status`, rina, { status: 'cancelled' })).status).toBe(200);
    expect(await pending()).toBe(0);
    const notice = await cancelNotice(andi);
    expect(notice.link).toBe(`/orders/${id}`);
    expect(notice.message).toContain('pengembalian uang');
  });

  it('pesanan yang belum dibayar tidak menyebut pengembalian uang', async () => {
    const [andi, rina] = [await login('andi@pembeli.id'), await login('rina@takar.test')];
    const id = await placeOrder(andi);
    await call('PATCH', `/admin/orders/${id}/status`, rina, { status: 'cancelled' });
    expect((await cancelNotice(andi)).message).not.toContain('pengembalian uang');
  });

  it('pesanan WhatsApp tidak mengirim notifikasi ke akun penjual sendiri', async () => {
    const rina = await login('rina@takar.test');
    const { batches } = (await call('GET', '/batches?status=open')).body;
    const { batch: po, products, pickupSlots } = (await call('GET', `/batches/${batches[0].id}`)).body;
    const { orderId } = (
      await call('POST', `/admin/batches/${po.id}/whatsapp-orders`, rina, {
        customerName: 'Ibu Ratna',
        customerPhone: '081234567890',
        pickupSlotId: pickupSlots[0].id,
        items: [{ batchProductId: products[0].id, qty: 1 }],
      })
    ).body;
    const { id: rinaId } = db.prepare(`SELECT id FROM users WHERE email = 'rina@takar.test'`).get() as { id: number };
    recordPayment(db, rinaId, orderId, 'dp');
    expect((await call('PATCH', `/admin/orders/${orderId}/status`, rina, { status: 'cancelled' })).status).toBe(200);
    expect(await cancelNotice(rina)).toBeUndefined();
  });
});
