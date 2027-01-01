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
5. Receive 4.25 m into the empty Stretch Denim lot (DN-2404). The receipt appears in **Stock receipts**, and DN-2404 becomes selectable in the invoice draft. Issue an invoice for 1.25 m and verify the balance is **3 m**. Refresh to check that the receipt, the invoice and the balance all persist.
6. Register a new synthetic lot with a material, shade, unit and positive INR rate. It starts at zero: receive stock before billing it. Duplicate IDs are rejected, including lowercase duplicates. Save or clear the registration draft before leaving.
7. Update CT-2401's rate from the inventory panel and check that a new invoice uses the changed rate while TX-0001 retains ₹185 per metre. Stock quantities are unchanged by repricing.
8. Record 0.125 m of damaged Cotton Twill with a synthetic reason. The stock balance decreases without a new invoice or receipt; the damage history and per-lot movement CSV show the loss. Filter damage history by lot, UTC date, material or reason, then download the visible records with separate metre and kilogram totals on screen.
9. Try two lines against CT-2401 whose combined quantity exceeds its balance. The app rejects the invoice without deducting stock.

## How it works

- `src/stock.js`: Pure quantity validation, grouped lot availability checks, decimal arithmetic in integer thousandths and paise, invoice snapshots, lot receipts, and versioned storage.
- `src/main.jsx`: Accessible React form and lot and invoice views. Finalizing updates inventory and invoice history together; a draft does not reserve stock.
- `src/stock.test.js`: Node tests for precision, rejection, stock deduction, and persistence.

Receipt history can be searched by material, shade and lot ID, together with the exact lot and UTC date filters. The visible stock CSV includes each filtered lot’s current balance, rate, cumulative receipts, billed quantity and stock valuation, using integer units. Download an individual lot’s movement CSV to inspect its recorded receipts, billed lines and damage write-offs together, oldest first. It deliberately excludes an inferred opening balance. In Daily stock movement, choose one exact lot and an optional UTC date range, then download the same receipt, billed and damaged totals; the CSV records the chosen lot scope. Both the table and CSV also show signed net recorded movement (receipts less billed and damage quantities, not an inferred stock balance). Each line is rounded half-up to the nearest paise. Invoices retain the unit rate at the time they were issued. In invoice history, select an exact billed lot to find whole invoices that include it. The selected-lot subtotal and quantities count matching lines only; invoice cards and both visible CSVs retain every line and full invoice totals for reconciliation. Open any invoice in history to download its own line CSV without changing the history filters. The app stores finalized records in one localStorage value; drafts are intentionally not persisted. A browser leave warning is enabled for invoice, receipt, registration, rate and damage draft edits and finalized stock changes that have not been saved; it clears once the work is saved or the draft is empty. Before writing, it checks that browser storage still matches the previously read version; if another tab changed it, this session preserves the other tab’s data and marks its own changes unsaved. Download a versioned JSON backup before reloading to preserve the entire unsaved session. Preview a backup and explicitly replace demo records; this clears invoice, receipt, lot-registration, rate and damage drafts but never merges invoice histories. Import does not bypass storage-conflict protection. Reload to use the latest saved records. This check is best-effort, not an atomic lock. It has no account data, backend, tax calculation, or multi-user stock locking. To reset the synthetic demo, clear this site's storage.

### Practice challenge

Design a stock-count correction workflow that handles both positive and negative differences. Keep corrections distinct from damage write-offs, shipments and receipts, require a reason, and prevent a correction from making stock negative. Be ready to explain why the app stores units in thousandths and when a real deployment would need server-side transactions.
