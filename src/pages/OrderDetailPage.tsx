import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, MessageCircle, QrCode } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../lib/api';
import type { OrderDetail, OrderItemSummary, PaymentRecord } from '../lib/types';
import {
  buildCustomerOrderLink,
  buildWhatsAppLink,
  formatDateTimeWIB,
  formatDateWIB,
  formatRupiah,
  formatTimeWIB,
  getOrderStatusMeta,
  PAYMENT_STATUS_META,
} from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { FoodImage } from '../components/domain/FoodImage';
import { OrderStatusTimeline } from '../components/domain/OrderStatusTimeline';
import { PaymentUploader } from '../components/domain/PaymentUploader';
import { PickupCodeModal } from '../components/domain/PickupCodeModal';
import { RecordPaymentPanel } from '../components/domain/RecordPaymentPanel';
import { Button, EmptyState, Input, Label, Skeleton } from '../components/ui/primitives';

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, refreshNotifications } = useAuth();

  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [items, setItems] = useState<OrderItemSummary[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [proofUrl, setProofUrl] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [pickupModalOpen, setPickupModalOpen] = useState(false);

  const loadOrder = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiFetch<{
        order: OrderDetail;
        items: OrderItemSummary[];
        payments: PaymentRecord[];
      }>(`/api/orders/${id}`);
      setOrder(res.order);
      setItems(res.items);
      setPayments(res.payments);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat detail pesanan.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void loadOrder();
  }, [user, loadOrder]);

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-5">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14">
        <EmptyState
          title="Pesanan tidak dapat dibuka"
          description={error || 'Pastikan Anda sudah masuk dengan akun yang benar.'}
          action={
            <Link
              to="/orders"
              className="inline-flex items-center h-10 px-4 rounded-full bg-primary text-white text-sm font-semibold"
            >
              Kembali ke Pesanan Saya
            </Link>
          }
        />
      </div>
    );
  }

  const remaining = Math.max(0, order.total_amount - order.paid_amount);
  const hasPendingProof = payments.some((p) => p.status === 'pending');
  const statusMeta = getOrderStatusMeta(order.status, hasPendingProof);
  const isWhatsApp = order.source === 'whatsapp';
  const isBuyer = !isWhatsApp && user?.id === order.buyer_id;

  // Determine next allowed payment type based on strict business rule #4
  const nextPaymentType: 'dp' | 'settlement' | null =
    order.status === 'pending_payment'
      ? order.payment_mode === 'dp'
        ? 'dp'
        : 'settlement'
      : order.status === 'dp_paid'
        ? 'settlement'
        : null;

  const hasPendingOfNextType =
    nextPaymentType !== null &&
    payments.some((p) => p.type === nextPaymentType && p.status === 'pending');

  const expectedPaymentAmount =
    nextPaymentType === 'dp' ? order.dp_amount : remaining;

  const handleUploadPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nextPaymentType || !proofUrl) {
      toast.error('Silakan unggah foto bukti transfer terlebih dahulu.');
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch(`/api/orders/${order.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          type: nextPaymentType,
          amount: expectedPaymentAmount,
          proofUrl,
          note,
        }),
      });
      toast.success(
        `Bukti ${nextPaymentType === 'dp' ? 'DP' : 'Pelunasan'} berhasil dikirim untuk verifikasi admin.`,
      );
      setProofUrl('');
      setNote('');
      await loadOrder();
      void refreshNotifications();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal mengirim bukti pembayaran.');
    } finally {
      setSubmitting(false);
    }
  };

  const waShareHref = isWhatsApp
    ? buildCustomerOrderLink(order, items)
    : order.store_whatsapp
    ? buildWhatsAppLink(
        order.store_whatsapp,
        `Halo ${order.store_name}, ini konfirmasi pesanan saya di TAKAR:\nKode Order: ${order.code}\nKode Pickup: ${order.pickup_code}\nStatus: ${statusMeta.label}\nTotal: ${formatRupiah(order.total_amount)}`,
      )
    : null;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={user?.role === 'admin' && !isBuyer ? '/admin' : '/orders'}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {order.status !== 'cancelled' && (
            <Button size="sm" variant="secondary" onClick={() => setPickupModalOpen(true)}>
              <QrCode className="w-4 h-4" />
              Lihat Kode Pickup ({order.pickup_code})
            </Button>
          )}
          {waShareHref && (
            <a
              href={waShareHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-stone-300 bg-white text-xs font-semibold text-stone-800 hover:bg-stone-50 whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4 text-emerald-600" />
              {isWhatsApp ? 'Kirim ke Pembeli' : 'Share ke WhatsApp'}
            </a>
          )}
        </div>
      </div>

      {/* Header */}
      <section className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500">
              <span className="font-mono font-bold text-stone-900">{order.code}</span>
              <span aria-hidden="true">·</span>
              <span className={`status-pill ${statusMeta.textClass}`}>{statusMeta.label}</span>
              <span aria-hidden="true">·</span>
              <span>{formatDateTimeWIB(order.created_at)}</span>
            </div>
            {isWhatsApp && (
              <p className="text-xs text-stone-600 mt-1">
                Pesanan WhatsApp dari <strong>{order.buyer_name}</strong>
                {order.buyer_phone && ` (${order.buyer_phone})`}
              </p>
            )}
            <h1 className="font-display text-2xl sm:text-3xl text-stone-950 mt-1">
              {order.batch_name}
            </h1>
            <p className="text-sm text-stone-600 mt-0.5">
              {order.store_name} · Jadwal Ambil: {formatDateWIB(order.slot_start)}{' '}
              <span className="font-mono tabular-nums">
                ({formatTimeWIB(order.slot_start).replace(' WIB', '')}–{formatTimeWIB(order.slot_end)})
              </span>
            </p>
          </div>

          <div className="sm:text-right font-mono tabular-nums">
            <div className="text-xs text-stone-500">Total Tagihan</div>
            <div className="text-2xl font-extrabold text-stone-950">
              {formatRupiah(order.total_amount)}
            </div>
            <div className="text-xs text-stone-600 mt-0.5">
              Terbayar: <strong className="text-emerald-700">{formatRupiah(order.paid_amount)}</strong>
              {remaining > 0 && order.status !== 'cancelled' && (
                <>
                  {' '}
                  · Sisa: <strong className="text-warn-ink">{formatRupiah(remaining)}</strong>
                </>
              )}
            </div>
          </div>
        </div>

        <OrderStatusTimeline
          status={order.status}
          paymentMode={order.payment_mode}
          hasPendingProof={hasPendingProof}
        />
        {order.status === 'cancelled' &&
          order.paid_amount === 0 &&
          order.payment_due_at &&
          Date.parse(order.payment_due_at) <= Date.now() && (
            <p className="text-xs text-stone-600">
              Batas waktu pembayarannya sudah lewat pada {formatDateTimeWIB(order.payment_due_at)}.
            </p>
          )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Items + Payment Ledger */}
        <div className="lg:col-span-7 space-y-6">
          <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
            <h2 className="text-base font-bold text-stone-900">Rincian Produk</h2>
            <ul className="divide-y divide-stone-100">
              {items.map((item, idx) => (
                <li key={item.id ?? idx} className="py-3 flex items-center gap-3">
                  <FoodImage
                    src={item.image_url}
                    alt={item.product_name}
                    className="w-14 h-14 rounded-lg border border-stone-200 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-stone-900 truncate">{item.product_name}</div>
                    <div className="text-xs text-stone-500 font-mono tabular-nums">
                      {item.qty} {item.unit} × {formatRupiah(item.unit_price ?? 0)}
                    </div>
                  </div>
                  <div className="text-sm font-bold font-mono tabular-nums text-stone-950">
                    {formatRupiah(item.subtotal ?? 0)}
                  </div>
                </li>
              ))}
            </ul>
            {order.buyer_note && (
              <div className="text-xs text-stone-600 bg-stone-50 border border-stone-200 rounded-lg p-3">
                <strong>Catatan Pembeli:</strong> {order.buyer_note}
              </div>
            )}
          </section>

          <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
            <h2 className="text-base font-bold text-stone-900">Riwayat Pembayaran</h2>
            {payments.length === 0 ? (
              <p className="text-sm text-stone-500">Belum ada pembayaran.</p>
            ) : (
              <div className="divide-y divide-stone-100">
                {payments.map((p) => {
                  const pMeta = PAYMENT_STATUS_META[p.status];
                  return (
                    <div key={p.id} className="py-3 flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3 min-w-0">
                        {p.proof_url && (
                          <a href={p.proof_url} target="_blank" rel="noopener noreferrer" className="shrink-0">
                            <FoodImage
                              src={p.proof_url}
                              alt="Bukti pembayaran"
                              className="w-14 h-14 rounded-lg border border-stone-200"
                            />
                          </a>
                        )}
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-sm font-bold text-stone-900">
                            {p.type === 'dp' ? 'Pembayaran DP' : 'Pelunasan'} ·{' '}
                            <span className="font-mono tabular-nums">{formatRupiah(p.amount)}</span>
                          </div>
                          <div className={`text-xs font-semibold ${pMeta.textClass}`}>
                            {pMeta.label}
                          </div>
                          {p.note && <p className="text-xs text-stone-600">{p.note}</p>}
                          <div className="text-[11px] text-stone-400">
                            {p.proof_url ? 'Diunggah' : 'Dicatat'} {formatDateTimeWIB(p.created_at)}
                            {p.proof_url && p.verified_at ? ` · Diproses ${formatDateTimeWIB(p.verified_at)}` : ''}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right: Payment Upload Form (for Buyer) */}
        <aside className="lg:col-span-5">
          <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-stone-900">Pembayaran &amp; Pelunasan</h2>

            {order.store_bank_info && (
              <div className="bg-stone-50 border border-stone-200 rounded-lg p-3.5 text-xs space-y-1">
                <div className="text-stone-500">Transfer ke rekening {order.store_name}:</div>
                <div className="font-mono font-bold text-stone-900 text-sm">{order.store_bank_info}</div>
              </div>
            )}

            {isWhatsApp ? (
              <RecordPaymentPanel order={order} onRecorded={loadOrder} />
            ) : !isBuyer ? (
              <p className="text-xs text-stone-500">
                Anda melihat halaman ini sebagai Admin UMKM. Untuk memverifikasi bukti transfer, buka halaman{' '}
                <Link to="/admin/payments" className="text-primary font-semibold underline">
                  Verifikasi Pembayaran
                </Link>
                .
              </p>
            ) : nextPaymentType === null ? (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 font-medium">
                {order.status === 'cancelled'
                  ? 'Pesanan ini dibatalkan.'
                  : 'Semua pembayaran telah lunas! Tunjukkan kode pickup saat pengambilan.'}
              </div>
            ) : hasPendingOfNextType ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                <div className="font-bold">Menunggu Verifikasi Admin</div>
                <p>
                  Bukti {nextPaymentType === 'dp' ? 'DP' : 'Pelunasan'} Anda sudah kami terima dan sedang dicek oleh {order.store_name}.
                </p>
              </div>
            ) : (
              <form onSubmit={handleUploadPayment} className="space-y-4">
                <div className="p-3.5 rounded-lg bg-leaf-50 border border-leaf-200">
                  <div className="text-xs text-leaf-900 font-medium">
                    {nextPaymentType === 'dp'
                      ? 'Tahap 1: Pembayaran DP'
                      : order.payment_mode === 'dp'
                        ? 'Tahap 2: Pelunasan Sisa Tagihan (DP sudah terverifikasi)'
                        : 'Pembayaran Lunas'}
                  </div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-leaf-950 mt-0.5">
                    {formatRupiah(expectedPaymentAmount)}
                  </div>
                </div>

                {order.status === 'pending_payment' && order.payment_due_at && (
                  <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
                    Unggah bukti sebelum <strong>{formatDateTimeWIB(order.payment_due_at)}</strong>. Lewat dari itu
                    pesanan batal otomatis dan kuotanya dilepas.
                  </p>
                )}

                <PaymentUploader
                  value={proofUrl}
                  onChange={setProofUrl}
                  label={`Unggah Bukti Transfer ${nextPaymentType === 'dp' ? 'DP' : 'Pelunasan'}`}
                />

                <div>
                  <Label htmlFor="pay-note">Catatan Transfer (Opsional)</Label>
                  <Input
                    id="pay-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Contoh: Transfer BCA a.n. Andi Pratama"
                  />
                </div>

                <Button type="submit" className="w-full" disabled={submitting || !proofUrl}>
                  {submitting
                    ? 'Mengirim...'
                    : `Kirim Bukti ${nextPaymentType === 'dp' ? 'DP' : 'Pelunasan'}`}
                </Button>
              </form>
            )}
          </div>
        </aside>
      </div>

      <PickupCodeModal
        open={pickupModalOpen}
        onClose={() => setPickupModalOpen(false)}
        orderCode={order.code}
        pickupCode={order.pickup_code}
        storeName={order.store_name ?? 'UMKM'}
        storeWhatsapp={order.store_whatsapp}
        slotStart={order.slot_start}
        slotEnd={order.slot_end}
      />
    </div>
  );
}
