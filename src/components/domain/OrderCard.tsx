import type React from 'react';
import type { OrderSource, OrderStatus } from '../../lib/types';
import { formatRupiah, getOrderStatusMeta } from '../../lib/utils';

export interface OrderCardData {
  code: string;
  status: OrderStatus;
  has_pending_proof: number;
  total_amount: number;
  paid_amount: number;
  pickup_code: string;
  buyer_name: string;
  source: OrderSource;
}

/** Satu pesanan untuk layar HP, tempat tabel pesanan terlalu lebar untuk dibaca. */
export function OrderCard({
  order,
  info,
  actions,
}: {
  order: OrderCardData;
  info: React.ReactNode;
  actions: React.ReactNode;
}) {
  const meta = getOrderStatusMeta(order.status, Boolean(order.has_pending_proof));
  return (
    <li className="p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-base font-bold text-stone-900">{order.buyer_name}</div>
          <div className="text-xs text-stone-500 tabular-nums">
            {order.code}
            {order.source === 'whatsapp' && <span className="font-semibold text-emerald-700"> · WhatsApp</span>}
          </div>
        </div>
        <span className={`status-pill shrink-0 ${meta.textClass}`}>{meta.label}</span>
      </div>
      <div className="text-xs text-stone-600">{info}</div>
      <dl className="flex items-end justify-between gap-3 text-xs text-stone-500 tabular-nums">
        <div>
          <dt>Terbayar</dt>
          <dd>
            <strong className="text-sm text-stone-900">{formatRupiah(order.paid_amount)}</strong> dari{' '}
            {formatRupiah(order.total_amount)}
          </dd>
        </div>
        <div className="text-right">
          <dt>Kode ambil</dt>
          <dd className="text-sm font-bold text-stone-900">{order.pickup_code}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center gap-2">{actions}</div>
    </li>
  );
}
