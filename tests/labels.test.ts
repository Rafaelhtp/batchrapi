import { describe, expect, it } from 'vitest';
import type { OrderDetail } from '../src/lib/types.ts';
import { buildCustomerOrderLink, defaultPoSchedule, formatCountdown, getOrderStatusMeta } from '../src/lib/utils.ts';

const SECOND = 1000;
const HOUR = 3600 * SECOND;

describe('Teks di layar', () => {
  it('hitung mundur menulis "hari", bukan "h" yang bisa terbaca jam', () => {
    expect(formatCountdown(35 * HOUR + 19 * 60 * SECOND + 23 * SECOND)).toBe('1 hari 11:19:23');
    expect(formatCountdown(5 * HOUR)).toBe('05:00:00');
  });

  it('pesanan yang buktinya sudah dikirim berlabel menunggu verifikasi', () => {
    expect(getOrderStatusMeta('pending_payment', false).label).toBe('Menunggu Pembayaran');
    expect(getOrderStatusMeta('pending_payment', true).label).toBe('Menunggu Verifikasi');
    // Bukti pelunasan yang menunggu tidak menghapus kabar bahwa DP-nya sudah diterima.
    expect(getOrderStatusMeta('dp_paid', true).label).toBe('DP Terverifikasi');
  });

  it('pesan WhatsApp menyebut rekening toko, dan tidak menyisakan "ke" kosong jika rekeningnya belum diisi', () => {
    const message = (over: Partial<OrderDetail>) => {
      const order = {
        code: 'PO-1',
        status: 'pending_payment',
        total_amount: 60000,
        dp_amount: 30000,
        paid_amount: 0,
        slot_start: '2027-01-01T03:00:00Z',
        slot_end: '2027-01-01T05:00:00Z',
        ...over,
      } as OrderDetail;
      const text = new URL(buildCustomerOrderLink(order, [])).searchParams.get('text')!;
      // formatRupiah memakai spasi tak terputus setelah "Rp"
      return text.replaceAll('\u00a0', ' ').split('\n');
    };
    const rekening = 'BCA 111222333 a.n. Dewi';
    expect(message({ store_bank_info: rekening })).toContain('Mohon transfer DP Rp 30.000 ke BCA 111222333 a.n. Dewi');
    expect(message({ store_bank_info: '' })).toContain('Mohon transfer DP Rp 30.000');
    const paid = { status: 'dp_paid', paid_amount: 30000 } as const;
    expect(message({ ...paid, store_bank_info: '' })).toContain('DP sudah kami terima. Sisa pembayaran: Rp 30.000');
  });

  it('formulir PO baru mengusulkan jam ambil yang bulat, dalam WIB', () => {
    // 29 Desember 23.27 WIB: di UTC tanggalnya masih 29, tetapi 30 menit lagi sudah berganti hari di WIB.
    expect(defaultPoSchedule(new Date('2026-12-29T16:27:00Z'))).toEqual({
      openAt: '2026-12-29T23:27',
      closeAt: '2026-12-31T21:00',
      pickupStart: '2027-01-01T10:00',
      pickupEnd: '2027-01-01T18:00',
      slots: [
        { startTime: '2027-01-01T10:00', endTime: '2027-01-01T12:00' },
        { startTime: '2027-01-01T12:00', endTime: '2027-01-01T14:00' },
      ],
    });
  });
});
