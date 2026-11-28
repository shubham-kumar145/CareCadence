// Demo data. Run: npm run seed   (this WIPES the database named in MONGODB_URI)
import 'dotenv/config';
import mongoose from 'mongoose';
import { config } from './lib/core.js';
import { seedDemoData, DEMO_SUMMARY } from './demoData.js';

await mongoose.connect(config.mongoUrl);
await mongoose.connection.db.dropDatabase();
for (const m of Object.values(mongoose.models)) await m.syncIndexes();
await seedDemoData();
console.log(`Seeded.
${DEMO_SUMMARY}`);
await mongoose.disconnect();
