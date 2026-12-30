export const initialStock = {
  lots: [
    { id: 'CT-2401', name: 'Cotton Twill', shade: 'Indigo', unit: 'm', quantity: 127500, rate: 18500 },
    { id: 'LN-2402', name: 'Linen Blend', shade: 'Sand', unit: 'm', quantity: 83500, rate: 24550 },
    { id: 'VS-2403', name: 'Viscose Yarn', shade: 'Ecru', unit: 'kg', quantity: 43250, rate: 32000 },
    { id: 'DN-2404', name: 'Stretch Denim', shade: 'Slate', unit: 'm', quantity: 0, rate: 28100 },
  ],
  invoices: [],
  receipts: [],
  writeOffs: [],
  nextInvoice: 1,
};

// Quantities use thousandths of a metre or kilogram (not floating-point).
export function parseQuantity(text) {
  if (typeof text !== 'string') return null;
  const match = /^(\d{1,6})(?:\.(\d{1,3}))?$/.exec(text.trim());
  if (!match) return null;
  const value = Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0'));
  return value > 0 ? value : null;
}

// A filter threshold may be zero, even though stock movements must be positive.
export function parseStockThreshold(text) {
  if (typeof text !== 'string') return null;
  if (/^0{1,6}(?:\.0{1,3})?$/.test(text.trim())) return 0;
  return parseQuantity(text);
}

export function lineSubtotal(quantity, rate) {
  // Multiply in integer units, rounding half up to the nearest paise per line.
  const paise = (BigInt(quantity) * BigInt(rate) + 500n) / 1000n;
  if (paise > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('This line exceeds the supported billing amount.');
  return Number(paise);
}

const formatter = new Intl.NumberFormat('en-IN');
export function inr(paise) {
  const p = BigInt(paise);
  return '₹' + formatter.format(p / 100n) + '.' + String(p % 100n).padStart(2, '0');
}

export function units(quantity) {
  const value = BigInt(quantity);
  const magnitude = value < 0n ? -value : value;
  const fraction = String(magnitude % 1000n).padStart(3, '0').replace(/0+$/, '');
  return (value < 0n ? '-' : '') + formatter.format(magnitude / 1000n) + (fraction ? '.' + fraction : '');
}

// Register a new synthetic lot with zero balance; physical stock only enters via receipts.
export const emptyLotForm = { id: '', name: '', shade: '', unit: 'm', rawRate: '' };

export function parseUnitRate(raw) {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(raw.trim());
  if (!match) return null;
  const rate = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return rate > 0 ? rate : null;
}

export function addStockLot(stock, form) {
  const id = typeof form.id === 'string' ? form.id.trim().toUpperCase() : '';
  const name = typeof form.name === 'string' ? form.name.trim() : '';
  const shade = typeof form.shade === 'string' ? form.shade.trim() : '';
  if (!/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(id) || id.length > 24) throw Error('Enter a lot ID of 1–24 letters, digits or hyphen-separated segments.');
  if (stock.lots.some(lot => lot.id.normalize('NFKC').trim().toUpperCase() === id)) throw Error('This lot ID already exists.');
  if (!name || name.length > 60 || !shade || shade.length > 40) throw Error('Enter a material (1–60 characters) and shade (1–40 characters).');
  if (!['m', 'kg'].includes(form.unit)) throw Error('Select metres or kilograms.');
  const rate = parseUnitRate(form.rawRate);
  if (rate === null) throw Error('Enter a positive INR rate with up to two decimal places.');
  return { ...stock, lots: [...stock.lots, { id, name, shade, unit: form.unit, quantity: 0, rate }] };
}

// Update the quoted rate for future invoices without touching stock or historical bills.
export const emptyRateForm = { lotId: '', rawRate: '' };
export function changeLotRate(stock, lotId, rawRate) {
  const lot = stock.lots.find(entry => entry.id === lotId);
  if (!lot) throw Error('Choose an existing lot.');
  const rate = parseUnitRate(rawRate);
  if (rate === null) throw Error('Enter a positive INR rate with up to two decimal places.');
  if (lot.rate === rate) return stock;
  return { ...stock, lots: stock.lots.map(entry => entry.id === lotId ? { ...entry, rate } : entry) };
}

export function reviewDraft(lots, draft) {
  if (!Array.isArray(draft) || draft.length === 0) throw Error('Add at least one invoice line.');
  const used = new Map();
  const lines = draft.map(({ lotId, quantity }, index) => {
    const lot = lots.find(({ id }) => id === lotId);
    if (!lot) throw Error('Line ' + (index + 1) + ': choose an available lot.');
    if (!Number.isSafeInteger(quantity) || quantity <= 0) throw Error('Line ' + (index + 1) + ': enter a positive quantity of up to three decimal places.');
    const combined = (used.get(lotId) ?? 0) + quantity;
    if (combined > lot.quantity) throw Error('Lot ' + lotId + ': only ' + units(lot.quantity) + ' ' + lot.unit + ' available across all lines.');
    used.set(lotId, combined);
    const subtotal = lineSubtotal(quantity, lot.rate);
    if (subtotal <= 0) throw Error('Line ' + (index + 1) + ': quantity is too small to bill one paise.');
    return { lotId, name: lot.name, shade: lot.shade, unit: lot.unit, rate: lot.rate, quantity, subtotal };
  });
  const total = lines.reduce((sum, line) => sum + line.subtotal, 0);
  if (!Number.isSafeInteger(total)) throw Error('This invoice exceeds the supported billing amount.');
  return { lines, used, total };
}

export function finalizeInvoice(stock, draft, reference, issuedAt) {
  const title = typeof reference === 'string' ? reference.trim() : '';
  if (!title || title.length > 60) throw Error('Enter a demo reference of 1–60 characters.');
  if (!isDate(issuedAt)) throw Error('Invalid invoice date.');
  if (!Number.isSafeInteger(stock.nextInvoice) || stock.nextInvoice < 1 || stock.nextInvoice === Number.MAX_SAFE_INTEGER) {
    throw Error('This invoice sequence cannot be advanced.');
  }
  const { lines, used, total } = reviewDraft(stock.lots, draft);
  const invoice = {
    id: 'TX-' + String(stock.nextInvoice).padStart(4, '0'),
    reference: title, issuedAt, lines, total,
  };
  return {
    ...stock,
    nextInvoice: stock.nextInvoice + 1,
    lots: stock.lots.map((lot) => ({ ...lot, quantity: lot.quantity - (used.get(lot.id) ?? 0) })),
    invoices: [invoice, ...stock.invoices],
  };
}

export function receiveStock(stock, lotId, rawQuantity, receivedAt) {
  const lot = stock.lots.find(({ id }) => id === lotId);
  if (!lot) throw Error('Choose a lot to receive stock.');
  const quantity = parseQuantity(rawQuantity);
  if (quantity === null) throw Error('Enter a positive receipt quantity with up to three decimal places.');
  const available = lot.quantity + quantity;
  if (!Number.isSafeInteger(available)) throw Error('This receipt exceeds the supported stock balance.');
  if (!isDate(receivedAt)) throw Error('Invalid receipt date.');
  return {
    ...stock,
    lots: stock.lots.map((entry) => entry.id === lotId ? { ...entry, quantity: available } : entry),
    receipts: [{ lotId, unit: lot.unit, quantity, receivedAt }, ...(stock.receipts ?? [])],
  };
}

// Record damaged stock separately from billed shipments and receipts.
export const emptyWriteOffForm = { lotId: '', raw: '', reason: '' };
export function writeOffStock(stock, form, at) {
  const lot = stock.lots.find(entry => entry.id === form.lotId);
  if (!lot) throw Error('Choose a lot to write off.');
  const quantity = parseQuantity(form.raw);
  if (quantity === null) throw Error('Enter a positive write-off quantity with up to three decimal places.');
  if (quantity > lot.quantity) throw Error('Write-off quantity exceeds available stock.');
  const reason = typeof form.reason === 'string' ? form.reason.trim() : '';
  if (reason.length < 5 || reason.length > 120) throw Error('Enter a damage reason of 5–120 characters.');
  if (!isDate(at)) throw Error('Invalid write-off date.');
  return {
    ...stock,
    lots: stock.lots.map(entry => entry.id === lot.id ? { ...entry, quantity: entry.quantity - quantity } : entry),
    writeOffs: [{ lotId: lot.id, unit: lot.unit, quantity, reason, at }, ...(stock.writeOffs ?? [])],
  };
}

const isPositiveInteger = value => Number.isSafeInteger(value) && value > 0;
const isText = value => typeof value === 'string' && value.trim().length > 0;
const isUnit = value => value === 'm' || value === 'kg';
// DOM date controls, UTC day filters and exports all use a four-digit calendar year.
// Reject expanded ISO years and fractional milliseconds rather than silently clipping.
const isDate = value => Number.isSafeInteger(value) &&
  value >= -62135596800000 && value <= 253402300799999;

// Validate the complete snapshot before rendering, doing BigInt arithmetic, or writing it back.
export function validateStock(data) {
  if (!data || !Array.isArray(data.lots) || !Array.isArray(data.invoices) ||
      !isPositiveInteger(data.nextInvoice)) return null;
  const ids = new Map();
  for (const lot of data.lots) {
    if (!lot || !isText(lot.id) || ids.has(lot.id) || !isText(lot.name) || !isText(lot.shade) ||
        !isUnit(lot.unit) || !Number.isSafeInteger(lot.quantity) || lot.quantity < 0 ||
        !isPositiveInteger(lot.rate)) return null;
    ids.set(lot.id, lot);
  }
  const invoiceIds = new Set();
  try {
    for (const invoice of data.invoices) {
      if (!invoice || !isText(invoice.reference) || invoice.reference.length > 60 ||
          !isDate(invoice.issuedAt) || !isPositiveInteger(invoice.total) ||
          !Array.isArray(invoice.lines) || invoice.lines.length === 0 ||
          typeof invoice.id !== 'string' || !/^TX-\d{4,}$/.test(invoice.id) ||
          invoiceIds.has(invoice.id)) return null;
      const sequence = Number(invoice.id.slice(3));
      if (!isPositiveInteger(sequence) || sequence >= data.nextInvoice ||
          invoice.id !== 'TX-' + String(sequence).padStart(4, '0')) return null;
      invoiceIds.add(invoice.id);
      let total = 0n;
      for (const line of invoice.lines) {
        if (!line || !ids.has(line.lotId) || !isText(line.name) || !isText(line.shade) ||
            ids.get(line.lotId).unit !== line.unit || !isPositiveInteger(line.quantity) ||
            !isPositiveInteger(line.rate) || !isPositiveInteger(line.subtotal) ||
            lineSubtotal(line.quantity, line.rate) !== line.subtotal) return null;
        total += BigInt(line.subtotal);
      }
      if (total !== BigInt(invoice.total)) return null;
    }
  } catch { return null; }
  // Older versions did not store receipts; a missing field is a safe migration.
  const receipts = data.receipts === undefined ? [] : data.receipts;
  if (!Array.isArray(receipts) || !receipts.every(receipt =>
    receipt && ids.has(receipt.lotId) && ids.get(receipt.lotId).unit === receipt.unit &&
    isPositiveInteger(receipt.quantity) && isDate(receipt.receivedAt))) return null;
  // Version 1 backups predating write-offs have no writeOffs array.
  const writeOffs = data.writeOffs === undefined ? [] : data.writeOffs;
  if (!Array.isArray(writeOffs) || !writeOffs.every(record =>
    record && ids.has(record.lotId) && ids.get(record.lotId).unit === record.unit &&
    isPositiveInteger(record.quantity) && Number.isSafeInteger(record.at) && isDate(record.at) &&
    typeof record.reason === 'string' && record.reason.trim().length >= 5 && record.reason.trim().length <= 120)) return null;
  return { ...data, receipts, writeOffs };
}

export function restoreStock(storage) {
  try {
    const raw = storage.getItem(storageKey);
    if (raw == null) return { stock: initialStock, canSave: true, raw: null };
    const saved = JSON.parse(raw);
    const stock = saved?.version === 1 ? validateStock(saved.data) : null;
    if (stock) return { stock, canSave: true, raw };
  } catch { /* A malformed or inaccessible store must not be overwritten. */ }
  return { stock: initialStock, canSave: false };
}

export function readStock(storage) {
  return restoreStock(storage).stock;
}

export const storageKey = 'textile-stock-billing';
export function saveStock(storage, data) {
  storage.setItem(storageKey, JSON.stringify({ version: 1, data }));
}

// Account for other draft lines without mutating stock or accepting invalid quantities.
export function availableForLine(lot, draft, index) {
  const reserved = draft.reduce((total, line, position) =>
    position !== index && line.lotId === lot.id &&
    Number.isSafeInteger(line.quantity) && line.quantity > 0 ? total + BigInt(line.quantity) : total, 0n);
  const remaining = BigInt(lot.quantity) - reserved;
  return remaining > 0n ? Number(remaining) : 0;
}

// Prevent a stale tab from knowingly replacing another tab's saved data.
// localStorage does not offer an atomic compare-and-set; this is best effort.
export function persistStockIfUnchanged(storage, expectedRaw, stock) {
  try {
    if (storage.getItem(storageKey) !== expectedRaw) return { status: 'conflict' };
    const raw = JSON.stringify({ version: 1, data: stock });
    storage.setItem(storageKey, raw);
    return { status: 'saved', raw };
  } catch {
    return { status: 'unavailable' };
  }
}

// A portable copy of the same validated versioned stock snapshot.
export function makeStockBackup(stock) {
  const validated = validateStock(stock);
  if (!validated) throw Error('Cannot export invalid demo stock.');
  return JSON.stringify({ format: 'textile-stock-billing', version: 1, data: validated }, null, 2);
}

export function parseStockBackup(raw) {
  if (typeof raw !== 'string' || new TextEncoder().encode(raw).byteLength > 1_000_000) {
    throw Error('Backup exceeds the 1 MB limit.');
  }
  let backup;
  try { backup = JSON.parse(raw); } catch { throw Error('This file is not valid JSON.'); }
  if (backup?.format !== 'textile-stock-billing' || backup.version !== 1) {
    throw Error('Choose a supported Textile Stock & Billing backup.');
  }
  const stock = validateStock(backup.data);
  if (!stock) throw Error('Backup contains invalid stock, receipts or billing records.');
  return stock;
}

// Warn only for edits not represented by the last saved snapshot. Draft lines are
// intentionally not persisted, even when saving finalized records succeeds.
export function hasUnsavedStockWork(stock, savedStock, reference, draft, receiptQuantity = '', lotForm = emptyLotForm, rateForm = emptyRateForm, writeOffForm = emptyWriteOffForm) {
  return Object.keys(emptyWriteOffForm).some(key => writeOffForm[key] !== emptyWriteOffForm[key]) || rateForm.rawRate !== '' || Object.keys(emptyLotForm).some(key => lotForm[key] !== emptyLotForm[key]) || stock !== savedStock || reference !== '' || receiptQuantity !== '' ||
    draft.some(line => line.lotId !== '' || line.raw !== '');
}

export function warnBeforeLeaving(target) {
  function beforeUnload(event) {
    event.preventDefault();
    event.returnValue = true;
  }
  target.addEventListener('beforeunload', beforeUnload);
  return () => target.removeEventListener('beforeunload', beforeUnload);
}
