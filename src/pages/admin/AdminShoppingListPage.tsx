import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Calculator, Package } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import type { ShoppingListRecord } from '../../lib/types';
import { AdminLayout } from '../../components/domain/AdminLayout';
import { ShoppingListTable } from '../../components/domain/ShoppingListTable';
import { Button, EmptyState, Skeleton } from '../../components/ui/primitives';

export function AdminShoppingListPage() {
  const { id } = useParams<{ id: string }>();

  const [batch, setBatch] = useState<{ id: number; name: string; status: string } | null>(null);
  const [activeOrderCount, setActiveOrderCount] = useState(0);
  const [shoppingList, setShoppingList] = useState<ShoppingListRecord | null>(null);
  const [historyCount, setHistoryCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  const loadData = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiFetch<{
        batch: { id: number; name: string; status: string };
        activeOrderCount: number;
        shoppingList: ShoppingListRecord | null;
        historyCount: number;
      }>(`/api/admin/batches/${id}/shopping-list`);
      setBatch(res.batch);
      setActiveOrderCount(res.activeOrderCount);
      setShoppingList(res.shoppingList);
      setHistoryCount(res.historyCount);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memuat daftar belanja.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRegenerate = async () => {
    if (!batch) return;
    setGenerating(true);
    try {
      await apiFetch(`/api/admin/batches/${batch.id}/shopping-list`, { method: 'POST' });
      toast.success('Snapshot daftar belanja baru berhasil dibuat berdasarkan stok & order terkini.');
      await loadData();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal membuat daftar belanja.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <AdminLayout
      title="Kalkulator Daftar Belanja (BoM)"
      subtitle={
        batch
          ? `${batch.name} · Menghitung ${activeOrderCount} order aktif (status >= DP Terverifikasi) · ${historyCount} snapshot tersimpan`
          : 'Kalkulasi bahan baku otomatis berbasis resep produk.'
      }
      action={
        <div className="flex flex-wrap items-center gap-2 no-print">
          <Link
            to="/admin/ingredients"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-stone-800 hover:bg-stone-50"
          >
            <Package className="w-3.5 h-3.5" />
            Stock Opname
          </Link>
          <Button
            size="sm"
            variant="accent"
            disabled={generating || !batch || (batch.status !== 'closed' && batch.status !== 'production')}
            onClick={() => void handleRegenerate()}
          >
            <Calculator className="w-4 h-4" />
            {generating ? 'Menghitung...' : shoppingList ? 'Hitung Ulang Snapshot' : 'Generate Daftar Belanja'}
          </Button>
        </div>
      }
    >
      <div className="no-print">
        <Link
          to={batch ? `/admin/batches/${batch.id}` : '/admin/batches'}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Detail Batch
        </Link>
      </div>

      {loading ? (
        <Skeleton className="h-72 w-full" />
      ) : !shoppingList ? (
        <EmptyState
          title="Daftar belanja belum di-generate"
          description="Pastikan status batch sudah Closed (PO Ditutup), lalu klik Generate Daftar Belanja untuk menghitung kebutuhan bahan baku dari seluruh order terverifikasi."
          action={
            <Button
              variant="accent"
              disabled={!batch || (batch.status !== 'closed' && batch.status !== 'production')}
              onClick={() => void handleRegenerate()}
            >
              Generate Daftar Belanja Sekarang
            </Button>
          }
        />
      ) : (
        <ShoppingListTable
          batchName={batch?.name ?? 'Batch'}
          generatedAt={shoppingList.generated_at}
          totalEstimatedCost={shoppingList.total_estimated_cost}
          items={shoppingList.items}
        />
      )}
    </AdminLayout>
  );
}
