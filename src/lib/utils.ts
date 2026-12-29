import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { BatchStatus, OrderStatus, PaymentStatus } from './types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safe);
}

/** Harga per satuan kecil bisa berupa pecahan, mis. Rp 14,5 per gram. */
export function formatUnitPrice(amount: number): string {
  return `Rp ${formatQty(Number.isFinite(amount) ? amount : 0)}`;
}

export function formatQty(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatDateTimeWIB(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d) + ' WIB'
  );
}

export function formatDateWIB(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatTimeWIB(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d) + ' WIB'
  );
}

export function toLocalDateTimeInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  // Convert to Asia/Jakarta (+07:00) for datetime-local editing
  const jakarta = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  return jakarta.toISOString().slice(0, 16);
}

export function fromLocalWIBToIso(localInput: string): string {
  if (!localInput) return new Date().toISOString();
  // Interpret input as Asia/Jakarta (+07:00) and serialize as ISO UTC
  const withOffset = localInput.length === 16 ? `${localInput}:00+07:00` : `${localInput}+07:00`;
  const d = new Date(withOffset);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export function isSafeDisplayUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  if (url.startsWith('/uploads/') || url.startsWith('/src/assets/images/')) {
    return !url.includes('..');
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function buildWhatsAppLink(phone: string, text: string): string {
  const digits = phone.replace(/[^0-9]/g, '');
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}

export const ORDER_STATUS_META: Record<OrderStatus, { label: string; textClass: string }> = {
  pending_payment: { label: 'Menunggu Pembayaran', textClass: 'text-amber-700' },
  dp_paid: { label: 'DP Terverifikasi', textClass: 'text-sky-700' },
  paid: { label: 'Lunas', textClass: 'text-emerald-700' },
  ready: { label: 'Siap Diambil', textClass: 'text-orange-700' },
  picked_up: { label: 'Sudah Diambil', textClass: 'text-stone-600' },
  cancelled: { label: 'Dibatalkan', textClass: 'text-red-700' },
};

export const BATCH_STATUS_META: Record<BatchStatus, { label: string; textClass: string }> = {
  open: { label: 'Open PO', textClass: 'text-emerald-700' },
  closed: { label: 'PO Ditutup', textClass: 'text-amber-700' },
  production: { label: 'Proses Produksi', textClass: 'text-sky-700' },
  done: { label: 'Selesai', textClass: 'text-stone-600' },
};

export const PAYMENT_STATUS_META: Record<PaymentStatus, { label: string; textClass: string }> = {
  pending: { label: 'Menunggu Verifikasi', textClass: 'text-amber-700' },
  verified: { label: 'Terverifikasi', textClass: 'text-emerald-700' },
  rejected: { label: 'Ditolak', textClass: 'text-red-700' },
};

export const HERO_IMAGE_URL = '/src/assets/images/hero_kuliner_umkm_1798212769682.jpg';
