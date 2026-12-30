import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import { compatibleUnits, resolveProductCost } from '../../lib/profit';
import type { AdminProductRecord, IngredientRecord } from '../../lib/types';
import { cn, formatQty, formatRupiah } from '../../lib/utils';
import { useAuth } from '../../context/AuthContext';
import { AdminLayout } from '../../components/domain/AdminLayout';
import { FoodImage } from '../../components/domain/FoodImage';
import { QuickAddIngredient } from '../../components/domain/IngredientPriceFields';
import { PaymentUploader } from '../../components/domain/PaymentUploader';
import {
  Button,
  Dialog,
  EmptyState,
  Input,
  Label,
  Select,
  Skeleton,
  Textarea,
} from '../../components/ui/primitives';

interface RecipeRowDraft {
  ingredientId: number;
  qty: number;
  unit: string;
}

type CostMode = 'recipe' | 'estimate' | 'later';

const COST_MODES: Array<{ value: CostMode; label: string; detail: string }> = [
  { value: 'recipe', label: 'Isi resep', detail: 'Hitung untung + daftar belanja otomatis' },
  { value: 'estimate', label: 'Isi perkiraan modal', detail: 'Hitung untung saja, tanpa daftar belanja' },
  { value: 'later', label: 'Nanti saja', detail: 'Untung dan belanja belum bisa dihitung' },
];

export function AdminProductsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [products, setProducts] = useState<AdminProductRecord[]>([]);
  const [ingredients, setIngredients] = useState<IngredientRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  // Form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [unit, setUnit] = useState('pack');
  const [price, setPrice] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [yieldQty, setYieldQty] = useState(1);
  const [yieldUnit, setYieldUnit] = useState('pack');
  const [recipeNotes, setRecipeNotes] = useState('');
  const [recipeRows, setRecipeRows] = useState<RecipeRowDraft[]>([]);
  const [costMode, setCostMode] = useState<CostMode>('recipe');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [addingIngredient, setAddingIngredient] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [pRes, iRes] = await Promise.all([
        apiFetch<{ products: AdminProductRecord[] }>('/api/admin/products'),
        apiFetch<{ ingredients: IngredientRecord[] }>('/api/admin/ingredients'),
      ]);
      setProducts(pRes.products);
      setIngredients(iRes.ingredients);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memuat produk & resep.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'admin') {
      void loadData();
    }
  }, [user, loadData]);

  const openCreate = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setUnit('pack');
    setPrice('');
    setImageUrl('');
    setYieldQty(1);
    setYieldUnit('pack');
    setRecipeNotes('');
    setRecipeRows([]);
    setCostMode('recipe');
    setEstimatedCost('');
    setAddingIngredient(ingredients.length === 0);
    setModalOpen(true);
  };

  // Tautan ?tambah=1 langsung membuka formulir produk
  const formRequested = searchParams.has('tambah');
  useEffect(() => {
    if (loading || !formRequested) return;
    setSearchParams({}, { replace: true });
    openCreate();
  }, [loading, formRequested]);

  const openEdit = (p: AdminProductRecord) => {
    setEditingId(p.id);
    setName(p.name);
    setDescription(p.description);
    setUnit(p.unit);
    setPrice(String(p.price));
    setImageUrl(p.image_url);
    setYieldQty(p.recipe?.yield_qty ?? 1);
    setYieldUnit(p.recipe?.yield_unit ?? p.unit);
    setRecipeNotes(p.recipe?.notes ?? '');
    setRecipeRows(
      p.recipe?.ingredients.map((ri) => ({
        ingredientId: ri.ingredient_id,
        qty: ri.qty,
        unit: ri.unit,
      })) ?? [],
    );
    const hasRecipe = (p.recipe?.ingredients.length ?? 0) > 0;
    setCostMode(hasRecipe ? 'recipe' : p.estimated_cost ? 'estimate' : 'later');
    setEstimatedCost(p.estimated_cost ? String(p.estimated_cost) : '');
    setAddingIngredient(false);
    setModalOpen(true);
  };

  const addRecipeRow = () => {
    if (ingredients.length === 0) {
      setAddingIngredient(true);
      return;
    }
    const next = ingredients.find((i) => !recipeRows.some((r) => r.ingredientId === i.id)) ?? ingredients[0];
    setRecipeRows((prev) => [...prev, { ingredientId: next.id, qty: 0, unit: next.unit }]);
  };

  const updateRow = (idx: number, patch: Partial<RecipeRowDraft>) =>
    setRecipeRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));

  // Modal dihitung langsung saat resep diketik. Baris yang jumlahnya kosong membuat hasilnya belum ditampilkan.
  const draftCost = resolveProductCost(
    costMode === 'recipe' && recipeRows.every((r) => r.qty > 0)
      ? {
          yieldQty: Number(yieldQty),
          ingredients: recipeRows.map((r) => {
            const ing = ingredients.find((i) => i.id === r.ingredientId);
            return {
              name: ing?.name ?? 'bahan',
              qty: r.qty,
              unit: r.unit,
              stockUnit: ing?.unit ?? r.unit,
              unitCost: ing?.unit_cost ?? 0,
            };
          }),
        }
      : null,
    costMode === 'estimate' ? Math.round(Number(estimatedCost) || 0) : null,
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (costMode === 'recipe' && recipeRows.length === 0) {
      toast.error('Tambahkan minimal 1 bahan, atau pilih "Isi perkiraan modal".');
      return;
    }
    if (costMode === 'estimate' && !(Number(estimatedCost) > 0)) {
      toast.error('Isi perkiraan modal bahan per item.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name,
        description,
        unit,
        price: Number(price),
        imageUrl,
        isActive: true,
        recipe:
          costMode === 'recipe'
            ? {
                yieldQty: Number(yieldQty),
                yieldUnit: yieldUnit || unit,
                notes: recipeNotes,
                ingredients: recipeRows.map((r) => ({
                  ingredientId: Number(r.ingredientId),
                  qty: Number(r.qty),
                  unit: r.unit,
                })),
              }
            : null,
        estimatedCost: costMode === 'estimate' ? Math.round(Number(estimatedCost)) : null,
      };

      if (editingId) {
        await apiFetch(`/api/admin/products/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        toast.success('Produk & resep berhasil diperbarui.');
      } else {
        await apiFetch('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast.success('Produk & resep baru berhasil ditambahkan.');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menyimpan produk.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/admin/products/${id}`, { method: 'DELETE' });
      toast.success('Produk dihapus / diarsipkan.');
      await loadData();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menghapus produk.');
    }
  };

  return (
    <AdminLayout
      title="Produk & Resep"
      subtitle="Atur menu dan modal bahannya supaya untung dan daftar belanja dihitung otomatis."
      action={
        <Button size="sm" onClick={openCreate}>
          <Plus className="w-4 h-4" />
          Tambah Produk &amp; Resep
        </Button>
      }
    >
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
        </div>
      ) : products.length === 0 ? (
        <EmptyState
          title="Belum ada produk"
          description="Buat produk kuliner pertama Anda beserta resep atau perkiraan modalnya."
          action={<Button onClick={openCreate}>Tambah Produk Pertama</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {products.map((prod) => (
            <article
              key={prod.id}
              className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col gap-4"
            >
              <div className="flex items-start gap-4">
                <FoodImage
                  src={prod.image_url}
                  alt={prod.name}
                  className="w-24 h-20 rounded-lg border border-stone-200 shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-base font-bold text-stone-950">{prod.name}</h2>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Edit ${prod.name}`}
                        onClick={() => openEdit(prod)}
                        className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Hapus ${prod.name}`}
                        onClick={() => void handleDelete(prod.id)}
                        className="p-1.5 rounded-lg text-stone-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="text-sm font-bold font-mono tabular-nums text-primary-hover mt-0.5">
                    {formatRupiah(prod.price)} <span className="text-xs font-normal text-stone-500">/ {prod.unit}</span>
                  </div>
                  <p className="text-xs text-stone-600 line-clamp-2 mt-1">{prod.description}</p>
                </div>
              </div>

              <div className="border-t border-stone-100 pt-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-stone-800">Modal Bahan</span>
                  {prod.recipe ? (
                    <span className="text-stone-500">
                      1 resep jadi {formatQty(prod.recipe.yield_qty)} {prod.recipe.yield_unit}
                    </span>
                  ) : prod.estimated_cost ? (
                    <span className="text-stone-600">Perkiraan {formatRupiah(prod.estimated_cost)}</span>
                  ) : (
                    <span className="text-amber-700 font-semibold">Resep belum diisi</span>
                  )}
                </div>
                {prod.recipe && prod.recipe.ingredients.length > 0 && (
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs text-stone-600">
                    {prod.recipe.ingredients.map((ri) => (
                      <li key={ri.id ?? ri.ingredient_id} className="flex justify-between gap-2">
                        <span className="truncate">{ri.ingredient_name}</span>
                        <span className="font-mono tabular-nums text-stone-900 shrink-0">
                          {formatQty(ri.qty)} {ri.unit}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Dialog produk dan modal bahan */}
      <Dialog
        open={modalOpen}
        persistent
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Produk & Resep' : 'Tambah Produk & Resep'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="p-name">Nama Produk</Label>
              <Input
                id="p-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Kue Lapis Legit Spesial"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label htmlFor="p-price">Harga (Rp)</Label>
                <Input
                  id="p-price"
                  type="number"
                  inputMode="numeric"
                  min={100}
                  required
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="Contoh: 25000"
                />
                {/* Titik ribuan membuat angka nol yang kelebihan langsung terlihat */}
                {Number(price) > 0 && (
                  <p className="text-xs text-stone-500 mt-1 tabular-nums">{formatRupiah(Number(price))}</p>
                )}
                {editingId !== null && (
                  <p className="text-xs text-stone-500 mt-1">Harga baru berlaku untuk PO berikutnya.</p>
                )}
              </div>
              <div>
                <Label htmlFor="p-unit">Satuan Jual</Label>
                <Input
                  id="p-unit"
                  required
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="slice / loyang / pack"
                />
              </div>
            </div>
          </div>

          <div>
            <Label htmlFor="p-desc">Deskripsi Singkat</Label>
            <Textarea
              id="p-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Jelaskan rasa, ukuran porsi, atau keunggulan produk..."
            />
          </div>

          <PaymentUploader
            value={imageUrl}
            onChange={setImageUrl}
            label="Foto Produk (Opsional)"
          />

          <fieldset className="border-t border-stone-200 pt-4 space-y-2">
            <legend className="sr-only">Modal bahan</legend>
            <div className="text-xs font-bold text-stone-900">Modal bahan produk ini</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {COST_MODES.map((m) => (
                <label
                  key={m.value}
                  className={cn(
                    'flex sm:block gap-2.5 p-3 rounded-lg border cursor-pointer',
                    costMode === m.value ? 'border-primary bg-leaf-50/60' : 'border-stone-200 hover:bg-stone-50',
                  )}
                >
                  <input
                    type="radio"
                    name="cost-mode"
                    value={m.value}
                    checked={costMode === m.value}
                    onChange={() => setCostMode(m.value)}
                    className="accent-primary mt-0.5"
                  />
                  <span className="block sm:mt-1">
                    <span className="block text-sm font-semibold text-stone-900">{m.label}</span>
                    <span className="block text-xs text-stone-500">{m.detail}</span>
                  </span>
                </label>
              ))}
            </div>
            {costMode !== 'recipe' && recipeRows.length > 0 && (
              <p className="text-xs font-semibold text-amber-700">
                Resep yang sudah tersimpan akan dihapus jika produk disimpan dengan pilihan ini.
              </p>
            )}
          </fieldset>

          {costMode === 'estimate' && (
            <div>
              <Label htmlFor="p-est">Perkiraan modal bahan per {unit || 'item'} (Rp)</Label>
              <Input
                id="p-est"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
                placeholder="Contoh: 15000"
              />
              <p className="text-xs text-stone-500 mt-1">
                Kira-kira saja dulu: total belanja bahan dibagi jumlah yang jadi.
              </p>
            </div>
          )}

          {costMode === 'recipe' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="r-yqty">1 resep jadi berapa?</Label>
                  <Input
                    id="r-yqty"
                    type="number"
                    step="any"
                    min={0.1}
                    required
                    value={yieldQty}
                    onChange={(e) => setYieldQty(Number(e.target.value))}
                  />
                </div>
                <div>
                  <Label htmlFor="r-yunit">Satuannya</Label>
                  <Input
                    id="r-yunit"
                    required
                    value={yieldUnit}
                    onChange={(e) => setYieldUnit(e.target.value)}
                    placeholder="slice / loyang / pack"
                  />
                </div>
              </div>

              {recipeRows.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-stone-700">Bahan untuk 1 resep</div>
                  {recipeRows.map((row, idx) => {
                    const ing = ingredients.find((i) => i.id === row.ingredientId);
                    return (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <Select
                          aria-label="Pilih bahan"
                          value={row.ingredientId}
                          onChange={(e) => {
                            const next = ingredients.find((i) => i.id === Number(e.target.value));
                            if (!next) return;
                            updateRow(idx, { ingredientId: next.id, unit: next.unit });
                          }}
                          className="col-span-12 sm:col-span-6 h-9 text-xs"
                        >
                          {ingredients.map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.name}
                            </option>
                          ))}
                        </Select>
                        <Input
                          type="number"
                          step="any"
                          min={0.001}
                          required
                          aria-label={`Jumlah ${ing?.name ?? 'bahan'}`}
                          value={row.qty || ''}
                          onChange={(e) => updateRow(idx, { qty: Number(e.target.value) })}
                          className="col-span-6 sm:col-span-3 h-9 text-xs"
                          placeholder="Jumlah"
                        />
                        <Select
                          aria-label={`Satuan ${ing?.name ?? 'bahan'}`}
                          value={row.unit}
                          onChange={(e) => updateRow(idx, { unit: e.target.value })}
                          className="col-span-5 sm:col-span-2 h-9 text-xs px-2"
                        >
                          {[...new Set([row.unit, ...compatibleUnits(ing?.unit ?? row.unit)])].map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </Select>
                        <button
                          type="button"
                          aria-label={`Hapus ${ing?.name ?? 'bahan'} dari resep`}
                          onClick={() => setRecipeRows((prev) => prev.filter((_, i) => i !== idx))}
                          className="col-span-1 h-9 flex items-center justify-center text-stone-400 hover:text-red-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {addingIngredient ? (
                <QuickAddIngredient
                  onCancel={() => setAddingIngredient(false)}
                  onCreated={(ing) => {
                    setIngredients((prev) => [...prev, ing]);
                    setRecipeRows((prev) => [...prev, { ingredientId: ing.id, qty: 0, unit: ing.unit }]);
                    setAddingIngredient(false);
                  }}
                />
              ) : (
                <div className="flex flex-wrap gap-2">
                  {ingredients.length > 0 && (
                    <Button size="sm" variant="outline" onClick={addRecipeRow}>
                      <Plus className="w-3.5 h-3.5" />
                      Pilih Bahan
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => setAddingIngredient(true)}>
                    <Plus className="w-3.5 h-3.5" />
                    Bahan Baru
                  </Button>
                </div>
              )}
            </div>
          )}

          {draftCost.hpp !== null && costMode !== 'later' && (
            <p role="status" className="p-3 rounded-lg bg-stone-50 border border-stone-200 text-sm text-stone-700">
              Modal bahan <strong>{formatRupiah(draftCost.hpp)}</strong> per {unit || 'item'}.{' '}
              {!price ? (
                'Isi harga jual untuk melihat selisihnya.'
              ) : Number(price) > draftCost.hpp ? (
                <>
                  Selisih dengan harga jual:{' '}
                  <strong className="text-emerald-700">{formatRupiah(Number(price) - draftCost.hpp)}</strong>, sebelum biaya
                  operasional.
                </>
              ) : (
                <strong className="text-red-700">Harga jual belum menutup modal bahan.</strong>
              )}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Produk'}
            </Button>
          </div>
        </form>
      </Dialog>
    </AdminLayout>
  );
}
