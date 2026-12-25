import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Minus, Plus, RefreshCw, ShoppingBag } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../lib/api';
import type { BatchListItem, BatchProductItem, PickupSlot } from '../lib/types';
import {
  BATCH_STATUS_META,
  formatDateTimeWIB,
  formatRupiah,
} from '../lib/utils';
import { useCart, type CartItem } from '../context/CartContext';
import { CountdownTimer } from '../components/domain/CountdownTimer';
import { FoodImage } from '../components/domain/FoodImage';
import { PickupSlotPicker } from '../components/domain/PickupSlotPicker';
import { QuotaBar } from '../components/domain/QuotaBar';
import { Button, Dialog, EmptyState, Skeleton } from '../components/ui/primitives';

export function BatchDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { cart, addItem, replaceBatchAndAdd, totalItems, totalAmount } = useCart();

  const [batch, setBatch] = useState<BatchListItem | null>(null);
  const [products, setProducts] = useState<BatchProductItem[]>([]);
  const [slots, setSlots] = useState<PickupSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [conflictItem, setConflictItem] = useState<Omit<CartItem, 'qty'> | null>(null);

  const loadBatch = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiFetch<{
        batch: BatchListItem;
        products: BatchProductItem[];
        pickupSlots: PickupSlot[];
      }>(`/api/batches/${id}`);
      setBatch(res.batch);
      setProducts(res.products);
      setSlots(res.pickupSlots);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat detail batch.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    setLoading(true);
    void loadBatch();
  }, [loadBatch]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <Skeleton className="h-44 w-full" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Skeleton className="h-80 lg:col-span-2" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }

  if (error || !batch) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <EmptyState
          title="Batch PO tidak ditemukan"
          description={error || 'Batch yang Anda cari tidak tersedia.'}
          action={<Button onClick={() => navigate('/')}>Kembali ke Daftar PO</Button>}
        />
      </div>
    );
  }

  const isOrderable =
    batch.status === 'open' &&
    Date.now() <= Date.parse(batch.close_at) &&
    batch.booked_quota < batch.max_quota;
  const isCurrentBatchInCart = cart.batchId === batch.id;
  const statusMeta = BATCH_STATUS_META[batch.status];

  const getCartQty = (bpId: number) => {
    if (!isCurrentBatchInCart) return 0;
    return cart.items.find((i) => i.batchProductId === bpId)?.qty ?? 0;
  };

  const handleStep = (bp: BatchProductItem, delta: number) => {
    const remainingProduct = Math.max(0, bp.quota - bp.booked_qty);
    const remainingBatch = Math.max(0, batch.max_quota - batch.booked_quota);
    const currentInCart = getCartQty(bp.id);

    if (delta > 0 && isCurrentBatchInCart && totalItems + delta > remainingBatch) {
      toast.warning(`Total item tidak bisa melebihi sisa kuota batch (${remainingBatch}).`);
      return;
    }

    const payload: Omit<CartItem, 'qty'> = {
      batchProductId: bp.id,
      productId: bp.product_id,
      name: bp.name,
      unit: bp.unit,
      unitPrice: bp.effective_price,
      imageUrl: bp.image_url,
      maxRemaining: Math.min(remainingProduct, remainingBatch),
    };

    if (delta > 0 && currentInCart === 0) {
      const res = addItem(
        { batchId: batch.id, batchName: batch.name, storeName: batch.store_name },
        payload,
        delta,
      );
      if (res.conflict) {
        setConflictItem(payload);
      }
      return;
    }

    addItem(
      { batchId: batch.id, batchName: batch.name, storeName: batch.store_name },
      payload,
      delta,
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-8">
      <div className="flex items-center justify-between gap-4">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Katalog Open PO
        </Link>
        <Button size="sm" variant="ghost" onClick={() => void loadBatch()}>
          <RefreshCw className="w-3.5 h-3.5" />
          Segarkan Kuota
        </Button>
      </div>

      {/* Batch Overview Card */}
      <section className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-stone-500">
          <Link
            to={`/stores/${batch.store_slug}`}
            className="font-semibold text-stone-800 hover:text-[#0EA5E9]"
          >
            {batch.store_name}
          </Link>
          <span aria-hidden="true">·</span>
          <span>{batch.store_city}</span>
          <span aria-hidden="true">·</span>
          <span className={`font-semibold ${statusMeta.textClass}`}>{statusMeta.label}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">Minimal DP {batch.dp_percentage}%</span>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-2 max-w-3xl">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-stone-950">{batch.name}</h1>
            {batch.notes && <p className="text-sm text-stone-600 leading-relaxed">{batch.notes}</p>}
          </div>
          <div className="shrink-0 lg:text-right space-y-1">
            <CountdownTimer targetIso={batch.close_at} status={batch.status} className="text-sm" />
            <div className="text-xs text-stone-500 font-mono tabular-nums">
              Tutup PO: {formatDateTimeWIB(batch.close_at)}
            </div>
            <div className="text-xs text-stone-500 font-mono tabular-nums">
              Ambil: {formatDateTimeWIB(batch.pickup_start)}
            </div>
          </div>
        </div>

        <div className="pt-2">
          <QuotaBar booked={batch.booked_quota} max={batch.max_quota} label="Total Kuota Batch Real-Time" />
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Products & Pickup Slots */}
        <div className="lg:col-span-8 space-y-8">
          <section className="space-y-4">
            <h2 className="text-lg font-extrabold text-stone-950">Menu dalam Batch Ini</h2>
            <div className="space-y-4">
              {products.map((bp) => {
                const remaining = Math.max(0, bp.quota - bp.booked_qty);
                const qty = getCartQty(bp.id);
                const disabled = !isOrderable || remaining === 0;

                return (
                  <div
                    key={bp.id}
                    className="bg-white border border-stone-200 rounded-xl p-4 flex flex-col sm:flex-row gap-4"
                  >
                    <FoodImage
                      src={bp.image_url}
                      alt={bp.name}
                      className="w-full sm:w-36 aspect-[4/3] rounded-lg border border-stone-100 shrink-0"
                    />
                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-base font-bold text-stone-900">{bp.name}</h3>
                          <span className="text-xs font-mono tabular-nums text-stone-500 shrink-0">
                            {remaining > 0 ? `Sisa ${remaining}/${bp.quota}` : 'Habis'}
                          </span>
                        </div>
                        {bp.description && (
                          <p className="text-xs text-stone-600 line-clamp-2 leading-relaxed">
                            {bp.description}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-4 pt-1">
                        <div className="font-mono tabular-nums">
                          <span className="text-base font-extrabold text-stone-950">
                            {formatRupiah(bp.effective_price)}
                          </span>
                          <span className="text-xs text-stone-500"> / {bp.unit}</span>
                        </div>

                        {disabled ? (
                          <span className="text-xs font-semibold text-stone-400">
                            {remaining === 0 ? 'Kuota Habis' : 'PO Ditutup'}
                          </span>
                        ) : qty === 0 ? (
                          <Button size="sm" onClick={() => handleStep(bp, 1)}>
                            <Plus className="w-3.5 h-3.5" />
                            Tambah
                          </Button>
                        ) : (
                          <div className="inline-flex items-center gap-2 border border-stone-200 rounded-lg p-1 bg-stone-50">
                            <button
                              type="button"
                              aria-label={`Kurangi ${bp.name}`}
                              onClick={() => handleStep(bp, -1)}
                              className="w-8 h-8 rounded-md bg-white border border-stone-200 flex items-center justify-center text-stone-700 hover:bg-stone-100"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-7 text-center text-sm font-bold font-mono tabular-nums">
                              {qty}
                            </span>
                            <button
                              type="button"
                              aria-label={`Tambah ${bp.name}`}
                              onClick={() => handleStep(bp, 1)}
                              className="w-8 h-8 rounded-md bg-[#0EA5E9] text-white flex items-center justify-center hover:bg-[#0284C7]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Available Pickup Slots */}
          <section className="space-y-3">
            <div>
              <h2 className="text-lg font-extrabold text-stone-950">Slot Jadwal Pengambilan</h2>
              <p className="text-xs text-stone-500 mt-0.5">
                Anda akan memilih salah satu jam pengambilan berikut pada halaman checkout.
              </p>
            </div>
            <PickupSlotPicker slots={slots} selectedSlotId={null} readOnly />
          </section>
        </div>

        {/* Right: Sticky Single-Batch Order Summary */}
        <aside className="lg:col-span-4 lg:sticky lg:top-24">
          <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-stone-900">Ringkasan Pesanan</h2>
              <ShoppingBag className="w-4 h-4 text-stone-400" />
            </div>

            {!isOrderable ? (
              <p className="text-sm text-stone-600 bg-stone-50 border border-stone-200 rounded-lg p-3.5">
                Batch ini sudah tidak menerima pesanan baru karena kuota terpenuhi atau periode PO telah berakhir.
              </p>
            ) : !isCurrentBatchInCart || cart.items.length === 0 ? (
              <p className="text-sm text-stone-500">
                Tambahkan menu di sebelah kiri untuk memulai pesanan. Keranjang hanya berlaku untuk 1 batch agar jadwal pickup tetap rapi.
              </p>
            ) : (
              <>
                <ul className="divide-y divide-stone-100 text-sm">
                  {cart.items.map((item) => (
                    <li key={item.batchProductId} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-stone-900 truncate">{item.name}</div>
                        <div className="text-xs text-stone-500 font-mono tabular-nums">
                          {item.qty} × {formatRupiah(item.unitPrice)}
                        </div>
                      </div>
                      <div className="font-mono tabular-nums font-bold text-stone-900 shrink-0">
                        {formatRupiah(item.qty * item.unitPrice)}
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="border-t border-stone-200 pt-3 flex items-center justify-between">
                  <span className="text-sm font-semibold text-stone-700">
                    Total ({totalItems} item)
                  </span>
                  <span className="text-lg font-extrabold font-mono tabular-nums text-stone-950">
                    {formatRupiah(totalAmount)}
                  </span>
                </div>

                <Button
                  size="lg"
                  className="w-full"
                  onClick={() => navigate(`/checkout/${batch.id}`)}
                >
                  Lanjut ke Checkout
                </Button>
              </>
            )}
          </div>
        </aside>
      </div>

      {/* Single-batch conflict dialog */}
      <Dialog
        open={Boolean(conflictItem)}
        onClose={() => setConflictItem(null)}
        title="Ganti Batch di Keranjang?"
        description="Satu pesanan hanya boleh berasal dari 1 batch Pre-Order (tidak bisa mencampur batch)."
      >
        <div className="space-y-4">
          <p className="text-sm text-stone-600">
            Keranjang Anda saat ini berisi item dari <strong>{cart.batchName}</strong>. Mengosongkan keranjang lama dan menambahkan{' '}
            <strong>{conflictItem?.name}</strong>?
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConflictItem(null)}>
              Batal
            </Button>
            <Button
              variant="accent"
              onClick={() => {
                if (conflictItem) {
                  replaceBatchAndAdd(
                    { batchId: batch.id, batchName: batch.name, storeName: batch.store_name },
                    conflictItem,
                  );
                }
                setConflictItem(null);
              }}
            >
              Ya, Ganti Batch
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
