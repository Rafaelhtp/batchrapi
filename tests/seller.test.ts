import { mkdtempSync, rmSync } from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import path from 'path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabase, migrateDatabase, type DB } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { nextSetupStep } from '../src/lib/setup.ts';
import { buildWhatsAppLink } from '../src/lib/utils.ts';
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

describe('Jadwal PO baru', () => {
  const open = async (over: Record<string, unknown>) => {
    const sari = await login('sari@takar.test');
    const { id } = (await call('POST', '/admin/products', sari, product())).body;
    return call('POST', '/admin/batches', sari, { ...batch(id), pickupStart: at(64), pickupEnd: at(68), pickupSlots: [slot(64, 66)], ...over });
  };
  // Dihitung dari satu waktu yang sama, supaya jam ambil dan waktu pengambilannya tidak selisih beberapa milidetik.
  const now = Date.now();
  const at = (h: number) => new Date(now + h * HOUR).toISOString();
  const slot = (from: number, to: number) => ({ startTime: at(from), endTime: at(to), capacity: 10 });

  it('ditolak jika waktu tutupnya sudah lewat, karena PO itu tidak akan pernah bisa dipesan', async () => {
    const res = await open({ openAt: inHours(-48), closeAt: inHours(-1) });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('sudah lewat');
  });

  it('ditolak jika ada jam ambil yang terbalik atau di luar waktu pengambilan, dan menyebut jam yang mana', async () => {
    const reversed = await open({ pickupSlots: [slot(64, 66), slot(67, 66)] });
    expect(reversed.status).toBe(400);
    expect(reversed.body.error).toContain('Jam ambil ke-2');

    for (const wrong of [slot(50, 65), slot(66, 70)]) {
      const outside = await open({ pickupSlots: [wrong] });
      expect(outside.status).toBe(400);
      expect(outside.body.error).toContain('Jam ambil ke-1');
    }
    expect((await open({ pickupSlots: [slot(64, 66), slot(66, 68)] })).status).toBe(201);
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

describe('Ringkasan penjual', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('"hari ini" dihitung menurut WIB, bukan UTC', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 30 Desember pukul 08.00 WIB; di UTC baru pukul 01.00.
    vi.setSystemTime(new Date('2026-12-30T01:00:00Z'));
    seedDatabase(db, { forceReset: true });
    const rina = await login('rina@takar.test');
    const today = async () => (await call('GET', '/admin/dashboard', rina)).body.summary.orders_today;
    const orders = db
      .prepare(
        `SELECT o.id FROM orders o JOIN batches b ON b.id = o.batch_id JOIN stores s ON s.id = b.store_id
         WHERE s.slug = 'dimsum-mbak-rina' ORDER BY o.id LIMIT 2`,
      )
      .all() as Array<{ id: number }>;
    expect(await today()).toBe(0);

    const setCreated = db.prepare('UPDATE orders SET created_at = ? WHERE id = ?');
    setCreated.run('2026-12-29T23:30:00.000Z', orders[0].id); // 30 Desember 06.30 WIB
    setCreated.run('2026-12-29T16:59:00.000Z', orders[1].id); // 29 Desember 23.59 WIB
    expect(await today()).toBe(1);
  });
});

describe('Mengubah PO', () => {
  const openBatch = async (cookie: string) => {
    const { batches } = (await call('GET', '/admin/batches', cookie)).body;
    const id = batches.find((b: { status: string }) => b.status === 'open').id as number;
    const detail = async () => (await call('GET', `/admin/batches/${id}`, cookie)).body;
    const { batch: po, products } = await detail();
    const form = {
      name: po.name,
      closeAt: po.close_at,
      maxQuota: po.max_quota,
      dpPercentage: po.dp_percentage,
      notes: po.notes,
      products: products.map((p: { id: number; quota: number }) => ({ batchProductId: p.id, quota: p.quota })),
    };
    const save = (over = {}, as = cookie) => call('PUT', `/admin/batches/${id}`, as, { ...form, ...over });
    return { id, po, products, form, detail, save };
  };

  it('nama, waktu tutup, dan kuota bisa diperbaiki tanpa mengubah pesanan yang sudah masuk', async () => {
    const rina = await login('rina@takar.test');
    const { po, products, form, detail, save } = await openBatch(rina);
    const closeAt = new Date(Date.parse(po.close_at) + HOUR).toISOString();
    const quotas = form.products.map((p: { batchProductId: number; quota: number }) => ({ ...p, quota: p.quota + 5 }));
    expect((await save({ name: 'PO Dimsum Akhir Tahun', closeAt, maxQuota: 50, products: quotas })).status).toBe(200);

    const after = await detail();
    expect(after.batch).toMatchObject({ name: 'PO Dimsum Akhir Tahun', close_at: closeAt, max_quota: 50, booked_quota: po.booked_quota });
    expect(after.products.map((p: { quota: number }) => p.quota)).toEqual(products.map((p: { quota: number }) => p.quota + 5));
  });

  it('PO yang terlanjur tertutup karena salah jam bisa dibuka lagi setelah waktu tutupnya diperbaiki', async () => {
    const rina = await login('rina@takar.test');
    const { id, detail, save } = await openBatch(rina);
    db.prepare('UPDATE batches SET close_at = ? WHERE id = ?').run(inHours(-1), id);
    const reopen = () => call('PATCH', `/admin/batches/${id}/status`, rina, { status: 'open' });
    const refused = await reopen();
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain('Ubah PO');

    // Nama tetap bisa diubah walau waktu tutupnya sudah lewat.
    const { close_at: past } = (await detail()).batch;
    expect((await save({ closeAt: past, name: 'Nama baru' })).status).toBe(200);
    expect((await save({ closeAt: inHours(5) })).status).toBe(200);
    expect((await reopen()).status).toBe(200);
  });

  it('menolak isian yang merugikan pembeli yang sudah memesan', async () => {
    const rina = await login('rina@takar.test');
    const { po, products, form, detail, save } = await openBatch(rina);
    const before = await detail();
    const cases: Array<[object, string]> = [
      [{ maxQuota: po.booked_quota - 1 }, 'sudah dipesan'],
      [
        { products: form.products.map((p: object, i: number) => (i === 0 ? { ...p, quota: products[0].booked_qty - 1 } : p)) },
        products[0].name,
      ],
      [{ closeAt: inHours(-2) }, 'sudah lewat'],
      [{ closeAt: new Date(Date.parse(po.pickup_start) + HOUR).toISOString() }, 'jam ambil'],
    ];
    for (const [over, message] of cases) {
      const res = await save(over);
      expect(res.status, message).toBe(400);
      expect(res.body.error).toContain(message);
    }
    expect((await save({}, await login('sari@takar.test'))).status).toBe(404);
    expect(await detail()).toEqual(before);
  });

  it('kuota yang disamakan dengan jumlah terpesan langsung menutup PO, seperti saat kuotanya habis dipesan', async () => {
    const rina = await login('rina@takar.test');
    const { po, detail, save } = await openBatch(rina);
    expect((await save({ maxQuota: po.booked_quota })).status).toBe(200);
    expect((await detail()).batch).toMatchObject({ status: 'closed', closed_by_quota: 1 });
  });

  it('PO yang sudah diproduksi tidak bisa diubah lagi', async () => {
    const rina = await login('rina@takar.test');
    const { id, save } = await openBatch(rina);
    await call('PATCH', `/admin/batches/${id}/status`, rina, { status: 'production' });
    expect((await save()).status).toBe(409);
  });
});

describe('Alamat API yang salah', () => {
  it('dijawab 404 dalam JSON, bukan halaman web', async () => {
    const res = await call('GET', '/tidak-ada');
    expect(res.status).toBe(404);
    expect(res.body.error).toBeTruthy();
  });
});

describe('Nomor WhatsApp', () => {
  const register = (phone: string) =>
    call('POST', '/auth/register', '', {
      email: `${Math.random().toString(36).slice(2)}@contoh.test`,
      password: 'rahasia123',
      name: 'Budi',
      phone,
      role: 'buyer',
    });

  it('diseragamkan saat mendaftar, dan yang bukan nomor ditolak', async () => {
    for (const phone of ['081234567890', '81234567890', '+62 812-3456-7890', '62 0812 3456 7890']) {
      expect((await register(phone)).body.user?.phone, phone).toBe('6281234567890');
    }
    for (const phone of ['asdfghjkl', '0812', 'nomor saya 0812345678']) {
      const res = await register(phone);
      expect(res.status, phone).toBe(400);
      expect(res.body.error, phone).toContain('Nomor WhatsApp');
    }
  });

  it('aturannya sama di profil toko, karena pembeli menghubungi toko lewat nomor itu', async () => {
    const dewi = await registerSeller();
    const save = (whatsapp: string) => call('PUT', '/admin/store', dewi, { ...profile('BCA 111222333 a.n. Dewi'), whatsapp });
    expect((await save('nomor saya')).status).toBe(400);
    expect((await save('0812-3456-7890')).body.store.whatsapp).toBe('6281234567890');
  });

  it('nomor lama yang tersimpan tanpa 0 atau 62 tetap menuju Indonesia, bukan Jepang (+81)', () => {
    expect(buildWhatsAppLink('81234567890', 'Halo')).toBe('https://wa.me/6281234567890?text=Halo');
  });
});
