import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CalendarClock,
  ClipboardList,
  CreditCard,
  Search,
  Settings,
  ShoppingCart,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import { isDemoAccount } from '../../lib/demo';
import { nextSetupStep, type StoreSetup } from '../../lib/setup';
import type { BatchListItem, OrderSource, OrderStatus } from '../../lib/types';
import {
  cn,
  formatDateTimeWIB,
  formatRupiah,
  getOrderStatusMeta,
} from '../../lib/utils';
import { useAuth } from '../../context/AuthContext';
import { AdminLayout } from '../../components/domain/AdminLayout';
import { QuotaGauge, RevenueByBatch } from '../../components/domain/DashboardCharts';
import { OrderCard } from '../../components/domain/OrderCard';
import { SetupChecklist } from '../../components/domain/SetupChecklist';
import { Button, Dialog, Input, Label, Skeleton, Textarea } from '../../components/ui/primitives';

interface DashboardSummary {
  orders_today: number;
  total_revenue: number;
  quota_used: number;
  quota_total: number;
  pending_payments: number;
  shopping_lists_count: number;
}

interface ActiveShoppingList {
  id: number;
  batch_id: number;
  batch_name: string;
  generated_at: string;
  total_estimated_cost: number;
  deficit_count: number;
}

interface DashboardOrderRow {
  id: number;
  code: string;
  status: OrderStatus;
  has_pending_proof: number;
  payment_mode: 'dp' | 'full';
  total_amount: number;
  paid_amount: number;
  pickup_code: string;
  created_at: string;
  buyer_name: string;
  buyer_phone: string;
  source: OrderSource;
  batch_id: number;
  batch_name: string;
  slot_start: string;
  slot_end: string;
}

interface StoreData {
  id: number;
  name: string;
  city: string;
  description: string;
  whatsapp: string;
  logo_url: string;
  dp_percentage: number;
  bank_info: string;
}

function KpiCard({
  icon: Icon,
  label,
  value,
  note,
  to,
  dark = false,
  warn = false,
  wide = false,
}: {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
  note: string;
  to?: string;
  dark?: boolean;
  warn?: boolean;
  /** Selebar dua kolom di HP */
  wide?: boolean;
}) {
  const className = cn(
    'rounded-xl border p-5 flex flex-col transition-colors',
    wide && 'col-span-2 sm:col-span-1',
    dark ? 'bg-primary border-primary text-white' : 'bg-white border-stone-200 text-stone-950',
    to && 'hover:border-leaf-300',
  );
  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className={cn('text-sm leading-snug', dark ? 'text-leaf-100' : 'text-stone-600')}>{label}</span>
        <span
          className={cn(
            'w-9 h-9 rounded-full flex items-center justify-center shrink-0',
            dark ? 'bg-white/15' : warn ? 'bg-warn/15 text-warn-ink' : 'bg-leaf-100 text-primary',
          )}
        >
          <Icon className="w-4 h-4" aria-hidden="true" />
        </span>
      </div>
      <div className={cn('text-3xl font-bold tabular-nums mt-auto pt-2', warn && 'text-warn-ink')}>{value}</div>
      <div
        className={cn(
          'text-xs mt-1.5 flex items-center gap-1',
          dark ? 'text-leaf-100' : to ? 'text-primary font-semibold' : 'text-stone-500',
        )}
      >
        {note}
        {to && <ArrowRight className="w-3 h-3" aria-hidden="true" />}
      </div>
    </>
  );
  return to ? (
    <Link to={to} className={className}>
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  );
}

export function AdminDashboardPage() {
  const { user, refreshUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [setup, setSetup] = useState<StoreSetup | null>(null);
  const [activeSL, setActiveSL] = useState<ActiveShoppingList | null>(null);
  const [orders, setOrders] = useState<DashboardOrderRow[]>([]);
  const [batches, setBatches] = useState<BatchListItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [storeForm, setStoreForm] = useState<StoreData | null>(null);
  const [savingStore, setSavingStore] = useState(false);
  const profileLocked = isDemoAccount(user?.email);

  const loadDashboard = useCallback(async () => {
    try {
      const [res, batchRes] = await Promise.all([
        apiFetch<{
          summary: DashboardSummary;
          activeShoppingList: ActiveShoppingList | null;
          orders: DashboardOrderRow[];
          setup: StoreSetup;
        }>('/api/admin/dashboard'),
        apiFetch<{ batches: BatchListItem[] }>('/api/admin/batches'),
      ]);
      setSummary(res.summary);
      setActiveSL(res.activeShoppingList);
      setOrders(res.orders);
      setSetup(res.setup);
      setBatches(batchRes.batches);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memuat ringkasan.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'admin') {
      void loadDashboard();
    }
  }, [user, loadDashboard]);

  const openStoreSettings = async () => {
    try {
      const res = await apiFetch<{ store: StoreData }>('/api/admin/store');
      setStoreForm(res.store);
      setStoreModalOpen(true);
    } catch {
      toast.error('Gagal memuat data toko.');
    }
  };

  // Tautan ?profil=1 langsung membuka pengaturan toko, misalnya untuk mengisi rekening
  const profileRequested = searchParams.has('profil');
  useEffect(() => {
    if (user?.role !== 'admin' || !profileRequested) return;
    setSearchParams({}, { replace: true });
    void openStoreSettings();
  }, [user, profileRequested]);

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeForm) return;
    setSavingStore(true);
    try {
      await apiFetch('/api/admin/store', {
        method: 'PUT',
        body: JSON.stringify({
          name: storeForm.name,
          city: storeForm.city,
          description: storeForm.description,
          whatsapp: storeForm.whatsapp,
          logoUrl: storeForm.logo_url,
          dpPercentage: Number(storeForm.dp_percentage),
          bankInfo: storeForm.bank_info,
        }),
      });
      toast.success('Profil toko berhasil diperbarui.');
      setStoreModalOpen(false);
      await refreshUser();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menyimpan profil toko.');
    } finally {
      setSavingStore(false);
    }
  };

  const filteredOrders = orders.filter((o) => {
    const matchStatus = statusFilter === 'all' || o.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchQ =
      !q ||
      o.code.toLowerCase().includes(q) ||
      o.buyer_name.toLowerCase().includes(q) ||
      o.pickup_code.toLowerCase().includes(q) ||
      o.batch_name.toLowerCase().includes(q);
    return matchStatus && matchQ;
  });

  return (
    <AdminLayout
      title="Ringkasan"
      subtitle="Pantau jadwal PO, verifikasi pembayaran, dan kebutuhan belanja bahan baku."
      action={
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void openStoreSettings()}>
            <Settings className="w-4 h-4" />
            Profil Toko
          </Button>
          <Link
            to="/admin/batches"
            className="inline-flex items-center h-9 px-3.5 rounded-full bg-primary text-white text-xs font-semibold hover:bg-primary-hover"
          >
            Kelola PO
          </Link>
        </div>
      }
    >
      {loading || !summary ? (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32 rounded-xl" />
          ))}
        </div>
      ) : (
        <>
          {/* Dapur mode coba sudah punya panduannya sendiri */}
          {setup && nextSetupStep(setup) && !user?.isTrial && (
            <section className="bg-white border border-leaf-200 rounded-xl p-5" aria-labelledby="setup-title">
              <h2 id="setup-title" className="text-base font-bold text-stone-900 mb-4">
                Siapkan toko Anda sebelum menerima pesanan
              </h2>
              <SetupChecklist setup={setup} />
            </section>
          )}

          {/* Ringkasan angka */}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard
              dark
              wide
              icon={Wallet}
              label="Total Pembayaran Masuk"
              value={formatRupiah(summary.total_revenue)}
              note="DP dan pelunasan terverifikasi"
            />
            <KpiCard
              icon={ClipboardList}
              label="Pesanan Masuk Hari Ini"
              value={summary.orders_today}
              note="Tidak termasuk yang dibatalkan"
            />
            <KpiCard
              icon={CalendarClock}
              label="PO Sedang Buka"
              value={batches.filter((b) => b.status === 'open').length}
              note="Lihat jadwal PO"
              to="/admin/batches"
            />
            <KpiCard
              wide
              icon={CreditCard}
              label="Menunggu Verifikasi Bayar"
              value={summary.pending_payments}
              note="Buka antrean verifikasi"
              to="/admin/payments"
              warn={summary.pending_payments > 0}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2 grid grid-cols-1 min-w-0">
              <RevenueByBatch batches={batches} />
            </div>
            <QuotaGauge used={summary.quota_used} total={summary.quota_total} />
          </div>

          {/* Active Shopping List Banner */}
          {activeSL && (
            <div className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-warn/15 text-warn-ink flex items-center justify-center shrink-0">
                  <ShoppingCart className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs text-stone-500">
                    Daftar Belanja Terakhir · {formatDateTimeWIB(activeSL.generated_at)}
                  </div>
                  <div className="text-sm font-bold text-stone-900 mt-0.5">
                    {activeSL.batch_name} — {activeSL.deficit_count} bahan kurang stok (estimasi{' '}
                    <span className="font-mono tabular-nums text-warn-ink">
                      {formatRupiah(activeSL.total_estimated_cost)}
                    </span>
                    )
                  </div>
                </div>
              </div>
              <Link
                to={`/admin/batches/${activeSL.batch_id}/shopping-list`}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-primary text-white text-xs font-semibold hover:bg-primary-hover whitespace-nowrap shrink-0"
              >
                Lihat Daftar Belanja
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}

          {/* Orders Table with Search & Status Filter */}
          <section className="bg-white border border-stone-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-stone-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <h2 className="text-base font-bold text-stone-900">Semua Pesanan Masuk</h2>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Cari nama atau kode..."
                    aria-label="Cari pesanan"
                    className="pl-9 sm:w-60 h-9"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label="Filter status pesanan"
                  className="h-9 px-3 text-xs font-semibold bg-white border border-stone-300 rounded-lg text-stone-800"
                >
                  <option value="all">Semua Status</option>
                  <option value="pending_payment">Menunggu Pembayaran</option>
                  <option value="dp_paid">DP Terverifikasi</option>
                  <option value="paid">Lunas</option>
                  <option value="ready">Siap Diambil</option>
                  <option value="picked_up">Sudah Diambil</option>
                  <option value="cancelled">Dibatalkan</option>
                </select>
              </div>
            </div>

            <ul className="md:hidden divide-y divide-stone-100">
              {filteredOrders.length === 0 && (
                <li className="py-8 px-4 text-center text-xs text-stone-500">
                  Tidak ada pesanan yang cocok dengan filter.
                </li>
              )}
              {filteredOrders.map((ord) => (
                <OrderCard
                  key={ord.id}
                  order={ord}
                  info={
                    <Link to={`/admin/batches/${ord.batch_id}`} className="hover:text-primary">
                      {ord.batch_name}
                    </Link>
                  }
                  actions={
                    <Link
                      to={`/orders/${ord.id}`}
                      className="inline-flex items-center h-9 px-3.5 rounded-full border border-stone-300 bg-white text-xs font-semibold text-stone-800 hover:bg-stone-50"
                    >
                      Detail
                    </Link>
                  }
                />
              ))}
            </ul>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 text-left text-xs font-semibold text-stone-600">
                    <th className="py-3 px-4">Kode &amp; Pembeli</th>
                    <th className="py-3 px-4">PO</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Terbayar / Total</th>
                    <th className="py-3 px-4">Kode Ambil</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-stone-500">
                        Tidak ada pesanan yang cocok dengan filter.
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((ord) => {
                      const meta = getOrderStatusMeta(ord.status, Boolean(ord.has_pending_proof));
                      return (
                        <tr key={ord.id} className="hover:bg-stone-50">
                          <td className="py-3 px-4">
                            <div className="font-mono font-bold text-xs text-stone-900 whitespace-nowrap">{ord.code}</div>
                            <div className="text-xs text-stone-600">
                              {ord.buyer_name}
                              {ord.source === 'whatsapp' && (
                                <span className="ml-1.5 font-semibold text-emerald-700">· WhatsApp</span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-stone-700 max-w-[200px] truncate">
                            <Link to={`/admin/batches/${ord.batch_id}`} className="hover:text-primary">
                              {ord.batch_name}
                            </Link>
                          </td>
                          <td className="py-3 px-4">
                            <span className={`status-pill ${meta.textClass}`}>{meta.label}</span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                            <div className="font-bold text-stone-900">{formatRupiah(ord.paid_amount)}</div>
                            <div className="text-stone-400">dari {formatRupiah(ord.total_amount)}</div>
                          </td>
                          <td className="py-3 px-4 font-mono font-bold text-xs text-stone-800">
                            {ord.pickup_code}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <Link
                              to={`/orders/${ord.id}`}
                              className="text-xs font-semibold text-primary hover:underline whitespace-nowrap"
                            >
                              Detail
                            </Link>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* Store Settings Dialog */}
      <Dialog
        open={storeModalOpen}
        persistent
        onClose={() => setStoreModalOpen(false)}
        title="Pengaturan Profil Toko UMKM"
        description="Informasi rekening dan persentase DP akan tampil saat pembeli checkout."
      >
        {storeForm && (
          <form onSubmit={handleSaveStore} className="space-y-4">
            {profileLocked && (
              <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
                Profil toko contoh tidak bisa diubah. Daftarkan toko sendiri untuk mengisinya.
              </p>
            )}
            <fieldset disabled={profileLocked} className="min-w-0 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="st-name">Nama Toko</Label>
                  <Input
                    id="st-name"
                    required
                    value={storeForm.name}
                    onChange={(e) => setStoreForm({ ...storeForm, name: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="st-city">Kota</Label>
                  <Input
                    id="st-city"
                    required
                    value={storeForm.city}
                    onChange={(e) => setStoreForm({ ...storeForm, city: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="st-wa">Nomor WhatsApp</Label>
                  <Input
                    id="st-wa"
                    required
                    value={storeForm.whatsapp}
                    onChange={(e) => setStoreForm({ ...storeForm, whatsapp: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="st-dp">Minimal DP (%)</Label>
                  <Input
                    id="st-dp"
                    type="number"
                    min={10}
                    max={90}
                    required
                    value={storeForm.dp_percentage}
                    onChange={(e) =>
                      setStoreForm({ ...storeForm, dp_percentage: Number(e.target.value) })
                    }
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="st-bank">Informasi Rekening Transfer</Label>
                <Input
                  id="st-bank"
                  required
                  placeholder="Contoh: BCA 1234567890 a.n. Ibu Dewi"
                  value={storeForm.bank_info}
                  onChange={(e) => setStoreForm({ ...storeForm, bank_info: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="st-desc">Deskripsi Toko</Label>
                <Textarea
                  id="st-desc"
                  value={storeForm.description}
                  onChange={(e) => setStoreForm({ ...storeForm, description: e.target.value })}
                />
              </div>
            </fieldset>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setStoreModalOpen(false)}>
                {profileLocked ? 'Tutup' : 'Batal'}
              </Button>
              {!profileLocked && (
                <Button type="submit" disabled={savingStore}>
                  {savingStore ? 'Menyimpan...' : 'Simpan Profil'}
                </Button>
              )}
            </div>
          </form>
        )}
      </Dialog>
    </AdminLayout>
  );
}
