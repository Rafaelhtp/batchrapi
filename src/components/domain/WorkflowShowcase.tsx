import { useEffect, useReducer, useRef, useState, type ComponentType } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { demoReducer, INITIAL_DEMO, summarize, type DemoState } from '../../lib/poDemo';
import { cn, formatRupiah } from '../../lib/utils';
import {
  CountUp,
  PaymentDemo,
  PickupDemo,
  prefersReducedMotion,
  ProfitDemo,
  QuotaDemo,
  ShoppingDemo,
  type DemoProps,
} from './WorkflowDemos';

/*
 * Bagian beranda untuk pemilik dapur: satu PO contoh dijalani dari awal sampai diambil.
 * Kelima langkah memakai data yang sama (lib/poDemo.ts) dan tidak menyentuh server.
 */

const STEPS: Array<{ id: string; name: string; title: string; text: string; Demo: ComponentType<DemoProps> }> = [
  {
    id: 'langkah-hitung',
    name: 'Hitung',
    title: 'Tahu untungnya sebelum PO dibuka',
    text: 'Atur harga dan biayanya. Grafiknya langsung menunjukkan berapa box yang harus terjual supaya tidak rugi.',
    Demo: ProfitDemo,
  },
  {
    id: 'langkah-terima',
    name: 'Terima',
    title: 'Kuota berkurang tiap ada pesanan',
    text: 'Pesanan dari halaman PO dan dari WhatsApp memakai kuota yang sama, jadi tidak kebablasan.',
    Demo: QuotaDemo,
  },
  {
    id: 'langkah-tagih',
    name: 'Tagih',
    title: 'DP dicatat, yang telat batal sendiri',
    text: 'Anda menentukan batas waktunya. Pesanan yang lewat batas dibatalkan dan kuotanya dibuka lagi.',
    Demo: PaymentDemo,
  },
  {
    id: 'langkah-belanja',
    name: 'Belanja',
    title: 'Daftar belanja dari pesanan nyata',
    text: 'Setelah PO ditutup, kebutuhan bahan dihitung dari resep dan pesanan, lalu dikurangi stok di dapur.',
    Demo: ShoppingDemo,
  },
  {
    id: 'langkah-serahkan',
    name: 'Serahkan',
    title: 'Pesanan sampai ke orang yang tepat',
    text: 'Pembeli datang sesuai jam ambilnya dan menunjukkan kode ambil. Yang belum lunas langsung ketahuan.',
    Demo: PickupDemo,
  },
];

/** Kalimat besar yang katanya menyala satu per satu mengikuti guliran halaman. */
function ScrollStatement({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement | null>(null);
  const words = text.split(' ');
  const [lit, setLit] = useState(0);

  useEffect(() => {
    if (prefersReducedMotion()) {
      setLit(words.length);
      return;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      const box = ref.current?.getBoundingClientRect();
      if (!box) return;
      // Mulai menyala saat baris pertama masuk layar, selesai saat paragraf di tengah
      const start = window.innerHeight * 0.85;
      const end = window.innerHeight * 0.45;
      const progress = (start - box.top) / (start - end + box.height * 0.5);
      setLit(Math.round(Math.min(1, Math.max(0, progress)) * words.length));
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [words.length]);

  return (
    <p ref={ref} className="font-display text-3xl sm:text-5xl leading-[1.18] sm:leading-[1.15] max-w-5xl text-pretty">
      {words.map((word, i) => (
        <span
          key={i}
          className={cn('transition-colors duration-300', i < lit ? 'text-stone-950' : 'text-stone-400')}
        >
          {word}{' '}
        </span>
      ))}
    </p>
  );
}

/** Ringkasan PO contoh yang ikut berubah di setiap langkah. */
function DemoSummary({ state, onReset }: { state: DemoState; onReset: () => void }) {
  const { booked, moneyIn, profit } = summarize(state);
  return (
    <div className="mr-6 border-t border-stone-200 pt-5 text-sm text-stone-600" data-demo-summary>
      <dl className="space-y-3">
        <div>
          <dt>Terpesan</dt>
          <dd className="text-stone-950 font-bold tabular-nums">
            <CountUp value={booked} /> dari {state.quota} box
          </dd>
          <dd className="mt-1.5 h-1.5 rounded-full bg-leaf-100 overflow-hidden" aria-hidden="true">
            <span
              className="block h-full rounded-full bg-primary transition-[width] duration-500 motion-reduce:transition-none"
              style={{ width: `${(booked / state.quota) * 100}%` }}
            />
          </dd>
        </div>
        <div>
          <dt>Uang masuk</dt>
          <dd className="text-stone-950 font-bold tabular-nums">
            <CountUp value={moneyIn} format={formatRupiah} />
          </dd>
        </div>
        <div>
          <dt>{profit < 0 ? 'Masih rugi' : 'Perkiraan laba'}</dt>
          <dd className={cn('font-bold tabular-nums', profit < 0 ? 'text-red-700' : 'text-primary')}>
            <CountUp value={Math.abs(profit)} format={formatRupiah} />
          </dd>
        </div>
      </dl>
      <button
        type="button"
        onClick={onReset}
        className="mt-4 inline-flex items-center gap-1.5 font-semibold text-stone-700 hover:text-primary"
      >
        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
        Ulangi dari awal
      </button>
    </div>
  );
}

export function WorkflowShowcase() {
  const [state, dispatch] = useReducer(demoReducer, INITIAL_DEMO);
  const [active, setActive] = useState(STEPS[0].id);
  const { booked, moneyIn, profit } = summarize(state);

  useEffect(() => {
    // Langkah yang sedang melewati tengah layar dianggap aktif
    const observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting);
        if (hit) setActive(hit.target.id);
      },
      { rootMargin: '-45% 0px -50% 0px' },
    );
    STEPS.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);

  return (
    <section id="alur" className="border-t border-stone-200 pt-20 sm:pt-28">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6 pb-16 sm:pb-24">
        <ScrollStatement text="Anda yang memasak. TAKAR yang menghitung untungnya, mengunci kuotanya, menjaga batas DP, dan menyusun daftar belanjanya." />
        <p className="text-lg text-stone-600 max-w-xl">
          Coba jalankan satu PO contoh di bawah ini. Angka yang Anda ubah terbawa sampai langkah terakhir.
        </p>
      </div>

      <div className="border-t border-stone-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)]">
          <div className="hidden lg:block border-r border-stone-200">
            <div className="sticky top-16 min-h-[calc(100vh-4rem)] flex flex-col justify-center gap-6 py-6">
              <nav aria-label="Langkah alur PO">
                <ol className="space-y-0.5">
                  {STEPS.map((s, i) => {
                    const isActive = s.id === active;
                    return (
                      <li key={s.id}>
                        <a
                          href={`#${s.id}`}
                          aria-current={isActive ? 'step' : undefined}
                          className={cn(
                            'flex items-baseline gap-3 py-1 font-display text-2xl transition-[color,translate] duration-300 motion-reduce:transition-none',
                            isActive ? 'text-primary translate-x-2' : 'text-stone-500 hover:text-stone-900',
                          )}
                        >
                          <span className="font-sans text-xs font-semibold tabular-nums w-3">{i + 1}</span>
                          {s.name}
                        </a>
                      </li>
                    );
                  })}
                </ol>
              </nav>
              <DemoSummary state={state} onReset={() => dispatch({ type: 'reset' })} />
            </div>
          </div>

          <div className="lg:pl-12 min-w-0">
            <ol className="py-12 sm:py-20 space-y-20 sm:space-y-28">
              {STEPS.map(({ id, title, text, Demo }, i) => (
                <li key={id} id={id} className="scroll-mt-24 space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-3">
                    <h2 className="font-display text-3xl sm:text-4xl leading-[1.15] text-stone-950">
                      <span className="lg:hidden text-leaf-500">{i + 1}. </span>
                      {title}
                    </h2>
                    <p className="text-base text-stone-600 leading-relaxed md:pt-1.5">{text}</p>
                  </div>
                  <div className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-8 shadow-lg shadow-forest/5">
                    <Demo state={state} dispatch={dispatch} />
                  </div>
                </li>
              ))}
            </ol>

            {/* Di HP, ringkasannya menempel di bawah layar */}
            <dl className="lg:hidden sticky bottom-3 z-20 mb-10 bg-forest text-white rounded-2xl px-5 py-3 grid grid-cols-3 gap-3 text-xs shadow-lg shadow-forest/25">
              <div>
                <dt className="text-leaf-200">Terpesan</dt>
                <dd className="text-sm font-bold tabular-nums whitespace-nowrap">
                  <CountUp value={booked} />/{state.quota} box
                </dd>
              </div>
              <div>
                <dt className="text-leaf-200">Uang masuk</dt>
                <dd className="text-sm font-bold tabular-nums whitespace-nowrap">
                  <CountUp value={moneyIn} format={formatRupiah} />
                </dd>
              </div>
              <div>
                <dt className="text-leaf-200">{profit < 0 ? 'Masih rugi' : 'Laba'}</dt>
                <dd className="text-sm font-bold tabular-nums whitespace-nowrap">
                  <CountUp value={Math.abs(profit)} format={formatRupiah} />
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="bg-forest rounded-3xl px-6 py-8 sm:px-12 sm:py-10 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <p className="font-display text-2xl sm:text-3xl leading-tight text-white max-w-xl">
            {moneyIn > 0 ? (
              <>
                PO contoh Anda mengumpulkan{' '}
                <span className="text-leaf-300 whitespace-nowrap">
                  <CountUp value={moneyIn} format={formatRupiah} />
                </span>
                . Sekarang buka yang sungguhan.
              </>
            ) : (
              'Siap buka PO yang sungguhan?'
            )}
          </p>
          <div className="flex flex-col items-stretch gap-2 shrink-0 text-center">
            <Link
              to="/coba"
              className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-full bg-sun text-stone-950 text-sm font-semibold hover:bg-sun-hover transition-colors whitespace-nowrap"
            >
              Jalankan di Aplikasinya
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link to="/register" className="py-1.5 text-sm font-semibold text-leaf-100 hover:text-white">
              Daftarkan dapur sendiri
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
