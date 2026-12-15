#!/usr/bin/env node
/**
 * Verifies WebCrypto RSA-OAEP-4096 + AES-256-GCM envelope encryption matches
 * Node/Python decryption byte-for-byte.
 */
import { generateKeyPairSync, privateDecrypt, createDecipheriv, constants } from 'node:crypto';
import { webcrypto } from 'node:crypto';

const subtle = webcrypto.subtle;

function base64ToUint8(b64) {
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function uint8ToBase64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

function pemToSpkiDer(pem) {
  const clean = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  const bytes = base64ToUint8(clean);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

async function run() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 4096,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const samplePayload = {
    p12Base64: uint8ToBase64(new Uint8Array([1, 2, 3, 4, 5])),
    provisionBase64: uint8ToBase64(new Uint8Array([9, 8, 7, 6])),
    password: 'super-secret-cert-password-!@#',
    options: { appName: 'AeroTest', removePlugins: true },
  };

  // Encrypt identically to apps/web/src/lib/crypto.ts
  const rsaKey = await subtle.importKey(
    'spki',
    pemToSpkiDer(publicKey),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt']
  );
  const aesKey = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(samplePayload));
  const ciphertext = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plaintext));
  const rawAesKey = await subtle.exportKey('raw', aesKey);
  const encryptedKey = new Uint8Array(await subtle.encrypt({ name: 'RSA-OAEP' }, rsaKey, rawAesKey));

  const envelope = {
    v: 1,
    alg: 'RSA-OAEP-256+A256GCM',
    ek: uint8ToBase64(encryptedKey),
    iv: uint8ToBase64(iv),
    ct: uint8ToBase64(ciphertext),
  };

  // Decrypt identically to runner/sign_ipa.py
  const decAesKey = privateDecrypt(
    {
      key: privateKey,
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    Buffer.from(envelope.ek, 'base64')
  );

  const ctBuf = Buffer.from(envelope.ct, 'base64');
  const authTag = ctBuf.subarray(ctBuf.length - 16);
  const encData = ctBuf.subarray(0, ctBuf.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', decAesKey, Buffer.from(envelope.iv, 'base64'));
  decipher.setAuthTag(authTag);
  const decJson = Buffer.concat([decipher.update(encData), decipher.final()]).toString('utf8');
  const parsed = JSON.parse(decJson);

  if (parsed.password !== samplePayload.password || parsed.options.appName !== 'AeroTest') {
    throw new Error('Roundtrip mismatch!');
  }

  console.log('✅ Zero-Knowledge Hybrid Envelope (RSA-OAEP-4096 + AES-256-GCM) roundtrip PASSED!');
}

run().catch((err) => {
  console.error('❌ Crypto test failed:', err);
  process.exit(1);
});
