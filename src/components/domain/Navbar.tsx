import { useState, useRef, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, KeyRound, LogOut, Menu, ShoppingBag, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { formatDateTimeWIB } from '../../lib/utils';

export function Navbar() {
  const { user, notifications, unreadCount, logout, markAllNotificationsRead } = useAuth();
  const { cart, totalItems } = useCart();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const handleLogout = () => {
    logout();
    setMobileOpen(false);
    navigate('/');
  };

  const navLinkClass = (path: string) =>
    `text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
      location.pathname === path
        ? 'text-primary font-semibold'
        : 'text-stone-600 hover:text-stone-950'
    }`;

  return (
    <header className="sticky top-0 z-40 bg-canvas/90 backdrop-blur border-b border-stone-200/70 no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: logo */}
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-xl font-extrabold tracking-wide text-forest whitespace-nowrap shrink-0"
        >
          <img src="/logo-simbol.png" alt="" width={156} height={176} className="h-11 w-auto" />
          TAKAR
        </Link>

        {/* Zone 2: 4 concise single-line nav links */}
        <nav className="hidden md:flex items-center gap-7" aria-label="Navigasi utama">
          <Link to="/" className={navLinkClass('/')}>
            Open PO
          </Link>
          <Link to="/orders" className={navLinkClass('/orders')}>
            Pesanan Saya
          </Link>
          {user?.role === 'admin' ? (
            <Link to="/admin" className={navLinkClass('/admin')}>
              Dashboard UMKM
            </Link>
          ) : (
            <Link to="/register" className={navLinkClass('/register')}>
              Buka Toko
            </Link>
          )}
          {cart.batchId && totalItems > 0 && (
            <Link
              to={`/checkout/${cart.batchId}`}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-warn-ink hover:underline whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="font-mono tabular-nums">Keranjang ({totalItems})</span>
            </Link>
          )}
        </nav>

        {/* Zone 3: Action zone */}
        <div className="flex items-center gap-2.5 shrink-0">
          {user && (
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                aria-label="Notifikasi"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative w-10 h-10 rounded-full flex items-center justify-center text-stone-600 hover:text-stone-950 hover:bg-stone-100 transition-colors"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-warn-ink text-white text-[10px] font-bold font-mono flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-stone-200 rounded-xl shadow-lg overflow-hidden z-50">
                  <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
                    <span className="text-xs font-bold text-stone-900">Notifikasi</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void markAllNotificationsRead()}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        Tandai semua dibaca
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-stone-100">
                    {notifications.length === 0 ? (
                      <p className="p-5 text-xs text-stone-500 text-center">Belum ada notifikasi baru.</p>
                    ) : (
                      notifications.map((n) => (
                        <Link
                          key={n.id}
                          to={n.link}
                          onClick={() => setNotifOpen(false)}
                          className={`block px-4 py-3 hover:bg-stone-50 transition-colors ${
                            n.is_read === 0 ? 'bg-leaf-50/50' : ''
                          }`}
                        >
                          <div className="text-xs font-semibold text-stone-900">{n.title}</div>
                          <p className="text-xs text-stone-600 mt-0.5 line-clamp-2">{n.message}</p>
                          <div className="text-[11px] text-stone-400 mt-1">
                            {formatDateTimeWIB(n.created_at)}
                          </div>
                        </Link>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {user ? (
            <div className="hidden md:flex items-center gap-2">
              <Link
                to={user.role === 'admin' ? '/admin' : '/orders'}
                className="h-9 px-4 rounded-full bg-primary text-white text-xs font-semibold inline-flex items-center hover:bg-primary-hover transition-colors whitespace-nowrap shrink-0 max-w-[160px] truncate"
              >
                {user.name}
              </Link>
              {!user.isTrial && (
                <Link
                  to="/akun"
                  aria-label="Ganti kata sandi"
                  title="Ganti kata sandi"
                  className="w-9 h-9 rounded-full border border-stone-300 bg-white flex items-center justify-center text-stone-600 hover:text-stone-950 hover:bg-stone-50"
                >
                  <KeyRound className="w-4 h-4" />
                </Link>
              )}
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Keluar"
                title="Keluar"
                className="w-9 h-9 rounded-full border border-stone-300 bg-white flex items-center justify-center text-stone-600 hover:text-stone-950 hover:bg-stone-50"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              className="hidden md:inline-flex items-center justify-center h-9 px-4 rounded-full bg-primary text-white text-xs font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap shrink-0"
            >
              Masuk
            </Link>
          )}

          <button
            type="button"
            className="md:hidden w-10 h-10 rounded-full flex items-center justify-center text-stone-700 hover:bg-stone-100"
            aria-label={mobileOpen ? 'Tutup menu' : 'Buka menu'}
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <div className="md:hidden border-t border-stone-200 bg-white px-4 py-4 space-y-2">
          <Link
            to="/"
            onClick={() => setMobileOpen(false)}
            className="block py-2 text-sm font-medium text-stone-800"
          >
            Open PO
          </Link>
          <Link
            to="/orders"
            onClick={() => setMobileOpen(false)}
            className="block py-2 text-sm font-medium text-stone-800"
          >
            Pesanan & Tagihan Saya
          </Link>
          {cart.batchId && totalItems > 0 && (
            <Link
              to={`/checkout/${cart.batchId}`}
              onClick={() => setMobileOpen(false)}
              className="block py-2 text-sm font-semibold text-warn-ink"
            >
              Keranjang ({totalItems} item)
            </Link>
          )}
          {user?.role === 'admin' && (
            <Link
              to="/admin"
              onClick={() => setMobileOpen(false)}
              className="block py-2 text-sm font-semibold text-primary"
            >
              Dashboard UMKM
            </Link>
          )}
          {user && !user.isTrial && (
            <Link
              to="/akun"
              onClick={() => setMobileOpen(false)}
              className="block py-2 text-sm font-medium text-stone-800"
            >
              Ganti Kata Sandi
            </Link>
          )}
          <div className="pt-2 border-t border-stone-100">
            {user ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-stone-600 truncate">
                  Masuk sebagai <strong>{user.name}</strong>
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-xs font-semibold text-red-600 px-3 py-1.5 rounded-full border border-red-200"
                >
                  Keluar
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <Link
                  to="/login"
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 h-10 rounded-full bg-primary text-white text-sm font-semibold flex items-center justify-center"
                >
                  Masuk
                </Link>
                <Link
                  to="/register"
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 h-10 rounded-full border border-stone-300 text-stone-800 text-sm font-semibold flex items-center justify-center"
                >
                  Daftar
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
