import React, { useState } from 'react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import { PACK_UNITS, smallestUnit, unitCostFromPack } from '../../lib/profit';
import type { IngredientRecord } from '../../lib/types';
import { formatUnitPrice } from '../../lib/utils';
import { Button, Input, Label, Select } from '../ui/primitives';

export interface PackDraft {
  qty: string;
  unit: string;
  price: string;
}

export const EMPTY_PACK: PackDraft = { qty: '1', unit: 'kg', price: '' };

export const toPack = (d: PackDraft) => ({
  qty: Number(d.qty) || 0,
  unit: d.unit,
  price: Math.round(Number(d.price) || 0),
});

/** Harga ditulis seperti di struk belanja (mis. 1 kg Rp14.500); harga per gram dihitung sistem. */
export function PackPriceFields({
  value,
  onChange,
  stockUnit,
  idPrefix,
}: {
  value: PackDraft;
  onChange: (next: PackDraft) => void;
  stockUnit: string;
  idPrefix: string;
}) {
  const pack = toPack(value);
  const unitCost = pack.price > 0 ? unitCostFromPack(pack, stockUnit) : null;
  const units = PACK_UNITS.includes(value.unit) ? PACK_UNITS : [value.unit, ...PACK_UNITS];

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-[1fr_1.3fr_1.8fr] gap-2">
        <div>
          <Label htmlFor={`${idPrefix}-qty`}>Beli berapa?</Label>
          <Input
            id={`${idPrefix}-qty`}
            type="number"
            step="any"
            min={0}
            value={value.qty}
            onChange={(e) => onChange({ ...value, qty: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor={`${idPrefix}-unit`}>Satuan</Label>
          <Select
            id={`${idPrefix}-unit`}
            value={value.unit}
            onChange={(e) => onChange({ ...value, unit: e.target.value })}
          >
            {units.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor={`${idPrefix}-price`}>Harganya (Rp)</Label>
          <Input
            id={`${idPrefix}-price`}
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={value.price}
            onChange={(e) => onChange({ ...value, price: e.target.value })}
            placeholder="14500"
          />
        </div>
      </div>
      <p className="text-xs text-stone-500" aria-live="polite">
        {unitCost !== null
          ? `Dihitung otomatis: ${formatUnitPrice(unitCost)} per ${stockUnit}`
          : 'Isi seperti di struk belanja, misalnya 1 kg Rp14.500.'}
      </p>
    </div>
  );
}

/** Menambah bahan tanpa meninggalkan form resep. Memakai div karena berada di dalam form lain. */
export function QuickAddIngredient({
  onCreated,
  onCancel,
}: {
  onCreated: (ingredient: IngredientRecord) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [pack, setPack] = useState<PackDraft>(EMPTY_PACK);
  const [saving, setSaving] = useState(false);
  const stockUnit = smallestUnit(pack.unit);

  const save = async () => {
    if (saving) return;
    if (name.trim().length < 2 || toPack(pack).price <= 0 || toPack(pack).qty <= 0) {
      toast.error('Isi nama bahan, jumlah beli, dan harganya.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ ingredient: IngredientRecord }>('/api/admin/ingredients', {
        method: 'POST',
        body: JSON.stringify({ name, unit: stockUnit, currentStock: 0, pack: toPack(pack) }),
      });
      toast.success(`${res.ingredient.name} ditambahkan.`);
      onCreated(res.ingredient);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menambah bahan.');
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      void save();
    }
  };

  return (
    <div
      role="group"
      aria-label="Tambah bahan baru"
      onKeyDown={handleKeyDown}
      className="p-3 rounded-lg border border-leaf-200 bg-leaf-50/50 space-y-3"
    >
      <div>
        <Label htmlFor="qi-name">Nama bahan baru</Label>
        <Input
          id="qi-name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Contoh: Tepung terigu"
        />
      </div>
      <PackPriceFields value={pack} onChange={setPack} stockUnit={stockUnit} idPrefix="qi" />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" onClick={onCancel}>
          Batal
        </Button>
        <Button size="sm" disabled={saving} onClick={() => void save()}>
          {saving ? 'Menyimpan...' : 'Simpan Bahan'}
        </Button>
      </div>
    </div>
  );
}
