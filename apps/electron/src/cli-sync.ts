#!/usr/bin/env ts-node
/**
 * CLI script to run the iMessage sync without the Electron GUI
 */

import * as path from 'path';
import * as dotenv from 'dotenv';
import { SyncManager } from './sync';

// Load environment variables
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const OPENAI_KEY = process.env.OPENAI_API_KEY;

async function main() {
  console.log('🚀 Starting iMessage Sync CLI...\n');

  // Validate environment
  const missing: string[] = [];
  if (!SUPABASE_URL) missing.push('SUPABASE_URL');
  if (!SUPABASE_KEY) missing.push('SUPABASE_SERVICE_KEY');
  if (!OPENAI_KEY) missing.push('OPENAI_API_KEY');

  if (missing.length > 0) {
    console.error('❌ Missing environment variables:');
    missing.forEach(v => console.error(`   - ${v}`));
    console.error('\nPlease set these in apps/electron/.env');
    process.exit(1);
  }

  const syncManager = new SyncManager(SUPABASE_URL!, SUPABASE_KEY!, OPENAI_KEY!);

  try {
    console.log('📱 Initializing sync manager...');
    await syncManager.initialize();
    console.log('✅ Connected to iMessage database and Supabase\n');

    console.log('📤 Starting historical sync...');
    console.log('   This may take a while depending on your message count.\n');

    await syncManager.runHistoricalSync((progress, total) => {
      const percent = Math.round((progress / total) * 100);
      process.stdout.write(`\r   Progress: ${progress}/${total} messages (${percent}%)`);
    });

    console.log('\n\n✅ Historical sync complete!');
    
    const state = syncManager.getSyncState();
    console.log(`\n📊 Sync Summary:`);
    console.log(`   - Messages synced: ${state.totalMessagesSynced}`);
    console.log(`   - Contacts synced: ${state.totalContactsSynced}`);
    console.log(`   - Last sync time: ${state.lastSyncTime?.toISOString()}`);

  } catch (error) {
    console.error('\n❌ Sync error:', error instanceof Error ? error.message : error);
    process.exit(1);
  } finally {
    syncManager.cleanup();
  }
}

main();


