import { describe, expect, it } from 'vitest';
import { pickOpenPos } from '../src/lib/openPo.ts';
import type { BatchListItem } from '../src/lib/types.ts';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const hoursFromNow = (h: number) => new Date(NOW + h * 3600_000).toISOString();
const po = (id: number, storeId: number, closeInHours: number, over: Partial<BatchListItem> = {}) =>
  ({
    id,
    store_id: storeId,
    status: 'open',
    open_at: hoursFromNow(-24),
    close_at: hoursFromNow(closeInHours),
    max_quota: 10,
    booked_quota: 0,
    products: [{ name: 'Donat' }],
    ...over,
  }) as BatchListItem;
const ids = (list: BatchListItem[]) => pickOpenPos(list, NOW).map((b) => b.id);

describe('Kartu PO di beranda', () => {
  it('mengurutkan dari yang paling cepat tutup, maksimal tiga', () => {
    expect(ids([po(1, 1, 40), po(2, 2, 10), po(3, 3, 30), po(4, 4, 20)])).toEqual([2, 4, 3]);
  });

  it('hanya satu PO per dapur', () => {
    expect(ids([po(1, 1, 5), po(2, 1, 6), po(3, 2, 50)])).toEqual([1, 3]);
  });

  it('melewatkan PO yang tidak bisa dipesan', () => {
    expect(
      ids([
        po(1, 1, -1),
        po(2, 2, 5, { status: 'closed' }),
        po(3, 3, 5, { booked_quota: 10 }),
        po(4, 4, 5, { open_at: hoursFromNow(1) }),
        po(5, 5, 5, { products: [] }),
      ]),
    ).toEqual([]);
  });
});
