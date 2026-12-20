/**
 * Database Migration Runner:
 *   - migrations/20261220_add_bill_footer_message.sql
 *
 * Usage:
 *   node scripts/run_migration_bill_footer.js
 *   npm run migrate:bill-footer
 */

const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvLocal();

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('❌ Error: DATABASE_URL is not set in environment or .env.local');
  process.exit(1);
}

const isSsl = connectionString.includes('sslmode=require');
const pool = new Pool({
  connectionString,
  ssl: isSsl ? { rejectUnauthorized: false } : false,
});

async function run() {
  const filePath = path.resolve(process.cwd(), 'migrations', '20261220_add_bill_footer_message.sql');
  if (!fs.existsSync(filePath)) {
    console.error(`❌ Migration file not found: ${filePath}`);
    process.exit(1);
  }

  const sqlContent = fs.readFileSync(filePath, 'utf8');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    console.log('🚀 Running migration: 20261220_add_bill_footer_message.sql');
    await client.query(sqlContent);
    await client.query('COMMIT');
    console.log('✅ Applied: 20261220_add_bill_footer_message.sql');

    const verifyRes = await client.query(`
      SELECT table_name, column_name, data_type, column_default
      FROM information_schema.columns
      WHERE table_name = 'restaurants'
        AND column_name = 'bill_footer_message';
    `);
    console.log('📋 Verified column:', verifyRes.rows);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Migration failed:', err.message || err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

run();

