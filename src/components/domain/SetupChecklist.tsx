import { Link } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import { isSetupStepDone, nextSetupStep, SETUP_STEPS, type StoreSetup } from '../../lib/setup';
import { cn } from '../../lib/utils';

/** Langkah awal penjual baru. Hanya langkah berikutnya yang punya tombol, supaya urutannya jelas. */
export function SetupChecklist({ setup }: { setup: StoreSetup }) {
  const next = nextSetupStep(setup);
  return (
    <ol className="divide-y divide-stone-100">
      {SETUP_STEPS.map((step, i) => {
        const done = isSetupStepDone(setup, step.id);
        const active = step.id === next;
        return (
          <li
            key={step.id}
            aria-current={active ? 'step' : undefined}
            className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              <span
                className={cn(
                  'w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold tabular-nums shrink-0',
                  done ? 'bg-leaf-100 text-primary' : active ? 'bg-primary text-white' : 'bg-stone-100 text-stone-500',
                )}
              >
                {done ? <Check className="w-4 h-4" aria-label="Selesai" /> : i + 1}
              </span>
              <div>
                <div className={cn('text-sm font-bold', done || active ? 'text-stone-900' : 'text-stone-500')}>
                  {step.title}
                </div>
                <p className="text-xs text-stone-500 mt-0.5">{step.detail}</p>
              </div>
            </div>
            {active && (
              <Link
                to={step.href}
                className="ml-10 sm:ml-0 self-start sm:self-auto inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-primary text-white text-xs font-semibold hover:bg-primary-hover whitespace-nowrap shrink-0"
              >
                {step.action}
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            )}
          </li>
        );
      })}
    </ol>
  );
}
