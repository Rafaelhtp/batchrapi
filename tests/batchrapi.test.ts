import { beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, type DB } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import {
  atomicCheckout,
  calculateDpAmount,
  DomainError,
  generateShoppingList,
  submitPayment,
  verifyPayment,
  verifyPickupCode,
} from '../src/server/domain.ts';

function setupSeededDb(): DB {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  return db;
}

describe('BatchRapi Core Business Engine', () => {
  let db: DB;
  let adminSariId: number;
  let buyerAndiId: number;
  let buyerNadiaId: number;
  let openBatchId: number;
  let openBpLapisId: number;
  let openSlotId: number;
  let closedBatchId: number;

  beforeEach(() => {
    db = setupSeededDb();
    adminSariId = (db.prepare(`SELECT id FROM users WHERE email = 'sari@batchrapi.id'`).get() as { id: number }).id;
    buyerAndiId = (db.prepare(`SELECT id FROM users WHERE email = 'andi@pembeli.id'`).get() as { id: number }).id;
    buyerNadiaId = (db.prepare(`SELECT id FROM users WHERE email = 'nadia@pembeli.id'`).get() as { id: number }).id;

    const openBatch = db
      .prepare(`SELECT id FROM batches WHERE status = 'open' ORDER BY id ASC LIMIT 1`)
      .get() as { id: number };
    openBatchId = openBatch.id;

    const bp = db
      .prepare(`SELECT id FROM batch_products WHERE batch_id = ? ORDER BY id ASC LIMIT 1`)
      .get(openBatchId) as { id: number };
    openBpLapisId = bp.id;

    const slot = db
      .prepare(`SELECT id FROM pickup_slots WHERE batch_id = ? AND booked_count < capacity ORDER BY id ASC LIMIT 1`)
      .get(openBatchId) as { id: number };
    openSlotId = slot.id;

    const closedBatch = db
      .prepare(`SELECT id FROM batches WHERE status = 'closed' ORDER BY id ASC LIMIT 1`)
      .get() as { id: number };
    closedBatchId = closedBatch.id;
  });

  it('1. Atomic quota locking: 20 concurrent checkouts for remaining quota = 1 allows exactly 1 order and auto-closes batch', async () => {
    // Set remaining quota to exactly 1 on batch and product, and ensure slot capacity is plenty
    db.prepare('UPDATE batches SET max_quota = 50, booked_quota = 49 WHERE id = ?').run(openBatchId);
    db.prepare('UPDATE batch_products SET quota = 25, booked_qty = 24 WHERE id = ?').run(openBpLapisId);
    db.prepare('UPDATE pickup_slots SET capacity = 50, booked_count = 0 WHERE id = ?').run(openSlotId);

    const attempts = Array.from({ length: 20 }, (_, i) =>
      Promise.resolve().then(() =>
        atomicCheckout(db, i % 2 === 0 ? buyerAndiId : buyerNadiaId, {
          batchId: openBatchId,
          pickupSlotId: openSlotId,
          paymentMode: 'dp',
          items: [{ batchProductId: openBpLapisId, qty: 1 }],
          idempotencyKey: `race-test-${i}`,
        }),
      ),
    );

    const settled = await Promise.allSettled(attempts);
    const successes = settled.filter((r) => r.status === 'fulfilled');
    const failures = settled.filter((r) => r.status === 'rejected');

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(19);

    const updatedBatch = db
      .prepare('SELECT max_quota, booked_quota, status FROM batches WHERE id = ?')
      .get(openBatchId) as { max_quota: number; booked_quota: number; status: string };
    expect(updatedBatch.booked_quota).toBe(50);
    expect(updatedBatch.status).toBe('closed');
  });

  it('2. Idempotency key prevents double-submit and does not decrement quota twice', () => {
    const before = db
      .prepare('SELECT booked_quota FROM batches WHERE id = ?')
      .get(openBatchId) as { booked_quota: number };

    const first = atomicCheckout(db, buyerAndiId, {
      batchId: openBatchId,
      pickupSlotId: openSlotId,
      paymentMode: 'dp',
      items: [{ batchProductId: openBpLapisId, qty: 2 }],
      idempotencyKey: 'idem-same-key-001',
    });

    const replay = atomicCheckout(db, buyerAndiId, {
      batchId: openBatchId,
      pickupSlotId: openSlotId,
      paymentMode: 'dp',
      items: [{ batchProductId: openBpLapisId, qty: 2 }],
      idempotencyKey: 'idem-same-key-001',
    });

    expect(first.replayed).toBe(false);
    expect(replay.replayed).toBe(true);
    expect(replay.orderId).toBe(first.orderId);
    expect(replay.code).toBe(first.code);

    const after = db
      .prepare('SELECT booked_quota FROM batches WHERE id = ?')
      .get(openBatchId) as { booked_quota: number };
    expect(after.booked_quota).toBe(before.booked_quota + 2);
  });

  it('3. Blocks checkout when batch status != open or close_at has passed', () => {
    const closedBp = db
      .prepare('SELECT id FROM batch_products WHERE batch_id = ? LIMIT 1')
      .get(closedBatchId) as { id: number };
    const closedSlot = db
      .prepare('SELECT id FROM pickup_slots WHERE batch_id = ? LIMIT 1')
      .get(closedBatchId) as { id: number };

    expect(() =>
      atomicCheckout(db, buyerAndiId, {
        batchId: closedBatchId,
        pickupSlotId: closedSlot.id,
        paymentMode: 'full',
        items: [{ batchProductId: closedBp.id, qty: 1 }],
      }),
    ).toThrowError(DomainError);

    // Expired close_at on an open batch
    const futureAfterClose = new Date(Date.now() + 999 * 3600 * 1000);
    expect(() =>
      atomicCheckout(db, buyerAndiId, {
        batchId: openBatchId,
        pickupSlotId: openSlotId,
        paymentMode: 'full',
        items: [{ batchProductId: openBpLapisId, qty: 1 }],
        now: futureAfterClose,
      }),
    ).toThrow(/Batas waktu pemesanan/);
  });

  it('4. Pickup slot capacity lock prevents booking past capacity', () => {
    // Slot has 1 remaining spot
    db.prepare('UPDATE pickup_slots SET capacity = 5, booked_count = 4 WHERE id = ?').run(openSlotId);

    const first = atomicCheckout(db, buyerAndiId, {
      batchId: openBatchId,
      pickupSlotId: openSlotId,
      paymentMode: 'full',
      items: [{ batchProductId: openBpLapisId, qty: 1 }],
      idempotencyKey: 'slot-lock-1',
    });
    expect(first.orderId).toBeGreaterThan(0);

    expect(() =>
      atomicCheckout(db, buyerNadiaId, {
        batchId: openBatchId,
        pickupSlotId: openSlotId,
        paymentMode: 'full',
        items: [{ batchProductId: openBpLapisId, qty: 1 }],
        idempotencyKey: 'slot-lock-2',
      }),
    ).toThrow(/penuh/i);
  });

  it('5. Split-payment transition: pending_payment -> dp_paid -> paid, and blocks settlement before DP verified', () => {
    const checkout = atomicCheckout(db, buyerAndiId, {
      batchId: openBatchId,
      pickupSlotId: openSlotId,
      paymentMode: 'dp',
      items: [{ batchProductId: openBpLapisId, qty: 2 }], // 2 * 25.000 = 50.000; DP 50% = 25.000
      idempotencyKey: 'split-flow-1',
    });

    expect(checkout.totalAmount).toBe(50000);
    expect(checkout.dpAmount).toBe(25000);

    // Attempt settlement before DP is verified -> MUST fail
    expect(() =>
      submitPayment(db, buyerAndiId, checkout.orderId, {
        type: 'settlement',
        proofUrl: '/uploads/fake-proof.jpg',
      }),
    ).toThrow(/setelah pembayaran DP diverifikasi/i);

    // Submit DP
    const dpPay = submitPayment(db, buyerAndiId, checkout.orderId, {
      type: 'dp',
      proofUrl: '/uploads/dp-proof.jpg',
    });

    // Verify DP -> transitions order to dp_paid
    const afterDp = verifyPayment(db, adminSariId, dpPay.id, 'verified', 'DP masuk');
    expect(afterDp.orderStatus).toBe('dp_paid');
    expect(afterDp.paidAmount).toBe(25000);
    expect(afterDp.remainingAmount).toBe(25000);

    // Double-verification of the same payment -> MUST fail
    expect(() => verifyPayment(db, adminSariId, dpPay.id, 'verified', 'double')).toThrow(
      /sudah diproses sebelumnya/i,
    );

    // Now submit settlement
    const settlePay = submitPayment(db, buyerAndiId, checkout.orderId, {
      type: 'settlement',
      proofUrl: '/uploads/settle-proof.jpg',
    });
    expect(settlePay.amount).toBe(25000);

    // Verify settlement -> transitions order to paid
    const afterSettle = verifyPayment(db, adminSariId, settlePay.id, 'verified', 'Lunas');
    expect(afterSettle.orderStatus).toBe('paid');
    expect(afterSettle.paidAmount).toBe(50000);
    expect(afterSettle.remainingAmount).toBe(0);
  });

  it('6. Rejecting a payment strictly requires a rejection reason note', () => {
    const checkout = atomicCheckout(db, buyerAndiId, {
      batchId: openBatchId,
      pickupSlotId: openSlotId,
      paymentMode: 'dp',
      items: [{ batchProductId: openBpLapisId, qty: 1 }],
    });
    const pay = submitPayment(db, buyerAndiId, checkout.orderId, {
      type: 'dp',
      proofUrl: '/uploads/blur.jpg',
    });

    expect(() => verifyPayment(db, adminSariId, pay.id, 'rejected', '')).toThrow(
      /Alasan penolakan pembayaran wajib diisi/i,
    );

    const rejected = verifyPayment(db, adminSariId, pay.id, 'rejected', 'Foto bukti transfer buram');
    expect(rejected.paymentStatus).toBe('rejected');
    expect(rejected.orderStatus).toBe('pending_payment');
  });

  it('7. BoM Engine computes exact ingredient aggregation for active orders (status >= dp_paid) minus kitchen stock', () => {
    // In seeded closedBatchId:
    // Active orders (dp_paid, paid, ready, picked_up — excluding pending_payment ord1):
    //   Kue Lapis: ord2 (8) + ord3 (8) + ord4 (4) + ord5 (4) = 24 slices -> 24 / 8 yield = 3.0 recipes
    //   Bolu Pandan: ord2 (1) + ord3 (2) + ord4 (2) + ord5 (1) = 6 loyang -> 6 / 1 yield = 6.0 recipes
    // Expected Mentega Wijsman: 3.0 * 400g = 1200g; stock = 600g; to_buy = 600g; cost = 600 * 320 = Rp 192.000
    // Expected Telur Ayam Omega: 3.0 * 16 + 6.0 * 6 = 48 + 36 = 84 butir; stock = 40; to_buy = 44; cost = 44 * 2600 = Rp 114.400
    // Expected Tepung Terigu: 3.0 * 200 + 6.0 * 150 = 600 + 900 = 1500g; stock = 2000g; to_buy = 0; cost = Rp 0
    const snapshot = generateShoppingList(db, adminSariId, closedBatchId);

    expect(snapshot.activeOrderCount).toBe(4);

    const butter = snapshot.items.find((i) => i.ingredientName === 'Mentega Wijsman')!;
    expect(butter.requiredQty).toBe(1200);
    expect(butter.stockQty).toBe(600);
    expect(butter.toBuyQty).toBe(600);
    expect(butter.estimatedCost).toBe(192000);

    const telur = snapshot.items.find((i) => i.ingredientName === 'Telur Ayam Omega')!;
    expect(telur.requiredQty).toBe(84);
    expect(telur.stockQty).toBe(40);
    expect(telur.toBuyQty).toBe(44);
    expect(telur.estimatedCost).toBe(114400);

    const tepung = snapshot.items.find((i) => i.ingredientName === 'Tepung Terigu Protein Rendah')!;
    expect(tepung.requiredQty).toBe(1500);
    expect(tepung.stockQty).toBe(2000);
    expect(tepung.toBuyQty).toBe(0);
    expect(tepung.estimatedCost).toBe(0);

    // Generating BoM on an OPEN batch must be blocked
    expect(() => generateShoppingList(db, adminSariId, openBatchId)).toThrow(/setelah PO ditutup/i);
  });

  it('8. Pickup code verification transitions ready/paid order to picked_up and rejects unpaid or already picked_up orders', () => {
    // Seeded ord4 has status 'ready' and pickup_code 'X6D3Q8'
    const res = verifyPickupCode(db, adminSariId, 'x6d3q8');
    expect(res.status).toBe('picked_up');
    expect(res.pickupCode).toBe('X6D3Q8');

    // Re-verifying same code must fail
    expect(() => verifyPickupCode(db, adminSariId, 'X6D3Q8')).toThrow(/sudah ditandai diambil/i);

    // Unpaid order (ord2 dp_paid, pickup_code 'R4N8V3') must be rejected
    expect(() => verifyPickupCode(db, adminSariId, 'R4N8V3')).toThrow(/belum lunas/i);
  });

  it('9. Order code & 6-character pickup code uniqueness across multiple orders', () => {
    db.prepare('UPDATE pickup_slots SET capacity = 50, booked_count = 0 WHERE id = ?').run(openSlotId);
    db.prepare('UPDATE batches SET max_quota = 100, booked_quota = 0 WHERE id = ?').run(openBatchId);
    db.prepare('UPDATE batch_products SET quota = 100, booked_qty = 0 WHERE id = ?').run(openBpLapisId);

    const orderCodes = new Set<string>();
    const pickupCodes = new Set<string>();

    for (let i = 0; i < 12; i++) {
      const r = atomicCheckout(db, buyerAndiId, {
        batchId: openBatchId,
        pickupSlotId: openSlotId,
        paymentMode: 'full',
        items: [{ batchProductId: openBpLapisId, qty: 1 }],
      });
      expect(r.code).toMatch(/^PO-\d{8}-[0-9A-F]{4}$/);
      expect(r.pickupCode).toMatch(/^[A-Z2-9]{6}$/);
      orderCodes.add(r.code);
      pickupCodes.add(r.pickupCode);
    }

    expect(orderCodes.size).toBe(12);
    expect(pickupCodes.size).toBe(12);
  });

  it('10. Exact BigInt Rupiah DP calculation avoids floating-point rounding drift', () => {
    expect(calculateDpAmount(285000, 50)).toBe(142500);
    expect(calculateDpAmount(99999, 33)).toBe(33000);
    expect(calculateDpAmount(100001, 50)).toBe(50001);
  });
});
