import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SCHOLARSHIP_TOKEN_TTL_MS = 8 * 60 * 60 * 1000;
const getAuthSecret = () => {
  const secret =
    process.env.JWT_SECRET ||
    process.env.AUTH_TOKEN_SECRET ||
    process.env.SESSION_SECRET;

  if (secret) return secret;

  const fallbackSecret = randomBytes(32).toString('hex');
  console.warn(
    'JWT_SECRET/AUTH_TOKEN_SECRET is not set. Using an ephemeral token secret; tokens will be invalidated on restart.'
  );
  return fallbackSecret;
};

const SECRET = getAuthSecret();

const base64UrlEncode = (value) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

const base64UrlDecode = (value) =>
  JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));

const sign = (payload) =>
  createHmac('sha256', SECRET).update(payload).digest('base64url');

const createSignedToken = (claims) => {
  const payload = base64UrlEncode(claims);
  return `${payload}.${sign(payload)}`;
};

const verifySignedToken = (token = '') => {
  try {
    const [payload, signature] = token.split('.');
    if (!payload || !signature) return null;

    const expected = sign(payload);
    const providedBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (
      providedBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(providedBuffer, expectedBuffer)
    ) {
      return null;
    }

    return base64UrlDecode(payload);
  } catch {
    return null;
  }
};

export const createAuthToken = (user) => {
  const now = Date.now();
  return createSignedToken({
    sub: user._id.toString(),
    username: user.username,
    role: user.role,
    iat: now,
    exp: now + TOKEN_TTL_MS,
  });
};

export const verifyAuthToken = (token = '') => {
  const decoded = verifySignedToken(token);
  if (!decoded?.username || !decoded?.role || Number(decoded.exp) < Date.now()) return null;
  return decoded;
};

export const createScholarshipStudentToken = ({
  familyId,
  enrollmentNumber = '',
  passwordVersion = 0,
}) => {
  const now = Date.now();
  return createSignedToken({
    typ: 'scholarship_student',
    familyId: String(familyId),
    enrollmentNumber: String(enrollmentNumber),
    passwordVersion,
    iat: now,
    exp: now + SCHOLARSHIP_TOKEN_TTL_MS,
  });
};

export const verifyScholarshipStudentToken = (token = '') => {
  const decoded = verifySignedToken(token);
  const passwordVersion = decoded?.passwordVersion ?? 0;
  if (
    decoded?.typ !== 'scholarship_student' ||
    !decoded.familyId ||
    typeof decoded.enrollmentNumber !== 'string' ||
    !Number.isSafeInteger(passwordVersion) ||
    passwordVersion < 0 ||
    Number(decoded.exp) < Date.now()
  ) {
    return null;
  }
  return { ...decoded, passwordVersion };
};
