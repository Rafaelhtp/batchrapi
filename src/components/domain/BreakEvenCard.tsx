import React, { useState } from 'react';
import { Pencil, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import type { BatchBreakEven } from '../../lib/types';
import { cn } from '../../lib/utils';
import { Button } from '../ui/primitives';
import { MoneyTable } from './MoneyTable';
import { OperatingCostFields, totalCosts } from './OperatingCostFields';

export function BreakEvenCard({
  batchId,
  data,
  locked,
  onChange,
}: {
  batchId: number;
  data: BatchBreakEven;
  /** PO sudah selesai, jadi modal per itemnya tidak lagi mengikuti harga bahan */
  locked: boolean;
  onChange: (next: BatchBreakEven) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(data.costs);
  const [saving, setSaving] = useState(false);

  const problems = data.products.filter((p) => p.problem);
  const operatingCost = totalCosts(data.costs);

  const startEdit = () => {
    setDraft(data.costs);
    setEditing(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ breakEven: BatchBreakEven }>(`/api/admin/batches/${batchId}/costs`, {
        method: 'PATCH',
        body: JSON.stringify(draft),
      });
      onChange(res.breakEven);
      setEditing(false);
      toast.success('Biaya operasional diperbarui.');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menyimpan biaya operasional.');
    } finally {
      setSaving(false);
    }
  };

  let headline: string;
  if (data.status === 'incomplete') headline = 'Untung-rugi belum bisa dihitung';
  else if (operatingCost === 0) headline = 'Isi biaya operasional untuk cek balik modal';
  else if (data.reached) headline = 'Sudah balik modal!';
  else if (data.targetItems === null) headline = 'PO ini belum bisa balik modal';
  else headline = `${data.soldItems} dari ${data.targetItems} item menuju balik modal`;

  const showNumbers = data.status !== 'incomplete' && operatingCost > 0;
  const outOfReach =
    showNumbers && !data.reached && (data.targetItems === null || data.targetItems > data.capacity);

  return (
    <section id="laba" className="bg-white border border-stone-200 rounded-xl p-5 space-y-4" aria-labelledby="be-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-stone-500">
            <TrendingUp className="w-3.5 h-3.5 text-warn" />
            Anti-Boncos
          </div>
          <h2
            id="be-title"
            className={cn(
              'text-lg font-bold mt-0.5',
              data.reached && showNumbers ? 'text-emerald-700' : 'text-stone-950',
            )}
          >
            {headline}
          </h2>
        </div>
        {!editing && (
          <Button size="sm" variant="outline" onClick={startEdit}>
            <Pencil className="w-3.5 h-3.5" />
            {operatingCost > 0 ? 'Ubah Biaya' : 'Isi Biaya'}
          </Button>
        )}
      </div>

      {editing && (
        <form onSubmit={handleSave} className="space-y-3">
          <OperatingCostFields value={draft} onChange={setDraft} idPrefix="be-cost" />
          <div className="flex gap-2">
            <Button type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan'}
            </Button>
            <Button variant="outline" disabled={saving} onClick={() => setEditing(false)}>
              Batal
            </Button>
          </div>
        </form>
      )}

      {problems.length > 0 && (
        <ul className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
          {problems.map((p) => (
            <li key={p.productId}>
              <strong>{p.name}:</strong> {p.problem}
            </li>
          ))}
        </ul>
      )}

      {showNumbers && (
        <>
          <div
            role="progressbar"
            aria-label="Progres balik modal"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={data.percent}
            className={cn('h-2.5 rounded-full overflow-hidden', data.reached ? 'bg-emerald-100' : 'bg-warn/20')}
          >
            <div
              className={cn(
                'h-full rounded-full transition-all',
                data.reached ? 'bg-emerald-600' : 'bg-warn',
              )}
              style={{ width: `${data.percent}%` }}
            />
          </div>

          {data.current && (
            <MoneyTable
              title={`Dari ${data.soldItems} item yang sudah terjual`}
              data={data.current}
              received={data.receivedAmount}
            />
          )}

          {outOfReach && (
            <p className="text-xs font-semibold text-red-700">
              Dengan harga dan kuota sekarang ({data.capacity} item), PO ini diperkirakan tetap rugi.
            </p>
          )}
        </>
      )}

      <p className="text-xs text-stone-500">
        Hanya menghitung pesanan yang DP-nya sudah diverifikasi.
        {data.pendingItems > 0 && ` ${data.pendingItems} item lain masih menunggu pembayaran.`}
        {locked && ' Modal bahannya dikunci saat PO selesai, jadi laba ini tidak berubah walau harga bahan naik.'}
      </p>
    </section>
  );
}
