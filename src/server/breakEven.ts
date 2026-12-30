import type { DB } from '../db/connection.ts';
import { calculateProgress, resolveProductCost, type CostIngredient } from '../lib/profit.ts';
import type { BatchBreakEven } from '../lib/types.ts';

/** Hitung progres balik modal sebuah batch. Pemanggil wajib memastikan batch milik toko yang login. */
export function getBatchBreakEven(db: DB, batchId: number): BatchBreakEven {
  const batch = db
    .prepare('SELECT cost_utilities, cost_labor, cost_other, max_quota FROM batches WHERE id = ?')
    .get(batchId) as {
    cost_utilities: number;
    cost_labor: number;
    cost_other: number;
    max_quota: number;
  };

  const costs = { utilities: batch.cost_utilities, labor: batch.cost_labor, other: batch.cost_other };

  // Hanya pesanan yang DP-nya sudah diverifikasi yang dianggap terjual, sama seperti daftar belanja.
  const rows = db
    .prepare(
      `SELECT bp.product_id, bp.quota, bp.locked_hpp, p.name, p.estimated_cost, COALESCE(bp.price_override, p.price) as price,
              r.id as recipe_id, r.yield_qty,
              COALESCE(SUM(CASE WHEN o.status IN ('dp_paid', 'paid', 'ready', 'picked_up') THEN oi.qty END), 0) as sold_qty,
              COALESCE(SUM(CASE WHEN o.status IN ('dp_paid', 'paid', 'ready', 'picked_up') THEN oi.subtotal END), 0) as revenue,
              COALESCE(SUM(CASE WHEN o.status = 'pending_payment' THEN oi.qty END), 0) as pending_qty
       FROM batch_products bp
       JOIN products p ON p.id = bp.product_id
       LEFT JOIN recipes r ON r.product_id = p.id
       LEFT JOIN order_items oi ON oi.batch_product_id = bp.id
       LEFT JOIN orders o ON o.id = oi.order_id
       WHERE bp.batch_id = ?
       GROUP BY bp.id
       ORDER BY bp.id ASC`,
    )
    .all(batchId) as Array<{
    product_id: number;
    quota: number;
    locked_hpp: number | null;
    name: string;
    estimated_cost: number | null;
    price: number;
    recipe_id: number | null;
    yield_qty: number | null;
    sold_qty: number;
    revenue: number;
    pending_qty: number;
  }>;

  const { received } = db
    .prepare(
      `SELECT COALESCE(SUM(paid_amount), 0) as received FROM orders
       WHERE batch_id = ? AND status IN ('dp_paid', 'paid', 'ready', 'picked_up')`,
    )
    .get(batchId) as { received: number };

  const ingredientStmt = db.prepare(
    `SELECT ing.name, ri.qty, ri.unit, ing.unit as stockUnit, ing.unit_cost as unitCost
     FROM recipe_ingredients ri
     JOIN ingredients ing ON ing.id = ri.ingredient_id
     WHERE ri.recipe_id = ?`,
  );

  const costed = rows.map((row) => {
    const cost = resolveProductCost(
      row.recipe_id !== null && row.yield_qty !== null
        ? { yieldQty: row.yield_qty, ingredients: ingredientStmt.all(row.recipe_id) as CostIngredient[] }
        : null,
      row.estimated_cost,
    );
    return { ...row, ...(row.locked_hpp === null ? cost : { ...cost, hpp: row.locked_hpp, problem: null }) };
  });

  return {
    ...calculateProgress(
      costed.map((c) => ({ price: c.price, hpp: c.hpp, quota: c.quota })),
      costed.map((c) => ({ qty: c.sold_qty, revenue: c.revenue, hpp: c.hpp })),
      costs.utilities + costs.labor + costs.other,
      batch.max_quota,
    ),
    costs,
    receivedAmount: received,
    pendingItems: costed.reduce((sum, c) => sum + c.pending_qty, 0),
    products: costed.map((c) => ({
      productId: c.product_id,
      name: c.name,
      price: c.price,
      hpp: c.hpp,
      problem: c.problem,
      source: c.source,
    })),
  };
}

/** Menyimpan modal per item yang berlaku saat ini. Produk yang modalnya belum diisi tetap bisa dilengkapi nanti. */
export function lockBatchCosts(db: DB, batchId: number) {
  const lock = db.prepare('UPDATE batch_products SET locked_hpp = ? WHERE batch_id = ? AND product_id = ?');
  for (const product of getBatchBreakEven(db, batchId).products) lock.run(product.hpp, batchId, product.productId);
}

export function unlockBatchCosts(db: DB, batchId: number) {
  db.prepare('UPDATE batch_products SET locked_hpp = NULL WHERE batch_id = ?').run(batchId);
}
