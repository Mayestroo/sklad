import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * muammolar.pdf B8 ("Skidkaga narx yozilyapti"): the sales-order line table
 * rendered its cells in a different order from its header, so the price was
 * typed into the column labelled "Skidka %". There is no DOM test runner in
 * this project, so this checks the component source: header labels and body
 * inputs must come in the same order. The labels live in messages, so each
 * Uzbek label is found by its text and located in the source by its key.
 */
const source = readFileSync(fileURLToPath(new URL('./OrderItemsTable.tsx', import.meta.url)), 'utf8');
const [head, body] = source.split('<tbody>');
const messages: Record<string, string> = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../messages/uz.json', import.meta.url)), 'utf8'),
).screens.OrderItemsTable;

const order = (text: string, labels: string[]) =>
  labels.map((label) => {
    const keys = Object.keys(messages).filter((key) => messages[key] === label);
    const found = keys.map((key) => text.indexOf(`('${key}')`)).filter((index) => index !== -1);
    assert.ok(found.length > 0, `label not found: ${label}`);
    return Math.min(...found);
  });

test('order line cells follow the header: quantity, price, discount, VAT', () => {
  const headerPositions = order(head, ['Buyurtma miqdori', 'Birlik narxi', 'Skidka %', 'QQS %']);
  const bodyPositions = order(body, ['Miqdor', 'Birlik narxi', 'Chegirma %', 'QQS stavkasi']);

  const sorted = (positions: number[]) => [...positions].sort((a, b) => a - b);
  assert.deepEqual(headerPositions, sorted(headerPositions), 'header columns out of order');
  assert.deepEqual(bodyPositions, sorted(bodyPositions), 'body cells do not follow the header order');
});
