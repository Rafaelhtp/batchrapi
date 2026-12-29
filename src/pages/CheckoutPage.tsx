import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../lib/api';
import type { BatchListItem, BatchProductItem, PickupSlot } from '../lib/types';
import { formatRupiah } from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { PaymentUploader } from '../components/domain/PaymentUploader';
import { PickupSlotPicker } from '../components/domain/PickupSlotPicker';
import { Button, EmptyState, Label, Skeleton, Textarea } from '../components/ui/primitives';

export function CheckoutPage() {
  const { batchId } = useParams<{ batchId: string }>();
  const navigate = useNavigate();
  const { user, refreshNotifications } = useAuth();
  const { cart, totalAmount, clearCart } = useCart();

  const [batch, setBatch] = useState<BatchListItem | null>(null);
  const [slots, setSlots] = useState<PickupSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSlotId, setSelectedSlotId] = useState<number | null>(null);
  const [paymentMode, setPaymentMode] = useState<'dp' | 'full'>('dp');
  const [buyerNote, setBuyerNote] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Idempotency key generated once per checkout attempt to prevent double-submit
  const [idempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );

  useEffect(() => {
    if (!batchId) return;
    setLoading(true);
    apiFetch<{ batch: BatchListItem; products: BatchProductItem[]; pickupSlots: PickupSlot[] }>(
      `/api/batches/${batchId}`,
    )
      .then((res) => {
        setBatch(res.batch);
        setSlots(res.pickupSlots);
        const firstAvailable = res.pickupSlots.find((s) => s.booked_count < s.capacity);
        if (firstAvailable) setSelectedSlotId(firstAvailable.id);
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Gagal memuat data checkout.');
      })
      .finally(() => setLoading(false));
  }, [batchId]);

  const dpAmount = useMemo(() => {
    if (!batch) return 0;
    const totalBig = BigInt(Math.round(totalAmount));
    const pctBig = BigInt(batch.dp_percentage);
    return Number((totalBig * pctBig + 99n) / 100n);
  }, [batch, totalAmount]);

  const amountDueNow = paymentMode === 'dp' ? dpAmount : totalAmount;
  const remainingAfterDp = Math.max(0, totalAmount - dpAmount);

  if (!user) {
    return (
      <div className="max-w-lg mx-auto px-4 py-14">
        <EmptyState
          title="Masuk untuk menyelesaikan pesanan"
          description="Akun diperlukan agar status DP, pelunasan, dan kode pickup Anda tersimpan aman."
          action={
            <Button onClick={() => navigate(`/login?next=/checkout/${batchId}`)}>
              Masuk Sekarang
            </Button>
          }
        />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!batch || cart.batchId !== Number(batchId) || cart.items.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14">
        <EmptyState
          title="Keranjang checkout kosong"
          description="Pilih produk pada halaman batch terlebih dahulu sebelum menuju checkout."
          action={
            <Button onClick={() => navigate(batchId ? `/batches/${batchId}` : '/')}>
              Pilih Menu
            </Button>
          }
        />
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlotId) {
      toast.error('Silakan pilih jadwal slot pengambilan yang masih tersedia.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        orderId: number;
        code: string;
        pickupCode: string;
      }>('/api/checkout', {
        method: 'POST',
        body: JSON.stringify({
          batchId: batch.id,
          pickupSlotId: selectedSlotId,
          paymentMode,
          items: cart.items.map((i) => ({
            batchProductId: i.batchProductId,
            qty: i.qty,
          })),
          buyerNote,
          proofUrl: proofUrl || undefined,
          idempotencyKey,
        }),
      });

      clearCart();
      void refreshNotifications();
      toast.success(`Pesanan ${res.code} berhasil dibuat! Kode pickup: ${res.pickupCode}`);
      navigate(`/orders/${res.orderId}`);
    } catch (err) {
      if (err instanceof ApiError) {
        toast.error(err.message);
      } else {
        toast.error('Gagal memproses checkout. Silakan coba lagi.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <Link
        to={`/batches/${batch.id}`}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-900"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Kembali ke Detail PO
      </Link>

      <div>
        <h1 className="text-2xl font-extrabold text-stone-950">Checkout Pre-Order</h1>
        <p className="text-sm text-stone-500 mt-1">
          {batch.store_name} · {batch.name}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        <div className="lg:col-span-7 space-y-6">
          {/* Step 1: Pickup Slot */}
          <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
            <h2 className="text-base font-bold text-stone-900">1. Pilih Jadwal Pengambilan</h2>
            <p className="text-xs text-stone-500">
              Slot terkunci otomatis saat pesanan masuk agar antrean pengambilan tidak menumpuk.
            </p>
            <PickupSlotPicker
              slots={slots}
              selectedSlotId={selectedSlotId}
              onSelect={setSelectedSlotId}
            />
          </section>

          {/* Step 2: Payment Mode (DP vs Lunas) */}
          <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-stone-900">2. Skema Pembayaran</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setPaymentMode('dp')}
                className={`p-4 rounded-xl border text-left transition-colors ${
                  paymentMode === 'dp'
                    ? 'bg-sky-50/70 border-[#0EA5E9] ring-1 ring-[#0EA5E9]'
                    : 'bg-white border-stone-200 hover:border-stone-300'
                }`}
              >
                <div className="text-sm font-bold text-stone-900">Bayar DP {batch.dp_percentage}%</div>
                <div className="text-base font-extrabold font-mono tabular-nums text-[#0284C7] mt-1">
                  {formatRupiah(dpAmount)}
                </div>
                <div className="text-xs text-stone-500 mt-1">
                  Sisa {formatRupiah(remainingAfterDp)} dilunasi setelah DP diverifikasi.
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMode('full')}
                className={`p-4 rounded-xl border text-left transition-colors ${
                  paymentMode === 'full'
                    ? 'bg-sky-50/70 border-[#0EA5E9] ring-1 ring-[#0EA5E9]'
                    : 'bg-white border-stone-200 hover:border-stone-300'
                }`}
              >
                <div className="text-sm font-bold text-stone-900">Bayar Lunas Sekaligus</div>
                <div className="text-base font-extrabold font-mono tabular-nums text-emerald-700 mt-1">
                  {formatRupiah(totalAmount)}
                </div>
                <div className="text-xs text-stone-500 mt-1">
                  Langsung lunas tanpa perlu upload pelunasan lagi.
                </div>
              </button>
            </div>

            {batch.store_bank_info && (
              <div className="bg-stone-50 border border-stone-200 rounded-lg p-3.5 text-xs space-y-1">
                <div className="font-semibold text-stone-700">Rekening Transfer {batch.store_name}:</div>
                <div className="font-mono font-bold text-stone-900 text-sm">{batch.store_bank_info}</div>
              </div>
            )}

            {batch.dp_deadline_hours && (
              <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
                Unggah bukti transfer paling lambat <strong>{batch.dp_deadline_hours} jam</strong> setelah memesan.
                Lewat dari itu pesanan batal otomatis dan kuotanya dilepas.
              </p>
            )}

            <PaymentUploader
              value={proofUrl}
              onChange={setProofUrl}
              label="Bukti Transfer (Opsional saat checkout — bisa juga diunggah di halaman Pesanan)"
            />
          </section>

          {/* Step 3: Note */}
          <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-2">
            <Label htmlFor="buyer-note">Catatan untuk Penjual (Opsional)</Label>
            <Textarea
              id="buyer-note"
              value={buyerNote}
              onChange={(e) => setBuyerNote(e.target.value)}
              placeholder="Contoh: Minta dipotong jadi 2 kotak atau kartu ucapan..."
            />
          </section>
        </div>

        {/* Summary */}
        <aside className="lg:col-span-5 lg:sticky lg:top-24">
          <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-stone-900">Ringkasan Tagihan</h2>

            <ul className="divide-y divide-stone-100 text-sm">
              {cart.items.map((item) => (
                <li key={item.batchProductId} className="py-2.5 flex justify-between gap-3">
                  <div>
                    <div className="font-semibold text-stone-900">{item.name}</div>
                    <div className="text-xs text-stone-500 font-mono tabular-nums">
                      {item.qty} × {formatRupiah(item.unitPrice)}
                    </div>
                  </div>
                  <div className="font-mono tabular-nums font-bold text-stone-900">
                    {formatRupiah(item.qty * item.unitPrice)}
                  </div>
                </li>
              ))}
            </ul>

            <div className="border-t border-stone-200 pt-3 space-y-2 text-sm">
              <div className="flex justify-between text-stone-600">
                <span>Total Pesanan</span>
                <span className="font-mono tabular-nums font-semibold text-stone-900">
                  {formatRupiah(totalAmount)}
                </span>
              </div>
              <div className="flex justify-between items-baseline">
                <span className="font-bold text-stone-900">
                  {paymentMode === 'dp' ? `Bayar Sekarang (DP ${batch.dp_percentage}%)` : 'Bayar Sekarang (Lunas)'}
                </span>
                <span className="text-xl font-extrabold font-mono tabular-nums text-[#0284C7]">
                  {formatRupiah(amountDueNow)}
                </span>
              </div>
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={submitting || !selectedSlotId}>
              {submitting ? 'Mengunci Kuota...' : 'Konfirmasi & Kunci Pesanan'}
            </Button>

            <div className="flex items-start gap-2 text-xs text-stone-500 pt-1">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                Dilindungi transaksi atomik &amp; idempotency key — kuota dan slot pickup tidak akan ganda meski klik berulang.
              </span>
            </div>
          </div>
        </aside>
      </form>
    </div>
  );
}
