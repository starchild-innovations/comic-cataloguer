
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
import errorMiddleware from './middleware/error.js';
import { createLocalGuard } from './middleware/localGuard.js';
import filesRoutes from './routes/files.js';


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
  app.use(helmet());
  // Right host only (DNS rebinding), and no uploads or changes from other sites.
  const allowedHosts = (process.env.ALLOWED_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean);
  app.use(createLocalGuard({ allowedHosts }));
  app.use(express.json({ limit: '10mb' }));
  // No CORS and no form-encoded bodies: the app's own page is same-origin, and
  // other sites or local tools should not be able to read or post to the API.
  app.use('/api', filesRoutes);

  if (!MONGODB_URI) throw new Error('MONGODB_URI is not set');
  try {
    await mongoose.connect(MONGODB_URI);
    logger.info('Connected to MongoDB');
  } catch (err) {
    logger.error({ err }, 'MongoDB connection failed');
    throw err;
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

  // Fallback to SPA
  app.get('*', (_req, res) => res.sendFile(path.join(rendererDir, 'index.html')));

  // Errors
  app.use(errorMiddleware);

  await new Promise(resolve => {
    // Only this computer: the app has no login.
    serverRef = app.listen(PORT, '127.0.0.1', () => {
      logger.info({ PORT }, 'Server listening');
      resolve();
    });
  });
  return serverRef;
}

if (process.argv[1] && process.argv[1].endsWith('index.js')) {
  // Allow standalone run for dev
  spawnServer();
}
