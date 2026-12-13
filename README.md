# Textile Stock & Billing

A small, AI-assisted React portfolio demo for a textile plant's internal workflow. All fabric, yarn, rates, and invoices in this app are synthetic. This is not production inventory software, a payment service, or a tax invoice generator.

## Run it locally

Use Node.js 22.12+ and npm.

```sh
npm ci
npm run dev
npm test
npm run build
```

Open the URL Vite prints. `npm run preview` serves the production build after it has been generated.

## Walk through the workflow

1. In **Stock by lot**, find Cotton Twill (CT-2401). It starts with 127.5 m at ₹185 per metre.
2. Set the reference to `Sample mill order`. Add 2.5 m from CT-2401 and 0.125 kg from VS-2403.
3. The draft totals **₹502.50**. Issue the demo invoice. Cotton Twill drops to **125 m** and Viscose Yarn to **43.125 kg**.
4. Refresh. The deducted balances and invoice TX-0001 remain in the same browser.
5. Try two lines against CT-2401 whose combined quantity exceeds its balance. The app rejects the invoice without deducting stock.

## How it works

- `src/stock.js`: Pure quantity validation, grouped lot availability checks, decimal arithmetic in integer thousandths and paise, invoice snapshots, and versioned storage.
- `src/main.jsx`: Accessible React form and lot and invoice views. Finalizing updates inventory and invoice history together; a draft does not reserve stock.
- `src/stock.test.js`: Node tests for precision, rejection, stock deduction, and persistence.

Each line is rounded half-up to the nearest paise. Invoices retain the unit rate at the time they were issued. The app stores finalized records in one localStorage value; drafts are intentionally not persisted. It has no account data, backend, tax calculation, or multi-user stock locking. To reset the synthetic demo, clear this site's storage.

### Practice challenge

Add a **Stock received** action for an existing lot. Reuse the decimal parser, update the selected balance without changing past invoice snapshots, and add tests for invalid quantities and multiple receipts. Be ready to explain why the app stores units in thousandths and when a real deployment would need server-side transactions.
