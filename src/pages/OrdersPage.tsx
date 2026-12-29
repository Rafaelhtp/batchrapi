import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, QrCode, Upload } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { OrderDetail } from '../lib/types';
import {
  formatDateTimeWIB,
  formatDateWIB,
  formatRupiah,
  formatTimeWIB,
  getOrderStatusMeta,
} from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { PickupCodeModal } from '../components/domain/PickupCodeModal';
import { Button, EmptyState, Skeleton } from '../components/ui/primitives';

export function OrdersPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'all' | 'unpaid' | 'ready'>('all');
  const [modalOrder, setModalOrder] = useState<OrderDetail | null>(null);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    apiFetch<{ orders: OrderDetail[] }>('/api/orders')
      .then((res) => setOrders(res.orders))
      .finally(() => setLoading(false));
  }, [user]);

  if (!user) {
    return (
      <div className="max-w-lg mx-auto px-4 py-14">
        <EmptyState
          title="Masuk untuk melihat Pesanan & Tagihan"
          description="Pantau status verifikasi DP, sisa pelunasan, dan kode pickup pesanan Anda di satu tempat."
          action={<Button onClick={() => navigate('/login?next=/orders')}>Masuk ke Akun</Button>}
        />
      </div>
    );
  }

  const totalOutstanding = orders
    .filter((o) => o.status === 'pending_payment' || o.status === 'dp_paid')
    .reduce((sum, o) => sum + Math.max(0, o.total_amount - o.paid_amount), 0);

  const filtered = orders.filter((o) => {
    if (tab === 'unpaid') return o.status === 'pending_payment' || o.status === 'dp_paid';
    if (tab === 'ready') return o.status === 'paid' || o.status === 'ready';
    return true;
  });

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-stone-950">Pesanan &amp; Tagihan Saya</h1>
          <p className="text-sm text-stone-500 mt-1">
            Kelola bukti pembayaran DP, pelunasan, dan jadwal pengambilan Pre-Order Anda.
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl px-4 py-3 text-right shrink-0">
          <div className="text-xs text-stone-500">Total Sisa Tagihan Aktif</div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-warn-ink">
            {formatRupiah(totalOutstanding)}
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="inline-flex max-w-full overflow-x-auto items-center gap-1 p-1 bg-white rounded-full border border-stone-200">
        {(
          [
            { id: 'all', label: `Semua (${orders.length})` },
            {
              id: 'unpaid',
              label: `Tagihan (${orders.filter((o) => o.status === 'pending_payment' || o.status === 'dp_paid').length})`,
            },
            {
              id: 'ready',
              label: `Siap Ambil (${orders.filter((o) => o.status === 'paid' || o.status === 'ready').length})`,
            },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap ${
              tab === item.id ? 'bg-primary text-white' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-36 w-full" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Belum ada pesanan pada tab ini"
          description="Jelajahi batch Open PO kuliner rumahan yang sedang buka untuk membuat pesanan baru."
          action={<Button onClick={() => navigate('/')}>Jelajahi Open PO</Button>}
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((order) => {
            const remaining = Math.max(0, order.total_amount - order.paid_amount);
            const hasPendingPayment = order.payments?.some((p) => p.status === 'pending') ?? false;
            const statusMeta = getOrderStatusMeta(order.status, hasPendingPayment);

            return (
              <article
                key={order.id}
                className="bg-white border border-stone-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-stone-100">
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-stone-500">
                    <span className="font-mono font-bold text-stone-900">{order.code}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-stone-700">{order.store_name}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`status-pill ${statusMeta.textClass}`}>{statusMeta.label}</span>
                  </div>
                  <div className="text-xs text-stone-500 font-mono tabular-nums">
                    Ambil: {formatDateWIB(order.slot_start)} ({formatTimeWIB(order.slot_start).replace(' WIB', '')}–{formatTimeWIB(order.slot_end)})
                  </div>
                </div>

                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-stone-900">{order.batch_name}</div>
                    <div className="text-xs text-stone-600">
                      {order.items?.map((i) => `${i.qty}× ${i.product_name}`).join(', ')}
                    </div>
                    {order.status === 'pending_payment' && order.payment_due_at && !hasPendingPayment && (
                      <div className="text-xs text-amber-700 font-medium">
                        Bayar sebelum {formatDateTimeWIB(order.payment_due_at)} agar pesanan tidak batal otomatis.
                      </div>
                    )}
                    {order.status !== 'cancelled' && remaining > 0 && order.pickup_start && (
                      <div className="text-xs text-warn-ink font-medium">
                        Sisa tagihan {formatRupiah(remaining)} · Batas pelunasan sebelum{' '}
                        {formatDateTimeWIB(order.pickup_start)}
                      </div>
                    )}
                    {hasPendingPayment && (
                      <div className="text-xs text-amber-700">
                        Bukti transfer sedang menunggu verifikasi admin.
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="text-right mr-2">
                      <div className="text-[11px] text-stone-500">Total / Terbayar</div>
                      <div className="text-sm font-bold font-mono tabular-nums text-stone-950">
                        {formatRupiah(order.total_amount)}{' '}
                        <span className="text-xs font-normal text-stone-500">
                          ({formatRupiah(order.paid_amount)})
                        </span>
                      </div>
                    </div>

                    {(order.status === 'pending_payment' || order.status === 'dp_paid') && !hasPendingPayment && (
                      <Link
                        to={`/orders/${order.id}`}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-sun text-stone-950 text-xs font-semibold hover:bg-sun-hover"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {order.status === 'dp_paid' ? 'Bayar Pelunasan' : 'Upload Bukti'}
                      </Link>
                    )}

                    {(order.status === 'paid' || order.status === 'ready') && (
                      <Button size="sm" variant="secondary" onClick={() => setModalOrder(order)}>
                        <QrCode className="w-3.5 h-3.5" />
                        Kode Pickup
                      </Button>
                    )}

                    <Link
                      to={`/orders/${order.id}`}
                      className="inline-flex items-center gap-1 h-9 px-3 rounded-full border border-stone-300 bg-white text-xs font-semibold text-stone-700 hover:bg-stone-50"
                    >
                      Detail
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {modalOrder && (
        <PickupCodeModal
          open={Boolean(modalOrder)}
          onClose={() => setModalOrder(null)}
          orderCode={modalOrder.code}
          pickupCode={modalOrder.pickup_code}
          storeName={modalOrder.store_name ?? 'UMKM'}
          storeWhatsapp={modalOrder.store_whatsapp}
          slotStart={modalOrder.slot_start}
          slotEnd={modalOrder.slot_end}
        />
      )}
    </div>
  );
}
