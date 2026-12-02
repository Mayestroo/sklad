import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { buildServiceActDoc, buildServiceActHtml, buildServiceActXlsx, dmy, formatPrintQuantity, type ServiceActDocInput } from './service-act-document.ts';

const act: ServiceActDocInput = {
  actNumber: 'SA-0007',
  type: 'RECEIVED',
  actDate: '2026-12-02T00:00:00.000Z',
  currency: 'UZS',
  externalNumber: '104-SF',
  externalDate: '2026-12-01',
  subtotal: 1000000,
  vatAmount: 120000,
  totalAmount: 1120000,
  counterparty: { name: 'Trans <Yuk> MChJ', inn: '301234567', phone: '+998901112233' },
  items: [
    { serviceName: 'Yuk tashish', description: 'Toshkent → Samarqand', unit: 'trip', quantity: 2, unitPrice: 500000, vatRate: 12, vatAmount: 120000, lineTotal: 1120000 },
  ],
};

describe('service act document', () => {
  it('puts the supplier as executor and us as customer on a received act', () => {
    const doc = buildServiceActDoc(act, 'Bizning korxona', 'uz');
    assert.equal(doc.executor.name, 'Trans <Yuk> MChJ');
    assert.equal(doc.customer.name, 'Bizning korxona');
    assert.deepEqual(doc.executor.details, ['STIR: 301234567', 'Tel: +998901112233']);
    assert.equal(doc.numberLine, '№ SA-0007, 02.12.2026');
    assert.equal(doc.lines[0].amount, 1000000);
    assert.equal(doc.lines[0].unit, 'reys');
    assert.equal(doc.totals.at(-1)?.value, 1120000);
  });

  it('puts us as executor on a provided act, in Russian', () => {
    const doc = buildServiceActDoc({ ...act, type: 'PROVIDED' }, 'Наша фирма', 'ru');
    assert.equal(doc.executor.name, 'Наша фирма');
    assert.equal(doc.customer.role, 'Заказчик');
    assert.equal(doc.numberLine, '№ SA-0007 от 02.12.2026');
    assert.match(doc.basis ?? '', /^Основание: 104-SF от 01\.12\.2026$/);
  });

  it('escapes names in the print page and shows grouped money', () => {
    const html = buildServiceActHtml(buildServiceActDoc(act, 'Bizning korxona', 'uz'));
    assert.ok(html.includes('Trans &lt;Yuk&gt; MChJ'));
    assert.ok(!html.includes('Trans <Yuk>'));
    assert.ok(html.includes('1 120 000,00'));
    assert.ok(html.includes('@page { size: A4 portrait'));
  });

  it('formats dates and quantities for print', () => {
    assert.equal(dmy('2026-01-05'), '05.01.2026');
    assert.equal(formatPrintQuantity(1250.5), '1 250,5');
    assert.equal(formatPrintQuantity(3), '3');
  });

  it('builds a real xlsx workbook', async () => {
    const buffer = await buildServiceActXlsx(buildServiceActDoc(act, 'Bizning korxona', 'uz'));
    const bytes = new Uint8Array(buffer);
    // An .xlsx is a zip archive: it starts with "PK".
    assert.equal(bytes[0], 0x50);
    assert.equal(bytes[1], 0x4b);
  });
});
