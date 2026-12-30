import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { lockBatchCosts } from '../server/breakEven.ts';

export type DB = Database.Database;

export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('buyer', 'admin')),
  phone TEXT NOT NULL DEFAULT '',
  password_changed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL DEFAULT 'Bandung',
  description TEXT NOT NULL DEFAULT '',
  whatsapp TEXT NOT NULL DEFAULT '',
  logo_url TEXT NOT NULL DEFAULT '',
  dp_percentage INTEGER NOT NULL DEFAULT 50 CHECK (dp_percentage >= 10 AND dp_percentage <= 90),
  bank_info TEXT NOT NULL DEFAULT '',
  is_trial INTEGER NOT NULL DEFAULT 0 CHECK (is_trial IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 0),
  image_url TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  estimated_cost INTEGER CHECK (estimated_cost IS NULL OR estimated_cost > 0),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ingredients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  current_stock REAL NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
  unit_cost REAL NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  pack_qty REAL CHECK (pack_qty IS NULL OR pack_qty > 0),
  pack_unit TEXT,
  pack_price INTEGER CHECK (pack_price IS NULL OR pack_price >= 0),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL UNIQUE REFERENCES products(id) ON DELETE CASCADE,
  yield_qty REAL NOT NULL CHECK (yield_qty > 0),
  yield_unit TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS recipe_ingredients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  qty REAL NOT NULL CHECK (qty > 0),
  unit TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  open_at TEXT NOT NULL,
  close_at TEXT NOT NULL,
  pickup_start TEXT NOT NULL,
  pickup_end TEXT NOT NULL,
  max_quota INTEGER NOT NULL CHECK (max_quota > 0),
  booked_quota INTEGER NOT NULL DEFAULT 0 CHECK (booked_quota >= 0),
  dp_percentage INTEGER NOT NULL DEFAULT 50 CHECK (dp_percentage >= 10 AND dp_percentage <= 90),
  status TEXT NOT NULL CHECK (status IN ('open', 'closed', 'production', 'done')),
  notes TEXT NOT NULL DEFAULT '',
  cost_utilities INTEGER NOT NULL DEFAULT 0 CHECK (cost_utilities >= 0),
  cost_labor INTEGER NOT NULL DEFAULT 0 CHECK (cost_labor >= 0),
  cost_other INTEGER NOT NULL DEFAULT 0 CHECK (cost_other >= 0),
  dp_deadline_hours INTEGER NOT NULL DEFAULT 24 CHECK (dp_deadline_hours > 0),
  closed_by_quota INTEGER NOT NULL DEFAULT 0 CHECK (closed_by_quota IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS batch_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  price_override INTEGER CHECK (price_override IS NULL OR price_override >= 0),
  quota INTEGER NOT NULL CHECK (quota > 0),
  booked_qty INTEGER NOT NULL DEFAULT 0 CHECK (booked_qty >= 0),
  locked_hpp INTEGER,
  UNIQUE(batch_id, product_id)
);

CREATE TABLE IF NOT EXISTS batch_stock_usage (
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
  required_qty REAL NOT NULL CHECK (required_qty >= 0),
  taken_qty REAL NOT NULL CHECK (taken_qty >= 0),
  PRIMARY KEY (batch_id, ingredient_id)
);

CREATE TABLE IF NOT EXISTS pickup_slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  booked_count INTEGER NOT NULL DEFAULT 0 CHECK (booked_count >= 0)
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
  buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('pending_payment', 'dp_paid', 'paid', 'ready', 'picked_up', 'cancelled')),
  payment_mode TEXT NOT NULL DEFAULT 'dp' CHECK (payment_mode IN ('dp', 'full')),
  total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
  dp_amount INTEGER NOT NULL DEFAULT 0 CHECK (dp_amount >= 0),
  paid_amount INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  pickup_slot_id INTEGER NOT NULL REFERENCES pickup_slots(id) ON DELETE RESTRICT,
  pickup_code TEXT NOT NULL UNIQUE,
  buyer_note TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT UNIQUE,
  source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'whatsapp')),
  customer_name TEXT,
  customer_phone TEXT,
  payment_due_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  batch_product_id INTEGER NOT NULL REFERENCES batch_products(id) ON DELETE RESTRICT,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0)
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('dp', 'settlement')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  proof_url TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'rejected')),
  verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  verified_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shopping_lists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  generated_at TEXT NOT NULL,
  total_estimated_cost INTEGER NOT NULL DEFAULT 0 CHECK (total_estimated_cost >= 0)
);

CREATE TABLE IF NOT EXISTS shopping_list_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shopping_list_id INTEGER NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  required_qty REAL NOT NULL CHECK (required_qty >= 0),
  stock_qty REAL NOT NULL CHECK (stock_qty >= 0),
  reserved_qty REAL NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  to_buy_qty REAL NOT NULL CHECK (to_buy_qty >= 0),
  estimated_cost INTEGER NOT NULL DEFAULT 0 CHECK (estimated_cost >= 0)
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '/',
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stores_owner ON stores(owner_id);
CREATE INDEX IF NOT EXISTS idx_products_store ON products(store_id);
CREATE INDEX IF NOT EXISTS idx_ingredients_store ON ingredients(store_id);
CREATE INDEX IF NOT EXISTS idx_batches_store_status ON batches(store_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_batch ON orders(batch_id);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_id);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
`;

/** Menambah kolom baru ke database lama tanpa menghapus data yang sudah ada. */
export function migrateDatabase(db: DB) {
  const columnsOf = (table: string) => db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  const hasColumn = (table: string, column: string) => columnsOf(table).some((c) => c.name === column);
  const addColumn = (table: string, column: string, definition: string) => {
    if (columnsOf(table).length === 0 || hasColumn(table, column)) return false;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    return true;
  };

  db.transaction(() => {
    addColumn('ingredients', 'pack_qty', 'REAL CHECK (pack_qty IS NULL OR pack_qty > 0)');
    addColumn('ingredients', 'pack_unit', 'TEXT');
    addColumn('ingredients', 'pack_price', 'INTEGER CHECK (pack_price IS NULL OR pack_price >= 0)');
    addColumn('products', 'estimated_cost', 'INTEGER CHECK (estimated_cost IS NULL OR estimated_cost > 0)');
    addColumn('batches', 'cost_utilities', 'INTEGER NOT NULL DEFAULT 0 CHECK (cost_utilities >= 0)');
    addColumn('batches', 'cost_labor', 'INTEGER NOT NULL DEFAULT 0 CHECK (cost_labor >= 0)');
    const addedOther = addColumn('batches', 'cost_other', 'INTEGER NOT NULL DEFAULT 0 CHECK (cost_other >= 0)');
    // Versi awal fitur ini menyimpan satu angka total (fixed_cost); pindahkan ke "Bensin & lainnya".
    if (addedOther && hasColumn('batches', 'fixed_cost')) {
      db.exec('UPDATE batches SET cost_other = fixed_cost');
    }

    // Dapur contoh dari mode coba, tidak tampil di katalog publik.
    addColumn('stores', 'is_trial', 'INTEGER NOT NULL DEFAULT 0 CHECK (is_trial IN (0, 1))');

    // Versi sebelumnya mengisi rekening toko baru dengan kalimat ini, dan kalimatnya ikut tampil ke pembeli.
    if (hasColumn('stores', 'bank_info')) {
      db.exec("UPDATE stores SET bank_info = '' WHERE bank_info = 'Silakan lengkapi info rekening di pengaturan toko'");
    }

    // Batas waktu DP. Pesanan lama tidak punya payment_due_at, jadi tidak ikut dibatalkan otomatis.
    addColumn('batches', 'dp_deadline_hours', 'INTEGER NOT NULL DEFAULT 24 CHECK (dp_deadline_hours > 0)');
    addColumn('batches', 'closed_by_quota', 'INTEGER NOT NULL DEFAULT 0 CHECK (closed_by_quota IN (0, 1))');
    addColumn('orders', 'payment_due_at', 'TEXT');
    addColumn('users', 'password_changed_at', 'TEXT');
    // Pesanan WhatsApp: buyer_id berisi akun penjual yang mencatat, data pembeli ada di customer_*.
    addColumn('orders', 'source', "TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'whatsapp'))");
    addColumn('orders', 'customer_name', 'TEXT');
    addColumn('orders', 'customer_phone', 'TEXT');
    db.exec('CREATE INDEX IF NOT EXISTS idx_orders_payment_due ON orders(status, payment_due_at)');

    // Harga dan laba PO dikunci. PO lama memakai harga produk dan modal yang berlaku saat database diperbarui.
    addColumn('shopping_list_items', 'reserved_qty', 'REAL NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0)');
    if (hasColumn('batch_products', 'price_override')) {
      db.exec(`UPDATE batch_products SET price_override = (SELECT price FROM products WHERE id = product_id)
               WHERE price_override IS NULL`);
    }
    if (addColumn('batch_products', 'locked_hpp', 'INTEGER')) {
      const finished = db.prepare(`SELECT id FROM batches WHERE status = 'done'`).pluck().all() as number[];
      for (const batchId of finished) lockBatchCosts(db, batchId);
    }
  }).immediate();
}

const databasePath = () => process.env.DATABASE_PATH ?? path.resolve(process.cwd(), 'data', 'takar.db');

/**
 * Di Railway hanya folder volume yang bertahan saat aplikasi diperbarui; database di luar folder itu hilang.
 * `null` jika tidak berjalan di Railway, karena tidak ada cara untuk mengetahuinya.
 */
export function isStoragePermanent(): boolean | null {
  if (!process.env.RAILWAY_PROJECT_ID) return null;
  const mount = process.env.RAILWAY_VOLUME_MOUNT_PATH;
  return Boolean(mount) && !path.relative(mount!, databasePath()).startsWith('..');
}

export function createDatabase(dbPath?: string): DB {
  const target = dbPath ?? databasePath();
  if (target !== ':memory:') {
    const dir = path.dirname(target);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  const db = new Database(target);
  db.exec(SCHEMA_SQL);
  migrateDatabase(db);
  return db;
}

let singletonDb: DB | null = null;

export function getDb(): DB {
  if (!singletonDb) {
    singletonDb = createDatabase();
  }
  return singletonDb;
}
