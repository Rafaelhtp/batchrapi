import { Check } from 'lucide-react';
import type { OrderStatus } from '../../lib/types';
import { cn } from '../../lib/utils';

const STEPS: Array<{ key: OrderStatus; label: string }> = [
  { key: 'pending_payment', label: 'Menunggu Bayar' },
  { key: 'dp_paid', label: 'DP Diterima' },
  { key: 'paid', label: 'Lunas' },
  { key: 'ready', label: 'Siap Diambil' },
  { key: 'picked_up', label: 'Sudah Diambil' },
];

const ORDER_INDEX: Record<OrderStatus, number> = {
  pending_payment: 0,
  dp_paid: 1,
  paid: 2,
  ready: 3,
  picked_up: 4,
  cancelled: -1,
};

export function OrderStatusTimeline({
  status,
  paymentMode = 'dp',
  hasPendingProof = false,
}: {
  status: OrderStatus;
  paymentMode?: 'dp' | 'full';
  hasPendingProof?: boolean;
}) {
  if (status === 'cancelled') {
    return (
      <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
        Pesanan ini telah dibatalkan.
      </div>
    );
  }

  const visibleSteps = paymentMode === 'full' ? STEPS.filter((s) => s.key !== 'dp_paid') : STEPS;
  const currentIdx = ORDER_INDEX[status];

  return (
    <ol className="grid grid-cols-2 sm:grid-cols-5 gap-3" aria-label="Progres status pesanan">
      {visibleSteps.map((step, i) => {
        const stepIdx = ORDER_INDEX[step.key];
        const isDone = currentIdx > stepIdx || (status === 'picked_up' && step.key === 'picked_up');
        const isActive = currentIdx === stepIdx && status !== 'picked_up';

        return (
          <li
            key={step.key}
            className={cn(
              'p-3 rounded-xl border flex items-center gap-2.5 transition-colors',
              isDone
                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                : isActive
                  ? 'bg-leaf-50 border-primary text-leaf-950'
                  : 'bg-white border-stone-200 text-stone-400',
            )}
          >
            <span
              className={cn(
                'w-6 h-6 rounded-full flex items-center justify-center text-xs font-mono font-bold shrink-0',
                isDone
                  ? 'bg-emerald-600 text-white'
                  : isActive
                    ? 'bg-primary text-white'
                    : 'bg-stone-100 text-stone-500',
              )}
            >
              {isDone ? <Check className="w-3.5 h-3.5" /> : i + 1}
            </span>
            <span className="text-xs font-semibold leading-tight">
              {isActive && step.key === 'pending_payment' && hasPendingProof ? 'Bukti Sedang Dicek' : step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
