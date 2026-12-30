import type { DB } from '../db/connection.ts';

/** Akhiran kunci pesanan mode coba yang bukti transfernya sengaja kurang. */
export const SHORT_SUFFIX = ':kurang';
const SHORT_BY = 50000;

type PaymentType = 'dp' | 'settlement';

export const sampleProofUrl = (orderId: number, type: PaymentType) => `/api/sample-proofs/${orderId}/${type}`;

const escapeXml = (value: string) =>
  value.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
const rupiah = (value: number) => `Rp ${value.toLocaleString('id-ID')}`;

/**
 * Gambar bukti transfer untuk pesanan contoh (akun demo dan mode coba).
 * Null jika pesanannya bukan pesanan contoh, atau yang membuka bukan penjual maupun pembelinya.
 */
export function renderSampleProof(
  db: DB,
  viewer: { id: number; storeId: number | null },
  orderId: number,
  type: string,
): string | null {
  const row = db
    .prepare(
      `SELECT o.code, o.idempotency_key as key, p.amount, p.created_at, u.name, s.name as store
       FROM orders o
       JOIN payments p ON p.order_id = o.id
       JOIN users u ON u.id = o.buyer_id
       JOIN batches b ON b.id = o.batch_id
       JOIN stores s ON s.id = b.store_id
       WHERE o.id = ? AND p.type = ? AND (s.id = ? OR o.buyer_id = ?)
         AND (o.idempotency_key LIKE 'coba:%' OR o.idempotency_key LIKE 'seed-ord-%')
       ORDER BY p.id LIMIT 1`,
    )
    .get(orderId, type, viewer.storeId, viewer.id) as
    | { code: string; key: string; amount: number; created_at: string; name: string; store: string }
    | undefined;
  if (!row) return null;

  const transferred = row.key.endsWith(SHORT_SUFFIX) ? Math.max(1000, row.amount - SHORT_BY) : row.amount;
  const time = new Date(row.created_at).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const line = (y: number, label: string, value: string) =>
    `<text x="32" y="${y}" fill="#6b7280" font-size="15">${label}</text>` +
    `<text x="368" y="${y}" fill="#10201a" font-size="15" font-weight="600" text-anchor="end">${escapeXml(value)}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400" font-family="Arial, Helvetica, sans-serif">
<rect width="400" height="400" fill="#ffffff"/>
<rect width="400" height="64" fill="#1f6b3a"/>
<text x="32" y="40" fill="#ffffff" font-size="19" font-weight="700">Transfer Berhasil</text>
<text x="368" y="40" fill="#ffffff" font-size="14" font-weight="700" text-anchor="end">CONTOH</text>
<text x="200" y="116" fill="#6b7280" font-size="15" text-anchor="middle">Nominal transfer</text>
<text x="200" y="164" fill="#10201a" font-size="40" font-weight="700" text-anchor="middle">${rupiah(transferred)}</text>
<line x1="32" y1="200" x2="368" y2="200" stroke="#e3e5d8"/>
${line(238, 'Pengirim', row.name)}
${line(272, 'Penerima', row.store)}
${line(306, 'Berita', row.code)}
${line(340, 'Waktu', time)}
</svg>`;
}
