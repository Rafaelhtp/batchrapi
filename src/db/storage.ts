import path from 'path';

/**
 * Lokasi data. Di Railway hanya folder volume yang bertahan saat aplikasi diperbarui, jadi volume selalu didahulukan
 * daripada DATABASE_PATH dan UPLOADS_DIR.
 */
const volume = () => process.env.RAILWAY_VOLUME_MOUNT_PATH;

export function databasePath(): string {
  const mount = volume();
  return mount ? path.resolve(mount, 'takar.db') : process.env.DATABASE_PATH || path.resolve('data', 'takar.db');
}

export function uploadsPath(): string {
  const mount = volume();
  return mount ? path.resolve(mount, 'uploads') : path.resolve(process.env.UPLOADS_DIR || 'uploads');
}

/** `null` jika tidak berjalan di Railway, karena tidak ada cara untuk mengetahuinya. */
export function isStoragePermanent(): boolean | null {
  return process.env.RAILWAY_PROJECT_ID ? Boolean(volume()) : null;
}
