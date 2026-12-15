#!/usr/bin/env node
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

console.log('Generating AeroSign cryptographic keys (RSA-OAEP-4096 + Webhook HMAC)...\n');

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 4096,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const webhookSecret = randomBytes(32).toString('hex');
const singleLinePub = publicKey.trim().replace(/\n/g, '\\n');

writeFileSync(resolve(process.cwd(), 'signing_public.pem'), publicKey);
writeFileSync(resolve(process.cwd(), 'signing_private.pem'), privateKey);

console.log('✅ Keys saved locally (both *.pem are gitignored!):');
console.log('   - signing_public.pem  -> Copy to Worker var SIGNING_PUBLIC_KEY');
console.log('   - signing_private.pem -> Copy to GitHub Actions Secret SIGNING_PRIVATE_KEY\n');
console.log('🔑 Generated CALLBACK_WEBHOOK_SECRET (set identically in Worker Secret & GitHub Secret):');
console.log(`   ${webhookSecret}\n`);
console.log('📋 Single-line Public Key (for .dev.vars or wrangler.toml):');
console.log(`   ${singleLinePub}\n`);
console.log('⚠️  IMPORTANT: Delete signing_private.pem from your PC after adding it to GitHub Secrets.');
