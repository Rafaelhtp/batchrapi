import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '../../lib/api';
import type { OrderItemSummary, OrderStatus } from '../../lib/types';
import {
  formatDateWIB,
  formatRupiah,
  formatTimeWIB,
  ORDER_STATUS_META,
} from '../../lib/utils';
import { useAuth } from '../../context/AuthContext';
import { AdminLayout } from '../../components/domain/AdminLayout';
import { Button, EmptyState, Input, Skeleton } from '../../components/ui/primitives';

interface PickupOrder {
  id: number;
  code: string;
  status: OrderStatus;
  pickup_code: string;
  total_amount: number;
  paid_amount: number;
  buyer_note: string;
  buyer_name: string;
  buyer_phone: string;
  items: OrderItemSummary[];
}

interface PickupSlotGroup {
  id: number;
  start_time: string;
  end_time: string;
  capacity: number;
  booked_count: number;
  orders: PickupOrder[];
}

interface BatchOption {
  id: number;
  name: string;
  status: string;
}

export function AdminPickupPage() {
  const { user } = useAuth();
  const [batches, setBatches] = useState<BatchOption[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState<number | null>(null);
  const [slots, setSlots] = useState<PickupSlotGroup[]>([]);
  const [loading, setLoading] = useState(true);

  const [codeInput, setCodeInput] = useState('');
  const [verifying, setVerifying] = useState(false);

  const loadPickup = useCallback(async (batchId?: number) => {
    try {
      const qs = batchId ? `?batchId=${batchId}` : '';
      const res = await apiFetch<{
        batches: BatchOption[];
        selectedBatchId: number | null;
        slots: PickupSlotGroup[];
      }>(`/api/admin/pickup${qs}`);
      setBatches(res.batches);
      setSelectedBatchId(res.selectedBatchId);
      setSlots(res.slots);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memuat jadwal pickup.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'admin') {
      void loadPickup();
    }
  }, [user, loadPickup]);

  const verifyCode = async (rawCode: string) => {
    const clean = rawCode.trim().toUpperCase();
    if (clean.length !== 6) {
      toast.error('Masukkan tepat 6 karakter kode pickup.');
      return;
    }
    setVerifying(true);
    try {
      const res = await apiFetch<{ orderCode: string; buyerName: string }>(
        '/api/admin/pickup/verify-code',
        {
          method: 'POST',
          body: JSON.stringify({ pickupCode: clean }),
        },
      );
      toast.success(`Pesanan ${res.orderCode} (${res.buyerName}) ditandai SUDAH DIAMBIL!`);
      setCodeInput('');
      await loadPickup(selectedBatchId ?? undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Kode pickup gagal divalidasi.');
    } finally {
      setVerifying(false);
    }
  };

  const handleSubmitCode = (e: React.FormEvent) => {
    e.preventDefault();
    void verifyCode(codeInput);
  };

  const markReady = async (orderId: number) => {
    try {
      await apiFetch(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'ready' }),
      });
      toast.success('Pesanan ditandai Siap Diambil.');
      await loadPickup(selectedBatchId ?? undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memperbarui status.');
    }
  };

  return (
    <AdminLayout
      title="Jadwal & Checklist Pickup"
      subtitle="Validasi 6 karakter kode pickup pembeli dan pantau serah-terima per slot jam agar tidak tertukar."
    >
      {/* Quick Pickup Code Validator */}
      <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-stone-900">Verifikasi Kode Pickup Pembeli</h2>
            <p className="text-xs text-stone-500">
              Ketik atau tempel 6 karakter kode pickup dari HP pembeli (contoh: <code className="font-mono font-bold">X6D3Q8</code>).
            </p>
          </div>
          {batches.length > 0 && (
            <select
              value={selectedBatchId ?? ''}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                setSelectedBatchId(nextId);
                void loadPickup(nextId);
              }}
              aria-label="Pilih batch pickup"
              className="h-9 px-3 text-xs font-semibold bg-white border border-stone-300 rounded-lg text-stone-800"
            >
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <form onSubmit={handleSubmitCode} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 max-w-sm">
            <KeyRound className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase().slice(0, 6))}
              placeholder="Contoh: X6D3Q8"
              aria-label="Input 6 karakter kode pickup"
              className="pl-9 font-mono font-bold tracking-[0.18em] uppercase"
              maxLength={6}
            />
          </div>
          <Button type="submit" disabled={verifying || codeInput.trim().length !== 6}>
            <CheckCircle2 className="w-4 h-4" />
            {verifying ? 'Memvalidasi...' : 'Validasi & Tandai Diambil'}
          </Button>
        </form>
      </section>

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : slots.length === 0 ? (
        <EmptyState
          title="Belum ada slot pickup"
          description="Slot pengambilan akan muncul setelah Anda membuat batch Pre-Order."
        />
      ) : (
        <div className="space-y-5">
          {slots.map((slot) => (
            <section key={slot.id} className="bg-white border border-stone-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 bg-stone-50 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-sm font-extrabold font-mono tabular-nums text-stone-950">
                    {formatTimeWIB(slot.start_time).replace(' WIB', '')} – {formatTimeWIB(slot.end_time)}
                  </span>
                  <span className="text-xs text-stone-500 ml-2">{formatDateWIB(slot.start_time)}</span>
                </div>
                <span className="text-xs font-mono tabular-nums font-semibold text-stone-700">
                  Terisi {slot.booked_count} / {slot.capacity} slot
                </span>
              </div>

              {slot.orders.length === 0 ? (
                <div className="p-5 text-xs text-stone-500">Belum ada pesanan pada slot jam ini.</div>
              ) : (
                <div className="divide-y divide-stone-100">
                  {slot.orders.map((ord) => {
                    const meta = ORDER_STATUS_META[ord.status];
                    const canPickUp = ord.status === 'paid' || ord.status === 'ready';
                    return (
                      <div
                        key={ord.id}
                        className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center flex-wrap gap-2 text-xs">
                            <span className="font-mono font-extrabold text-stone-950 tracking-wider">
                              {ord.pickup_code}
                            </span>
                            <span aria-hidden="true" className="text-stone-300">
                              ·
                            </span>
                            <span className="font-mono text-stone-600">{ord.code}</span>
                            <span aria-hidden="true" className="text-stone-300">
                              ·
                            </span>
                            <span className={`status-pill ${meta.textClass}`}>{meta.label}</span>
                          </div>
                          <div className="text-sm font-bold text-stone-900">{ord.buyer_name}</div>
                          <div className="text-xs text-stone-600">
                            {ord.items.map((i) => `${i.qty}× ${i.product_name}`).join(', ')}
                          </div>
                          {ord.paid_amount < ord.total_amount && (
                            <div className="text-xs font-semibold text-warn-ink">
                              Belum lunas (kurang {formatRupiah(ord.total_amount - ord.paid_amount)})
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {ord.status === 'paid' && (
                            <Button size="sm" variant="outline" onClick={() => void markReady(ord.id)}>
                              Tandai Siap
                            </Button>
                          )}
                          {canPickUp && (
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={verifying}
                              onClick={() => void verifyCode(ord.pickup_code)}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Sudah Diambil
                            </Button>
                          )}
                          {ord.status === 'picked_up' && (
                            <span className="text-xs font-semibold text-emerald-700">
                              Selesai Diambil
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </AdminLayout>
  );
}
