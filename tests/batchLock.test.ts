import { mkdtempSync, rmSync } from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import path from 'path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase, type DB } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { createApiRouter } from '../src/server/routes.ts';

const inHours = (h: number) => new Date(Date.now() + h * 3600 * 1000).toISOString();

let db: DB;
let server: Server;
let base: string;
let uploads: string;
let seller: string;
let flour: number;
let cake: number;

const call = async (method: string, url: string, cookie = '', body?: unknown) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
};

const flourInput = (price: number, currentStock = 1000) => ({
  name: 'Tepung',
  unit: 'gram',
  currentStock,
  pack: { qty: 1, unit: 'kg', price },
});
const cakeInput = (price: number) => ({ name: 'Bolu', unit: 'loyang', price });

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

  // Satu loyang memakai 100 gram tepung seharga Rp 14 per gram, jadi modalnya Rp 1.400.
  seller = (await call('POST', '/auth/login', '', { email: 'sari@takar.test', password: 'demo1234' })).cookie;
  flour = (await call('POST', '/admin/ingredients', seller, flourInput(14_000))).body.ingredient.id;
  cake = (
    await call('POST', '/admin/products', seller, {
      ...cakeInput(20_000),
      recipe: { yieldQty: 1, yieldUnit: 'loyang', ingredients: [{ ingredientId: flour, qty: 100, unit: 'gram' }] },
    })
  ).body.id;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(uploads, { recursive: true, force: true });
});

const openPo = async (name: string): Promise<number> =>
  (
    await call('POST', '/admin/batches', seller, {
      name,
      openAt: inHours(-1),
      closeAt: inHours(24),
      pickupStart: inHours(30),
      pickupEnd: inHours(36),
      maxQuota: 40,
      products: [{ productId: cake, quota: 40 }],
      pickupSlots: [{ startTime: inHours(30), endTime: inHours(32), capacity: 20 }],
    })
  ).body.id;

const detail = async (po: number) => (await call('GET', `/admin/batches/${po}`, seller)).body;
const order = async (po: number, qty: number, received: 'none' | 'full' = 'full') => {
  const { products, pickupSlots } = await detail(po);
  return (
    await call('POST', `/admin/batches/${po}/whatsapp-orders`, seller, {
      customerName: 'Bu Ratna',
      customerPhone: '081234567890',
      pickupSlotId: pickupSlots[0].id,
      items: [{ batchProductId: products[0].id, qty }],
      received,
    })
  ).body;
};
const setStatus = (po: number, status: string, cookie = seller) =>
  call('PATCH', `/admin/batches/${po}/status`, cookie, { status });
const shoppingList = async (po: number) => {
  const { items } = (await call('POST', `/admin/batches/${po}/shopping-list`, seller)).body.shoppingList;
  const { requiredQty, stockQty, reservedQty, toBuyQty } = items[0];
  return { requiredQty, stockQty, reservedQty, toBuyQty };
};
const stock = () => db.prepare('SELECT current_stock FROM ingredients WHERE id = ?').pluck().get(flour);
const setFlour = (price: number, currentStock?: number) =>
  call('PUT', `/admin/ingredients/${flour}`, seller, flourInput(price, currentStock));

describe('Laba PO yang sudah selesai', () => {
  it('tidak ikut berubah saat harga bahan naik, sedangkan PO yang berjalan mengikuti harga terbaru', async () => {
    const po = await openPo('PO Bolu');
    await order(po, 8);
    expect((await detail(po)).breakEven.current.materialCost).toBe(8 * 1_400);

    await setFlour(15_000);
    expect((await detail(po)).breakEven.current.materialCost).toBe(8 * 1_500);

    await setStatus(po, 'done');
    const finished = (await detail(po)).breakEven;
    await setFlour(140_000);
    expect((await detail(po)).breakEven).toEqual(finished);
  });

  it('dihitung lagi dengan harga terbaru jika PO batal ditandai selesai', async () => {
    const po = await openPo('PO Bolu');
    await order(po, 8);
    await setStatus(po, 'done');
    await setFlour(20_000);
    await setStatus(po, 'production');
    expect((await detail(po)).breakEven.current.materialCost).toBe(8 * 2_000);
  });

  it('PO selesai dari versi lama dikunci saat database diperbarui', async () => {
    const po = await openPo('PO Bolu');
    await order(po, 8);
    db.exec('ALTER TABLE batch_products DROP COLUMN locked_hpp');
    db.prepare(`UPDATE batches SET status = 'done' WHERE id = ?`).run(po);
    migrateDatabase(db);
    await setFlour(140_000);
    expect((await detail(po)).breakEven.current.materialCost).toBe(8 * 1_400);
  });
});

describe('Harga di PO', () => {
  it('tidak ikut berubah saat harga produk diubah; harga baru berlaku untuk PO berikutnya', async () => {
    const po = await openPo('PO Bolu');
    expect((await order(po, 1)).totalAmount).toBe(20_000);
    await call('PUT', `/admin/products/${cake}`, seller, cakeInput(30_000));

    expect((await call('GET', `/batches/${po}`)).body.products[0].effective_price).toBe(20_000);
    expect((await order(po, 1)).totalAmount).toBe(20_000);
    expect((await order(await openPo('PO Berikutnya'), 1)).totalAmount).toBe(30_000);
  });

  it('PO dari versi lama dan data contoh juga terkunci', async () => {
    const unlocked = db.prepare('SELECT COUNT(*) FROM batch_products WHERE price_override IS NULL').pluck();
    expect(unlocked.get()).toBe(0);

    const po = await openPo('PO Bolu');
    db.exec('UPDATE batch_products SET price_override = NULL');
    migrateDatabase(db);
    expect(unlocked.get()).toBe(0);
    expect((await detail(po)).products[0].effective_price).toBe(20_000);
  });
});

describe('Stok bahan', () => {
  it('bahan yang sudah dijatah untuk satu PO tidak dihitung lagi untuk PO lain', async () => {
    const [a, b] = [await openPo('PO A'), await openPo('PO B')];
    for (const po of [a, b]) {
      await order(po, 8);
      await setStatus(po, 'closed');
    }
    expect(await shoppingList(a)).toEqual({ requiredQty: 800, stockQty: 1000, reservedQty: 0, toBuyQty: 0 });
    expect(await shoppingList(b)).toEqual({ requiredQty: 800, stockQty: 200, reservedQty: 800, toBuyQty: 600 });
    // Yang lebih dulu dihitung tetap didahulukan; hitung ulang tidak membuat kekurangannya dibeli dua kali.
    expect(await shoppingList(a)).toEqual({ requiredQty: 800, stockQty: 1000, reservedQty: 0, toBuyQty: 0 });
  });

  it('berkurang satu kali saat produksi dimulai, dan kembali jika statusnya dibatalkan', async () => {
    const [a, b] = [await openPo('PO A'), await openPo('PO B')];
    for (const po of [a, b]) {
      await order(po, 8);
      await setStatus(po, 'closed');
      await shoppingList(po);
    }
    expect(stock()).toBe(1000);

    await setStatus(a, 'production');
    expect(stock()).toBe(200);
    // Daftar belanja PO yang sedang dibuat tidak tiba-tiba menyuruh membeli bahan yang sudah dipakainya.
    expect((await shoppingList(a)).toBuyQty).toBe(0);
    expect(await shoppingList(b)).toEqual({ requiredQty: 800, stockQty: 200, reservedQty: 0, toBuyQty: 600 });

    await setStatus(a, 'done');
    expect(stock()).toBe(200);
    await setStatus(a, 'closed');
    expect(stock()).toBe(1000);
    await setStatus(a, 'done');
    expect(stock()).toBe(200);
  });

  it('tidak pernah minus, dan yang dikembalikan hanya sebanyak yang diambil', async () => {
    const po = await openPo('PO Bolu');
    await order(po, 8);
    await setFlour(14_000, 500);
    await setStatus(po, 'production');
    expect(stock()).toBe(0);
    await setStatus(po, 'closed');
    expect(stock()).toBe(500);
  });

  it('pesanan yang baru dibayar setelah produksi dimulai ikut dipotong saat PO selesai', async () => {
    const po = await openPo('PO Bolu');
    await order(po, 3);
    const late = await order(po, 2, 'none');
    await setStatus(po, 'production');
    expect(stock()).toBe(700);
    await call('POST', `/admin/orders/${late.orderId}/record-payment`, seller, { kind: 'full' });
    await setStatus(po, 'done');
    expect(stock()).toBe(500);
  });

  it('status PO hanya bisa diubah pemiliknya', async () => {
    const po = await openPo('PO Bolu');
    await order(po, 8);
    const rina = (await call('POST', '/auth/login', '', { email: 'rina@takar.test', password: 'demo1234' })).cookie;
    expect((await setStatus(po, 'production', rina)).status).toBe(404);
    expect(stock()).toBe(1000);
  });
});
