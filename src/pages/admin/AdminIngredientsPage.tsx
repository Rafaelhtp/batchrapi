import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import type { IngredientRecord } from '../../lib/types';
import { compatibleUnits, smallestUnit } from '../../lib/profit';
import { formatQty, formatRupiah, formatUnitPrice } from '../../lib/utils';
import { useAuth } from '../../context/AuthContext';
import { AdminLayout } from '../../components/domain/AdminLayout';
import {
  EMPTY_PACK,
  PackPriceFields,
  toPack,
  type PackDraft,
} from '../../components/domain/IngredientPriceFields';
import { Button, Dialog, EmptyState, Input, Label, Select, Skeleton } from '../../components/ui/primitives';

export function AdminIngredientsPage() {
  const { user } = useAuth();
  const [ingredients, setIngredients] = useState<IngredientRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [opnameMode, setOpnameMode] = useState(false);
  const [opnameDraft, setOpnameDraft] = useState<Record<number, string>>({});
  const [savingOpname, setSavingOpname] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('gram');
  const [currentStock, setCurrentStock] = useState(0);
  const [pack, setPack] = useState<PackDraft>(EMPTY_PACK);
  const [saving, setSaving] = useState(false);

  const loadIngredients = useCallback(async () => {
    try {
      const res = await apiFetch<{ ingredients: IngredientRecord[] }>('/api/admin/ingredients');
      setIngredients(res.ingredients);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memuat bahan baku.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'admin') {
      void loadIngredients();
    }
  }, [user, loadIngredients]);

  const startOpname = () => {
    const map: Record<number, string> = {};
    for (const ing of ingredients) {
      map[ing.id] = String(ing.current_stock);
    }
    setOpnameDraft(map);
    setOpnameMode(true);
  };

  const handleSaveOpname = async () => {
    const adjustments = Object.entries(opnameDraft).map(([id, val]) => ({
      ingredientId: Number(id),
      currentStock: Math.max(0, Number(val) || 0),
    }));
    setSavingOpname(true);
    try {
      await apiFetch('/api/admin/ingredients/stock-opname', {
        method: 'POST',
        body: JSON.stringify({ adjustments }),
      });
      toast.success('Stok berhasil diperbarui!');
      setOpnameMode(false);
      await loadIngredients();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memperbarui stok.');
    } finally {
      setSavingOpname(false);
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setName('');
    setUnit('gram');
    setCurrentStock(0);
    setPack(EMPTY_PACK);
    setModalOpen(true);
  };

  const openEdit = (ing: IngredientRecord) => {
    setEditingId(ing.id);
    setName(ing.name);
    setUnit(ing.unit);
    setCurrentStock(ing.current_stock);
    // Data lama hanya punya harga per satuan; tampilkan per 1.000 gram/ml agar mudah dibaca.
    const legacyQty = ing.unit === 'gram' || ing.unit === 'ml' ? 1000 : 1;
    setPack({
      qty: String(ing.pack_qty ?? legacyQty),
      unit: ing.pack_unit ?? ing.unit,
      price: String(ing.pack_price ?? Math.round(ing.unit_cost * legacyQty)),
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name,
        unit,
        currentStock: Number(currentStock),
        pack: toPack(pack),
      };
      if (editingId) {
        await apiFetch(`/api/admin/ingredients/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        toast.success('Bahan baku berhasil diperbarui.');
      } else {
        await apiFetch('/api/admin/ingredients', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast.success('Bahan baku baru ditambahkan.');
      }
      setModalOpen(false);
      await loadIngredients();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menyimpan bahan baku.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/admin/ingredients/${id}`, { method: 'DELETE' });
      toast.success('Bahan baku dihapus.');
      await loadIngredients();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Bahan baku gagal dihapus.');
    }
  };

  return (
    <AdminLayout
      title="Bahan & Stok"
      subtitle="Catat harga beli dan stok bahan supaya modal dan daftar belanja akurat."
      action={
        <div className="flex items-center gap-2">
          {opnameMode ? (
            <>
              <Button size="sm" variant="outline" onClick={() => setOpnameMode(false)}>
                Batal
              </Button>
              <Button size="sm" variant="accent" disabled={savingOpname} onClick={() => void handleSaveOpname()}>
                <Save className="w-4 h-4" />
                {savingOpname ? 'Menyimpan...' : 'Simpan Stok'}
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="outline" onClick={startOpname} disabled={ingredients.length === 0}>
                <ClipboardCheck className="w-4 h-4" />
                Perbarui Stok
              </Button>
              <Button size="sm" onClick={openCreate}>
                <Plus className="w-4 h-4" />
                Tambah Bahan
              </Button>
            </>
          )}
        </div>
      }
    >
      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : ingredients.length === 0 ? (
        <EmptyState
          title="Belum ada data bahan baku"
          description="Tambahkan bahan baku dapur beserta satuan dan harga agar bisa disusun ke dalam resep produk."
          action={<Button onClick={openCreate}>Tambah Bahan Pertama</Button>}
        />
      ) : (
        <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-left text-xs font-semibold text-stone-600">
                  <th className="py-3 px-4">Nama Bahan</th>
                  <th className="py-3 px-4 text-right">Stok Saat Ini</th>
                  <th className="py-3 px-4 text-right">Harga Beli</th>
                  <th className="py-3 px-4 text-right">Nilai Stok</th>
                  {!opnameMode && <th className="py-3 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {ingredients.map((ing) => (
                  <tr key={ing.id} className="hover:bg-stone-50">
                    <td className="py-3 px-4 font-semibold text-stone-900">
                      {ing.name} <span className="text-xs font-normal text-stone-500">({ing.unit})</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {opnameMode ? (
                        <Input
                          type="number"
                          step="any"
                          min={0}
                          aria-label={`Stok baru ${ing.name}`}
                          value={opnameDraft[ing.id] ?? ''}
                          onChange={(e) =>
                            setOpnameDraft((prev) => ({ ...prev, [ing.id]: e.target.value }))
                          }
                          className="w-28 ml-auto h-8 text-right font-mono text-xs"
                        />
                      ) : (
                        <span className="font-semibold text-stone-900">
                          {formatQty(ing.current_stock)} {ing.unit}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-600">
                      {ing.pack_price !== null && ing.pack_qty !== null ? (
                        <>
                          {formatRupiah(ing.pack_price)} / {formatQty(ing.pack_qty)} {ing.pack_unit}
                          <div className="text-xs text-stone-400">
                            {formatUnitPrice(ing.unit_cost)} per {ing.unit}
                          </div>
                        </>
                      ) : (
                        <>
                          {formatUnitPrice(ing.unit_cost)} / {ing.unit}
                        </>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-stone-900">
                      {formatRupiah(Math.round(ing.current_stock * ing.unit_cost))}
                    </td>
                    {!opnameMode && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          aria-label={`Edit ${ing.name}`}
                          onClick={() => openEdit(ing)}
                          className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 inline-flex"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Hapus ${ing.name}`}
                          onClick={() => void handleDelete(ing.id)}
                          className="p-1.5 rounded-lg text-stone-400 hover:bg-red-50 hover:text-red-600 inline-flex ml-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Dialog
        open={modalOpen}
        persistent
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Bahan Baku' : 'Tambah Bahan Baku Baru'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <Label htmlFor="ing-name">Nama Bahan</Label>
            <Input
              id="ing-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Mentega Wijsman"
            />
          </div>
          <PackPriceFields
            value={pack}
            onChange={(next) => {
              setPack(next);
              // Satuan stok ikut menyesuaikan jika tidak lagi cocok dengan satuan beli.
              if (!compatibleUnits(next.unit).includes(unit)) setUnit(smallestUnit(next.unit));
            }}
            stockUnit={unit}
            idPrefix="ing-pack"
          />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="ing-stock">Stok Saat Ini</Label>
              <Input
                id="ing-stock"
                type="number"
                step="any"
                min={0}
                required
                value={currentStock}
                onChange={(e) => setCurrentStock(Number(e.target.value))}
              />
            </div>
            <div>
              <Label htmlFor="ing-unit">Satuan Stok</Label>
              <Select id="ing-unit" value={unit} onChange={(e) => setUnit(e.target.value)}>
                {[...new Set([unit, ...compatibleUnits(pack.unit)])].map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </form>
      </Dialog>
    </AdminLayout>
  );
}
