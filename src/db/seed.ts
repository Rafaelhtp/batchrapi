import { createDatabase, type DB } from './connection.ts';
import { hashPassword } from '../server/auth.ts';
import { generateShoppingList } from '../server/domain.ts';

export const SEED_IMAGES = {
  hero: '/src/assets/images/hero_kuliner_umkm_1798212769682.jpg',
  kueLapis: '/src/assets/images/product_kue_lapis_1798212771250.jpg',
  dimsumAyam: '/src/assets/images/product_dimsum_ayam_1798212771810.jpg',
  boluPandan: '/src/assets/images/product_bolu_pandan_1798212770137.jpg',
  risolesFrozen: '/src/assets/images/product_risoles_frozen_1798212770810.jpg',
} as const;

export function seedDatabase(db: DB, options: { forceReset?: boolean } = {}) {
  const existingUsers = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (existingUsers.cnt > 0 && !options.forceReset) {
    return { skipped: true };
  }

  const now = new Date();
  const isoOffsetHours = (hours: number) => new Date(now.getTime() + hours * 3600 * 1000).toISOString();
  const nowIso = now.toISOString();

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

    const demoPassHash = hashPassword('demo1234');

    // 1. Users (2 Admin UMKM + 2 Buyer Demo)
    const insertUser = db.prepare(
      `INSERT INTO users (email, password_hash, name, role, phone, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );

    const sariId = Number(
      insertUser.run('sari@batchrapi.id', demoPassHash, 'Bu Sari Rahmawati', 'admin', '6281220011223', nowIso)
        .lastInsertRowid,
    );
    const rinaId = Number(
      insertUser.run('rina@batchrapi.id', demoPassHash, 'Mbak Rina Kartika', 'admin', '6281311223344', nowIso)
        .lastInsertRowid,
    );
    const andiId = Number(
      insertUser.run('andi@pembeli.id', demoPassHash, 'Andi Pratama', 'buyer', '6285612345678', nowIso)
        .lastInsertRowid,
    );
    const nadiaId = Number(
      insertUser.run('nadia@pembeli.id', demoPassHash, 'Nadia Kusuma', 'buyer', '6287798765432', nowIso)
        .lastInsertRowid,
    );

    // 2. Stores
    const insertStore = db.prepare(
      `INSERT INTO stores (owner_id, name, slug, city, description, whatsapp, logo_url, dp_percentage, bank_info, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const storeSariId = Number(
      insertStore.run(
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
      ).lastInsertRowid,
    );

    const storeRinaId = Number(
      insertStore.run(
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
      ).lastInsertRowid,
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
        'Lapis legit legit beraroma rempah spekuk & mentega Wijsman, dipotong rapi per slice tebal (1 loyang = 8 slice).',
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
        store_id, name, open_at, close_at, pickup_start, pickup_end,
        max_quota, booked_quota, dp_percentage, status, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    // Batch 1: OPEN — Dapur Bu Sari, kuota 50, terpakai 38 (sisa 12!)
    const batchOpenSariId = Number(
      insertBatch.run(
        storeSariId,
        'Open PO Akhir Pekan #14 — Lapis Legit & Bolu Pandan',
        isoOffsetHours(-12),
        isoOffsetHours(48),
        isoOffsetHours(64),
        isoOffsetHours(72),
        50,
        38,
        50,
        'open',
        'Dipanggang subuh hari pengambilan. Wajib DP 50% untuk mengunci kuota.',
        isoOffsetHours(-12),
      ).lastInsertRowid,
    );

    // Batch 2: CLOSED — Dapur Bu Sari, 5 orders in 5 distinct statuses + shopping list generated
    const batchClosedSariId = Number(
      insertBatch.run(
        storeSariId,
        'Open PO Spesial Keluarga #13',
        isoOffsetHours(-96),
        isoOffsetHours(-6),
        isoOffsetHours(4),
        isoOffsetHours(12),
        40,
        38,
        50,
        'closed',
        'Kuota sudah ditutup. Daftar belanja bahan baku sudah dihitung untuk seluruh pesanan terverifikasi.',
        isoOffsetHours(-96),
      ).lastInsertRowid,
    );

    // Batch 3: OPEN — Dimsum Mbak Rina (Jakarta)
    const batchOpenRinaId = Number(
      insertBatch.run(
        storeRinaId,
        'PO Dimsum & Risoles Frozen Mingguan #08',
        isoOffsetHours(-6),
        isoOffsetHours(36),
        isoOffsetHours(52),
        isoOffsetHours(60),
        40,
        26,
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
      `INSERT INTO batch_products (batch_id, product_id, price_override, quota, booked_qty)
       VALUES (?, ?, ?, ?, ?)`,
    );

    // Batch 1 (open, total max_quota 50, booked 38 => sisa 12)
    const bpOpenLapis = Number(insertBp.run(batchOpenSariId, prodKueLapis, null, 32, 24).lastInsertRowid); // sisa 8
    const bpOpenBolu = Number(insertBp.run(batchOpenSariId, prodBoluPandan, null, 18, 14).lastInsertRowid); // sisa 4

    // Batch 2 (closed)
    const bpClosedLapis = Number(insertBp.run(batchClosedSariId, prodKueLapis, null, 32, 32).lastInsertRowid);
    const bpClosedBolu = Number(insertBp.run(batchClosedSariId, prodBoluPandan, null, 8, 6).lastInsertRowid);

    // Batch 3 (open, Dimsum Mbak Rina)
    insertBp.run(batchOpenRinaId, prodDimsum, null, 25, 17); // sisa 8
    insertBp.run(batchOpenRinaId, prodRisoles, null, 15, 9); // sisa 6

    // 8. Pickup Slots (3 slots per batch)
    const insertSlot = db.prepare(
      `INSERT INTO pickup_slots (batch_id, start_time, end_time, capacity, booked_count)
       VALUES (?, ?, ?, ?, ?)`,
    );

    // Slots for Batch 1 (open)
    const slotOpen1 = Number(
      insertSlot.run(batchOpenSariId, isoOffsetHours(64), isoOffsetHours(66), 8, 5).lastInsertRowid,
    );
    insertSlot.run(batchOpenSariId, isoOffsetHours(66), isoOffsetHours(68), 8, 8); // Penuh!
    insertSlot.run(batchOpenSariId, isoOffsetHours(68), isoOffsetHours(70), 10, 3);

    // Slots for Batch 2 (closed) — 3 pickup slots
    const slotClosed1 = Number(
      insertSlot.run(batchClosedSariId, isoOffsetHours(4), isoOffsetHours(6), 4, 2).lastInsertRowid,
    );
    const slotClosed2 = Number(
      insertSlot.run(batchClosedSariId, isoOffsetHours(6), isoOffsetHours(8), 4, 2).lastInsertRowid,
    );
    const slotClosed3 = Number(
      insertSlot.run(batchClosedSariId, isoOffsetHours(8), isoOffsetHours(10), 4, 1).lastInsertRowid,
    );

    // Slots for Batch 3 (open Rina)
    insertSlot.run(batchOpenRinaId, isoOffsetHours(52), isoOffsetHours(54), 10, 4);
    insertSlot.run(batchOpenRinaId, isoOffsetHours(54), isoOffsetHours(56), 10, 6);
    insertSlot.run(batchOpenRinaId, isoOffsetHours(56), isoOffsetHours(58), 10, 2);

    // 9. Demo Orders on Batch 2 (5 orders in 5 distinct statuses: pending_payment, dp_paid, paid, ready, picked_up)
    const insertOrder = db.prepare(
      `INSERT INTO orders (
        batch_id, buyer_id, code, status, payment_mode, total_amount, dp_amount, paid_amount,
        pickup_slot_id, pickup_code, buyer_note, idempotency_key, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertOrderItem = db.prepare(
      `INSERT INTO order_items (order_id, batch_product_id, qty, unit_price, subtotal)
       VALUES (?, ?, ?, ?, ?)`,
    );
    const insertPayment = db.prepare(
      `INSERT INTO payments (order_id, type, amount, proof_url, status, verified_by, verified_at, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    // Order 1: pending_payment (Andi) — 8 slice Kue Lapis (Rp 200.000), uploaded DP waiting admin verification
    const ord1 = Number(
      insertOrder.run(
        batchClosedSariId,
        andiId,
        'PO-20261224-A101',
        'pending_payment',
        'dp',
        200000,
        100000,
        0,
        slotClosed1,
        'K7M2P9',
        'Tolong pisahkan kotak jadi 2 ya Bu.',
        'seed-ord-1',
        isoOffsetHours(-20),
      ).lastInsertRowid,
    );
    insertOrderItem.run(ord1, bpClosedLapis, 8, 25000, 200000);
    insertPayment.run(
      ord1,
      'dp',
      100000,
      SEED_IMAGES.kueLapis,
      'pending',
      null,
      null,
      'Transfer BCA m-Banking a.n. Andi Pratama',
      isoOffsetHours(-19),
    );

    // Order 2: dp_paid (Andi) — 8 slice Kue Lapis + 1 Bolu Pandan (Rp 285.000), DP Rp 142.500 verified, needs settlement Rp 142.500
    const ord2 = Number(
      insertOrder.run(
        batchClosedSariId,
        andiId,
        'PO-20261224-B202',
        'dp_paid',
        'dp',
        285000,
        142500,
        142500,
        slotClosed1,
        'R4N8V3',
        'Untuk acara arisan keluarga.',
        'seed-ord-2',
        isoOffsetHours(-30),
      ).lastInsertRowid,
    );
    insertOrderItem.run(ord2, bpClosedLapis, 8, 25000, 200000);
    insertOrderItem.run(ord2, bpClosedBolu, 1, 85000, 85000);
    insertPayment.run(
      ord2,
      'dp',
      142500,
      SEED_IMAGES.boluPandan,
      'verified',
      sariId,
      isoOffsetHours(-28),
      'DP 50% masuk rekening BCA',
      isoOffsetHours(-29),
    );

    // Order 3: paid (Nadia) — 8 slice Kue Lapis + 2 Bolu Pandan (Rp 370.000), lunas
    const ord3 = Number(
      insertOrder.run(
        batchClosedSariId,
        nadiaId,
        'PO-20261224-C303',
        'paid',
        'full',
        370000,
        370000,
        370000,
        slotClosed2,
        'H9T5W2',
        'Tambahkan kartu ucapan Selamat Tahun Baru.',
        'seed-ord-3',
        isoOffsetHours(-36),
      ).lastInsertRowid,
    );
    insertOrderItem.run(ord3, bpClosedLapis, 8, 25000, 200000);
    insertOrderItem.run(ord3, bpClosedBolu, 2, 85000, 170000);
    insertPayment.run(
      ord3,
      'settlement',
      370000,
      SEED_IMAGES.kueLapis,
      'verified',
      sariId,
      isoOffsetHours(-34),
      'Lunas penuh',
      isoOffsetHours(-35),
    );

    // Order 4: ready (Andi) — 4 slice Kue Lapis + 2 Bolu Pandan (Rp 270.000), lunas & siap diambil (use pickup code X6D3Q8 to test!)
    const ord4 = Number(
      insertOrder.run(
        batchClosedSariId,
        andiId,
        'PO-20261224-D404',
        'ready',
        'dp',
        270000,
        135000,
        270000,
        slotClosed2,
        'X6D3Q8',
        'Diambil sendiri pakai motor.',
        'seed-ord-4',
        isoOffsetHours(-48),
      ).lastInsertRowid,
    );
    insertOrderItem.run(ord4, bpClosedLapis, 4, 25000, 100000);
    insertOrderItem.run(ord4, bpClosedBolu, 2, 85000, 170000);
    insertPayment.run(
      ord4,
      'dp',
      135000,
      SEED_IMAGES.kueLapis,
      'verified',
      sariId,
      isoOffsetHours(-46),
      'DP verified',
      isoOffsetHours(-47),
    );
    insertPayment.run(
      ord4,
      'settlement',
      135000,
      SEED_IMAGES.boluPandan,
      'verified',
      sariId,
      isoOffsetHours(-22),
      'Pelunasan verified',
      isoOffsetHours(-23),
    );

    // Order 5: picked_up (Nadia) — 4 slice Kue Lapis + 1 Bolu Pandan (Rp 185.000), sudah diambil
    const ord5 = Number(
      insertOrder.run(
        batchClosedSariId,
        nadiaId,
        'PO-20261224-E505',
        'picked_up',
        'full',
        185000,
        185000,
        185000,
        slotClosed3,
        'M2F7C4',
        '',
        'seed-ord-5',
        isoOffsetHours(-60),
      ).lastInsertRowid,
    );
    insertOrderItem.run(ord5, bpClosedLapis, 4, 25000, 100000);
    insertOrderItem.run(ord5, bpClosedBolu, 1, 85000, 85000);
    insertPayment.run(
      ord5,
      'settlement',
      185000,
      SEED_IMAGES.kueLapis,
      'verified',
      sariId,
      isoOffsetHours(-58),
      'Lunas',
      isoOffsetHours(-59),
    );

    // Bonus: 1 active order on open Batch 1 so buyer Andi sees order & pending DP verification
    const ordOpen = Number(
      insertOrder.run(
        batchOpenSariId,
        andiId,
        'PO-20261225-F606',
        'dp_paid',
        'dp',
        135000,
        67500,
        67500,
        slotOpen1,
        'P8J4L6',
        'Titip potong tipis ya Bu.',
        'seed-ord-open',
        isoOffsetHours(-4),
      ).lastInsertRowid,
    );
    insertOrderItem.run(ordOpen, bpOpenLapis, 2, 25000, 50000);
    insertOrderItem.run(ordOpen, bpOpenBolu, 1, 85000, 85000);
    insertPayment.run(
      ordOpen,
      'dp',
      67500,
      SEED_IMAGES.boluPandan,
      'verified',
      sariId,
      isoOffsetHours(-3),
      'DP masuk',
      isoOffsetHours(-4),
    );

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
      `/orders/${ord2}`,
      isoOffsetHours(-3),
    );
    insertNotif.run(
      andiId,
      'order_ready',
      'Pesanan PO-20261224-D404 siap diambil!',
      'Tunjukkan kode pickup X6D3Q8 kepada admin Dapur Bu Sari saat pengambilan.',
      `/orders/${ord4}`,
      isoOffsetHours(-1),
    );

    return { batchClosedSariId, sariId };
  });

  const result = tx.immediate();

  // 11. Generate 1 audited Shopping List snapshot for the closed batch
  if (result && 'batchClosedSariId' in result) {
    generateShoppingList(db, result.sariId, result.batchClosedSariId);
  }

  return { skipped: false };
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
    console.log('Seed data demo BatchRapi berhasil dibuat!');
    console.log('Admin 1 (Bandung): sari@batchrapi.id / demo1234');
    console.log('Admin 2 (Jakarta): rina@batchrapi.id / demo1234');
    console.log('Pembeli 1:         andi@pembeli.id / demo1234');
    console.log('Pembeli 2:         nadia@pembeli.id / demo1234');
  }
  db.close();
}
