function createTakeoutUI({ api, state, $, $$, escapeHTML: esc, requestMoney: money, confirmAction, refreshStock, id, createStockWorkbook }) {
  let items = [], available = false, expanded = false, attempt = null, request = 0;
  let sort = { key: 'order', direction: 1 }, drag = null;
  const admin = () => ['OWNER', 'MANAGER'].includes(state.user?.role);
  const kitchen = () => ['KITCHEN', 'OWNER', 'MANAGER'].includes(state.user?.role);
  const status = item => item.onHand === 0 ? 'Sold out' : item.onHand <= item.reorderPoint ? 'Low stock' : 'Available';
  const text = message => { $('#takeout-overview-status').textContent = message; $('#takeout-status').textContent = message; };
  const quantity = item => `${Number(item.onHand).toLocaleString('en-PH')} ${esc(item.unit)}`;
  function ordered(rows) {
    return [...rows].sort((a, b) => {
      const value = item => sort.key === 'order' ? item.sortOrder : sort.key === 'status' ? status(item) : item[sort.key];
      const left = value(a), right = value(b);
      return (typeof left === 'number' ? left - right : String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' })) * sort.direction || a.id - b.id;
    });
  }
  function viewItems() {
    const rows = ordered(items.filter(item => !item.removed && item.visible));
    return expanded ? rows : rows.slice(0, 5);
  }
  function heading(key, label) {
    const active = sort.key === key;
    return `<th scope="col" aria-sort="${active ? sort.direction === 1 ? 'ascending' : 'descending' : 'none'}"><button type="button" class="inventory-sort" data-takeout-sort="${key}">${label} <span aria-hidden="true">${active ? sort.direction === 1 ? '↑' : '↓' : '↕'}</span></button></th>`;
  }
  function table(rows) {
    if (!rows.length) return '<p class="muted">No takeout food available yet.</p>';
    return `<table><thead><tr>${heading('name', 'Food')}${heading('kind', 'Kind')}${heading('onHand', 'Available')}${heading('usualPrice', 'Unit price (PHP)')}${heading('status', 'Status')}</tr></thead><tbody>${rows.map(item => `<tr class="${item.onHand <= item.reorderPoint ? 'stock-low' : ''}"><td><strong>${esc(item.name)}</strong></td><td>${esc(item.kind)}</td><td>${quantity(item)}</td><td>${money(item.usualPrice)} / ${esc(item.unit)}</td><td><span class="stock-status ${item.onHand <= item.reorderPoint ? 'stock-status-low' : 'stock-status-ok'}">${status(item)}</span></td></tr>`).join('')}</tbody></table>`;
  }
  function render() {
    $('#takeout-overview-table').innerHTML = table(viewItems());
    $('#takeout-kitchen-table').innerHTML = table(viewItems());
    $$('[data-takeout-expand]').forEach(button => { button.textContent = expanded ? 'Show less' : 'Show all'; button.setAttribute('aria-expanded', String(expanded)); });
    const date = new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) + ' · Manila';
    $('#takeout-overview-date').textContent = date;
    const previous = $('#takeout-food').value;
    $('#takeout-food').innerHTML = '<option value="">Choose takeout food</option>' + items.filter(item => !item.removed).map(item => `<option value="${item.id}">${esc(item.name)} · ${item.onHand} ${esc(item.unit)} available</option>`).join('');
    if (items.some(item => String(item.id) === previous && !item.removed)) $('#takeout-food').value = previous;
    const raw = $('#takeout-raw-item').value;
    $('#takeout-raw-item').innerHTML = '<option value="">Choose a raw ingredient</option>' + (state.bootstrap?.items || []).filter(item => item.unit === 'kg').map(item => `<option value="${item.id}">${esc(item.name)} · ${Number(item.onHand - item.reserved)} kg available</option>`).join('');
    $('#takeout-raw-item').value = raw;
    if (admin()) renderManagement();
    updateRecordFields();
    lock();
  }
  function renderManagement() {
    $('#takeout-management-list').innerHTML = items.length ? `<table><thead><tr><th scope="col">Order</th>${heading('name', 'Food')}${heading('kind', 'Kind')}${heading('onHand', 'Available')}${heading('usualPrice', 'Unit price')}${heading('visible', 'Display')}<th scope="col">Actions</th></tr></thead><tbody>${ordered(items).map(item => `<tr data-takeout-row="${item.id}"><td>${item.removed ? '' : `<button type="button" class="secondary inventory-drag" data-takeout-drag="${item.id}" aria-label="Reorder ${esc(item.name)}. Drag or use Up and Down arrow keys.">⠿</button>`}</td><td>${esc(item.name)}</td><td>${esc(item.kind)}</td><td>${quantity(item)}</td><td>${money(item.usualPrice)} / ${esc(item.unit)}</td><td>${item.removed ? 'Removed' : item.visible ? 'Shown' : 'Hidden'}</td><td class="inventory-actions">${item.removed ? actionButton(item, 'restore', 'Restore') : actionButton(item, 'edit', 'Edit') + actionButton(item, item.visible ? 'hide' : 'show', item.visible ? 'Hide' : 'Show') + actionButton(item, 'remove', 'Remove')}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Add Bilao varieties and other takeout foods below.</p>';
  }
  function actionButton(item, action, label) {
    return `<button type="button" class="secondary" data-takeout-action="${action}" data-takeout-id="${item.id}" aria-label="${label} ${esc(item.name)}">${label}</button>`;
  }
  function resetEditor() {
    $('#takeout-item-form').reset();
    $('#takeout-item-form').elements.namedItem('id').value = '';
    $('#takeout-editor-save').textContent = 'Add food';
  }
  function updateRecordFields() {
    const prepare = $('#takeout-action').value === 'PREPARE';
    $('#takeout-raw-fields').hidden = !prepare;
    $('#takeout-weight-fields').hidden = prepare;
    $('#takeout-weight-fields').disabled = prepare || state.busy || Boolean(attempt);
    $('#takeout-raw-fields').disabled = !prepare || state.busy || Boolean(attempt);
    const item = items.find(item => String(item.id) === $('#takeout-food').value);
    $('#takeout-quantity-label').textContent = `Quantity${item ? ` (${item.unit})` : ''}`;
    $('#takeout-record-save').textContent = prepare ? 'Save takeout preparation' : 'Save takeout served';
  }
  function lock() {
    $$('#takeout-editor input, #takeout-editor select, #takeout-editor button, #takeout-record-form input, #takeout-record-form select, #takeout-record-form textarea, #takeout-record-form button, [data-open-takeout-editor], #export-takeout-xlsx, #print-takeout').forEach(control => { control.disabled = state.busy || !available || Boolean(attempt); });
    $('#close-takeout-editor').disabled = state.busy;
    $$('[data-takeout-retry]').forEach(button => { button.hidden = !attempt; button.disabled = state.busy; });
    updateRecordFields();
  }
  async function load({ quiet = false } = {}) {
    if (!state.user) return;
    const userId = state.user.id, current = ++request;
    if (!quiet) text('Loading takeout availability…');
    try {
      const result = await api('/api/takeout' + (admin() ? '?manage=1' : kitchen() ? '?kitchen=1' : ''));
      if (current !== request || userId !== state.user.id) return;
      items = result.items;
      available = true;
      render();
      if (!quiet) text('');
    } catch (error) {
      if (current !== request || userId !== state.user.id) return;
      available = false;
      items = [];
      $('#takeout-overview-table').innerHTML = '';
      $('#takeout-kitchen-table').innerHTML = '';
      lock();
      text(`Takeout availability could not load. Refresh to retry. ${error.message}`);
    }
  }
  async function mutate(path, body) {
    if (state.busy || !available) return;
    if (attempt && (attempt.path !== path || JSON.stringify(attempt.body) !== JSON.stringify(body))) { text('Retry the previous takeout change before making another change.'); return; }
    attempt ||= { path, body, key: id() };
    state.busy = true;
    $('#station-select').disabled = true;
    lock();
    let saved = false;
    try {
      await api(path, { method: 'POST', headers: { 'idempotency-key': attempt.key }, body: JSON.stringify(attempt.body) });
      attempt = null;
      saved = true;
      if (body.action === 'move') sort = { key: 'order', direction: 1 };
      if (path.endsWith('/manage') && ['add', 'edit'].includes(body.action)) resetEditor();
      if (path.endsWith('/record')) {
        $('#takeout-record-form').reset();
        await refreshStock();
      }
      await load();
      if (available) text('Takeout updated.');
    } catch (error) {
      if (!error.uncertain) attempt = null;
      text(saved ? `Takeout saved. Refresh availability to update the view. ${error.message}` : error.uncertain ? 'Connection interrupted. Use Retry takeout change to confirm the original change safely.' : error.message);
    } finally {
      state.busy = false;
      $('#station-select').disabled = false;
      lock();
    }
  }
  function reset() {
    request++;
    items = []; available = false; attempt = null; expanded = false;
    sort = { key: 'order', direction: 1 };
    $('#takeout-editor').close();
    resetEditor();
    $('#takeout-record-form').reset();
    $('[data-panel="overview"] #stock-overview-card').hidden = state.user?.role === 'ONLINE_MARKETING';
    $('#metrics').hidden = state.user?.role === 'ONLINE_MARKETING';
    $$('[data-open-takeout-editor]').forEach(button => { button.hidden = !admin(); });
    $('#takeout-overview-table').innerHTML = '';
    $('#takeout-kitchen-table').innerHTML = '';
    text('');
    lock();
  }
  for (const root of [$('#takeout-overview-table'), $('#takeout-kitchen-table'), $('#takeout-management-list')]) root.addEventListener('click', event => {
    const button = event.target.closest('[data-takeout-sort]');
    if (!button) return;
    const key = button.dataset.takeoutSort;
    sort = { key, direction: key === sort.key ? -sort.direction : 1 };
    render();
    $(`[data-takeout-sort="${key}"]`, root)?.focus();
  });
  $$('[data-takeout-expand]').forEach(button => button.addEventListener('click', () => { expanded = !expanded; render(); }));
  $$('[data-refresh-takeout]').forEach(button => button.addEventListener('click', () => { if (!state.busy) load(); }));
  $$('[data-open-takeout-editor]').forEach(button => button.addEventListener('click', () => { if (admin()) { $('#takeout-editor').showModal(); $('#takeout-item-form input[name="name"]').focus(); } }));
  $('#close-takeout-editor').addEventListener('click', () => { if (!state.busy) $('#takeout-editor').close(); });
  $('#takeout-editor').addEventListener('cancel', event => { if (state.busy) event.preventDefault(); });
  $('#takeout-reset-edit').addEventListener('click', resetEditor);
  $('#takeout-reset-sort').addEventListener('click', () => { sort = { key: 'order', direction: 1 }; render(); });
  $('#takeout-action').addEventListener('change', updateRecordFields);
  $('#takeout-food').addEventListener('change', updateRecordFields);
  $$('[data-takeout-retry]').forEach(button => button.addEventListener('click', () => { if (attempt) mutate(attempt.path, attempt.body); }));
  $('#takeout-item-form').addEventListener('submit', event => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    body.action = body.id ? 'edit' : 'add';
    if (body.id) body.expectedOnHand = Number($('#takeout-item-form').dataset.expectedQuantity);
    mutate('/api/takeout/manage', body);
  });
  $('#takeout-record-form').addEventListener('submit', event => {
    event.preventDefault();
    mutate('/api/takeout/record', Object.fromEntries(new FormData(event.currentTarget)));
  });
  $('#takeout-management-list').addEventListener('click', async event => {
    const button = event.target.closest('[data-takeout-action]');
    if (!button || state.busy || attempt || !admin()) return;
    const item = items.find(item => item.id === Number(button.dataset.takeoutId));
    if (!item) return;
    const action = button.dataset.takeoutAction;
    if (action === 'edit') {
      const form = $('#takeout-item-form');
      for (const name of ['id', 'name', 'kind', 'unit', 'usualPrice', 'onHand', 'reorderPoint']) form.elements.namedItem(name).value = item[name];
      form.elements.namedItem('reason').value = '';
      form.dataset.expectedQuantity = item.onHand;
      $('#takeout-editor-save').textContent = 'Save changes';
      form.elements.namedItem('name').focus();
    } else {
      if (action === 'remove' && !await confirmAction(`Remove ${item.name} from takeout? Its history will be kept.`, 'Remove food')) return;
      mutate('/api/takeout/manage', { action, id: item.id });
    }
  });
  const management = $('#takeout-management-list');
  management.addEventListener('pointerdown', event => {
    const handle = event.target.closest('[data-takeout-drag]');
    if (!handle || handle.disabled || event.button !== 0 || state.busy || attempt) return;
    drag = { id: Number(handle.dataset.takeoutDrag), pointerId: event.pointerId, startY: event.clientY };
    handle.setPointerCapture(event.pointerId);
  });
  management.addEventListener('pointermove', event => {
    if (!drag || drag.pointerId !== event.pointerId || Math.abs(event.clientY - drag.startY) < 4) return;
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-takeout-row]');
    const target = items.find(item => item.id === Number(row?.dataset.takeoutRow));
    $$('[data-takeout-row]').forEach(row => row.classList.remove('inventory-drop-before', 'inventory-drop-after'));
    drag.targetId = null;
    if (!target || target.removed || target.id === drag.id) return;
    drag.targetId = target.id;
    drag.position = event.clientY < row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2 ? 'before' : 'after';
    row.classList.add(`inventory-drop-${drag.position}`);
  });
  const finishDrag = save => {
    const move = drag; drag = null;
    $$('[data-takeout-row]').forEach(row => row.classList.remove('inventory-drop-before', 'inventory-drop-after'));
    if (save && move?.targetId) mutate('/api/takeout/manage', { action: 'move', id: move.id, targetId: move.targetId, position: move.position });
  };
  management.addEventListener('pointerup', () => finishDrag(true));
  management.addEventListener('pointercancel', () => finishDrag(false));
  management.addEventListener('lostpointercapture', () => finishDrag(false));
  management.addEventListener('keydown', async event => {
    const handle = event.target.closest('[data-takeout-drag]');
    if (!handle || handle.disabled || !['ArrowUp', 'ArrowDown'].includes(event.key) || state.busy || attempt) return;
    event.preventDefault();
    const rows = ordered(items.filter(item => !item.removed));
    const index = rows.findIndex(item => item.id === Number(handle.dataset.takeoutDrag));
    const target = rows[index + (event.key === 'ArrowUp' ? -1 : 1)];
    if (!target) return;
    await mutate('/api/takeout/manage', { action: 'move', id: rows[index].id, targetId: target.id, position: event.key === 'ArrowUp' ? 'before' : 'after' });
    $(`[data-takeout-drag="${rows[index].id}"]`)?.focus();
  });
  $('#export-takeout-xlsx').addEventListener('click', () => {
    const data = viewItems().map(item => ({ ...item, category: item.kind, reserved: 0, status: status(item) }));
    const blob = createStockWorkbook(data, $('#takeout-overview-date').textContent, 'Tong Seafood Buffet — Takeout availability');
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = 'takeout-availability.xlsx'; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $('#print-takeout').addEventListener('click', () => { document.body.classList.add('printing-takeout'); window.print(); });
  window.addEventListener('afterprint', () => document.body.classList.remove('printing-takeout'));
  window.setInterval(() => { if (state.user && ['overview', 'takeout'].includes(state.task) && !state.busy && !attempt && !$('#takeout-editor').open) load({ quiet: true }); }, 30000);
  return { load, reset };
}
