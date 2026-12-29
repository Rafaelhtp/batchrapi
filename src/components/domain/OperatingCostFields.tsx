import type { OperatingCosts } from '../../lib/types';
import { formatRupiah } from '../../lib/utils';
import { Input, Label } from '../ui/primitives';

export const EMPTY_COSTS: OperatingCosts = { utilities: 0, labor: 0, other: 0 };

export const totalCosts = (c: OperatingCosts) => c.utilities + c.labor + c.other;

const FIELDS: Array<{ key: keyof OperatingCosts; label: string; placeholder: string }> = [
  { key: 'utilities', label: 'Gas & listrik', placeholder: '30000' },
  { key: 'labor', label: 'Upah / tenaga', placeholder: '50000' },
  { key: 'other', label: 'Bensin & lainnya', placeholder: '20000' },
];

export function OperatingCostFields({
  value,
  onChange,
  idPrefix,
}: {
  value: OperatingCosts;
  onChange: (next: OperatingCosts) => void;
  idPrefix: string;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-semibold text-stone-700">
        Biaya Operasional PO Ini (di luar bahan)
      </legend>
      <p className="text-xs text-stone-500">
        Isi total untuk satu PO, bukan per item. Belanja bahan tidak perlu diisi di sini karena sudah dihitung
        otomatis.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {FIELDS.map((f) => (
          <div key={f.key}>
            <Label htmlFor={`${idPrefix}-${f.key}`}>{f.label} (Rp)</Label>
            <Input
              id={`${idPrefix}-${f.key}`}
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={value[f.key] || ''}
              onChange={(e) =>
                onChange({ ...value, [f.key]: Math.max(0, Math.round(Number(e.target.value) || 0)) })
              }
              placeholder={`Contoh: ${f.placeholder}`}
            />
          </div>
        ))}
      </div>
      <p className="text-xs text-stone-700">
        Total biaya operasional: <strong className="tabular-nums">{formatRupiah(totalCosts(value))}</strong>
      </p>
    </fieldset>
  );
}
