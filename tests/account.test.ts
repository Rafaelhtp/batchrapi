import { mkdtempSync, rmSync } from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import path from 'path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, type DB } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { createApiRouter } from '../src/server/routes.ts';

let db: DB;
let server: Server;
let base: string;
let uploads: string;

beforeEach(async () => {
  db = createDatabase(':memory:');
  seedDatabase(db);
  uploads = mkdtempSync(path.join(tmpdir(), 'takar-'));
  const app = express();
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

const call = async (method: string, url: string, cookie = '', body?: unknown) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
};
const login = (email: string, password: string) => call('POST', '/auth/login', '', { email, password });
const change = (cookie: string, currentPassword: string, newPassword: string) =>
  call('POST', '/auth/password', cookie, { currentPassword, newPassword });

describe('Ganti kata sandi', () => {
  const EMAIL = 'budi@contoh.test';
  let budi: string;

  beforeEach(async () => {
    const res = await call('POST', '/auth/register', '', {
      email: EMAIL,
      password: 'rahasia123',
      name: 'Budi',
      phone: '081234567890',
      role: 'buyer',
    });
    budi = res.cookie;
  });

  it('kata sandi lama tidak berlaku lagi, dan perangkat lain harus masuk ulang', async () => {
    const otherDevice = (await login(EMAIL, 'rahasia123')).cookie;
    const res = await change(budi, 'rahasia123', 'lebihrahasia456');
    expect(res.status).toBe(200);

    expect((await login(EMAIL, 'rahasia123')).status).toBe(401);
    expect((await login(EMAIL, 'lebihrahasia456')).status).toBe(200);

    // Perangkat yang dipakai mengganti tetap masuk lewat sesi barunya.
    expect((await call('GET', '/orders', res.cookie)).status).toBe(200);
    for (const old of [otherDevice, budi]) {
      expect((await call('GET', '/orders', old)).status).toBe(401);
      expect((await call('GET', '/auth/me', old)).body.user).toBeNull();
    }
  });

  it('ditolak jika kata sandi sekarang salah atau yang baru terlalu pendek', async () => {
    const wrong = await change(budi, 'tebakan', 'lebihrahasia456');
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toContain('Kata sandi sekarang salah');
    expect((await change(budi, 'rahasia123', '12345')).status).toBe(400);
    expect((await change('', 'rahasia123', 'lebihrahasia456')).status).toBe(401);
    expect((await login(EMAIL, 'rahasia123')).status).toBe(200);
  });

  it('tebakan yang salah ditahan setelah 10 kali, sama seperti saat login', async () => {
    for (let i = 0; i < 10; i += 1) expect((await change(budi, `tebakan${i}`, 'lebihrahasia456')).status).toBe(400);
    expect((await change(budi, 'rahasia123', 'lebihrahasia456')).status).toBe(429);
  });

  it('akun contoh dan dapur coba tidak bisa diganti, supaya pengunjung lain tetap bisa masuk', async () => {
    for (const email of ['sari@takar.test', 'andi@pembeli.id']) {
      const { cookie } = await login(email, 'demo1234');
      const res = await change(cookie, 'demo1234', 'dikunci123');
      expect(res.status).toBe(403);
      expect(res.body.error).toContain('contoh');
      expect((await login(email, 'demo1234')).status).toBe(200);
    }
    const trial = await call('POST', '/trial/start');
    expect((await change(trial.cookie, '', 'dikunci123')).status).toBe(403);
  });
});
