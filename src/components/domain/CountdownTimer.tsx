import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { cn } from '../../lib/utils';

function formatDiff(diffMs: number): string {
  if (diffMs <= 0) return 'PO Berakhir';
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');

  if (days > 0) {
    return `${days}h ${hh}:${mm}:${ss}`;
  }
  return `${hh}:${mm}:${ss}`;
}

export function CountdownTimer({
  targetIso,
  status,
  className,
}: {
  targetIso: string;
  status: string;
  className?: string;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (status !== 'open') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  if (status !== 'open') {
    return (
      <span className={cn('inline-flex items-center gap-1.5 text-xs text-stone-500 font-mono tabular-nums', className)}>
        <Clock className="w-3.5 h-3.5 text-stone-400 shrink-0" />
        <span>PO Ditutup</span>
      </span>
    );
  }

  const diffMs = Date.parse(targetIso) - nowMs;
  const isUrgent = diffMs > 0 && diffMs <= 3600 * 1000;
  const isEnded = diffMs <= 0;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-mono tabular-nums',
        isEnded
          ? 'text-stone-500'
          : isUrgent
            ? 'text-[#EA580C] font-semibold'
            : 'text-stone-700 font-medium',
        className,
      )}
    >
      <Clock className={cn('w-3.5 h-3.5 shrink-0', isUrgent ? 'text-[#F97316]' : 'text-stone-400')} />
      <span>{isEnded ? 'PO Berakhir' : `Tutup dalam ${formatDiff(diffMs)}`}</span>
    </span>
  );
}
