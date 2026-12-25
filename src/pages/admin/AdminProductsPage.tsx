import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import type { AdminProductRecord, IngredientRecord } from '../../lib/types';
import { formatQty, formatRupiah } from '../../lib/utils';
import { useAuth } from '../../context/AuthContext';
import { AdminLayout } from '../../components/domain/AdminLayout';
import { FoodImage } from '../../components/domain/FoodImage';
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

export function AdminProductsPage() {
  const { user } = useAuth();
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
  const [price, setPrice] = useState(25000);
  const [imageUrl, setImageUrl] = useState('');
  const [yieldQty, setYieldQty] = useState(1);
  const [yieldUnit, setYieldUnit] = useState('pack');
  const [recipeNotes, setRecipeNotes] = useState('');
  const [recipeRows, setRecipeRows] = useState<RecipeRowDraft[]>([]);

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
    setPrice(35000);
    setImageUrl('');
    setYieldQty(1);
    setYieldUnit('pack');
    setRecipeNotes('');
    setRecipeRows(
      ingredients[0] ? [{ ingredientId: ingredients[0].id, qty: 100, unit: ingredients[0].unit }] : [],
    );
    setModalOpen(true);
  };

  const openEdit = (p: AdminProductRecord) => {
    setEditingId(p.id);
    setName(p.name);
    setDescription(p.description);
    setUnit(p.unit);
    setPrice(p.price);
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
    setModalOpen(true);
  };

  const addRecipeRow = () => {
    if (ingredients.length === 0) {
      toast.error('Tambahkan bahan baku terlebih dahulu di menu Bahan & Stok.');
      return;
    }
    const first = ingredients[0];
    setRecipeRows((prev) => [...prev, { ingredientId: first.id, qty: 50, unit: first.unit }]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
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
          recipeRows.length > 0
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
            : undefined,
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
      title="Produk & Resep (BoM)"
      subtitle="Atur menu katalog sekaligus takaran resep bahan baku agar daftar belanja otomatis akurat."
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
          title="Belum ada produk di katalog"
          description="Buat produk kuliner pertama Anda lengkap dengan resep (Bill of Materials)."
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
                  <div className="text-sm font-bold font-mono tabular-nums text-[#0284C7] mt-0.5">
                    {formatRupiah(prod.price)} <span className="text-xs font-normal text-stone-500">/ {prod.unit}</span>
                  </div>
                  <p className="text-xs text-stone-600 line-clamp-2 mt-1">{prod.description}</p>
                </div>
              </div>

              <div className="border-t border-stone-100 pt-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-stone-800">Resep Dasar (BoM)</span>
                  {prod.recipe ? (
                    <span className="font-mono text-stone-500">
                      Yield: {formatQty(prod.recipe.yield_qty)} {prod.recipe.yield_unit}
                    </span>
                  ) : (
                    <span className="text-amber-700 font-semibold">Belum diisi</span>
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

      {/* Product + BoM Recipe Dialog */}
      <Dialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Produk & Resep (BoM)' : 'Tambah Produk & Resep (BoM)'}
        description="Tentukan hasil resep (yield) dan komposisi bahan baku untuk kalkulasi daftar belanja."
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
                  min={100}
                  required
                  value={price}
                  onChange={(e) => setPrice(Number(e.target.value))}
                />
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

          {/* Recipe BoM Builder */}
          <div className="border-t border-stone-200 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-stone-900">Resep Dasar (Bill of Materials)</div>
                <div className="text-[11px] text-stone-500">
                  Contoh: 1 resep Kue Lapis menghasilkan yield 8 slice.
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={addRecipeRow}>
                <Plus className="w-3.5 h-3.5" />
                Tambah Bahan
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="r-yqty">Yield Resep (Hasil per 1 Resep)</Label>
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
                <Label htmlFor="r-yunit">Satuan Yield</Label>
                <Input
                  id="r-yunit"
                  required
                  value={yieldUnit}
                  onChange={(e) => setYieldUnit(e.target.value)}
                  placeholder="slice / loyang / pack"
                />
              </div>
            </div>

            <div className="space-y-2">
              {recipeRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <Select
                    aria-label="Pilih bahan baku"
                    value={row.ingredientId}
                    onChange={(e) => {
                      const nextIngId = Number(e.target.value);
                      const ing = ingredients.find((i) => i.id === nextIngId);
                      setRecipeRows((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? { ...r, ingredientId: nextIngId, unit: ing?.unit ?? r.unit }
                            : r,
                        ),
                      );
                    }}
                    className="col-span-6 h-9 text-xs"
                  >
                    {ingredients.map((ing) => (
                      <option key={ing.id} value={ing.id}>
                        {ing.name} ({ing.unit})
                      </option>
                    ))}
                  </Select>
                  <Input
                    type="number"
                    step="any"
                    min={0.01}
                    aria-label="Jumlah bahan"
                    value={row.qty}
                    onChange={(e) =>
                      setRecipeRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, qty: Number(e.target.value) } : r)),
                      )
                    }
                    className="col-span-3 h-9 text-xs font-mono"
                    placeholder="Qty"
                  />
                  <Input
                    value={row.unit}
                    aria-label="Satuan bahan"
                    onChange={(e) =>
                      setRecipeRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, unit: e.target.value } : r)),
                      )
                    }
                    className="col-span-2 h-9 text-xs"
                    placeholder="Satuan"
                  />
                  <button
                    type="button"
                    aria-label="Hapus baris bahan"
                    onClick={() => setRecipeRows((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 h-9 flex items-center justify-center text-stone-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Produk & Resep'}
            </Button>
          </div>
        </form>
      </Dialog>
    </AdminLayout>
  );
}
