import React, { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import type { BatchListItem, BatchProductItem, OrderDetail, OrderItemSummary, PickupSlot } from '../../lib/types';
import { buildCustomerOrderLink, formatDateWIB, formatRupiah, formatTimeWIB } from '../../lib/utils';
import { Button, Dialog, Input, Label, Select, Textarea } from '../ui/primitives';

type Received = 'none' | 'dp' | 'full';

const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `wa-${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** Penjual mencatat pesanan dari chat. Kuota dan slotnya sama dengan pesanan dari aplikasi. */
export function WhatsAppOrderDialog({
  open,
  onClose,
  onCreated,
  batch,
  products,
  slots,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<void>;
  batch: BatchListItem;
  products: BatchProductItem[];
  slots: PickupSlot[];
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [qty, setQty] = useState<Record<number, number>>({});
  const [slotId, setSlotId] = useState('');
  const [received, setReceived] = useState<Received>('none');
  const [note, setNote] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(newKey);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<{ code: string; name: string; waLink: string | null } | null>(null);

  const reset = () => {
    setName('');
    setPhone('');
    setQty({});
    setSlotId('');
    setReceived('none');
    setNote('');
    setIdempotencyKey(newKey());
    setCreated(null);
  };

  useEffect(() => {
    if (open) reset();
  }, [open]);

  const remainingBatch = Math.max(0, batch.max_quota - batch.booked_quota);
  const totalItems = products.reduce((sum, p) => sum + (qty[p.id] ?? 0), 0);
  const totalAmount = products.reduce((sum, p) => sum + (qty[p.id] ?? 0) * p.effective_price, 0);
  const dpAmount = Math.ceil((totalAmount * batch.dp_percentage) / 100);
  const overQuota = totalItems > remainingBatch;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (totalItems === 0) {
      toast.error('Isi jumlah minimal 1 produk.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ orderId: number; code: string }>(`/api/admin/batches/${batch.id}/whatsapp-orders`, {
        method: 'POST',
        body: JSON.stringify({
          customerName: name,
          customerPhone: phone,
          pickupSlotId: Number(slotId),
          items: products
            .filter((p) => (qty[p.id] ?? 0) > 0)
            .map((p) => ({ batchProductId: p.id, qty: qty[p.id] })),
          note,
          received,
          idempotencyKey,
        }),
      });
      // Pesanan sudah tersimpan; jika detailnya gagal dimuat, hanya tombol konfirmasinya yang tidak muncul.
      const detail = await apiFetch<{ order: OrderDetail; items: OrderItemSummary[] }>(
        `/api/orders/${res.orderId}`,
      ).catch(() => null);
      setCreated({
        code: res.code,
        name: name.trim(),
        waLink: detail && buildCustomerOrderLink(detail.order, detail.items),
      });
      await onCreated();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menyimpan pesanan.');
    } finally {
      setSaving(false);
    }
  };

  if (created) {
    return (
      <Dialog open={open} onClose={onClose} title="Pesanan tersimpan" description={created.code}>
        <p className="text-sm text-stone-700">
          Pesanan <strong>{created.name}</strong> sudah masuk dan kuotanya terkunci.
          {created.waLink && ' Kirim rincian, tagihan, dan kode ambilnya lewat WhatsApp.'}
        </p>
        <div className="flex flex-wrap justify-end gap-2 pt-5">
          <Button variant="outline" onClick={onClose}>
            Selesai
          </Button>
          <Button variant="outline" onClick={reset}>
            Input Pesanan Lagi
          </Button>
          {created.waLink && (
            <a
              href={created.waLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 h-10 px-4 text-sm font-semibold rounded-full bg-primary text-white hover:bg-primary-hover"
            >
              <MessageCircle className="w-4 h-4" />
              Kirim ke WhatsApp
            </a>
          )}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      persistent
      onClose={onClose}
      title="Input Pesanan WhatsApp"
      description={`Pembeli tidak perlu membuat akun. Sisa kuota PO: ${remainingBatch} item.`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="wa-name">Nama Pembeli</Label>
            <Input
              id="wa-name"
              required
              minLength={2}
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Ibu Ratna"
            />
          </div>
          <div>
            <Label htmlFor="wa-phone">Nomor WhatsApp</Label>
            <Input
              id="wa-phone"
              type="tel"
              inputMode="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Contoh: 081234567890"
            />
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-stone-700 mb-1.5">Pesanan</legend>
          {products.map((p) => {
            const left = Math.max(0, p.quota - p.booked_qty);
            return (
              <div key={p.id} className="p-3 rounded-lg border border-stone-200 flex items-center justify-between gap-3">
                <label htmlFor={`wa-qty-${p.id}`} className="min-w-0">
                  <span className="block text-sm font-semibold text-stone-900">{p.name}</span>
                  <span className="block text-xs text-stone-500 tabular-nums">
                    {formatRupiah(p.effective_price)}/{p.unit} · {left > 0 ? `sisa ${left}` : 'habis'}
                  </span>
                </label>
                <Input
                  id={`wa-qty-${p.id}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={left}
                  step={1}
                  disabled={left === 0}
                  value={qty[p.id] || ''}
                  onChange={(e) =>
                    setQty((prev) => ({ ...prev, [p.id]: Math.max(0, Math.round(Number(e.target.value) || 0)) }))
                  }
                  placeholder="0"
                  className="w-20 shrink-0 text-right tabular-nums"
                />
              </div>
            );
          })}
          {overQuota && (
            <p role="alert" className="text-xs font-semibold text-red-700">
              Total {totalItems} item melebihi sisa kuota PO ({remainingBatch}).
            </p>
          )}
        </fieldset>

        <div>
          <Label htmlFor="wa-slot">Jam Pengambilan</Label>
          <Select id="wa-slot" required value={slotId} onChange={(e) => setSlotId(e.target.value)}>
            <option value="" disabled>
              Pilih jam pengambilan
            </option>
            {slots.map((s) => {
              const left = Math.max(0, s.capacity - s.booked_count);
              return (
                <option key={s.id} value={s.id} disabled={left === 0}>
                  {formatDateWIB(s.start_time)}, {formatTimeWIB(s.start_time).replace(' WIB', '')}–
                  {formatTimeWIB(s.end_time)} ({left > 0 ? `sisa ${left}` : 'penuh'})
                </option>
              );
            })}
          </Select>
        </div>

        <div>
          <Label htmlFor="wa-received">Pembayaran</Label>
          <Select id="wa-received" value={received} onChange={(e) => setReceived(e.target.value as Received)}>
            <option value="none">Belum bayar</option>
            <option value="dp">DP {batch.dp_percentage}% sudah diterima ({formatRupiah(dpAmount)})</option>
            <option value="full">Sudah lunas ({formatRupiah(totalAmount)})</option>
          </Select>
          {received === 'none' && (
            <p className="text-xs text-stone-500 mt-1.5">
              Jika DP belum dicatat dalam {batch.dp_deadline_hours} jam, pesanan batal otomatis dan kuotanya kembali.
            </p>
          )}
        </div>

        <div>
          <Label htmlFor="wa-note">Catatan (Opsional)</Label>
          <Textarea
            id="wa-note"
            maxLength={400}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Contoh: Minta dipotong jadi 2 kotak"
          />
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-stone-200 pt-4">
          <div>
            <div className="text-xs text-stone-500">Total ({totalItems} item)</div>
            <div className="text-lg font-extrabold tabular-nums text-stone-950">{formatRupiah(totalAmount)}</div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Batal
            </Button>
            <Button type="submit" disabled={saving || totalItems === 0 || overQuota}>
              {saving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
