import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, ApiError, DATA_CHANGED_EVENT } from '../../lib/api';
import { currentStep, finishedSteps, TRIAL_STEPS, type TrialStatus } from '../../lib/trial';
import { cn, formatRupiah } from '../../lib/utils';
import { Button } from '../ui/primitives';

interface GuideAction {
  label: string;
  run: () => Promise<void> | void;
}

interface GuideContent {
  hint: string;
  action?: GuideAction;
  secondary?: GuideAction;
}

// Dua tombol harus muat sebaris di layar 375px
const BUTTON_ON_PHONE = 'max-md:px-3.5 max-md:text-xs';

/** Panduan mode coba di bawah layar. Langkahnya mengikuti data PO, bukan urutan klik. */
export function TrialGuide() {
  const { user } = useAuth();
  const trialUserId = user?.isTrial ? user.id : null;
  const [status, setStatus] = useState<TrialStatus | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus((await apiFetch<{ status: TrialStatus }>('/api/trial/status')).status);
    } catch {
      // Panduan hanya pelengkap; halaman utamanya sudah menampilkan error sendiri
    }
  }, []);

  useEffect(() => {
    setStatus(null);
    if (trialUserId === null) return;
    void refresh();
    window.addEventListener(DATA_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, refresh);
  }, [trialUserId, refresh]);

  if (trialUserId === null || !status) return null;
  return <GuideBar status={status} />;
}

function GuideBar({ status }: { status: TrialStatus }) {
  const { startTrial, refreshNotifications } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [busy, setBusy] = useState(false);

  const step = currentStep(status);
  const done = finishedSteps(status);
  const index = TRIAL_STEPS.findIndex((s) => s.id === step);
  const batchId = status.batch?.id;
  const batchPath = `/admin/batches/${batchId}`;
  const isOpen = status.batch?.status === 'open';

  const open = (path: string) => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    navigate(path);
  };
  const run = async (action: GuideAction) => {
    setBusy(true);
    try {
      await action.run();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Langkah ini gagal dijalankan. Coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  const setBatchStatus = (next: 'open' | 'closed') =>
    apiFetch(`/api/admin/batches/${batchId}/status`, { method: 'PATCH', body: JSON.stringify({ status: next }) });
  const calculate = async () => {
    if (isOpen) await setBatchStatus('closed');
    await apiFetch(`/api/admin/batches/${batchId}/shopping-list`, { method: 'POST' });
    open(`${batchPath}/shopping-list`);
  };

  const content = ((): GuideContent => {
    switch (step) {
      case 'buat':
        return {
          hint: 'Formulirnya sudah terisi contoh. Ubah harga atau biayanya, lalu lihat perkiraan labanya sebelum PO dibuka.',
          action: { label: 'Isi Formulir PO', run: () => open('/admin/batches?buat=1') },
        };
      case 'terima':
        if (!isOpen) {
          return {
            hint: 'PO sudah ditutup sebelum ada pesanan yang dibayar.',
            action: {
              label: 'Buka PO Lagi',
              run: async () => {
                await setBatchStatus('open');
                open(batchPath);
              },
            },
          };
        }
        return {
          hint:
            status.orders > 0
              ? 'Pesanan Anda sudah masuk. Datangkan juga pesanan contoh supaya ada pembayaran yang bisa diperiksa.'
              : 'Lima pesanan akan masuk dari halaman PO dan WhatsApp. Kuota dan jam ambilnya langsung terkunci.',
          action: {
            label: 'Datangkan Pesanan',
            run: async () => {
              const res = await apiFetch<{ created: number }>('/api/trial/orders', { method: 'POST' });
              toast.success(`${res.created} pesanan baru masuk.`);
              void refreshNotifications();
              open(`${batchPath}#pesanan`);
            },
          },
          secondary: { label: 'Pesan sebagai Pembeli', run: () => open(`/batches/${batchId}`) },
        };
      case 'bayar':
        return {
          hint: `${status.pendingPayments} bukti transfer menunggu. Klik fotonya dan cocokkan nominalnya dengan tagihan. Tolak kalau kurang.`,
          action:
            pathname === '/admin/payments'
              ? undefined
              : { label: 'Buka Bukti Transfer', run: () => open('/admin/payments') },
        };
      case 'bahan':
        return {
          hint: `${status.paidOrders} pesanan sudah dibayar. Bahannya dihitung dari resep, lalu dikurangi stok dapur.`,
          action: { label: isOpen ? 'Tutup PO dan Hitung Bahan' : 'Hitung Bahan', run: calculate },
        };
      case 'laba': {
        const result =
          status.profit === null
            ? 'Modal bahannya belum lengkap, jadi labanya belum bisa dihitung.'
            : `${status.profit < 0 ? 'Masih rugi' : 'Laba bersih'} ${formatRupiah(Math.abs(status.profit))} dari ${status.soldItems} item terjual, setelah semua pesanan lunas.`;
        const stale = status.unlistedOrders > 0;
        return {
          hint: stale ? `${result} Ada ${status.unlistedOrders} pesanan yang bahannya belum masuk daftar belanja.` : result,
          action:
            pathname === batchPath ? undefined : { label: 'Lihat Rincian Laba', run: () => open(`${batchPath}#laba`) },
          secondary: stale ? { label: 'Hitung Ulang Bahan', run: calculate } : undefined,
        };
      }
    }
  })();

  const restart: GuideAction = {
    label: 'Ulangi dari awal',
    run: async () => {
      await startTrial();
      open('/admin/batches');
    },
  };

  return (
    <aside
      aria-label="Panduan mode coba"
      data-trial-guide={step}
      className="sticky bottom-0 z-30 bg-white border-t border-stone-300 shadow-[0_-8px_24px_rgb(16_32_26/0.08)] no-print"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-4">
          <ol className="flex items-center gap-x-5 text-xs font-semibold">
            {TRIAL_STEPS.map((s, i) => {
              const active = i === index;
              return (
                <li
                  key={s.id}
                  aria-current={active ? 'step' : undefined}
                  className={cn(
                    'items-center gap-1.5 whitespace-nowrap',
                    active ? 'flex text-primary' : 'hidden lg:flex',
                    !active && (done[s.id] ? 'text-stone-700' : 'text-stone-500'),
                  )}
                >
                  <span
                    className={cn(
                      'w-5 h-5 rounded-full flex items-center justify-center tabular-nums',
                      active ? 'bg-primary text-white' : done[s.id] ? 'bg-leaf-100 text-primary' : 'bg-stone-100',
                    )}
                  >
                    {done[s.id] ? <Check className="w-3 h-3" aria-label="Selesai" /> : i + 1}
                  </span>
                  {s.name}
                  {active && <span className="lg:hidden font-normal text-stone-600">({i + 1} dari {TRIAL_STEPS.length})</span>}
                </li>
              );
            })}
          </ol>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(restart)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600 hover:text-stone-950 whitespace-nowrap disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            {restart.label}
          </button>
        </div>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-x-8 gap-y-2.5">
          <p className="text-sm text-stone-800 text-pretty" aria-live="polite">
            {content.hint}
          </p>
          {(content.action || content.secondary) && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {content.action && (
                <Button disabled={busy} className={BUTTON_ON_PHONE} onClick={() => void run(content.action!)}>
                  {content.action.label}
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Button>
              )}
              {content.secondary && (
                <Button variant="outline" disabled={busy} className={BUTTON_ON_PHONE} onClick={() => void run(content.secondary!)}>
                  {content.secondary.label}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
