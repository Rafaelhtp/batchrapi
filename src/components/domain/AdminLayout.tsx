import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  CalendarCheck,
  ChefHat,
  CreditCard,
  LayoutDashboard,
  Layers,
  Package,
  Store,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/primitives';

const ADMIN_NAV = [
  { to: '/admin', label: 'Ringkasan', icon: LayoutDashboard, exact: true },
  { to: '/admin/batches', label: 'Jadwal PO', icon: Layers },
  { to: '/admin/payments', label: 'Verifikasi Bayar', icon: CreditCard },
  { to: '/admin/pickup', label: 'Jadwal Ambil', icon: CalendarCheck },
  { to: '/admin/products', label: 'Produk & Resep', icon: ChefHat },
  { to: '/admin/ingredients', label: 'Bahan & Stok', icon: Package },
];

export function AdminLayout({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (!user) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <div className="bg-white border border-stone-200 rounded-xl p-8 space-y-4">
          <h1 className="text-xl font-bold text-stone-900">Halaman Khusus Penjual</h1>
          <p className="text-sm text-stone-600">
            Silakan masuk menggunakan akun Pemilik UMKM untuk mengelola PO, resep, pembayaran, dan jadwal ambil.
          </p>
          <Button onClick={() => navigate('/login')}>Masuk ke Akun UMKM</Button>
        </div>
      </div>
    );
  }

  if (user.role !== 'admin') {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <div className="bg-white border border-stone-200 rounded-xl p-8 space-y-4">
          <h1 className="text-xl font-bold text-stone-900">Halaman Khusus Penjual</h1>
          <p className="text-sm text-stone-600">
            Akun Anda saat ini terdaftar sebagai <strong>Pembeli</strong>. Gunakan akun Pemilik UMKM untuk membuka halaman ini.
          </p>
          <div className="flex justify-center gap-2">
            <Button variant="outline" onClick={() => navigate('/')}>
              Lihat PO
            </Button>
            <Button onClick={() => navigate('/orders')}>Pesanan Saya</Button>
          </div>
        </div>
      </div>
    );
  }

  const isActive = (item: (typeof ADMIN_NAV)[number]) =>
    item.exact ? location.pathname === item.to : location.pathname.startsWith(item.to);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 lg:py-8 flex flex-col lg:flex-row gap-6 lg:gap-8">
      {/* Desktop Sidebar (240px) */}
      <aside className="lg:w-60 shrink-0 no-print">
        <div className="bg-white border border-stone-200 rounded-xl p-3 lg:sticky lg:top-24">
          <div className="px-2 pt-1 pb-3 mb-3 border-b border-stone-100 flex lg:block items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs text-stone-500">Toko Aktif</div>
              <div className="font-bold text-stone-950 text-base truncate mt-0.5">
                {user.storeName ?? 'Toko UMKM'}
              </div>
            </div>
            {user.storeSlug && (
              <Link
                to={`/stores/${user.storeSlug}`}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline shrink-0 lg:mt-2"
              >
                <Store className="w-3.5 h-3.5" />
                Lihat Etalase Publik
              </Link>
            )}
          </div>

          {/* Di HP semua menu tampil sekaligus, supaya tidak ada yang tersembunyi di luar layar */}
          <nav className="grid grid-cols-3 sm:grid-cols-6 lg:flex lg:flex-col gap-1" aria-label="Menu penjual">
            {ADMIN_NAV.map((item) => {
              const Icon = item.icon;
              const active = isActive(item);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={`flex flex-col lg:flex-row items-center gap-1 lg:gap-2.5 px-1 py-2 lg:px-4 lg:py-2.5 rounded-xl lg:rounded-full text-xs lg:text-sm font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-primary text-white font-semibold'
                      : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                  }`}
                >
                  <Icon className="w-5 h-5 lg:w-4 lg:h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-stone-950">{title}</h1>
            {subtitle && <p className="text-sm text-stone-500 mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
        {children}
      </main>
    </div>
  );
}
