import { useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { pickOpenPos } from '../../lib/openPo';
import type { BatchListItem } from '../../lib/types';
import { formatRupiah, HERO_IMAGE_URL } from '../../lib/utils';
import { CountdownTimer } from './CountdownTimer';
import { FoodImage } from './FoodImage';
import { QuotaBar } from './QuotaBar';

/** Foto suasana di beranda, dengan kartu PO yang sedang buka dari dapur mana pun. */
export function HeroPhoto({ batches }: { batches: BatchListItem[] }) {
  return (
    <>
      <div className="relative h-80 sm:h-96 lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[62%]">
        <img
          src={HERO_IMAGE_URL}
          alt="Aneka masakan rumahan dan kotak pesanan di meja dapur"
          className="hero-photo w-full h-full object-cover object-[78%_50%]"
        />
      </div>
      <OpenPoCard batches={batches} />
    </>
  );
}

function OpenPoCard({ batches }: { batches: BatchListItem[] }) {
  const [index, setIndex] = useState(0);
  const items = pickOpenPos(batches, Date.now());

  // Tanpa PO yang buka, foto tetap tampil dan ruang kartunya diganti jarak biasa
  if (items.length === 0) return <div className="pb-20 lg:hidden" />;

  const position = index % items.length;
  const batch = items[position];
  const products = batch.products ?? [];
  const minPrice = Math.min(...products.map((p) => p.effective_price));
  const step = (delta: number) => setIndex((position + delta + items.length) % items.length);

  return (
    <section
      aria-label="PO yang sedang buka"
      className="relative z-20 px-5 -mt-6 pb-24 sm:pb-28 sm:px-10 lg:absolute lg:right-8 lg:top-8 lg:m-0 lg:p-0"
    >
      <div className="w-full sm:w-80 bg-white rounded-2xl p-3.5 shadow-lg shadow-forest/15 space-y-3">
        <div className="flex items-center justify-between gap-2 min-h-8">
          <h2 className="text-xs font-bold text-primary">PO sedang buka</h2>
          {items.length > 1 && (
            <div className="flex items-center gap-1 text-xs text-stone-600 tabular-nums">
              <ArrowButton label="PO sebelumnya" onClick={() => step(-1)}>
                <ChevronLeft className="w-4 h-4" />
              </ArrowButton>
              <span aria-live="polite">
                {position + 1} dari {items.length}
              </span>
              <ArrowButton label="PO berikutnya" onClick={() => step(1)}>
                <ChevronRight className="w-4 h-4" />
              </ArrowButton>
            </div>
          )}
        </div>

        <Link to={`/batches/${batch.id}`} className="group block space-y-3">
          <span className="flex items-center gap-3">
            <FoodImage
              key={batch.id}
              src={products[0].image_url}
              alt=""
              className="w-14 h-14 rounded-xl shrink-0 overflow-hidden"
            />
            <span className="min-w-0 flex-1">
              <b className="block text-sm text-stone-950 truncate group-hover:text-primary">{batch.store_name}</b>
              <span className="block text-xs text-stone-600 truncate">{products.map((p) => p.name).join(', ')}</span>
              <span className="block text-xs text-stone-700 mt-0.5">
                Mulai <b className="tabular-nums text-stone-950">{formatRupiah(minPrice)}</b> · {batch.store_city}
              </span>
            </span>
          </span>
          <QuotaBar booked={batch.booked_quota} max={batch.max_quota} compact />
          <CountdownTimer targetIso={batch.close_at} status={batch.status} />
        </Link>
      </div>
    </section>
  );
}

function ArrowButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="w-8 h-8 rounded-full flex items-center justify-center text-stone-600 hover:bg-leaf-100 hover:text-primary transition-colors"
    >
      {children}
    </button>
  );
}
