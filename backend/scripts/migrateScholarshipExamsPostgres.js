import pg from 'pg';
import mongoose from 'mongoose';
import '../server/utils/loadEnv.js';
import '../server/models/ScholarshipExam.js';
import '../server/models/ScholarshipExamAttempt.js';
import '../server/models/ScholarshipExamEnrollment.js';
import '../server/models/ScholarshipExamClass.js';
import '../server/models/ScholarshipStudent.js';
import '../server/models/ScholarshipPasswordConfig.js';

const { Client } = pg;
const quoteIdentifier = (identifier) => `"${String(identifier).replaceAll('"', '""')}"`;
const toSnakeCase = (value) =>
  value.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replaceAll('.', '_').toLowerCase();

const getModelColumns = (model) => {
  const roots = new Map();
  for (const [pathName, schemaType] of Object.entries(model.schema.paths)) {
    if (pathName === '_id' || pathName === '__v') continue;
    const rootName = pathName.split('.')[0];
    if (roots.has(rootName)) continue;
    const sqlType = pathName.includes('.')
      ? 'JSONB'
      : {
          String: 'TEXT',
          Number: 'DOUBLE PRECISION',
          Boolean: 'BOOLEAN',
          Date: 'TIMESTAMPTZ',
          Buffer: 'BYTEA',
          ObjectId: 'TEXT',
        }[schemaType.instance] || 'JSONB';
    roots.set(rootName, { column: toSnakeCase(rootName), sqlType });
  }
  return [...roots.values()];
};

const run = async () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured.');
  if (!['postgres:', 'postgresql:'].includes(new URL(process.env.DATABASE_URL).protocol)) {
    throw new Error('DATABASE_URL must use PostgreSQL.');
  }

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 10000,
  });
  await client.connect();
  try {
    await client.query('BEGIN');
    for (const name of mongoose.modelNames()) {
      const model = mongoose.model(name);
      const columns = getModelColumns(model);
      const definitions = [
        `${quoteIdentifier('id')} TEXT PRIMARY KEY`,
        `${quoteIdentifier('legacy_document')} JSONB NOT NULL`,
        ...columns.map(({ column, sqlType }) => `${quoteIdentifier(column)} ${sqlType}`),
      ];
      await client.query(
        `CREATE TABLE IF NOT EXISTS public.${quoteIdentifier(model.collection.collectionName)}
         (${definitions.join(', ')})`
      );
    }
    await client.query(`
      ALTER TABLE IF EXISTS public.scholarshipstudents
        ADD COLUMN IF NOT EXISTS password_version DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS password_reset_by TEXT,
        ADD COLUMN IF NOT EXISTS password_reset_at TIMESTAMPTZ
    `);
    await client.query('COMMIT');
    console.log('Scholarship exam PostgreSQL tables are ready.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
};

run().catch((error) => {
  console.error('Scholarship exam schema migration failed:', error);
  process.exitCode = 1;
});
