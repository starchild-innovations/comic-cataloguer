
// Load .env before any imported module reads process.env.
import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import pino from 'pino';

import uploadRoutes from './routes/upload.js';
import enrichRoutes from './routes/enrich.js';
import priceRoutes from './routes/price.js';
import comicsRoutes from './routes/comics.js';
import exportRoutes from './routes/export.js';
import listingRoutes from './routes/listing.js';
import compsRoutes from './routes/comps.js';
import statsRoutes from './routes/stats.js';
import limitsRoutes from './routes/limits.js';
import errorMiddleware, { apiNotFound } from './middleware/error.js';
import { createLocalGuard } from './middleware/localGuard.js';
import filesRoutes from './routes/files.js';
import { migrateEditedDetails } from './lib/editsMigration.js';
import { clearOldUploads } from './lib/storage.js';
import { retiredModelWarnings } from './lib/models.js';


dotenv.config();
const logger = pino({ level: 'info' });
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT || 4310);
const MONGODB_URI = process.env.MONGODB_URI;

let serverRef = null;

export function getPort(){ return PORT; }

export async function spawnServer(){
  const app = express();

  // Security & JSON
  // This server speaks plain http. Helmet's default would tell the browser to fetch the
  // page's own CSS and scripts over https, which leaves an ALLOWED_HOSTS name blank.
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
  // Right host only (DNS rebinding), and no uploads or changes from other sites.
  const allowedHosts = (process.env.ALLOWED_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean);
  app.use(createLocalGuard({ allowedHosts }));
  app.use(express.json({ limit: '10mb' }));
  // No CORS and no form-encoded bodies: the app's own page is same-origin, and
  // other sites or local tools should not be able to read or post to the API.
  app.use('/api', filesRoutes);

  if (!MONGODB_URI) throw new Error('MONGODB_URI is not set. Copy .env.example to .env first.');
  try {
    // Fail in seconds, not the driver's default 30, when MongoDB is not running.
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    logger.info('Connected to MongoDB');
  } catch (err) {
    logger.error({ err }, 'MongoDB connection failed');
    const shown = String(MONGODB_URI).replace(/\/\/[^@/]+@/, '//'); // hide any password
    const friendly = new Error(`Can't reach MongoDB at ${shown}. Start MongoDB (or check MONGODB_URI in .env), then try again.`);
    friendly.cause = err;
    throw friendly;
  }

  try {
    const n = await migrateEditedDetails();
    if (n) logger.info({ n }, 'Folded saved corrections into the shown details');
  } catch (err) {
    logger.warn({ err }, 'Could not fold saved corrections into the shown details');
  }

  // Static renderer
  const rendererDir = path.resolve(__dirname, '../renderer');
  app.use(express.static(rendererDir));

  // API routes
  app.use('/api', uploadRoutes);
  app.use('/api', enrichRoutes);
  app.use('/api', priceRoutes);
  app.use('/api', comicsRoutes);
  app.use('/api', exportRoutes);
  app.use('/api', listingRoutes);
  app.use('/api', compsRoutes);
  app.use('/api', statsRoutes);
  app.use('/api', limitsRoutes);

  // An unknown /api path is a JSON 404; any other path is the app's page.
  app.use('/api', apiNotFound);
  // Fallback to SPA
  app.get('*', (_req, res) => res.sendFile(path.join(rendererDir, 'index.html')));

  // Errors
  app.use(errorMiddleware);

  await new Promise((resolve, reject) => {
    // Only this computer: the app has no login.
    serverRef = app.listen(PORT, '127.0.0.1', () => {
      logger.info({ PORT }, 'Server listening');
      resolve();
    });
    serverRef.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        reject(new Error(`Port ${PORT} is already in use. Comic Cataloguer may already be running: close it, or set PORT in .env.`));
      } else {
        reject(err);
      }
    });
  });
  await clearOldUploads();
  retiredModelWarnings().forEach((line) => console.warn(line));
  return serverRef;
}

if (process.argv[1] && process.argv[1].endsWith('index.js')) {
  // Allow standalone run for dev: print the reason and exit instead of a stack trace.
  spawnServer().catch((err) => {
    console.error(`Comic Cataloguer server could not start: ${(err && err.message) || err}`);
    process.exit(1);
  });
}
