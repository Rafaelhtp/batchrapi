import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Calculator, MessageCircle, Pencil, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import type { BatchBreakEven, BatchListItem, BatchProductItem, BatchStatus, OrderSource, OrderStatus, PickupSlot } from '../../lib/types';
import {
  BATCH_STATUS_META,
  formatDateTimeWIB,
  formatDateWIB,
  formatRupiah,
  formatTimeWIB,
  getOrderStatusMeta,
} from '../../lib/utils';
import { AdminLayout } from '../../components/domain/AdminLayout';
import { BreakEvenCard } from '../../components/domain/BreakEvenCard';
import { EditBatchDialog } from '../../components/domain/EditBatchDialog';
import { OrderCard } from '../../components/domain/OrderCard';
import { QuotaBar } from '../../components/domain/QuotaBar';
import { WhatsAppOrderDialog } from '../../components/domain/WhatsAppOrderDialog';
import { Button, Dialog, Skeleton } from '../../components/ui/primitives';

interface BatchOrderRow {
  id: number;
  code: string;
  status: OrderStatus;
  has_pending_proof: number;
  total_amount: number;
  paid_amount: number;
  pickup_code: string;
  buyer_name: string;
  buyer_phone: string;
  source: OrderSource;
  payment_due_at: string | null;
  slot_start: string;
  slot_end: string;
}

/** Penjelasan sebelum status PO diubah, termasuk akibatnya pada stok dan laba. */
function getStatusConfirm(from: BatchStatus, to: BatchStatus): { title: string; detail: string; action: string } {
  const stockTaken = from === 'production' || from === 'done';
  const stockReturned = stockTaken ? ' Stok bahan yang sudah dipotong akan dikembalikan.' : '';
  if (to === 'open') {
    return {
      title: 'Buka PO ini lagi?',
      detail: `Pembeli bisa memesan lagi selama kuota masih ada dan waktu tutupnya belum lewat.${stockReturned}`,
      action: 'Ya, Buka PO',
    };
  }
  if (to === 'closed') {
    return stockTaken
      ? {
          title: 'Kembalikan ke PO Ditutup?',
          detail: `Pakai ini kalau produksinya batal atau statusnya salah tekan.${stockReturned}`,
          action: 'Ya, Kembalikan',
        }
      : {
          title: 'Tutup PO sekarang?',
          detail: 'Pembeli tidak bisa memesan lagi. Setelah ditutup, Anda bisa membuat daftar belanja.',
          action: 'Ya, Tutup PO',
        };
  }
  if (to === 'production') {
    return {
      title: 'Mulai produksi?',
      detail: stockTaken
        ? 'PO kembali ditandai sedang dibuat. Labanya dihitung lagi dengan harga bahan terbaru.'
        : 'Stok bahan langsung dikurangi sesuai resep, dan pembeli tidak bisa memesan lagi.',
      action: 'Ya, Mulai Produksi',
    };
  }
  return {
    title: 'Tandai PO selesai?',
    detail: `Labanya dikunci dan tidak berubah lagi walau harga bahan naik.${
      stockTaken ? '' : ' Stok bahan dikurangi sesuai resep.'
    }`,
    action: 'Ya, Selesai',
  };
}

/** Pesanan yang belum beres saat PO hendak diselesaikan, atau null jika semuanya sudah lunas dan diambil. */
function describeUnfinished(orders: BatchOrderRow[]): string | null {
  const active = orders.filter((o) => o.status !== 'cancelled');
  const unpaid = active.filter((o) => o.paid_amount < o.total_amount);
  const debt = unpaid.reduce((sum, o) => sum + o.total_amount - o.paid_amount, 0);
  const waiting = active.filter((o) => o.status !== 'picked_up').length;
  if (waiting === 0 && unpaid.length === 0) return null;
  const parts = [
    unpaid.length > 0 && `${unpaid.length} pesanan belum lunas (sisa ${formatRupiah(debt)})`,
    waiting > 0 && `${waiting} pesanan belum diambil`,
  ].filter(Boolean);
  return `Masih ada ${parts.join(' dan ')}.`;
}

export function AdminBatchDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { key: visitKey, hash } = useLocation();

  const [batch, setBatch] = useState<BatchListItem | null>(null);
  const [products, setProducts] = useState<BatchProductItem[]>([]);
  const [slots, setSlots] = useState<PickupSlot[]>([]);
  const [orders, setOrders] = useState<BatchOrderRow[]>([]);
  const [latestSL, setLatestSL] = useState<{ id: number; total_estimated_cost: number; generated_at: string } | null>(null);
  const [breakEven, setBreakEven] = useState<BatchBreakEven | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'orders' | 'slots' | 'products'>('orders');
  const [generating, setGenerating] = useState(false);
  const [waOrderOpen, setWaOrderOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<BatchStatus | null>(null);
  const [cancelTarget, setCancelTarget] = useState<BatchOrderRow | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiFetch<{
        batch: BatchListItem;
        products: BatchProductItem[];
        pickupSlots: PickupSlot[];
        orders: BatchOrderRow[];
        latestShoppingList: { id: number; total_estimated_cost: number; generated_at: string } | null;
        breakEven: BatchBreakEven;
      }>(`/api/admin/batches/${id}`);
      setBatch(res.batch);
      setProducts(res.products);
      setSlots(res.pickupSlots);
      setOrders(res.orders);
      setLatestSL(res.latestShoppingList);
      setBreakEven(res.breakEven);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memuat detail PO.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  // visitKey: muat ulang juga saat tautan ke halaman ini diklik lagi
  useEffect(() => {
    void loadDetail();
  }, [loadDetail, visitKey]);

  // Tautan #laba dan #pesanan dari panduan mode coba; bagiannya baru ada setelah data dimuat
  const loaded = batch !== null;
  useEffect(() => {
    if (loaded && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [hash, visitKey, loaded]);

  const handleStatusChange = async (newStatus: BatchStatus) => {
    if (!batch) return;
    try {
      await apiFetch(`/api/admin/batches/${batch.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus }),
      });
      toast.success(`Status PO diubah ke ${BATCH_STATUS_META[newStatus].label}.`);
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal mengubah status PO.');
    }
  };

  const handleGenerateShoppingList = async () => {
    if (!batch) return;
    setGenerating(true);
    try {
      await apiFetch(`/api/admin/batches/${batch.id}/shopping-list`, { method: 'POST' });
      toast.success('Daftar belanja berhasil dibuat!');
      navigate(`/admin/batches/${batch.id}/shopping-list`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal membuat daftar belanja.');
    } finally {
      setGenerating(false);
    }
  };

  const handleMarkOrderReady = async (order: BatchOrderRow) => {
    try {
      await apiFetch(`/api/admin/orders/${order.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'ready' }),
      });
      toast.success(
        order.source === 'whatsapp'
          ? 'Pesanan ditandai Siap Diambil. Kabari pembeli lewat WhatsApp dari halaman Detail.'
          : 'Pesanan ditandai Siap Diambil dan notifikasi dikirim ke pembeli.',
      );
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memperbarui status pesanan.');
    }
  };

  const handleCancelOrder = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await apiFetch(`/api/admin/orders/${cancelTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'cancelled' }),
      });
      toast.success(
        cancelTarget.source === 'whatsapp'
          ? 'Pesanan dibatalkan. Kabari pembeli lewat WhatsApp dari halaman Detail.'
          : 'Pesanan dibatalkan dan pembeli sudah diberi tahu.',
      );
      setCancelTarget(null);
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal membatalkan pesanan.');
    } finally {
      setCancelling(false);
    }
  };

  if (loading || !batch) {
    return (
      <AdminLayout title="Detail PO">
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-64 w-full" />
      </AdminLayout>
    );
  }

  const statusConfirm = pendingStatus && getStatusConfirm(batch.status, pendingStatus);
  const unfinished = pendingStatus === 'done' ? describeUnfinished(orders) : null;
  const canGenerateBoM = batch.status === 'closed' || batch.status === 'production';

  return (
    <AdminLayout
      title={batch.name}
      subtitle={`Tutup PO: ${formatDateTimeWIB(batch.close_at)} · Ambil: ${formatDateWIB(batch.pickup_start)}`}
      action={
        <div className="flex flex-wrap items-center gap-2">
          {(batch.status === 'open' || batch.status === 'closed') && (
            <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil className="w-3.5 h-3.5" />
              Ubah PO
            </Button>
          )}
          {latestSL && (
            <Link
              to={`/admin/batches/${batch.id}/shopping-list`}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-stone-300 bg-white text-xs font-semibold text-stone-800 hover:bg-stone-50"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              Lihat Daftar Belanja
            </Link>
          )}
          <Button
            size="sm"
            variant="accent"
            disabled={!canGenerateBoM || generating}
            title={
              canGenerateBoM
                ? 'Hitung kebutuhan belanja bahan baku otomatis'
                : 'Tutup PO terlebih dahulu untuk membuat daftar belanja'
            }
            onClick={() => void handleGenerateShoppingList()}
          >
            <Calculator className="w-4 h-4" />
            {generating ? 'Menghitung...' : 'Buat Daftar Belanja'}
          </Button>
        </div>
      }
    >
      <Link
        to="/admin/batches"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-900"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Kembali ke Jadwal PO
      </Link>

      {/* Status & Quota Control Bar */}
      <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs text-stone-500">Status PO</div>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {(['open', 'closed', 'production', 'done'] as BatchStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  aria-pressed={batch.status === st}
                  onClick={() => batch.status !== st && setPendingStatus(st)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                    batch.status === st
                      ? 'bg-stone-900 text-white border-stone-900'
                      : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
                  }`}
                >
                  {BATCH_STATUS_META[st].label}
                </button>
              ))}
            </div>
          </div>

          {!canGenerateBoM && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 max-w-sm">
              Ubah status ke <strong>PO Ditutup</strong> untuk membuat daftar belanja.
            </p>
          )}
        </div>

        <QuotaBar booked={batch.booked_quota} max={batch.max_quota} />
      </section>

      {breakEven && (
        <BreakEvenCard
          batchId={batch.id}
          data={breakEven}
          locked={batch.status === 'done'}
          onChange={setBreakEven}
        />
      )}

      {/* Tabs */}
      <div id="pesanan" className="scroll-mt-20 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex max-w-full overflow-x-auto items-center gap-1 p-1 bg-white rounded-full border border-stone-200">
          {(
            [
              { id: 'orders', label: `Pesanan (${orders.length})` },
              { id: 'slots', label: `Jam Ambil (${slots.length})` },
              { id: 'products', label: `Produk & Kuota (${products.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap ${
                tab === t.id ? 'bg-primary text-white' : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <Button
          size="sm"
          disabled={batch.status !== 'open'}
          title={batch.status === 'open' ? undefined : 'PO sudah ditutup dan tidak menerima pesanan baru'}
          onClick={() => setWaOrderOpen(true)}
        >
          <MessageCircle className="w-4 h-4" />
          Input Pesanan WhatsApp
        </Button>
      </div>

      <EditBatchDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={loadDetail}
        batch={batch}
        products={products}
      />

      <WhatsAppOrderDialog
        open={waOrderOpen}
        onClose={() => setWaOrderOpen(false)}
        onCreated={loadDetail}
        batch={batch}
        products={products}
        slots={slots}
      />

      <Dialog
        open={pendingStatus !== null}
        onClose={() => setPendingStatus(null)}
        title={statusConfirm?.title ?? ''}
      >
        <p className="text-sm text-stone-700">{statusConfirm?.detail}</p>
        {unfinished && (
          <p className="mt-3 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">{unfinished}</p>
        )}
        <div className="flex justify-end gap-2 pt-5">
          <Button variant="outline" onClick={() => setPendingStatus(null)}>
            Batal
          </Button>
          <Button
            onClick={() => {
              if (pendingStatus) void handleStatusChange(pendingStatus);
              setPendingStatus(null);
            }}
          >
            {unfinished ? 'Tetap Selesaikan' : statusConfirm?.action}
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={cancelTarget !== null}
        onClose={() => setCancelTarget(null)}
        title={`Batalkan pesanan ${cancelTarget?.buyer_name ?? ''}?`}
      >
        {cancelTarget && (
          <>
            <p className="text-sm text-stone-700">
              Kuota dan jam ambilnya dikembalikan. Pesanan {cancelTarget.code} tidak bisa diaktifkan lagi.
            </p>
            {(cancelTarget.paid_amount > 0 || Boolean(cancelTarget.has_pending_proof)) && (
              <p className="mt-3 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
                {cancelTarget.paid_amount > 0
                  ? `Pembeli sudah membayar ${formatRupiah(cancelTarget.paid_amount)}. Kembalikan uangnya langsung ke pembeli.`
                  : 'Ada bukti transfer yang belum dicek. Kalau uangnya sudah masuk, kembalikan langsung ke pembeli.'}
              </p>
            )}
          </>
        )}
        <div className="flex justify-end gap-2 pt-5">
          <Button variant="outline" disabled={cancelling} onClick={() => setCancelTarget(null)}>
            Tidak Jadi
          </Button>
          <Button variant="danger" disabled={cancelling} onClick={() => void handleCancelOrder()}>
            {cancelling ? 'Membatalkan...' : 'Ya, Batalkan'}
          </Button>
        </div>
      </Dialog>

      {tab === 'orders' && (
        <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
          <ul className="md:hidden divide-y divide-stone-100">
            {orders.length === 0 && (
              <li className="py-8 px-4 text-center text-xs text-stone-500">Belum ada pesanan masuk di PO ini.</li>
            )}
            {orders.map((ord) => (
              <OrderCard
                key={ord.id}
                order={ord}
                info={
                  <>
                    Ambil {formatDateWIB(ord.slot_start)}, {formatTimeWIB(ord.slot_start).replace(' WIB', '')}–
                    {formatTimeWIB(ord.slot_end)}
                    {ord.status === 'pending_payment' && ord.payment_due_at && !ord.has_pending_proof && (
                      <div className="mt-0.5">Batas bayar {formatDateTimeWIB(ord.payment_due_at)}</div>
                    )}
                  </>
                }
                actions={
                  <>
                    {ord.status === 'paid' && (
                      <Button size="sm" onClick={() => void handleMarkOrderReady(ord)}>
                        Tandai Siap
                      </Button>
                    )}
                    <Link
                      to={`/orders/${ord.id}`}
                      className="inline-flex items-center h-9 px-3.5 rounded-full border border-stone-300 bg-white text-xs font-semibold text-stone-800 hover:bg-stone-50"
                    >
                      Detail
                    </Link>
                    {ord.status !== 'cancelled' && ord.status !== 'picked_up' && (
                      <button
                        type="button"
                        onClick={() => setCancelTarget(ord)}
                        aria-label={`Batalkan pesanan ${ord.code}`}
                        className="ml-auto h-9 px-2 text-xs font-semibold text-red-700 hover:underline"
                      >
                        Batalkan
                      </button>
                    )}
                  </>
                }
              />
            ))}
          </ul>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-left text-xs font-semibold text-stone-600">
                  <th className="py-3 px-4">Pesanan</th>
                  <th className="py-3 px-4">Pembeli</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Terbayar / Total</th>
                  <th className="py-3 px-4">Kode Ambil</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-stone-500">
                      Belum ada pesanan masuk di PO ini.
                    </td>
                  </tr>
                ) : (
                  orders.map((ord) => {
                    const meta = getOrderStatusMeta(ord.status, Boolean(ord.has_pending_proof));
                    return (
                      <tr key={ord.id} className="hover:bg-stone-50">
                        <td className="py-3 px-4 font-mono text-xs font-bold text-stone-900">
                          {ord.code}
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-xs font-semibold text-stone-900">
                            {ord.buyer_name}
                            {ord.source === 'whatsapp' && (
                              <span className="ml-1.5 font-semibold text-emerald-700">· WhatsApp</span>
                            )}
                          </div>
                          <div className="text-[11px] text-stone-500 font-mono">
                            {formatTimeWIB(ord.slot_start).replace(' WIB', '')}–{formatTimeWIB(ord.slot_end)}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`status-pill ${meta.textClass}`}>{meta.label}</span>
                          {ord.status === 'pending_payment' && ord.payment_due_at && !ord.has_pending_proof && (
                            <div className="text-[11px] text-stone-500 whitespace-nowrap">
                              Batas {formatDateTimeWIB(ord.payment_due_at)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                          <strong>{formatRupiah(ord.paid_amount)}</strong> / {formatRupiah(ord.total_amount)}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs font-bold text-stone-800">
                          {ord.pickup_code}
                        </td>
                        <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                          {ord.status === 'paid' && (
                            <Button size="sm" variant="outline" onClick={() => void handleMarkOrderReady(ord)}>
                              Tandai Siap
                            </Button>
                          )}
                          <Link
                            to={`/orders/${ord.id}`}
                            className="text-xs font-semibold text-primary hover:underline"
                          >
                            Detail
                          </Link>
                          {ord.status !== 'cancelled' && ord.status !== 'picked_up' && (
                            <button
                              type="button"
                              onClick={() => setCancelTarget(ord)}
                              aria-label={`Batalkan pesanan ${ord.code}`}
                              className="text-xs font-semibold text-red-700 hover:underline"
                            >
                              Batalkan
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'slots' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {slots.map((slot) => (
            <div key={slot.id} className="bg-white border border-stone-200 rounded-xl p-4 space-y-2">
              <div className="text-xs text-stone-500">{formatDateWIB(slot.start_time)}</div>
              <div className="text-base font-bold font-mono tabular-nums text-stone-900">
                {formatTimeWIB(slot.start_time).replace(' WIB', '')} – {formatTimeWIB(slot.end_time)}
              </div>
              <QuotaBar
                booked={slot.booked_count}
                max={slot.capacity}
                label="Kapasitas"
                compact
              />
            </div>
          ))}
        </div>
      )}

      {tab === 'products' && (
        <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-left text-xs font-semibold text-stone-600">
                  <th className="py-3 px-4">Produk</th>
                  <th className="py-3 px-4 text-right">Harga</th>
                  <th className="py-3 px-4 text-right">Terpesan / Kuota</th>
                  <th className="py-3 px-4">Resep</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-semibold text-stone-900">{p.name}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatRupiah(p.effective_price)} / {p.unit}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {p.booked_qty} / {p.quota}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {p.has_recipe ? (
                        <span className="text-emerald-700 font-semibold">Resep tersedia</span>
                      ) : (
                        <Link to="/admin/products" className="text-amber-700 font-semibold underline">
                          Belum ada resep
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
