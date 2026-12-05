import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { chmod, mkdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';

const directory = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.MIGRATION_TOOL_PORT || 4178);
const sessions = new Map();
let migrationInProgress = false;
const cookieName = 'mgps_db_migration';
const sessionLifetime = 30 * 60 * 1000;
const backupRoot = resolve(homedir(), '.mgps-erp-migration-backups');
const maxBodyBytes = 16 * 1024;
const quoteIdentifier = (value) => `"${value.replaceAll('"', '""')}"`;

class ToolError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

if (process.platform !== 'linux') {
  throw new Error('Run this tool inside Ubuntu/WSL so localhost reaches the WSL database and backups stay private.');
}

process.umask(0o077);

const parseDatabaseUrl = (value, label) => {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ToolError(`${label} must be a valid PostgreSQL connection URL.`);
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new ToolError(`${label} must use PostgreSQL.`);
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const database = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  if (!hostname || !database || !url.username) {
    throw new ToolError(`${label} must include a host, database name, and username.`);
  }
  if (hostname.includes('-pooler.')) {
    throw new ToolError(`${label} must use a direct, non-pooled connection URL for pg_dump/pg_restore.`);
  }

  const isLocal = ['localhost', '127.0.0.1', '::1'].includes(hostname);
  const sslMode = url.searchParams.get('sslmode') || (isLocal ? 'prefer' : 'require');
  if (!isLocal && !['require', 'verify-ca', 'verify-full'].includes(sslMode)) {
    throw new ToolError(`${label} must use a TLS-required sslmode.`);
  }

  const env = {
    ...process.env,
    PGHOST: hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: database,
    PGSSLMODE: sslMode,
    PGCONNECT_TIMEOUT: '10',
  };
  for (const [parameter, variable] of [
    ['sslrootcert', 'PGSSLROOTCERT'],
    ['sslcert', 'PGSSLCERT'],
    ['sslkey', 'PGSSLKEY'],
  ]) {
    const setting = url.searchParams.get(parameter);
    if (setting) env[variable] = setting;
  }

  return {
    url,
    hostname,
    port: url.port || '5432',
    database,
    env,
  };
};

const publicDatabaseInfo = (database, info) => ({
  host: database.hostname,
  port: database.port,
  database: info.database,
  version: info.version,
  versionNumber: info.versionNumber,
});

const databaseIdentity = (database) =>
  `${database.hostname}:${database.port}/${database.database}`.toLowerCase();

const runPsql = (database, sql, phase, session, singleTransaction = false) => {
  const args = [
    '--no-psqlrc',
    '--tuples-only',
    '--no-align',
    '--set=ON_ERROR_STOP=1',
    ...(singleTransaction ? ['--single-transaction'] : []),
    '--dbname',
    database.database,
    '--command',
    sql,
  ];
  return runCommand('psql', args, database.env, phase, session);
};

const getDatabaseInfo = async (database) => {
  const output = await runPsql(
    database,
    `SELECT json_build_object(
       'database', current_database(),
       'version', current_setting('server_version'),
       'versionNumber', current_setting('server_version_num')::integer
     )::text`,
    'Inspecting database'
  );
  try {
    return JSON.parse(output.trim());
  } catch {
    throw new ToolError('Could not parse PostgreSQL connection details.', 502);
  }
};

const quoteLiteral = (value) => `'${value.replaceAll("'", "''")}'`;

const getTableCounts = async (database) => {
  const tablesOutput = await runPsql(
    database,
    `SELECT COALESCE(
       json_agg(json_build_object('schema', table_schema, 'table', table_name)
                ORDER BY table_schema, table_name),
       '[]'::json
     )::text
     FROM information_schema.tables
     WHERE table_schema NOT IN ('information_schema', 'pg_catalog')
       AND table_schema NOT LIKE 'pg_toast%'
       AND table_schema NOT LIKE 'pg_temp_%'
       AND table_type = 'BASE TABLE'`,
    'Listing database tables'
  );
  let tables;
  try {
    tables = JSON.parse(tablesOutput.trim());
  } catch {
    throw new ToolError('Could not list PostgreSQL tables for verification.', 502);
  }
  if (!tables.length) return new Map();

  const queries = tables.map(({ schema, table }) =>
    `SELECT ${quoteLiteral(schema)}::text AS schema_name, ` +
    `${quoteLiteral(table)}::text AS table_name, ` +
    `count(*)::text AS row_count FROM ${quoteIdentifier(schema)}.${quoteIdentifier(table)}`
  );
  const countsOutput = await runPsql(
    database,
    `SELECT COALESCE(
       json_agg(json_build_object('schema', schema_name, 'table', table_name, 'count', row_count)
                ORDER BY schema_name, table_name),
       '[]'::json
     )::text
     FROM (${queries.join(' UNION ALL ')}) AS table_counts`,
    'Counting database rows'
  );
  try {
    return new Map(
      JSON.parse(countsOutput.trim()).map(({ schema, table, count }) => [`${schema}.${table}`, count])
    );
  } catch {
    throw new ToolError('Could not parse PostgreSQL table counts for verification.', 502);
  }
};

const publicCounts = (counts) => ({
  tableCount: counts.size,
  rowCount: [...counts.values()].reduce((total, count) => total + BigInt(count), 0n).toString(),
});

const sanitizeOutput = (value) =>
  value
    .replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi, '[database URL redacted]')
    .slice(-5000);

const runCommand = (command, args, env, phase, session) =>
  new Promise((resolveCommand, rejectCommand) => {
    if (session) session.status.phase = phase;
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const capture = (chunk) => {
      output = `${output}${chunk.toString()}`.slice(-8000);
    };
    child.stdout.on('data', capture);
    child.stderr.on('data', capture);
    child.once('error', (error) => rejectCommand(new ToolError(`${phase}: ${error.message}`, 502)));
    child.once('close', (code) => {
      if (code === 0) return resolveCommand(output.trim());
      rejectCommand(
        new ToolError(
          `${phase} failed${output.trim() ? `: ${sanitizeOutput(output.trim())}` : '.'}`,
          502
        )
      );
    });
  });

const dumpDatabase = (database, filePath, phase, session) =>
  runCommand(
    process.env.PG_DUMP_PATH || 'pg_dump',
    ['--format=custom', '--no-owner', '--no-acl', '--file', filePath],
    database.env,
    phase,
    session
  );

const clearUserSchemas = async (database) => {
  await runPsql(
    database,
    `DO $migration$
     DECLARE schema_record record;
     BEGIN
       FOR schema_record IN
         SELECT schema_name
         FROM information_schema.schemata
         WHERE schema_name NOT IN ('information_schema', 'pg_catalog')
           AND schema_name NOT LIKE 'pg_toast%'
           AND schema_name NOT LIKE 'pg_temp_%'
         ORDER BY schema_name
       LOOP
         EXECUTE format('DROP SCHEMA %I CASCADE', schema_record.schema_name);
       END LOOP;
       EXECUTE 'CREATE SCHEMA public AUTHORIZATION CURRENT_USER';
     END
     $migration$`,
    'Clearing destination schemas',
    null,
    true
  );
};

const restoreDatabase = async (database, filePath, phase, session) => {
  await clearUserSchemas(database);
  await runCommand(
    process.env.PG_RESTORE_PATH || 'pg_restore',
    [
      '--clean',
      '--if-exists',
      '--no-owner',
      '--no-acl',
      '--exit-on-error',
      '--single-transaction',
      '--dbname',
      database.database,
      filePath,
    ],
    database.env,
    phase,
    session
  );
};

const verifyCounts = (source, target) => {
  const mismatches = [];
  for (const [table, count] of source) {
    if (target.get(table) !== count) {
      mismatches.push(`${table} (source ${count}, target ${target.get(table) ?? 'missing'})`);
    }
  }
  for (const [table, count] of target) {
    if (!source.has(table)) mismatches.push(`${table} (target-only, ${count} rows)`);
  }
  if (mismatches.length) {
    throw new Error(`Post-restore table counts differ: ${mismatches.slice(0, 20).join('; ')}`);
  }
};

const readJson = async (request) => {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body) > maxBodyBytes) throw new ToolError('Request is too large.', 413);
  }
  try {
    return JSON.parse(body || '{}');
  } catch {
    throw new ToolError('Request body must be valid JSON.');
  }
};

const sendJson = (response, status, body) => {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(JSON.stringify(body));
};

const getSession = (request, response) => {
  const cookie = request.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName}=`));
  let token = cookie?.slice(cookieName.length + 1);
  let session = token ? sessions.get(token) : null;
  if (session && Date.now() - session.lastSeen > sessionLifetime) {
    sessions.delete(token);
    session = null;
  }
  if (!session) {
    token = randomBytes(32).toString('hex');
    session = { createdAt: Date.now(), lastSeen: Date.now(), status: { phase: 'idle' } };
    sessions.set(token, session);
    response.setHeader(
      'set-cookie',
      `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=1800`
    );
  } else {
    session.lastSeen = Date.now();
  }
  return session;
};

const checkRequestOrigin = (request, portNumber) => {
  const host = request.headers.host;
  if (!['localhost', `localhost:${portNumber}`, '127.0.0.1', `127.0.0.1:${portNumber}`].includes(host)) {
    throw new ToolError('This migration tool only accepts local browser requests.', 403);
  }
  if (request.method !== 'POST') return;
  const origin = request.headers.origin;
  if (origin !== `http://${host}`) {
    throw new ToolError('Request origin is not allowed.', 403);
  }
};

const sendFile = async (response, name, contentType) => {
  const contents = await readFile(resolve(directory, name));
  response.writeHead(200, {
    'content-type': contentType,
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  response.end(contents);
};

const startMigration = async (session, confirmation, maintenanceConfirmation) => {
  if (migrationInProgress || session.status.running) throw new Error('A migration is already running.');
  const { source, target, sourceInfo, targetInfo } = session.preview || {};
  if (!source || !target || !sourceInfo || !targetInfo) {
    throw new Error('Preview both databases before starting the migration.');
  }
  if (confirmation !== target.database) {
    throw new Error('Destination database name confirmation did not match.');
  }
  if (maintenanceConfirmation !== 'I HAVE STOPPED LOCAL AND SERVER WRITES') {
    throw new Error('Confirm that writes to both databases are stopped before replacing the destination.');
  }

  migrationInProgress = true;
  session.status = { running: true, phase: 'Starting', message: 'Preparing protected backups.' };
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDirectory = resolve(backupRoot, `${timestamp}-${randomBytes(4).toString('hex')}`);
  const sourceBackup = resolve(backupDirectory, 'source.dump');
  const targetBackup = resolve(backupDirectory, 'destination-before-migration.dump');
  let targetChanged = false;
  let targetRecovered = false;

  try {
    await mkdir(backupDirectory, { recursive: true, mode: 0o700 });
    await chmod(backupDirectory, 0o700);
    await dumpDatabase(source, sourceBackup, 'Backing up the local source', session);
    await dumpDatabase(target, targetBackup, 'Backing up the online destination', session);
    await chmod(sourceBackup, 0o600);
    await chmod(targetBackup, 0o600);

    session.status.phase = 'Replacing destination schemas and restoring source';
    targetChanged = true;
    await restoreDatabase(target, sourceBackup, 'Restoring the local source to the destination', session);
    session.status.phase = 'Verifying table row counts';
    const [sourceCounts, targetCounts] = await Promise.all([
      getTableCounts(source),
      getTableCounts(target),
    ]);
    verifyCounts(sourceCounts, targetCounts);

    session.status = {
      running: false,
      phase: 'Complete',
      message: 'Migration verified. Both pre-migration backups were retained.',
      source: publicDatabaseInfo(source, sourceInfo),
      target: publicDatabaseInfo(target, targetInfo),
      counts: publicCounts(sourceCounts),
      backupDirectory,
    };
  } catch (error) {
    const message = sanitizeOutput(error.message);
    let recoveryMessage = 'Destination was not modified.';
    if (targetChanged) {
      session.status.phase = 'Recovering the destination backup';
      try {
        await restoreDatabase(target, targetBackup, 'Recovering the destination backup', session);
        targetRecovered = true;
        recoveryMessage = 'The pre-migration destination backup was restored.';
      } catch (recoveryError) {
        recoveryMessage =
          `Automatic recovery failed. Do not restart the ERP against this database. Restore ${targetBackup} manually. ` +
          sanitizeOutput(recoveryError.message);
      }
    }
    session.status = {
      running: false,
      phase: targetChanged && !targetRecovered ? 'Recovery required' : 'Failed',
      message: `${message} ${recoveryMessage}`,
      backupDirectory,
    };
  } finally {
    session.source = null;
    session.target = null;
    session.preview = null;
    migrationInProgress = false;
  }
};

const handleApi = async (request, response, session, pathname) => {
  if (request.method === 'POST') checkRequestOrigin(request, port);

  if (pathname === '/api/target' && request.method === 'GET') {
    return sendJson(response, 200, {
      target: session.targetInfo || null,
    });
  }

  if (pathname === '/api/target' && request.method === 'POST') {
    if (migrationInProgress) throw new ToolError('Wait for the current migration to finish.', 409);
    const { url } = await readJson(request);
    session.target = null;
    session.targetInfo = null;
    session.source = null;
    session.preview = null;
    session.previewCounts = null;
    const target = parseDatabaseUrl(url, 'Destination URL');
    const info = await getDatabaseInfo(target);
    session.target = target;
    session.targetInfo = publicDatabaseInfo(target, info);
    session.source = null;
    session.preview = null;
    session.status = { phase: 'idle' };
    return sendJson(response, 200, { target: session.targetInfo });
  }

  if (pathname === '/api/preview' && request.method === 'POST') {
    if (migrationInProgress) throw new ToolError('Wait for the current migration to finish.', 409);
    const { sourceUrl, targetUrl } = await readJson(request);
    if (!session.target) throw new ToolError('Inspect the destination on the first page first.', 409);
    session.source = null;
    session.preview = null;
    session.previewCounts = null;
    const source = parseDatabaseUrl(sourceUrl, 'Source URL');
    const target = parseDatabaseUrl(targetUrl, 'Destination URL');
    if (databaseIdentity(target) !== databaseIdentity(session.target)) {
      throw new ToolError('Destination must be the same database inspected on the first page.');
    }
    if (databaseIdentity(source) === databaseIdentity(target)) {
      throw new ToolError('Source and destination must be different databases.');
    }
    const [sourceInfo, targetInfo] = await Promise.all([
      getDatabaseInfo(source),
      getDatabaseInfo(target),
    ]);
    if (Math.floor(targetInfo.versionNumber / 10000) < Math.floor(sourceInfo.versionNumber / 10000)) {
      throw new ToolError('Destination PostgreSQL major version is older than the source.');
    }
    const [sourceCounts, targetCounts] = await Promise.all([
      getTableCounts(source),
      getTableCounts(target),
    ]);
    session.source = source;
    session.target = target;
    session.targetInfo = publicDatabaseInfo(target, targetInfo);
    session.preview = { source, target, sourceInfo, targetInfo };
    session.previewCounts = {
      source: publicCounts(sourceCounts),
      target: publicCounts(targetCounts),
    };
    return sendJson(response, 200, {
      source: publicDatabaseInfo(source, sourceInfo),
      target: publicDatabaseInfo(target, targetInfo),
      counts: session.previewCounts,
    });
  }

  if (pathname === '/api/migrate' && request.method === 'POST') {
    const { confirmation, maintenanceConfirmation } = await readJson(request);
    if (migrationInProgress || session.status.running) {
      throw new ToolError('A migration is already running.', 409);
    }
    if (!session.preview) throw new ToolError('Preview both databases before starting the migration.', 409);
    if (confirmation !== session.preview.target.database) {
      throw new ToolError('Destination database name confirmation did not match.');
    }
    if (maintenanceConfirmation !== 'I HAVE STOPPED LOCAL AND SERVER WRITES') {
      throw new ToolError('Confirm that writes to both databases are stopped before replacing the destination.');
    }
    void startMigration(session, confirmation, maintenanceConfirmation).catch((error) => {
      session.status = {
        running: false,
        phase: 'Failed',
        message: sanitizeOutput(error.message),
      };
    });
    return sendJson(response, 202, { accepted: true });
  }

  if (pathname === '/api/status' && request.method === 'GET') {
    return sendJson(response, 200, { status: session.status });
  }

  if (pathname === '/api/reset' && request.method === 'POST') {
    if (migrationInProgress || session.status.running) {
      throw new ToolError('Wait for the current migration to finish.', 409);
    }
    session.target = null;
    session.targetInfo = null;
    session.source = null;
    session.preview = null;
    session.previewCounts = null;
    session.status = { phase: 'idle' };
    return sendJson(response, 200, { reset: true });
  }

  return sendJson(response, 404, { error: 'Not found.' });
};

const server = createServer(async (request, response) => {
  try {
    checkRequestOrigin(request, port);
    const session = getSession(request, response);
    const pathname = new URL(request.url, `http://${request.headers.host}`).pathname;

    if (request.method === 'GET' && pathname === '/') {
      response.writeHead(302, { location: '/mig.html', 'cache-control': 'no-store' });
      return response.end();
    }
    if (request.method === 'GET' && pathname === '/mig.html') {
      return await sendFile(response, 'mig.html', 'text/html; charset=utf-8');
    }
    if (request.method === 'GET' && pathname === '/migrate.html') {
      return await sendFile(response, 'migrate.html', 'text/html; charset=utf-8');
    }
    if (request.method === 'GET' && pathname === '/style.css') {
      return await sendFile(response, 'style.css', 'text/css; charset=utf-8');
    }
    if (request.method === 'GET' && pathname === '/mig.js') {
      return await sendFile(response, 'mig.js', 'text/javascript; charset=utf-8');
    }
    if (request.method === 'GET' && pathname === '/migrate.js') {
      return await sendFile(response, 'migrate.js', 'text/javascript; charset=utf-8');
    }
    if (pathname.startsWith('/api/')) return await handleApi(request, response, session, pathname);
    return sendJson(response, 404, { error: 'Not found.' });
  } catch (error) {
    const status = error instanceof ToolError ? error.statusCode : 500;
    return sendJson(response, status, { error: sanitizeOutput(error.message) });
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Local database migration tool: http://127.0.0.1:${port}`);
  console.log('Database URLs remain in memory only; backups are written outside the repository.');
});
