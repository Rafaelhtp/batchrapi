import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { BatchListItem } from '../../lib/types';
import { BATCH_STATUS_META, formatDateWIB, formatRupiah } from '../../lib/utils';
import { CountdownTimer } from './CountdownTimer';
import { FoodImage } from './FoodImage';
import { QuotaBar } from './QuotaBar';

export function BatchCard({ batch }: { batch: BatchListItem }) {
  const coverImage = batch.products?.[0]?.image_url ?? '';
  const minPrice =
    batch.products && batch.products.length > 0
      ? Math.min(...batch.products.map((p) => p.effective_price))
      : 0;
  const statusMeta = BATCH_STATUS_META[batch.status];
  const remaining = Math.max(0, batch.max_quota - batch.booked_quota);

  return (
    <article className="group bg-white border border-stone-200 rounded-xl overflow-hidden flex flex-col transition-[border-color,box-shadow] duration-200 hover:border-leaf-200 hover:shadow-lg hover:shadow-forest/5">
      <Link to={`/batches/${batch.id}`} className="block relative aspect-[4/3] m-3 mb-0 rounded-xl overflow-hidden bg-stone-100">
        <FoodImage
          src={coverImage}
          alt={batch.name}
          className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <span className={`status-pill absolute top-3 left-3 ${statusMeta.textClass}`}>{statusMeta.label}</span>
      </Link>

      <div className="p-5 flex-1 flex flex-col gap-3">
        <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-stone-500">
          <Link
            to={`/stores/${batch.store_slug}`}
            className="font-semibold text-stone-700 hover:text-primary transition-colors"
          >
            {batch.store_name}
          </Link>
          <span aria-hidden="true">·</span>
          <span>{batch.store_city}</span>
        </div>

        <Link to={`/batches/${batch.id}`} className="block">
          <h3 className="text-lg font-bold text-stone-950 group-hover:text-primary transition-colors line-clamp-2 leading-snug">
            {batch.name}
          </h3>
        </Link>

        <div className="text-xs text-stone-500 space-y-1">
          <div>Ambil: {formatDateWIB(batch.pickup_start)}</div>
          <CountdownTimer targetIso={batch.close_at} status={batch.status} />
        </div>

        <div className="pt-1">
          <QuotaBar booked={batch.booked_quota} max={batch.max_quota} compact />
        </div>

        <div className="mt-auto pt-3 border-t border-stone-100 flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] text-stone-500">Mulai dari</div>
            <div className="text-lg leading-tight font-bold font-mono tabular-nums text-stone-950">
              {minPrice > 0 ? formatRupiah(minPrice) : '-'}
            </div>
          </div>
          <Link
            to={`/batches/${batch.id}`}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold rounded-full bg-primary text-white hover:bg-primary-hover transition-colors whitespace-nowrap shrink-0"
          >
            <span>{batch.status === 'open' && remaining > 0 ? 'Pesan PO' : 'Lihat Detail'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </article>
  );
}
