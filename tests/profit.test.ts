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
  calculateProgress,
  calculateUnitCost,
  convertQty,
  resolveProductCost,
  simulateBatch,
  unitCostFromPack,
} from '../src/lib/profit.ts';
import { getBatchBreakEven } from '../src/server/breakEven.ts';
import { generateShoppingList, getShoppingListGaps } from '../src/server/domain.ts';
import { createApiRouter } from '../src/server/routes.ts';

const ingredient = (over = {}) => ({ name: 'Tepung', qty: 500, unit: 'gram', stockUnit: 'gram', unitCost: 30, ...over });

describe('Mesin hitung Anti-Boncos', () => {
  it('harga 25.000, bahan 15.000, biaya operasional 180.000 → impas di 18 item', () => {
    const r = simulateBatch([{ price: 25000, hpp: 15000, quota: 40 }], 180000, 40);
    expect(r).toMatchObject({ status: 'ok', breakEvenItems: 18, breakEvenMix: [18] });
    expect(r.atCapacity).toEqual({ revenue: 1000000, materialCost: 600000, operatingCost: 180000, profit: 220000 });
  });

  it('5 Kue Lapis + 5 Bolu Pandan: modal bahan ikut dikurangi dari untung', () => {
    const plan = [
      { price: 25000, hpp: 24069, quota: 5 },
      { price: 85000, hpp: 31280, quota: 5 },
    ];
    expect(simulateBatch(plan, 100000, 10).atCapacity).toEqual({
      revenue: 550000,
      materialCost: 276745,
      operatingCost: 100000,
      profit: 173255,
    });
    expect(simulateBatch(plan, 1000000, 10)).toMatchObject({ status: 'over_capacity', breakEvenItems: 37 });
  });

  it('contoh komposisi titik impas benar-benar menutup biaya', () => {
    const plan = [
      { price: 25000, hpp: 24069, quota: 20 },
      { price: 85000, hpp: 31280, quota: 20 },
    ];
    for (const cost of [1000, 50000, 100000, 180000, 777777]) {
      const r = simulateBatch(plan, cost, 40);
      const mix = r.breakEvenMix!;
      expect(mix[0] + mix[1]).toBe(r.breakEvenItems);
      expect(mix[0] * 931 + mix[1] * 53720).toBeGreaterThanOrEqual(cost);
    }
  });

  it('12 item terjual → 12 dari 18; item ke-18 tepat balik modal', () => {
    const plan = [{ price: 25000, hpp: 15000, quota: 40 }];
    const at = (qty: number) => calculateProgress(plan, [{ qty, revenue: qty * 25000, hpp: 15000 }], 180000, 40);
    expect(at(0)).toMatchObject({ targetItems: 18, reached: false });
    expect(at(12)).toMatchObject({ soldItems: 12, targetItems: 18, percent: 66, reached: false });
    expect(at(12).current?.profit).toBe(-60000);
    expect(at(17).reached).toBe(false);
    expect(at(18)).toMatchObject({ targetItems: 18, percent: 100, reached: true });
  });

  it('memperingatkan jika kuota tidak cukup atau harga di bawah modal bahan', () => {
    expect(simulateBatch([{ price: 25000, hpp: 15000, quota: 40 }], 180000, 10).status).toBe('over_capacity');
    expect(simulateBatch([{ price: 14000, hpp: 15000, quota: 40 }], 0, 40).status).toBe('no_margin');
  });

  it('harga kemasan diubah ke harga per satuan stok, termasuk pecahan', () => {
    expect(unitCostFromPack({ qty: 1, unit: 'kg', price: 14500 }, 'gram')).toBe(14.5);
    expect(unitCostFromPack({ qty: 1, unit: 'lusin', price: 30000 }, 'butir')).toBe(2500);
    expect(unitCostFromPack({ qty: 1, unit: 'kg', price: 14500 }, 'butir')).toBeNull();
    expect(unitCostFromPack({ qty: 0, unit: 'kg', price: 14500 }, 'gram')).toBeNull();
  });

  it('modal bahan menyamakan satuan resep dengan satuan stok', () => {
    expect(calculateUnitCost({ yieldQty: 1, ingredients: [ingredient()] }).hpp).toBe(15000);
    expect(calculateUnitCost({ yieldQty: 1, ingredients: [ingredient({ qty: 0.5, unit: 'kg' })] }).hpp).toBe(15000);
    expect(convertQty(1, 'kg', 'ml')).toBeNull();
  });

  it('resep diutamakan; perkiraan dipakai jika resep kosong; selain itu tidak menebak', () => {
    const recipe = { yieldQty: 1, ingredients: [ingredient()] };
    expect(resolveProductCost(recipe, 9000)).toMatchObject({ hpp: 15000, source: 'recipe' });
    expect(resolveProductCost(null, 9000)).toMatchObject({ hpp: 9000, source: 'estimate' });
    expect(resolveProductCost(null, null)).toMatchObject({ hpp: null, source: null });
    expect(calculateUnitCost({ yieldQty: 1, ingredients: [ingredient({ unitCost: 0 })] }).hpp).toBeNull();
    expect(calculateUnitCost({ yieldQty: 1, ingredients: [ingredient({ unit: 'lembar' })] }).hpp).toBeNull();
    expect(simulateBatch([{ price: 1000, hpp: null, quota: 5 }], 0, 5).status).toBe('incomplete');
  });
});

describe('Data di database', () => {
  const seeded = () => {
    const db = createDatabase(':memory:');
    seedDatabase(db);
    const batch = db.prepare(`SELECT id, store_id FROM batches WHERE status = 'closed'`).get() as {
      id: number;
      store_id: number;
    };
    const owner = db.prepare('SELECT owner_id FROM stores WHERE id = ?').get(batch.store_id) as { owner_id: number };
    return { db, batchId: batch.id, ownerId: owner.owner_id };
  };

  it('progres hanya menghitung pesanan yang DP-nya terverifikasi', () => {
    const { db, batchId } = seeded();
    const before = getBatchBreakEven(db, batchId);
    expect(before.pendingItems).toBe(8);
    db.prepare(`UPDATE orders SET status = 'cancelled' WHERE batch_id = ? AND status = 'dp_paid'`).run(batchId);
    const after = getBatchBreakEven(db, batchId);
    expect(after.soldItems).toBeLessThan(before.soldItems);
    expect(after.pendingItems).toBe(8);
  });

  it('uang yang diterima dipisahkan dari total penjualan yang sebagian baru DP', () => {
    const { db, batchId } = seeded();
    const { current, receivedAmount } = getBatchBreakEven(db, batchId);
    // Terjual 285.000 + 370.000 + 270.000 + 185.000; pesanan pertama baru membayar DP 142.500.
    expect(current!.revenue).toBe(1110000);
    expect(receivedAmount).toBe(967500);
  });

  it('daftar belanja sama persis walau resep ditulis dalam kg', () => {
    const { db, batchId, ownerId } = seeded();
    const needs = () => generateShoppingList(db, ownerId, batchId).items.map((i) => [i.ingredientName, i.requiredQty]);
    const inGram = needs();
    db.prepare(`UPDATE recipe_ingredients SET qty = qty / 1000, unit = 'kg' WHERE unit = 'gram'`).run();
    expect(needs()).toEqual(inGram);
  });

  it('produk tanpa resep atau dengan satuan salah dilaporkan, tidak hilang diam-diam', () => {
    const { db, batchId } = seeded();
    expect(getShoppingListGaps(db, batchId)).toEqual([]);
    db.prepare(`UPDATE recipe_ingredients SET unit = 'lembar' WHERE unit = 'butir'`).run();
    expect(getShoppingListGaps(db, batchId)[0].reason).toContain('tidak cocok');
    db.prepare('DELETE FROM recipes').run();
    const gaps = getShoppingListGaps(db, batchId);
    expect(gaps).toHaveLength(2);
    expect(gaps[0].reason).toBe('resepnya belum diisi');
  });

  it('migrasi memindahkan biaya versi sebelumnya dan aman dijalankan berulang', () => {
    const db = new Database(':memory:');
    db.exec(`
      CREATE TABLE stores (id INTEGER PRIMARY KEY);
      CREATE TABLE ingredients (id INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE batches (id INTEGER PRIMARY KEY, name TEXT, fixed_cost INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE orders (id INTEGER PRIMARY KEY, status TEXT);
      INSERT INTO batches (name, fixed_cost) VALUES ('PO Lama', 180000);
    `);
    migrateDatabase(db);
    db.prepare('UPDATE batches SET cost_labor = 5000').run();
    migrateDatabase(db);
    expect(db.prepare('SELECT name, cost_utilities, cost_labor, cost_other FROM batches').get()).toEqual({
      name: 'PO Lama',
      cost_utilities: 0,
      cost_labor: 5000,
      cost_other: 180000,
    });
  });
});

describe('API modal dan biaya', () => {
  let db: DB;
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

  const openBatchOfSari = () =>
    db
      .prepare(`SELECT b.id FROM batches b JOIN stores s ON s.id = b.store_id JOIN users u ON u.id = s.owner_id
                WHERE u.email = 'sari@takar.test' AND b.status = 'open'`)
      .get() as { id: number };

  it('biaya PO: pemilik bisa mengubah; toko lain, pembeli, dan nilai negatif ditolak', async () => {
    const batch = openBatchOfSari();
    const url = `/admin/batches/${batch.id}/costs`;
    const costs = { utilities: 30000, labor: 50000, other: 20000 };
    const sari = await login('sari@takar.test');

    const ok = await call('PATCH', url, sari, costs);
    expect(ok.status).toBe(200);
    expect(ok.body.breakEven.current.operatingCost).toBe(100000);

    expect((await call('PATCH', url, await login('rina@takar.test'), costs)).status).toBe(404);
    expect((await call('PATCH', url, await login('andi@pembeli.id'), costs)).status).toBe(403);
    expect((await call('PATCH', url, sari, { ...costs, labor: -1 })).status).toBe(400);
  });

  it('bahan disimpan dengan harga kemasan; satuan yang tidak cocok ditolak', async () => {
    const sari = await login('sari@takar.test');
    const body = { name: 'Tepung Baru', unit: 'gram', currentStock: 0, pack: { qty: 1, unit: 'kg', price: 14500 } };
    const ok = await call('POST', '/admin/ingredients', sari, body);
    expect(ok.status).toBe(201);
    expect(ok.body.ingredient).toMatchObject({ unit_cost: 14.5, pack_qty: 1, pack_unit: 'kg', pack_price: 14500 });
    expect((await call('POST', '/admin/ingredients', sari, { ...body, unit: 'butir' })).status).toBe(400);
  });

  it('perkiraan modal: hanya pemilik; resep bisa diganti perkiraan', async () => {
    const sari = await login('sari@takar.test');
    const product = (await call('GET', '/admin/products', sari)).body.products[0];
    const url = `/admin/products/${product.id}`;
    expect((await call('PATCH', `${url}/estimated-cost`, await login('rina@takar.test'), { estimatedCost: 1 })).status).toBe(404);
    expect((await call('PATCH', `${url}/estimated-cost`, sari, { estimatedCost: 0 })).status).toBe(400);

    const base = { name: product.name, unit: product.unit, price: product.price };
    // Tanpa menyebut resep, resep lama tetap aman
    await call('PUT', url, sari, base);
    let saved = (await call('GET', '/admin/products', sari)).body.products.find((p: { id: number }) => p.id === product.id);
    expect(saved.recipe).not.toBeNull();

    await call('PUT', url, sari, { ...base, recipe: null, estimatedCost: 15000 });
    saved = (await call('GET', '/admin/products', sari)).body.products.find((p: { id: number }) => p.id === product.id);
    expect(saved).toMatchObject({ recipe: null, estimated_cost: 15000 });
  });

  it('sesi login disimpan di cookie httpOnly, bisa dipulihkan, dan berakhir saat logout', async () => {
    const res = await call('POST', '/auth/login', undefined, { email: 'sari@takar.test', password: 'demo1234' });
    expect(res.setCookie).toMatch(/HttpOnly/);
    expect(res.setCookie).toMatch(/SameSite=Lax/);
    expect(res.body).not.toHaveProperty('token');

    const cookie = res.setCookie.split(';')[0];
    expect((await call('GET', '/auth/me', cookie)).body.user.email).toBe('sari@takar.test');
    expect((await call('GET', '/auth/me')).body.user).toBeNull();
    expect((await call('GET', '/auth/me', `${cookie}x`)).body.user).toBeNull();
    expect((await call('GET', '/admin/products', `${cookie}x`)).status).toBe(401);
    expect((await call('POST', '/auth/logout', cookie)).setCookie).toMatch(/takar_session=;/);
  });

  it('data biaya dan modal tidak bocor ke halaman publik', async () => {
    const batch = openBatchOfSari();
    for (const url of [`/batches/${batch.id}`, '/batches', '/stores']) {
      const text = JSON.stringify((await call('GET', url)).body);
      expect(text).not.toMatch(/cost_|estimated_cost|unit_cost/);
    }
  });
});
