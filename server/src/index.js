import 'dotenv/config';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { config } from './lib/core.js';
import { aiProviders } from './lib/ai.js';
import { startJobs } from './jobs/ladder.js';

await mongoose.connect(config.mongoUrl);
console.log('MongoDB connected');
// SEED_DEMO=1: on a brand-new (empty) database, add the demo accounts once. Never touches existing data.
if (process.env.SEED_DEMO === '1' && (await mongoose.model('User').estimatedDocumentCount()) === 0) {
  const { seedDemoData, DEMO_SUMMARY } = await import('./demoData.js');
  for (const m of Object.values(mongoose.models)) await m.syncIndexes();
  await seedDemoData();
  console.log(`Empty database: demo accounts added.
${DEMO_SUMMARY}`);
}
const app = createApp();
app.listen(config.port, '0.0.0.0', () => {
  console.log(`CareCadence API on http://localhost:${config.port}  (AI: ${aiProviders().join(' then ') || 'rules only'})`);
  startJobs();
});
