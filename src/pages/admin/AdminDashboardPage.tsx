import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Search, Settings, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import type { OrderSource, OrderStatus } from '../../lib/types';
import {
  formatDateTimeWIB,
  formatRupiah,
  ORDER_STATUS_META,
} from '../../lib/utils';
import { useAuth } from '../../context/AuthContext';
import { AdminLayout } from '../../components/domain/AdminLayout';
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

export function AdminDashboardPage() {
  const { user, refreshUser } = useAuth();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [activeSL, setActiveSL] = useState<ActiveShoppingList | null>(null);
  const [orders, setOrders] = useState<DashboardOrderRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [storeForm, setStoreForm] = useState<StoreData | null>(null);
  const [savingStore, setSavingStore] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await apiFetch<{
        summary: DashboardSummary;
        activeShoppingList: ActiveShoppingList | null;
        orders: DashboardOrderRow[];
      }>('/api/admin/dashboard');
      setSummary(res.summary);
      setActiveSL(res.activeShoppingList);
      setOrders(res.orders);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memuat dashboard.');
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
      title="Dashboard Operasional UMKM"
      subtitle="Pantau jadwal PO, verifikasi pembayaran, dan kebutuhan belanja bahan baku."
      action={
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void openStoreSettings()}>
            <Settings className="w-4 h-4" />
            Profil Toko
          </Button>
          <Link
            to="/admin/batches"
            className="inline-flex items-center h-9 px-3.5 rounded-lg bg-[#0EA5E9] text-white text-xs font-semibold hover:bg-[#0284C7]"
          >
            Kelola PO
          </Link>
        </div>
      }
    >
      {loading || !summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-stone-200 rounded-xl p-4">
              <div className="text-xs text-stone-500">Order Masuk Hari Ini</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-stone-950 mt-1">
                {summary.orders_today}
              </div>
              <div className="text-[11px] text-stone-400 mt-1">Pesanan aktif terbaru</div>
            </div>

            <div className="bg-white border border-stone-200 rounded-xl p-4">
              <div className="text-xs text-stone-500">Total Pembayaran Masuk</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1">
                {formatRupiah(summary.total_revenue)}
              </div>
              <div className="text-[11px] text-stone-400 mt-1">Akumulasi DP &amp; pelunasan terverifikasi</div>
            </div>

            <div className="bg-white border border-stone-200 rounded-xl p-4">
              <div className="text-xs text-stone-500">Kuota PO Aktif</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-stone-950 mt-1">
                {summary.quota_used}{' '}
                <span className="text-sm font-normal text-stone-400">/ {summary.quota_total}</span>
              </div>
              <div className="text-[11px] text-stone-400 mt-1">Terpesan di seluruh PO aktif</div>
            </div>

            <Link
              to="/admin/payments"
              className="bg-white border border-stone-200 hover:border-[#F97316] rounded-xl p-4 transition-colors block"
            >
              <div className="text-xs text-stone-500">Menunggu Verifikasi Bayar</div>
              <div
                className={`text-2xl font-extrabold font-mono tabular-nums mt-1 ${
                  summary.pending_payments > 0 ? 'text-[#EA580C]' : 'text-stone-950'
                }`}
              >
                {summary.pending_payments}
              </div>
              <div className="text-[11px] text-[#0EA5E9] font-semibold mt-1">
                Buka antrean verifikasi →
              </div>
            </Link>
          </div>

          {/* Active Shopping List Banner */}
          {activeSL && (
            <div className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-orange-50 text-[#F97316] flex items-center justify-center shrink-0">
                  <ShoppingCart className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs text-stone-500">
                    Daftar Belanja Terakhir · {formatDateTimeWIB(activeSL.generated_at)}
                  </div>
                  <div className="text-sm font-bold text-stone-900 mt-0.5">
                    {activeSL.batch_name} — {activeSL.deficit_count} bahan kurang stok (estimasi{' '}
                    <span className="font-mono tabular-nums text-[#EA580C]">
                      {formatRupiah(activeSL.total_estimated_cost)}
                    </span>
                    )
                  </div>
                </div>
              </div>
              <Link
                to={`/admin/batches/${activeSL.batch_id}/shopping-list`}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800 whitespace-nowrap shrink-0"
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
                    placeholder="Cari nama, kode order, pickup..."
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

            <div className="overflow-x-auto">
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
                      const meta = ORDER_STATUS_META[ord.status];
                      return (
                        <tr key={ord.id} className="hover:bg-stone-50">
                          <td className="py-3 px-4">
                            <div className="font-mono font-bold text-xs text-stone-900">{ord.code}</div>
                            <div className="text-xs text-stone-600">
                              {ord.buyer_name}
                              {ord.source === 'whatsapp' && (
                                <span className="ml-1.5 font-semibold text-emerald-700">· WhatsApp</span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-stone-700 max-w-[200px] truncate">
                            <Link to={`/admin/batches/${ord.batch_id}`} className="hover:text-[#0EA5E9]">
                              {ord.batch_name}
                            </Link>
                          </td>
                          <td className="py-3 px-4">
                            <span className={`text-xs font-bold ${meta.textClass}`}>{meta.label}</span>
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
                              className="text-xs font-semibold text-[#0EA5E9] hover:underline whitespace-nowrap"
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
        description="Informasi rekening dan persentase DP default akan tampil saat pembeli checkout."
      >
        {storeForm && (
          <form onSubmit={handleSaveStore} className="space-y-4">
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
                <Label htmlFor="st-wa">WhatsApp (format 628...)</Label>
                <Input
                  id="st-wa"
                  required
                  value={storeForm.whatsapp}
                  onChange={(e) => setStoreForm({ ...storeForm, whatsapp: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="st-dp">Default DP (%)</Label>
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
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setStoreModalOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={savingStore}>
                {savingStore ? 'Menyimpan...' : 'Simpan Profil'}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </AdminLayout>
  );
}
