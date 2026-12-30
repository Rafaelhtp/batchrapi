import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type { DB } from '../db/connection.ts';

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

// Dipakai hanya jika SESSION_SECRET belum diatur: login tetap jalan, tetapi berakhir saat server dinyalakan ulang.
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

export function hasPersistentSecret(): boolean {
  return (process.env.SESSION_SECRET ?? '').length >= 16;
}

function getSessionSecret(): string {
  return hasPersistentSecret() ? process.env.SESSION_SECRET! : EPHEMERAL_FALLBACK_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export interface SessionPayload {
  userId: number;
  email: string;
  role: 'buyer' | 'admin';
  exp: number;
  /** Waktu sesi dibuat, dalam milidetik */
  iat: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp' | 'iat'>, ttlSeconds = SESSION_TTL_SECONDS): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    iat: Date.now(),
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.userId || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: 'buyer' | 'admin';
  phone: string;
  storeId: number | null;
  storeSlug: string | null;
  storeName: string | null;
  /** Pemilik dapur contoh dari mode coba */
  isTrial: boolean;
}

export interface AuthedRequest extends Request {
  authUser?: AuthUser;
}

export function loadUserById(db: DB, userId: number): AuthUser | null {
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.phone,
              s.id as store_id, s.slug as store_slug, s.name as store_name, s.is_trial
       FROM users u
       LEFT JOIN stores s ON s.owner_id = u.id
       WHERE u.id = ?
       LIMIT 1`,
    )
    .get(userId) as
    | {
        id: number;
        email: string;
        name: string;
        role: 'buyer' | 'admin';
        phone: string;
        store_id: number | null;
        store_slug: string | null;
        store_name: string | null;
        is_trial: number | null;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    phone: row.phone,
    storeId: row.store_id ?? null,
    storeSlug: row.store_slug ?? null,
    storeName: row.store_name ?? null,
    isTrial: row.is_trial === 1,
  };
}

const SESSION_COOKIE = 'takar_session';

/** httpOnly: JavaScript di halaman tidak bisa membaca cookie ini. SameSite=Lax: situs lain tidak bisa memakainya untuk POST. */
function cookieOptions(req: Request) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  return { httpOnly: true, sameSite: 'lax' as const, secure: isHttps, path: '/' };
}

export function startSession(req: Request, res: Response, user: AuthUser) {
  const token = signSessionToken({ userId: user.id, email: user.email, role: user.role }, SESSION_TTL_SECONDS);
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(req), maxAge: SESSION_TTL_SECONDS * 1000 });
}

export function endSession(req: Request, res: Response) {
  res.clearCookie(SESSION_COOKIE, cookieOptions(req));
}

function readSessionToken(req: Request): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === SESSION_COOKIE && value) return value;
  }
  return null;
}

/** Sesi yang dibuat sebelum kata sandinya diganti tidak berlaku lagi, supaya perangkat lain ikut keluar. */
function isSessionOutdated(db: DB, session: SessionPayload): boolean {
  const changedAt = db.prepare('SELECT password_changed_at FROM users WHERE id = ?').pluck().get(session.userId) as string | null;
  return Boolean(changedAt) && (session.iat ?? 0) < Date.parse(changedAt!);
}

export function createAuthMiddleware(db: DB) {
  const optionalAuth = (req: AuthedRequest, _res: Response, next: NextFunction) => {
    const token = readSessionToken(req);
    if (token) {
      const payload = verifySessionToken(token);
      if (payload && !isSessionOutdated(db, payload)) {
        const user = loadUserById(db, payload.userId);
        if (user) {
          req.authUser = user;
        }
      }
    }
    next();
  };

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const token = readSessionToken(req);
    if (!token) {
      res.status(401).json({ error: 'Silakan masuk terlebih dahulu.' });
      return;
    }
    const payload = verifySessionToken(token);
    if (!payload || isSessionOutdated(db, payload)) {
      res.status(401).json({ error: 'Sesi tidak valid atau telah kedaluwarsa.' });
      return;
    }
    const user = loadUserById(db, payload.userId);
    if (!user) {
      res.status(401).json({ error: 'Akun tidak ditemukan.' });
      return;
    }
    req.authUser = user;
    next();
  };

  const requireAdmin = (req: AuthedRequest, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      if (!req.authUser || req.authUser.role !== 'admin') {
        res.status(403).json({ error: 'Akses ditolak. Halaman ini khusus akun Pemilik UMKM.' });
        return;
      }
      next();
    });
  };

  return { optionalAuth, requireAuth, requireAdmin };
}
