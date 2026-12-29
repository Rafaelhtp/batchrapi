import type { MoneyBreakdown } from '../../lib/profit';
import { cn, formatRupiah } from '../../lib/utils';

/**
 * Rincian penjualan dan biaya, supaya penjual melihat dari mana angka untungnya.
 * Isi `received` jika pesanannya nyata, supaya uang yang belum dilunasi pembeli tidak dikira sudah masuk.
 */
export function MoneyTable({ title, data, received }: { title: string; data: MoneyBreakdown; received?: number }) {
  const isLoss = data.profit < 0;
  const unpaid = received === undefined ? 0 : Math.max(0, data.revenue - received);
  return (
    <div className="border border-stone-200 rounded-lg p-3">
      <div className="text-xs font-bold text-stone-900 mb-2">{title}</div>
      <dl className="space-y-1.5 text-xs tabular-nums">
        <Row label="Total penjualan" value={formatRupiah(data.revenue)} />
        {received !== undefined && (
          <div className="pl-3 space-y-1.5 border-l-2 border-stone-200">
            <Row label="Sudah diterima" value={formatRupiah(received)} />
            {unpaid > 0 && <Row label="Belum dilunasi pembeli" value={formatRupiah(unpaid)} valueClass="text-warn-ink" />}
          </div>
        )}
        <Row label="Modal bahan (otomatis)" value={`− ${formatRupiah(data.materialCost)}`} />
        <Row label="Biaya operasional" value={`− ${formatRupiah(data.operatingCost)}`} />
        <div className="flex justify-between gap-3 border-t border-stone-200 pt-1.5 text-sm font-bold">
          <dt className="text-stone-900">
            {isLoss ? 'Rugi' : 'Untung'}
            {unpaid > 0 && ' setelah semua lunas'}
          </dt>
          <dd className={cn(isLoss ? 'text-red-700' : 'text-emerald-700')}>
            {formatRupiah(Math.abs(data.profit))}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function Row({ label, value, valueClass }: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-stone-500">{label}</dt>
      <dd className={cn('font-semibold whitespace-nowrap', valueClass ?? 'text-stone-900')}>{value}</dd>
    </div>
  );
}
