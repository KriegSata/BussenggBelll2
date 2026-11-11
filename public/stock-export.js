/* Small OOXML workbook writer. ZIP entries are stored without compression. */
(function (root) {
  const encode = text => new TextEncoder().encode(text);
  const xml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
  function header(size, fields) {
    const bytes = new Uint8Array(size), view = new DataView(bytes.buffer);
    for (const [offset, value, width = 2] of fields) width === 4 ? view.setUint32(offset, value, true) : view.setUint16(offset, value, true);
    return bytes;
  }
  function zip(files) {
    const local = [], central = [];
    let offset = 0, centralSize = 0;
    for (const [path, content] of Object.entries(files)) {
      const name = encode(path), data = content instanceof Uint8Array ? content : encode(content), crc = crc32(data);
      const entry = header(30, [[0, 0x04034b50, 4], [4, 20], [12, 33], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, name.length]]);
      const directory = header(46, [[0, 0x02014b50, 4], [4, 20], [6, 20], [14, 33], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, name.length], [42, offset, 4]]);
      local.push(entry, name, data);
      central.push(directory, name);
      offset += entry.length + name.length + data.length;
      centralSize += directory.length + name.length;
    }
    return new Blob([...local, ...central, header(22, [[0, 0x06054b50, 4], [8, central.length / 2], [10, central.length / 2], [12, centralSize, 4], [16, offset, 4]])], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function createStockWorkbook(items, timestamp, title = 'Tong Seafood Buffet — Stock on hand') {
    const rows = [
      [title],
      [timestamp],
      ['Item', 'Bucket', 'Unit', 'On hand', 'Reserved', 'Available', 'Unit price (PHP)', 'Stock value (PHP)', 'Status'],
      ...items.map(item => {
        const stock = Number(item.onHand || 0), reserved = Number(item.reserved || 0), price = Number(item.usualPrice || 0);
        return [item.name, item.category, item.unit || 'kg', stock, reserved, stock - reserved, price, Math.round(stock * price * 100) / 100, item.status || (stock - reserved <= Number(item.reorderPoint || 0) ? 'Reorder soon' : 'Available')];
      })
    ];
    return createRowsWorkbook(rows);
  }
  function createExportWorkbook(sections, title, timestamp) {
    const rows = [[title], [timestamp]], headings = [];
    for (const section of sections) {
      rows.push([section.title]);
      headings.push(rows.length);
      rows.push(section.headers, ...section.rows);
      if (!section.rows.length) rows.push(['No records for this selection.']);
      rows.push([]);
    }
    return createRowsWorkbook(rows, headings, false);
  }
  function createRowsWorkbook(rows, headings = [2], filter = true) {
    const sheet = rows.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => {
      const ref = String.fromCharCode(65 + c) + (r + 1);
      return typeof value === 'number' && Number.isFinite(value) ? `<c r="${ref}" s="${filter ? c >= 6 ? 2 : 3 : 2}"><v>${value}</v></c>` : `<c r="${ref}" t="inlineStr" s="${headings.includes(r) ? 1 : 0}"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    }).join('')}</row>`).join('');
    return zip({
      '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
      '_rels/.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      'xl/workbook.xml': '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Stock on hand" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
      'xl/styles.xml': '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf xfId="0"/><xf fontId="1" xfId="0" applyFont="1"/><xf numFmtId="4" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
      'xl/worksheets/sheet1.xml': `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="2" width="30" customWidth="1"/><col min="3" max="9" width="19" customWidth="1"/></cols><sheetData>${sheet}</sheetData>${filter ? `<autoFilter ref="A3:I${Math.max(3, rows.length)}"/>` : ""}<pageSetup orientation="landscape" paperSize="9"/></worksheet>`
    });
  }
  root.createStockWorkbook = createStockWorkbook;
  root.createExportWorkbook = createExportWorkbook;
  root.createDownloadArchive = files => new Blob([zip(files)], { type: 'application/zip' });
  if (typeof module !== 'undefined') module.exports = { createStockWorkbook, createExportWorkbook };
})(globalThis);
