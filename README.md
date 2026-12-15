<div align="center">

<img src="./apps/web/public/icon-512.png" width="112" height="112" alt="AeroSign App Icon" />

# AeroSign

### Zero-Cost • Zero-Card • Zero-Knowledge iOS Web IPA Signer & OTA Installer

*SwiftUI Aura Glassmorphism PWA • Sign on iPhone or PC → Install Wirelessly via Safari / QR Code*

<p>
  <a href="https://getaerosign.pages.dev">
    <img src="https://img.shields.io/badge/🚀%20Live%20App-getaerosign.pages.dev-0A84FF?style=for-the-badge" alt="Live Demo" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-30D158?style=for-the-badge" alt="MIT License" />
  </a>
  <img src="https://img.shields.io/badge/Cost-$0%20%2F%20No%20Credit%20Card-6366F1?style=for-the-badge" alt="Zero Cost" />
  <img src="https://img.shields.io/badge/Cloudflare-Workers%20%2B%20Pages%20%2B%20D1-F38020?style=for-the-badge&logo=cloudflare&logoColor=white" alt="Cloudflare" />
  <img src="https://img.shields.io/badge/Runner-GitHub%20Actions%20%2B%20zsign-2088FF?style=for-the-badge&logo=githubactions&logoColor=white" alt="GitHub Actions" />
  <img src="https://img.shields.io/badge/UI-EN%20%7C%20TR-38BDF8?style=for-the-badge" alt="Bilingual EN TR" />
</p>

**[Live Demo](https://getaerosign.pages.dev)** • **[Why AeroSign?](#-why-aerosign)** • **[Features](#-features)** • **[Architecture](#-architecture)** • **[5-Min \$0 Self-Host](#-5-minute-zero-cost-self-hosting)** • **[Security](./SECURITY.md)** • **[Türkçe](#-türkçe-özet)**

</div>

---

## ✨ Why AeroSign?

Traditional on-device iOS signers (ESign, KSign, Feather) get **revoked** whenever their signing certificate dies, crash on low-RAM iPhones with large IPAs, and require installing a signer app first.

**AeroSign runs natively in iPhone Safari (and Desktop Studio) as a fullscreen SwiftUI-inspired PWA:**
* **Never revoked itself** — it's an HTTPS PWA, always online and instantly updated.
* **\$0/month with ZERO credit card required** — powered exclusively by free **Cloudflare (Workers + Pages + D1 + Cron)** and a free **Private GitHub Repo (Actions + Ephemeral Releases)**.
* **True Zero-Knowledge Cryptography** — your `.p12` certificate and password are encrypted *inside your browser* (`RSA-OAEP-4096 + AES-256-GCM`) before leaving your device. Not even the Cloudflare Worker can read them.

| Capability | **AeroSign (Web PWA)** | On-Device Signers (ESign / KSign) | Paid Web Signers |
| :--- | :---: | :---: | :---: |
| **Signer itself can never be revoked** | ✅ Always available | ❌ Breaks on cert revoke | ✅ Always available |
| **Sign on PC → Scan QR on iPhone Camera** | ✅ Built-in wireless QR | ❌ Phone only | ⚠️ Rare |
| **Repo installs with 0 MB phone upload** | ✅ Runner pulls directly | ❌ Downloads & unpacks locally | ✅ Server pulls |
| **Hosting & Storage Cost** | ✅ **\$0 (No Card)** | ✅ \$0 (Uses phone CPU/RAM) | ❌ \$10–\$20/yr |
| **Zero-Knowledge Cert Encryption** | ✅ Browser RSA-4096 + AES-256 | ⚠️ Local sandbox | ❌ Plaintext upload |
| **Live Apple OCSP Revocation Check** | ✅ Built-in (serial only) | ⚠️ Varies | ⚠️ Varies |
| **1.5 GB IPA Inspection in < 5 MB RAM** | ✅ Streaming `File.slice()` | ❌ Heavy RAM usage | ❌ Must upload first |

---

## 🚀 Features

### 🎨 SwiftUI Aura Glassmorphism (Mobile PWA + Desktop Studio)
* **iPhone Native Shell:** Frosted bottom Tab Bar, OLED dark aura mesh, Apple spring animations, custom `apple-touch-icon.png` for fullscreen *Add to Home Screen*, and an interactive **4-Step Beginner Tutorial Modal** for newcomers.
* **Desktop Studio Split-View:** Responsive macOS/iPadOS frosted sidebar, **Drag & Drop** `.ipa` upload, **iPhone Companion QR**, and **Wireless PC → iPhone OTA QR Handoff** (sign on PC, point your iPhone Camera at the QR code, install wirelessly with zero cables or AirDrop!).
* **Bilingual (`EN` / `TR`):** Defaults to English while automatically detecting Turkish browser locales, with an instant header switcher.

### ⚡ Client-Side Smart Engines (0 ms Latency, 0 Server Load)
* **Streaming IPA Inspector (`@zip.js` + `File.slice()`):** Reads only the ZIP Central Directory, `Info.plist` (pure TS binary + XML plist parser), `PlugIns/*.appex`, and `Watch/` from **1.5 GB IPAs in < 200 ms using < 5 MB RAM**.
* **Apple CgBI PNG Decrusher:** Pure browser & Python decrusher converts Xcode-crushed iOS icons into crisp standard RGBA PNGs for both live preview and `manifest.plist`.
* **Pre-Upload `.p12` + `.mobileprovision` Validator:** Checks `.p12` password and certificate fingerprint match *locally* before spending a single second of GitHub Actions (with graceful handling for modern OpenSSL 3 AES-256-CBC PKCS#12 exports).
* **Live Apple OCSP Checker:** Queries `ocsp.apple.com` via pure WebCrypto ASN.1 DER using *only* the public certificate serial number — private keys never leave your device.
* **Local-Only Certificate Vault (`IndexedDB`):** Store and switch between multiple certificates privately inside your browser.
* **1-Tap UDID Finder (`.mobileconfig`):** Reads your iPhone UDID, model, and iOS version in Safari and highlights whether it's registered in your active provisioning profile.
* **Universal Repo Hub:** Normalizes **AltStore v1/v2, ESign, Feather, and Scarlet** JSON repos with search, version picker, and 0-byte phone upload signing.

### 🛠 Advanced IPA Patching & Zero-Maintenance Automation
* **Full Bundle Patching:** Edit App Name, **Bundle ID** (with recursive `PlugIns/*.appex` & `WKCompanionAppBundleIdentifier` rewriting for app duplication), Version, and `MinimumOSVersion`.
* **Custom Icon & Tweak Injection:** Replace the app icon and inject `.dylib` or `.deb` packages safely (with ZipSlip & TarSlip protection) via `zsign -l`.
* **1-Tap Fixes:** Remove `PlugIns/` (fixes 90% of personal cert install failures), remove `Watch/`, enable `UIFileSharingEnabled` (iOS Files app access), remove `UISupportedDevices`, and fast compression mode.
* **7-Layer Quota & Anti-Bot Protection:** Per-IP hourly/concurrency limits, global anti-botnet concurrency & daily caps, 1,900-min/month hard circuit breaker, edge burst rate limiting, Same-Origin CSRF checks, optional Cloudflare Turnstile widget, and a **15-minute Cron Trigger** that auto-deletes expired releases, tags, and D1 rows after 45 minutes.

---

## 🏗 Architecture

```mermaid
flowchart TD
    U["iPhone Safari PWA / Desktop Studio"] -->|"1. Local IPA/Cert Inspect + RSA-4096/AES-256 Encrypt"| U
    U -->|"2. Zero-Latency Service Binding (<0.1ms)"| P["Cloudflare Pages (getaerosign.pages.dev)"]
    P -->|"In-Process API Forward"| W["Cloudflare Worker (Hono API + Cron)"]
    W <-->|"Job State, Rate Limits & 1-Time .enc"| D1[("Cloudflare D1 (SQLite)")]
    W -->|"Public Serial Only"| OCSP["Apple OCSP (ocsp.apple.com)"]
    U -->|"3. 40 MB Chunked Upload (Local IPA only)"| P
    W -->|"4. Stream Chunks & workflow_dispatch (job_id only)"| GH["Private GitHub Repo + Actions"]
    GH -->|"5. Fetch & Burn .enc -> RAM /dev/shm -> Patch + zsign"| GH
    GH -->|"6. Upload Signed IPA + Decrushed Icon"| GH
    GH -->|"7. HMAC-SHA256 Progress Callback"| W
    W -->|"8. HTTP 200 manifest.plist + Range Stream"| U
    CRON["CF Cron (Every 15m)"] -->|"Purge Releases & Tags > 45m"| GH
```

---

## ☁️ 5-Minute Zero-Cost Self-Hosting (No Credit Card!)

You only need **2 free accounts** (neither requires a credit card): **GitHub** and **Cloudflare**.

> [!IMPORTANT]
> **Always deploy your live signing backend from a PRIVATE GitHub repository** (e.g., `aerosign-private`) so your GitHub Actions runner logs and temporary 45-minute signed IPA releases stay completely private.

### 1. Generate Cryptographic Keys
```bash
git clone https://github.com/MeTheHan/aerosign.git
cd aerosign
npm install
npm run keygen
```
This creates:
* `signing_public.pem` → Paste the single-line PEM into `apps/worker/wrangler.toml` (`SIGNING_PUBLIC_KEY`).
* `signing_private.pem` → Add to your private repo's **GitHub Actions Secret** `SIGNING_PRIVATE_KEY` *(then delete the local file)*.
* `CALLBACK_WEBHOOK_SECRET` → Add identically to both GitHub Actions Secrets and Cloudflare Worker Secrets.

### 2. Push to Your Private Signing Repo & Set Secrets
```bash
gh repo create YOUR_USER/aerosign-private --private --source=. --push
```
In **GitHub → Settings → Secrets and variables → Actions**, add:
* `SIGNING_PRIVATE_KEY`
* `CALLBACK_WEBHOOK_SECRET`
* `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID` *(for automatic CI/CD deploys on `git push`)*

### 3. Provision Free Cloudflare D1, Worker & Pages
```bash
npx wrangler login
npx wrangler d1 create aerosign-db
```
1. Paste `database_id`, `GITHUB_OWNER`, `GITHUB_REPO`, and `SIGNING_PUBLIC_KEY` into `apps/worker/wrangler.toml`.
2. Upload Worker secrets and deploy:
```bash
cd apps/worker
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put CALLBACK_WEBHOOK_SECRET
npm run db:migrate:remote
cd ../..
npm run build
npm --workspace=apps/worker run deploy
```
3. *(Optional clean `*.pages.dev` URL)* Create a Cloudflare Pages project and deploy `apps/web/dist` (already pre-wired via Cloudflare Service Binding in `apps/web/functions/api/[[path]].ts`):
```bash
npx wrangler pages project create my-aerosign --production-branch=main
cd apps/web && npx wrangler pages deploy dist --project-name=my-aerosign
```

---

## 💻 Local Development

```bash
npm install
npm --workspace=apps/worker run db:migrate:local

# Terminal 1 — Worker API + Local D1 (http://127.0.0.1:8787)
npm run dev:worker

# Terminal 2 — React 19 PWA (http://localhost:5173)
npm run dev:web
```

---

## 🇹🇷 Türkçe Özet

**AeroSign**, kredi kartı doğrulaması gerektirmeden **\$0 maliyetle** çalışan, **SwiftUI Aura Glassmorphism** tasarımlı, çift dilli (**EN / TR**) ve **Zero-Knowledge (Sıfır-Bilgi)** güvenlikli bir iOS Web IPA İmzalayıcı PWA uygulamasıdır:
* **Canlı Demo:** https://getaerosign.pages.dev
* **Sadece 2 Ücretsiz Hesap:** Cloudflare (Workers + Pages + D1 + Cron) ve Private GitHub Repo (GitHub Actions + `zsign`).
* **PC → iPhone Kablosuz QR Kurulumu:** PC'de sürükle-bırak ile imzala, ekrandaki QR kodu iPhone kameranla okutup kablo/AirDrop olmadan doğrudan kur!
* **Gelişmiş Özellikler:** 1.5 GB IPA'ları `< 5 MB` RAM'le anında analiz, CgBI ikon çözücü, canlı Apple OCSP iptal kontrolü, tek tıkla UDID bulucu, AltStore/ESign/Scarlet repo desteği ve `.dylib`/`.deb` enjeksiyonu.

---

## ⚖️ Disclaimer & License

AeroSign is a **BYOC (Bring Your Own Certificate)** developer tool built for legitimate iOS testing, personal sideloading with your own Apple Developer certificate, and enterprise distribution. It does not host, sell, or distribute certificates or copyrighted IPA files.

Released under the **[MIT License](./LICENSE)**. If you find AeroSign useful, consider giving it a ⭐!
