import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import authRoutes from './routes/auth.js';
import apiRoutes from './routes/api.js';
import historyRoutes from './routes/history.js';
import { config, HttpError } from './lib/core.js';
import { aiProviders } from './lib/ai.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
  app.use(cors({ origin: config.corsOrigins.includes('*') ? true : config.corsOrigins }));
  app.use('/api/assist/transcribe', express.json({ limit: '1600kb' })); // voice clips; everything else stays small
  app.use('/api/medications/scan', express.json({ limit: '6mb' })); // a photo of a prescription
  app.use(express.json({ limit: '200kb' }));
  if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

  app.get('/api/health', (_req, res) => res.json({ ok: true, db: mongoose.connection.readyState === 1, ai: aiProviders().length ? aiProviders().join('+').toLowerCase() : 'rules', demoFast: config.demoFast, time: new Date() }));
  app.use('/api', authRoutes);
  app.use('/api', apiRoutes);
  app.use('/api', historyRoutes);

  // Serve the built web app (same origin = simpler WebView + no CORS in production)
  const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist, { maxAge: '1h', index: false }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
  }

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = err.status || (err.name === 'CastError' ? 400 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong. Please try again.' : err.message, details: err.extra });
  });
  return app;
}
