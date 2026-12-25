import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, MapPin, Search } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { BatchListItem, StoreSummary } from '../lib/types';
import { HERO_IMAGE_URL } from '../lib/utils';
import { BatchCard } from '../components/domain/BatchCard';
import { FoodImage } from '../components/domain/FoodImage';
import { EmptyState, Input, Skeleton } from '../components/ui/primitives';

export function LandingPage() {
  const [batches, setBatches] = useState<BatchListItem[]>([]);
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
    <div className="space-y-14 pb-16">
      {/* Hero Section — balanced 2-column stretch layout */}
      <section className="border-b border-stone-200 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
              <div className="text-xs font-semibold text-[#0284C7] tracking-wide">
                Operasional Pre-Order Kuliner Rumahan
              </div>
              <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-extrabold text-stone-950 leading-[1.15]">
                Open PO kuliner rumahan, kuota terkunci otomatis, belanja bahan anti boncos.
              </h1>
              <p className="text-base text-stone-600 leading-relaxed max-w-xl">
                Pesan langsung dari dapur UMKM terpercaya dengan kuota real-time, pembayaran bertahap DP &amp; pelunasan yang tercatat rapi, serta slot jam pengambilan tanpa antre.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  href="#katalog-po"
                  className="inline-flex items-center gap-2 h-11 px-5 rounded-lg bg-[#0EA5E9] text-white text-sm font-semibold hover:bg-[#0284C7] transition-colors"
                >
                  <span>Jelajahi Batch Open PO</span>
                  <ArrowRight className="w-4 h-4" />
                </a>
                <Link
                  to="/register"
                  className="inline-flex items-center justify-center h-11 px-5 rounded-lg border border-stone-300 bg-white text-stone-800 text-sm font-semibold hover:bg-stone-50 transition-colors"
                >
                  Daftarkan Dapur UMKM
                </Link>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[260px] lg:min-h-[360px] rounded-xl overflow-hidden border border-stone-200">
                <FoodImage
                  src={HERO_IMAGE_URL}
                  alt="Hidangan pre-order kuliner rumahan Indonesia — kue lapis legit, dimsum ayam, dan bolu pandan"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* 3-item operational clarity strip below hero split */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mt-10 pt-8 border-t border-stone-200">
            <div>
              <div className="text-sm font-bold text-stone-900">01. Kuota Terkunci Atomik</div>
              <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                Setiap pesanan langsung memotong kuota produk &amp; slot jam ambil secara transaksional — anti over-order.
              </p>
            </div>
            <div>
              <div className="text-sm font-bold text-stone-900">02. Buku DP &amp; Pelunasan Rapi</div>
              <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                Bukti transfer DP dan pelunasan diverifikasi terpisah dengan sisa tagihan otomatis, bukan tercecer di chat.
              </p>
            </div>
            <div>
              <div className="text-sm font-bold text-stone-900">03. Daftar Belanja Bahan (BoM)</div>
              <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                Saat PO ditutup, sistem otomatis menghitung kebutuhan belanja bahan baku dikurangi stok dapur yang ada.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Active Batch Catalog */}
      <section id="katalog-po" className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-extrabold text-stone-950">Batch Pre-Order Tersedia</h2>
            <p className="text-sm text-stone-500 mt-1">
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
                className="pl-9 sm:w-56"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-lg border border-stone-200/80">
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
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    selectedStatus === tab.id
                      ? 'bg-white text-stone-950 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {cities.length > 0 && (
              <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-lg border border-stone-200/80 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setSelectedCity('')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    selectedCity === ''
                      ? 'bg-white text-stone-950 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Semua Kota
                </button>
                {cities.map((city) => (
                  <button
                    key={city}
                    type="button"
                    onClick={() => setSelectedCity(city)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      selectedCity === city
                        ? 'bg-white text-stone-950 shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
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
                <Skeleton className="aspect-[4/3] rounded-none" />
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
                className="h-10 px-4 rounded-lg bg-[#0EA5E9] text-white text-sm font-semibold hover:bg-[#0284C7]"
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
        <div className="border-t border-stone-200 pt-10">
          <h2 className="text-xl font-extrabold text-stone-950">Dapur UMKM Terdaftar</h2>
          <p className="text-sm text-stone-500 mt-1">
            Lihat etalase dan jadwal Open PO langsung dari masing-masing dapur rumahan.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {stores.map((store) => (
            <Link
              key={store.id}
              to={`/stores/${store.slug}`}
              className="group bg-white border border-stone-200 rounded-xl p-5 flex items-start gap-4 hover:border-stone-300 transition-colors"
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
                    {store.open_batch_count ?? 0} Batch Buka
                  </span>
                </div>
                <h3 className="text-base font-bold text-stone-950 group-hover:text-[#0EA5E9] transition-colors">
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
    </div>
  );
}
