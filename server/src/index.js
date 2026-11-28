import 'dotenv/config';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { config } from './lib/core.js';
import { aiProviders } from './lib/ai.js';
import { startJobs } from './jobs/ladder.js';

await mongoose.connect(config.mongoUrl);
console.log('MongoDB connected');
const app = createApp();
app.listen(config.port, '0.0.0.0', () => {
  console.log(`CareCadence API on http://localhost:${config.port}  (AI: ${aiProviders().join(' then ') || 'rules only'})`);
  startJobs();
});
