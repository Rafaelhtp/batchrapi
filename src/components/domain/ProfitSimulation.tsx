import { useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import { simulateBatch, type ProductCost, type SimulationResult } from '../../lib/profit';
import type { OperatingCosts } from '../../lib/types';
import { cn, formatQty, formatRupiah } from '../../lib/utils';
import { Button, Input } from '../ui/primitives';
import { MoneyTable } from './MoneyTable';
import { OperatingCostFields, totalCosts } from './OperatingCostFields';

export interface SimulationProduct extends ProductCost {
  productId: number;
  name: string;
  unit: string;
  price: number;
  quota: number;
}

// Di bawah batas ini untung mudah habis oleh kenaikan harga bahan atau produk gagal.
const THIN_MARGIN_PERCENT = 10;

export function ProfitSimulation({
  products,
  costs,
  costsPrefilled,
  onCostsChange,
  onEstimateSaved,
  maxQuota,
}: {
  products: SimulationProduct[];
  costs: OperatingCosts;
  costsPrefilled: boolean;
  onCostsChange: (value: OperatingCosts) => void;
  onEstimateSaved: (productId: number, estimatedCost: number) => void;
  maxQuota: number;
}) {
  const operatingCost = totalCosts(costs);
  const result = simulateBatch(products, operatingCost, maxQuota);

  return (
    <section className="space-y-3 border-t border-stone-200 pt-4" aria-labelledby="sim-title">
      <div>
        <h3 id="sim-title" className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
          <TrendingUp className="w-4 h-4 text-[#F97316]" />
          Simulasi Anti-Boncos
        </h3>
        <p className="text-xs text-stone-500 mt-0.5">Cek untung-rugi sebelum PO dibuka.</p>
      </div>

      <OperatingCostFields value={costs} onChange={onCostsChange} idPrefix="b-cost" />
      {costsPrefilled && (
        <p className="text-xs text-stone-500">Terisi dari PO terakhir. Sesuaikan kalau biayanya berbeda.</p>
      )}

      {products.length === 0 ? (
        <p className="text-xs text-stone-500">Pilih produk di atas untuk melihat simulasi.</p>
      ) : (
        <>
          <ul className="divide-y divide-stone-100 border border-stone-200 rounded-lg">
            {products.map((p) => (
              <ProductRow key={p.productId} product={p} onEstimateSaved={onEstimateSaved} />
            ))}
          </ul>

          <SimulationVerdict result={result} operatingCost={operatingCost} products={products} />

          {result.atCapacity && (
            <MoneyTable title={`Kalau ${result.capacity} item laku semua`} data={result.atCapacity} />
          )}
        </>
      )}
    </section>
  );
}

function ProductRow({
  product: p,
  onEstimateSaved,
}: {
  product: SimulationProduct;
  onEstimateSaved: (productId: number, estimatedCost: number) => void;
}) {
  const margin = p.hpp === null ? null : p.price - p.hpp;
  const percent = margin === null || p.price <= 0 ? null : (margin / p.price) * 100;
  const isLoss = margin !== null && margin <= 0;
  const isThin = !isLoss && percent !== null && percent < THIN_MARGIN_PERCENT;

  return (
    <li className="p-3 space-y-1.5">
      <div className="text-sm font-semibold text-stone-900">{p.name}</div>
      {margin === null ? (
        <MissingCost product={p} onEstimateSaved={onEstimateSaved} />
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-2 text-xs tabular-nums">
            <div>
              <dt className="text-stone-500">Harga jual</dt>
              <dd className="font-semibold text-stone-900">{formatRupiah(p.price)}</dd>
            </div>
            <div>
              <dt className="text-stone-500">Modal bahan</dt>
              <dd className="font-semibold text-stone-900">{formatRupiah(p.hpp ?? 0)}</dd>
            </div>
            <div>
              <dt className="text-stone-500">Selisih per item</dt>
              <dd
                className={cn(
                  'font-bold',
                  isLoss ? 'text-red-700' : isThin ? 'text-amber-700' : 'text-emerald-700',
                )}
              >
                {formatRupiah(margin)}
                {percent !== null && ` (${formatQty(Math.round(percent * 10) / 10)}%)`}
              </dd>
            </div>
          </dl>
          {p.source === 'estimate' && (
            <p className="text-xs text-stone-500">
              Memakai perkiraan modal. Bahannya belum masuk daftar belanja karena resepnya belum diisi.
            </p>
          )}
          {isLoss && (
            <p className="text-xs font-semibold text-red-700">
              Harga jual tidak menutup modal bahan. Naikkan harga atau ubah resep.
            </p>
          )}
          {isThin && (
            <p className="text-xs text-amber-700">
              Selisihnya tipis. Sedikit kenaikan harga bahan bisa membuat rugi.
            </p>
          )}
        </>
      )}
    </li>
  );
}

function MissingCost({
  product,
  onEstimateSaved,
}: {
  product: SimulationProduct;
  onEstimateSaved: (productId: number, estimatedCost: number) => void;
}) {
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  // Resep sudah ada tetapi datanya bermasalah: perkiraan modal tidak akan dipakai, jadi arahkan ke resepnya.
  if (product.source === 'recipe') {
    return (
      <p className="text-xs font-semibold text-amber-700">
        {product.problem}. Perbaiki di menu Produk &amp; Resep atau Bahan &amp; Stok.
      </p>
    );
  }

  const save = async () => {
    const value = Math.round(Number(draft) || 0);
    if (value <= 0) {
      toast.error('Isi perkiraan modal bahan per item.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/api/admin/products/${product.productId}/estimated-cost`, {
        method: 'PATCH',
        body: JSON.stringify({ estimatedCost: value }),
      });
      onEstimateSaved(product.productId, value);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menyimpan perkiraan modal.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-amber-800">
        <strong>Resep belum diisi.</strong> Untung-ruginya belum bisa dihitung dan bahannya tidak masuk daftar
        belanja.
      </p>
      <label htmlFor={`est-${product.productId}`} className="block text-xs text-stone-700">
        Belum punya resep? Isi perkiraan modal bahan per {product.unit}:
      </label>
      <div className="flex gap-2">
        <Input
          id={`est-${product.productId}`}
          type="number"
          inputMode="numeric"
          min={0}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void save();
            }
          }}
          placeholder="Contoh: 15000"
          className="h-9 max-w-44"
        />
        <Button size="sm" variant="outline" disabled={saving} onClick={() => void save()}>
          {saving ? 'Menyimpan...' : 'Pakai Perkiraan'}
        </Button>
      </div>
    </div>
  );
}

function SimulationVerdict({
  result,
  operatingCost,
  products,
}: {
  result: SimulationResult;
  operatingCost: number;
  products: SimulationProduct[];
}) {
  if (result.status === 'incomplete') {
    return (
      <Verdict tone="warn" title="Untung-rugi belum bisa dihitung">
        Lengkapi modal bahan dan kuota semua produk yang dipilih.
      </Verdict>
    );
  }
  if (result.status === 'no_margin') {
    return (
      <Verdict tone="danger" title="PO ini akan rugi">
        Harga jual rata-rata tidak menutup modal bahan, jadi makin banyak pesanan tidak akan membantu.
      </Verdict>
    );
  }
  if (result.status === 'over_capacity') {
    return (
      <Verdict tone="danger" title={`Tetap rugi walau ${result.capacity} item laku semua`}>
        Perlu sekitar {result.breakEvenItems} item untuk balik modal. Tambah kuota, naikkan harga, atau tekan
        biaya.
      </Verdict>
    );
  }
  if (operatingCost === 0) {
    return (
      <Verdict tone="warn" title="Biaya operasional belum diisi">
        Isi gas, listrik, dan upah supaya perhitungan untungnya tidak terlalu tinggi.
      </Verdict>
    );
  }
  const mix = (result.breakEvenMix ?? [])
    .map((qty, i) => ({ qty, name: products[i].name }))
    .filter((m) => m.qty > 0)
    .map((m) => `${m.qty} ${m.name}`)
    .join(' + ');
  return (
    <Verdict tone="good" title={`Minimal ${result.breakEvenItems} item terjual agar tidak rugi`}>
      {products.length > 1
        ? `Contohnya ${mix}. Kalau yang laku kebanyakan produk berselisih kecil, jumlahnya perlu lebih banyak.`
        : 'Setelah jumlah ini tercapai, pesanan berikutnya menjadi untung.'}
    </Verdict>
  );
}

function Verdict({
  tone,
  title,
  children,
}: {
  tone: 'good' | 'warn' | 'danger';
  title: string;
  children: ReactNode;
}) {
  const styles = {
    good: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    warn: 'bg-amber-50 border-amber-200 text-amber-900',
    danger: 'bg-red-50 border-red-200 text-red-900',
  }[tone];
  const Icon = tone === 'good' ? CheckCircle2 : AlertTriangle;
  return (
    <div role="status" className={cn('flex gap-2.5 p-3 rounded-lg border', styles)}>
      <Icon className="w-4 h-4 mt-0.5 shrink-0" />
      <div>
        <div className="text-sm font-bold">{title}</div>
        <p className="text-xs mt-0.5">{children}</p>
      </div>
    </div>
  );
}
