import { z } from 'zod';

/** Menyeragamkan 0812..., 812..., dan +62 812-... menjadi 62812... */
export function normalizeWhatsApp(raw: string): string {
  return raw
    .replace(/\D/g, '')
    .replace(/^(62)?0+/, '62')
    .replace(/^8/, '628');
}

/** Dipakai bersama oleh formulir pendaftaran dan server. */
export const whatsappPhoneField = z
  .string()
  .trim()
  .regex(/^[0-9+\-\s().]+$/, 'Nomor WhatsApp hanya boleh berisi angka')
  .transform(normalizeWhatsApp)
  .refine((digits) => /^\d{10,15}$/.test(digits), 'Nomor WhatsApp tidak valid. Contoh: 081234567890');
