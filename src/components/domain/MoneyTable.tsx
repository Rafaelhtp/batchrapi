import type { MoneyBreakdown } from '../../lib/profit';
import { cn, formatRupiah } from '../../lib/utils';

/** Rincian uang masuk dan keluar, supaya penjual melihat dari mana angka untungnya. */
export function MoneyTable({ title, data }: { title: string; data: MoneyBreakdown }) {
  const isLoss = data.profit < 0;
  return (
    <div className="border border-stone-200 rounded-lg p-3">
      <div className="text-xs font-bold text-stone-900 mb-2">{title}</div>
      <dl className="space-y-1.5 text-xs tabular-nums">
        <Row label="Uang masuk dari penjualan" value={formatRupiah(data.revenue)} />
        <Row label="Modal bahan (otomatis)" value={`− ${formatRupiah(data.materialCost)}`} />
        <Row label="Biaya operasional" value={`− ${formatRupiah(data.operatingCost)}`} />
        <div className="flex justify-between gap-3 border-t border-stone-200 pt-1.5 text-sm font-bold">
          <dt className="text-stone-900">{isLoss ? 'Rugi' : 'Untung'}</dt>
          <dd className={cn(isLoss ? 'text-red-700' : 'text-emerald-700')}>
            {formatRupiah(Math.abs(data.profit))}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-stone-500">{label}</dt>
      <dd className="font-semibold text-stone-900 whitespace-nowrap">{value}</dd>
    </div>
  );
}
