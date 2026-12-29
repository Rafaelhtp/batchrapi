import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components/ui/primitives';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';

/** Tautan /coba: menyiapkan dapur contoh lalu langsung masuk, tanpa mendaftar. */
export function TrialPage() {
  const { user, startTrial } = useAuth();
  const navigate = useNavigate();
  const started = useRef(false);
  const [error, setError] = useState('');

  const begin = useCallback(async () => {
    started.current = true;
    setError('');
    try {
      await startTrial();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Tidak bisa terhubung ke server. Periksa koneksi Anda.');
    }
  }, [startTrial]);

  useEffect(() => {
    if (user?.isTrial) navigate('/admin/batches', { replace: true });
    else if (!user && !started.current) void begin();
  }, [user, begin, navigate]);

  const signedIn = user && !user.isTrial;

  return (
    <div className="max-w-lg mx-auto px-4 py-20 text-center space-y-4" aria-live="polite">
      <h1 className="font-display text-3xl text-stone-950">
        {error ? 'Dapur contoh belum siap' : signedIn ? 'Buka dapur contoh?' : 'Menyiapkan dapur contoh...'}
      </h1>
      <p className="text-base text-stone-600">
        {error ||
          (signedIn
            ? `Anda sedang masuk sebagai ${user.name}. Mode coba akan mengeluarkan Anda dari akun itu.`
            : 'Produk, resep, dan stok bahannya sudah kami isikan.')}
      </p>
      {(error || signedIn) && (
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Button size="lg" onClick={() => void begin()}>
            {error ? 'Coba Lagi' : 'Buka Dapur Contoh'}
          </Button>
          <Link
            to="/"
            className="inline-flex items-center h-12 px-6 rounded-full border border-stone-300 bg-white text-sm font-semibold text-stone-800 hover:bg-stone-50"
          >
            Kembali
          </Link>
        </div>
      )}
    </div>
  );
}
