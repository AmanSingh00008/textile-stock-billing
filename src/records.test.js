import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialStock, finalizeInvoice, receiveStock } from './stock.js';
import * as records from './records.js';

test('stock query matches words across material, shade and lot ID', () => {
  assert.deepEqual(records.searchLots(initialStock.lots, '  indigo CT-24  ').map(lot => lot.id), ['CT-2401']);
  assert.deepEqual(records.searchLots(initialStock.lots, 'indigo denim'), []);
  assert.deepEqual(records.searchLots(initialStock.lots, ''), initialStock.lots);
});

test('invoice query matches reference, invoice number and billed lot', () => {
  const stock = finalizeInvoice(initialStock, [{ lotId: 'CT-2401', quantity: 1000 }], 'Mill Order', 0);
  assert.equal(records.searchInvoices(stock.invoices, 'mill ct-2401').length, 1);
  assert.equal(records.searchInvoices(stock.invoices, 'tx-0001').length, 1);
  assert.equal(records.searchInvoices(stock.invoices, 'denim').length, 0);
});

test('receipt lot filter keeps history order and uses exact lot IDs', () => {
  const first = receiveStock(initialStock, 'CT-2401', '1', 0);
  const stock = receiveStock(first, 'VS-2403', '0.125', 1);
  assert.deepEqual(records.filterReceipts(stock.receipts, '').map(r => r.lotId), ['VS-2403', 'CT-2401']);
  assert.equal(records.filterReceipts(stock.receipts, 'VS-2403')[0].quantity, 125);
  assert.deepEqual(records.filterReceipts(stock.receipts, 'VS-24'), []);
});

test('invoice subtotal keeps exact paise beyond the safe integer range', () => {
  assert.equal(records.invoiceTotal([]), 0n);
  assert.equal(records.invoiceTotal([{ total: Number.MAX_SAFE_INTEGER }, { total: 2 }]), 9007199254740993n);
});

test('the out-of-stock view updates when a lot receives material', () => {
  const empty = records.prioritizeLots(initialStock.lots, true);
  assert.deepEqual(empty.map(lot => lot.id), ['DN-2404']);
  assert.deepEqual(records.prioritizeLots(initialStock.lots, false), initialStock.lots);
  const stocked = receiveStock(initialStock, 'DN-2404', '1.25', 0);
  assert.deepEqual(records.prioritizeLots(stocked.lots, true), []);
});

test('unit filter keeps metre and kilogram stock separate', () => {
  assert.deepEqual(records.filterUnit(initialStock.lots, 'kg').map(lot => lot.id), ['VS-2403']);
  assert.equal(records.filterUnit(initialStock.lots, 'm').length, 3);
  assert.deepEqual(records.filterUnit(initialStock.lots, ''), initialStock.lots);
});
test('visible stock totals do not mix measurement units', () => {
  assert.deepEqual(records.stockByUnit(initialStock.lots), {m: 211000n, kg: 43250n});
  assert.deepEqual(records.stockByUnit([]), {m: 0n, kg: 0n});
});
test('invoice dates use inclusive UTC boundaries', () => {
  const entries = [{issuedAt:Date.parse('2026-12-21T23:59:59Z')},{issuedAt:Date.parse('2026-12-22T23:59:59Z')},{issuedAt:Date.parse('2026-12-23T00:00:00Z')}];
  assert.deepEqual(records.filterByDate(entries,'issuedAt','2026-12-22','2026-12-22'),[entries[1]]);
  assert.deepEqual(records.filterByDate(entries,'issuedAt','','2026-12-22'),entries.slice(0,2));
});
test('receipt date filtering combines with the selected lot', () => {
  const entries = [{lotId:'A',receivedAt:0},{lotId:'B',receivedAt:0},{lotId:'A',receivedAt:86400000}];
  assert.deepEqual(records.filterByDate(records.filterReceipts(entries,'A'),'receivedAt','1970-01-02',''),[entries[2]]);
});
test('inventory sort puts empty lots first without mutating records', () => {
  assert.equal(records.sortLots(initialStock.lots,'stock')[0].id,'DN-2404');
  assert.equal(records.sortLots(initialStock.lots,'name')[0].id,'CT-2401');
  assert.equal(initialStock.lots[0].id,'CT-2401');
});
test('receipt summary preserves fractional metres and kilograms separately', () => {
  assert.deepEqual(records.receiptTotals([{unit:'m',quantity:1125},{unit:'kg',quantity:125},{unit:'m',quantity:875}]),{m:2000n,kg:125n});
});
test('invoice CSV exports exact amounts and protects formula-looking reference', () => {
  const stock = finalizeInvoice(initialStock.lots ? initialStock : {}, [{lotId:'CT-2401',quantity:125}], '=1+1', 0);
  const csv = records.invoiceCsv(stock.invoices);
  assert.match(csv, /"'=1\+1"/);
  assert.match(csv, /"125","18500","2313"/);
  assert.equal(csv.split('\r\n').length,3);
});
test('receipt CSV preserves exact quantities and escapes identifiers', () => {
  const csv=records.receiptCsv([{lotId:'=LOT',unit:'kg',quantity:125,receivedAt:0}]);
  assert.match(csv, /"'=LOT","kg","125","1970-01-01T00:00:00.000Z"/);
});
test('invoice search can combine words from different billed lines', () => {
  const issued = finalizeInvoice(initialStock, [{lotId:'CT-2401',quantity:1000},{lotId:'VS-2403',quantity:1000}], 'Demo', 0);
  assert.equal(records.searchInvoices(issued.invoices,'indigo yarn').length,1);
  assert.equal(records.searchInvoices(issued.invoices,'indigo nonexistent').length,0);
});

test('CSV neutralizes fullwidth formula operators without changing original text', () => {
  for (const value of ['＝SUM(1,2)','＋42','＠cmd','－42']) assert.ok(records.csvCell(value).startsWith('"\''));
  assert.equal(records.csvCell('material ＋ blend'),'"material ＋ blend"');
});

test('invalid timestamps are excluded without crashing record filters', () => {
  const rows = [{at:0},{at:NaN},{at:9e15},{at:null}];
  assert.deepEqual(records.filterByDate(rows,'at','',''),[{at:0}]);
});

test('search normalizes equivalent Unicode and width forms',()=>{assert.equal(records.matchesSearch('ｌｏｔ café',['LOT','cafe\u0301']),true);assert.equal(records.matchesSearch('other',['LOT']),false)});

test('stock valuation rounds each lot to paise without floating point or mixing units',()=>{assert.equal(records.stockValue([{quantity:1,rate:18500},{quantity:1250,rate:24550}]),30707n);assert.equal(records.stockValue([]),0n)});

test('stock CSV preserves units, zero balances and escapes fields',()=>{const result=records.stockCsv([{id:'LOT',name:'=formula',shade:'Blue, white',unit:'m',quantity:0,rate:125}]);assert.ok(result.includes('"LOT","\'=formula","Blue, white","m","0","125"'));});

test('record dates sort in either direction without changing history',()=>{const rows=[{at:2},{at:1},{at:3}];assert.deepEqual(records.sortByRecordDate(rows,'at',true).map(r=>r.at),[1,2,3]);assert.deepEqual(records.sortByRecordDate(rows,'at').map(r=>r.at),[3,2,1]);assert.equal(rows[0].at,2)});

test('billed quantity totals retain units and account for repeated lines',()=>{assert.deepEqual(records.billedQuantities([{lines:[{unit:'m',quantity:5},{unit:'kg',quantity:7},{unit:'m',quantity:3}]}]),{m:8n,kg:7n});assert.deepEqual(records.billedQuantities([]),{m:0n,kg:0n});});

test('lot movement totals aggregate repeated invoice lines and disregard other lots',()=> {
 const billed=finalizeInvoice(initialStock,[{lotId:'CT-2401',quantity:500},{lotId:'CT-2401',quantity:250},{lotId:'VS-2403',quantity:1000}],'movement',0);
 const stock=receiveStock(billed,'CT-2401','2.125',1);
 assert.deepEqual(records.stockMovementForLot('CT-2401',stock.receipts,stock.invoices),{received:2125n,billed:750n});
 assert.deepEqual(records.stockMovementForLot('DN-2404',stock.receipts,stock.invoices),{received:0n,billed:0n});
});

test('low stock threshold compares only the selected unit and includes the boundary',()=> {
 assert.deepEqual(records.filterBelowQuantity(initialStock.lots,'m',83500).map(l=>l.id),['LN-2402','DN-2404']);
 assert.deepEqual(records.filterBelowQuantity(initialStock.lots,'kg',43249),[]);
 assert.equal(records.filterBelowQuantity(initialStock.lots,'',1000),initialStock.lots);
});

test('sorts inventory by exact stock value regardless of quantity unit with stable ID ties', () => {
  const lots = [{id:'B',quantity:2,rate:500,unit:'m'},{id:'A',quantity:1,rate:1000,unit:'kg'},{id:'Z',quantity:Number.MAX_SAFE_INTEGER,rate:1000,unit:'kg'}];
  assert.deepEqual(records.sortLots(lots,'value').map(lot=>lot.id),['Z','A','B']);
  assert.equal(lots[0].id,'B');
});

test('editing either date bound clears only the conflicting opposite bound', () => {
  assert.deepEqual(records.updateDateRange('2026-12-04','2026-12-06','from','2026-12-07'),['2026-12-07','']);
  assert.deepEqual(records.updateDateRange('2026-12-04','2026-12-06','to','2026-12-03'),['','2026-12-03']);
  assert.deepEqual(records.updateDateRange('2026-12-04','2026-12-06','to','2026-12-04'),['2026-12-04','2026-12-04']);
  assert.deepEqual(records.updateDateRange('2026-12-04','2026-12-06','from',''),['','2026-12-06']);
});

test('visible record timestamp uses the same UTC day as inclusive filters and CSV', () => {
  const timestamp = Date.parse('2026-12-26T01:15:30+05:30');
  assert.equal(records.formatRecordUtc(timestamp), '2026-12-25 19:45:30 UTC');
  const row = {lotId:'CT-2401',receivedAt:timestamp,unit:'m',quantity:125};
  assert.deepEqual(records.filterByDate([row],'receivedAt','2026-12-25','2026-12-25'),[row]);
  assert.match(records.receiptCsv([row]), /2026-12-25T19:45:30.000Z/);
});


test('visible stock export matches exact per-lot movement and valuation on screen',()=> {
 const invoiced=finalizeInvoice(initialStock,[{lotId:'CT-2401',quantity:500},{lotId:'CT-2401',quantity:250},{lotId:'VS-2403',quantity:1000}],'movement',0);
 const stock=receiveStock(invoiced,'CT-2401','2.125',1);
 const lot=stock.lots[0];
 const csv=records.stockCsv([lot],stock.receipts,stock.invoices);
 assert.match(csv,/"Received \(thousandths\)","Billed \(thousandths\)","Stock value \(paise\)"/);
 assert.equal(csv.split('\r\n')[1],['CT-2401','Cotton Twill','Indigo','m',128875,18500,2125,750,2384188,0].map(records.csvCell).join(','));
 assert.doesNotMatch(csv,/VS-2403/);
 // Use integer arithmetic even when movements exceed safe-number summation.
 const exact=records.stockCsv([lot],[{lotId:lot.id,quantity:Number.MAX_SAFE_INTEGER},{lotId:lot.id,quantity:2}],[]);
 assert.ok(exact.includes('"9007199254740993"'));
});

test('movement index aggregates each receipt and repeated invoice line once in exact units', () => {
  const huge = Number.MAX_SAFE_INTEGER;
  const index = records.stockMovementIndex([{lotId:'A',quantity:huge},{lotId:'A',quantity:1},{lotId:'B',quantity:5}], [{lines:[{lotId:'A',quantity:3},{lotId:'A',quantity:4},{lotId:'C',quantity:1}]}]);
  assert.deepEqual(index.get('A'), {received: BigInt(huge)+1n, billed:7n});
  assert.deepEqual(index.get('B'), {received:5n,billed:0n});
  assert.deepEqual(index.get('C'), {received:0n,billed:1n});
  assert.deepEqual(records.stockMovementForLot('D', [], []), {received:0n,billed:0n});
});

test('receipt search matches lot metadata and composes with exact lot and UTC date filters', () => {
  const receipts = [{lotId:'CT-2401',quantity:20,receivedAt:0},{lotId:'LN-2402',quantity:30,receivedAt:86400000},{lotId:'CT-2401',quantity:40,receivedAt:86400000}];
  const matching = records.searchReceipts(receipts, initialStock.lots, 'cotton ＩＮＤＩＧＯ');
  assert.deepEqual(matching,[receipts[0],receipts[2]]);
  assert.deepEqual(records.filterReceipts(matching,'LN-2402'),[]);
  assert.deepEqual(records.filterByDate(matching,'receivedAt','1970-01-02','1970-01-02'),[receipts[2]]);
});

import { invoiceSummaryCsv } from './records.js';
test('invoice summary reports one row per invoice with separate units and exact total', () => {
  const invoice = { id:'TX-0001', reference:'＝FORMULA', issuedAt:0, total:12345,
    lines:[{unit:'m',quantity:250},{unit:'kg',quantity:125},{unit:'m',quantity:750}] };
  const csv=invoiceSummaryCsv([invoice,{...invoice,id:'TX-0002',total:1,lines:[{unit:'kg',quantity:5}]}]);
  const rows=csv.trimEnd().split('\r\n');
  assert.equal(rows.length,3);
  assert.equal(rows[1],'"TX-0001","\'＝FORMULA","1970-01-01T00:00:00.000Z","3","1000","125","12345"');
  assert.equal(rows[2],'"TX-0002","\'＝FORMULA","1970-01-01T00:00:00.000Z","1","0","5","1"');
  assert.equal(invoiceSummaryCsv([]).trimEnd().split('\r\n').length,1);
});

test('record-level invoice download names the selected invoice and includes only its exact lines', () => {
  const first = finalizeInvoice(initialStock, [{lotId:'CT-2401',quantity:125}], 'First', 1);
  const both = finalizeInvoice(first,[{lotId:'VS-2403',quantity:250},{lotId:'CT-2401',quantity:500}], 'Second', 2);
  const download = records.invoiceDownload(both.invoices[0]);
  assert.equal(download.name,'demo-TX-0002.csv');
  assert.equal(download.csv,records.invoiceCsv([both.invoices[0]]));
  assert.doesNotMatch(download.csv,/TX-0001|First/);
  assert.match(download.csv,/"250","32000","8000"/);
  assert.match(download.csv,/"500","18500","9250"/);
  assert.equal(download.csv.split('\r\n').length,4);
});


test('per-lot movement ledger combines receipts and billed lines chronologically for reconciliation', () => {
  const receiptA = {lotId:'CT-2401',unit:'m',quantity:500,receivedAt:1000};
  const receiptB = {lotId:'CT-2401',unit:'m',quantity:1500,receivedAt:3000};
  const elsewhere = {lotId:'LN-2402',unit:'m',quantity:2000,receivedAt:0};
  const invoice = {id:'TX-0001',issuedAt:2000,lines:[{lotId:'CT-2401',unit:'m',quantity:250},{lotId:'LN-2402',unit:'m',quantity:1000},{lotId:'CT-2401',unit:'m',quantity:100}]};
  const rows=records.lotMovementRows('CT-2401',[receiptB,elsewhere,receiptA],[invoice]);
  assert.deepEqual(rows.map(({at,type,reference,quantity})=>[at,type,reference,quantity]),[[1000,'Receipt','',500],[2000,'Billed','TX-0001',250],[2000,'Billed','TX-0001',100],[3000,'Receipt','',1500]]);
  const csv=records.lotMovementCsv('CT-2401',[receiptB,elsewhere,receiptA],[invoice]);
  assert.match(csv,/"CT-2401","1970-01-01T00:00:02.000Z","Billed","TX-0001","m","250"/);
  assert.doesNotMatch(csv,/LN-2402/);
  assert.equal(csv.trimEnd().split('\r\n').length,5);
  assert.deepEqual(records.lotMovementRows('empty',[],[]),[]);
  assert.equal(records.lotMovementCsv('empty',[],[]).trimEnd().split('\r\n').length,1);
});

test('stock and movement CSV include separate formula-safe damage quantities and reasons',()=>{
 const damage=[{lotId:'CT-2401',unit:'m',quantity:125,reason:'=Damage',at:1000},{lotId:'VS-2403',unit:'kg',quantity:250,reason:'Torn',at:0}];
 const invoice={id:'TX-0001',issuedAt:2000,lines:[{lotId:'CT-2401',unit:'m',quantity:100}]};
 const csv=records.lotMovementCsv('CT-2401',[],[invoice],damage);
 assert.match(csv,/"Damage write-off","","m","125","'=Damage"/);
 assert.doesNotMatch(csv,/VS-2403/);
 assert.deepEqual(records.lotMovementRows('CT-2401',[],[invoice],damage).map(row=>row.type),['Damage write-off','Billed']);
 assert.equal(records.writeOffIndex(damage).get('VS-2403'),250n);
 const stock=records.stockCsv([initialStock.lots[0]],[],[invoice],damage);
 assert.match(stock,/"Damage write-offs \(thousandths\)"/);
 assert.match(stock.trimEnd(),/,"125"$/);
});

test('damage reporting combines Unicode query, lot, UTC date and quantity filters',()=>{
 const rows=[
   {lotId:'CT-2401',unit:'m',quantity:125,reason:'Torn edge',at:Date.parse('2026-12-25T23:59:59Z')},
   {lotId:'CT-2401',unit:'m',quantity:375,reason:'Torn edge',at:Date.parse('2026-12-26T00:00:00Z')},
   {lotId:'VS-2403',unit:'kg',quantity:150,reason:'Torn label',at:Date.parse('2026-12-25T23:59:59Z')},
 ];
 const visible=records.filterDamageWriteOffs(rows,initialStock.lots,{query:'ＣＯＴＴＯＮ torn',lotId:'CT-2401',from:'2026-12-25',to:'2026-12-25'});
 assert.deepEqual(visible,[rows[0]]);
 assert.deepEqual(records.receiptTotals(visible),{m:125n,kg:0n});
 assert.deepEqual(records.receiptTotals(rows),{m:500n,kg:150n});
 assert.equal(records.filterDamageWriteOffs(rows,initialStock.lots,{query:'torn'}).length,3);
 const csv=records.damageWriteOffCsv(visible);
 assert.match(csv,/"CT-2401","m","125","2026-12-25T23:59:59.000Z","Torn edge"/);
 assert.doesNotMatch(csv,/VS-2403|375/);
 assert.match(records.damageWriteOffCsv([{...rows[0],reason:'＝SUM(A1)'}]),/"'＝SUM\(A1\)"/);
 assert.equal(records.damageWriteOffCsv([]).trimEnd().split('\r\n').length,1);
});

test('daily movement aggregates same-day receipts, invoice lines and damage without mixing units', () => {
  const first = Date.parse('2026-12-29T00:00:00Z'), last = Date.parse('2026-12-29T23:59:59.999Z');
  const receipts = [{receivedAt:first,unit:'m',quantity:1000},{receivedAt:last,unit:'m',quantity:250},
    {receivedAt:first-1,unit:'m',quantity:400},{receivedAt:first,unit:'kg',quantity:500}];
  const invoices = [{issuedAt:last,lines:[{unit:'m',quantity:120},{unit:'m',quantity:30},{unit:'kg',quantity:90}]}];
  const damage = [{at:first,unit:'m',quantity:50},{at:first,unit:'kg',quantity:25}];
  const snapshot = structuredClone({receipts,invoices,damage});
  const rows = records.dailyMovementSummary(receipts,invoices,damage,'2026-12-29','2026-12-29');
  assert.deepEqual(rows,[{day:'2026-12-29',unit:'kg',received:500n,billed:90n,damaged:25n},
    {day:'2026-12-29',unit:'m',received:1250n,billed:150n,damaged:50n}]);
  assert.equal(records.dailyMovementSummary(receipts,invoices,damage).at(-1).day,'2026-12-28');
  assert.deepEqual({receipts,invoices,damage},snapshot);
  assert.deepEqual(records.dailyMovementSummary(receipts,invoices,damage,'2026-12-30'),[]);
  assert.equal(records.dailyMovementCsv(rows).split('\r\n')[2],'"2026-12-29","m","1250","150","50","All lots","1050"');
});

test('daily report keeps enormous aggregate quantities exact and includes damage-only days', () => {
  const at = Date.parse('2026-12-29T10:00:00Z');
  const rows = records.dailyMovementSummary([],[],[{at,unit:'m',quantity:Number.MAX_SAFE_INTEGER},{at,unit:'m',quantity:2}]);
  assert.deepEqual(rows,[{day:'2026-12-29',unit:'m',received:0n,billed:0n,damaged:9007199254740993n}]);
  assert.match(records.dailyMovementCsv(rows),/"9007199254740993"/);
  assert.equal(records.dailyMovementCsv([]).split('\r\n').filter(Boolean).length,1);
});

test('daily movements can be restricted to an exact lot including mixed invoice lines', () => {
  const at = Date.parse('2026-12-29T12:00:00Z');
  const receipts = [{lotId:'CT-2401',receivedAt:at,unit:'m',quantity:1500},{lotId:'CT-24010',receivedAt:at,unit:'m',quantity:200}];
  const invoices = [{issuedAt:at,lines:[{lotId:'CT-2401',unit:'m',quantity:250},{lotId:'CT-24010',unit:'m',quantity:999}]}];
  const damage = [{lotId:'CT-2401',at,unit:'m',quantity:125},{lotId:'CT-24010',at,unit:'m',quantity:20}];
  const rows = records.dailyMovementSummary(receipts,invoices,damage,'2026-12-29','2026-12-29','CT-2401');
  assert.deepEqual(rows,[{day:'2026-12-29',unit:'m',received:1500n,billed:250n,damaged:125n}]);
  assert.deepEqual(records.dailyMovementSummary(receipts,invoices,damage,'2026-12-30','','CT-2401'),[]);
  assert.deepEqual(records.dailyMovementSummary(receipts,invoices,damage,'','','CT-240'),[]);
  assert.match(records.dailyMovementCsv(rows,'CT-2401'), /"2026-12-29","m","1500","250","125","CT-2401"/);
  assert.match(records.dailyMovementCsv(rows), /"2026-12-29","m","1500","250","125","All lots"/);
});


test('recorded net movement stays signed and exact in the report CSV', () => {
  const at = Date.parse('2026-12-30T12:00:00Z');
  const rows = records.dailyMovementSummary(
    [{receivedAt:at,unit:'m',quantity:1000}],
    [{issuedAt:at,lines:[{unit:'m',quantity:750}]}],
    [{at,unit:'m',quantity:375},{at,unit:'kg',quantity:Number.MAX_SAFE_INTEGER}]
  );
  assert.deepEqual(rows.map(records.netMovement),[-9007199254740991n,-125n]);
  assert.match(records.dailyMovementCsv(rows),/"All lots","-125"/);
  assert.match(records.dailyMovementCsv(rows),/"All lots","-9007199254740991"/);
  assert.equal(records.netMovement({received:375n,billed:250n,damaged:125n}),0n);
});


test('exact billed-lot filter preserves whole invoices while selected-lot subtotals reconcile', () => {
  const both = finalizeInvoice(initialStock, [{lotId:'CT-2401',quantity:2500},{lotId:'VS-2403',quantity:125}], 'Mixed invoice', 0);
  const next = finalizeInvoice(both, [{lotId:'LN-2402',quantity:1000}], 'Unrelated invoice', 86400000);
  const invoices = next.invoices;
  const selected = records.filterInvoicesByLot(invoices,'CT-2401');
  assert.deepEqual(selected,[both.invoices[0]]);
  assert.equal(selected[0].lines.length,2);
  assert.equal(records.invoiceTotal(selected),50250n);
  assert.deepEqual(records.invoiceLotTotals(selected,'CT-2401'),{m:2500n,kg:0n,subtotal:46250n});
  assert.deepEqual(records.invoiceLotTotals(selected,'VS-2403'),{m:0n,kg:125n,subtotal:4000n});
  assert.match(records.invoiceCsv(selected),/"VS-2403"/);
  assert.deepEqual(records.filterInvoicesByLot(invoices,'CT-24'),[]);
  assert.deepEqual(records.filterInvoicesByLot(invoices,''),invoices);
  assert.deepEqual(records.invoiceLotTotals([], 'CT-2401'),{m:0n,kg:0n,subtotal:0n});
});

test('billed-lot totals combine with query and UTC date filters without changing input order', () => {
  const a = finalizeInvoice(initialStock,[{lotId:'CT-2401',quantity:1000}],'Day one',0);
  const b = finalizeInvoice(a,[{lotId:'CT-2401',quantity:125}],'Day two',86400000);
  const selected = records.filterByDate(records.filterInvoicesByLot(records.searchInvoices(b.invoices,'day'),'CT-2401'),'issuedAt','1970-01-02','1970-01-02');
  assert.deepEqual(records.invoiceLotTotals(selected,'CT-2401'),{m:125n,kg:0n,subtotal:2313n});
  assert.deepEqual(b.invoices.map(invoice=>invoice.id),['TX-0002','TX-0001']);
});
