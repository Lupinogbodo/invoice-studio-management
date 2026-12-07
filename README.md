# Invoice Studio

## URL: https://invoice-studio-management.vercel.app/

A private invoice and quote generator for freelancers and small businesses. It works fully in the browser with no account, and keeps working offline once loaded. If you want a backup and access from other devices, you can optionally create an account to sync your documents.

## Features

- Invoices and quotes with automatic numbering that carries over from the last document
- Multi-currency with correct decimal places (JPY has none, KWD has three)
- Tax presets for 12 countries as starting points, per-line tax overrides for zero-rated items, and prices that include or exclude tax
- Percentage or fixed discounts that are spread across lines so tax stays correct
- Logo upload (resized in the browser), accent colour, payment details and notes
- Saved documents, plus JSON backup and restore
- Optional accounts with cloud sync across devices: sign up with an email and password and your documents follow you. Deleting on one device deletes on the others, and the most recent edit always wins
- Clean A4 print layout: choose "Save as PDF" in the print dialog

## How the maths works

`src/calc.ts` rounds each line to the currency's minor unit, spreads any discount across lines in proportion to their value, groups tax by rate, and guarantees that `taxable + tax = total` to the cent. When prices include tax it extracts the tax portion instead of adding it. Tests in `src/calc.test.ts` cover inclusive and exclusive tax, mixed rates, zero-decimal currencies and invalid input.


## Backend and accounts

The frontend is a static Vite app. The backend is three small Vercel serverless functions in `/api`, backed by Postgres:

| Route | Purpose |
|---|---|
| `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | Accounts and sessions |
| `GET /api/docs`, `POST /api/docs` | List and upload documents (batch upsert) |
| `DELETE /api/docs/:id` | Delete a document |

How it is built:

- **All logic is in `server/app.ts`** as plain functions (no framework types), and the files in `/api` are thin adapters that import it from `/server`. That folder sits outside `/api`, as Vercel recommends, and uses explicit `.js` import endings so it runs under `"type": "module"`. That keeps it testable: `server/app.test.ts` runs the real SQL against [PGlite](https://pglite.dev/), an in-process Postgres, so the tests need no database or network.
- **Passwords** are hashed with bcrypt. Login takes the same time and returns the same error whether the email exists or not.
- **Sessions** are a signed JWT in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` in production). State-changing requests must be `application/json`, which blocks cross-site form posts.
- **Sync** is last-write-wins per document, decided by `updatedAt`. A stale device can never overwrite newer work. Deletions are stored as markers (kept 90 days) so they reach your other devices, and a newer edit can still bring a document back. The merge logic is in `src/sync.ts` and is unit-tested.
- **Local first**: the app never waits on the network. If you are offline, work is saved on the device and syncs when you reconnect.
- **Limits**: 200 documents per account, 600 KB per document, 50 per batch.
- **Tables are created automatically** on the first request, so setup is just two environment variables.

### Set it up on Vercel

1. Push the repo to GitHub and import it at [vercel.com/new](https://vercel.com/new).
2. In the project, open **Storage** (or the Marketplace), add **Neon Postgres** and connect it to the project. This sets `DATABASE_URL` for you.
3. Under **Settings, Environment Variables**, add `JWT_SECRET` with a random value of at least 32 characters (`openssl rand -base64 48`).
4. Redeploy. Sign-in appears and works straight away.

If these variables are missing, the API returns a clear error and the app keeps working offline with no account.

### Run the full stack locally

```bash
cp .env.example .env.local   # fill in DATABASE_URL and JWT_SECRET
npx vercel dev               # serves the frontend and /api together
```

`npm run dev` still works for frontend-only work: the sign-in button will say accounts are unavailable there.

### Known limits

There is no email verification or password reset yet, and no rate limiting on sign-in attempts. For a public launch, add rate limiting (for example with Upstash) and an email provider. Logging out clears the cookie but does not revoke a token that was already copied elsewhere; tokens expire after 30 days.

## Limits

Tax rates are common standard rates and change over time, and many places have thresholds, reduced rates or regional taxes. Check with your own tax authority. Invoices that must meet local legal formats (for example e-invoicing mandates) may need extra fields.

## Stack

React, TypeScript and Vite on the front. Vercel serverless functions, Neon Postgres, `bcryptjs` and `jose` on the back. Without an account, documents are stored in `localStorage` on your device only.

## Run it locally

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests for the core logic
npm run build      # type-check and production build
```

## Deploy to Vercel

Push this folder to its own GitHub repository, then import it at [vercel.com/new](https://vercel.com/new). Vercel detects Vite automatically (build command `npm run build`, output directory `dist`), so no configuration is needed.

## Licence

MIT
