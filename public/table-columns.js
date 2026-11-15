function compareColumnValues(first, second, direction = 1, kind = 'text') {
  const text = value => String(value ?? '').trim();
  const empty = value => /^(?:|—|-|n\/a|not applicable|not stock tracked|not set)$/i.test(value);
  const a = text(first), b = text(second);
  if (empty(a) || empty(b)) return empty(a) && empty(b) ? 0 : empty(a) ? 1 : -1;
  const numeric = value => {
    const match = value.match(/^(?:₱|PHP|\$)?\s*([+-]?\d[\d,]*(?:\.\d+)?)\s*(?:(?:\/\s*)?[a-zA-Z*]+)?$/);
    return match ? Number(match[1].replaceAll(',', '')) : NaN;
  };
  const date = value => {
    const full = Date.parse(value);
    return Number.isFinite(full) ? full : Date.parse(value.match(/\d{4}-\d{2}-\d{2}/)?.[0] || '');
  };
  const x = kind === 'date' ? date(a) : numeric(a), y = kind === 'date' ? date(b) : numeric(b);
  const compared = Number.isFinite(x) && Number.isFinite(y) ? x - y : a.localeCompare(b, 'en-PH', { numeric: true, sensitivity: 'base' });
  return compared * direction;
}

function createTableColumnSorting(doc) {
  const states = new WeakMap();
  function sort(table, state) {
    if (state.column === null) return;
    for (const body of table.tBodies) {
      const rows = [...body.rows];
      if (rows.some(row => [...row.cells].some(cell => cell.colSpan > 1))) continue;
      const kind = /date|time|eta/i.test(state.labels[state.column]) ? 'date' : 'text';
      const value = row => row.cells[state.column]?.querySelector('time[datetime]')?.dateTime || row.cells[state.column]?.textContent || '';
      const reorderPriority = row => table.closest('#stock-overview-table') && row.classList.contains('stock-low') ? 1 : 0;
      const ordered = rows.map((row,index) => ({ row,index })).sort((a,b) => reorderPriority(b.row) - reorderPriority(a.row) || compareColumnValues(value(a.row),value(b.row),state.direction,kind) || a.index-b.index).map(entry => entry.row);
      if (ordered.some((row,index) => row !== rows[index])) ordered.forEach(row => body.append(row));
    }
  }
  function enhance(table) {
    if (!table.tHead?.rows.length) return;
    table.classList.add('unified-table');
    if (!table.parentElement.matches('.table-surface,.report-table-scroll')) {
      const surface = doc.createElement('div'); surface.className = 'table-surface';
      surface.tabIndex = 0; surface.setAttribute('role','region');
      surface.setAttribute('aria-label',table.caption?.textContent || 'Scrollable table');
      table.before(surface); surface.append(table);
    }
    // Report and inventory models already sort their complete datasets before pagination.
    if (table.querySelector('[data-report-sort],[data-inventory-sort],[data-payment-sort]')) {
      table.querySelectorAll('[data-report-sort],[data-inventory-sort],[data-payment-sort]').forEach(button => button.classList.add('table-column-sort'));
      return;
    }
    if (!states.has(table)) states.set(table,{ column:null,direction:1,labels:[] });
    const state = states.get(table);
    [...table.tHead.rows[0].cells].forEach((cell,index) => {
      let button = cell.querySelector('[data-table-sort]');
      if (!button) {
        const label = cell.textContent.trim();
        if (!label || /^(actions?|order|select all)/i.test(label) || cell.querySelector('button,a,input,select')) return;
        if ([...table.tBodies].some(body => [...body.rows].some(row => row.cells[index]?.querySelector('input,select,textarea')))) return;
        state.labels[index] = label;
        button = doc.createElement('button'); button.type = 'button';
        button.className = 'table-column-sort'; button.dataset.tableSort = String(index);
        const title = doc.createElement('span'); title.textContent = label;
        const arrow = doc.createElement('span'); arrow.className = 'table-sort-arrow'; arrow.setAttribute('aria-hidden','true');
        button.append(title,arrow); cell.replaceChildren(button);
        button.addEventListener('click',() => {
          state.direction = state.column === index ? -state.direction : 1;
          state.column = index; enhance(table);
        });
      }
      const active = state.column === index;
      cell.setAttribute('aria-sort',active ? (state.direction === 1 ? 'ascending' : 'descending') : 'none');
      button.setAttribute('aria-label','Sort '+state.labels[index]+' '+(active && state.direction === 1 ? 'descending' : 'ascending'));
      const arrow = button.querySelector('.table-sort-arrow'), symbol = active ? (state.direction === 1 ? '↑' : '↓') : '↕';
      if (arrow.textContent !== symbol) arrow.textContent = symbol;
    });
    sort(table,state);
  }
  const scan = () => doc.querySelectorAll('table').forEach(enhance);
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true; queueMicrotask(() => { queued = false; scan(); });
  }).observe(doc.body,{ childList:true,subtree:true });
  scan();
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') createTableColumnSorting(document);
if (typeof module !== 'undefined') module.exports = { compareColumnValues };
