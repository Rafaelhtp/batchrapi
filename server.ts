import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { getDb } from './src/db/connection.ts';
import { seedDatabase } from './src/db/seed.ts';
import { databasePath, isStoragePermanent, uploadsPath } from './src/db/storage.ts';
import { hasPersistentSecret } from './src/server/auth.ts';
import { createApiRouter } from './src/server/routes.ts';
import { withShareMeta } from './src/server/shareMeta.ts';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);
  const uploadsDir = uploadsPath();

  // Initialize relational DB & seed demo data if empty
  const db = getDb();
  seedDatabase(db);

  // Di hosting, alamat pengunjung diteruskan oleh satu proxy. Tanpa ini semua pengunjung tampak beralamat sama
  // dan berbagi batas percobaan login.
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '8mb' }));

  // Serve uploaded payment proofs & product images safely with path confinement
  app.get('/uploads/:filename', (req, res) => {
    const filename = req.params.filename;
    if (!/^[a-f0-9-]+\.(png|jpg|webp)$/.test(filename)) {
      res.status(400).send('Invalid filename');
      return;
    }
    const resolved = path.resolve(uploadsDir, filename);
    if (!resolved.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).send('Not found');
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved);
  });

  // Mount API routes
  app.use('/api', createApiRouter(db, uploadsDir, { restoreDemo: process.env.NODE_ENV === 'production' }));

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res) => {
      res.type('html').send(withShareMeta(db, indexHtml, req.path, `${req.protocol}://${req.get('host')}`));
    });
  } else {
    // Dimuat hanya saat pengembangan, supaya server produksi hemat memori.
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TAKAR berjalan di http://localhost:${PORT}, database di ${databasePath()}`);
    if (isStoragePermanent() === false) {
      console.warn('DATA AKAN HILANG saat web diperbarui: volume Railway belum terpasang di deploy ini.');
    }
    if (!hasPersistentSecret()) {
      console.warn('SESSION_SECRET belum diatur di .env: semua pengguna harus login ulang setiap server dinyalakan ulang.');
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start TAKAR server:', err);
  process.exit(1);
});
