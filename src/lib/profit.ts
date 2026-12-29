/**
 * Mesin hitung "Anti-Boncos": HPP, margin, dan titik impas batch.
 * Fungsi murni tanpa akses DB/DOM, sehingga dipakai bersama oleh server dan form di browser.
 */

type Dimension = 'mass' | 'volume' | 'count';

// Faktor ke satuan dasar: gram, mililiter, butir/pcs.
const UNIT_TABLE: Record<string, { dimension: Dimension; factor: number }> = {
  mg: { dimension: 'mass', factor: 0.001 },
  g: { dimension: 'mass', factor: 1 },
  gr: { dimension: 'mass', factor: 1 },
  gram: { dimension: 'mass', factor: 1 },
  ons: { dimension: 'mass', factor: 100 },
  kg: { dimension: 'mass', factor: 1000 },
  kilogram: { dimension: 'mass', factor: 1000 },
  ml: { dimension: 'volume', factor: 1 },
  mililiter: { dimension: 'volume', factor: 1 },
  l: { dimension: 'volume', factor: 1000 },
  lt: { dimension: 'volume', factor: 1000 },
  liter: { dimension: 'volume', factor: 1000 },
  pcs: { dimension: 'count', factor: 1 },
  buah: { dimension: 'count', factor: 1 },
  butir: { dimension: 'count', factor: 1 },
  lusin: { dimension: 'count', factor: 12 },
};

/** Mengubah qty antar satuan. Mengembalikan null jika satuannya tidak bisa disamakan. */
export function convertQty(qty: number, fromUnit: string, toUnit: string): number | null {
  const from = fromUnit.trim().toLowerCase();
  const to = toUnit.trim().toLowerCase();
  if (from === to) return qty;
  const a = UNIT_TABLE[from];
  const b = UNIT_TABLE[to];
  if (!a || !b || a.dimension !== b.dimension) return null;
  return (qty * a.factor) / b.factor;
}

// Satuan yang ditawarkan di form, dikelompokkan supaya penjual hanya memilih yang bisa disamakan.
const UNIT_CHOICES: Record<Dimension, string[]> = {
  mass: ['gram', 'ons', 'kg'],
  volume: ['ml', 'liter'],
  count: ['butir', 'pcs', 'lusin'],
};

export const PACK_UNITS = ['kg', 'ons', 'gram', 'liter', 'ml', 'butir', 'pcs', 'lusin', 'lembar', 'bungkus'];

/** Pilihan satuan yang bisa dikonversi ke `unit` (termasuk `unit` itu sendiri). */
export function compatibleUnits(unit: string): string[] {
  const known = UNIT_TABLE[unit.trim().toLowerCase()];
  const choices = known ? UNIT_CHOICES[known.dimension] : [];
  return choices.includes(unit) ? choices : [unit, ...choices];
}

/** Satuan kecil untuk stok & resep: beli per kg, tetapi takaran resep biasanya gram. */
export function smallestUnit(unit: string): string {
  const known = UNIT_TABLE[unit.trim().toLowerCase()];
  if (!known || known.factor <= 1) return unit;
  return UNIT_CHOICES[known.dimension][0];
}

export interface PackPrice {
  qty: number;
  unit: string;
  price: number;
}

/** "1 kg Rp14.500" dengan stok gram menjadi 14,5 per gram. Null jika satuannya tidak cocok. */
export function unitCostFromPack(pack: PackPrice, stockUnit: string): number | null {
  const qty = convertQty(pack.qty, pack.unit, stockUnit);
  if (qty === null || !(qty > 0)) return null;
  return Number((pack.price / qty).toFixed(6));
}

// Membuang sisa galat desimal (mis. 15000.000000002) sebelum dibulatkan ke atas.
function ceilSafe(value: number): number {
  return Math.ceil(Number(value.toFixed(6)));
}

export interface CostIngredient {
  name: string;
  qty: number;
  /** Satuan yang ditulis di resep */
  unit: string;
  /** Satuan stok; harga satuan mengacu ke satuan ini */
  stockUnit: string;
  unitCost: number;
}

export interface UnitCostResult {
  /** Biaya bahan per satuan jual (Rupiah bulat), null jika belum bisa dihitung */
  hpp: number | null;
  problem: string | null;
}

export function calculateUnitCost(
  recipe: { yieldQty: number; ingredients: CostIngredient[] } | null,
): UnitCostResult {
  if (!recipe || recipe.ingredients.length === 0 || !(recipe.yieldQty > 0)) {
    return { hpp: null, problem: 'Resep belum diisi' };
  }
  let total = 0;
  for (const ing of recipe.ingredients) {
    const qty = convertQty(ing.qty, ing.unit, ing.stockUnit);
    if (qty === null) {
      return {
        hpp: null,
        problem: `Satuan ${ing.name} tidak cocok (resep: ${ing.unit}, stok: ${ing.stockUnit})`,
      };
    }
    if (!(ing.unitCost > 0)) {
      return { hpp: null, problem: `Harga ${ing.name} belum diisi` };
    }
    total += qty * ing.unitCost;
  }
  // Dibulatkan ke atas agar biaya tidak pernah ditaksir terlalu rendah.
  return { hpp: ceilSafe(total / recipe.yieldQty), problem: null };
}

export interface ProductCost extends UnitCostResult {
  source: 'recipe' | 'estimate' | null;
}

/** Resep selalu diutamakan; perkiraan modal hanya dipakai jika resep belum ada. */
export function resolveProductCost(
  recipe: { yieldQty: number; ingredients: CostIngredient[] } | null,
  estimatedCost: number | null,
): ProductCost {
  if (recipe && recipe.ingredients.length > 0) {
    return { ...calculateUnitCost(recipe), source: 'recipe' };
  }
  if (estimatedCost !== null && estimatedCost > 0) {
    return { hpp: estimatedCost, problem: null, source: 'estimate' };
  }
  return { hpp: null, problem: 'Resep belum diisi', source: null };
}

export interface PlanItem {
  price: number;
  hpp: number | null;
  quota: number;
}

/** Rincian uang untuk sejumlah item: masuk, keluar untuk bahan, keluar untuk operasional, sisa. */
export interface MoneyBreakdown {
  revenue: number;
  materialCost: number;
  operatingCost: number;
  profit: number;
}

export type SimulationStatus = 'incomplete' | 'no_margin' | 'over_capacity' | 'ok';

export interface SimulationResult {
  status: SimulationStatus;
  /** Jumlah item yang benar-benar bisa terjual: min(total kuota produk, kuota PO) */
  capacity: number;
  breakEvenItems: number | null;
  /** Contoh komposisi produk saat impas, urutannya sama dengan `plan` */
  breakEvenMix: number[] | null;
  atCapacity: MoneyBreakdown | null;
}

/** Membagi `count` item ke tiap produk sesuai perbandingan kuota (metode sisa terbesar). */
function allocate(quotas: number[], count: number): number[] {
  const total = quotas.reduce((sum, q) => sum + q, 0);
  if (total <= 0) return quotas.map(() => 0);
  const exact = quotas.map((q) => (q * count) / total);
  const mix = exact.map((x) => Math.floor(x + 1e-9));
  let left = count - mix.reduce((sum, x) => sum + x, 0);
  const byRemainder = exact
    .map((x, i) => ({ i, rest: x - mix[i] }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of byRemainder) {
    if (left <= 0) break;
    mix[i] += 1;
    left -= 1;
  }
  return mix;
}

const marginOf = (plan: PlanItem[], mix: number[]) =>
  plan.reduce((sum, p, i) => sum + (p.price - (p.hpp ?? 0)) * mix[i], 0);

/** Jumlah item terkecil (dengan komposisi bulat) yang marginnya menutup `cost`; null jika tidak tercapai. */
function findBreakEven(
  plan: PlanItem[],
  cost: number,
  limit: number,
): { items: number; mix: number[] } | null {
  if (cost <= 0) return { items: 0, mix: plan.map(() => 0) };
  const quotas = plan.map((p) => p.quota);
  const total = quotas.reduce((sum, q) => sum + q, 0);
  const average = total > 0 ? marginOf(plan, quotas) / total : 0;
  if (average <= 0) return null;
  // Komposisi bulat menyimpang paling banyak 1 item per produk, jadi pencarian bisa mulai di dekat rata-rata.
  const slack = plan.reduce((sum, p) => sum + Math.abs(p.price - (p.hpp ?? 0)), 0);
  for (let items = Math.max(1, Math.floor((cost - slack) / average)); items <= limit; items += 1) {
    const mix = allocate(quotas, items);
    if (marginOf(plan, mix) >= cost) return { items, mix };
  }
  return null;
}

const averageMargin = (plan: PlanItem[]) => {
  const total = plan.reduce((sum, p) => sum + p.quota, 0);
  return total > 0
    ? marginOf(
        plan,
        plan.map((p) => p.quota),
      ) / total
    : 0;
};

export function simulateBatch(plan: PlanItem[], operatingCost: number, maxQuota: number): SimulationResult {
  const totalQuota = plan.reduce((sum, p) => sum + p.quota, 0);
  const capacity = Math.max(0, Math.min(totalQuota, maxQuota));

  if (capacity === 0 || plan.some((p) => p.hpp === null)) {
    return { status: 'incomplete', capacity, breakEvenItems: null, breakEvenMix: null, atCapacity: null };
  }

  const fullMix = allocate(
    plan.map((p) => p.quota),
    capacity,
  );
  const revenue = plan.reduce((sum, p, i) => sum + p.price * fullMix[i], 0);
  const materialCost = plan.reduce((sum, p, i) => sum + (p.hpp ?? 0) * fullMix[i], 0);
  const atCapacity = { revenue, materialCost, operatingCost, profit: revenue - materialCost - operatingCost };

  const average = averageMargin(plan);
  if (average <= 0) {
    return { status: 'no_margin', capacity, breakEvenItems: null, breakEvenMix: null, atCapacity };
  }

  const found = findBreakEven(plan, operatingCost, capacity);
  if (!found) {
    const needed = Math.max(capacity + 1, ceilSafe(operatingCost / average));
    return { status: 'over_capacity', capacity, breakEvenItems: needed, breakEvenMix: null, atCapacity };
  }
  return { status: 'ok', capacity, breakEvenItems: found.items, breakEvenMix: found.mix, atCapacity };
}

export interface SoldItem {
  qty: number;
  /** Total harga jual aktual dari pesanan */
  revenue: number;
  hpp: number | null;
}

export interface BreakEvenProgress extends SimulationResult {
  soldItems: number;
  /** Perkiraan total item agar impas, menyesuaikan produk yang sudah laku. */
  targetItems: number | null;
  /** Rincian uang dari item yang sudah terjual */
  current: MoneyBreakdown | null;
  percent: number;
  reached: boolean;
}

/** `sold` harus berurutan sama dengan `plan`. */
export function calculateProgress(
  plan: PlanItem[],
  sold: SoldItem[],
  operatingCost: number,
  maxQuota: number,
): BreakEvenProgress {
  const simulation = simulateBatch(plan, operatingCost, maxQuota);
  const soldItems = sold.reduce((sum, s) => sum + s.qty, 0);

  if (simulation.status === 'incomplete') {
    return { ...simulation, soldItems, targetItems: null, current: null, percent: 0, reached: false };
  }

  const revenue = sold.reduce((sum, s) => sum + s.revenue, 0);
  const materialCost = sold.reduce((sum, s) => sum + (s.hpp ?? 0) * s.qty, 0);
  const margin = revenue - materialCost;
  const current = { revenue, materialCost, operatingCost, profit: margin - operatingCost };
  const reached = soldItems > 0 && current.profit >= 0;

  let targetItems: number | null = null;
  if (reached) {
    targetItems = soldItems;
  } else {
    const remaining = plan.map((p, i) => ({ ...p, quota: Math.max(0, p.quota - sold[i].qty) }));
    const found = findBreakEven(remaining, -current.profit, simulation.capacity - soldItems);
    const average = averageMargin(plan);
    if (found) targetItems = soldItems + found.items;
    else if (average > 0) {
      targetItems = Math.max(simulation.capacity + 1, soldItems + ceilSafe(-current.profit / average));
    }
  }

  let percent = reached ? 100 : 0;
  if (!reached && operatingCost > 0) {
    percent = Math.min(99, Math.max(0, Math.floor((margin / operatingCost) * 100)));
  }

  return { ...simulation, soldItems, targetItems, current, percent, reached };
}
