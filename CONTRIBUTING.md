# Contributing to AeroSign

Thank you for your interest in contributing to **AeroSign**! Contributions of all kinds — bug fixes, UI polish, new repo schema parsers, translations, and documentation improvements — are welcome.

## Development Setup

```bash
git clone https://github.com/MeTheHan/aerosign.git
cd aerosign
npm install
npm --workspace=apps/worker run db:migrate:local

# Terminal 1 — Cloudflare Worker API (http://127.0.0.1:8787)
npm run dev:worker

# Terminal 2 — React PWA (http://localhost:5173)
npm run dev:web
```

## Pull Request Checklist

Before opening a PR, please verify all checks pass:

```bash
npm run typecheck
npm run build
npm run test:crypto
python -m py_compile runner/sign_ipa.py
```

### Guidelines
- Keep the **\$0 / No-Credit-Card** self-hosting promise intact.
- Never log, persist, or pass `.p12` files or passwords in plaintext or `workflow_dispatch` inputs.
- Preserve both **English (`en`)** and **Turkish (`tr`)** translations in `apps/web/src/i18n/translations.ts`.
- Ensure mobile-first ergonomics (44px+ touch targets, iOS Safari PWA compatibility) alongside Desktop Studio responsiveness.
