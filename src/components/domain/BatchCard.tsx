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
    <article className="group bg-white border border-stone-200 rounded-xl overflow-hidden flex flex-col transition-all duration-150 hover:-translate-y-0.5 hover:border-stone-300">
      <Link to={`/batches/${batch.id}`} className="block relative aspect-[4/3] overflow-hidden bg-stone-100">
        <FoodImage
          src={coverImage}
          alt={batch.name}
          className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </Link>

      <div className="p-5 flex-1 flex flex-col gap-3">
        {/* Clean unboxed typographic metadata */}
        <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-stone-500">
          <Link
            to={`/stores/${batch.store_slug}`}
            className="font-semibold text-stone-700 hover:text-[#0EA5E9] transition-colors"
          >
            {batch.store_name}
          </Link>
          <span aria-hidden="true">·</span>
          <span>{batch.store_city}</span>
          <span aria-hidden="true">·</span>
          <span className={`font-semibold ${statusMeta.textClass}`}>{statusMeta.label}</span>
        </div>

        <Link to={`/batches/${batch.id}`} className="block">
          <h3 className="text-base font-bold text-stone-900 group-hover:text-[#0EA5E9] transition-colors line-clamp-2 leading-snug">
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
            <div className="text-sm font-bold font-mono tabular-nums text-stone-900">
              {minPrice > 0 ? formatRupiah(minPrice) : '-'}
            </div>
          </div>
          <Link
            to={`/batches/${batch.id}`}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold rounded-lg bg-[#0EA5E9] text-white hover:bg-[#0284C7] transition-colors whitespace-nowrap shrink-0"
          >
            <span>{batch.status === 'open' && remaining > 0 ? 'Pesan PO' : 'Lihat Detail'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </article>
  );
}
