import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Calculator, Package } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import type { ShoppingListGap, ShoppingListRecord } from '../../lib/types';
import { AdminLayout } from '../../components/domain/AdminLayout';
import { ShoppingListTable } from '../../components/domain/ShoppingListTable';
import { Button, EmptyState, Skeleton } from '../../components/ui/primitives';

export function AdminShoppingListPage() {
  const { id } = useParams<{ id: string }>();

  const [batch, setBatch] = useState<{ id: number; name: string; status: string } | null>(null);
  const [activeOrderCount, setActiveOrderCount] = useState(0);
  const [shoppingList, setShoppingList] = useState<ShoppingListRecord | null>(null);
  const [gaps, setGaps] = useState<ShoppingListGap[]>([]);
  const [unlistedOrders, setUnlistedOrders] = useState(0);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  const loadData = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiFetch<{
        batch: { id: number; name: string; status: string };
        activeOrderCount: number;
        shoppingList: ShoppingListRecord | null;
        gaps: ShoppingListGap[];
        unlistedOrders: number;
      }>(`/api/admin/batches/${id}/shopping-list`);
      setBatch(res.batch);
      setActiveOrderCount(res.activeOrderCount);
      setShoppingList(res.shoppingList);
      setGaps(res.gaps);
      setUnlistedOrders(res.unlistedOrders);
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
      toast.success('Daftar belanja diperbarui sesuai stok dan pesanan terbaru.');
      await loadData();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal membuat daftar belanja.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <AdminLayout
      title="Daftar Belanja"
      subtitle={
        batch
          ? `${batch.name} · Dari ${activeOrderCount} pesanan yang DP-nya sudah diverifikasi`
          : 'Kebutuhan bahan dihitung otomatis dari resep.'
      }
      action={
        <div className="flex flex-wrap items-center gap-2 no-print">
          <Link
            to="/admin/ingredients"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-stone-300 bg-white text-xs font-semibold text-stone-800 hover:bg-stone-50"
          >
            <Package className="w-3.5 h-3.5" />
            Perbarui Stok
          </Link>
          <Button
            size="sm"
            variant="accent"
            disabled={generating || !batch || (batch.status !== 'closed' && batch.status !== 'production')}
            onClick={() => void handleRegenerate()}
          >
            <Calculator className="w-4 h-4" />
            {generating ? 'Menghitung...' : shoppingList ? 'Hitung Ulang' : 'Buat Daftar Belanja'}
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
          Kembali ke Detail PO
        </Link>
      </div>

      {unlistedOrders > 0 && (
        <div role="alert" className="flex gap-2.5 p-4 rounded-xl border bg-amber-50 border-amber-200 text-amber-900">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <div className="text-xs">
            <div className="text-sm font-bold">{unlistedOrders} pesanan belum masuk daftar ini</div>
            <p className="mt-0.5">Pembayarannya baru diterima setelah daftar dibuat. Klik Hitung Ulang sebelum belanja.</p>
          </div>
        </div>
      )}

      {gaps.length > 0 && (
        <div role="alert" className="flex gap-2.5 p-4 rounded-xl border bg-amber-50 border-amber-200 text-amber-900">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <div className="text-xs space-y-1">
            <div className="text-sm font-bold">Ada bahan yang belum masuk daftar ini</div>
            <ul className="space-y-0.5">
              {gaps.map((g) => (
                <li key={`${g.name}-${g.reason}`}>
                  <strong>
                    {g.name} ({g.qty} {g.unit})
                  </strong>
                  : {g.reason}
                </li>
              ))}
            </ul>
            <p>Belanja bahannya secara terpisah, atau lengkapi di Produk &amp; Resep lalu klik Hitung Ulang.</p>
          </div>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-72 w-full" />
      ) : !shoppingList ? (
        <EmptyState
          title="Daftar belanja belum dibuat"
          description="Tutup PO lebih dulu, lalu buat daftar belanja. Kebutuhan bahan dihitung dari pesanan yang DP-nya sudah diverifikasi."
          action={
            <Button
              variant="accent"
              disabled={!batch || (batch.status !== 'closed' && batch.status !== 'production')}
              onClick={() => void handleRegenerate()}
            >
              Buat Daftar Belanja
            </Button>
          }
        />
      ) : (
        <ShoppingListTable
          batchName={batch?.name ?? 'PO'}
          generatedAt={shoppingList.generated_at}
          totalEstimatedCost={shoppingList.total_estimated_cost}
          items={shoppingList.items}
        />
      )}
    </AdminLayout>
  );
}
