import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import type { AdminProductRecord, BatchListItem, OperatingCosts } from '../../lib/types';
import {
  BATCH_STATUS_META,
  defaultPoSchedule,
  formatDateTimeWIB,
  formatRupiah,
  fromLocalWIBToIso,
} from '../../lib/utils';
import { resolveProductCost, simulateBatch } from '../../lib/profit';
import type { StoreSetup } from '../../lib/setup';
import { useAuth } from '../../context/AuthContext';
import { AdminLayout } from '../../components/domain/AdminLayout';
import { EMPTY_COSTS, totalCosts } from '../../components/domain/OperatingCostFields';
import { ProfitSimulation, type SimulationProduct } from '../../components/domain/ProfitSimulation';
import { QuotaBar } from '../../components/domain/QuotaBar';
import { SetupChecklist } from '../../components/domain/SetupChecklist';
import {
  Button,
  Dialog,
  EmptyState,
  Input,
  Label,
  Skeleton,
  Textarea,
} from '../../components/ui/primitives';

interface BatchProductDraft {
  productId: number;
  quota: number;
  priceOverride: string;
}

interface PickupSlotDraft {
  startTime: string;
  endTime: string;
  capacity: number;
}

/** Alasan untuk bertanya sekali lagi sebelum PO dibuka; null jika aman. */
function getOpenRisk(items: SimulationProduct[], operatingCost: number, maxQuota: number) {
  const missing = items.filter((p) => p.hpp === null).map((p) => p.name);
  if (missing.length > 0) {
    return {
      title: `Modal bahan ${missing.join(', ')} belum lengkap`,
      detail: 'Untung-ruginya belum bisa dihitung.',
    };
  }
  const { status } = simulateBatch(items, operatingCost, maxQuota);
  if (status === 'over_capacity' || status === 'no_margin') {
    return { title: 'PO ini diperkirakan rugi', detail: 'Biayanya lebih besar daripada hasil penjualannya.' };
  }
  return null;
}

export function AdminBatchesPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [batches, setBatches] = useState<BatchListItem[]>([]);
  const [products, setProducts] = useState<AdminProductRecord[]>([]);
  const [setup, setSetup] = useState<StoreSetup | null>(null);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Create Batch form state
  const [schedule] = useState(() => defaultPoSchedule(new Date()));
  const [name, setName] = useState('');
  const [openAt, setOpenAt] = useState(schedule.openAt);
  const [closeAt, setCloseAt] = useState(schedule.closeAt);
  const [pickupStart, setPickupStart] = useState(schedule.pickupStart);
  const [pickupEnd, setPickupEnd] = useState(schedule.pickupEnd);
  const [maxQuota, setMaxQuota] = useState(40);
  const [dpPercentage, setDpPercentage] = useState(50);
  const [dpDeadlineHours, setDpDeadlineHours] = useState(24);
  const [notes, setNotes] = useState('');
  const [costs, setCosts] = useState<OperatingCosts>(EMPTY_COSTS);
  const [costsPrefilled, setCostsPrefilled] = useState(false);
  const [confirmRisk, setConfirmRisk] = useState(false);
  const submitRowRef = useRef<HTMLDivElement>(null);
  const [selectedProducts, setSelectedProducts] = useState<BatchProductDraft[]>([]);
  const [slots, setSlots] = useState<PickupSlotDraft[]>(() => schedule.slots.map((s) => ({ ...s, capacity: 10 })));

  const loadData = useCallback(async () => {
    try {
      const [bRes, pRes] = await Promise.all([
        apiFetch<{ batches: BatchListItem[]; setup: StoreSetup }>('/api/admin/batches'),
        apiFetch<{ products: AdminProductRecord[] }>('/api/admin/products'),
      ]);
      setBatches(bRes.batches);
      setSetup(bRes.setup);
      setProducts(pRes.products.filter((p) => p.is_active));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memuat daftar PO.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'admin') {
      void loadData();
    }
  }, [user, loadData]);

  // Peringatan mendorong tombol ke bawah; gulir supaya keduanya tetap terlihat di layar HP.
  useEffect(() => {
    if (confirmRisk) submitRowRef.current?.scrollIntoView({ block: 'end' });
  }, [confirmRisk]);

  const openCreateModal = () => {
    setName('');
    setNotes('');
    // PO mingguan biasanya biayanya mirip, jadi mulai dari isian terakhir.
    const last = batches[0];
    const lastCosts = {
      utilities: last?.cost_utilities ?? 0,
      labor: last?.cost_labor ?? 0,
      other: last?.cost_other ?? 0,
    };
    setCosts(lastCosts);
    setCostsPrefilled(totalCosts(lastCosts) > 0);
    if (user?.isTrial && !last) {
      setName('Open PO Akhir Pekan');
      setCosts({ utilities: 50000, labor: 100000, other: 30000 });
    }
    setConfirmRisk(false);
    setMaxQuota(40);
    setDpPercentage(50);
    setDpDeadlineHours(last?.dp_deadline_hours ?? 24);
    setSelectedProducts(
      products.slice(0, 2).map((p) => ({ productId: p.id, quota: 20, priceOverride: '' })),
    );
    setCreateOpen(true);
  };

  // Tautan ?buat=1 langsung membuka formulir PO
  const formRequested = searchParams.has('buat');
  useEffect(() => {
    if (loading || !formRequested) return;
    setSearchParams({}, { replace: true });
    openCreateModal();
  }, [loading, formRequested]);

  const toggleProduct = (productId: number) => {
    setSelectedProducts((prev) => {
      if (prev.some((p) => p.productId === productId)) {
        return prev.filter((p) => p.productId !== productId);
      }
      return [...prev, { productId, quota: 15, priceOverride: '' }];
    });
  };

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedProducts.length === 0) {
      toast.error('Pilih minimal 1 produk untuk PO ini.');
      return;
    }
    if (slots.length === 0) {
      toast.error('Tambahkan minimal 1 slot pengambilan.');
      return;
    }

    if (risk && !confirmRisk) {
      setConfirmRisk(true);
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ id: number }>('/api/admin/batches', {
        method: 'POST',
        body: JSON.stringify({
          name,
          openAt: fromLocalWIBToIso(openAt),
          closeAt: fromLocalWIBToIso(closeAt),
          pickupStart: fromLocalWIBToIso(pickupStart),
          pickupEnd: fromLocalWIBToIso(pickupEnd),
          maxQuota: Number(maxQuota),
          dpPercentage: Number(dpPercentage),
          dpDeadlineHours: Number(dpDeadlineHours),
          notes,
          costs,
          products: selectedProducts.map((p) => ({
            productId: p.productId,
            quota: Number(p.quota),
            priceOverride: p.priceOverride.trim() ? Number(p.priceOverride) : null,
          })),
          pickupSlots: slots.map((s) => ({
            startTime: fromLocalWIBToIso(s.startTime),
            endTime: fromLocalWIBToIso(s.endTime),
            capacity: Number(s.capacity),
          })),
        }),
      });
      toast.success('PO baru berhasil dibuka!');
      setCreateOpen(false);
      await loadData();
      navigate(`/admin/batches/${res.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal membuat PO.');
    } finally {
      setSaving(false);
    }
  };

  const simulationProducts = selectedProducts.flatMap((sel): SimulationProduct[] => {
    const product = products.find((p) => p.id === sel.productId);
    if (!product) return [];
    const cost = resolveProductCost(
      product.recipe && {
        yieldQty: product.recipe.yield_qty,
        ingredients: product.recipe.ingredients.map((ri) => ({
          name: ri.ingredient_name ?? 'bahan',
          qty: ri.qty,
          unit: ri.unit,
          stockUnit: ri.stock_unit ?? ri.unit,
          unitCost: ri.unit_cost ?? 0,
        })),
      },
      product.estimated_cost,
    );
    return [
      {
        productId: product.id,
        name: product.name,
        unit: product.unit,
        price: sel.priceOverride.trim() ? Number(sel.priceOverride) : product.price,
        quota: Number(sel.quota),
        ...cost,
      },
    ];
  });

  // Tanpa rekening atau produk, PO tidak bisa dibuat; tampilkan yang kurang sebagai ganti formulir panjang.
  const missingSetup = setup && !(setup.hasBankInfo && setup.hasProduct) ? setup : null;
  const risk = getOpenRisk(simulationProducts, totalCosts(costs), Number(maxQuota));

  return (
    <AdminLayout
      title="Jadwal PO"
      subtitle="Atur jadwal buka-tutup PO, kuota produk, dan jam pengambilan."
      action={
        <Button size="sm" onClick={openCreateModal}>
          <Plus className="w-4 h-4" />
          Buat PO Baru
        </Button>
      }
    >
      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : batches.length === 0 && missingSetup ? (
        <section className="bg-white border border-stone-200 rounded-xl p-5" aria-labelledby="setup-title">
          <h2 id="setup-title" className="text-base font-bold text-stone-900 mb-4">
            Siapkan ini dulu sebelum membuat PO
          </h2>
          <SetupChecklist setup={missingSetup} />
        </section>
      ) : batches.length === 0 ? (
        <EmptyState
          title="Belum ada PO"
          description="Buat PO pertama Anda untuk mulai menerima pesanan dengan kuota yang terkunci."
          action={
            <Button onClick={openCreateModal}>
              <Plus className="w-4 h-4" />
              Buat PO Pertama
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {batches.map((b) => {
            const meta = BATCH_STATUS_META[b.status];
            return (
              <div
                key={b.id}
                className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
              >
                <div className="flex-1 min-w-0 space-y-2.5">
                  <div className="flex items-center flex-wrap gap-2 text-xs text-stone-500">
                    <span className={`status-pill ${meta.textClass}`}>{meta.label}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{b.order_count ?? 0} pesanan</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-stone-800 font-semibold">
                      Masuk {formatRupiah(b.revenue ?? 0)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Tutup: {formatDateTimeWIB(b.close_at)}</span>
                  </div>
                  <h2 className="text-lg font-bold text-stone-950">{b.name}</h2>
                  <div className="max-w-md">
                    <QuotaBar booked={b.booked_quota} max={b.max_quota} compact />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {(b.shopping_list_count ?? 0) > 0 && (
                    <Link
                      to={`/admin/batches/${b.id}/shopping-list`}
                      className="inline-flex items-center h-9 px-3.5 rounded-full border border-stone-300 bg-white text-xs font-semibold text-stone-800 hover:bg-stone-50"
                    >
                      Daftar Belanja
                    </Link>
                  )}
                  <Link
                    to={`/admin/batches/${b.id}`}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-primary text-white text-xs font-semibold hover:bg-primary-hover"
                  >
                    Kelola PO
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog
        open={createOpen && missingSetup !== null}
        onClose={() => setCreateOpen(false)}
        title="Siapkan ini dulu sebelum membuat PO"
      >
        {missingSetup && <SetupChecklist setup={missingSetup} />}
      </Dialog>

      {/* Create Batch Dialog */}
      <Dialog
        open={createOpen && missingSetup === null}
        persistent
        onClose={() => setCreateOpen(false)}
        title="Buat PO Baru"
        description="Semua waktu diinput dalam zona waktu WIB (Asia/Jakarta)."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreateBatch} className="space-y-5">
          <div>
            <Label htmlFor="b-name">Nama PO</Label>
            <Input
              id="b-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Open PO Akhir Pekan #15 — Kue Lapis & Bolu"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="b-open">Mulai Buka PO (WIB)</Label>
              <Input
                id="b-open"
                type="datetime-local"
                required
                value={openAt}
                onChange={(e) => setOpenAt(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="b-close">Tutup PO (WIB)</Label>
              <Input
                id="b-close"
                type="datetime-local"
                required
                value={closeAt}
                onChange={(e) => setCloseAt(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="b-pstart">Mulai Pengambilan (WIB)</Label>
              <Input
                id="b-pstart"
                type="datetime-local"
                required
                value={pickupStart}
                onChange={(e) => setPickupStart(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="b-pend">Selesai Pengambilan (WIB)</Label>
              <Input
                id="b-pend"
                type="datetime-local"
                required
                value={pickupEnd}
                onChange={(e) => setPickupEnd(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label htmlFor="b-quota">Kuota Maksimal (total item)</Label>
              <Input
                id="b-quota"
                type="number"
                min={1}
                required
                value={maxQuota}
                onChange={(e) => setMaxQuota(Number(e.target.value))}
              />
            </div>
            <div>
              <Label htmlFor="b-dp">Minimal DP (%)</Label>
              <Input
                id="b-dp"
                type="number"
                min={10}
                max={90}
                required
                value={dpPercentage}
                onChange={(e) => setDpPercentage(Number(e.target.value))}
              />
            </div>
            <div>
              <Label htmlFor="b-deadline">Batas Waktu DP (jam)</Label>
              <Input
                id="b-deadline"
                type="number"
                min={1}
                max={168}
                step={1}
                required
                value={dpDeadlineHours}
                onChange={(e) => setDpDeadlineHours(Number(e.target.value))}
              />
            </div>
            <p className="sm:col-span-3 text-xs text-stone-500">
              Pesanan yang belum dibayar dalam {dpDeadlineHours || '...'} jam batal otomatis dan kuotanya kembali.
            </p>
          </div>

          {/* Products in Batch */}
          <div className="space-y-2 border-t border-stone-200 pt-4">
            <div className="text-xs font-bold text-stone-900">Pilih Produk &amp; Kuota per Produk</div>
            <div className="space-y-2">
              {products.map((p) => {
                const sel = selectedProducts.find((s) => s.productId === p.id);
                return (
                  <div
                    key={p.id}
                    className="p-3 rounded-lg border border-stone-200 flex flex-col sm:flex-row sm:items-center gap-3"
                  >
                    <label className="flex items-center gap-2.5 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(sel)}
                        onChange={() => toggleProduct(p.id)}
                        className="w-4 h-4 accent-primary"
                      />
                      <span className="text-sm font-semibold text-stone-900">
                        {p.name}{' '}
                        <span className="font-mono text-xs text-stone-500">
                          ({formatRupiah(p.price)}/{p.unit})
                        </span>
                      </span>
                    </label>
                    {sel && (
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min={1}
                          aria-label={`Kuota ${p.name}`}
                          value={sel.quota}
                          onChange={(e) =>
                            setSelectedProducts((prev) =>
                              prev.map((x) =>
                                x.productId === p.id ? { ...x, quota: Number(e.target.value) } : x,
                              ),
                            )
                          }
                          className="w-24 h-8 text-xs font-mono"
                          placeholder="Kuota"
                        />
                        <Input
                          type="number"
                          min={0}
                          aria-label={`Harga khusus ${p.name}`}
                          value={sel.priceOverride}
                          onChange={(e) =>
                            setSelectedProducts((prev) =>
                              prev.map((x) =>
                                x.productId === p.id ? { ...x, priceOverride: e.target.value } : x,
                              ),
                            )
                          }
                          className="w-32 h-8 text-xs font-mono"
                          placeholder="Harga khusus"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <ProfitSimulation
            products={simulationProducts}
            costs={costs}
            costsPrefilled={costsPrefilled}
            onCostsChange={(next) => {
              setCosts(next);
              setCostsPrefilled(false);
            }}
            onEstimateSaved={(productId, estimatedCost) =>
              setProducts((prev) =>
                prev.map((p) => (p.id === productId ? { ...p, estimated_cost: estimatedCost } : p)),
              )
            }
            maxQuota={Number(maxQuota)}
          />

          {/* Pickup Slots Builder */}
          <div className="space-y-2 border-t border-stone-200 pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-stone-900">Slot Jadwal Pengambilan</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setSlots((prev) => [
                    ...prev,
                    { startTime: pickupStart, endTime: pickupEnd, capacity: 10 },
                  ])
                }
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Slot
              </Button>
            </div>
            <div className="space-y-2">
              {slots.map((slot, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <Input
                    type="datetime-local"
                    value={slot.startTime}
                    onChange={(e) =>
                      setSlots((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, startTime: e.target.value } : s)),
                      )
                    }
                    className="sm:col-span-5 h-9 text-xs"
                  />
                  <Input
                    type="datetime-local"
                    value={slot.endTime}
                    onChange={(e) =>
                      setSlots((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, endTime: e.target.value } : s)),
                      )
                    }
                    className="sm:col-span-4 h-9 text-xs"
                  />
                  <Input
                    type="number"
                    min={1}
                    value={slot.capacity}
                    onChange={(e) =>
                      setSlots((prev) =>
                        prev.map((s, i) =>
                          i === idx ? { ...s, capacity: Number(e.target.value) } : s,
                        ),
                      )
                    }
                    className="sm:col-span-2 h-9 text-xs font-mono"
                    placeholder="Kap."
                  />
                  <button
                    type="button"
                    aria-label="Hapus slot"
                    onClick={() => setSlots((prev) => prev.filter((_, i) => i !== idx))}
                    className="sm:col-span-1 h-9 flex items-center justify-center text-stone-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <Label htmlFor="b-notes">Catatan PO (Opsional)</Label>
            <Textarea
              id="b-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Info lokasi ambil, aturan DP, dll."
            />
          </div>

          {risk && confirmRisk && (
            <div role="alert" className="flex gap-2.5 p-3 rounded-lg border bg-amber-50 border-amber-200 text-amber-900">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <div>
                <div className="text-sm font-bold">{risk.title}</div>
                <p className="text-xs mt-0.5">{risk.detail} Anda masih bisa memperbaikinya di bagian Simulasi.</p>
              </div>
            </div>
          )}

          <div ref={submitRowRef} className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : risk && confirmRisk ? 'Tetap Buka PO' : 'Buka PO'}
            </Button>
          </div>
        </form>
      </Dialog>
    </AdminLayout>
  );
}
