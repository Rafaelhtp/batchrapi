import { mkdtempSync, rmSync } from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import path from 'path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { AttemptLimiter } from '../src/server/rateLimit.ts';
import { createApiRouter } from '../src/server/routes.ts';

describe('Penghitung percobaan', () => {
  it('menahan setelah batasnya tercapai, lalu membuka lagi saat waktunya habis', () => {
    const limiter = new AttemptLimiter(2, 1000);
    limiter.record('a', 0);
    expect(limiter.waitMs('a', 100)).toBe(0);
    limiter.record('a', 100);
    expect(limiter.waitMs('a', 200)).toBe(800);
    expect(limiter.waitMs('b', 200)).toBe(0);
    expect(limiter.waitMs('a', 1000)).toBe(0);
  });
});

describe('Batas percobaan di API', () => {
  let server: Server;
  let base: string;
  let uploads: string;

  beforeEach(async () => {
    const db = createDatabase(':memory:');
    seedDatabase(db);
    uploads = mkdtempSync(path.join(tmpdir(), 'takar-'));
    const app = express();
    app.set('trust proxy', 1);
    app.use(express.json());
    app.use(createApiRouter(db, uploads));
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(uploads, { recursive: true, force: true });
  });

  const post = (url: string, ip: string, body?: unknown, cookie = '') =>
    fetch(base + url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, Cookie: cookie },
      body: JSON.stringify(body ?? {}),
    });
  const login = async (password: string, ip = '10.0.0.1', email = 'sari@takar.test') =>
    (await post('/auth/login', ip, { email, password })).status;

  it('login ditahan setelah 10 kali salah, tanpa mengunci akun itu untuk orang lain', async () => {
    for (let i = 0; i < 10; i += 1) expect(await login('salah')).toBe(401);

    const blocked = await post('/auth/login', '10.0.0.1', { email: 'Sari@takar.test', password: 'demo1234' });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(((await blocked.json()) as { error: string }).error).toMatch(/Coba lagi dalam \d+ menit/);

    expect(await login('demo1234', '10.0.0.2')).toBe(200);
    expect(await login('demo1234', '10.0.0.1', 'rina@takar.test')).toBe(200);
  });

  it('login yang berhasil menghapus hitungan salah sebelumnya', async () => {
    for (let i = 0; i < 9; i += 1) await login('salah');
    expect(await login('demo1234')).toBe(200);
    for (let i = 0; i < 9; i += 1) await login('salah');
    expect(await login('demo1234')).toBe(200);
  });

  it('dapur coba dibatasi 30 per jam dari satu alamat, tetapi mengulang dapur sendiri selalu boleh', async () => {
    let cookie = '';
    for (let i = 0; i < 30; i += 1) {
      const res = await post('/trial/start', '10.0.0.1');
      expect(res.status).toBe(201);
      cookie = res.headers.getSetCookie()[0].split(';')[0];
    }
    expect((await post('/trial/start', '10.0.0.1')).status).toBe(429);
    expect((await post('/trial/start', '10.0.0.1', undefined, cookie)).status).toBe(201);
    expect((await post('/trial/start', '10.0.0.2')).status).toBe(201);
  });
});
