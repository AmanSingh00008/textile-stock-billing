import test from 'node:test';
import assert from 'node:assert/strict';
import { availableForLine, finalizeInvoice, initialStock, inr, lineSubtotal, parseQuantity, readStock, restoreStock, receiveStock, reviewDraft, saveStock } from './stock.js';

const line = (quantity, lotId = 'CT-2401') => ({ lotId, quantity });

test('accepts quantities to 3 places, and rejects malformed or nonpositive values', () => {
  assert.equal(parseQuantity('12.345'), 12345);
  assert.equal(parseQuantity(' 2.1 '), 2100);
  for (const bad of ['', '12.', '1.0001', '-1', '0.000', '1e2', '1,000']) assert.equal(parseQuantity(bad), null);
});

test('rounds half paise up and formats Indian currency', () => {
  assert.equal(lineSubtotal(1, 18500), 19);
  assert.equal(lineSubtotal(1250, 24550), 30688);
  assert.equal(inr(10002953), '₹1,00,029.53');
});

test('rejects empty, invalid and cumulatively oversold drafts', () => {
  assert.throws(() => reviewDraft(initialStock.lots, []), /at least one/);
  assert.throws(() => reviewDraft(initialStock.lots, [line(100, 'missing')]), /choose/);
  assert.throws(() => reviewDraft(initialStock.lots, [line(null)]), /positive/);
  assert.throws(() => reviewDraft(initialStock.lots, [line(100000), line(28000)]), /only 127.5 m/);
  assert.throws(() => reviewDraft(initialStock.lots, [line(1000, 'DN-2404')]), /only 0 m/);
  assert.throws(() => finalizeInvoice(initialStock, [line(1000)], ' ', 0), /reference/);
});

test('issues invoice, snapshots two unit types, and decrements the correct lots without mutation', () => {
  const stock = finalizeInvoice(initialStock, [line(2000), line(500), line(125, 'VS-2403')], ' Mill Demo ', 0);
  assert.equal(stock.invoices[0].id, 'TX-0001');
  assert.equal(stock.invoices[0].reference, 'Mill Demo');
  assert.equal(stock.invoices[0].total, 50250);
  assert.deepEqual(stock.invoices[0].lines.map(({ unit }) => unit), ['m', 'm', 'kg']);
  assert.equal(stock.lots[0].quantity, 125000);
  assert.equal(stock.lots[2].quantity, 43125);
  assert.equal(initialStock.lots[0].quantity, 127500);
  assert.equal(initialStock.invoices.length, 0);
  assert.equal(stock.nextInvoice, 2);
  assert.throws(() => finalizeInvoice(stock, [line(125001)], 'Next', 0), /only 125 m/);
});

test('persists finalized state with invoice counters and falls back on bad storage', () => {
  const data = new Map();
  const storage = { setItem: (k, v) => data.set(k, v), getItem: (k) => data.get(k) };
  const stock = finalizeInvoice(initialStock, [line(250)], 'Demo', 0);
  assert.equal(readStock(storage), initialStock);
  saveStock(storage, stock);
  assert.deepEqual(readStock(storage), stock);
  data.set('textile-stock-billing', '{"version":1}');
  assert.equal(readStock(storage), initialStock);
});

test('receives stock into an empty lot and keeps receipts through later invoices', () => {
  const billed = finalizeInvoice(initialStock, [line(1000)], 'Before receipt', 0);
  const received = receiveStock(billed, 'DN-2404', '1.125', 1);
  const again = receiveStock(received, 'DN-2404', '0.875', 2);
  assert.equal(again.lots[3].quantity, 2000);
  assert.equal(billed.lots[3].quantity, 0);
  assert.equal(again.invoices, billed.invoices);
  assert.deepEqual(again.receipts.map(({ quantity }) => quantity), [875, 1125]);
  const next = finalizeInvoice(again, [line(2000, 'DN-2404')], 'After receipt', 3);
  assert.equal(next.lots[3].quantity, 0);
  assert.equal(next.receipts, again.receipts);
});

test('rejects unknown lots and malformed receipts without updating stock', () => {
  assert.throws(() => receiveStock(initialStock, 'unknown', '1', 0), /Choose a lot/);
  for (const quantity of ['0', '-1', '2.1234']) {
    assert.throws(() => receiveStock(initialStock, 'CT-2401', quantity, 0), /positive receipt/);
  }
  assert.throws(() => receiveStock(initialStock, 'CT-2401', '1', 'bad'), /Invalid receipt date/);
  assert.equal(initialStock.receipts.length, 0);
});

test('restores older saved balances but quarantines damaged receipts', () => {
  const stored = (data) => ({ getItem: () => JSON.stringify({ version: 1, data }) });
  const { receipts, ...legacy } = finalizeInvoice(initialStock, [line(1000)], 'Legacy', 0);
  const restored = readStock(stored(legacy));
  assert.deepEqual(restored.receipts, []);
  assert.equal(restored.lots[0].quantity, 126500);
  assert.equal(restored.invoices[0].reference, 'Legacy');
  const received = receiveStock(restored, 'CT-2401', '0.5', 1);
  assert.deepEqual(readStock(stored(received)), received);
  const damaged = { ...received, receipts: [null, { lotId: 'CT-2401', quantity: 500, unit: 'm', receivedAt: 1e99 }, ...received.receipts] };
  assert.deepEqual(restoreStock(stored(damaged)), { stock: initialStock, canSave: false });
});

test('rejects unsafe integer paise at both line and invoice level', () => {
  const max = Number.MAX_SAFE_INTEGER;
  assert.equal(lineSubtotal(1000, max), max);
  assert.throws(() => lineSubtotal(1001, max), /line exceeds/);
  const lots = [{ ...initialStock.lots[0], quantity: 2000, rate: max }];
  assert.throws(() => reviewDraft(lots, [line(1000), line(1000)]), /invoice exceeds/);
});

test('rejects unreadable dates and exhausted invoice numbers before issuing', () => {
  assert.throws(() => finalizeInvoice(initialStock, [line(1000)], 'Demo', Infinity), /invoice date/);
  assert.throws(() => finalizeInvoice(initialStock, [line(1000)], 'Demo', 9e15), /invoice date/);
  for (const nextInvoice of [-1, 0, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => finalizeInvoice({ ...initialStock, nextInvoice }, [line(1000)], 'Demo', 0), /sequence/);
  }
  assert.throws(() => finalizeInvoice(initialStock, [line(1000)], 42, 0), /reference/);
  assert.equal(initialStock.invoices.length, 0);
});

test('draft availability excludes current line but accounts for other valid lines for the same lot', () => {
  const lot = {...initialStock.lots[0], quantity: 1000};
  assert.equal(availableForLine(lot,[line(100),line(250),line(125,'VS-2403'),line(null)],0),750);
  assert.equal(availableForLine(lot,[line(100),line(2000)],0),0);
  assert.equal(availableForLine(lot,[line(100)],0),1000);
  assert.equal(lot.quantity,1000);
});

test('restoration quarantines invalid lots, invoices, sequences, amounts and references without writing storage', () => {
  const valid = receiveStock(finalizeInvoice(initialStock, [line(1000)], 'Demo', 0), 'CT-2401', '0.5', 1);
  const stored = data => ({ getItem: () => JSON.stringify({version:1, data}), setItem:()=>assert.fail('Unexpected write during restore') });
  assert.deepEqual(restoreStock(stored(valid)), {stock:valid, canSave:true, raw:JSON.stringify({version:1,data:valid})});
  for (const update of [
    data=>{data.lots[0].quantity=-1;},
    data=>{data.lots[0].rate=1.01;},
    data=>{data.lots.push({...data.lots[0]});},
    data=>{data.invoices[0].issuedAt=9e15;},
    data=>{data.invoices[0].lines[0].subtotal++;},
    data=>{data.invoices[0].lines[0].lotId='UNKNOWN';},
    data=>{data.invoices[0].total++;},
    data=>{data.invoices.push({...data.invoices[0]});},
    data=>{data.nextInvoice=1;},
    data=>{data.receipts[0].unit='kg';}
  ]) {
    const damaged=structuredClone(valid); update(damaged);
    assert.deepEqual(restoreStock(stored(damaged)), {stock:initialStock, canSave:false});
  }
  assert.deepEqual(restoreStock({getItem:()=>null}), {stock:initialStock, canSave:true, raw:null});
  assert.deepEqual(restoreStock({getItem:()=>'{'}), {stock:initialStock, canSave:false});
});

import { persistStockIfUnchanged } from './stock.js';

test('guarded persistence preserves other tabs and advances the expected saved snapshot', () => {
  let raw = null;
  const storage = { getItem: () => raw, setItem: (key, value) => { raw = value; } };
  const initial = initialStock;
  const first = persistStockIfUnchanged(storage, null, initial);
  assert.equal(first.status, 'saved');
  assert.equal(first.raw, raw);
  const changed = receiveStock(initialStock, 'CT-2401', '1', 1000);
  const second = persistStockIfUnchanged(storage, first.raw, changed);
  assert.equal(second.status, 'saved');
  assert.notEqual(second.raw, first.raw);
  assert.deepEqual(persistStockIfUnchanged(storage, first.raw, initial), { status: 'conflict' });
  assert.equal(raw, second.raw);
  raw = null; // Another tab reset the demo.
  assert.deepEqual(persistStockIfUnchanged(storage, second.raw, changed), { status: 'conflict' });
  assert.equal(raw, null);
  assert.deepEqual(persistStockIfUnchanged({getItem:()=>null,setItem:()=>{throw Error('quota')}}, null, initial), {status:'unavailable'});
});

import { makeStockBackup, parseStockBackup } from './stock.js';
test('portable stock backup round-trips receipts, issued bills and exact stock balances', () => {
  const received = receiveStock(initialStock, 'DN-2404', '2.25', 0);
  const issued = finalizeInvoice(received, [{lotId:'DN-2404',quantity:125}], 'Demo', 1);
  assert.deepEqual(parseStockBackup(makeStockBackup(issued)), issued);
});
test('portable backup rejects unrecognized files, tampered totals and oversized input', () => {
  const issued = finalizeInvoice(initialStock,[{lotId:'CT-2401',quantity:125}],'Demo',0);
  const broken = JSON.parse(makeStockBackup(issued));
  broken.data.invoices[0].total++;
  assert.throws(() => parseStockBackup(JSON.stringify(broken)), /invalid stock/);
  assert.throws(() => parseStockBackup('{"version":1,"data":{}}'), /supported/);
  assert.throws(() => parseStockBackup('{'), /JSON/);
  assert.throws(() => parseStockBackup('é'.repeat(500001)), /1 MB/);
});

import { parseStockThreshold } from './stock.js';
test('low-stock threshold accepts all valid decimal spellings of zero without changing receipt validation', () => {
  for (const value of ['0','000',' 0.00 ','000000.000']) {
    assert.equal(parseStockThreshold(value), 0);
    assert.equal(parseQuantity(value), null);
  }
  assert.equal(parseStockThreshold('0.001'),1);
  assert.equal(parseStockThreshold('12.5'),12500);
  for (const value of ['', '0.', '0.0000','-0','1e0','0000000',0]) assert.equal(parseStockThreshold(value),null);
});

import { hasUnsavedStockWork, warnBeforeLeaving } from './stock.js';
test('unsaved warning covers drafts and changed finalized records but clears after a save', () => {
  const blank = [{lotId:'',raw:''}];
  assert.equal(hasUnsavedStockWork(initialStock, initialStock, '', blank), false);
  assert.equal(hasUnsavedStockWork(initialStock, initialStock, 'Order A', blank), true);
  assert.equal(hasUnsavedStockWork(initialStock, initialStock, '', [{lotId:'CT-2401', raw:''}]), true);
  assert.equal(hasUnsavedStockWork(initialStock, initialStock, '', [{lotId:'', raw:'1.2'}]), true);
  const received = receiveStock(initialStock, 'CT-2401', '1', 0);
  assert.equal(hasUnsavedStockWork(received, initialStock, '', blank), true);
  assert.equal(hasUnsavedStockWork(received, received, '', blank), false);
});
test('beforeunload warning can be installed and removed without duplicating listeners', () => {
  const listeners = new Map();
  const target = {
    addEventListener: (name, listener) => listeners.set(name, listener),
    removeEventListener: (name, listener) => {
      assert.equal(listeners.get(name), listener);
      listeners.delete(name);
    },
  };
  const remove = warnBeforeLeaving(target);
  const event = {preventDefault() { this.defaultPrevented = true; }};
  listeners.get('beforeunload')(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.returnValue, true);
  remove();
  assert.equal(listeners.size, 0);
});


test('unsaved receipt quantity triggers leave warning until cleared after receipt or reset', () => {
  const blank = [{lotId:'',raw:''}];
  assert.equal(hasUnsavedStockWork(initialStock, initialStock, '', blank, '2.5'), true);
  assert.equal(hasUnsavedStockWork(initialStock, initialStock, '', blank, '0.'), true);
  assert.equal(hasUnsavedStockWork(initialStock, initialStock, '', blank, ''), false);
});


import { addStockLot, emptyLotForm, parseUnitRate } from './stock.js';
test('registering a lot starts at zero and works through receipt, billing and restore', () => {
  const created = addStockLot(initialStock, {id:' dm-2000 ',name:' Denim ',shade:'Blue',unit:'m',rawRate:'12.35'});
  assert.deepEqual(created.lots.at(-1), {id:'DM-2000',name:'Denim',shade:'Blue',unit:'m',quantity:0,rate:1235});
  assert.equal(initialStock.lots.length, 4);
  assert.throws(() => finalizeInvoice(created,[{lotId:'DM-2000',quantity:1}],'Demo',0), /only/);
  const received = receiveStock(created,'DM-2000','2.5',1);
  const issued = finalizeInvoice(received,[{lotId:'DM-2000',quantity:1000}],'New lot sale',2);
  assert.equal(issued.lots.at(-1).quantity, 1500);
  assert.equal(issued.invoices[0].total,1235);
  assert.deepEqual(parseStockBackup(makeStockBackup(issued)), issued);
});
test('lot registration rejects ambiguous identifiers and invalid rates without mutation', () => {
  const form = {id:'dm-2000',name:'Denim',shade:'Blue',unit:'m',rawRate:'12.35'};
  for (const invalid of [
    {id:'ct-2401'}, {id:'  CT-2401 '}, {id:'BAD / 1'}, {id:'--'}, {id:'X'.repeat(25)},
    {name:' '}, {shade:' '}, {name:'x'.repeat(61)}, {shade:'x'.repeat(41)}, {unit:'L'},
    {rawRate:'0'}, {rawRate:'1.999'}, {rawRate:'1e2'}, {rawRate:'-1'}, {rawRate:123},
  ]) assert.throws(() => addStockLot(initialStock,{...form,...invalid}));
  assert.equal(initialStock.lots.length,4);
  assert.equal(parseUnitRate('0.01'),1);
  assert.equal(parseUnitRate('12.3'),1230);
});
test('new lot drafts trigger an unload warning until registered or cleared', () => {
  const blank = [{lotId:'',raw:''}];
  assert.equal(hasUnsavedStockWork(initialStock, initialStock, '', blank, '', emptyLotForm), false);
  for (const patch of [{id:'A'},{name:'Fabric'},{shade:'Blue'},{unit:'kg'},{rawRate:'1.2'}]) {
    assert.equal(hasUnsavedStockWork(initialStock, initialStock, '', blank, '', {...emptyLotForm,...patch}), true);
  }
});

import {changeLotRate, emptyRateForm} from './stock.js';
test('rate changes reprice future bills, never historical invoice lines or quantity', () => {
  const original = finalizeInvoice(initialStock,[{lotId:'CT-2401',quantity:1000}],'Old rate',0);
  const updated = changeLotRate(original,'CT-2401','199.95');
  assert.equal(updated.lots[0].rate,19995);
  assert.equal(updated.lots[0].quantity,original.lots[0].quantity);
  assert.equal(updated.invoices,original.invoices);
  assert.equal(updated.invoices[0].lines[0].rate,18500);
  assert.equal(updated.invoices[0].total,18500);
  assert.equal(original.lots[0].rate,18500);
  const next = finalizeInvoice(updated,[{lotId:'CT-2401',quantity:1500}],'New rate',1);
  assert.equal(next.invoices[0].total,29993);
  assert.equal(next.invoices[1].total,18500);
  assert.deepEqual(parseStockBackup(makeStockBackup(next)),next);
  assert.equal(changeLotRate(updated,'CT-2401','199.95'),updated);
});
test('rate change rejects an unknown lot and invalid or unrepresentable price', () => {
  assert.throws(()=>changeLotRate(initialStock,'NOT-HERE','1.00'),/existing lot/);
  for(const rate of ['0','-1','1e2','12.345','',100,'99999999']) {
    assert.throws(()=>changeLotRate(initialStock,'CT-2401',rate),/positive INR rate/);
  }
  assert.equal(hasUnsavedStockWork(initialStock,initialStock,'',[{lotId:'',raw:''}],'',emptyLotForm,{lotId:'CT-2401',rawRate:'12.3'}),true);
  assert.equal(hasUnsavedStockWork(initialStock,initialStock,'',[{lotId:'',raw:''}],'',emptyLotForm,emptyRateForm),false);
});

import { writeOffStock, emptyWriteOffForm } from './stock.js';
test('damage write-offs deduct exact quantities without creating bills or receipts',()=>{
  const form={lotId:'CT-2401',raw:'0.125',reason:' Damaged edge '};
  const written=writeOffStock(initialStock,form,1000);
  assert.equal(written.lots[0].quantity,127375);
  assert.deepEqual(written.writeOffs,[{lotId:'CT-2401',unit:'m',quantity:125,reason:'Damaged edge',at:1000}]);
  assert.equal(written.invoices,initialStock.invoices);
  assert.equal(written.receipts,initialStock.receipts);
  assert.equal(initialStock.lots[0].quantity,127500);
  assert.deepEqual(parseStockBackup(makeStockBackup(written)),written);
  const {writeOffs,...legacy}=written;
  assert.equal(parseStockBackup(JSON.stringify({format:'textile-stock-billing',version:1,data:legacy})).writeOffs.length,0);
  assert.equal(finalizeInvoice(written,[line(127375)],'Remaining stock',2000).lots[0].quantity,0);
});
test('damage rejects invalid inputs and malformed historical records',()=>{
 const form={lotId:'CT-2401',raw:'1.25',reason:'Torn fabric'};
 for(const patch of [{lotId:'nope'},{raw:'127.501'},{raw:'0'},{raw:'0.0001'},{reason:'bad'},{reason:' '.repeat(5)},{reason:'x'.repeat(121)}]){
   assert.throws(()=>writeOffStock(initialStock,{...form,...patch},0));
 }
 assert.throws(()=>writeOffStock(initialStock,form,Infinity));
 assert.throws(()=>writeOffStock(initialStock,form,0.5));
 const written=writeOffStock(initialStock,form,0);
 for(const patch of [{unit:'kg'},{lotId:'nope'},{quantity:-1},{at:'0'},{reason:'bad'}]){
   const data={...written,writeOffs:[{...written.writeOffs[0],...patch}]};
   assert.throws(()=>parseStockBackup(JSON.stringify({format:'textile-stock-billing',version:1,data})),/invalid stock/);
 }
});
test('damage draft warns before unload only while unfinished',()=>{
 const blank=[{lotId:'',raw:''}];
 for(const patch of [{lotId:'CT-2401'},{raw:'1'},{reason:'Torn edge'}]){
   assert.equal(hasUnsavedStockWork(initialStock,initialStock,'',blank,'',emptyLotForm,emptyRateForm,{...emptyWriteOffForm,...patch}),true);
 }
 assert.equal(hasUnsavedStockWork(initialStock,initialStock,'',blank,'',emptyLotForm,emptyRateForm,emptyWriteOffForm),false);
});

test('stock writes and backup dates stay representable by UTC calendar controls', () => {
  const invalid = [0.5, -0.5, Date.UTC(10000, 0, 1), -62135596800001];
  for (const at of invalid) {
    assert.throws(() => finalizeInvoice(initialStock, [line(1000)], 'Date', at), /invoice date/);
    assert.throws(() => receiveStock(initialStock, 'CT-2401', '1', at), /receipt date/);
    assert.throws(() => writeOffStock(initialStock, {lotId:'CT-2401',raw:'1',reason:'Damaged weave'}, at), /write-off date/);
    for (const field of ['issuedAt','receivedAt','at']) {
      const issued = finalizeInvoice(initialStock,[line(1000)],'Date',0);
      const received = receiveStock(issued,'CT-2401','1',0);
      const stock = writeOffStock(received,{lotId:'CT-2401',raw:'1',reason:'Damaged weave'},0);
      const fieldMap = {issuedAt:'invoices',receivedAt:'receipts',at:'writeOffs'};
      stock[fieldMap[field]][0][field] = at;
      assert.throws(() => parseStockBackup(JSON.stringify({format:'textile-stock-billing',version:1,data:stock})), /invalid stock/);
    }
  }
  for (const at of [-62135596800000,253402300799999]) {
    const received = receiveStock(initialStock,'CT-2401','1',at);
    assert.equal(parseStockBackup(makeStockBackup(received)).receipts[0].receivedAt,at);
    assert.equal(finalizeInvoice(received,[line(1000)],'Date',at).invoices[0].issuedAt,at);
  }
});


test('signed quantity formatting keeps the sign on sub-unit and fractional net movement', async () => {
  const {units} = await import('./stock.js');
  assert.equal(units(-125n),'-0.125');
  assert.equal(units(-1001n),'-1.001');
  assert.equal(units(-2000n),'-2');
  assert.equal(units(2001n),'2.001');
  assert.equal(units(0n),'0');
});
