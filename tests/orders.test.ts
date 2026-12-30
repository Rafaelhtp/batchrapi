import { mkdtempSync, rmSync } from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase, type DB } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import {
  atomicCheckout,
  cancelOrder,
  createWhatsAppOrder,
  expireUnpaidOrders,
  generateShoppingList,
  generateUniqueOrderCode,
  recordPayment,
  submitPayment,
  verifyPayment,
  verifyPickupCode,
} from '../src/server/domain.ts';
import { createApiRouter } from '../src/server/routes.ts';

const HOUR = 3600 * 1000;
const later = (hours: number) => new Date(Date.now() + hours * HOUR);

let db: DB;
let sariId: number;
let rinaId: number;
let andiId: number;
let batchId: number;
let productId: number;
let slotId: number;

const idOf = (sql: string, ...args: unknown[]) => (db.prepare(sql).get(...args) as { id: number }).id;

beforeEach(() => {
  db = createDatabase(':memory:');
  seedDatabase(db);
  sariId = idOf(`SELECT id FROM users WHERE email = 'sari@takar.test'`);
  rinaId = idOf(`SELECT id FROM users WHERE email = 'rina@takar.test'`);
  andiId = idOf(`SELECT id FROM users WHERE email = 'andi@pembeli.id'`);
  batchId = idOf(
    `SELECT b.id FROM batches b JOIN stores s ON s.id = b.store_id WHERE s.owner_id = ? AND b.status = 'open'`,
    sariId,
  );
  productId = idOf('SELECT id FROM batch_products WHERE batch_id = ? ORDER BY id LIMIT 1', batchId);
  slotId = idOf('SELECT id FROM pickup_slots WHERE batch_id = ? AND booked_count < capacity ORDER BY id LIMIT 1', batchId);
});

const quota = () => ({
  batch: (db.prepare('SELECT booked_quota as n FROM batches WHERE id = ?').get(batchId) as { n: number }).n,
  product: (db.prepare('SELECT booked_qty as n FROM batch_products WHERE id = ?').get(productId) as { n: number }).n,
  slot: (db.prepare('SELECT booked_count as n FROM pickup_slots WHERE id = ?').get(slotId) as { n: number }).n,
});
const order = (id: number) => db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as Record<string, unknown>;
const batchStatus = () => (db.prepare('SELECT status FROM batches WHERE id = ?').get(batchId) as { status: string }).status;
const notifCount = (userId: number, type: string) =>
  (db.prepare('SELECT COUNT(*) as n FROM notifications WHERE user_id = ? AND type = ?').get(userId, type) as { n: number }).n;

const waOrder = (over: Partial<Parameters<typeof createWhatsAppOrder>[2]> = {}, seller = sariId) =>
  createWhatsAppOrder(db, seller, {
    batchId,
    customerName: 'Ibu Ratna',
    customerPhone: '6281234567890',
    pickupSlotId: slotId,
    items: [{ batchProductId: productId, qty: 2 }],
    received: 'none',
    ...over,
  });
const appOrder = (over: Partial<Parameters<typeof atomicCheckout>[2]> = {}) =>
  atomicCheckout(db, andiId, {
    batchId,
    pickupSlotId: slotId,
    paymentMode: 'dp',
    items: [{ batchProductId: productId, qty: 2 }],
    ...over,
  });

describe('Pesanan WhatsApp', () => {
  it('memotong kuota produk, PO, dan slot yang sama tanpa membuat akun baru', () => {
    const users = db.prepare('SELECT COUNT(*) as n FROM users').get();
    const before = quota();
    const res = waOrder();
    expect(quota()).toEqual({ batch: before.batch + 2, product: before.product + 2, slot: before.slot + 1 });
    expect(order(res.orderId)).toMatchObject({
      source: 'whatsapp',
      customer_name: 'Ibu Ratna',
      customer_phone: '6281234567890',
      status: 'pending_payment',
    });
    expect(db.prepare('SELECT COUNT(*) as n FROM users').get()).toEqual(users);
  });

  it('ditolak jika kuota kurang atau PO milik toko lain', () => {
    const before = quota();
    expect(() => waOrder({ items: [{ batchProductId: productId, qty: 9 }] })).toThrow(/tersisa 8/);
    expect(() => waOrder({}, rinaId)).toThrow(/tidak ditemukan/);
    expect(quota()).toEqual(before);
  });

  it('klik simpan dua kali tidak menggandakan pesanan maupun pembayaran', () => {
    const first = waOrder({ received: 'dp', idempotencyKey: 'wa-key-0001' });
    const again = waOrder({ received: 'dp', idempotencyKey: 'wa-key-0001' });
    expect(again).toMatchObject({ orderId: first.orderId, replayed: true, paidAmount: 25000 });
    expect(db.prepare('SELECT COUNT(*) as n FROM payments WHERE order_id = ?').get(first.orderId)).toEqual({ n: 1 });
  });

  it('pembayaran dicatat penjual: DP lalu lunas, dan bisa langsung diambil', () => {
    const res = waOrder();
    expect(() => recordPayment(db, rinaId, res.orderId, 'dp')).toThrow(/tidak ditemukan/);
    expect(recordPayment(db, sariId, res.orderId, 'dp')).toMatchObject({ orderStatus: 'dp_paid', paidAmount: 25000 });
    expect(() => recordPayment(db, sariId, res.orderId, 'dp')).toThrow(/sudah dicatat/);
    expect(recordPayment(db, sariId, res.orderId, 'full')).toMatchObject({ orderStatus: 'paid', remainingAmount: 0 });
    expect(() => recordPayment(db, sariId, res.orderId, 'full')).toThrow(/sudah lunas/);
    expect(verifyPickupCode(db, sariId, res.pickupCode).buyerName).toBe('Ibu Ratna');
    expect(notifCount(sariId, 'order_picked_up')).toBe(0);
  });

  it('bisa langsung lunas saat dicatat; pesanan aplikasi tidak bisa dicatat manual', () => {
    expect(waOrder({ received: 'full' })).toMatchObject({ status: 'paid', paidAmount: 50000 });
    expect(() => recordPayment(db, sariId, appOrder().orderId, 'dp')).toThrow(/Verifikasi Pembayaran/);
  });
});

describe('Nomor pesanan', () => {
  it('memakai tanggal WIB, jadi pesanan dini hari tidak tertulis tanggal kemarin', () => {
    // 7 Januari pukul 00.30 dan 23.30 WIB
    expect(generateUniqueOrderCode(db, new Date('2027-01-06T17:30:00Z'))).toMatch(/^PO-20270107-/);
    expect(generateUniqueOrderCode(db, new Date('2027-01-07T16:30:00Z'))).toMatch(/^PO-20270107-/);
  });
});

describe('Batas waktu DP', () => {
  it('pesanan belum dibayar batal setelah batas waktu dan kuotanya kembali tepat satu kali', () => {
    const before = quota();
    const app = appOrder();
    const wa = waOrder();
    expect(expireUnpaidOrders(db, later(23))).toBe(0);
    expect(expireUnpaidOrders(db, later(25))).toBe(2);
    expect(order(app.orderId).status).toBe('cancelled');
    expect(order(wa.orderId).status).toBe('cancelled');
    expect(quota()).toEqual(before);
    expect(expireUnpaidOrders(db, later(26))).toBe(0);
    expect(cancelOrder(db, app.orderId)).toBeNull();
    expect(quota()).toEqual(before);
    expect(notifCount(andiId, 'order_expired')).toBe(1);
    expect(notifCount(sariId, 'order_expired')).toBe(2);
  });

  it('mengikuti batas jam yang diatur di PO', () => {
    db.prepare('UPDATE batches SET dp_deadline_hours = 3 WHERE id = ?').run(batchId);
    appOrder();
    expect(expireUnpaidOrders(db, later(2.9))).toBe(0);
    expect(expireUnpaidOrders(db, later(3.1))).toBe(1);
  });

  it('tidak membatalkan yang sudah DP, yang buktinya menunggu dicek, atau pesanan lama tanpa batas waktu', () => {
    const paid = waOrder({ received: 'dp' });
    const waiting = appOrder({ proofUrl: '/uploads/dp.jpg' });
    const old = appOrder();
    db.prepare('UPDATE orders SET payment_due_at = NULL WHERE id = ?').run(old.orderId);
    expect(expireUnpaidOrders(db, later(999))).toBe(0);
    expect(order(paid.orderId).status).toBe('dp_paid');
    expect(order(waiting.orderId).status).toBe('pending_payment');
    expect(order(old.orderId).status).toBe('pending_payment');
  });

  it('bukti yang ditolak setelah batas waktu memberi 3 jam untuk mengunggah ulang', () => {
    const res = appOrder();
    const pay = submitPayment(db, andiId, res.orderId, { type: 'dp', proofUrl: '/uploads/dp.jpg' });
    db.prepare('UPDATE orders SET payment_due_at = ? WHERE id = ?').run(later(-1).toISOString(), res.orderId);
    verifyPayment(db, sariId, pay.id, 'rejected', 'Foto buram');
    expect(expireUnpaidOrders(db)).toBe(0);
    expect(expireUnpaidOrders(db, later(2.9))).toBe(0);
    expect(expireUnpaidOrders(db, later(3.1))).toBe(1);
  });

  it('bukti pembayaran pesanan yang sudah batal tidak bisa disetujui', () => {
    const res = appOrder();
    const pay = submitPayment(db, andiId, res.orderId, { type: 'dp', proofUrl: '/uploads/dp.jpg' });
    cancelOrder(db, res.orderId);
    expect(() => verifyPayment(db, sariId, pay.id, 'verified')).toThrow(/sudah dibatalkan/);
    expect(order(res.orderId).status).toBe('cancelled');
  });

  describe('PO yang tertutup karena kuota habis', () => {
    const fillQuota = () => {
      db.prepare('UPDATE batches SET max_quota = booked_quota + 2 WHERE id = ?').run(batchId);
      expect(appOrder().batchClosed).toBe(true);
    };

    it('dibuka lagi saat kuotanya kembali', () => {
      fillQuota();
      expireUnpaidOrders(db, later(25));
      expect(batchStatus()).toBe('open');
      expect(waOrder({ now: later(25) }).orderId).toBeGreaterThan(0);
    });

    it('tetap tutup jika daftar belanja sudah dibuat atau waktu PO sudah lewat', () => {
      fillQuota();
      expireUnpaidOrders(db, later(60)); // PO tutup di jam ke-48
      expect(batchStatus()).toBe('closed');

      db.prepare(`UPDATE batches SET status = 'open' WHERE id = ?`).run(batchId);
      fillQuota();
      generateShoppingList(db, sariId, batchId);
      expireUnpaidOrders(db, later(25));
      expect(batchStatus()).toBe('closed');
    });

    it('tetap tutup jika penjual yang menutupnya', () => {
      appOrder();
      db.prepare(`UPDATE batches SET status = 'closed' WHERE id = ?`).run(batchId);
      expireUnpaidOrders(db, later(25));
      expect(batchStatus()).toBe('closed');
    });
  });

  it('migrasi tidak memberi batas waktu pada pesanan lama', () => {
    const old = new Database(':memory:');
    old.exec(`
      CREATE TABLE stores (id INTEGER PRIMARY KEY);
      CREATE TABLE ingredients (id INTEGER PRIMARY KEY);
      CREATE TABLE products (id INTEGER PRIMARY KEY);
      CREATE TABLE batches (id INTEGER PRIMARY KEY);
      CREATE TABLE orders (id INTEGER PRIMARY KEY, status TEXT);
      INSERT INTO batches (id) VALUES (1);
      INSERT INTO orders (status) VALUES ('pending_payment');
    `);
    migrateDatabase(old);
    migrateDatabase(old);
    expect(old.prepare('SELECT source, customer_name, payment_due_at FROM orders').get()).toEqual({
      source: 'app',
      customer_name: null,
      payment_due_at: null,
    });
    expect(old.prepare('SELECT dp_deadline_hours FROM batches').get()).toEqual({ dp_deadline_hours: 24 });
  });
});

describe('API pesanan WhatsApp dan batas waktu', () => {
  let server: Server;
  let base: string;
  let uploads: string;

  const call = async (method: string, url: string, cookie?: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json(), setCookie: res.headers.get('set-cookie') ?? '' };
  };
  const login = async (email: string) =>
    (await call('POST', '/auth/login', undefined, { email, password: 'demo1234' })).setCookie.split(';')[0];
  const form = (over = {}) => ({
    customerName: 'Ibu Ratna',
    customerPhone: '0812-3456-7890',
    pickupSlotId: slotId,
    items: [{ batchProductId: productId, qty: 1 }],
    received: 'none',
    ...over,
  });

  beforeEach(async () => {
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

  it('hanya pemilik PO yang bisa mencatat; nomor diseragamkan dan yang salah ditolak', async () => {
    const url = `/admin/batches/${batchId}/whatsapp-orders`;
    const sari = await login('sari@takar.test');
    expect((await call('POST', url, undefined, form())).status).toBe(401);
    expect((await call('POST', url, await login('andi@pembeli.id'), form())).status).toBe(403);
    expect((await call('POST', url, await login('rina@takar.test'), form())).status).toBe(404);
    expect((await call('POST', url, sari, form({ customerPhone: '12' }))).status).toBe(400);
    expect((await call('POST', url, sari, form({ customerPhone: 'nomor saya' }))).status).toBe(400);

    for (const customerPhone of ['0812-3456-7890', '+62 812 3456 7890', '81234567890']) {
      const res = await call('POST', url, sari, form({ customerPhone }));
      expect(res.status).toBe(201);
      expect(order(res.body.orderId).customer_phone).toBe('6281234567890');
    }
  });

  it('nama pembeli tampil di halaman penjual, bukan nama penjual, dan tidak masuk "Pesanan Saya"', async () => {
    const sari = await login('sari@takar.test');
    const { orderId } = (await call('POST', `/admin/batches/${batchId}/whatsapp-orders`, sari, form({ received: 'dp' }))).body;

    const detail = (await call('GET', `/orders/${orderId}`, sari)).body.order;
    expect(detail).toMatchObject({ buyer_name: 'Ibu Ratna', buyer_phone: '6281234567890', buyer_email: null, source: 'whatsapp' });

    const nameIn = async (url: string, pick: (body: any) => any[]) =>
      pick((await call('GET', url, sari)).body).some((row) => row.buyer_name === 'Ibu Ratna');
    expect(await nameIn(`/admin/batches/${batchId}`, (b) => b.orders)).toBe(true);
    expect(await nameIn('/admin/dashboard', (b) => b.orders)).toBe(true);
    expect(await nameIn('/admin/payments', (b) => b.payments)).toBe(true);
    expect(await nameIn(`/admin/pickup?batchId=${batchId}`, (b) => b.slots.flatMap((s: any) => s.orders))).toBe(true);

    expect((await call('GET', '/orders', sari)).body.orders).toEqual([]);
    expect((await call('GET', `/orders/${orderId}`, await login('andi@pembeli.id'))).status).toBe(403);
  });

  it('pesanan lewat batas waktu sudah batal saat halaman PO dibuka', async () => {
    const before = (await call('GET', `/batches/${batchId}`)).body.batch;
    expect(before.dp_deadline_hours).toBe(24);
    const res = appOrder();
    db.prepare('UPDATE orders SET payment_due_at = ? WHERE id = ?').run(later(-1).toISOString(), res.orderId);
    expect((await call('GET', `/batches/${batchId}`)).body.batch.booked_quota).toBe(before.booked_quota);
  });

  it('pembatalan lewat API mengembalikan kuota; pesanan batal tidak bisa dihidupkan lagi', async () => {
    const sari = await login('sari@takar.test');
    const before = quota();
    const url = `/admin/orders/${appOrder().orderId}/status`;
    expect((await call('PATCH', url, sari, { status: 'cancelled' })).status).toBe(200);
    expect(quota()).toEqual(before);
    expect((await call('PATCH', url, sari, { status: 'cancelled' })).status).toBe(409);
    expect((await call('PATCH', url, sari, { status: 'picked_up' })).status).toBe(409);
  });

  it('pesanan yang baru DP tidak bisa ditandai sudah diambil', async () => {
    const sari = await login('sari@takar.test');
    const { orderId } = waOrder({ received: 'dp' });
    const url = `/admin/orders/${orderId}/status`;
    const res = await call('PATCH', url, sari, { status: 'picked_up' });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('belum lunas');
    expect(order(orderId).status).toBe('dp_paid');

    recordPayment(db, sariId, orderId, 'full');
    expect((await call('PATCH', url, sari, { status: 'picked_up' })).status).toBe(200);
    expect(order(orderId).status).toBe('picked_up');
  });

  it('PO yang lewat waktu tutupnya langsung berstatus ditutup dan tidak bisa dibuka lagi', async () => {
    const sari = await login('sari@takar.test');
    const openCount = async () =>
      (await call('GET', '/stores')).body.stores.find((s: any) => s.slug === 'dapur-bu-sari').open_batch_count;
    expect(await openCount()).toBe(1);
    db.prepare('UPDATE batches SET close_at = ? WHERE id = ?').run(later(-1).toISOString(), batchId);
    expect((await call('GET', `/batches/${batchId}`)).body.batch.status).toBe('closed');
    expect(await openCount()).toBe(0);

    const reopen = await call('PATCH', `/admin/batches/${batchId}/status`, sari, { status: 'open' });
    expect(reopen.status).toBe(409);
    expect(batchStatus()).toBe('closed');
  });

  it('halaman penjual tahu pesanan mana yang buktinya menunggu dicek', async () => {
    const sari = await login('sari@takar.test');
    const waiting = appOrder().orderId;
    const unpaid = appOrder().orderId;
    submitPayment(db, andiId, waiting, { type: 'dp', proofUrl: '/uploads/bukti.jpg' });
    for (const url of [`/admin/batches/${batchId}`, '/admin/dashboard']) {
      const { orders } = (await call('GET', url, sari)).body;
      const flag = (id: number) => orders.find((o: any) => o.id === id).has_pending_proof;
      expect(flag(waiting)).toBe(1);
      expect(flag(unpaid)).toBe(0);
    }
  });
});
