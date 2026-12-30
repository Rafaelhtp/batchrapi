import type { DB } from '../db/connection.ts';
import type { BatchStatus } from '../lib/types.ts';
import { lockBatchCosts, unlockBatchCosts } from './breakEven.ts';
import { DomainError, listIngredientNeeds, roundQty } from './domain.ts';

/**
 * Mengubah status PO. Stok bahan dipotong saat produksi dimulai dan dikembalikan jika batal.
 * Modal per item dikunci saat PO selesai, supaya labanya tidak berubah ketika harga bahan naik.
 */
export function changeBatchStatus(db: DB, storeId: number, batchId: number, status: BatchStatus, now: Date = new Date()) {
  const tx = db.transaction(() => {
    const batch = db.prepare('SELECT close_at FROM batches WHERE id = ? AND store_id = ?').get(batchId, storeId) as
      | { close_at: string }
      | undefined;
    if (!batch) throw new DomainError('PO tidak ditemukan.', 404, 'BATCH_NOT_FOUND');
    if (status === 'open' && Date.parse(batch.close_at) <= now.getTime()) {
      throw new DomainError('Waktu tutup PO ini sudah lewat. Perbaiki dulu lewat tombol Ubah PO, lalu buka lagi.', 409);
    }

    db.prepare('UPDATE batches SET status = ?, closed_by_quota = 0 WHERE id = ?').run(status, batchId);
    if (status === 'production' || status === 'done') takeStock(db, batchId);
    else returnStock(db, batchId);
    if (status === 'done') lockBatchCosts(db, batchId);
    else unlockBatchCosts(db, batchId);
  });
  tx.immediate();
}

/**
 * Memotong stok sesuai resep saat PO dimasak. Yang sudah dipotong dicatat di batch_stock_usage, jadi pemanggilan
 * berikutnya hanya memotong tambahannya, misalnya dari pesanan yang baru dibayar setelah produksi dimulai.
 */
function takeStock(db: DB, batchId: number) {
  const recorded = db
    .prepare('SELECT required_qty FROM batch_stock_usage WHERE batch_id = ? AND ingredient_id = ?')
    .pluck();
  const reduce = db.prepare('UPDATE ingredients SET current_stock = ? WHERE id = ?');
  const record = db.prepare(
    `INSERT INTO batch_stock_usage (batch_id, ingredient_id, required_qty, taken_qty) VALUES (?, ?, ?, ?)
     ON CONFLICT (batch_id, ingredient_id) DO UPDATE SET
       required_qty = required_qty + excluded.required_qty,
       taken_qty = taken_qty + excluded.taken_qty`,
  );
  for (const need of listIngredientNeeds(db, batchId)) {
    const extra = roundQty(need.required_qty - ((recorded.get(batchId, need.ingredient_id) as number | undefined) ?? 0));
    if (extra <= 0) continue;
    // Stok yang tercatat bisa kurang, misalnya belanjaan belum dicatat. Stok tidak dibuat minus.
    const taken = Math.min(extra, need.stock_qty);
    reduce.run(roundQty(need.stock_qty - taken), need.ingredient_id);
    record.run(batchId, need.ingredient_id, extra, taken);
  }
}

/** Mengembalikan stok yang sudah dipotong, untuk PO yang batal diproduksi. */
function returnStock(db: DB, batchId: number) {
  const used = db.prepare('SELECT ingredient_id, taken_qty FROM batch_stock_usage WHERE batch_id = ?').all(batchId) as Array<{
    ingredient_id: number;
    taken_qty: number;
  }>;
  const restore = db.prepare('UPDATE ingredients SET current_stock = ROUND(current_stock + ?, 4) WHERE id = ?');
  for (const { ingredient_id, taken_qty } of used) restore.run(taken_qty, ingredient_id);
  db.prepare('DELETE FROM batch_stock_usage WHERE batch_id = ?').run(batchId);
}
