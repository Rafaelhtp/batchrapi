import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, MapPin, PackageCheck, Search, ShoppingBasket, Wallet } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { BatchListItem, StoreSummary } from '../lib/types';
import { BatchCard } from '../components/domain/BatchCard';
import { FoodImage } from '../components/domain/FoodImage';
import { HeroPhoto } from '../components/domain/HeroPhoto';
import { LandingFaq } from '../components/domain/LandingFaq';
import { WorkflowShowcase } from '../components/domain/WorkflowShowcase';
import { EmptyState, Input, Skeleton } from '../components/ui/primitives';

const HERO_FEATURES = [
  {
    icon: PackageCheck,
    href: '#langkah-terima',
    title: 'Kuota terkunci otomatis',
    text: 'Setiap pesanan langsung memotong kuota, jadi tidak ada pesanan berlebih.',
  },
  {
    icon: Wallet,
    href: '#langkah-tagih',
    title: 'DP dan pelunasan rapi',
    text: 'Bukti transfer diperiksa terpisah dan sisa tagihan selalu terlihat.',
  },
  {
    icon: Clock,
    href: '#langkah-serahkan',
    title: 'Pilih jam ambil',
    text: 'Pesanan diambil sesuai slot jam, tanpa antre di depan dapur.',
  },
  {
    icon: ShoppingBasket,
    href: '#langkah-belanja',
    title: 'Belanja bahan terhitung',
    text: 'Saat PO ditutup, kebutuhan bahan dihitung dari pesanan dan stok.',
  },
];

const FILTER_BASE =
  'px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0';
const filterClass = (active: boolean) =>
  `${FILTER_BASE} ${active ? 'bg-primary text-white' : 'text-stone-600 hover:text-stone-950'}`;

export function LandingPage() {
  const [batches, setBatches] = useState<BatchListItem[]>([]);
  const [heroBatches, setHeroBatches] = useState<BatchListItem[]>([]);
  const [stores, setStores] = useState<StoreSummary[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [selectedCity, setSelectedCity] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<'all' | 'open' | 'closed'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (selectedCity) params.set('city', selectedCity);
        if (selectedStatus !== 'all') params.set('status', selectedStatus);
        if (search.trim()) params.set('q', search.trim());

        const [batchRes, storeRes] = await Promise.all([
          apiFetch<{ batches: BatchListItem[]; cities: string[] }>(`/api/batches?${params.toString()}`),
          apiFetch<{ stores: StoreSummary[] }>(
            `/api/stores${selectedCity ? `?city=${encodeURIComponent(selectedCity)}` : ''}`,
          ),
        ]);
        if (!active) return;
        setBatches(batchRes.batches);
        // Muatan pertama belum difilter; setelah itu foto hero tidak ikut berubah
        setHeroBatches((prev) => (prev.length ? prev : batchRes.batches));
        setCities(batchRes.cities);
        setStores(storeRes.stores);
      } catch {
        // Keep previous state on error
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [selectedCity, selectedStatus, search]);

  return (
    <div className="space-y-20 pb-20">
      <section className="max-w-7xl mx-auto sm:px-6 sm:pt-5">
        <div className="relative overflow-hidden bg-cream sm:rounded-3xl lg:min-h-[580px] flex flex-col lg:flex-row lg:items-center">
          <div className="relative z-10 px-5 sm:px-10 lg:px-14 pt-12 lg:pt-14 pb-2 lg:pb-32 lg:w-[54%] space-y-6">
            <h1 className="font-display text-[2.6rem] leading-[1.08] sm:text-6xl lg:text-[3.4rem] xl:text-[4.1rem] text-stone-950">
              Masakan rumahan, <span className="text-leaf-500">dipesan</span> sebelum dimasak.
            </h1>
            <p className="text-lg text-stone-700 leading-relaxed max-w-md">
              Pilih PO dari berbagai dapur UMKM, amankan kuota dengan DP, lalu ambil pada jam yang Anda tentukan.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/coba"
                className="inline-flex items-center gap-2 h-12 px-6 rounded-full bg-primary text-white text-sm font-semibold hover:bg-primary-hover transition-colors"
              >
                Coba Jadi Penjual
                <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="#katalog-po"
                className="inline-flex items-center h-12 px-6 rounded-full bg-sun text-stone-950 text-sm font-semibold hover:bg-sun-hover transition-colors"
              >
                Lihat Open PO
              </a>
            </div>
            <p className="text-sm text-stone-600">Dapur contohnya langsung terbuka, tanpa mendaftar.</p>
          </div>

          <HeroPhoto batches={heroBatches} />
        </div>

        <ul className="relative z-10 -mt-14 mx-4 sm:mx-8 bg-white rounded-2xl shadow-lg shadow-forest/5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-5 p-5 sm:p-7">
          {HERO_FEATURES.map(({ icon: Icon, href, title, text }) => (
            <li key={title}>
              <a href={href} className="group flex items-start gap-3">
                <span className="w-11 h-11 rounded-full bg-leaf-100 text-primary flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-stone-950 group-hover:text-primary">{title}</h2>
                  <p className="text-xs text-stone-600 leading-relaxed mt-0.5">{text}</p>
                </div>
              </a>
            </li>
          ))}
        </ul>
      </section>

      {/* Active Batch Catalog */}
      <section id="katalog-po" className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-5">
          <div>
            <h2 className="font-display text-3xl sm:text-4xl text-stone-950">Open PO Tersedia</h2>
            <p className="text-base text-stone-600 mt-1.5">
              Pilih batch yang sedang buka, amankan kuota sebelum waktu hitung mundur berakhir.
            </p>
          </div>

          {/* Interactive Filters */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari batch atau toko..."
                aria-label="Cari batch atau toko"
                className="pl-9 sm:w-56 rounded-full"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-white rounded-full border border-stone-200">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'open', label: 'Open PO' },
                  { id: 'closed', label: 'Ditutup' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedStatus(tab.id)}
                  className={filterClass(selectedStatus === tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {cities.length > 0 && (
              <div className="flex items-center gap-1 p-1 bg-white rounded-full border border-stone-200 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setSelectedCity('')}
                  className={filterClass(selectedCity === '')}
                >
                  Semua Kota
                </button>
                {cities.map((city) => (
                  <button
                    key={city}
                    type="button"
                    onClick={() => setSelectedCity(city)}
                    className={filterClass(selectedCity === city)}
                  >
                    {city}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="bg-white border border-stone-200 rounded-xl overflow-hidden">
                <Skeleton className="aspect-[4/3] m-3 mb-0" />
                <div className="p-5 space-y-3">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-2 w-full" />
                  <Skeleton className="h-9 w-full" />
                </div>
              </div>
            ))}
          </div>
        ) : batches.length === 0 ? (
          <EmptyState
            title="Belum ada batch yang sesuai filter"
            description="Coba ubah filter kota atau status untuk melihat jadwal Open PO lainnya."
            action={
              <button
                type="button"
                onClick={() => {
                  setSelectedCity('');
                  setSelectedStatus('all');
                  setSearch('');
                }}
                className="h-10 px-5 rounded-full bg-primary text-white text-sm font-semibold hover:bg-primary-hover"
              >
                Reset Filter
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {batches.map((batch) => (
              <BatchCard key={batch.id} batch={batch} />
            ))}
          </div>
        )}
      </section>

      {/* UMKM Store Directory */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-5">
        <div>
          <h2 className="font-display text-3xl text-stone-950">Dapur UMKM Terdaftar</h2>
          <p className="text-base text-stone-600 mt-1.5">
            Lihat etalase dan jadwal Open PO langsung dari masing-masing dapur rumahan.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {stores.map((store) => (
            <Link
              key={store.id}
              to={`/stores/${store.slug}`}
              className="group bg-white border border-stone-200 rounded-xl p-5 flex items-start gap-4 hover:border-leaf-300 transition-colors"
            >
              <FoodImage
                src={store.logo_url}
                alt={store.name}
                className="w-20 h-20 rounded-lg border border-stone-200 shrink-0"
              />
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-center gap-2 text-xs text-stone-500">
                  <MapPin className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                  <span>{store.city}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-stone-700 font-medium">
                    {store.open_batch_count ?? 0} PO Buka
                  </span>
                </div>
                <h3 className="text-base font-bold text-stone-950 group-hover:text-primary transition-colors">
                  {store.name}
                </h3>
                <p className="text-xs text-stone-600 line-clamp-2 leading-relaxed">
                  {store.description || 'Kuliner rumahan sistem Pre-Order.'}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Untuk pemilik dapur */}
      <WorkflowShowcase />

      <LandingFaq />
    </div>
  );
}
