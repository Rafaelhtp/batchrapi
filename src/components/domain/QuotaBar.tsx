import { cn } from '../../lib/utils';

export function QuotaBar({
  booked,
  max,
  label = 'Kuota PO',
  compact = false,
}: {
  booked: number;
  max: number;
  label?: string;
  compact?: boolean;
}) {
  const safeMax = Math.max(1, max);
  const safeBooked = Math.min(safeMax, Math.max(0, booked));
  const remaining = Math.max(0, safeMax - safeBooked);
  const pct = Math.round((safeBooked / safeMax) * 100);

  const isExhausted = remaining === 0;
  const isLow = !isExhausted && remaining / safeMax <= 0.25;

  const barColor = isExhausted
    ? 'bg-stone-400'
    : isLow
      ? 'bg-warn'
      : 'bg-primary';
  const trackColor = isExhausted ? 'bg-stone-200' : isLow ? 'bg-warn/20' : 'bg-leaf-100';

  const statusTextClass = isExhausted
    ? 'text-stone-500'
    : isLow
      ? 'text-warn-ink font-semibold'
      : 'text-stone-700 font-medium';

  return (
    <div className={cn('w-full', compact ? 'space-y-1' : 'space-y-1.5')}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-stone-500">{label}</span>
        <span className={cn('font-mono tabular-nums', statusTextClass)}>
          {isExhausted ? 'Kuota Penuh' : `Sisa ${remaining} dari ${safeMax}`}
        </span>
      </div>
      <div
        className={cn('w-full h-2 rounded-full overflow-hidden', trackColor)}
        role="progressbar"
        aria-valuenow={safeBooked}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-label={`${label}: terisi ${safeBooked} dari ${safeMax}`}
      >
        <div
          className={cn('h-full rounded-full transition-all duration-200', barColor)}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
