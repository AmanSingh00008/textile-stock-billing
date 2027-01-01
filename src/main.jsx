import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { writeOffStock, emptyWriteOffForm, addStockLot, emptyLotForm, changeLotRate, emptyRateForm, availableForLine, finalizeInvoice, inr, initialStock, parseQuantity, parseStockThreshold, restoreStock, hasUnsavedStockWork, warnBeforeLeaving, receiveStock, reviewDraft, persistStockIfUnchanged, units, makeStockBackup, parseStockBackup } from './stock.js';
import * as records from './records.js';
import './styles.css';

function StockTable({ lots, receipts, invoices, writeOffs }) {
  const damage = useMemo(() => records.writeOffIndex(writeOffs), [writeOffs]);
  const movement = useMemo(() => records.stockMovementIndex(receipts, invoices), [receipts, invoices]);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('default');
  const [unit, setUnit] = useState('');
  const [outOfStock, setOutOfStock] = useState(false);
  const [threshold, setThreshold] = useState('');
  const maximum = parseStockThreshold(threshold);
  const shownLots = records.sortLots(records.prioritizeLots(records.filterBelowQuantity(records.filterUnit(records.searchLots(lots, query), unit),unit,maximum), outOfStock), sort);
  return (
    <>
      <div className="record-filter">
        <label>Find stock <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Lot ID, material or shade" /></label>
        <label>Sort lots <select value={sort} onChange={event => setSort(event.target.value)}><option value="default">Original order</option><option value="name">Material name</option><option value="stock">Out of stock first</option><option value="value">Highest stock value first</option></select></label>
        <label>Unit <select value={unit} onChange={event => setUnit(event.target.value)}><option value="">All units</option><option value="m">Metres</option><option value="kg">Kilograms</option></select></label>
        <label>Low stock threshold ({unit || "select a unit"})<input disabled={!unit} inputMode="decimal" value={threshold} maxLength={10} onChange={event=>setThreshold(event.target.value)} placeholder="e.g. 10" /></label>
        {unit && threshold && maximum === null && <p role="status" className="muted">Enter a valid quantity to activate the threshold.</p>}
        <label className="availability-filter"><input type="checkbox" checked={outOfStock} onChange={(event) => setOutOfStock(event.target.checked)} /> Out of stock only</label>
        <p className="muted">Visible balance: {units(records.stockByUnit(shownLots).m)} m · {units(records.stockByUnit(shownLots).kg)} kg</p>
        <button type="button" className="secondary" disabled={!shownLots.length} onClick={()=>records.downloadCsv('demo-stock.csv',records.stockCsv(shownLots, receipts, invoices, writeOffs))}>Download visible stock (CSV)</button>
        <p className="muted">Visible stock value at current rates: {inr(records.stockValue(shownLots))}</p>
        <button type="button" className="secondary" onClick={()=>{setQuery("");setSort("default");setUnit("");setOutOfStock(false);setThreshold("");}}>Clear inventory filters</button>
        <p className="muted" role="status">{shownLots.length ? `${shownLots.length} of ${lots.length} lots shown.` : 'No lots match these filters.'}</p>
      </div>
    <div className="table-scroll" role="region" aria-label="Inventory table" tabIndex={0}>
      <table>
        <thead><tr><th scope="col">Lot ID</th><th scope="col">Material</th><th scope="col">Available</th><th scope="col">Rate / unit</th><th scope="col">Received / billed / damaged</th><th scope="col">Movements</th></tr></thead>
        <tbody>{shownLots.map((lot) => (
          <tr key={lot.id}>
            <th scope="row"><span className="lot-id">{lot.id}</span></th>
            <td><strong>{lot.name}</strong><span className="shade">{lot.shade}</span></td>
            <td>{lot.quantity ? units(lot.quantity) + ' ' + lot.unit : <span className="pill">Out of stock</span>}</td>
            <td>{inr(lot.rate)} / {lot.unit}</td>
            <td>{units(movement.get(lot.id)?.received ?? 0n)} / {units(movement.get(lot.id)?.billed ?? 0n)} / {units(damage.get(lot.id) ?? 0n)} {lot.unit}</td>
            <td><button type="button" className="secondary" disabled={!movement.has(lot.id) && !damage.has(lot.id)} onClick={()=>records.downloadCsv('demo-lot-movements.csv',records.lotMovementCsv(lot.id,receipts,invoices,writeOffs))} aria-label={'Download movements for ' + lot.id}>CSV</button></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
    </>
  );
}

function AddLotForm({ stock, form, setForm, onAdd }) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const update = key => event => {
    setForm(current => ({ ...current, [key]: event.target.value }));
    setError('');
    setNotice('');
  };
  function submit(event) {
    event.preventDefault();
    try {
      const next = addStockLot(stock, form);
      onAdd(next);
      setForm(emptyLotForm);
      setError('');
      setNotice(next.lots.at(-1).id + ' registered with zero stock. Receive material separately.');
    } catch (problem) {
      setError(problem.message);
      setNotice('');
    }
  }
  return <form className="receipt-form" onSubmit={submit}>
    <h3>Register a demo lot</h3>
    <p className="muted">Set the material and rate first, then record a stock receipt.</p>
    <div className="fields">
      <label>New lot ID<input value={form.id} onChange={update('id')} maxLength={24} required placeholder="DM-1001" /></label>
      <label>Material<input value={form.name} onChange={update('name')} maxLength={60} required /></label>
      <label>Shade<input value={form.shade} onChange={update('shade')} maxLength={40} required /></label>
      <label>Stock unit<select value={form.unit} onChange={update('unit')}><option value="m">Metres</option><option value="kg">Kilograms</option></select></label>
      <label>Rate per {form.unit} (INR)<input value={form.rawRate} onChange={update('rawRate')} inputMode="decimal" maxLength={10} required placeholder="100.00" /></label>
    </div>
    {error && <p className="warning" role="alert">{error}</p>}
    <button type="submit" className="secondary">Register lot</button>
    <button type="button" className="text-button" onClick={() => { setForm(emptyLotForm); setError(''); setNotice(''); }}>Clear registration draft</button>
    <p role="status" className="muted">{notice}</p>
  </form>;
}

function LotRateForm({ stock, form, setForm, onChangeRate }) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lot = stock.lots.find(entry => entry.id === form.lotId);
  function submit(event) {
    event.preventDefault();
    setNotice('');
    try {
      const next = changeLotRate(stock, form.lotId, form.rawRate);
      onChangeRate(next);
      setNotice(next === stock ? 'Rate is unchanged.' : lot.id + ' rate updated. Draft totals use the new rate; issued invoices are unchanged.');
      setForm(emptyRateForm);
      setError('');
    } catch (problem) { setError(problem.message); }
  }
  return <form className="receipt-form" onSubmit={submit}>
    <h3>Update a lot rate</h3>
    <p className="muted">The current rate applies to draft and future demo invoices. Issued invoice lines retain their original rates.</p>
    <div className="fields">
      <label>Lot to reprice<select value={form.lotId} required onChange={event => {
        setForm({ lotId: event.target.value, rawRate: '' }); setError(''); setNotice('');
      }}>
        <option value="">Select a lot</option>
        {stock.lots.map(entry => <option key={entry.id} value={entry.id}>{entry.id} · {entry.name}</option>)}
      </select></label>
      <label>New rate{lot ? ' / ' + lot.unit : ''} (INR)<input required disabled={!lot} inputMode="decimal" maxLength={10} value={form.rawRate}
        onChange={event => { setForm(current => ({ ...current, rawRate: event.target.value })); setError(''); setNotice(''); }} /></label>
    </div>
    {lot && <p className="muted">Current rate: {inr(lot.rate)} / {lot.unit}</p>}
    {error && <p className="warning" role="alert">{error}</p>}
    <button type="submit" className="secondary" disabled={!lot}>Update rate</button>
    <button type="button" className="text-button" onClick={() => { setForm(emptyRateForm); setNotice(''); setError(''); }}>Clear rate draft</button>
    <p role="status" className="muted">{notice}</p>
  </form>;
}

function DamageWriteOffForm({ stock, form, setForm, onWriteOff }) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lot = stock.lots.find(entry => entry.id === form.lotId);
  function update(key, value) {
    setForm(current => ({...current, [key]: value})); setError(''); setNotice('');
  }
  function submit(event) {
    event.preventDefault();
    try {
      const next = writeOffStock(stock, form, Date.now());
      onWriteOff(next);
      setForm(emptyWriteOffForm);
      setError('');
      setNotice('Damage write-off recorded. No invoice was issued.');
    } catch (problem) { setError(problem.message); setNotice(''); }
  }
  return <form className="receipt-form" onSubmit={submit}>
    <h3>Record damaged material</h3>
    <p className="muted">Deduct synthetic unusable stock separately from billing. Include a reason.</p>
    <div className="fields">
      <label>Damaged lot<select required value={form.lotId} onChange={event=>update('lotId',event.target.value)}>
        <option value="">Select a lot</option>
        {stock.lots.map(entry=><option key={entry.id} value={entry.id} disabled={!entry.quantity}>{entry.id} · {entry.name}</option>)}
      </select></label>
      <label>Quantity{lot ? ' (' + lot.unit + ')' : ''}<input required inputMode="decimal" maxLength={10} value={form.raw} onChange={event=>update('raw',event.target.value)} /></label>
      <label>Damage reason<input required minLength={5} maxLength={120} value={form.reason} onChange={event=>update('reason',event.target.value)} /></label>
    </div>
    {lot && <p className="muted">Available: {units(lot.quantity)} {lot.unit}</p>}
    {error && <p className="warning" role="alert">{error}</p>}
    <button type="submit" className="secondary" disabled={!lot || !lot.quantity}>Write off damaged stock</button>
    <button type="button" className="text-button" onClick={()=>{setForm(emptyWriteOffForm);setError('');setNotice('');}}>Clear damage draft</button>
    <p role="status" className="muted">{notice}</p>
  </form>;
}

function DamageHistory({ writeOffs, lots }) {
  const [query,setQuery] = useState('');
  const [lotId,setLotId] = useState('');
  const [from,setFrom] = useState('');
  const [to,setTo] = useState('');
  const [oldest,setOldest] = useState(false);
  const visible = records.sortByRecordDate(records.filterDamageWriteOffs(writeOffs,lots,{query,lotId,from,to}),'at',oldest);
  const totals = records.receiptTotals(visible);
  if (!writeOffs.length) return <p className="muted empty">No damage write-offs yet.</p>;
  return <>
    <div className="record-filter">
      <label>Find damage records<input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Lot, material, shade or reason" /></label>
      <label>Damage lot<select value={lotId} onChange={event=>setLotId(event.target.value)}>
        <option value="">All lots</option>
        {lots.map(lot=><option key={lot.id} value={lot.id}>{lot.id} · {lot.name}</option>)}
      </select></label>
      <label>Recorded from (UTC)<input type="date" value={from} max={to || undefined} onChange={event=>{const [start,end]=records.updateDateRange(from,to,'from',event.target.value);setFrom(start);setTo(end);}} /></label>
      <label>Recorded through (UTC)<input type="date" value={to} min={from || undefined} onChange={event=>{const [start,end]=records.updateDateRange(from,to,'to',event.target.value);setFrom(start);setTo(end);}} /></label>
      <label className="availability-filter"><input type="checkbox" checked={oldest} onChange={event=>setOldest(event.target.checked)} /> Oldest first</label>
      <p className="muted" role="status">{visible.length} of {writeOffs.length} damage records · {units(totals.m)} m and {units(totals.kg)} kg written off.</p>
      <button type="button" className="secondary" disabled={!visible.length} onClick={()=>records.downloadCsv('demo-damage.csv',records.damageWriteOffCsv(visible))}>Download visible damage records (CSV)</button>
      <button type="button" className="secondary" onClick={()=>{setQuery('');setLotId('');setFrom('');setTo('');setOldest(false);}}>Clear damage filters</button>
    </div>
    <ul className="history">{visible.map((row, index)=><li key={index}>
      <strong>{row.lotId}</strong> · −{units(row.quantity)} {row.unit} · <time dateTime={new Date(row.at).toISOString()}>{records.formatRecordUtc(row.at)}</time>
      <p>{row.reason}</p>
    </li>)}</ul>
  </>;
}

function StockReceiptForm({ stock, onReceive, raw, setRaw }) {
  const [lotId, setLotId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lot = stock.lots.find((entry) => entry.id === lotId);
  function receive(event) {
    event.preventDefault();
    setNotice('');
    try {
      const next = receiveStock(stock, lotId, raw, Date.now());
      onReceive(next);
      setNotice('Received ' + units(next.receipts[0].quantity) + ' ' + lot.unit + ' into ' + lotId + '.');
      setRaw('');
      setError('');
    } catch (problem) {
      setError(problem.message);
    }
  }

  return (
    <form className="receipt-form" onSubmit={receive} noValidate>
      <h3>Receive stock</h3>
      <div className="fields">
        <label>Receipt lot
          <select value={lotId} required onChange={(event) => { setLotId(event.target.value); setError(''); setNotice(''); }}>
            <option value="">Select a lot</option>
            {stock.lots.map(({ id, name }) => <option key={id} value={id}>{id} · {name}</option>)}
          </select>
        </label>
        <label>Received quantity{lot ? ' (' + lot.unit + ')' : ''}
          <input required value={raw} inputMode="decimal" maxLength={10} placeholder="0.000"
            onChange={(event) => { setRaw(event.target.value); setError(''); setNotice(''); }} />
        </label>
      </div>
      {error && <p className="warning" role="alert">{error}</p>}
      <button type="submit" className="secondary">Add to stock</button>
      <p role="status" className="muted">{notice}</p>
    </form>
  );
}

function ReceiptHistory({ receipts, lots }) {
  const [query, setQuery] = useState('');
  const [selectedLot, setSelectedLot] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [oldest, setOldest] = useState(false);
  const shownReceipts = records.sortByRecordDate(records.filterByDate(records.filterReceipts(records.searchReceipts(receipts, lots, query), selectedLot), 'receivedAt', from, to), 'receivedAt', oldest);
  if (!receipts.length) return <p className="muted empty">No stock receipts yet.</p>;
  return (
    <>
      <div className="record-filter">
        <label>Find receipts <input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Lot, material or shade" /></label>
        <label>Receipts by lot <select value={selectedLot} onChange={(event) => setSelectedLot(event.target.value)}>
          <option value="">All lots</option>
          {lots.map(({ id, name }) => <option key={id} value={id}>{id} · {name}</option>)}
        </select></label>
        <label>Received from (UTC) <input type="date" value={from} max={to || undefined} onChange={event => { const [start,end] = records.updateDateRange(from,to,'from',event.target.value); setFrom(start); setTo(end); }} /></label>
        <label>Received through (UTC) <input type="date" value={to} min={from || undefined} onChange={event => { const [start,end] = records.updateDateRange(from,to,'to',event.target.value); setFrom(start); setTo(end); }} /></label>
        <p className="muted">Visible receipts: {units(records.receiptTotals(shownReceipts).m)} m · {units(records.receiptTotals(shownReceipts).kg)} kg</p>
        <label className="availability-filter"><input type="checkbox" checked={oldest} onChange={event=>setOldest(event.target.checked)} /> Oldest first</label>
        <button type="button" className="secondary" disabled={!shownReceipts.length} onClick={() => records.downloadCsv('demo-receipts.csv', records.receiptCsv(shownReceipts))}>Download visible receipts (CSV)</button>
        <button type="button" className="secondary" onClick={()=>{setQuery("");setSelectedLot("");setFrom("");setTo("");setOldest(false);}}>Clear receipt filters</button>
        <p className="muted" role="status">{shownReceipts.length ? `${shownReceipts.length} receipts shown.` : 'No receipts match these filters.'}</p>
      </div>
    <ul className="history">{shownReceipts.map(({ lotId, quantity, unit, receivedAt }, index) => (
      <li key={index}>
        <strong>{lotId}</strong> · +{units(quantity)} {unit} · {' '}
        <time dateTime={new Date(receivedAt).toISOString()}>{records.formatRecordUtc(receivedAt)}</time>
      </li>
    ))}</ul>
    </>
  );
}

function InvoiceHistory({ invoices, lots }) {
  const [query, setQuery] = useState('');
  const [lotId, setLotId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [oldest, setOldest] = useState(false);
  const shownInvoices = records.sortByRecordDate(records.filterByDate(records.filterInvoicesByLot(records.searchInvoices(invoices, query), lotId), 'issuedAt', from, to), 'issuedAt', oldest);
  const lotTotals = lotId ? records.invoiceLotTotals(shownInvoices, lotId) : null;
  if (!invoices.length) return <p className="muted empty">No invoices yet. Issue one from the draft to see it here.</p>;
  return (
    <>
      <div className="record-filter">
        <label>Find an invoice <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Invoice ID, reference or billed lot" /></label>
        <label>Billed lot <select value={lotId} onChange={event=>setLotId(event.target.value)}><option value="">All lots</option>{lots.map(lot=><option key={lot.id} value={lot.id}>{lot.id} · {lot.name}</option>)}</select></label>
        <label>Issued from (UTC) <input type="date" value={from} max={to || undefined} onChange={event => { const [start,end] = records.updateDateRange(from,to,'from',event.target.value); setFrom(start); setTo(end); }} /></label>
        <label>Issued through (UTC) <input type="date" min={from || undefined} value={to} onChange={event => { const [start,end] = records.updateDateRange(from,to,'to',event.target.value); setFrom(start); setTo(end); }} /></label>
        <label className="availability-filter"><input type="checkbox" checked={oldest} onChange={event=>setOldest(event.target.checked)} /> Oldest first</label>
        <button type="button" className="secondary" disabled={!shownInvoices.length} onClick={() => records.downloadCsv('demo-invoices.csv', records.invoiceCsv(shownInvoices))}>Download visible invoice lines (CSV)</button>
        <button type="button" className="secondary" disabled={!shownInvoices.length} onClick={() => records.downloadCsv('demo-invoice-summary.csv', records.invoiceSummaryCsv(shownInvoices))}>Download visible invoice totals (CSV)</button>
        {lotTotals && <p className="muted">Selected lot only ({lotId}): {units(lotTotals.m)} m · {units(lotTotals.kg)} kg · {inr(lotTotals.subtotal)} billed. Invoices and downloads below retain all lines and full invoice totals.</p>}
        <p className="muted">Visible billed quantities: {units(records.billedQuantities(shownInvoices).m)} m · {units(records.billedQuantities(shownInvoices).kg)} kg</p>
        <button type="button" className="secondary" onClick={()=>{setQuery("");setLotId("");setFrom("");setTo("");setOldest(false);}}>Clear invoice filters</button>
        <p className="muted" role="status">{shownInvoices.length ? `${shownInvoices.length} invoices shown · ${inr(records.invoiceTotal(shownInvoices))} billed.` : 'No invoices match this search.'}</p>
      </div>
    <ul className="history">{shownInvoices.map((invoice) => (
      <li key={invoice.id}>
        <details>
          <summary>{invoice.id} · {invoice.reference} · {inr(invoice.total)}</summary>
          <p className="muted"><time dateTime={new Date(invoice.issuedAt).toISOString()}>{records.formatRecordUtc(invoice.issuedAt)}</time> · Demo invoice</p>
          <button type="button" className="secondary" onClick={() => {
            const { name, csv } = records.invoiceDownload(invoice);
            records.downloadCsv(name, csv);
          }}>Download {invoice.id} lines (CSV)</button>
          <ul>{invoice.lines.map((line, index) => (
            <li key={index}>{line.lotId} {line.name} ({line.shade}): {units(line.quantity)} {line.unit} × {inr(line.rate)} = {inr(line.subtotal)}</li>
          ))}</ul>
        </details>
      </li>
    ))}</ul>
    </>
  );
}

function DailyMovementReport({ receipts, invoices, writeOffs, lots }) {
  const [from,setFrom] = useState('');
  const [to,setTo] = useState('');
  const [lotId,setLotId] = useState('');
  const rows = useMemo(() => records.dailyMovementSummary(receipts,invoices,writeOffs,from,to,lotId),
    [receipts,invoices,writeOffs,from,to,lotId]);
  return <section className="panel" aria-labelledby="movement-report-heading">
    <div className="panel-header"><p className="kicker">06 / Reporting</p><h2 id="movement-report-heading">Daily stock movement</h2><p className="muted">Recorded receipts, billed quantities and damage write-offs by day and unit (UTC). Net movement = receipts minus billed quantities and damage. Opening and closing balances are not inferred.</p></div>
    <div className="record-filter">
      <label>Movement lot<select value={lotId} onChange={event=>setLotId(event.target.value)}><option value="">All lots</option>{lots.map(lot=><option key={lot.id} value={lot.id}>{lot.id} · {lot.name}</option>)}</select></label>
      <label>Movement from (UTC)<input type="date" value={from} max={to || undefined} onChange={event=>{const [start,end]=records.updateDateRange(from,to,'from',event.target.value);setFrom(start);setTo(end);}} /></label>
      <label>Movement through (UTC)<input type="date" value={to} min={from || undefined} onChange={event=>{const [start,end]=records.updateDateRange(from,to,'to',event.target.value);setFrom(start);setTo(end);}} /></label>
      <button type="button" className="secondary" disabled={!rows.length} onClick={()=>records.downloadCsv('demo-daily-movement.csv',records.dailyMovementCsv(rows,lotId))}>Download daily movement (CSV)</button>
      <button type="button" className="secondary" onClick={()=>{setFrom('');setTo('');setLotId('');}}>Clear movement filters</button>
      <p className="muted" role="status">{rows.length ? rows.length + ' day and unit rows' : 'No recorded movements match these filters.'}</p>
    </div>
    {rows.length > 0 && <div className="table-scroll" role="region" aria-label="Daily movement table" tabIndex={0}>
      <table><thead><tr><th scope="col">UTC day</th><th scope="col">Unit</th><th scope="col">Received</th><th scope="col">Billed</th><th scope="col">Damaged</th><th scope="col">Net movement</th></tr></thead>
        <tbody>{rows.map(row=><tr key={row.day+'|'+row.unit}><th scope="row">{row.day}</th><td>{row.unit}</td><td>{units(row.received)}</td><td>{units(row.billed)}</td><td>{units(row.damaged)}</td><td>{units(records.netMovement(row))}</td></tr>)}</tbody>
      </table>
    </div>}
  </section>;
}

function App() {
  const [restored] = useState(() => {
    try { return restoreStock(window.localStorage); } catch { return { stock: initialStock, canSave: false }; }
  });
  const [stock, setStock] = useState(restored.stock);
  const [storageWarning, setStorageWarning] = useState('');
  const [backup, setBackup] = useState(null);
  const [restoredRevision, setRestoredRevision] = useState(0);
  const [backupError, setBackupError] = useState('');
  const [readingBackup, setReadingBackup] = useState(false);
  async function previewBackup(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setBackup(null);
    setBackupError('');
    setReadingBackup(true);
    try {
      if (file.size > 1_000_000) throw Error('Backup exceeds the 1 MB limit.');
      setBackup(parseStockBackup(await file.text()));
    } catch (problem) { setBackupError(problem.message); }
    finally { setReadingBackup(false); }
  }
  const expectedStorage = useRef(restored.raw);
  const storageConflict = useRef(false);
  const initialOrSaved = useRef(restored.stock);
  const [reference, setReference] = useState('');
  const [receiptQuantity, setReceiptQuantity] = useState('');
  const [lotForm, setLotForm] = useState(emptyLotForm);
  const [rateForm, setRateForm] = useState(emptyRateForm);
  const [writeOffForm, setWriteOffForm] = useState(emptyWriteOffForm);
  const [draft, setDraft] = useState([{ id: 1, lotId: '', raw: '' }]);
  const nextLine = useRef(2);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const feedback = useRef(null);
  const referenceInput = useRef(null);
  const fieldRefs = useRef(new Map());
  const draftData = draft.map(({ lotId, raw }) => ({ lotId, quantity: parseQuantity(raw) }));
  let preview = null;
  try { preview = reviewDraft(stock.lots, draftData); } catch { /* Incomplete drafts don't show a total. */ }

  useEffect(() => {
    if (!restored.canSave || storageConflict.current || stock === initialOrSaved.current) return;
    try {
      const result = persistStockIfUnchanged(window.localStorage, expectedStorage.current, stock);
      if (result.status === 'conflict') {
        storageConflict.current = true;
        setStorageWarning('conflict');
      } else if (result.status === 'saved') {
        expectedStorage.current = result.raw;
        initialOrSaved.current = stock;
        setStorageWarning('');
      } else setStorageWarning('unavailable');
    } catch { setStorageWarning('unavailable'); }
  }, [stock, restored.canSave]);

  // This follows the persistence effect, which advances the saved reference if
  // writing succeeds. A conflict or unavailable store leaves the reference old.
  useEffect(() => {
    if (!hasUnsavedStockWork(stock, initialOrSaved.current, reference, draft, receiptQuantity, lotForm, rateForm, writeOffForm)) return;
    return warnBeforeLeaving(window);
  }, [stock, reference, draft, receiptQuantity, lotForm, rateForm, writeOffForm]);

  function editLine(id, property, value) {
    setDraft((current) => current.map((line) => line.id === id ? { ...line, [property]: value } : line));
    setError('');
    setNotice('');
  }
  function addLine() {
    const id = nextLine.current++;
    setDraft((current) => [...current, { id, lotId: '', raw: '' }]);
    setError('');
    setNotice('');
    requestAnimationFrame(() => fieldRefs.current.get(id)?.focus());
  }
  function removeLine(index, id) {
    const focusId = draft[index + 1]?.id ?? draft[index - 1]?.id;
    setDraft((current) => current.filter((line) => line.id !== id));
    fieldRefs.current.get(focusId)?.focus();
    setError('');
  }
  function issueInvoice(event) {
    event.preventDefault();
    setNotice('');
    try {
      const next = finalizeInvoice(stock, draftData, reference, Date.now());
      setStock(next);
      setReference('');
      setDraft([{ id: nextLine.current++, lotId: '', raw: '' }]);
      setError('');
      setNotice(next.invoices[0].id + ' issued. Stock balances have been updated.');
      referenceInput.current?.focus();
    } catch (problem) {
      setError(problem.message);
      requestAnimationFrame(() => feedback.current?.focus());
    }
  }

  return (
    <>
      <header className="hero">
        <div className="frame">
          <div className="eyebrow">PLANT OPERATIONS <span>PORTFOLIO DEMO</span></div>
          <h1>Textile Stock &amp; Billing</h1>
          <p>Track metre- and kilogram-based textile lots, draft a bill, and see stock update when you issue it.</p>
        </div>
      </header>
      <main className="frame dashboard">
        {!restored.canSave && <p role="alert" className="warning">Saved stock could not be restored safely. The original browser data has not been overwritten. You are using unsaved demo records until the storage issue is resolved.</p>}
        {storageWarning === 'conflict' && <p className="warning" role="alert">Saved stock changed in another tab. This session will not overwrite it. Your local changes are unsaved; reload to use the latest saved records.</p>}
        {storageWarning === 'unavailable' && <p className="warning" role="alert">Browser storage is unavailable. Changes will be lost on refresh.</p>}
        <section className="panel" aria-labelledby="backup-heading">
          <h2 id="backup-heading">Local stock backup</h2>
          <p className="muted">Download all demo records, including unsaved changes. A backup can replace this session's stock after preview; it does not merge histories.</p>
          <button type="button" className="secondary" onClick={() => {
            try { records.downloadText('textile-stock-backup.json', makeStockBackup(stock), 'application/json'); setBackupError(''); }
            catch (problem) { setBackupError(problem.message); }
          }}>Download stock backup (JSON)</button>
          <label>Preview stock backup
            <input type="file" accept=".json,application/json" disabled={readingBackup || backup !== null} onChange={previewBackup} />
          </label>
          {readingBackup && <p role="status">Reading backup…</p>}
          {backupError && <p className="warning" role="alert">{backupError}</p>}
          {backup && <div>
            <p role="status">Backup: {backup.lots.length} lots, {backup.invoices.length} invoices, {backup.receipts.length} receipts, {backup.writeOffs.length} damage write-offs. Current session: {stock.lots.length} lots, {stock.invoices.length} invoices, {(stock.receipts ?? []).length} receipts, {(stock.writeOffs ?? []).length} damage write-offs.</p>
            <p className="muted">Download your current backup first if needed. Replacing the session clears invoice, receipt, lot registration, rate and damage drafts. Storage protection still applies.</p>
            <button type="button" className="secondary" onClick={() => {
              setStock(backup);
              setRestoredRevision(value => value + 1);
              setDraft([{ id: nextLine.current++, lotId: '', raw: '' }]);
              setReference('');
              setReceiptQuantity('');
              setLotForm(emptyLotForm);
              setRateForm(emptyRateForm);
              setWriteOffForm(emptyWriteOffForm);
              setError('');
              setNotice('Stock backup loaded into this session.');
              setBackup(null);
            }}>Replace demo records with preview</button>
            <button type="button" className="text-button" onClick={() => setBackup(null)}>Cancel preview</button>
          </div>}
        </section>
        <section className="metrics" aria-label="Workflow overview">
          <div><span>Lots in stock</span><strong>{stock.lots.filter((lot) => lot.quantity > 0).length}</strong></div>
          <div><span>Invoices issued</span><strong>{stock.invoices.length}</strong></div>
          <div><span>Total billed</span><strong>{inr(records.invoiceTotal(stock.invoices))}</strong></div>
        </section>

        <div className="work-grid">
          <section className="panel" aria-labelledby="inventory-heading">
            <div className="panel-header"><p className="kicker">01 / Inventory</p><h2 id="inventory-heading">Stock by lot</h2><p className="muted">Available quantity and the current rate for each lot.</p></div>
            <StockTable key={"stock-" + restoredRevision} lots={stock.lots} receipts={stock.receipts ?? []} invoices={stock.invoices} writeOffs={stock.writeOffs ?? []} />
            <AddLotForm key={"add-" + restoredRevision} stock={stock} form={lotForm} setForm={setLotForm} onAdd={setStock} />
            <LotRateForm key={"rate-" + restoredRevision} stock={stock} form={rateForm} setForm={setRateForm} onChangeRate={setStock} />
            <StockReceiptForm key={"receipt-" + restoredRevision} stock={stock} onReceive={setStock} raw={receiptQuantity} setRaw={setReceiptQuantity} />
            <DamageWriteOffForm key={"damage-" + restoredRevision} stock={stock} form={writeOffForm} setForm={setWriteOffForm} onWriteOff={setStock} />
          </section>
          <section className="panel" aria-labelledby="draft-heading">
            <div className="panel-header"><p className="kicker">02 / Billing</p><h2 id="draft-heading">Invoice draft</h2><p className="muted">Stock is deducted only after issuing the invoice.</p></div>
            <form onSubmit={issueInvoice} noValidate>
              <label>Demo reference
                <input ref={referenceInput} value={reference} maxLength={60} required placeholder="e.g. Mill Order A17" onChange={(event) => { setReference(event.target.value); setError(''); setNotice(''); }} />
              </label>
              {draft.map(({ id, lotId, raw }, index) => {
                const lot = stock.lots.find((candidate) => candidate.id === lotId);
                return (
                  <fieldset key={id}>
                    <legend>Line {index + 1}</legend>
                    <div className="fields">
                      <label>Lot
                        <select ref={(element) => { if (element) fieldRefs.current.set(id, element); else fieldRefs.current.delete(id); }}
                          value={lotId} required onChange={(event) => editLine(id, 'lotId', event.target.value)}>
                          <option value="">Select a lot</option>
                          {stock.lots.map((entry) => <option key={entry.id} value={entry.id} disabled={!entry.quantity}>
                            {entry.id} · {entry.name}{entry.quantity ? '' : ' (out of stock)'}
                          </option>)}
                        </select>
                      </label>
                      <label>Qty{lot ? ' (' + lot.unit + ')' : ''}
                        <input required value={raw} inputMode="decimal" placeholder="0.000" maxLength={10} onChange={(event) => editLine(id, 'raw', event.target.value)} />
                      </label>
                      {draft.length > 1 && <button type="button" className="text-button" onClick={() => removeLine(index, id)} aria-label={'Remove line ' + (index + 1)}>Remove</button>}
                    </div>
                    {lot && <p className="muted hint">{units(availableForLine(lot, draftData, index))} {lot.unit} available after other draft lines · {inr(lot.rate)} / {lot.unit}{preview ? ' · ' + inr(preview.lines[index].subtotal) + ' line total' : ''}</p>}
                  </fieldset>
                );
              })}
              <button type="button" className="secondary" onClick={addLine}>+ Add line</button>
              <div className="draft-total"><span>Draft total</span><strong>{preview ? inr(preview.total) : '—'}</strong></div>
              {error && <p className="warning" tabIndex={-1} ref={feedback} role="alert">{error}</p>}
              <button type="submit" className="primary">Issue demo invoice</button>
              <div role="status">{notice}</div>
            </form>
          </section>
        </div>

        <section className="panel" aria-labelledby="history-heading">
          <div className="panel-header"><p className="kicker">03 / Records</p><h2 id="history-heading">Invoice history</h2></div>
          <InvoiceHistory key={restoredRevision} invoices={stock.invoices} lots={stock.lots} />
        </section>
        <section className="panel" aria-labelledby="receipt-history-heading">
          <div className="panel-header"><p className="kicker">04 / Records</p><h2 id="receipt-history-heading">Stock receipts</h2></div>
          <ReceiptHistory key={restoredRevision} receipts={stock.receipts ?? []} lots={stock.lots} />
        </section>
        <section className="panel" aria-labelledby="damage-history-heading">
          <div className="panel-header"><p className="kicker">05 / Records</p><h2 id="damage-history-heading">Damage write-offs</h2></div>
          <DamageHistory key={restoredRevision} writeOffs={stock.writeOffs ?? []} lots={stock.lots} />
        </section>
        <DailyMovementReport key={restoredRevision} receipts={stock.receipts ?? []} invoices={stock.invoices} writeOffs={stock.writeOffs ?? []} lots={stock.lots} />
        <footer>Synthetic data only. This demo stores records in this browser. No payments or tax calculations.</footer>
      </main>
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
