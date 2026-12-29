import { useState } from 'react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import type { OrderDetail } from '../../lib/types';
import { formatDateTimeWIB, formatRupiah } from '../../lib/utils';
import { Button } from '../ui/primitives';

/** Untuk pesanan WhatsApp: penjual mencatat sendiri uang yang sudah masuk. */
export function RecordPaymentPanel({ order, onRecorded }: { order: OrderDetail; onRecorded: () => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  const remaining = Math.max(0, order.total_amount - order.paid_amount);

  const record = async (kind: 'dp' | 'full') => {
    setSaving(true);
    try {
      await apiFetch(`/api/admin/orders/${order.id}/record-payment`, {
        method: 'POST',
        body: JSON.stringify({ kind }),
      });
      toast.success(kind === 'dp' ? 'DP berhasil dicatat.' : 'Pesanan dicatat lunas.');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal mencatat pembayaran.');
    } finally {
      // Muat ulang juga saat gagal: pesanan bisa saja baru batal karena lewat batas waktu.
      await onRecorded();
      setSaving(false);
    }
  };

  if (order.status === 'cancelled') {
    return <p className="text-sm text-stone-700">Pesanan ini dibatalkan dan kuotanya sudah dikembalikan.</p>;
  }
  if (order.status !== 'pending_payment' && order.status !== 'dp_paid') {
    return (
      <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 font-medium">
        Pesanan ini sudah lunas.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-stone-600">
        Cek dulu uangnya sudah masuk ke rekening atau diterima tunai, lalu catat di sini.
      </p>
      {order.status === 'pending_payment' && order.payment_due_at && (
        <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
          Catat sebelum <strong>{formatDateTimeWIB(order.payment_due_at)}</strong>. Lewat dari itu pesanan batal otomatis.
        </p>
      )}
      <div className="flex flex-col gap-2">
        {order.status === 'pending_payment' && order.dp_amount < order.total_amount && (
          <Button disabled={saving} onClick={() => void record('dp')}>
            DP Diterima ({formatRupiah(order.dp_amount)})
          </Button>
        )}
        <Button
          variant={order.status === 'dp_paid' ? 'primary' : 'outline'}
          disabled={saving}
          onClick={() => void record('full')}
        >
          {order.status === 'dp_paid' ? 'Pelunasan Diterima' : 'Lunas Diterima'} ({formatRupiah(remaining)})
        </Button>
      </div>
    </div>
  );
}
