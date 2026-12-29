import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

const ENCRYPTION_KEY_ENV = 'FACE_TEMPLATE_ENCRYPTION_KEY';

export const FACE_DESCRIPTOR_LENGTH = 128;
export const FACE_MATCH_DISTANCE = 0.48;

const getEncryptionKey = () => {
  const value = String(process.env[ENCRYPTION_KEY_ENV] || '').trim();
  if (!/^[a-f\d]{64}$/i.test(value)) {
    throw new Error(`${ENCRYPTION_KEY_ENV} must be a 64-character hexadecimal key.`);
  }
  return Buffer.from(value, 'hex');
};

export const isFaceTemplateEncryptionConfigured = () =>
  /^[a-f\d]{64}$/i.test(String(process.env[ENCRYPTION_KEY_ENV] || '').trim());

export const normalizeFaceDescriptor = (value) => {
  if (!Array.isArray(value) || value.length !== FACE_DESCRIPTOR_LENGTH) return null;
  const descriptor = value.map(Number);
  if (descriptor.some((number) => !Number.isFinite(number) || Math.abs(number) > 2)) {
    return null;
  }
  return descriptor;
};

export const faceDescriptorDistance = (first, second) => {
  const left = normalizeFaceDescriptor(first);
  const right = normalizeFaceDescriptor(second);
  if (!left || !right) return Number.POSITIVE_INFINITY;
  return Math.sqrt(left.reduce((sum, value, index) => sum + (value - right[index]) ** 2, 0));
};

export const encryptFaceDescriptor = (descriptor) => {
  const normalized = normalizeFaceDescriptor(descriptor);
  if (!normalized) throw new TypeError('A valid face descriptor is required.');

  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(normalized), 'utf8'),
    cipher.final(),
  ]);
  return { ciphertext, iv, authTag: cipher.getAuthTag() };
};

const asBuffer = (value, fieldName) => {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  // PostgreSQL's legacy JSONB adapter restores BSON binary fields as Binary
  // instances when a lean query reads the saved document.
  if (value?._bsontype === 'Binary' && Buffer.isBuffer(value.buffer)) {
    return value.buffer.subarray(0, value.position);
  }
  if (value?.type === 'Buffer' && Array.isArray(value.data)) return Buffer.from(value.data);
  throw new TypeError(`Stored face template ${fieldName} is not binary data.`);
};

export const decryptFaceDescriptor = ({ ciphertext, iv, authTag }) => {
  const encryptedBytes = asBuffer(ciphertext, 'ciphertext');
  const initializationVector = asBuffer(iv, 'initialization vector');
  const authenticationTag = asBuffer(authTag, 'authentication tag');
  if (initializationVector.length !== 12 || authenticationTag.length !== 16) {
    throw new Error('Stored face template encryption metadata is invalid.');
  }
  const decipher = createDecipheriv('aes-256-gcm', getEncryptionKey(), initializationVector);
  decipher.setAuthTag(authenticationTag);
  const plaintext = Buffer.concat([
    decipher.update(encryptedBytes),
    decipher.final(),
  ]).toString('utf8');
  const descriptor = normalizeFaceDescriptor(JSON.parse(plaintext));
  if (!descriptor) throw new Error('Stored face template is invalid.');
  return descriptor;
};

export const createAttendanceChallengeToken = () =>
  randomBytes(32).toString('base64url');

export const hashAttendanceChallengeToken = (token) => {
  const value = String(token || '');
  if (!/^[\w-]{43}$/.test(value)) return '';
  return createHash('sha256').update(value).digest('hex');
};
