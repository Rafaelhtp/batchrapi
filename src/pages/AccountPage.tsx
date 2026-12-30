import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button, EmptyState, Input, Label } from '../components/ui/primitives';
import { useAuth } from '../context/AuthContext';
import { apiFetch, ApiError } from '../lib/api';
import { isDemoAccount } from '../lib/demo';

export function AccountPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [saving, setSaving] = useState(false);

  if (!user) {
    return (
      <div className="max-w-lg mx-auto px-4 py-14">
        <EmptyState
          title="Masuk untuk mengganti kata sandi"
          description="Halaman ini hanya untuk pemilik akun."
          action={<Button onClick={() => navigate('/login?next=/akun')}>Masuk ke Akun</Button>}
        />
      </div>
    );
  }

  const locked = user.isTrial || isDemoAccount(user.email);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== repeat) {
      toast.error('Kata sandi baru dan ulangannya belum sama.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      toast.success('Kata sandi berhasil diganti. Perangkat lain harus masuk ulang.');
      navigate(user.role === 'admin' ? '/admin' : '/orders');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Kata sandi gagal diganti.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-1.5">
        <h1 className="font-display text-3xl text-stone-950">Ganti Kata Sandi</h1>
        <p className="text-sm text-stone-600">
          Untuk akun {user.name}
          {!user.isTrial && ` (${user.email})`}.
        </p>
      </div>

      {locked ? (
        <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
          Kata sandi akun contoh tidak bisa diganti, supaya pengunjung lain tetap bisa mencobanya.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
          {/* Membantu pengelola kata sandi di browser mengenali akunnya */}
          <input type="email" autoComplete="username" value={user.email} readOnly hidden />
          <div>
            <Label htmlFor="pw-current">Kata Sandi Sekarang</Label>
            <Input
              id="pw-current"
              type="password"
              autoComplete="current-password"
              required
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="pw-new">Kata Sandi Baru</Label>
            <Input
              id="pw-new"
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              maxLength={100}
              value={next}
              onChange={(e) => setNext(e.target.value)}
              placeholder="Minimal 6 karakter"
            />
          </div>
          <div>
            <Label htmlFor="pw-repeat">Ulangi Kata Sandi Baru</Label>
            <Input
              id="pw-repeat"
              type="password"
              autoComplete="new-password"
              required
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full" disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan Kata Sandi'}
          </Button>
        </form>
      )}
    </div>
  );
}
