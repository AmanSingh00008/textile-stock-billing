export function matchesSearch(query, values) {
  const text = values.join(' ').toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

export function searchLots(lots, query) {
  return lots.filter(({ id, name, shade }) => matchesSearch(query, [id, name, shade]));
}

export function searchInvoices(invoices, query) {
  return invoices.filter(({ id, reference, lines }) =>
    matchesSearch(query, [id, reference]) || lines.some(({ lotId, name, shade }) =>
      matchesSearch(query, [id, reference, lotId, name, shade])));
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
    const day = new Date(record[key]).toISOString().slice(0, 10);
    return (!from || day >= from) && (!to || day <= to);
  });
}
export function sortLots(lots, sort) {
  const compare = (a, b) => a.id.localeCompare(b.id);
  if (sort === 'name') return [...lots].sort((a, b) => a.name.localeCompare(b.name) || compare(a,b));
  if (sort === 'stock') return [...lots].sort((a,b) => Number(a.quantity > 0) - Number(b.quantity > 0) || compare(a,b));
  return lots;
}
export function receiptTotals(receipts) {
  return receipts.reduce((totals, receipt) => {
    totals[receipt.unit] = (totals[receipt.unit] ?? 0n) + BigInt(receipt.quantity);
    return totals;
  }, {m: 0n, kg: 0n});
}