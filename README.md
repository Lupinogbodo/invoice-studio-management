# Invoice Studio

A private invoice and quote generator for freelancers and small businesses. Everything runs in the browser: nothing is uploaded, there is no account, and it keeps working offline once loaded.

## Features

- Invoices and quotes with automatic numbering that carries over from the last document
- Multi-currency with correct decimal places (JPY has none, KWD has three)
- Tax presets for 12 countries as starting points, per-line tax overrides for zero-rated items, and prices that include or exclude tax
- Percentage or fixed discounts that are spread across lines so tax stays correct
- Logo upload (resized in the browser), accent colour, payment details and notes
- Saved documents, plus JSON backup and restore
- Clean A4 print layout: choose "Save as PDF" in the print dialog

## How the maths works

`src/calc.ts` rounds each line to the currency's minor unit, spreads any discount across lines in proportion to their value, groups tax by rate, and guarantees that `taxable + tax = total` to the cent. When prices include tax it extracts the tax portion instead of adding it. Tests in `src/calc.test.ts` cover inclusive and exclusive tax, mixed rates, zero-decimal currencies and invalid input.

## Limits

Tax rates are common standard rates and change over time, and many places have thresholds, reduced rates or regional taxes. Check with your own tax authority. Invoices that must meet local legal formats (for example e-invoicing mandates) may need extra fields.

## Stack

React, TypeScript and Vite. Documents are stored in `localStorage` on your device only.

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
