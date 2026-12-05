import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import { randomBytes } from 'node:crypto';
import { getPostgresPool } from '../db.js';

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const ERP_SESSION_COOKIE = 'mgps_erp_sid';
export const SCHOLARSHIP_SESSION_COOKIE = 'mgps_scholarship_sid';

export const isScholarshipStudentSessionPath = (path = '') =>
  path === '/api/scholarship-exams/students' ||
  path.startsWith('/api/scholarship-exams/students/');

const isProductionLike = () =>
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.VERCEL || process.env.RENDER || process.env.RENDER_EXTERNAL_URL || process.env.RAILWAY);

const getSessionSecret = () => {
  const secret =
    process.env.SESSION_SECRET ||
    process.env.JWT_SECRET ||
    process.env.AUTH_TOKEN_SECRET;

  if (secret) return secret;

  const fallbackSecret = randomBytes(32).toString('hex');
  console.warn(
    'SESSION_SECRET is not set. Using an ephemeral session secret; all sessions will be invalidated on restart.'
  );
  return fallbackSecret;
};

export const createSessionMiddleware = (name = ERP_SESSION_COOKIE) => {
  const productionLike = isProductionLike();
  const cookie = {
    httpOnly: true,
    sameSite: productionLike ? 'none' : 'lax',
    secure: productionLike,
    maxAge: SESSION_TTL_MS,
    path: '/',
  };

  const baseOptions = {
    name,
    secret: getSessionSecret(),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    proxy: true,
    cookie,
  };

  const PostgreSQLStore = connectPgSimple(session);
  baseOptions.store = new PostgreSQLStore({
    pool: getPostgresPool(),
    tableName: 'user_sessions',
    createTableIfMissing: true,
    ttl: SESSION_TTL_MS / 1000,
    pruneSessionInterval: 60 * 15,
  });

  return session(baseOptions);
};
