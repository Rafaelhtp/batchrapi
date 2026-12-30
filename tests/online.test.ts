import { mkdtempSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import path from 'path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabase, type DB } from '../src/db/connection.ts';
import { restoreDemoData, seedDatabase } from '../src/db/seed.ts';
import { databasePath, uploadsPath } from '../src/db/storage.ts';
import { createApiRouter } from '../src/server/routes.ts';

const HOUR = 3600 * 1000;
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

let db: DB;
let server: Server | undefined;
let base: string;
let uploads: string;

const serve = async (options?: { restoreDemo?: boolean }) => {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use(createApiRouter(db, uploads, options));
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
};

beforeEach(() => {
  db = createDatabase(':memory:');
  uploads = mkdtempSync(path.join(tmpdir(), 'takar-'));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  if (server) await new Promise((resolve) => server!.close(resolve));
  server = undefined;
  rmSync(uploads, { recursive: true, force: true });
});

const call = async (method: string, url: string, cookie = '', body?: unknown, headers: Record<string, string> = {}) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
};
const login = async (email: string, password = 'demo1234') => (await call('POST', '/auth/login', '', { email, password })).cookie;
const register = (email: string, ip = '10.0.0.1') =>
  call(
    'POST',
    '/auth/register',
    '',
    { email, password: 'rahasia123', name: 'Ibu Dewi', phone: '081234567890', role: 'admin', storeName: 'Dapur Dewi', storeCity: 'Semarang' },
    { 'X-Forwarded-For': ip },
  );
const storeProfile = {
  name: 'Toko Iseng',
  city: 'Semarang',
  description: '',
  whatsapp: '081234567890',
  dpPercentage: 50,
  bankInfo: 'BCA 999 a.n. Penipu',
};

describe('Profil toko contoh', () => {
  beforeEach(async () => {
    seedDatabase(db);
    await serve();
  });

  it('tidak bisa diubah lewat akun demo, jadi nomor rekeningnya tidak bisa diganti orang iseng', async () => {
    const storeOf = (slug: string) => db.prepare('SELECT * FROM stores WHERE slug = ?').get(slug);
    const before = [storeOf('dapur-bu-sari'), storeOf('dimsum-mbak-rina')];
    for (const email of ['sari@takar.test', 'rina@takar.test']) {
      const res = await call('PUT', '/admin/store', await login(email), storeProfile);
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/contoh/);
    }
    expect([storeOf('dapur-bu-sari'), storeOf('dimsum-mbak-rina')]).toEqual(before);
  });

  it('penjual sungguhan tetap bisa mengubah profil tokonya', async () => {
    const { cookie } = await register('dewi@contoh.test');
    const res = await call('PUT', '/admin/store', cookie, { ...storeProfile, name: 'Dapur Dewi Baru' });
    expect(res.status).toBe(200);
    expect(res.body.store.name).toBe('Dapur Dewi Baru');
  });
});

describe('Pemulihan data contoh', () => {
  // 6 Januari 2027 pukul 10.17 WIB; pemulihan pertama 7 Januari pukul 03.00 WIB.
  const START = Date.parse('2027-01-06T03:17:00Z');
  const RESTORE = Date.parse('2027-01-06T20:00:00Z');

  /** Isi toko contoh tanpa nomor id, karena id produk dan pesanan boleh berbeda setelah dipulihkan. */
  const demoContent = (target: DB) => {
    const demo = `store_id IN (SELECT s.id FROM stores s JOIN users u ON u.id = s.owner_id WHERE u.email LIKE '%@takar.test')`;
    const all = (sql: string) => target.prepare(sql).all();
    return {
      users: all(`SELECT id, email, name, phone, role FROM users WHERE email LIKE '%@takar.test' OR email LIKE '%@pembeli.id' ORDER BY id`),
      stores: all(`SELECT id, name, slug, whatsapp, bank_info, created_at FROM stores WHERE slug IN ('dapur-bu-sari', 'dimsum-mbak-rina') ORDER BY id`),
      batches: all(`SELECT id, name, status, open_at, close_at, max_quota, booked_quota FROM batches WHERE ${demo} ORDER BY id`),
      products: all(`SELECT name, price, image_url, is_active FROM products WHERE ${demo} ORDER BY name`),
      ingredients: all(`SELECT name, unit, current_stock, unit_cost FROM ingredients WHERE ${demo} ORDER BY name`),
      slots: all(`SELECT start_time, booked_count FROM pickup_slots WHERE batch_id IN (SELECT id FROM batches WHERE ${demo}) ORDER BY batch_id, start_time`),
      orders: all(`SELECT code, status, paid_amount, pickup_code, created_at FROM orders WHERE batch_id IN (SELECT id FROM batches WHERE ${demo}) ORDER BY code`),
      payments: all(`SELECT p.type, p.amount, p.status FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.batch_id IN (SELECT id FROM batches WHERE ${demo}) ORDER BY o.code, p.type`),
      shopping: all(`SELECT i.name, sli.to_buy_qty FROM shopping_list_items sli JOIN ingredients i ON i.id = sli.ingredient_id WHERE i.${demo} ORDER BY i.name`),
      notifications: all(`SELECT n.title, n.is_read FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.email LIKE '%@takar.test' OR u.email LIKE '%@pembeli.id' ORDER BY n.title`),
    };
  };

  const messUp = () => {
    db.exec(`
      UPDATE stores SET name = 'Toko Iseng', bank_info = 'BCA 999 a.n. Penipu' WHERE slug = 'dapur-bu-sari';
      UPDATE products SET name = 'Kata Kasar', price = 1, is_active = 0;
      UPDATE batches SET name = 'PO Iseng', status = 'done', max_quota = 999;
      UPDATE ingredients SET current_stock = 0, unit_cost = 1;
      UPDATE orders SET status = 'cancelled', paid_amount = 0;
      UPDATE notifications SET is_read = 1;
      INSERT INTO products (store_id, name, unit, price, created_at) VALUES (1, 'Produk Iseng', 'pcs', 1, '2027-01-06T04:00:00Z');
      INSERT INTO batches (store_id, name, open_at, close_at, pickup_start, pickup_end, max_quota, status, created_at)
        SELECT store_id, 'PO Tambahan', open_at, close_at, pickup_start, pickup_end, 5, 'open', created_at FROM batches WHERE id = 1;
    `);
  };

  it('mengembalikan semua isi toko contoh setiap pukul 03.00 WIB, dengan tautan PO yang tetap sama', () => {
    seedDatabase(db, { now: new Date(START) });
    messUp();
    const messy = demoContent(db);

    expect(restoreDemoData(db, new Date(RESTORE - 1000))).toBe(false);
    expect(demoContent(db)).toEqual(messy);

    expect(restoreDemoData(db, new Date(RESTORE))).toBe(true);
    const fresh = createDatabase(':memory:');
    seedDatabase(fresh, { now: new Date(RESTORE) });
    expect(demoContent(db)).toEqual(demoContent(fresh));
    expect(db.pragma('foreign_key_check')).toEqual([]);

    // Sekali sehari saja, lalu berulang lagi pada pukul 03.00 berikutnya.
    messUp();
    expect(restoreDemoData(db, new Date(RESTORE + 23 * HOUR))).toBe(false);
    expect(restoreDemoData(db, new Date(RESTORE + 24 * HOUR))).toBe(true);
    expect(db.prepare(`SELECT COUNT(*) FROM products WHERE name IN ('Kata Kasar', 'Produk Iseng')`).pluck().get()).toBe(0);
  });

  it('tidak menyentuh akun, toko, dan pesanan di luar toko contoh', () => {
    seedDatabase(db, { now: new Date(START) });
    db.exec(`
      INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES
        (50, 'dewi@contoh.test', 'x', 'Ibu Dewi', 'admin', '2027-01-06T04:00:00Z'), (51, 'budi@contoh.test', 'x', 'Budi', 'buyer', '2027-01-06T04:00:00Z');
      INSERT INTO stores (id, owner_id, name, slug, created_at) VALUES (50, 50, 'Dapur Dewi', 'dapur-dewi', '2027-01-06T04:00:00Z');
      INSERT INTO products (id, store_id, name, unit, price, created_at) VALUES (50, 50, 'Nastar', 'toples', 60000, '2027-01-06T04:00:00Z');
      INSERT INTO batches (id, store_id, name, open_at, close_at, pickup_start, pickup_end, max_quota, status, created_at)
        SELECT 50, 50, 'PO Nastar', open_at, close_at, pickup_start, pickup_end, 20, 'open', created_at FROM batches WHERE id = 1;
      INSERT INTO batch_products (id, batch_id, product_id, price_override, quota) VALUES (50, 50, 50, 60000, 20);
      INSERT INTO pickup_slots (id, batch_id, start_time, end_time, capacity) SELECT 50, 50, start_time, end_time, 9 FROM pickup_slots WHERE id = 1;
    `);
    const order = db.prepare(
      `INSERT INTO orders (id, batch_id, buyer_id, code, status, total_amount, pickup_slot_id, pickup_code, created_at) VALUES (?, ?, ?, ?, 'paid', 60000, ?, ?, '2027-01-06T04:00:00Z')`,
    );
    order.run(90, 50, 51, 'PO-DEWI', 50, 'DEWI01');
    // Pembeli demo yang memesan di toko sungguhan: pesanan itu milik Ibu Dewi, jadi harus tetap ada.
    order.run(91, 50, 3, 'PO-ANDI', 50, 'ANDI01');
    // Pengunjung yang memesan di toko contoh: ikut dihapus beserta notifikasinya, supaya kuotanya kembali.
    order.run(92, 1, 51, 'PO-BUDI', 1, 'BUDI01');
    const notify = db.prepare(
      `INSERT INTO notifications (user_id, type, title, message, link, created_at) VALUES (51, 'order_created', ?, '', ?, '2027-01-06T04:00:00Z')`,
    );
    notify.run('pesanan di Dapur Dewi', '/orders/90');
    notify.run('pesanan di toko contoh', '/orders/92');

    const others = () => ({
      users: db.prepare('SELECT * FROM users WHERE id >= 50').all(),
      stores: db.prepare('SELECT * FROM stores WHERE id >= 50').all(),
      products: db.prepare('SELECT * FROM products WHERE store_id = 50').all(),
      batches: db.prepare('SELECT * FROM batches WHERE store_id = 50').all(),
      orders: db.prepare('SELECT * FROM orders WHERE batch_id = 50 ORDER BY id').all(),
    });
    const before = others();
    expect(restoreDemoData(db, new Date(RESTORE))).toBe(true);
    expect(others()).toEqual(before);
    expect(db.prepare(`SELECT 1 FROM orders WHERE code = 'PO-BUDI'`).get()).toBeUndefined();
    expect(db.prepare('SELECT title FROM notifications WHERE user_id = 51').pluck().all()).toEqual(['pesanan di Dapur Dewi']);
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });

  it('berjalan sendiri di hosting, tetapi tidak di laptop pengembang', async () => {
    const threeDaysAgo = new Date(Date.now() - 72 * HOUR);
    seedDatabase(db, { now: threeDaysAgo });
    const rename = () => db.exec(`UPDATE products SET name = 'Kata Kasar' WHERE id = 1`);
    const messy = () => db.prepare(`SELECT COUNT(*) FROM products WHERE name = 'Kata Kasar'`).pluck().get();

    rename();
    await serve();
    const sari = await login('sari@takar.test');
    expect(messy()).toBe(1);

    await new Promise((resolve) => server!.close(resolve));
    await serve({ restoreDemo: true });
    // Sesi yang sudah masuk sebelum pemulihan tetap berlaku.
    expect((await call('GET', '/admin/batches', sari)).body.batches).toHaveLength(2);
    expect(messy()).toBe(0);
  });
});

describe('Batas per pengunjung', () => {
  beforeEach(async () => {
    seedDatabase(db);
    await serve();
  });

  // Di Railway, X-Forwarded-For berisi alamat perantara yang berganti-ganti. Alamat pengunjungnya ada di X-Real-IP.
  const failedLogin = (realIp: string, proxyIp: string) =>
    call('POST', '/auth/login', '', { email: 'sari@takar.test', password: 'salah' }, { 'X-Real-IP': realIp, 'X-Forwarded-For': proxyIp });

  it('di Railway, login salah dihitung per pengunjung walau alamat perantaranya berganti', async () => {
    vi.stubEnv('RAILWAY_PROJECT_ID', 'uji');
    for (let i = 0; i < 10; i += 1) expect((await failedLogin('203.0.113.7', `152.0.0.${i}`)).status).toBe(401);
    expect((await failedLogin('203.0.113.7', '152.0.0.99')).status).toBe(429);
    // Pengunjung lain yang lewat perantara yang sama tidak ikut tertahan.
    expect((await failedLogin('203.0.113.8', '152.0.0.99')).status).toBe(401);
  });

  it('di luar Railway, X-Real-IP kiriman pengunjung diabaikan supaya batasnya tidak bisa diakali', async () => {
    for (let i = 0; i < 10; i += 1) expect((await failedLogin(`203.0.113.${i}`, '10.0.0.1')).status).toBe(401);
    expect((await failedLogin('203.0.113.99', '10.0.0.1')).status).toBe(429);
  });

  it('pendaftaran dibatasi 20 akun per jam dari satu alamat', async () => {
    // Isian yang ditolak tidak menghabiskan jatah.
    expect((await register('bukan-email')).status).toBe(400);
    for (let i = 0; i < 20; i += 1) expect((await register(`penjual${i}@contoh.test`)).status).toBe(201);
    expect((await register('penjual0@contoh.test')).status).toBe(429);
    const blocked = await register('penjual20@contoh.test');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/Coba lagi dalam \d+ menit/);
    expect((await register('penjual21@contoh.test', '10.0.0.2')).status).toBe(201);
  });

  it('unggah gambar dibatasi 40 per jam dari satu alamat', async () => {
    const andi = await login('andi@pembeli.id');
    const upload = (ip: string, dataUrl = PNG) => call('POST', '/uploads', andi, { dataUrl }, { 'X-Forwarded-For': ip });
    expect((await upload('10.0.0.1', 'data:text/plain;base64,aGFsbyBoYWxvIGhhbG8=')).status).toBe(400);
    for (let i = 0; i < 40; i += 1) expect((await upload('10.0.0.1')).status).toBe(201);
    const blocked = await upload('10.0.0.1');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/Coba lagi dalam \d+ menit/);
    expect(readdirSync(uploads)).toHaveLength(40);
    expect((await upload('10.0.0.2')).status).toBe(201);
  });

  it('unggahan berhenti sebelum penyimpanan penuh, supaya database tetap punya ruang', async () => {
    const andi = await login('andi@pembeli.id');
    const big = path.join(uploads, 'lama.jpg');
    writeFileSync(big, '');
    truncateSync(big, 300 * 1024 * 1024);
    const res = await call('POST', '/uploads', andi, { dataUrl: PNG });
    expect(res.status).toBe(507);
    expect(res.body.error).toMatch(/penuh/);
    expect(readdirSync(uploads)).toEqual(['lama.jpg']);
  });
});

describe('Penyimpanan di hosting', () => {
  // Railway menawarkan isi .env.example sebagai variabel, jadi lokasi untuk laptop bisa ikut terpasang di sana.
  beforeEach(() => {
    vi.stubEnv('DATABASE_PATH', './data/takar.db');
    vi.stubEnv('UPLOADS_DIR', './uploads');
  });

  it('di Railway, database dan gambar selalu masuk volume walau variabel lokasinya salah', () => {
    expect(databasePath()).toBe('./data/takar.db');
    expect(uploadsPath()).toBe(path.resolve('uploads'));

    vi.stubEnv('RAILWAY_VOLUME_MOUNT_PATH', '/data');
    expect(databasePath()).toBe(path.resolve('/data/takar.db'));
    expect(uploadsPath()).toBe(path.resolve('/data/uploads'));
  });

  it('/health memberi tahu kalau volumenya belum terpasang, karena isinya hilang saat web diperbarui', async () => {
    await serve();
    const permanent = async () => (await call('GET', '/health')).body.permanentStorage;
    expect(await permanent()).toBeNull();
    vi.stubEnv('RAILWAY_PROJECT_ID', 'uji');
    expect(await permanent()).toBe(false);
    vi.stubEnv('RAILWAY_VOLUME_MOUNT_PATH', '/data');
    expect(await permanent()).toBe(true);
  });
});

describe('Menghapus bahan', () => {
  let sari: string;
  const add = async () =>
    (
      await call('POST', '/admin/ingredients', sari, {
        name: 'Cokelat Batang',
        unit: 'gram',
        currentStock: 0,
        pack: { qty: 1, unit: 'kg', price: 90000 },
      })
    ).body.ingredient.id as number;

  beforeEach(async () => {
    seedDatabase(db);
    await serve();
    sari = await login('sari@takar.test');
  });

  it('bahan yang tercatat di daftar belanja ditolak dengan alasan dan nama PO-nya, bukan error server', async () => {
    const id = await add();
    db.prepare(
      `INSERT INTO shopping_list_items (shopping_list_id, ingredient_id, required_qty, stock_qty, to_buy_qty) SELECT id, ?, 1, 0, 1 FROM shopping_lists LIMIT 1`,
    ).run(id);
    const res = await call('DELETE', `/admin/ingredients/${id}`, sari);
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('daftar belanja');
    expect(res.body.error).toContain('Open PO Spesial Keluarga #13');
  });

  it('bahan yang belum pernah dipakai tetap bisa dihapus, dan bahan toko lain dianggap tidak ada', async () => {
    const id = await add();
    expect((await call('DELETE', `/admin/ingredients/${id}`, sari)).status).toBe(200);
    const rinas = db
      .prepare(`SELECT i.id FROM ingredients i JOIN stores s ON s.id = i.store_id WHERE s.slug = 'dimsum-mbak-rina' LIMIT 1`)
      .pluck()
      .get();
    expect((await call('DELETE', `/admin/ingredients/${rinas}`, sari)).status).toBe(404);
  });
});
