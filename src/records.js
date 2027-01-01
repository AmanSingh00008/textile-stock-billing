export function matchesSearch(query, values) {
  const normalize = value => value.normalize('NFKC').toLowerCase();
  const text = normalize(values.join(' '));
  return normalize(query).trim().split(/\s+/).every((word) => text.includes(word));
}

export function searchLots(lots, query) {
  return lots.filter(({ id, name, shade }) => matchesSearch(query, [id, name, shade]));
}

export function searchInvoices(invoices, query) {
  return invoices.filter(({ id, reference, lines }) =>
    matchesSearch(query, [id, reference, ...lines.flatMap(({ lotId, name, shade }) => [lotId, name, shade])]));
}

// Keep complete invoices when scoping by a lot so invoice totals and exports
// still reconcile; lot subtotals count matching lines only.
export function filterInvoicesByLot(invoices, lotId) {
  return lotId ? invoices.filter(invoice => invoice.lines.some(line => line.lotId === lotId)) : invoices;
}

export function invoiceLotTotals(invoices, lotId) {
  return invoices.reduce((totals, invoice) => {
    for (const line of invoice.lines) if (line.lotId === lotId) {
      totals[line.unit] += BigInt(line.quantity);
      totals.subtotal += BigInt(line.subtotal);
    }
    return totals;
  }, {m:0n, kg:0n, subtotal:0n});
}

export function searchReceipts(receipts, lots, query) {
  const matchingLots = new Set(searchLots(lots, query).map(lot => lot.id));
  return receipts.filter(receipt => matchingLots.has(receipt.lotId));
}

export function filterReceipts(receipts, lotId) {
  return lotId ? receipts.filter((receipt) => receipt.lotId === lotId) : receipts;
}

export function invoiceTotal(invoices) {
  return invoices.reduce((sum, { total }) => sum + BigInt(total), 0n);
}

export function prioritizeLots(lots, needsReorder) {
  return needsReorder ? lots.filter(({ quantity }) => quantity === 0) : lots;
}

export function filterUnit(lots, unit) {
  return unit ? lots.filter(lot => lot.unit === unit) : lots;
}
export function stockByUnit(lots) {
  return lots.reduce((totals, lot) => {
    totals[lot.unit] = (totals[lot.unit] ?? 0n) + BigInt(lot.quantity);
    return totals;
  }, { m: 0n, kg: 0n });
}
export function filterByDate(records, key, from, to) {
  return records.filter(record => {
    const timestamp = record[key];
    if (!Number.isFinite(timestamp) || !Number.isFinite(new Date(timestamp).getTime())) return false;
    const day = new Date(timestamp).toISOString().slice(0, 10);
    return (!from || day >= from) && (!to || day <= to);
  });
}
export function sortLots(lots, sort) {
  const compare = (a, b) => a.id.localeCompare(b.id);
  if (sort === 'name') return [...lots].sort((a, b) => a.name.localeCompare(b.name) || compare(a,b));
  if (sort === 'value') return [...lots].sort((a,b) => {
    const left = stockValue([a]), right = stockValue([b]);
    return left === right ? compare(a,b) : left > right ? -1 : 1;
  });
  if (sort === 'stock') return [...lots].sort((a,b) => Number(a.quantity > 0) - Number(b.quantity > 0) || compare(a,b));
  return lots;
}
export function receiptTotals(receipts) {
  return receipts.reduce((totals, receipt) => {
    totals[receipt.unit] = (totals[receipt.unit] ?? 0n) + BigInt(receipt.quantity);
    return totals;
  }, {m: 0n, kg: 0n});
}
export function csvCell(value) {
  const raw = String(value ?? '');
  const safe = /^\s*[=+@-]|^[\t\r\n]/.test(raw.normalize('NFKC')) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function invoiceCsv(invoices) {
  const rows = [['Invoice', 'Reference', 'Issued UTC', 'Lot', 'Material', 'Shade', 'Unit', 'Quantity (thousandths)', 'Rate (paise)', 'Subtotal (paise)']];
  for (const inv of invoices) for (const line of inv.lines) rows.push([inv.id, inv.reference, new Date(inv.issuedAt).toISOString(), line.lotId, line.name, line.shade, line.unit, line.quantity, line.rate, line.subtotal]);
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
// One row per invoice for reconciliation; line exports retain item-level detail.
export function invoiceSummaryCsv(invoices) {
  const rows = [['Invoice','Reference','Issued UTC','Lines','Metres (thousandths)','Kilograms (thousandths)','Total (paise)']];
  for (const invoice of invoices) {
    const quantity = billedQuantities([invoice]);
    rows.push([invoice.id, invoice.reference, new Date(invoice.issuedAt).toISOString(), invoice.lines.length, quantity.m, quantity.kg, invoice.total]);
  }
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function downloadText(name, content, mime) {
  const url = URL.createObjectURL(new Blob([content], {type:mime}));
  const link = document.createElement('a');
  link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// A record-level export leaves the surrounding history filter unchanged.
export function invoiceDownload(invoice) {
  return { name: 'demo-' + invoice.id + '.csv', csv: invoiceCsv([invoice]) };
}
export function downloadCsv(name, content) {
  downloadText(name, content, 'text/csv;charset=utf-8');
}
export function receiptCsv(receipts) {
  const rows = [['Lot','Unit','Quantity (thousandths)','Received UTC'], ...receipts.map(receipt => [receipt.lotId, receipt.unit, receipt.quantity, new Date(receipt.receivedAt).toISOString()])];
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
export function stockValue(lots) {
  return lots.reduce((sum, lot) => sum + (BigInt(lot.quantity) * BigInt(lot.rate) + 500n) / 1000n, 0n);
}

export function stockCsv(lots, receipts = [], invoices = [], writeOffs = []) {
  const rows = [['Lot','Material','Shade','Unit','Available (thousandths)','Rate (paise)','Received (thousandths)','Billed (thousandths)','Stock value (paise)','Damage write-offs (thousandths)']];
  const index = stockMovementIndex(receipts, invoices);
  const damage = writeOffIndex(writeOffs);
  for (const lot of lots) {
    const movement = index.get(lot.id) ?? {received: 0n, billed: 0n};
    rows.push([lot.id,lot.name,lot.shade,lot.unit,lot.quantity,lot.rate,movement.received,movement.billed,stockValue([lot]),damage.get(lot.id) ?? 0n]);
  }
  return rows.map(row=>row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function sortByRecordDate(records, key, oldest = false) {
  return [...records].sort((a,b) => (oldest ? 1 : -1) * (a[key] - b[key]));
}

export function billedQuantities(invoices) {
  return invoices.flatMap(invoice => invoice.lines).reduce((totals,line)=>{
    totals[line.unit]=(totals[line.unit]??0n)+BigInt(line.quantity);return totals;
  }, { m:0n, kg:0n });
}

// Index movement once so large histories are not scanned again for every stock row.
export function stockMovementIndex(receipts, invoices) {
  const index = new Map();
  function add(lotId, key, quantity) {
    const total = index.get(lotId) ?? {received: 0n, billed: 0n};
    total[key] += BigInt(quantity);
    index.set(lotId, total);
  }
  for (const receipt of receipts) add(receipt.lotId, 'received', receipt.quantity);
  for (const invoice of invoices) for (const line of invoice.lines) add(line.lotId, 'billed', line.quantity);
  return index;
}

export function stockMovementForLot(lotId, receipts, invoices) {
  return stockMovementIndex(receipts, invoices).get(lotId) ?? {received: 0n, billed: 0n};
}

export function filterBelowQuantity(lots, unit, maximum) {
  if (!unit || maximum === null || maximum === undefined) return lots;
  return lots.filter(lot=>lot.unit===unit && lot.quantity<=maximum);
}

export function updateDateRange(from, to, side, value) {
  if (side === 'from') return [value, to && value > to ? '' : to];
  return [from && value && from > value ? '' : from, value];
}

// Use the same day and time zone as filtering and CSV exports.
export function formatRecordUtc(timestamp) {
  return new Date(timestamp).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
}

// The movement ledger includes recorded receipts and billed line quantities,
// not an inferred opening balance. Keep direction separate from positive quantities.
export function writeOffIndex(writeOffs) {
  const counts = new Map();
  for (const row of writeOffs) counts.set(row.lotId, (counts.get(row.lotId) ?? 0n) + BigInt(row.quantity));
  return counts;
}

export function lotMovementRows(lotId, receipts, invoices, writeOffs = []) {
  const rows = [];
  for (const receipt of receipts) if (receipt.lotId === lotId) {
    rows.push({ at:receipt.receivedAt, type:'Receipt', reference:'', unit:receipt.unit, quantity:receipt.quantity });
  }
  for (const invoice of invoices) for (const line of invoice.lines) if (line.lotId === lotId) {
    rows.push({ at:invoice.issuedAt, type:'Billed', reference:invoice.id, unit:line.unit, quantity:line.quantity });
  }
  for (const row of writeOffs) if (row.lotId === lotId) {
    rows.push({ at:row.at, type:'Damage write-off', reference:'', unit:row.unit, quantity:row.quantity, reason:row.reason });
  }
  return rows.sort((a, b) => a.at - b.at);
}

export function lotMovementCsv(lotId, receipts, invoices, writeOffs = []) {
  const rows = [['Lot','Timestamp UTC','Movement','Invoice ID','Unit','Quantity (thousandths)','Damage reason']];
  for (const row of lotMovementRows(lotId,receipts,invoices,writeOffs)) rows.push([lotId,new Date(row.at).toISOString(),row.type,row.reference,row.unit,row.quantity,row.reason ?? '']);
  return rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}

// Damage report joins lot metadata once and preserves positive loss quantities.
export function filterDamageWriteOffs(writeOffs, lots, { query = '', lotId = '', from = '', to = '' } = {}) {
  const byLot = new Map(lots.map(lot => [lot.id, lot]));
  return filterByDate(writeOffs,'at',from,to).filter(row => {
    if (lotId && row.lotId !== lotId) return false;
    const lot = byLot.get(row.lotId);
    return matchesSearch(query,[row.lotId,lot?.name ?? '',lot?.shade ?? '',row.reason]);
  });
}

export function damageWriteOffCsv(writeOffs) {
  const rows = [['Lot','Unit','Quantity written off (thousandths)','Timestamp UTC','Damage reason']];
  for (const row of writeOffs) rows.push([row.lotId,row.unit,row.quantity,new Date(row.at).toISOString(),row.reason]);
  return rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}

// Summarize movement history by UTC day and physical unit. This is not a
// reconstructed opening balance: older snapshots may lack receipt history.
export function dailyMovementSummary(receipts, invoices, writeOffs, from = '', to = '', lotId = '') {
  const days = new Map();
  function add(at, unit, kind, quantity) {
    const day = new Date(at).toISOString().slice(0, 10);
    if ((from && day < from) || (to && day > to)) return;
    const key = day + '|' + unit;
    const row = days.get(key) ?? {day, unit, received:0n, billed:0n, damaged:0n};
    row[kind] += BigInt(quantity);
    days.set(key, row);
  }
  for (const receipt of receipts) if (!lotId || receipt.lotId === lotId) add(receipt.receivedAt,receipt.unit,'received',receipt.quantity);
  for (const invoice of invoices) for (const line of invoice.lines) if (!lotId || line.lotId === lotId) add(invoice.issuedAt,line.unit,'billed',line.quantity);
  for (const row of writeOffs) if (!lotId || row.lotId === lotId) add(row.at,row.unit,'damaged',row.quantity);
  return [...days.values()].sort((a,b)=>b.day.localeCompare(a.day) || a.unit.localeCompare(b.unit));
}

// Recorded net movement is a signed quantity, not a reconstructed balance.
export function netMovement(row) {
  return row.received - row.billed - row.damaged;
}

export function dailyMovementCsv(rows, lotId = '') {
  const values = [['UTC day','Unit','Received (thousandths)','Billed (thousandths)','Damage write-offs (thousandths)','Lot scope','Net movement (thousandths)']];
  // The generated BigInt is safe numeric data, even if it begins with '-'.
  // Other cells still use the normal formula-safe text encoding.
  const lines = [values[0].map(csvCell).join(',')];
  for (const row of rows) {
    const fields = [row.day,row.unit,row.received,row.billed,row.damaged,lotId || 'All lots'];
    lines.push([...fields.map(csvCell), '"' + netMovement(row).toString() + '"'].join(','));
  }
  return lines.join('\r\n')+'\r\n';
}
