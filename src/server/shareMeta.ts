import type { DB } from '../db/connection.ts';
import { formatDateTimeWIB, formatRupiah } from '../lib/utils.ts';

/**
 * WhatsApp dan media sosial membaca pratinjau tautan langsung dari HTML tanpa menjalankan React,
 * jadi judul dan keterangannya harus diisi oleh server.
 */

const PLACEHOLDER = '<!--share-meta-->';

interface ShareInfo {
  title: string;
  description: string;
}

const DEFAULT_INFO: ShareInfo = {
  title: 'TAKAR, Culinary Business Management System',
  description: 'Terima pesanan PO, catat DP, hitung belanja bahan, dan lihat untungnya sebelum mulai memasak.',
};

function batchInfo(db: DB, id: number, now: Date): ShareInfo | null {
  const batch = db
    .prepare(
      `SELECT b.name, b.status, b.open_at, b.close_at, s.name as store,
              (SELECT MIN(COALESCE(bp.price_override, p.price)) FROM batch_products bp JOIN products p ON p.id = bp.product_id
               WHERE bp.batch_id = b.id) as price
       FROM batches b JOIN stores s ON s.id = b.store_id WHERE b.id = ? AND s.is_trial = 0`,
    )
    .get(id) as
    | { name: string; status: string; open_at: string; close_at: string; store: string; price: number | null }
    | undefined;
  if (!batch) return null;

  const title = `${batch.name} · ${batch.store}`;
  if (batch.status !== 'open' || Date.parse(batch.close_at) <= now.getTime()) {
    return { title, description: 'PO ini sudah ditutup.' };
  }
  const price = batch.price === null ? '' : `Mulai ${formatRupiah(batch.price).replace(/\u00a0/g, ' ')}. `;
  const opensLater = Date.parse(batch.open_at) > now.getTime();
  const schedule = opensLater ? `Buka ${formatDateTimeWIB(batch.open_at)}.` : `Tutup ${formatDateTimeWIB(batch.close_at)}.`;
  return { title, description: price + schedule };
}

function storeInfo(db: DB, slug: string): ShareInfo | null {
  const store = db.prepare('SELECT name, city, description FROM stores WHERE slug = ? AND is_trial = 0').get(slug) as
    | { name: string; city: string; description: string }
    | undefined;
  return store ? { title: `${store.name} · ${store.city}`, description: store.description || DEFAULT_INFO.description } : null;
}

const escapeHtml = (value: string) => value.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&#39;', '"': '&quot;' })[c]!);

export function withShareMeta(db: DB, html: string, path: string, origin: string, now: Date = new Date()): string {
  const batchId = path.match(/^\/batches\/(\d+)\/?$/)?.[1];
  const slug = path.match(/^\/stores\/([a-z0-9-]+)\/?$/)?.[1];
  const info = (batchId && batchInfo(db, Number(batchId), now)) || (slug && storeInfo(db, slug)) || DEFAULT_INFO;

  const tags = [
    ['og:type', 'website'],
    ['og:site_name', 'TAKAR'],
    ['og:locale', 'id_ID'],
    ['og:url', origin + path],
    ['og:title', info.title],
    ['og:description', info.description],
    ['og:image', `${origin}/bagikan.jpg`],
    ['og:image:width', '1200'],
    ['og:image:height', '630'],
  ].map(([property, content]) => `<meta property="${property}" content="${escapeHtml(content)}" />`);
  tags.push('<meta name="twitter:card" content="summary_large_image" />');
  // Pengganti berupa fungsi, karena tanda $ dalam teks pengganti punya arti khusus.
  return html.replace(PLACEHOLDER, () => tags.join('\n    '));
}
