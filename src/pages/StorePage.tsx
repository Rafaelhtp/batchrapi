import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, MapPin, MessageCircle } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { BatchListItem, StoreSummary } from '../lib/types';
import { buildWhatsAppLink, formatRupiah } from '../lib/utils';
import { BatchCard } from '../components/domain/BatchCard';
import { FoodImage } from '../components/domain/FoodImage';
import { EmptyState, Skeleton } from '../components/ui/primitives';

interface StoreProduct {
  id: number;
  name: string;
  description: string;
  unit: string;
  price: number;
  image_url: string;
}

export function StorePage() {
  const { slug } = useParams<{ slug: string }>();
  const [store, setStore] = useState<StoreSummary | null>(null);
  const [batches, setBatches] = useState<BatchListItem[]>([]);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    setError('');
    apiFetch<{ store: StoreSummary; batches: BatchListItem[]; products: StoreProduct[] }>(
      `/api/stores/${encodeURIComponent(slug)}`,
    )
      .then((res) => {
        setStore(res.store);
        setBatches(res.batches);
        setProducts(res.products);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Gagal memuat profil toko.');
      })
      .finally(() => setLoading(false));
  }, [slug]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <Skeleton className="h-36 w-full" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      </div>
    );
  }

  if (error || !store) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <EmptyState
          title="Toko tidak ditemukan"
          description={error || 'URL toko UMKM yang Anda tuju tidak tersedia.'}
          action={
            <Link
              to="/"
              className="inline-flex items-center h-10 px-4 rounded-lg bg-[#0EA5E9] text-white text-sm font-semibold"
            >
              Kembali ke Beranda
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-10">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-900"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Kembali ke semua Open PO
      </Link>

      {/* Store Header */}
      <section className="bg-white border border-stone-200 rounded-xl p-6 flex flex-col sm:flex-row items-start sm:items-center gap-5">
        <FoodImage
          src={store.logo_url}
          alt={store.name}
          className="w-24 h-24 rounded-xl border border-stone-200 shrink-0"
        />
        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex items-center flex-wrap gap-2 text-xs text-stone-500">
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" />
              {store.city}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Minimal DP {store.dp_percentage}%</span>
          </div>
          <h1 className="text-2xl font-extrabold text-stone-950">{store.name}</h1>
          <p className="text-sm text-stone-600 max-w-2xl leading-relaxed">{store.description}</p>
        </div>
        {store.whatsapp && (
          <a
            href={buildWhatsAppLink(store.whatsapp, `Halo ${store.name}, saya ingin bertanya mengenai jadwal Open PO di BatchRapi.`)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-stone-300 bg-white text-sm font-semibold text-stone-800 hover:bg-stone-50 whitespace-nowrap shrink-0"
          >
            <MessageCircle className="w-4 h-4 text-emerald-600" />
            Hubungi WhatsApp
          </a>
        )}
      </section>

      {/* Store Batches */}
      <section className="space-y-4">
        <h2 className="text-xl font-extrabold text-stone-950">Jadwal Batch Open PO</h2>
        {batches.length === 0 ? (
          <EmptyState
            title="Belum ada batch PO"
            description="Toko ini belum membuka jadwal Pre-Order saat ini."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {batches.map((b) => (
              <BatchCard key={b.id} batch={b} />
            ))}
          </div>
        )}
      </section>

      {/* Catalog Menu */}
      <section className="space-y-4 border-t border-stone-200 pt-8">
        <h2 className="text-xl font-extrabold text-stone-950">Katalog Menu Dapur</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {products.map((prod) => (
            <div key={prod.id} className="bg-white border border-stone-200 rounded-xl overflow-hidden flex flex-col">
              <FoodImage src={prod.image_url} alt={prod.name} className="aspect-[4/3] w-full" />
              <div className="p-4 flex-1 flex flex-col gap-1.5">
                <h3 className="text-base font-bold text-stone-900">{prod.name}</h3>
                <p className="text-xs text-stone-600 line-clamp-2 flex-1">{prod.description}</p>
                <div className="pt-2 font-mono tabular-nums text-sm font-bold text-stone-950">
                  {formatRupiah(prod.price)}{' '}
                  <span className="text-xs font-normal text-stone-500">/ {prod.unit}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
