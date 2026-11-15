const test = require('node:test');
const assert = require('node:assert/strict');
const { crc32 } = require('node:zlib');
const { createStockWorkbook, createExportWorkbook } = require('../public/stock-export');

async function entries(items, prepared) {
  const workbook = prepared || createStockWorkbook(items, '2026-11-09 · Manila');
  assert.equal(workbook.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const bytes = Buffer.from(await workbook.arrayBuffer()), files = new Map();
  let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const length = bytes.readUInt32LE(offset + 18), nameLength = bytes.readUInt16LE(offset + 26);
    const dataStart = offset + 30 + nameLength;
    const data = bytes.subarray(dataStart, dataStart + length);
    assert.equal(crc32(data), bytes.readUInt32LE(offset + 14));
    files.set(bytes.toString('utf8', offset + 30, dataStart), data.toString('utf8'));
    offset = dataStart + length;
  }
  assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50);
  assert.equal(bytes.readUInt16LE(bytes.length - 12), files.size);
  return files;
}
test('Excel workbook includes inventory prices, numeric quantities, safe text and print settings', async () => {
  const files = await entries([{ name: '=Shrimp & <fish>', category: 'raw food', unit: 'kg', onHand: 5.5, reserved: 2, usualPrice: 12.34 }]);
  assert.equal(files.size, 6);
  const sheet = files.get('xl/worksheets/sheet1.xml');
  assert.match(sheet, /t="inlineStr"[^>]*><is><t xml:space="preserve">=Shrimp &amp; &lt;fish&gt;/);
  assert.match(sheet, /r="D4" s="3"><v>5.5<\/v>/);
  assert.match(sheet, /r="F4" s="3"><v>3.5<\/v>/);
  assert.match(sheet, /r="G4" s="2"><v>12.34<\/v>/);
  assert.match(sheet, /r="H4" t="inlineStr"[^>]*><is><t xml:space="preserve">Available/);
  assert.ok(!sheet.includes("Stock value") && !sheet.includes("67.87"));
  assert.match(sheet, /orientation="landscape"/);
  assert.ok(!sheet.includes('<f>'));
});

test('selected export sections keep headings, safe text and decimal quantities in one workbook', async () => {
  const workbook = createExportWorkbook([
    { title: 'Current balances', headers: ['Item', 'Quantity'], rows: [['=SUM(A1)', 1.25]] },
    { title: 'Selected movements', headers: ['Item', 'Change'], rows: [['<fish>', -0.5]] }
  ], 'Stock export', '2026-11-01 – 2026-11-10');
  const files = await entries([], workbook);
  const sheet = files.get('xl/worksheets/sheet1.xml');
  assert.match(sheet, /Current balances/);
  assert.match(sheet, /Selected movements/);
  assert.match(sheet, /<v>1.25<\/v>/);
  assert.match(sheet, /<v>-0.5<\/v>/);
  assert.match(sheet, /&lt;fish&gt;/);
  assert.ok(!sheet.includes('<f>') && !sheet.includes('<autoFilter'));
});
test('empty overview produces a workbook with table headings and no data rows', async () => {
  const files = await entries([]);
  const sheet = files.get('xl/worksheets/sheet1.xml');
  assert.match(sheet, /autoFilter ref="A3:H3"/);
  assert.ok(!sheet.includes('r="A4"'));
});
