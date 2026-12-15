# Security Policy

AeroSign is architected from the ground up as a **Zero-Knowledge, Ephemeral** iOS IPA signing platform.

## Cryptographic Guarantees

1. **Client-Side Hybrid Envelope Encryption (`RSA-OAEP-4096` + `AES-256-GCM`):**
   - Your `.p12`, `.mobileprovision`, and password are encrypted inside your browser using the WebCrypto API before transmission.
   - The Cloudflare Worker never possesses the RSA Private Key and cannot decrypt user credentials.
2. **Burn-After-Reading Secret Retrieval:**
   - Encrypted envelopes stored temporarily in Cloudflare D1 are atomically deleted on first authenticated read by the private GitHub Actions runner (`HMAC-SHA256` with a 5-minute replay window).
   - Unconsumed envelopes expire automatically within 20 minutes.
3. **RAM-Only Signing & Immediate Wipe:**
   - Inside the ephemeral GitHub Actions Ubuntu VM, credentials are decrypted strictly inside `/dev/shm` (RAM tmpfs), zero-overwritten (`secure_wipe_dir`) immediately after `zsign` exits, and cleaned again in an `if: always()` step.
4. **Abuse & Free-Tier Protection:**
   - Per-IP hourly & concurrency limits, global anti-botnet concurrency & daily caps, monthly runner-minute circuit breaker, edge burst rate limiting on OCSP/Repo proxies, Same-Origin CSRF checks, SSRF URL filtering, and ZipSlip/TarSlip archive guards.
5. **Automatic Purge:**
   - Signed IPAs and ephemeral GitHub Releases/tags are automatically deleted after 45 minutes by a 15-minute Cloudflare Cron Trigger.

## Reporting a Vulnerability

If you discover a security vulnerability, please **do not** open a public issue. Instead, report it privately via GitHub Security Advisories on this repository so we can investigate and patch it promptly.
