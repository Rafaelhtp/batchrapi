import { Check, Clock } from 'lucide-react';
import type { PickupSlot } from '../../lib/types';
import { cn, formatDateWIB, formatTimeWIB } from '../../lib/utils';

export function PickupSlotPicker({
  slots,
  selectedSlotId,
  onSelect,
  readOnly = false,
}: {
  slots: PickupSlot[];
  selectedSlotId: number | null;
  onSelect?: (slotId: number) => void;
  readOnly?: boolean;
}) {
  if (slots.length === 0) {
    return (
      <p className="text-sm text-stone-500 py-3">
        Belum ada slot pengambilan yang dijadwalkan untuk batch ini.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" role="radiogroup" aria-label="Pilih jam pengambilan">
      {slots.map((slot) => {
        const remaining = Math.max(0, slot.capacity - slot.booked_count);
        const isFull = remaining === 0;
        const isSelected = selectedSlotId === slot.id;

        return (
          <button
            key={slot.id}
            type="button"
            disabled={readOnly || isFull}
            onClick={() => onSelect?.(slot.id)}
            role="radio"
            aria-checked={isSelected}
            className={cn(
              'text-left p-3.5 rounded-xl border transition-all duration-150 flex flex-col gap-1.5',
              isFull
                ? 'bg-stone-100 border-stone-200 text-stone-400 cursor-not-allowed'
                : isSelected
                  ? 'bg-sky-50/70 border-[#0EA5E9] ring-1 ring-[#0EA5E9]'
                  : 'bg-white border-stone-200 hover:border-stone-300',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500">
                <Clock className="w-3.5 h-3.5" />
                {formatDateWIB(slot.start_time)}
              </span>
              {isSelected && <Check className="w-4 h-4 text-[#0EA5E9] shrink-0" />}
            </div>

            <div className="text-sm font-bold font-mono tabular-nums text-stone-900">
              {formatTimeWIB(slot.start_time).replace(' WIB', '')} – {formatTimeWIB(slot.end_time)}
            </div>

            <div className="text-xs font-mono tabular-nums">
              {isFull ? (
                <span className="font-semibold text-red-600">Penuh ({slot.booked_count}/{slot.capacity})</span>
              ) : (
                <span className="text-stone-600">
                  Tersisa <strong className="text-stone-900">{remaining}</strong> dari {slot.capacity} slot
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
