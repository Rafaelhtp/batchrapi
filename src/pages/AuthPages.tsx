import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';
import { whatsappPhoneField } from '../lib/phone';
import { HERO_IMAGE_URL } from '../lib/utils';
import { Button, Input, Label } from '../components/ui/primitives';

const DEMO_ACCOUNTS = [
  { label: 'Penjual: Dapur Bu Sari (Bandung)', email: 'sari@takar.test', role: 'admin' },
  { label: 'Penjual: Dimsum Mbak Rina (Jakarta)', email: 'rina@takar.test', role: 'admin' },
  { label: 'Pembeli: Andi Pratama', email: 'andi@pembeli.id', role: 'buyer' },
  { label: 'Pembeli: Nadia Kusuma', email: 'nadia@pembeli.id', role: 'buyer' },
];

/** Foto di kiri (layar lebar saja), formulir di kanan. */
function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 lg:py-10 grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-14 items-stretch">
      <div className="hidden lg:flex flex-col bg-forest rounded-3xl overflow-hidden">
        <p className="font-display text-4xl leading-tight text-white p-10 pb-8">
          Dapur teratur, <span className="text-leaf-300">jualan lebih tenang.</span>
        </p>
        <img
          src={HERO_IMAGE_URL}
          alt=""
          className="flex-1 min-h-72 h-0 w-full object-cover object-[70%_50%] rounded-t-3xl"
        />
      </div>
      <div className="w-full max-w-lg mx-auto self-center space-y-6">{children}</div>
    </div>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = searchParams.get('next');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const performLogin = async (targetEmail: string, targetPassword: string) => {
    setLoading(true);
    try {
      const user = await login(targetEmail, targetPassword);
      toast.success(`Selamat datang kembali, ${user.name}!`);
      if (nextPath && nextPath.startsWith('/')) {
        navigate(nextPath);
      } else {
        navigate(user.role === 'admin' ? '/admin' : '/orders');
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal masuk ke akun.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = z
      .object({
        email: z.string().email('Email tidak valid'),
        password: z.string().min(1, 'Password wajib diisi'),
      })
      .safeParse({ email, password });

    if (!check.success) {
      toast.error(check.error.issues[0]?.message ?? 'Periksa email & kata sandi Anda.');
      return;
    }
    await performLogin(email, password);
  };

  return (
    <AuthShell>
      <div className="space-y-1.5">
        <h1 className="font-display text-3xl text-stone-950">Masuk ke TAKAR</h1>
        <p className="text-sm text-stone-500">
          Kelola pesanan Pre-Order atau operasional dapur UMKM Anda.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-stone-200 rounded-xl p-6 space-y-4"
      >
        <div>
          <Label htmlFor="login-email">Email</Label>
          <Input
            id="login-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nama@email.com"
          />
        </div>
        <div>
          <Label htmlFor="login-password">Kata Sandi</Label>
          <Input
            id="login-password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Masukkan kata sandi"
          />
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? 'Memproses...' : 'Masuk'}
        </Button>

        <p className="text-xs text-center text-stone-500">
          Belum punya akun?{' '}
          <Link to="/register" className="font-semibold text-primary hover:underline">
            Daftar sekarang
          </Link>
        </p>
      </form>

      <Link
        to="/coba"
        className="group flex items-center justify-between gap-4 bg-white border border-stone-200 rounded-xl p-5 hover:border-primary transition-colors"
      >
        <span>
          <span className="block text-sm font-bold text-stone-900 group-hover:text-primary">Coba tanpa akun</span>
          <span className="block text-xs text-stone-600 mt-0.5">
            Jalankan satu PO di dapur contoh, dari membuka PO sampai melihat labanya.
          </span>
        </span>
        <ArrowRight className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
      </Link>

      {/* Quick Demo Accounts */}
      <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
        <div>
          <div className="text-xs font-bold text-stone-900">Akses Cepat Akun Demo</div>
          <p className="text-xs text-stone-500 mt-0.5">
            Klik salah satu akun di bawah untuk langsung mencoba sebagai pembeli atau penjual (sandi: <code className="font-mono">demo1234</code>).
          </p>
        </div>
        <div className="grid grid-cols-1 gap-2">
          {DEMO_ACCOUNTS.map((acc) => (
            <button
              key={acc.email}
              type="button"
              disabled={loading}
              onClick={() => void performLogin(acc.email, 'demo1234')}
              className="text-left px-3.5 py-2.5 rounded-lg border border-stone-200 hover:border-primary hover:bg-leaf-50/40 transition-colors flex items-center justify-between gap-2"
            >
              <span className="text-xs font-semibold text-stone-800">{acc.label}</span>
              <span className="text-[11px] font-mono text-stone-500">{acc.email}</span>
            </button>
          ))}
        </div>
      </div>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [role, setRole] = useState<'buyer' | 'admin'>('buyer');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [storeName, setStoreName] = useState('');
  const [storeCity, setStoreCity] = useState('Bandung');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = z
      .object({
        name: z.string().trim().min(2, 'Nama minimal 2 karakter'),
        email: z.string().trim().email('Format email tidak valid'),
        phone: whatsappPhoneField,
        password: z.string().min(6, 'Kata sandi minimal 6 karakter'),
      })
      .safeParse({ name, email, phone, password });

    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Periksa data pendaftaran Anda.');
      return;
    }

    if (role === 'admin' && storeName.trim().length < 2) {
      toast.error('Nama toko UMKM wajib diisi minimal 2 karakter.');
      return;
    }

    setLoading(true);
    try {
      const user = await register({
        name,
        email,
        phone,
        password,
        role,
        storeName: role === 'admin' ? storeName : undefined,
        storeCity: role === 'admin' ? storeCity : undefined,
      });
      toast.success(`Akun ${user.name} berhasil dibuat!`);
      navigate(user.role === 'admin' ? '/admin' : '/');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal mendaftar.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <div className="space-y-1.5">
        <h1 className="font-display text-3xl text-stone-950">Daftar Akun TAKAR</h1>
        <p className="text-sm text-stone-500">
          Pilih peran Anda untuk mulai memesan atau mengelola Open PO UMKM.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-stone-200 rounded-xl p-6 space-y-5"
      >
        {/* Role Onboarding Selector */}
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-stone-700">Saya mendaftar sebagai:</div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setRole('buyer')}
              className={`p-3.5 rounded-xl border text-left transition-colors ${
                role === 'buyer'
                  ? 'bg-leaf-50/70 border-primary ring-1 ring-primary'
                  : 'bg-white border-stone-200 hover:border-stone-300'
              }`}
            >
              <div className="text-sm font-bold text-stone-900">Pembeli</div>
              <div className="text-xs text-stone-500 mt-0.5">
                Pesan Open PO, unggah bukti bayar &amp; ambil pesanan.
              </div>
            </button>
            <button
              type="button"
              onClick={() => setRole('admin')}
              className={`p-3.5 rounded-xl border text-left transition-colors ${
                role === 'admin'
                  ? 'bg-leaf-50/70 border-primary ring-1 ring-primary'
                  : 'bg-white border-stone-200 hover:border-stone-300'
              }`}
            >
              <div className="text-sm font-bold text-stone-900">Pemilik UMKM</div>
              <div className="text-xs text-stone-500 mt-0.5">
                Buka PO, hitung untung &amp; belanja, kelola pengambilan.
              </div>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="reg-name">Nama Lengkap</Label>
            <Input
              id="reg-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Ibu Dewi"
            />
          </div>
          <div>
            <Label htmlFor="reg-phone">Nomor WhatsApp</Label>
            <Input
              id="reg-phone"
              required
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Contoh: 081234567890"
            />
          </div>
        </div>

        <div>
          <Label htmlFor="reg-email">Email</Label>
          <Input
            id="reg-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nama@email.com"
          />
        </div>

        <div>
          <Label htmlFor="reg-password">Kata Sandi</Label>
          <Input
            id="reg-password"
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimal 6 karakter"
          />
        </div>

        {role === 'admin' && (
          <div className="pt-2 border-t border-stone-200 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="reg-store-name">Nama Dapur / Toko UMKM</Label>
              <Input
                id="reg-store-name"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="Contoh: Dapur Kue Ibu Dewi"
              />
            </div>
            <div>
              <Label htmlFor="reg-store-city">Kota</Label>
              <Input
                id="reg-store-city"
                required
                value={storeCity}
                onChange={(e) => setStoreCity(e.target.value)}
                placeholder="Bandung / Jakarta / Surabaya"
              />
            </div>
          </div>
        )}

        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? 'Mendaftarkan...' : 'Buat Akun Sekarang'}
        </Button>

        <p className="text-xs text-center text-stone-500">
          Sudah punya akun?{' '}
          <Link to="/login" className="font-semibold text-primary hover:underline">
            Masuk di sini
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
