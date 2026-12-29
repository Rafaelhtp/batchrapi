import type { BatchListItem } from './types';

/**
 * PO yang masih bisa dipesan, dari yang paling cepat tutup.
 * Satu PO per dapur supaya satu toko tidak memenuhi beranda.
 */
export function pickOpenPos(batches: BatchListItem[], nowMs: number, limit = 3): BatchListItem[] {
  const seenStores = new Set<number>();
  return batches
    .filter(
      (b) =>
        b.status === 'open' &&
        Date.parse(b.open_at) <= nowMs &&
        Date.parse(b.close_at) > nowMs &&
        b.booked_quota < b.max_quota &&
        (b.products?.length ?? 0) > 0,
    )
    .sort((a, b) => Date.parse(a.close_at) - Date.parse(b.close_at))
    .filter((b) => !seenStores.has(b.store_id) && seenStores.add(b.store_id))
    .slice(0, limit);
}
