import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import type { OrderStatus, PaymentRecord } from '../../lib/types';
import {
  formatDateTimeWIB,
  formatRupiah,
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
} from '../../lib/utils';
import { useAuth } from '../../context/AuthContext';
import { AdminLayout } from '../../components/domain/AdminLayout';
import { FoodImage } from '../../components/domain/FoodImage';
import { Button, Dialog, EmptyState, Label, Skeleton, Textarea } from '../../components/ui/primitives';

export function AdminPaymentsPage() {
  const { user, refreshNotifications } = useAuth();
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'pending' | 'verified' | 'rejected'>('all');
  const [processingId, setProcessingId] = useState<number | null>(null);

  const [rejectTarget, setRejectTarget] = useState<PaymentRecord | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [previewProof, setPreviewProof] = useState<PaymentRecord | null>(null);

  const loadPayments = useCallback(async () => {
    try {
      const url = filter === 'all' ? '/api/admin/payments' : `/api/admin/payments?status=${filter}`;
      const res = await apiFetch<{ payments: PaymentRecord[] }>(url);
      setPayments(res.payments);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memuat antrean pembayaran.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    if (user?.role === 'admin') {
      void loadPayments();
    }
  }, [user, loadPayments]);

  const handleApprove = async (payment: PaymentRecord) => {
    setProcessingId(payment.id);
    try {
      const res = await apiFetch<{ orderStatus: OrderStatus }>(`/api/admin/payments/${payment.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ decision: 'verified', note: 'Mutasi rekening terverifikasi' }),
      });
      toast.success(
        `Pembayaran ${payment.order_code} disetujui. Status pesanan: ${ORDER_STATUS_META[res.orderStatus].label}.`,
      );
      await loadPayments();
      void refreshNotifications();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memverifikasi pembayaran.');
    } finally {
      setProcessingId(null);
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    if (rejectNote.trim().length < 3) {
      toast.error('Alasan penolakan wajib diisi minimal 3 karakter.');
      return;
    }

    setProcessingId(rejectTarget.id);
    try {
      await apiFetch(`/api/admin/payments/${rejectTarget.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ decision: 'rejected', note: rejectNote.trim() }),
      });
      toast.success(`Bukti transfer ${rejectTarget.order_code} ditolak dan pembeli diberi notifikasi.`);
      setRejectTarget(null);
      setRejectNote('');
      await loadPayments();
      void refreshNotifications();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menolak pembayaran.');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <AdminLayout
      title="Verifikasi Pembayaran"
      subtitle="Cek bukti transfer DP dan pelunasan. Setiap bukti hanya dapat diproses satu kali."
    >
      <div className="inline-flex max-w-full overflow-x-auto items-center gap-1 p-1 bg-white rounded-full border border-stone-200">
        {(
          [
            { id: 'all', label: 'Semua' },
            { id: 'pending', label: 'Menunggu' },
            { id: 'verified', label: 'Terverifikasi' },
            { id: 'rejected', label: 'Ditolak' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap ${
              filter === tab.id ? 'bg-primary text-white' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ) : payments.length === 0 ? (
        <EmptyState
          title="Tidak ada data pembayaran"
          description="Belum ada bukti transfer yang masuk pada kategori ini."
        />
      ) : (
        <div className="space-y-4">
          {payments.map((p) => {
            const meta = PAYMENT_STATUS_META[p.status];
            return (
              <article
                key={p.id}
                className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-4 min-w-0">
                  {p.proof_url && (
                    <button
                      type="button"
                      onClick={() => setPreviewProof(p)}
                      className="shrink-0 rounded-lg overflow-hidden border border-stone-200 hover:border-primary transition-colors"
                      title="Perbesar bukti transfer"
                    >
                      <FoodImage
                        src={p.proof_url}
                        alt={`Bukti transfer ${p.order_code}`}
                        className="w-20 h-20"
                      />
                    </button>
                  )}

                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center flex-wrap gap-2 text-xs text-stone-500">
                      <Link
                        to={`/orders/${p.order_id}`}
                        className="font-mono font-bold text-stone-900 hover:text-primary"
                      >
                        {p.order_code}
                      </Link>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-stone-700">
                        {p.type === 'dp' ? 'Tahap DP' : 'Pelunasan'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={`status-pill ${meta.textClass}`}>{meta.label}</span>
                    </div>

                    <div className="text-lg font-extrabold font-mono tabular-nums text-stone-950">
                      {formatRupiah(p.amount)}
                    </div>

                    <div className="text-xs text-stone-600">
                      {p.buyer_name} · {p.batch_name}
                    </div>
                    {p.note && <div className="text-xs text-stone-500">Catatan: {p.note}</div>}
                    <div className="text-[11px] text-stone-400">
                      {p.proof_url ? 'Diunggah' : 'Dicatat'} {formatDateTimeWIB(p.created_at)}
                      {p.proof_url && p.verified_at ? ` · Diproses ${formatDateTimeWIB(p.verified_at)}` : ''}
                    </div>
                  </div>
                </div>

                {p.status === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={processingId === p.id}
                      onClick={() => {
                        setRejectTarget(p);
                        setRejectNote('');
                      }}
                    >
                      <X className="w-4 h-4 text-red-600" />
                      Tolak
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={processingId === p.id}
                      onClick={() => void handleApprove(p)}
                    >
                      <Check className="w-4 h-4" />
                      Setujui
                    </Button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Reject Reason Modal */}
      <Dialog
        open={Boolean(rejectTarget)}
        persistent
        onClose={() => setRejectTarget(null)}
        title="Tolak Bukti Pembayaran"
        description={`Pesanan ${rejectTarget?.order_code} · Wajib sertakan alasan agar pembeli bisa mengunggah ulang.`}
      >
        <form onSubmit={handleReject} className="space-y-4">
          <div>
            <Label htmlFor="reject-reason">Alasan Penolakan</Label>
            <Textarea
              id="reject-reason"
              required
              minLength={3}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="Contoh: Nominal transfer kurang Rp 15.000 atau foto bukti buram."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRejectTarget(null)}>
              Batal
            </Button>
            <Button type="submit" variant="danger" disabled={processingId !== null}>
              Konfirmasi Tolak
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Proof Image Lightbox */}
      <Dialog
        open={Boolean(previewProof)}
        onClose={() => setPreviewProof(null)}
        title={`Bukti Transfer ${previewProof?.order_code ?? ''}`}
        description={
          previewProof
            ? `${previewProof.buyer_name} · ${formatRupiah(previewProof.amount)}`
            : undefined
        }
        maxWidth="max-w-xl"
      >
        {previewProof && (
          <FoodImage
            src={previewProof.proof_url}
            alt={`Bukti pembayaran ${previewProof.order_code}`}
            className="w-full max-h-[65vh] object-contain rounded-lg border border-stone-200"
          />
        )}
      </Dialog>
    </AdminLayout>
  );
}
