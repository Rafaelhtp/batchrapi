import { Copy, Check, MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { buildWhatsAppLink, formatDateWIB, formatTimeWIB } from '../../lib/utils';
import { Button, Dialog } from '../ui/primitives';

export function PickupCodeModal({
  open,
  onClose,
  orderCode,
  pickupCode,
  storeName,
  storeWhatsapp,
  slotStart,
  slotEnd,
}: {
  open: boolean;
  onClose: () => void;
  orderCode: string;
  pickupCode: string;
  storeName: string;
  storeWhatsapp?: string;
  slotStart: string;
  slotEnd: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(pickupCode);
      setCopied(true);
      toast.success('Kode pickup disalin ke clipboard.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Tidak dapat menyalin kode secara otomatis.');
    }
  };

  const waHref = storeWhatsapp
    ? buildWhatsAppLink(
        storeWhatsapp,
        `Halo ${storeName}, saya ingin konfirmasi pengambilan pesanan ${orderCode} dengan kode pickup *${pickupCode}* pada jadwal ${formatDateWIB(slotStart)} (${formatTimeWIB(slotStart)} - ${formatTimeWIB(slotEnd)}).`,
      )
    : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Kode Pengambilan (Pickup Code)"
      description={`Tunjukkan kode ini kepada admin ${storeName} saat mengambil pesanan.`}
      maxWidth="max-w-md"
    >
      <div className="space-y-5">
        <div className="bg-stone-50 border border-stone-200 rounded-xl p-6 text-center">
          <div className="text-xs text-stone-500 mb-2">Pesanan {orderCode}</div>
          <div className="text-4xl font-extrabold font-mono tracking-[0.22em] text-stone-900 select-all">
            {pickupCode}
          </div>
          <div className="text-xs text-stone-600 mt-3 font-mono tabular-nums">
            {formatDateWIB(slotStart)} · {formatTimeWIB(slotStart).replace(' WIB', '')} –{' '}
            {formatTimeWIB(slotEnd)}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <Button variant="primary" className="flex-1" onClick={handleCopy}>
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Tersalin' : 'Salin Kode Pickup'}
          </Button>
          {waHref && (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 h-10 px-4 text-sm font-semibold rounded-full bg-white text-stone-800 border border-stone-300 hover:bg-stone-50 transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4 text-emerald-600" />
              Konfirmasi WA
            </a>
          )}
        </div>
      </div>
    </Dialog>
  );
}
