import type { ParsedCertificateSummary } from './certParser';

export interface SigningOptionsPayload {
  appName?: string;
  bundleId?: string;
  bundleVersion?: string;
  minOsVersion?: string;
  removePlugins: boolean;
  removeWatch: boolean;
  enableFileSharing: boolean;
  removeSupportedDevices: boolean;
  fastCompression: boolean;
}

export interface SecretSigningPayload {
  p12Base64: string;
  provisionBase64: string;
  password: string;
  options: SigningOptionsPayload;
}

export interface StoredVaultCert {
  id: string;
  label: string;
  p12Base64: string;
  provisionBase64: string;
  password: string;
  summary: ParsedCertificateSummary;
  ocspStatus?: 'good' | 'revoked' | 'unknown';
  ocspRevokedAt?: string;
  ocspCheckedAt?: string;
  addedAt: number;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function pemToSpkiDer(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  const bytes = base64ToUint8(clean);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * Zero-Knowledge Hybrid Envelope Encryption (WebCrypto API):
 * - Random 256-bit AES-GCM key encrypts { p12, mobileprovision, password, options }
 * - RSA-OAEP-4096 (SHA-256) wraps the AES key using the GitHub Actions Public Key
 * Matches runner/sign_ipa.py decrypt_envelope() byte-for-byte!
 */
export async function encryptSigningEnvelope(
  publicKeyPem: string,
  payload: SecretSigningPayload
): Promise<string> {
  const rsaKey = await crypto.subtle.importKey(
    'spki',
    pemToSpkiDer(publicKeyPem),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt']
  );

  const aesKey = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt']
  );

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plaintext)
  );

  const rawAesKey = await crypto.subtle.exportKey('raw', aesKey);
  const encryptedKey = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsaKey, rawAesKey)
  );

  return JSON.stringify({
    v: 1,
    alg: 'RSA-OAEP-256+A256GCM',
    ek: uint8ToBase64(encryptedKey),
    iv: uint8ToBase64(iv),
    ct: uint8ToBase64(ciphertext),
  });
}

// --- IndexedDB Local-Only Certificate Vault ---

const DB_NAME = 'aerosign_vault_v1';
const STORE_CERTS = 'certs';

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CERTS)) {
        db.createObjectStore(STORE_CERTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listVaultCerts(): Promise<StoredVaultCert[]> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CERTS, 'readonly');
    const req = tx.objectStore(STORE_CERTS).getAll();
    req.onsuccess = () => {
      const items = (req.result as StoredVaultCert[]) || [];
      items.sort((a, b) => b.addedAt - a.addedAt);
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveVaultCert(cert: StoredVaultCert): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CERTS, 'readwrite');
    tx.objectStore(STORE_CERTS).put(cert);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteVaultCert(id: string): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CERTS, 'readwrite');
    tx.objectStore(STORE_CERTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
