import { AlertTriangle, Download, Printer } from 'lucide-react';
import type { ShoppingListItemRow } from '../../lib/types';
import { formatDateTimeWIB, formatQty, formatRupiah, formatUnitPrice } from '../../lib/utils';
import { Button } from '../ui/primitives';

export function ShoppingListTable({
  batchName,
  generatedAt,
  totalEstimatedCost,
  items,
}: {
  batchName: string;
  generatedAt: string;
  totalEstimatedCost: number;
  items: ShoppingListItemRow[];
}) {
  const deficitCount = items.filter((i) => i.to_buy_qty > 0).length;

  const handleExportCsv = () => {
    const header = [
      'Bahan Baku',
      'Satuan',
      'Kebutuhan Produksi',
      'Stok Saat Dihitung',
      'Harus Dibeli',
      'Harga Satuan (Rp)',
      'Estimasi Biaya (Rp)',
    ];
    const rows = items.map((item) => [
      `"${item.ingredient_name.replace(/"/g, '""')}"`,
      `"${item.unit}"`,
      String(item.required_qty),
      String(item.stock_qty),
      String(item.to_buy_qty),
      String(item.unit_cost),
      String(item.estimated_cost),
    ]);
    const csvContent = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `daftar-belanja-${batchName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-stone-200 rounded-xl p-5">
        <div>
          <div className="text-xs text-stone-500">
            Dibuat {formatDateTimeWIB(generatedAt)} · {deficitCount} bahan perlu dibeli
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-stone-900 mt-1">
            {formatRupiah(totalEstimatedCost)}
          </div>
          <div className="text-xs text-stone-500">Total estimasi belanja kekurangan stok</div>
        </div>
        <div className="flex items-center gap-2 no-print">
          <Button variant="outline" size="sm" onClick={handleExportCsv}>
            <Download className="w-4 h-4" />
            Export CSV
          </Button>
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer className="w-4 h-4" />
            Cetak Daftar
          </Button>
        </div>
      </div>

      <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50 text-left text-xs font-semibold text-stone-600">
                <th className="py-3 px-4">Bahan Baku</th>
                <th className="py-3 px-4 text-right">Butuh Produksi</th>
                <th className="py-3 px-4 text-right">Stok Tersedia</th>
                <th className="py-3 px-4 text-right">Wajib Belanja</th>
                <th className="py-3 px-4 text-right">Harga / Satuan</th>
                <th className="py-3 px-4 text-right">Estimasi Biaya</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {items.map((item) => {
                const needsPurchase = item.to_buy_qty > 0;
                return (
                  <tr
                    key={item.ingredient_id}
                    className={needsPurchase ? 'bg-orange-50/45 hover:bg-orange-50/80' : 'hover:bg-stone-50'}
                  >
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        {needsPurchase && (
                          <AlertTriangle
                            className="w-4 h-4 text-warn shrink-0"
                            aria-label="Stok kurang"
                          />
                        )}
                        <div>
                          <div className="font-semibold text-stone-900">{item.ingredient_name}</div>
                          <div className="text-xs text-stone-500">
                            {needsPurchase ? 'Kurang stok — perlu dibeli' : 'Stok dapur mencukupi'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-800 whitespace-nowrap">
                      {formatQty(item.required_qty)} {item.unit}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-600 whitespace-nowrap">
                      {formatQty(item.stock_qty)} {item.unit}
                      {item.reserved_qty > 0 && (
                        <div className="font-sans text-xs text-stone-500">
                          {formatQty(item.reserved_qty)} {item.unit} untuk PO lain
                        </div>
                      )}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                        needsPurchase ? 'text-warn-ink' : 'text-emerald-700'
                      }`}
                    >
                      {needsPurchase ? `${formatQty(item.to_buy_qty)} ${item.unit}` : 'Cukup (0)'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-600 whitespace-nowrap">
                      {formatUnitPrice(item.unit_cost)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-stone-900 whitespace-nowrap">
                      {formatRupiah(item.estimated_cost)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-stone-200 bg-stone-50 font-bold">
                <td colSpan={5} className="py-3.5 px-4 text-right text-stone-700">
                  Total Estimasi Belanja
                </td>
                <td className="py-3.5 px-4 text-right font-mono tabular-nums text-stone-950 text-base">
                  {formatRupiah(totalEstimatedCost)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
