import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import mongoose from 'mongoose';
import {
  createAttendanceChallengeToken,
  decryptFaceDescriptor,
  encryptFaceDescriptor,
  faceDescriptorDistance,
  hashAttendanceChallengeToken,
  isFaceTemplateEncryptionConfigured,
  normalizeFaceDescriptor,
} from './staffFaceSecurity.js';

const withEncryptionKey = async (run) => {
  const previous = process.env.FACE_TEMPLATE_ENCRYPTION_KEY;
  process.env.FACE_TEMPLATE_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  try {
    await run();
  } finally {
    if (previous === undefined) delete process.env.FACE_TEMPLATE_ENCRYPTION_KEY;
    else process.env.FACE_TEMPLATE_ENCRYPTION_KEY = previous;
  }
};

test('face templates encrypt and decrypt with the configured key', async () => {
  await withEncryptionKey(() => {
    const descriptor = Array.from({ length: 128 }, (_, index) => index / 256);
    const encrypted = encryptFaceDescriptor(descriptor);
    assert.notDeepEqual(encrypted.ciphertext, Buffer.from(JSON.stringify(descriptor)));
    assert.deepEqual(decryptFaceDescriptor(encrypted), descriptor);
  });
});

test('face templates decrypt after PostgreSQL legacy JSONB BSON binary round trip', async () => {
  await withEncryptionKey(() => {
    const descriptor = Array.from({ length: 128 }, (_, index) => index / 512);
    const encrypted = encryptFaceDescriptor(descriptor);
    const { EJSON, Binary } = mongoose.mongo.BSON;
    const roundTripped = EJSON.parse(EJSON.stringify({
      ciphertext: new Binary(encrypted.ciphertext),
      iv: new Binary(encrypted.iv),
      authTag: new Binary(encrypted.authTag),
    }, { relaxed: false }), { relaxed: false });
    assert.deepEqual(decryptFaceDescriptor(roundTripped), descriptor);
  });
});

test('face descriptor validation rejects malformed vectors and compares valid vectors', () => {
  const descriptor = Array(128).fill(0);
  assert.equal(normalizeFaceDescriptor(descriptor)?.length, 128);
  assert.equal(normalizeFaceDescriptor(Array(127).fill(0)), null);
  assert.equal(normalizeFaceDescriptor([...descriptor.slice(0, 127), Number.NaN]), null);
  assert.equal(faceDescriptorDistance(descriptor, descriptor), 0);
  assert.equal(faceDescriptorDistance(descriptor, Array(128).fill(1)), Math.sqrt(128));
});

test('attendance challenges are random, fixed length and hashed before storage', () => {
  const first = createAttendanceChallengeToken();
  const second = createAttendanceChallengeToken();
  assert.match(first, /^[\w-]{43}$/);
  assert.notEqual(first, second);
  assert.notEqual(hashAttendanceChallengeToken(first), first);
  assert.equal(hashAttendanceChallengeToken('invalid'), '');
});

test('face template encryption configuration requires a 32-byte hexadecimal key', () => {
  const previous = process.env.FACE_TEMPLATE_ENCRYPTION_KEY;
  process.env.FACE_TEMPLATE_ENCRYPTION_KEY = 'not-a-key';
  assert.equal(isFaceTemplateEncryptionConfigured(), false);
  if (previous === undefined) delete process.env.FACE_TEMPLATE_ENCRYPTION_KEY;
  else process.env.FACE_TEMPLATE_ENCRYPTION_KEY = previous;
});
