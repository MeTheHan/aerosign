<div align="center">

<a href="https://getaerosign.vercel.app">
  <img src="./assets/header.svg" alt="AeroSign — Zero-Cost, Zero-Card, Zero-Knowledge iOS Web IPA Signer" width="100%" />
</a>

<br/>

<p>
  <a href="https://getaerosign.vercel.app">
    <img src="https://img.shields.io/badge/🚀%20LAUNCH%20LIVE%20APP-getaerosign.vercel.app-0A84FF?style=for-the-badge" alt="Launch Live App" />
  </a>
</p>

<p>
  <a href="https://github.com/MeTheHan/aerosign/stargazers">
    <img src="https://img.shields.io/github/stars/MeTheHan/aerosign?style=flat-square&logo=github&color=0A84FF" alt="GitHub Stars" />
  </a>
  <a href="https://github.com/MeTheHan/aerosign/network/members">
    <img src="https://img.shields.io/github/forks/MeTheHan/aerosign?style=flat-square&logo=github&color=6366F1" alt="GitHub Forks" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-30D158?style=flat-square" alt="MIT License" />
  </a>
  <img src="https://img.shields.io/badge/Cost-$0%20%2F%20No%20Card-30D158?style=flat-square" alt="Zero Cost" />
  <img src="https://img.shields.io/badge/Frontend-Vercel%20%2B%20React%2019-000000?style=flat-square&logo=vercel" alt="Vercel" />
  <img src="https://img.shields.io/badge/Edge%20API-Cloudflare%20Workers%20%2B%20D1-F38020?style=flat-square&logo=cloudflare&logoColor=white" alt="Cloudflare" />
  <img src="https://img.shields.io/badge/Signer-GitHub%20Actions%20%2B%20zsign-2088FF?style=flat-square&logo=githubactions&logoColor=white" alt="GitHub Actions" />
  <img src="https://img.shields.io/badge/UI-EN%20%7C%20TR-38BDF8?style=flat-square" alt="Bilingual EN TR" />
</p>

**[Live Demo](https://getaerosign.vercel.app)** • **[Demo GIF](#-see-it-in-action)** • **[Why AeroSign?](#-why-aerosign)** • **[Features](#-features)** • **[Architecture](#-architecture)** • **[5-Min \$0 Self-Host](#-5-minute-zero-cost-self-hosting)** • **[FAQ](#-faq)** • **[Türkçe](#-türkçe-özet)**

<br/>

<a href="https://getaerosign.vercel.app">
  <img src="./assets/hero-banner.jpg" alt="AeroSign iPhone PWA & Desktop Studio Showcase" width="100%" />
</a>

</div>

---

## 🎬 See It In Action

> **Pick or drag & drop an `.ipa` → Client-side `RSA-OAEP-4096 + AES-256-GCM` encryption → Cloud `zsign` signing → 1-Tap Safari OTA install or Wireless PC → iPhone QR Code Handoff.**

<div align="center">
  <img src="./assets/demo.gif" alt="AeroSign Live Workflow Demo GIF" width="100%" />
</div>

---

## ✨ Why AeroSign?

Traditional on-device iOS signers (ESign, KSign, Feather) get **revoked** whenever their signing certificate dies, crash on low-RAM iPhones with large IPAs, and require installing a signer app first.

**AeroSign runs natively in iPhone Safari (and Desktop Studio) as a fullscreen SwiftUI-inspired PWA:**
* **Never revoked itself** — it's an HTTPS PWA, always online and instantly updated.
* **\$0/month with ZERO credit card required** — powered exclusively by free **Vercel + Cloudflare Workers/D1/Cron + Private GitHub Actions**.
* **True Zero-Knowledge Cryptography** — your `.p12` certificate and password are encrypted *inside your browser* before leaving your device. Not even the API server can read them.

| Capability | **AeroSign (Web PWA)** | On-Device Signers (ESign / KSign) | Paid Web Signers |
| :--- | :---: | :---: | :---: |
| **Signer itself can never be revoked** | ✅ Always available | ❌ Breaks on cert revoke | ✅ Always available |
| **Sign on PC → Scan QR on iPhone Camera** | ✅ Wireless QR Handoff | ❌ Phone only | ⚠️ Rare |
| **Repo installs with 0 MB phone upload** | ✅ Runner pulls directly | ❌ Downloads & unpacks locally | ✅ Server pulls |
| **Hosting & Storage Cost** | ✅ **\$0 (No Card)** | ✅ \$0 (Uses phone CPU/RAM) | ❌ \$10–\$20/yr |
| **Zero-Knowledge Cert Encryption** | ✅ Browser RSA-4096 + AES-256 | ⚠️ Local sandbox | ❌ Plaintext upload |
| **Live Apple OCSP Revocation Check** | ✅ Built-in (serial only) | ⚠️ Varies | ⚠️ Varies |
| **1.5 GB IPA Inspection in < 5 MB RAM** | ✅ Streaming `File.slice()` | ❌ Heavy RAM usage | ❌ Must upload first |

---

## 🚀 Features

<table>
<tr>
<td width="50%" valign="top">

### 🎨 SwiftUI Aura Glassmorphism
- **iPhone Native PWA Shell:** Frosted bottom Tab Bar, OLED dark aura mesh, Apple spring curves, custom PNG `apple-touch-icon`, and an interactive **4-Step Beginner Tutorial Modal**.
- **Desktop Studio Split-View:** macOS/iPadOS frosted sidebar, **Drag & Drop** `.ipa` uploads, **iPhone Companion QR**, and **Wireless PC → iPhone OTA QR Handoff**.
- **Bilingual (`EN` / `TR`):** Defaults to English while auto-detecting Turkish browser locales.

</td>
<td width="50%" valign="top">

### ⚡ On-Device Smart Engines
- **Streaming IPA Inspector (`File.slice()`):** Inspects **1.5 GB IPAs in < 200 ms using < 5 MB RAM** on iPhone Safari.
- **Apple CgBI PNG Decrusher:** Decrushes Xcode-optimized iOS icons into crisp standard PNGs in both browser and `manifest.plist`.
- **Pre-Upload Cert Validator:** Checks `.p12` password & `.mobileprovision` fingerprint match *locally* before spending runner minutes.
- **Live Apple OCSP Checker:** Queries `ocsp.apple.com` via pure WebCrypto ASN.1 DER using *only* the public serial number.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🛠 Advanced IPA Patching
- Edit **App Name**, **Bundle ID** (with recursive `PlugIns/*.appex` prefix rewriting for app duplication), **Version**, and `MinimumOSVersion`.
- **Custom Icon** replacement & **`.dylib` / `.deb` Tweak Injection** via `zsign -l` (ZipSlip/TarSlip safe).
- **1-Tap Fixes:** Remove `PlugIns/`, remove `Watch/`, enable `UIFileSharingEnabled`, remove `UISupportedDevices`, and fast compression mode.

</td>
<td width="50%" valign="top">

### 🔒 Zero-Knowledge & Zero-Maintenance
- **Local-Only Cert Vault (`IndexedDB`):** Certificates stay on your device, never on our database.
- **1-Tap UDID Finder (`.mobileconfig`):** Reads device UDID/model/iOS in Safari and checks active profile compatibility.
- **Universal Repo Hub:** Supports **AltStore v1/v2, ESign, Feather & Scarlet** JSON repos (0 MB phone upload).
- **7-Layer Quota & Anti-Bot Shield:** Per-IP + global anti-botnet limits, 1,900-min/month circuit breaker, edge burst limiting, and **15-min Cron auto-purge** (45-min TTL).

</td>
</tr>
</table>

---

## 🏗 Architecture

```mermaid
flowchart TD
    U["iPhone Safari PWA / Desktop Studio"] -->|"1. Local IPA/Cert Inspect + RSA-4096/AES-256 Encrypt"| U
    U -->|"2. Fast Global Edge + API Proxy"| V["Vercel Edge (getaerosign.vercel.app)"]
    V -->|"API Rewrite"| W["Cloudflare Worker (Hono API + Cron)"]
    W <-->|"Job State, Rate Limits & 1-Time .enc"| D1[("Cloudflare D1 (SQLite)")]
    W -->|"Public Serial Only"| OCSP["Apple OCSP (ocsp.apple.com)"]
    U -->|"3. 40 MB Chunked Upload (Local IPA only)"| V
    W -->|"4. Stream Chunks & workflow_dispatch (job_id only)"| GH["Private GitHub Repo + Actions"]
    GH -->|"5. Fetch & Burn .enc -> RAM /dev/shm -> Patch + zsign"| GH
    GH -->|"6. Upload Signed IPA + Decrushed Icon"| GH
    GH -->|"7. HMAC-SHA256 Progress Callback"| W
    W -->|"8. HTTP 200 manifest.plist + Direct Range Stream"| U
    CRON["CF Cron (Every 15m)"] -->|"Purge Releases & Tags > 45m"| GH
```

<details>
<summary><b>🔐 Deep Dive: How Zero-Knowledge Encryption Works</b></summary>

1. Your browser generates a fresh random **256-bit AES-GCM** key and encrypts `{ p12, mobileprovision, password, options }`.
2. The AES key is wrapped using **RSA-OAEP-4096 (SHA-256)** with the public key embedded in the Worker config.
3. The encrypted blob is stored in D1 with a 20-minute TTL; the Worker **does not have the private key**.
4. GitHub Actions fetches the blob via an **HMAC-SHA256** signed request (`5-min` replay window), which **atomically deletes it from D1 on first read**.
5. The runner decrypts credentials strictly inside **`/dev/shm` (RAM)**, runs `zsign`, zero-overwrites the RAM files (`secure_wipe_dir`), and wipes again in `if: always()`.

</details>

<details>
<summary><b>📡 API Endpoints Reference</b></summary>

| Method & Path | Purpose |
| :--- | :--- |
| `GET /api/config` | Public RSA key, limits, and monthly quota percentage |
| `POST /api/jobs` | Enforces rate limits/circuit breakers, stores 1-time `.enc` envelope |
| `PUT /api/jobs/:id/upload-part/:i` | Streams 40 MB IPA chunks directly to ephemeral GitHub Release |
| `POST /api/jobs/:id/start` | Dispatches private GitHub Actions `sign.yml` (`job_id` only) |
| `GET /api/jobs/:id` | Live signing progress & `itms-services://` install links |
| `GET /api/manifest/:id/:token.plist` | Dynamic HTTP 200 Apple OTA `manifest.plist` |
| `GET /api/download/:id/:token/app.ipa` | HTTP Range (`206`) stream for iOS `itunesstored` |
| `POST /api/cert/ocsp` | Privacy-preserving live Apple OCSP check (serial only) |
| `GET /api/udid/profile` | Serves 1-tap iOS Profile Service `.mobileconfig` |
| `GET /api/repo/fetch?url=...` | SSRF-protected, 15-min cached AltStore/ESign/Scarlet repo proxy |

</details>

<details>
<summary><b>❓ FAQ (Frequently Asked Questions)</b></summary>

- **Is this really \$0 with no credit card?**
  Yes! Cloudflare Workers + D1 + Cron, Vercel Hobby, and GitHub Private Actions (2,000 min/month) all run at **\$0 with zero credit card verification**.
- **Can you see my `.p12` certificate or password?**
  No. They are encrypted inside your browser with RSA-OAEP-4096 before transmission, burned on first read, and wiped from RAM immediately after signing.
- **Do I need a Mac or Xcode?**
  No — everything builds and signs on Linux (`zsign`) via GitHub Actions.

</details>

---

## ☁️ 5-Minute Zero-Cost Self-Hosting

> [!IMPORTANT]
> Always deploy your live signing runner from a **PRIVATE** GitHub repository (e.g., `aerosign-private`) so runner logs and temporary 45-minute signed IPA releases stay private.

```bash
# 1. Clone, install & generate RSA-OAEP-4096 + HMAC keys
git clone https://github.com/MeTheHan/aerosign.git
cd aerosign
npm install
npm run keygen

# 2. Push to your own PRIVATE signing repo
gh repo create YOUR_USER/aerosign-private --private --source=. --push

# 3. Create free Cloudflare D1 database & deploy Worker
npx wrangler login
npx wrangler d1 create aerosign-db
# -> Paste database_id, GITHUB_OWNER, GITHUB_REPO & SIGNING_PUBLIC_KEY into apps/worker/wrangler.toml
cd apps/worker
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put CALLBACK_WEBHOOK_SECRET
npm run db:migrate:remote
cd ../..
npm run build && npm --workspace=apps/worker run deploy
```

*(Optional: connect `apps/web` to Vercel Hobby with `apps/web/vercel.json` pointing `/api/:path*` to your Worker URL for a clean `*.vercel.app` frontend!)*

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
* **Canlı Uygulama:** https://getaerosign.vercel.app
* **PC → iPhone Kablosuz QR Kurulumu:** PC'de sürükle-bırak ile imzala, ekrandaki QR kodu iPhone kameranla okutup kablo/AirDrop olmadan doğrudan kur!
* **Gelişmiş Özellikler:** 1.5 GB IPA'ları `< 5 MB` RAM'le anında analiz, CgBI ikon çözücü, canlı Apple OCSP iptal kontrolü, tek tıkla UDID bulucu, AltStore/ESign/Scarlet repo desteği, `.dylib`/`.deb` enjeksiyonu ve 15 dakikalık otomatik temizlik.

---

## 📈 Star History

<div align="center">
  <a href="https://star-history.com/#MeTheHan/aerosign&Date">
    <img src="https://api.star-history.com/svg?repos=MeTheHan/aerosign&type=Date&theme=dark" alt="Star History Chart" width="100%" />
  </a>
</div>

---

<div align="center">

### ⭐ Enjoying AeroSign?

If AeroSign saved you from revoked signers or paid web services, **drop a ⭐ on this repo** — it helps others discover it!

<sub>AeroSign is a BYOC (Bring Your Own Certificate) developer utility for legitimate iOS testing and personal sideloading. Released under the <a href="./LICENSE">MIT License</a>.</sub>

</div>
