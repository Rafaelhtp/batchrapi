import { useState } from 'react';
import { Plus } from 'lucide-react';
import { cn } from '../../lib/utils';

const FAQ = {
  pembeli: {
    label: 'Pembeli',
    items: [
      {
        q: 'Apakah saya harus punya akun?',
        a: 'Untuk memesan lewat halaman PO, ya. Kalau Anda memesan lewat WhatsApp, penjual yang mencatat pesanannya dan Anda tidak perlu akun.',
      },
      {
        q: 'Ke mana saya membayar?',
        a: 'Langsung ke rekening dapurnya. Nomor rekening tampil saat checkout dan di halaman pesanan, lalu Anda unggah bukti transfernya untuk diperiksa penjual.',
      },
      {
        q: 'Bagaimana kalau saya telat membayar DP?',
        a: 'Pesanan batal otomatis setelah batas waktunya lewat, dan kuotanya dibuka untuk pembeli lain. Batas waktunya tertulis di halaman pesanan Anda.',
      },
      {
        q: 'Bisakah memesan dari dua PO sekaligus?',
        a: 'Satu pesanan hanya untuk satu PO, karena jadwal ambilnya berbeda. Untuk PO lain, buat pesanan kedua.',
      },
    ],
  },
  dapur: {
    label: 'Pemilik dapur',
    items: [
      {
        q: 'Apakah pesanan WhatsApp ikut memotong kuota?',
        a: 'Ya. Anda memasukkannya dari halaman PO, lalu kuota dan jam ambilnya berkurang seperti pesanan biasa.',
      },
      {
        q: 'Siapa yang menentukan batas DP?',
        a: 'Anda, saat membuat PO. Persentase DP dan batas waktunya bisa berbeda untuk tiap PO.',
      },
      {
        q: 'Dari mana modal bahan dihitung?',
        a: 'Dari resep produk dan harga beli bahan yang Anda catat. Biaya lain seperti gas, upah, dan bensin diisi terpisah untuk tiap PO.',
      },
      {
        q: 'Kapan daftar belanja dibuat?',
        a: 'Setelah PO ditutup. Yang dihitung hanya pesanan yang DP-nya sudah diverifikasi, lalu dikurangi stok bahan Anda.',
      },
    ],
  },
} as const;

type Role = keyof typeof FAQ;

export function LandingFaq() {
  const [role, setRole] = useState<Role>('pembeli');

  return (
    <section id="tanya-jawab" className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
      <div className="lg:col-span-4 space-y-5">
        <h2 className="font-display text-3xl sm:text-4xl text-stone-950">Tanya jawab</h2>
        <div className="inline-flex items-center gap-1 p-1 bg-white rounded-full border border-stone-200">
          {(Object.keys(FAQ) as Role[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={role === key}
              onClick={() => setRole(key)}
              className={cn(
                'px-4 py-2 text-sm font-semibold rounded-full transition-colors whitespace-nowrap',
                role === key ? 'bg-primary text-white' : 'text-stone-600 hover:text-stone-950',
              )}
            >
              {FAQ[key].label}
            </button>
          ))}
        </div>
      </div>
      <div className="lg:col-span-8 border-t border-stone-200">
        {FAQ[role].items.map((item, i) => (
          <details key={item.q} name={`faq-${role}`} open={i === 0} className="faq group border-b border-stone-200">
            <summary className="flex items-center justify-between gap-4 py-5 cursor-pointer list-none text-lg font-semibold text-stone-950 hover:text-primary">
              {item.q}
              <Plus
                className="w-5 h-5 shrink-0 text-primary transition-transform duration-300 group-open:rotate-45 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </summary>
            <p className="pb-6 pr-10 text-base text-stone-600 leading-relaxed max-w-2xl">{item.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
