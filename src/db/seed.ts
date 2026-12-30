import { createDatabase, type DB } from './connection.ts';
import { DEMO_ACCOUNTS } from '../lib/demo.ts';
import { hashPassword } from '../server/auth.ts';
import { clearStore, generateShoppingList } from '../server/domain.ts';
import { sampleProofUrl } from '../server/sampleProof.ts';

export const SEED_IMAGES = {
  hero: '/src/assets/images/hero_kuliner_umkm_1798212769682.jpg',
  kueLapis: '/src/assets/images/product_kue_lapis_1798212771250.jpg',
  dimsumAyam: '/src/assets/images/product_dimsum_ayam_1798212771810.jpg',
  boluPandan: '/src/assets/images/product_bolu_pandan_1798212770137.jpg',
  risolesFrozen: '/src/assets/images/product_risoles_frozen_1798212770810.jpg',
} as const;

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

const DEMO_OWNERS = DEMO_ACCOUNTS.filter((a) => a.role === 'admin').map((a) => a.email);
const DEMO_BATCHES = {
  sariOpen: 'Open PO Akhir Pekan #14 — Lapis Legit & Bolu Pandan',
  sariClosed: 'Open PO Spesial Keluarga #13',
  rinaOpen: 'PO Dimsum & Risoles Frozen Mingguan #08',
} as const;

const DEMO_ORDER_PREFIX = 'PO-20261224-';

/** Pukul 21.00 WIB (14.00 UTC) terakhir yang sudah lewat. Titik acuan bulat ini membuat jam di data contoh ikut bulat. */
function lastNinePmWib(now: Date): number {
  const offset = 14 * HOUR_MS;
  return Math.floor((now.getTime() - offset) / DAY_MS) * DAY_MS + offset;
}

export function seedDatabase(db: DB, options: { forceReset?: boolean; now?: Date } = {}) {
  const existingUsers = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (existingUsers.cnt > 0 && !options.forceReset) {
    return { skipped: true };
  }

  const tx = db.transaction(() => {
    if (options.forceReset) {
      db.exec(`
        DELETE FROM notifications;
        DELETE FROM shopping_list_items;
        DELETE FROM shopping_lists;
        DELETE FROM payments;
        DELETE FROM order_items;
        DELETE FROM orders;
        DELETE FROM pickup_slots;
        DELETE FROM batch_products;
        DELETE FROM batches;
        DELETE FROM recipe_ingredients;
        DELETE FROM recipes;
        DELETE FROM ingredients;
        DELETE FROM products;
        DELETE FROM stores;
        DELETE FROM users;
      `);
    }
    insertDemoData(db, options.now ?? new Date());
  });
  tx.immediate();
  return { skipped: false };
}

/**
 * Mengisi akun dan toko contoh. Akun dan toko yang sudah ada ditimpa dengan id yang sama, supaya sesi login dan
 * tautan toko tetap berlaku. `keepBatchIds` berisi id untuk [PO buka, PO tutup] Bu Sari dan [PO buka] Mbak Rina.
 */
function insertDemoData(db: DB, now: Date, keepBatchIds: Array<number | undefined> = []) {
  const baseMs = lastNinePmWib(now);
  const isoOffsetHours = (hours: number) => new Date(baseMs + hours * HOUR_MS).toISOString();
  // Menjadi created_at toko contoh yang dibaca refreshDemoDates, dan created_at akunnya yang dibaca restoreDemoData.
  const nowIso = isoOffsetHours(0);

  const tx = db.transaction(() => {
    const demoPassHash = hashPassword('demo1234');

    // 1. Users (2 Admin UMKM + 2 Buyer Demo)
    const insertUser = db
      .prepare(
        `INSERT INTO users (email, password_hash, name, role, phone, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash, name = excluded.name,
           role = excluded.role, phone = excluded.phone, created_at = excluded.created_at
         RETURNING id`,
      )
      .pluck();

    const sariId = Number(
      insertUser.get('sari@takar.test', demoPassHash, 'Bu Sari Rahmawati', 'admin', '6281220011223', nowIso),
    );
    const rinaId = Number(
      insertUser.get('rina@takar.test', demoPassHash, 'Mbak Rina Kartika', 'admin', '6281311223344', nowIso),
    );
    const andiId = Number(
      insertUser.get('andi@pembeli.id', demoPassHash, 'Andi Pratama', 'buyer', '6285612345678', nowIso),
    );
    const nadiaId = Number(
      insertUser.get('nadia@pembeli.id', demoPassHash, 'Nadia Kusuma', 'buyer', '6287798765432', nowIso),
    );

    // 2. Stores
    const insertStore = db
      .prepare(
        `INSERT INTO stores (owner_id, name, slug, city, description, whatsapp, logo_url, dp_percentage, bank_info, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (slug) DO UPDATE SET name = excluded.name, city = excluded.city, description = excluded.description,
           whatsapp = excluded.whatsapp, logo_url = excluded.logo_url, dp_percentage = excluded.dp_percentage,
           bank_info = excluded.bank_info, created_at = excluded.created_at
         RETURNING id`,
      )
      .pluck();

    const storeSariId = Number(
      insertStore.get(
        sariId,
        'Dapur Bu Sari',
        'dapur-bu-sari',
        'Bandung',
        'Kue basah klasik, Lapis Legit Wijsman, dan Bolu Pandan Chiffon dipanggang fresh setiap akhir pekan dari dapur Ciumbuleuit, Bandung.',
        '6281220011223',
        SEED_IMAGES.kueLapis,
        50,
        'BCA 7770123456 a.n. Sari Rahmawati',
        nowIso,
      ),
    );

    const storeRinaId = Number(
      insertStore.get(
        rinaId,
        'Dimsum Mbak Rina',
        'dimsum-mbak-rina',
        'Jakarta',
        'Dimsum ayam udang 100% daging segar tanpa pengawet & risoles smoked beef frozen homemade untuk stok camilan keluarga Jakarta.',
        '6281311223344',
        SEED_IMAGES.dimsumAyam,
        50,
        'Mandiri 1240009876543 a.n. Rina Kartika',
        nowIso,
      ),
    );

    // 3. Ingredients (Dapur Bu Sari)
    const insertIng = db.prepare(
      `INSERT INTO ingredients (store_id, name, unit, current_stock, unit_cost, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );

    const ingButter = Number(
      insertIng.run(storeSariId, 'Mentega Wijsman', 'gram', 600, 320, nowIso).lastInsertRowid,
    );
    const ingTelur = Number(
      insertIng.run(storeSariId, 'Telur Ayam Omega', 'butir', 40, 2600, nowIso).lastInsertRowid,
    );
    const ingTepung = Number(
      insertIng.run(storeSariId, 'Tepung Terigu Protein Rendah', 'gram', 2000, 18, nowIso).lastInsertRowid,
    );
    const ingGula = Number(
      insertIng.run(storeSariId, 'Gula Halus Premium', 'gram', 1500, 22, nowIso).lastInsertRowid,
    );
    const ingSantan = Number(
      insertIng.run(storeSariId, 'Santan Kental Segar', 'ml', 500, 35, nowIso).lastInsertRowid,
    );
    const ingPandan = Number(
      insertIng.run(storeSariId, 'Pasta Pandan Alami', 'ml', 120, 180, nowIso).lastInsertRowid,
    );
    const ingSpekuk = Number(
      insertIng.run(storeSariId, 'Bumbu Spekuk Harum', 'gram', 30, 850, nowIso).lastInsertRowid,
    );

    // Ingredients (Dimsum Mbak Rina)
    const ingAyam = Number(
      insertIng.run(storeRinaId, 'Paha Ayam Fillet Giling', 'gram', 2500, 68, nowIso).lastInsertRowid,
    );
    const ingUdang = Number(
      insertIng.run(storeRinaId, 'Udang Kupas Segar', 'gram', 800, 145, nowIso).lastInsertRowid,
    );
    const ingKulitDimsum = Number(
      insertIng.run(storeRinaId, 'Kulit Dimsum Premium', 'lembar', 200, 350, nowIso).lastInsertRowid,
    );
    const ingTapioka = Number(
      insertIng.run(storeRinaId, 'Tepung Tapioka', 'gram', 1000, 20, nowIso).lastInsertRowid,
    );
    const ingSmokedBeef = Number(
      insertIng.run(storeRinaId, 'Smoked Beef Iris', 'lembar', 60, 2800, nowIso).lastInsertRowid,
    );
    const ingMayo = Number(
      insertIng.run(storeRinaId, 'Mayones Maestro', 'gram', 900, 55, nowIso).lastInsertRowid,
    );

    // 4. Products
    const insertProd = db.prepare(
      `INSERT INTO products (store_id, name, description, unit, price, image_url, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
    );

    const prodKueLapis = Number(
      insertProd.run(
        storeSariId,
        'Kue Lapis Legit Spesial',
        'Lapis legit beraroma rempah spekuk & mentega Wijsman, dipotong rapi per slice tebal (1 loyang = 8 slice).',
        'slice',
        25000,
        SEED_IMAGES.kueLapis,
        nowIso,
      ).lastInsertRowid,
    );

    const prodBoluPandan = Number(
      insertProd.run(
        storeSariId,
        'Bolu Pandan Chiffon Lembut',
        'Chiffon pandan suji asli dengan santan kental, tekstur kapas super lembut dalam ukuran loyang utuh 20cm.',
        'loyang',
        85000,
        SEED_IMAGES.boluPandan,
        nowIso,
      ).lastInsertRowid,
    );

    const prodDimsum = Number(
      insertProd.run(
        storeRinaId,
        'Dimsum Ayam Udang (Isi 10)',
        'Siomay dimsum ayam udang padat dengan topping wortel, jamur, & chili oil rumahan. Siap kukus atau hangat.',
        'pack (10 pcs)',
        48000,
        SEED_IMAGES.dimsumAyam,
        nowIso,
      ).lastInsertRowid,
    );

    const prodRisoles = Number(
      insertProd.run(
        storeRinaId,
        'Risoles Smoked Beef Mayo (Isi 6)',
        'Risoles kulit tipis renyah isi smoked beef, telur rebus, dan saus mayo creamy. Tersedia kemasan box frozen.',
        'box (6 pcs)',
        42000,
        SEED_IMAGES.risolesFrozen,
        nowIso,
      ).lastInsertRowid,
    );

    // 5. Recipes & Recipe Ingredients (BoM)
    const insertRecipe = db.prepare(
      `INSERT INTO recipes (product_id, yield_qty, yield_unit, notes) VALUES (?, ?, ?, ?)`,
    );
    const insertRi = db.prepare(
      `INSERT INTO recipe_ingredients (recipe_id, ingredient_id, qty, unit) VALUES (?, ?, ?, ?)`,
    );

    // Kue Lapis: 1 loyang = 8 slice
    const recKueLapis = Number(
      insertRecipe.run(
        prodKueLapis,
        8,
        'slice',
        '1 resep = 1 loyang ukuran 20x20cm menghasilkan 8 slice tebal.',
      ).lastInsertRowid,
    );
    insertRi.run(recKueLapis, ingButter, 400, 'gram');
    insertRi.run(recKueLapis, ingTelur, 16, 'butir');
    insertRi.run(recKueLapis, ingTepung, 200, 'gram');
    insertRi.run(recKueLapis, ingGula, 300, 'gram');
    insertRi.run(recKueLapis, ingSpekuk, 15, 'gram');

    // Bolu Pandan: yield 1 loyang
    const recBoluPandan = Number(
      insertRecipe.run(prodBoluPandan, 1, 'loyang', '1 resep menghasilkan 1 loyang chiffon diameter 20cm.').lastInsertRowid,
    );
    insertRi.run(recBoluPandan, ingTelur, 6, 'butir');
    insertRi.run(recBoluPandan, ingTepung, 150, 'gram');
    insertRi.run(recBoluPandan, ingGula, 140, 'gram');
    insertRi.run(recBoluPandan, ingSantan, 180, 'ml');
    insertRi.run(recBoluPandan, ingPandan, 20, 'ml');

    // Dimsum Ayam: yield 1 pack (10 pcs)
    const recDimsum = Number(
      insertRecipe.run(prodDimsum, 1, 'pack (10 pcs)', '1 resep = 10 pcs dimsum ayam udang ukuran jumbo.').lastInsertRowid,
    );
    insertRi.run(recDimsum, ingAyam, 250, 'gram');
    insertRi.run(recDimsum, ingUdang, 100, 'gram');
    insertRi.run(recDimsum, ingKulitDimsum, 10, 'lembar');
    insertRi.run(recDimsum, ingTapioka, 60, 'gram');

    // Risoles Frozen: yield 1 box (6 pcs)
    const recRisoles = Number(
      insertRecipe.run(prodRisoles, 1, 'box (6 pcs)', '1 resep = 6 pcs risoles smoked beef mayones.').lastInsertRowid,
    );
    insertRi.run(recRisoles, ingSmokedBeef, 6, 'lembar');
    insertRi.run(recRisoles, ingMayo, 120, 'gram');
    insertRi.run(recRisoles, ingKulitDimsum, 6, 'lembar');

    // 6. Batches
    const insertBatch = db.prepare(
      `INSERT INTO batches (
        id, store_id, name, open_at, close_at, pickup_start, pickup_end,
        max_quota, dp_percentage, status, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    // Kuota yang terisi tidak ditulis di sini; angkanya dihitung dari pesanan contoh di bagian 9.
    // Batch 1: OPEN — Dapur Bu Sari
    const batchOpenSariId = Number(
      insertBatch.run(
        keepBatchIds[0] ?? null,
        storeSariId,
        DEMO_BATCHES.sariOpen,
        isoOffsetHours(-12),
        isoOffsetHours(48),
        isoOffsetHours(64),
        isoOffsetHours(72),
        50,
        50,
        'open',
        'Dipanggang subuh hari pengambilan. Wajib DP 50% untuk mengunci kuota.',
        isoOffsetHours(-12),
      ).lastInsertRowid,
    );

    // Batch 2: CLOSED — Dapur Bu Sari, 5 orders in 5 distinct statuses + shopping list generated
    const batchClosedSariId = Number(
      insertBatch.run(
        keepBatchIds[1] ?? null,
        storeSariId,
        DEMO_BATCHES.sariClosed,
        isoOffsetHours(-96),
        isoOffsetHours(-6),
        isoOffsetHours(13),
        isoOffsetHours(21),
        40,
        50,
        'closed',
        'Kuota sudah ditutup. Daftar belanja bahan baku sudah dihitung untuk seluruh pesanan terverifikasi.',
        isoOffsetHours(-96),
      ).lastInsertRowid,
    );

    // Batch 3: OPEN — Dimsum Mbak Rina (Jakarta)
    const batchOpenRinaId = Number(
      insertBatch.run(
        keepBatchIds[2] ?? null,
        storeRinaId,
        DEMO_BATCHES.rinaOpen,
        isoOffsetHours(-6),
        isoOffsetHours(42),
        isoOffsetHours(61),
        isoOffsetHours(69),
        40,
        50,
        'open',
        'Pengambilan hangat atau frozen pack di dapur Kemang, Jakarta Selatan.',
        isoOffsetHours(-6),
      ).lastInsertRowid,
    );

    // Biaya operasional contoh (gas & listrik, upah, lainnya) untuk fitur Simulasi Anti-Boncos
    const setCosts = db.prepare('UPDATE batches SET cost_utilities = ?, cost_labor = ?, cost_other = ? WHERE id = ?');
    setCosts.run(50000, 100000, 30000, batchOpenSariId);
    setCosts.run(40000, 90000, 20000, batchClosedSariId);
    setCosts.run(35000, 70000, 15000, batchOpenRinaId);

    // 7. Batch Products
    const insertBp = db.prepare(
      'INSERT INTO batch_products (batch_id, product_id, price_override, quota) SELECT ?, id, price, ? FROM products WHERE id = ?',
    );
    const addProduct = (batchId: number, productId: number, quota: number) =>
      Number(insertBp.run(batchId, quota, productId).lastInsertRowid);

    const openLapis = addProduct(batchOpenSariId, prodKueLapis, 32);
    const openBolu = addProduct(batchOpenSariId, prodBoluPandan, 18);
    // Bolu dimasukkan lebih dulu karena foto produk pertama menjadi sampul PO, supaya tidak kembar dengan Batch 1.
    const closedBolu = addProduct(batchClosedSariId, prodBoluPandan, 8);
    const closedLapis = addProduct(batchClosedSariId, prodKueLapis, 32);
    const rinaDimsum = addProduct(batchOpenRinaId, prodDimsum, 25);
    const rinaRisoles = addProduct(batchOpenRinaId, prodRisoles, 15);

    // 8. Pickup Slots (3 per PO, masing-masing 2 jam)
    const insertSlot = db.prepare(
      'INSERT INTO pickup_slots (batch_id, start_time, end_time, capacity) VALUES (?, ?, ?, ?)',
    );
    const addSlots = (batchId: number, firstHour: number, capacities: number[]) =>
      capacities.map((capacity, i) =>
        Number(
          insertSlot.run(batchId, isoOffsetHours(firstHour + i * 2), isoOffsetHours(firstHour + i * 2 + 2), capacity)
            .lastInsertRowid,
        ),
      );
    // Jam kedua PO Bu Sari sengaja penuh, supaya tampilan jam yang habis ikut terlihat.
    const openSlots = addSlots(batchOpenSariId, 64, [6, 4, 6]);
    const closedSlots = addSlots(batchClosedSariId, 13, [4, 4, 4]);
    const rinaSlots = addSlots(batchOpenRinaId, 61, [6, 6, 6]);

    // 9. Pesanan contoh
    const insertOrder = db.prepare(
      `INSERT INTO orders (
        batch_id, buyer_id, code, status, payment_mode, total_amount, dp_amount, paid_amount,
        pickup_slot_id, pickup_code, buyer_note, idempotency_key, source, customer_name, customer_phone, created_at
      ) SELECT batch_id, ?, ?, ?, ?, ?, ?, ?, id, ?, ?, ?, ?, ?, ?, ? FROM pickup_slots WHERE id = ?`,
    );
    const insertOrderItem = db.prepare(
      `INSERT INTO order_items (order_id, batch_product_id, qty, unit_price, subtotal)
       SELECT ?, bp.id, ?, p.price, p.price * ? FROM batch_products bp JOIN products p ON p.id = bp.product_id WHERE bp.id = ?`,
    );
    const insertPayment = db.prepare(
      `INSERT INTO payments (order_id, type, amount, proof_url, status, verified_by, verified_at, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const priceOf = db
      .prepare('SELECT p.price FROM batch_products bp JOIN products p ON p.id = bp.product_id WHERE bp.id = ?')
      .pluck();
    let demoOrderCount = 0;

    /** `buyer` berupa id akun pembeli, atau nama pembeli untuk pesanan yang dicatat penjual dari WhatsApp. */
    const addOrder = (order: {
      code: string;
      pickupCode: string;
      seller: number;
      buyer: number | string;
      slot: number;
      items: Array<[batchProductId: number, qty: number]>;
      status: 'pending_payment' | 'dp_paid' | 'paid' | 'ready' | 'picked_up';
      mode?: 'dp' | 'full';
      /** Jam terhadap titik acuan, selalu negatif. */
      at: number;
      note?: string;
      paymentNote?: string;
    }) => {
      const { seller, buyer, status, mode = 'dp', at } = order;
      const viaWhatsApp = typeof buyer === 'string';
      const items = order.items.filter(([, qty]) => qty > 0);
      const total = items.reduce((sum, [bp, qty]) => sum + (priceOf.get(bp) as number) * qty, 0);
      const dp = mode === 'dp' ? total / 2 : total;
      const paid = status === 'pending_payment' ? 0 : status === 'dp_paid' ? dp : total;
      demoOrderCount += 1;

      const orderId = Number(
        insertOrder.run(
          viaWhatsApp ? seller : buyer,
          order.code,
          status,
          mode,
          total,
          dp,
          paid,
          order.pickupCode,
          order.note ?? '',
          `seed-ord-${demoOrderCount}`,
          viaWhatsApp ? 'whatsapp' : 'app',
          viaWhatsApp ? buyer : null,
          viaWhatsApp ? '' : null,
          isoOffsetHours(at),
          order.slot,
        ).lastInsertRowid,
      );
      for (const [bp, qty] of items) insertOrderItem.run(orderId, qty, qty, bp);

      // Penjual mencatat sendiri pembayaran WhatsApp, jadi tidak ada bukti yang perlu dicek.
      const pay = (type: 'dp' | 'settlement', amount: number, hour: number, note: string) => {
        const pending = status === 'pending_payment';
        insertPayment.run(
          orderId,
          type,
          amount,
          viaWhatsApp ? '' : sampleProofUrl(orderId, type),
          pending ? 'pending' : 'verified',
          pending ? null : seller,
          pending ? null : isoOffsetHours(hour + 0.5),
          viaWhatsApp ? 'Dicatat penjual (pesanan WhatsApp)' : (order.paymentNote ?? note),
          isoOffsetHours(hour),
        );
      };
      if (status === 'pending_payment') {
        if (!viaWhatsApp) pay('dp', dp, at + 0.5, 'Menunggu dicek');
      } else {
        if (mode === 'dp') pay('dp', dp, at + 0.5, 'DP masuk rekening');
        if (paid > dp || mode === 'full') pay('settlement', mode === 'full' ? total : total - dp, at + 1, 'Sudah lunas');
      }
      return orderId;
    };

    // PO #13 (tutup): satu pesanan untuk tiap status
    const closed = { seller: sariId };
    addOrder({
      ...closed,
      code: 'PO-20261224-A101',
      pickupCode: 'K7M2P9',
      buyer: andiId,
      slot: closedSlots[0],
      items: [[closedLapis, 8]],
      status: 'pending_payment',
      at: -20,
      note: 'Tolong pisahkan kotak jadi 2 ya Bu.',
      paymentNote: 'Transfer BCA m-Banking a.n. Andi Pratama',
    });
    const orderDpPaid = addOrder({
      ...closed,
      code: 'PO-20261224-B202',
      pickupCode: 'R4N8V3',
      buyer: andiId,
      slot: closedSlots[0],
      items: [
        [closedLapis, 8],
        [closedBolu, 1],
      ],
      status: 'dp_paid',
      at: -30,
      note: 'Untuk acara arisan keluarga.',
    });
    addOrder({
      ...closed,
      code: 'PO-20261224-C303',
      pickupCode: 'H9T5W2',
      buyer: nadiaId,
      slot: closedSlots[1],
      items: [
        [closedLapis, 8],
        [closedBolu, 2],
      ],
      status: 'paid',
      mode: 'full',
      at: -36,
      note: 'Tambahkan kartu ucapan Selamat Tahun Baru.',
    });
    // Kode ambil X6D3Q8 dipakai di README untuk mencoba serah terima.
    const orderReady = addOrder({
      ...closed,
      code: 'PO-20261224-D404',
      pickupCode: 'X6D3Q8',
      buyer: andiId,
      slot: closedSlots[1],
      items: [
        [closedLapis, 4],
        [closedBolu, 2],
      ],
      status: 'ready',
      at: -48,
      note: 'Diambil sendiri pakai motor.',
    });
    addOrder({
      ...closed,
      code: 'PO-20261224-E505',
      pickupCode: 'M2F7C4',
      buyer: nadiaId,
      slot: closedSlots[2],
      items: [
        [closedLapis, 4],
        [closedBolu, 1],
      ],
      status: 'picked_up',
      mode: 'full',
      at: -60,
    });

    // PO yang sedang buka: [kode, kode ambil, pembeli, urutan jam ambil, [produk 1, produk 2], status, jam pesan]
    type OpenOrder = [string, string, number | string, number, [number, number], 'pending_payment' | 'dp_paid' | 'paid', number];
    const sariOrders: OpenOrder[] = [
      ['PO-20261225-F606', 'P8J4L6', andiId, 0, [2, 1], 'dp_paid', -4],
      ['PO-20261225-G707', 'B5W9T3', 'Ibu Ratna', 0, [4, 1], 'dp_paid', -11],
      ['PO-20261225-H808', 'C7K2R8', nadiaId, 0, [4, 1], 'paid', -10],
      ['PO-20261225-J909', 'D3V6N4', 'Pak Budi', 1, [0, 2], 'paid', -9.5],
      ['PO-20261225-K110', 'F8Q4M7', 'Bu Lestari', 1, [3, 1], 'dp_paid', -8],
      ['PO-20261225-L211', 'G2T9P5', 'Kak Fajar', 1, [2, 2], 'dp_paid', -7],
      ['PO-20261225-M312', 'H6R3W8', 'Bu Endang', 1, [4, 1], 'paid', -6],
      ['PO-20261225-N413', 'J4C7V2', 'Mbak Tika', 2, [2, 1], 'dp_paid', -5],
      ['PO-20261225-P514', 'L9M5K3', 'Pak Hendra', 2, [0, 2], 'paid', -3],
      ['PO-20261225-Q615', 'N7B2T6', 'Bu Yuni', 2, [3, 2], 'pending_payment', -2],
    ];
    const rinaOrders: OpenOrder[] = [
      ['PO-20261225-R716', 'Q5D8H2', nadiaId, 0, [3, 1], 'dp_paid', -5.5],
      ['PO-20261225-S817', 'R9F4J7', andiId, 0, [2, 2], 'paid', -5],
      ['PO-20261225-T918', 'T3K6L8', 'Bu Wulan', 1, [4, 0], 'dp_paid', -4],
      ['PO-20261225-U119', 'V8N2P4', 'Pak Joko', 1, [2, 3], 'paid', -3.5],
      ['PO-20261225-V220', 'W4M7Q9', 'Kak Sinta', 1, [3, 1], 'dp_paid', -3],
      ['PO-20261225-W321', 'Z6R3C5', 'Ibu Maya', 2, [3, 2], 'pending_payment', -2],
    ];
    const addOpenOrders = (seller: number, slots: number[], products: [number, number], orders: OpenOrder[]) => {
      for (const [code, pickupCode, buyer, slot, qty, status, at] of orders) {
        addOrder({
          code,
          pickupCode,
          seller,
          buyer,
          slot: slots[slot],
          items: [
            [products[0], qty[0]],
            [products[1], qty[1]],
          ],
          status,
          at,
        });
      }
    };
    addOpenOrders(sariId, openSlots, [openLapis, openBolu], sariOrders);
    addOpenOrders(rinaId, rinaSlots, [rinaDimsum, rinaRisoles], rinaOrders);

    // Kuota dan jam ambil yang terisi selalu dihitung dari pesanannya, supaya angkanya tidak bisa berbeda.
    db.exec(`
      UPDATE batch_products SET booked_qty =
        (SELECT COALESCE(SUM(qty), 0) FROM order_items WHERE batch_product_id = batch_products.id);
      UPDATE batches SET booked_quota =
        (SELECT COALESCE(SUM(booked_qty), 0) FROM batch_products WHERE batch_id = batches.id);
      UPDATE pickup_slots SET booked_count =
        (SELECT COUNT(*) FROM orders WHERE pickup_slot_id = pickup_slots.id);
    `);

    // 10. Seed Notifications
    const insertNotif = db.prepare(
      `INSERT INTO notifications (user_id, type, title, message, link, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
    );
    insertNotif.run(
      sariId,
      'payment_submitted',
      'Bukti DP menunggu verifikasi (PO-20261224-A101)',
      'Andi Pratama mengunggah bukti DP Rp 100.000. Segera verifikasi agar masuk daftar produksi.',
      '/admin/payments',
      isoOffsetHours(-2),
    );
    insertNotif.run(
      andiId,
      'payment_verified',
      'DP Pesanan PO-20261224-B202 diterima',
      'Pembayaran DP Rp 142.500 telah diverifikasi. Sisa pelunasan Rp 142.500 dapat diunggah sebelum jadwal ambil.',
      `/orders/${orderDpPaid}`,
      isoOffsetHours(-3),
    );
    insertNotif.run(
      andiId,
      'order_ready',
      'Pesanan PO-20261224-D404 siap diambil!',
      'Tunjukkan kode ambil X6D3Q8 kepada Dapur Bu Sari saat pengambilan.',
      `/orders/${orderReady}`,
      isoOffsetHours(-1),
    );

    return { batchClosedSariId, sariId };
  });

  const { sariId, batchClosedSariId } = tx.immediate();

  // 11. Generate 1 audited Shopping List snapshot for the closed batch
  generateShoppingList(db, sariId, batchClosedSariId, now);
}

// Data contoh dibuat dengan titik acuan pukul 21.00 WIB; 30 jam sesudahnya adalah pukul 03.00 WIB, saat web sepi.
const RESTORE_AFTER_MS = 30 * HOUR_MS;

/**
 * Mengembalikan akun dan toko contoh seperti semula, sekali sehari mulai pukul 03.00 WIB. Kata sandi akun contoh diketahui
 * semua orang, jadi perubahan apa pun dari pengunjung tidak boleh bertahan lama. Toko lain tidak disentuh.
 */
export function restoreDemoData(db: DB, now: Date = new Date()): boolean {
  const emails = DEMO_ACCOUNTS.map((a) => a.email);
  const demoUsers = `SELECT id FROM users WHERE email IN (${emails.map(() => '?').join(', ')})`;
  const last = db.prepare(`SELECT MIN(created_at) FROM users WHERE id IN (${demoUsers})`).pluck().get(...emails) as string | null;
  if (!last || now.getTime() - Date.parse(last) < RESTORE_AFTER_MS) return false;

  const tx = db.transaction(() => {
    const storeIdOf = (email: string) =>
      db.prepare('SELECT s.id FROM stores s JOIN users u ON u.id = s.owner_id WHERE u.email = ?').pluck().get(email) as number;
    // PO bawaan selalu yang paling awal di tokonya. Nomornya dipertahankan supaya tautan /batches/1 tidak mati.
    const batchIdsOf = (storeId: number) =>
      db.prepare('SELECT id FROM batches WHERE store_id = ? ORDER BY id').pluck().all(storeId) as number[];
    const [sari, rina] = DEMO_OWNERS.map(storeIdOf);
    const keepBatchIds = [...[0, 1].map((i) => batchIdsOf(sari)[i]), batchIdsOf(rina)[0]];

    for (const storeId of [sari, rina]) {
      db.prepare(
        `DELETE FROM notifications WHERE link IN
           (SELECT '/orders/' || o.id FROM orders o JOIN batches b ON b.id = o.batch_id WHERE b.store_id = ?)`,
      ).run(storeId);
      clearStore(db, storeId);
    }
    db.prepare(`DELETE FROM notifications WHERE user_id IN (${demoUsers})`).run(...emails);
    insertDemoData(db, now, keepBatchIds);
  });
  tx.immediate();
  return true;
}

/**
 * Memajukan tanggal data contoh sebanyak hari penuh yang sudah lewat, supaya PO contoh selalu masih buka
 * saat juri membukanya. Hanya menyentuh PO dan pesanan bawaan milik toko contoh. Mengembalikan jumlah hari yang digeser.
 */
export function refreshDemoDates(db: DB, now: Date = new Date()): number {
  const owners = DEMO_OWNERS.map(() => '?').join(', ');
  const { anchor } = db
    .prepare(
      `SELECT MIN(s.created_at) as anchor FROM stores s JOIN users u ON u.id = s.owner_id WHERE u.email IN (${owners})`,
    )
    .get(...DEMO_OWNERS) as { anchor: string | null };
  if (!anchor) return 0;
  const days = Math.floor((now.getTime() - Date.parse(anchor)) / DAY_MS);
  if (days < 1) return 0;

  const batchNames = Object.values(DEMO_BATCHES);
  const demoStores = `SELECT s.id FROM stores s JOIN users u ON u.id = s.owner_id WHERE u.email IN (${owners})`;
  const demoBatches = `SELECT id FROM batches WHERE store_id IN (${demoStores}) AND name IN (${batchNames.map(() => '?').join(', ')})`;
  const demoOrders = `SELECT id FROM orders WHERE idempotency_key LIKE 'seed-ord-%'`;
  const batchArgs = [...DEMO_OWNERS, ...batchNames];

  const moved = (column: string) => `strftime('%Y-%m-%dT%H:%M:%fZ', ${column}, '+${days} days')`;
  const move = (table: string, columns: string[], where: string, args: string[]) =>
    db.prepare(`UPDATE ${table} SET ${columns.map((c) => `${c} = ${moved(c)}`).join(', ')} WHERE ${where}`).run(...args);
  // Riwayat tidak boleh melewati waktu sekarang, misalnya bukti yang baru saja diperiksa.
  const moveHistory = (table: string, columns: string[], where: string, args: string[]) =>
    db
      .prepare(`UPDATE ${table} SET ${columns.map((c) => `${c} = MIN(${moved(c)}, ?)`).join(', ')} WHERE ${where}`)
      .run(...columns.map(() => now.toISOString()), ...args);

  const tx = db.transaction(() => {
    move('pickup_slots', ['start_time', 'end_time'], `batch_id IN (${demoBatches})`, batchArgs);
    move('batches', ['open_at', 'close_at', 'pickup_start', 'pickup_end', 'created_at'], `id IN (${demoBatches})`, batchArgs);
    moveHistory('orders', ['created_at'], `id IN (${demoOrders})`, []);
    moveHistory('payments', ['created_at', 'verified_at'], `order_id IN (${demoOrders})`, []);
    moveHistory('shopping_lists', ['generated_at'], `batch_id IN (${demoBatches})`, batchArgs);
    moveHistory('notifications', ['created_at'], `title LIKE '%${DEMO_ORDER_PREFIX}%'`, []);
    move('stores', ['created_at'], `id IN (${demoStores})`, [...DEMO_OWNERS]);
  });
  tx.immediate();
  return days;
}

// Run when invoked directly via `npm run db:seed`
const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  (process.argv[1].endsWith('seed.ts') || process.argv[1].endsWith('seed.js'));

if (isDirectRun) {
  const db = createDatabase();
  const forceReset = process.argv.includes('--reset');
  const res = seedDatabase(db, { forceReset });
  if (res.skipped) {
    console.log('Database sudah berisi data. Gunakan `npm run db:seed -- --reset` untuk reset data demo.');
  } else {
    console.log('Seed data demo TAKAR berhasil dibuat!');
    console.log('Penjual 1 (Bandung): sari@takar.test / demo1234');
    console.log('Penjual 2 (Jakarta): rina@takar.test / demo1234');
    console.log('Pembeli 1:           andi@pembeli.id / demo1234');
    console.log('Pembeli 2:           nadia@pembeli.id / demo1234');
  }
  db.close();
}
