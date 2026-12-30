import { beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, type DB } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { withShareMeta } from '../src/server/shareMeta.ts';

const NOW = new Date('2026-12-30T03:00:00Z');
const ORIGIN = 'https://takar.example';
const HTML = `<!doctype html><html><head><title>TAKAR</title><!--share-meta--></head><body></body></html>`;

let db: DB;
beforeEach(() => {
  db = createDatabase(':memory:');
  seedDatabase(db, { now: NOW });
});

const meta = (path: string) => {
  const html = withShareMeta(db, HTML, path, ORIGIN, NOW);
  const tag = (name: string) => html.match(new RegExp(`(?:property|name)="${name}" content="([^"]*)"`))?.[1];
  return { html, title: tag('og:title'), description: tag('og:description'), image: tag('og:image'), url: tag('og:url') };
};
const openId = (slug: string) =>
  (
    db
      .prepare(`SELECT b.id FROM batches b JOIN stores s ON s.id = b.store_id WHERE s.slug = ? AND b.status = 'open'`)
      .get(slug) as { id: number }
  ).id;

describe('Pratinjau tautan di WhatsApp', () => {
  it('tautan PO menyebut nama PO, dapur, harga, dan waktu tutupnya', () => {
    const id = openId('dimsum-mbak-rina');
    const m = meta(`/batches/${id}`);
    expect(m.title).toBe('PO Dimsum &amp; Risoles Frozen Mingguan #08 · Dimsum Mbak Rina');
    expect(m.description).toContain('Mulai Rp 42.000');
    expect(m.description).toContain('Tutup 31 Des 2026, 15.00 WIB');
    expect(m.image).toBe(`${ORIGIN}/bagikan.jpg`);
    expect(m.url).toBe(`${ORIGIN}/batches/${id}`);
  });

  it('tautan PO yang sudah ditutup tidak mengajak memesan', () => {
    const id = openId('dimsum-mbak-rina');
    db.prepare(`UPDATE batches SET status = 'closed' WHERE id = ?`).run(id);
    expect(meta(`/batches/${id}`).description).toBe('PO ini sudah ditutup.');
  });

  it('tautan dapur menyebut nama dan keterangannya', () => {
    const m = meta('/stores/dapur-bu-sari');
    expect(m.title).toBe('Dapur Bu Sari · Bandung');
    expect(m.description).toContain('Lapis Legit Wijsman');
  });

  it('halaman lain, PO yang tidak ada, dan toko coba memakai pratinjau umum', () => {
    db.prepare(`UPDATE stores SET is_trial = 1 WHERE slug = 'dimsum-mbak-rina'`).run();
    const home = meta('/');
    expect(home.title).toContain('TAKAR');
    for (const path of ['/batches/9999', '/batches/abc', `/batches/${openId('dimsum-mbak-rina')}`, '/stores/dimsum-mbak-rina', '/stores/%']) {
      const m = meta(path);
      expect([m.title, m.description], path).toEqual([home.title, home.description]);
    }
  });

  it('nama PO tidak bisa menyisipkan kode ke halaman', () => {
    const id = openId('dapur-bu-sari');
    db.prepare('UPDATE batches SET name = ? WHERE id = ?').run(`"><script>alert(1)</script> $& $'`, id);
    const { html, title } = meta(`/batches/${id}`);
    expect(html).not.toContain('<script>');
    expect(title).toContain('$&amp; $&#39;');
  });
});
