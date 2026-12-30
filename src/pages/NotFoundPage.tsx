import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <div className="max-w-lg mx-auto px-4 py-16 text-center">
      <div className="bg-white border border-stone-200 rounded-xl p-8 space-y-3">
        <h1 className="font-display text-2xl text-stone-950">Halaman tidak ditemukan</h1>
        <p className="text-sm text-stone-600">
          Alamatnya mungkin salah ketik atau sudah tidak dipakai. Periksa lagi tautannya, atau mulai dari beranda.
        </p>
        <Link
          to="/"
          className="inline-flex items-center h-11 px-5 rounded-full bg-primary text-white text-sm font-semibold hover:bg-primary-hover"
        >
          Ke Beranda
        </Link>
      </div>
    </div>
  );
}
