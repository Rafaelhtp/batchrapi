import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { BatchListItem, BatchProductItem } from '../../lib/types';
import { cn, formatRupiah, HERO_IMAGE_URL } from '../../lib/utils';
import { FoodImage } from './FoodImage';
import { QuotaBar } from './QuotaBar';

const PHOTO = { width: 1376, height: 768 };

/** Letak makanan di foto hero (0 sampai 1) dan kata untuk mencari produknya. */
const FOODS = [
  { key: 'dimsum', label: 'Dimsum', x: 0.41, y: 0.62 },
  { key: 'lapis', label: 'Lapis legit', x: 0.655, y: 0.76 },
  { key: 'pandan', label: 'Bolu pandan', x: 0.855, y: 0.54 },
];

interface Pick {
  key: string;
  label: string;
  x: number;
  y: number;
  batch: BatchListItem;
  product: BatchProductItem;
}

/** Hanya makanan yang benar-benar dijual di PO yang masih buka. */
function findPicks(batches: BatchListItem[]): Pick[] {
  const open = batches.filter((b) => b.status === 'open' && b.booked_quota < b.max_quota);
  return FOODS.flatMap((food) => {
    for (const batch of open) {
      const product = batch.products?.find((p) => p.name.toLowerCase().includes(food.key));
      if (product) return [{ ...food, batch, product }];
    }
    return [];
  });
}

/** Foto hero yang makanannya bisa diketuk untuk melihat PO-nya. */
export function HeroPhoto({ batches }: { batches: BatchListItem[] }) {
  const frame = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [chosen, setChosen] = useState<string | null>(null);
  const picks = findPicks(batches);
  const active = picks.find((p) => p.key === chosen) ?? picks[0];

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Samakan dengan object-cover object-[78%_50%] pada fotonya
  const scale = Math.max(size.width / PHOTO.width, size.height / PHOTO.height);
  const offsetX = (size.width - PHOTO.width * scale) * 0.78;
  const offsetY = (size.height - PHOTO.height * scale) * 0.5;
  // Di layar lebar, sisi kiri foto memudar di belakang teks, jadi titik di sana disembunyikan
  const minLeft = window.innerWidth >= 1024 ? size.width * 0.2 : 28;

  return (
    <>
      <div ref={frame} className="relative h-80 sm:h-96 lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[62%]">
        <img
          src={HERO_IMAGE_URL}
          alt="Dimsum ayam, kue lapis legit, bolu pandan, dan kotak pesanan di meja dapur"
          className="hero-photo w-full h-full object-cover object-[78%_50%]"
        />
        {size.width > 0 &&
          picks.map((p) => {
            const left = offsetX + p.x * PHOTO.width * scale;
            const top = offsetY + p.y * PHOTO.height * scale;
            if (left < minLeft || left > size.width - 28) return null;
            const isActive = p.key === active?.key;
            return (
              <button
                key={p.key}
                type="button"
                aria-label={`Lihat PO ${p.label}`}
                aria-pressed={isActive}
                onClick={() => setChosen(p.key)}
                style={{ left, top }}
                className="group absolute z-20 -translate-x-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center"
              >
                <span className={cn('hero-dot rounded-full bg-white shadow-lg shadow-forest/40 transition-[width,height] duration-200', isActive ? 'w-6 h-6' : 'w-5 h-5 group-hover:w-6 group-hover:h-6')}>
                  <span className={cn('block w-full h-full rounded-full border-[5px] border-white', isActive ? 'bg-primary' : 'bg-stone-400 group-hover:bg-primary')} />
                </span>
              </button>
            );
          })}
      </div>

      {active && (
        <div className="relative z-20 px-5 -mt-6 pb-24 sm:pb-28 sm:px-10 lg:absolute lg:right-8 lg:top-8 lg:m-0 lg:p-0">
          <div className="w-full sm:w-80 bg-white rounded-2xl p-3.5 shadow-lg shadow-forest/15 space-y-3">
            <Link to={`/batches/${active.batch.id}`} className="group block space-y-3" data-hero-card>
              <span className="flex items-center gap-3">
                <FoodImage src={active.product.image_url} alt="" className="w-14 h-14 rounded-xl shrink-0 overflow-hidden" />
                <span className="min-w-0 flex-1">
                  <b className="block text-sm text-stone-950 truncate group-hover:text-primary">{active.product.name}</b>
                  <span className="block text-xs text-stone-600 truncate">
                    {active.batch.store_name}, {active.batch.store_city}
                  </span>
                  <span className="block text-xs text-stone-700 mt-0.5">
                    <b className="tabular-nums text-stone-950">{formatRupiah(active.product.effective_price)}</b> per{' '}
                    {active.product.unit}
                  </span>
                </span>
              </span>
              <QuotaBar booked={active.batch.booked_quota} max={active.batch.max_quota} compact />
            </Link>
            {picks.length > 1 && (
              <div className="flex gap-1 border-t border-stone-100 pt-2.5 -mx-1" role="group" aria-label="Pilih makanan">
                {picks.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    aria-pressed={p.key === active.key}
                    onClick={() => setChosen(p.key)}
                    className={cn(
                      'flex-1 h-8 px-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors',
                      p.key === active.key ? 'bg-leaf-100 text-leaf-900' : 'text-stone-600 hover:text-stone-950',
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
