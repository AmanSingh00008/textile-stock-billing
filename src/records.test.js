import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialStock, finalizeInvoice, receiveStock } from './stock.js';
import * as records from './records.js';

test('stock query matches words across material, shade and lot ID', () => {
  assert.deepEqual(records.searchLots(initialStock.lots, '  indigo CT-24  ').map(lot => lot.id), ['CT-2401']);
  assert.deepEqual(records.searchLots(initialStock.lots, 'indigo denim'), []);
  assert.deepEqual(records.searchLots(initialStock.lots, ''), initialStock.lots);
});
