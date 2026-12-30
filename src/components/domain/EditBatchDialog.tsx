import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import type { BatchListItem, BatchProductItem } from '../../lib/types';
import { fromLocalWIBToIso, toLocalDateTimeInputValue } from '../../lib/utils';
import { Button, Dialog, Input, Label, Textarea } from '../ui/primitives';

export function EditBatchDialog({
  open,
  onClose,
  onSaved,
  batch,
  products,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
  batch: BatchListItem;
  products: BatchProductItem[];
}) {
  const [name, setName] = useState('');
  const [closeAt, setCloseAt] = useState('');
  const [maxQuota, setMaxQuota] = useState('');
  const [dpPercentage, setDpPercentage] = useState('');
  const [notes, setNotes] = useState('');
  const [quotas, setQuotas] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);

  // Isi ulang dari data terbaru setiap kali dibuka
  useEffect(() => {
    if (!open) return;
    setName(batch.name);
    setCloseAt(toLocalDateTimeInputValue(batch.close_at));
    setMaxQuota(String(batch.max_quota));
    setDpPercentage(String(batch.dp_percentage));
    setNotes(batch.notes ?? '');
    setQuotas(Object.fromEntries(products.map((p) => [p.id, String(p.quota)])));
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const unchanged = closeAt === toLocalDateTimeInputValue(batch.close_at);
      await apiFetch(`/api/admin/batches/${batch.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name,
          closeAt: unchanged ? batch.close_at : fromLocalWIBToIso(closeAt),
          maxQuota: Number(maxQuota),
          dpPercentage: Number(dpPercentage),
          notes,
          products: products.map((p) => ({ batchProductId: p.id, quota: Number(quotas[p.id]) })),
        }),
      });
      toast.success('Perubahan PO disimpan.');
      onClose();
      await onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menyimpan perubahan PO.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      persistent
      onClose={onClose}
      title="Ubah PO"
      description="Harga dan jam ambil tidak bisa diubah, karena pembeli memesan berdasarkan keduanya."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <Label htmlFor="e-name">Nama PO</Label>
          <Input id="e-name" required minLength={3} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="e-close">Tutup PO (WIB)</Label>
          <Input
            id="e-close"
            type="datetime-local"
            required
            value={closeAt}
            onChange={(e) => setCloseAt(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="e-quota">Kuota maksimal</Label>
            <Input
              id="e-quota"
              type="number"
              inputMode="numeric"
              min={Math.max(1, batch.booked_quota)}
              required
              value={maxQuota}
              onChange={(e) => setMaxQuota(e.target.value)}
            />
            <p className="text-xs text-stone-500 mt-1">{batch.booked_quota} sudah dipesan</p>
          </div>
          <div>
            <Label htmlFor="e-dp">Minimal DP (%)</Label>
            <Input
              id="e-dp"
              type="number"
              inputMode="numeric"
              min={10}
              max={90}
              required
              value={dpPercentage}
              onChange={(e) => setDpPercentage(e.target.value)}
            />
            <p className="text-xs text-stone-500 mt-1">Untuk pesanan baru</p>
          </div>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-stone-700 mb-1.5">Kuota per produk</legend>
          {products.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3">
              <label htmlFor={`e-product-${p.id}`} className="text-sm text-stone-900 min-w-0">
                {p.name}
                <span className="block text-xs text-stone-500">{p.booked_qty} sudah dipesan</span>
              </label>
              <Input
                id={`e-product-${p.id}`}
                type="number"
                inputMode="numeric"
                min={Math.max(1, p.booked_qty)}
                required
                value={quotas[p.id] ?? ''}
                onChange={(e) => setQuotas((prev) => ({ ...prev, [p.id]: e.target.value }))}
                className="w-24 shrink-0"
              />
            </div>
          ))}
        </fieldset>
        <div>
          <Label htmlFor="e-notes">Catatan untuk pembeli</Label>
          <Textarea id="e-notes" maxLength={600} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" disabled={saving} onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
