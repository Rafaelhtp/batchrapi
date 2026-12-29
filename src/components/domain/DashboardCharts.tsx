import { Link } from 'react-router-dom';
import type { BatchListItem } from '../../lib/types';
import { BATCH_STATUS_META, formatRupiah } from '../../lib/utils';

const MAX_BARS = 5;

/** Uang yang sudah masuk per PO, dari yang terbesar. Satu warna karena yang dibandingkan hanya besarnya. */
export function RevenueByBatch({ batches }: { batches: BatchListItem[] }) {
  const rows = batches
    .filter((b) => (b.revenue ?? 0) > 0)
    .sort((a, b) => (b.revenue ?? 0) - (a.revenue ?? 0))
    .slice(0, MAX_BARS);
  const top = rows[0]?.revenue ?? 1;

  return (
    <section className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col">
      <h2 className="text-base font-bold text-stone-950">Pemasukan per PO</h2>
      <p className="text-xs text-stone-500 mt-0.5">DP dan pelunasan yang sudah diterima</p>

      {rows.length === 0 ? (
        <p className="flex-1 flex items-center justify-center text-sm text-stone-500 text-center py-10">
          Belum ada pembayaran yang diterima.
        </p>
      ) : (
        <ul className="mt-4 space-y-1 flex-1 flex flex-col justify-center">
          {rows.map((b) => {
            const revenue = b.revenue ?? 0;
            return (
              <li key={b.id} className="relative group">
                <Link
                  to={`/admin/batches/${b.id}`}
                  className="block rounded-lg px-2 py-2 -mx-2 hover:bg-stone-50 transition-colors"
                >
                  <span className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-stone-700 truncate">{b.name}</span>
                    <span className="font-semibold tabular-nums text-stone-950 whitespace-nowrap">
                      {formatRupiah(revenue)}
                    </span>
                  </span>
                  <span
                    className="block h-3 mt-1.5 rounded-r bg-leaf-500 group-hover:bg-primary transition-colors"
                    style={{ width: `${Math.max(1, (revenue / top) * 100)}%` }}
                  />
                </Link>
                <span
                  role="tooltip"
                  className="pointer-events-none absolute z-10 right-0 bottom-full hidden group-hover:block group-focus-within:block bg-stone-950 text-white text-xs rounded-lg px-3 py-2 whitespace-nowrap"
                >
                  {BATCH_STATUS_META[b.status].label}, {b.order_count ?? 0} pesanan, kuota terisi{' '}
                  {b.booked_quota} dari {b.max_quota}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Setengah lingkaran: berapa bagian kuota PO aktif yang sudah dipesan. */
export function QuotaGauge({ used, total }: { used: number; total: number }) {
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  const arc = 'M 16 100 A 84 84 0 0 1 184 100';

  return (
    <section className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col">
      <h2 className="text-base font-bold text-stone-950">Kuota PO Aktif</h2>
      <p className="text-xs text-stone-500 mt-0.5">Semua PO yang belum selesai</p>
      <div className="relative flex-1 flex items-center justify-center mt-4">
        <svg
          viewBox="0 0 200 112"
          className="w-full max-w-60"
          role="meter"
          aria-label="Kuota PO aktif yang terisi"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={used}
        >
          <path d={arc} fill="none" strokeWidth={18} strokeLinecap="round" className="stroke-leaf-100" />
          {pct > 0 && (
            <path
              d={arc}
              fill="none"
              strokeWidth={18}
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${pct} 200`}
              className="stroke-primary"
            />
          )}
          <text x="100" y="92" textAnchor="middle" className="fill-stone-950 text-[34px] font-bold tabular-nums">
            {pct}%
          </text>
        </svg>
      </div>
      <p className="text-sm text-stone-600 text-center mt-3">
        {total > 0 ? (
          <>
            <b className="text-stone-950 tabular-nums">{used}</b> dari{' '}
            <b className="text-stone-950 tabular-nums">{total}</b> item sudah dipesan
          </>
        ) : (
          'Belum ada PO aktif.'
        )}
      </p>
    </section>
  );
}
