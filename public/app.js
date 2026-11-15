const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = { user: null, bootstrap: null, task: null, undo: null, busy: false, correction: null, activityReceipts: [] };
const titles = { request: 'Request stock', delivery: 'Receive delivery', batch: 'Log cooking', service: 'Log service', activity: 'Recent activity', overview: 'Overview', inventory: 'Manage inventory', dishes: 'Dish status', override: 'Overide', payments: 'Payments', approvals: 'Approvals', reports: 'Reports', valuation: 'Inventory valuation', prices: 'Price history', backup: 'Backups', people: 'Add people', eod: 'EOD' };
const tasks = { KITCHEN: ['batch', 'service'], WAITER: ['service'], ACCOUNTANT: ['delivery', 'payments'], MANAGER: ['request', 'delivery', 'batch', 'service', 'payments'], OWNER: ['request', 'delivery', 'batch', 'service', 'payments'] };
const oversightRoles = ['MANAGER', 'OWNER'];
const oversightTasks = tasks.MANAGER;
const forms = { request: 'request-form', delivery: 'delivery-form', batch: 'batch-form', service: 'service-form', display: 'display-form' };
const store = {
  memory: new Map(),
  get(key, fallback = null) { try { return JSON.parse(localStorage.getItem(`tong:${key}`)) ?? this.memory.get(key) ?? fallback; } catch { return this.memory.get(key) ?? fallback; } },
  set(key, value) {
    try { if (key.startsWith('pending:') && value === null) localStorage.removeItem(`tong:${key}`); else localStorage.setItem(`tong:${key}`, JSON.stringify(value)); }
    catch { if (key.startsWith('pending:') && value) throw new Error('Device storage is unavailable or full. This entry could not be cached; keep the form open and retry after enabling storage.'); }
    if (key.startsWith('pending:') && value === null) this.memory.delete(key); else this.memory.set(key, value);
  }
};
const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const kg = (value) => `${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 1 })} kg`;
const key = (kind, task) => `${kind}:${state.user.id}:${task}`;
const id = () => crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
let deviceId = store.get('device');
if (!deviceId) { deviceId = id(); store.set('device', deviceId); }
let pendingSync;
try { pendingSync = new PendingSync(localStorage); } catch { pendingSync = new PendingSync(null); }

async function api(path, options = {}) {
  const userId = options.headers?.['x-user-id'] || state.user?.id || 'kitchen-1';
  const cacheKey = `api-cache:${userId}:${path}`;
  const cacheable = !options.method && /^\/api\/(bootstrap|inventory(?:\/manage)?|dishes|cooked-batches|purchases|payments)(?:\?|$)/.test(path);
  let response;
  try {
    response = await fetch(path, { signal: AbortSignal.timeout(12000), ...options, headers: { 'content-type': 'application/json', 'x-user-id': state.user?.id || 'kitchen-1', ...options.headers } });
  } catch {
    if (cacheable && store.get(cacheKey)) { $('#connection').textContent = '○ Offline · cached data'; return store.get(cacheKey); }
    throw Object.assign(new Error(options.headers?.['idempotency-key'] ? 'Connection interrupted. Your entry is cached on this device and will upload automatically when the connection returns.' : 'Connection interrupted. Reconnect and retry.'), { uncertain: true });
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw Object.assign(new Error(body?.error || 'Could not confirm the save. Retry safely.'), { status: response.status, uncertain: response.status >= 500 || !body });
  if (cacheable) store.set(cacheKey, body);
  return body;
}
function updateSyncStatus() {
  try {
    const entries = pendingSync.entries();
    $('#sync-status').hidden = !entries.length;
    $('#sync-message').textContent = entries.length ? `${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} saved on this device, waiting to upload.${entries[0].blocked ? ' Needs review: ' + entries[0].error + ' Correct the entry in its original station, or retry after resolving the issue.' : ' Upload resumes automatically when connected.'}` : '';
    $('#retry-sync').disabled = pendingSync.running || state.busy;
  } catch { $('#sync-status').hidden = false; $('#sync-message').textContent = 'Device storage could not be read. Keep this app open until storage is available.'; }
}
async function syncPendingEntries() {
  if (state.busy || pendingSync.running || !state.user) return;
  try { const entries = pendingSync.entries(); if (!entries.length || entries[0].blocked) { updateSyncStatus(); return; } } catch { updateSyncStatus(); return; }
  state.busy = true;
  $('#station-select').disabled = true;
  let uploaded = 0;
  let lastUndo = null;
  try {
    await pendingSync.sync(entry => api(entry.path, { method: 'POST', headers: { 'x-user-id': entry.userId, 'idempotency-key': entry.key }, body: JSON.stringify(forms[entry.task] ? { ...entry.body, deviceId: entry.body.deviceId || deviceId } : entry.body) }), async (entry, result) => {
      if (forms[entry.task]) {
        const draftKey = `draft:${entry.userId}:${entry.task}`;
        if (!entry.draft || JSON.stringify(store.get(draftKey)) === JSON.stringify(entry.draft)) store.set(draftKey, null);
      }
      for (const storageKey of entry.storageKeys) if (store.get(storageKey.slice(5))?.key === entry.key) store.set(storageKey.slice(5), null);
      if (state.user.id === entry.userId) {
        if (forms[entry.task]) restoreForm(entry.task);
        if (entry.task === 'payment') { $('#payment-form').reset(); setPaymentFormOpen(false); }
        if (entry.task === 'inventory-management') resetInventoryForm();
        if (state.correction?.key === entry.key) { $('#correction-dialog').close(); state.correction = null; }
      }
      if (store.get(`last-undo:${entry.userId}`)?.path === entry.path) store.set(`last-undo:${entry.userId}`, null);
      const undo = result.receipt && !result.receipt.correction_of ? { path: `/api/custody/${result.receipt.id}/undo`, key: id() } : result.request?.status === 'DRAFT' ? { path: `/api/requests/${result.request.id}/cancel`, key: id() } : null;
      if (undo) { store.set(`last-undo:${entry.userId}`, undo); if (state.user.id === entry.userId) lastUndo = undo; }
      uploaded++;
    });
    if (uploaded) {
      feedback(`${uploaded} cached entr${uploaded === 1 ? 'y' : 'ies'} uploaded successfully.`, false, lastUndo);
      if (state.task === 'overview') await loadOverview(); else await refreshStock();
      if (state.task === 'payments') await loadPayments();
      if (state.task === 'activity') await loadActivity();
      if (state.task === 'request') await loadRequests();
      if (state.task === 'inventory') await loadInventoryManager();
      if (state.task === 'approvals') await loadApprovals();
    }
  } catch (error) { feedback(error.message, true); }
  finally {
    state.busy = false;
    $('#station-select').disabled = false;
    Object.keys(forms).forEach(task => lockForm(task, false));
    lockInventoryManager();
    lockPaymentForm();
    updateSyncStatus();
  }
}
function feedback(message, error = false, undo = null) {
  $('#feedback').hidden = false;
  $('#feedback').classList.toggle('error', error);
  $('#feedback-message').textContent = message;
  state.undo = undo;
  $('#undo-button').hidden = !undo;
  if (undo) store.set(`last-undo:${state.user.id}`, undo);
}
function formError(form, message) {
  const error = $('.form-error', form);
  error.textContent = message;
  error.classList.toggle('hidden', !message);
}
function fieldValues(form) {
  const values = $$('input, select, textarea', form).filter((field) => field.id).reduce((values, field) => ({ ...values, [field.id]: field.value }), { eventKind: $('input[name="event-kind"]:checked', form)?.value });
  if (form.id === 'delivery-form') values.deliveryRows = deliveryRows();
  if (form.id === 'request-form') values.requestRows = requestRows();
  return values;
}
function deliveryRows() {
  return $$('#delivery-items .delivery-row').map((row) => ({ name: $('.delivery-food', row).value, kilos: $('.accepted-kilos', row).value, category: $('.delivery-bucket', row).value }));
}
const requestMoney = value => `₱${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
function requestRows() {
  return $$('#request-items tr[data-stock-item]').map(row => ({ stockItemId: Number(row.dataset.stockItem), unitPrice: $('.request-price', row).value, quantity: $('.request-quantity', row).value }));
}
function requestLine(row) {
  const quantity = String(row.quantity ?? '');
  const price = String(row.unitPrice ?? '');
  const validQuantity = /^[0-9]+$/.test(quantity) && Number.isSafeInteger(Number(quantity)) && Number(quantity) > 0;
  const validPrice = /^\d+(\.\d{1,2})?$/.test(price) && Number(price) < 1e14 && Number.isSafeInteger(Math.round(Number(price) * 100));
  const cents = Math.round(Number(price) * 100) * Number(quantity);
  return { validQuantity, validPrice, cents: validQuantity && validPrice && Number.isSafeInteger(cents) ? cents : null };
}
function renderRequestRows(rows = []) {
  $('#request-items').innerHTML = rows.map((row, index) => {
    const item = state.bootstrap.items.find(item => item.id === row.stockItemId);
    return `<tr data-stock-item="${row.stockItemId}"><td>${escapeHTML(item?.name || 'Unavailable item')}<br><small>Unit: ${escapeHTML(item?.unit || 'kg')}</small></td><td><input class="request-price" type="text" inputmode="decimal" required aria-label="Unit price for row ${index + 1}" value="${escapeHTML(row.unitPrice ?? item?.recentPrice ?? item?.usualPrice ?? 0)}"><small class="request-price-error" role="alert"></small></td><td><input class="request-quantity" type="text" inputmode="numeric" pattern="[0-9]+" required aria-label="Quantity for row ${index + 1}" aria-describedby="request-quantity-error-${index}" value="${escapeHTML(row.quantity ?? '')}" placeholder="Enter quantity"><small id="request-quantity-error-${index}" class="request-quantity-error" role="alert"></small></td><td class="request-line-total"></td><td><button type="button" class="text-button remove-request-item" aria-label="Remove row ${index + 1}">Remove</button></td></tr>`;
  }).join('') || '<tr><td colspan="5" class="muted">No items added. Use Add item row to choose items.</td></tr>';
}
function renderRequestCatalog() {
  const items = state.bootstrap.items.filter(item => item.removed !== 1);
  $('#request-catalog-table').innerHTML = items.length ? `<table><caption>Available stock items</caption><thead><tr><th scope="col">Item Name</th><th scope="col">Description</th><th scope="col">Recent Unit Price</th><th scope="col">Action</th></tr></thead><tbody>${items.map(item => `<tr><td>${escapeHTML(item.name)}</td><td>${escapeHTML(item.category)} · per ${escapeHTML(item.unit || 'kg')}</td><td>${requestMoney(item.recentPrice ?? item.usualPrice ?? 0)}</td><td><button type="button" class="secondary" data-add-request="${item.id}" aria-label="Add ${escapeHTML(item.name)}">Add row</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted">No available stock items. Add inventory in Overview first.</p>';
}
function updateRequestSummary() {
  const rows = requestRows();
  let cents = 0, quantity = 0;
  $$('#request-items tr[data-stock-item]').forEach((element, index) => {
    const line = requestLine(rows[index]);
    $('.request-quantity-error', element).textContent = line.validQuantity ? '' : 'Enter a positive whole-number quantity.';
    $('.request-quantity', element).setAttribute('aria-invalid', String(!line.validQuantity));
    $('.request-price-error', element).textContent = line.validPrice ? '' : 'Enter a nonnegative price with up to 2 decimal places.';
    $('.request-price', element).setAttribute('aria-invalid', String(!line.validPrice));
    $('.request-line-total', element).textContent = line.cents === null ? '—' : requestMoney(line.cents / 100);
    if (line.cents !== null) cents += line.cents;
    if (line.validQuantity) quantity += Number(rows[index].quantity);
  });
  const valid = rows.length && rows.every(row => requestLine(row).cents !== null) && Number.isSafeInteger(cents) && Number.isSafeInteger(quantity);
  $('#request-form .entry-summary').textContent = `${rows.length} item rows · Total quantity: ${quantity} (in displayed units) · Overall cost: ${valid ? requestMoney(cents / 100) : '—'}${valid ? '' : ' · Add items and correct invalid fields before submission.'}`;
}
function requestItemsPayload() {
  if (!oversightRoles.includes(state.user.role)) throw new Error('Only Manager or Owner can submit stock requests.');
  const rows = requestRows();
  if (!rows.length) throw new Error('Add at least one item row.');
  let total = 0, quantity = 0;
  const items = rows.map(row => {
    const line = requestLine(row);
    if (!line.validQuantity) throw new Error('Each quantity must be a positive whole number.');
    if (!line.validPrice || line.cents === null) throw new Error('Each unit price must be a valid nonnegative amount with up to 2 decimal places and a safe line total.');
    if (!state.bootstrap.items.some(item => item.id === row.stockItemId)) throw new Error('Remove unavailable items before submission.');
    total += line.cents;
    quantity += Number(row.quantity);
    return { stockItemId: row.stockItemId, unitPrice: Number(row.unitPrice), kilos: Number(row.quantity) };
  });
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(quantity)) throw new Error('The request total is too large.');
  return items;
}
function renderDeliveryRows(rows = [{}]) {
  $('#delivery-items').innerHTML = rows.map((row, index) => `<div class="delivery-row"><label>Item<input class="delivery-food" list="food-options" maxlength="100" required placeholder="Choose or type item" value="${escapeHTML(row.name || '')}" aria-label="Food ${index + 1}"></label><label>Bucket<select class="delivery-bucket" aria-label="Bucket for item ${index + 1}">${['raw food', 'grocery (food & non-food)'].map(bucket => `<option value="${escapeHTML(bucket)}" ${(row.category || state.bootstrap?.items.find(item => item.name.toLowerCase() === (row.name || '').trim().toLowerCase())?.category || 'raw food') === bucket ? 'selected' : ''}>${escapeHTML(bucket)}</option>`).join('')}</select></label><label>Accepted kg<input class="accepted-kilos" type="number" min="0.1" step="0.1" inputmode="decimal" required placeholder="Kilos" value="${escapeHTML(row.kilos || '')}" aria-label="Accepted kilos for food ${index + 1}"></label><button type="button" class="text-button remove-delivery-item" aria-label="Remove food ${index + 1}">Remove</button></div>`).join('');
}
function populateStockOptions() {
  const options = '<option value="" disabled selected>Choose a raw material</option>' + state.bootstrap.items.map((item) => `<option value="${item.id}">${escapeHTML(item.name)}</option>`).join('');
  $$('.item-select').forEach((select) => { const previous = select.value; select.innerHTML = options; if (previous) select.value = previous; });
  const dishes = '<option value="" disabled selected>Choose a prepared dish</option>' + (state.bootstrap.dishes || []).map(dish => `<option value="${dish.id}">${escapeHTML(dish.name)}</option>`).join('');
  $$('.dish-select').forEach(select => { const previous = select.value; select.innerHTML = dishes; if (previous) select.value = previous; });
  $('#food-options').innerHTML = state.bootstrap.items.map((item) => `<option value="${escapeHTML(item.name)}"></option>`).join('');
  renderRequestCatalog();
}
function saveDraft(form, task) { store.set(key('draft', task), fieldValues(form)); }
function restoreForm(task) {
  const form = document.getElementById(forms[task]);
  if (!form) return;
  form.reset();
  const draft = store.get(key('draft', task), {});
  if (task === 'delivery') renderDeliveryRows(draft.deliveryRows?.length ? draft.deliveryRows : [{}]);
  if (task === 'request') renderRequestRows(draft.requestRows || (draft['request-item'] ? [{ stockItemId: Number(draft['request-item']), quantity: draft['request-kilos'] }] : []));
  for (const [fieldId, value] of Object.entries(draft)) {
    const field = document.getElementById(fieldId);
    if (field && form.contains(field)) field.value = value;
  }
  const radio = $$('input[name="event-kind"]', form).find((field) => field.value === draft.eventKind);
  if (radio) radio.checked = true;
  $$('details', form).forEach((details) => { details.open = $$('input', details).some((field) => field.value); });
  formError(form, '');
  lockForm(task, false);
  updateSummary(task);
}
function lockForm(task, sending) {
  const form = document.getElementById(forms[task]);
  const pending = store.get(key('pending', task));
  const unavailable = task === 'display' && !cookedBatchesAvailable;
  $$('input, select, textarea, button', form).forEach((control) => { control.disabled = sending || Boolean(pending && !pending.blocked) || unavailable; });
  const submit = $('button[type="submit"]', form);
  submit.disabled = sending || unavailable;
  submit.textContent = sending ? 'Saving…' : pending && !pending.blocked ? 'Retry save safely' : submit.dataset.label;
  form.setAttribute('aria-busy', String(sending));
  if (pending && !sending) formError(form, pending.blocked ? `Upload needs correction: ${pending.error}` : 'Saved on this device. Upload resumes automatically when connected, or use Retry save safely.');
}
function availableHints() {
  $$('[data-stock-for]').forEach((hint) => {
    const item = state.bootstrap.items.find((entry) => entry.id === Number(document.getElementById(hint.dataset.stockFor).value));
    hint.textContent = item ? `Available raw stock: ${kg(item.onHand - item.reserved)} · Freezer: ${kg(item.freezer)}` : 'Choose a dish';
  });
}
function inventoryQuantity(value, unit = 'kg') {
  return escapeHTML(Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' ' + unit);
}
function normalizeStockItems(items = []) {
  const untracked = ['ice', 'water', 'ice cubes', 'cube ice', 'tube ice', 'drinking water', 'bottled water', 'purified water', 'mineral water'];
  return items.filter(item => !untracked.includes(String(item.name).trim().replace(/\s+/g, ' ').toLowerCase())).map(item => {
    const category = String(item.category || '').trim().toLowerCase();
    const raw = ['raw food', 'seafood', 'produce', 'prepared'].includes(category);
    return { ...item, category: raw ? 'raw food' : 'grocery (food & non-food)' };
  });
}
const expandedOverviewBuckets = new Set();
function overviewStockItems() {
  const items = normalizeStockItems(state.bootstrap?.items).filter(item => Number(item.removed || 0) !== 1 && item.itemType !== 'DISH');
  return ['raw food', 'grocery (food & non-food)'].flatMap(bucket => {
    const rows = items.filter(item => item.category === bucket);
    return expandedOverviewBuckets.has(bucket) ? rows : rows.slice(0, 5);
  });
}
function renderStockOverview() {
  const items = overviewStockItems();
  $('#stock-overview-date').textContent = new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) + ' · Manila';
  $('#stock-overview-table').innerHTML = ['raw food', 'grocery (food & non-food)'].map(bucket => {
    const expanded = expandedOverviewBuckets.has(bucket);
    const id = bucket === 'raw food' ? 'show-raw-stocks' : 'show-grocery-stocks';
    const rows = items.filter(item => item.category === bucket);
    return '<section class="stock-bucket"><div class="stock-bucket-heading"><h4>' + escapeHTML(bucket === 'raw food' ? 'Raw food' : 'Grocery (food & non-food)') + '</h4><button type="button" id="' + id + '" class="secondary stock-bucket-toggle" data-stock-bucket="' + escapeHTML(bucket) + '" aria-pressed="' + expanded + '" aria-controls="' + id + '-table">' + (expanded ? 'Show less' : 'Show all') + '</button></div><div id="' + id + '-table">' + (rows.length ? '<table><thead><tr><th>Stock item</th><th>On hand</th><th>Available</th><th>Reserved</th><th>Unit price (PHP)</th><th>Stock value (PHP)</th><th>Status</th></tr></thead><tbody>' + rows.map(item => {
      const available = Number(item.onHand || 0) - Number(item.reserved || 0);
      const low = available <= Number(item.reorderPoint || 0);
      return '<tr class="' + (low ? 'stock-low' : '') + '"><td><strong>' + escapeHTML(item.name) + '</strong></td><td>' + inventoryQuantity(item.onHand, item.unit) + '</td><td>' + inventoryQuantity(available, item.unit) + '</td><td>' + inventoryQuantity(item.reserved, item.unit) + '</td><td>' + requestMoney(item.usualPrice || 0) + ' / ' + escapeHTML(item.unit || 'kg') + '</td><td>' + requestMoney(Number(item.onHand || 0) * Number(item.usualPrice || 0)) + '</td><td><span class="stock-status ' + (low ? 'stock-status-low' : 'stock-status-ok') + '">' + (low ? 'Reorder soon' : 'Available') + '</span></td></tr>';
    }).join('') + '</tbody></table>' : '<p class="muted">No stock items in this bucket.</p>') + '</div></section>';
  }).join('');
}
let managedInventory = [];
const inventorySort = { key: 'order', direction: 1 };
function sortedInventory() {
  const value = item => {
    if (inventorySort.key === 'bucket') return item.itemType === 'DISH' ? 'Prepared dish' : item.category;
    if (inventorySort.key === 'display') return item.removed ? 'Removed' : item.visible ? 'Shown' : 'Hidden';
    if (['onHand', 'usualPrice'].includes(inventorySort.key)) return item.itemType === 'DISH' ? null : Number(item[inventorySort.key] || 0);
    if (inventorySort.key === 'order') return managedInventory.indexOf(item);
    return item.name;
  };
  return [...managedInventory].sort((a, b) => {
    const left = value(a), right = value(b);
    if (left === null || right === null) return left === right ? 0 : left === null ? 1 : -1;
    return (typeof left === 'number' ? left - right : String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' })) * inventorySort.direction;
  });
}
function inventorySortHeader() {
  return '<th scope="col">Order</th>' + [['name', 'Item'], ['bucket', 'Bucket'], ['onHand', 'Stock on hand'], ['usualPrice', 'Usual unit price'], ['display', 'Display']].map(([key, label]) => `<th scope="col" aria-sort="none"><button type="button" class="inventory-sort" data-inventory-sort="${key}">${label} <span aria-hidden="true">↕</span></button></th>`).join('') + '<th scope="col">Actions</th>';
}
function applyInventorySort() {
  const body = $('#inventory-management-list tbody');
  if (!body) return;
  const rows = new Map($$('[data-inventory-row]', body).map(row => [Number(row.dataset.inventoryRow), row]));
  sortedInventory().forEach(item => { if (rows.has(item.id)) body.append(rows.get(item.id)); });
  $$('[data-inventory-sort]').forEach(button => {
    const active = button.dataset.inventorySort === inventorySort.key;
    button.closest('th').setAttribute('aria-sort', active ? (inventorySort.direction === 1 ? 'ascending' : 'descending') : 'none');
    $('span', button).textContent = active ? (inventorySort.direction === 1 ? '↑' : '↓') : '↕';
  });
}
let inventoryManagementAvailable = false;
function updateInventoryFields() {
  const form = $('#inventory-item-form');
  const dish = form.elements.namedItem('itemType').value === 'DISH';
  form.elements.namedItem('itemType').disabled = Boolean(form.elements.namedItem('id').value);
  $('#inventory-raw-fields').hidden = dish;
  $('#inventory-raw-fields').disabled = dish;
}
function resetInventoryForm() {
  const form = $('#inventory-item-form');
  form.reset();
  form.elements.namedItem('id').value = '';
  updateInventoryFields();
  $('button[type="submit"]', form).textContent = 'Add item';
}
function lockInventoryManager() {
  const pending = store.get(key('pending', 'inventory-management'));
  $$('input, select, button', $('#inventory-management')).forEach(control => { control.disabled = !inventoryManagementAvailable || state.busy || Boolean(pending && !pending.blocked); });
  const submit = $('#inventory-item-form button[type="submit"]');
  $('#inventory-item-type').disabled = !inventoryManagementAvailable || state.busy || Boolean(pending && !pending.blocked) || Boolean($('#inventory-item-form input[name="id"]').value);
  submit.disabled = !inventoryManagementAvailable || state.busy;
  if (pending && !pending.blocked) submit.textContent = 'Retry pending change';
  if (pending?.blocked) submit.textContent = 'Save corrected entry';
}
async function loadInventoryManager() {
  const userId = state.user.id;
  let items;
  try {
    ({ items } = await api('/api/inventory/manage'));
  } catch (error) {
    if (state.user.id !== userId || !oversightRoles.includes(state.user.role)) return;
    inventoryManagementAvailable = false;
    managedInventory = [];
    $('#inventory-management-list').innerHTML = '';
    $('#inventory-management-status').textContent = error.status === 404
      ? 'Restart the app server (Ctrl+C, then npm start) to enable inventory management. Your stock overview remains available.'
      : `Inventory management could not load. Reopen Manage inventory to retry. ${error.message}`;
    lockInventoryManager();
    return;
  }
  if (state.user.id !== userId || !oversightRoles.includes(state.user.role)) return;
  if (!inventoryManagementAvailable) $('#inventory-management-status').textContent = '';
  inventoryManagementAvailable = true;
  managedInventory = items;
  const pendingInventory = store.get(key('pending', 'inventory-management'));
  if (pendingInventory?.body?.name && !$('#inventory-item-form').elements.namedItem('name').value) {
    const form = $('#inventory-item-form');
    for (const [name, value] of Object.entries(pendingInventory.body)) { const field = form.elements.namedItem(name); if (field) field.value = value; }
    updateInventoryFields();
  }
  const descriptions = { edit: 'Load this item into the form below to change its name or details.', hide: 'Hide this item from the stock overview. It stays available for operations.', show: 'Show this item in the stock overview again.', remove: 'Remove this item from active lists while keeping its history. You can restore it later.', restore: 'Return this removed item to active inventory.', history: 'Open the recorded prices for this item and how each one changed.' };
  const button = (item, action, label, content = label) => `<button type="button" class="secondary" data-inventory-id="${item.id}" data-inventory-action="${action}" title="${escapeHTML(descriptions[action])}" aria-label="${escapeHTML(label + ' ' + item.name)}">${content}</button>`;
  const eye = visible => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>${visible ? '' : '<path d="m3 3 18 18"/>'}</svg>`;
  $('#inventory-management-list').innerHTML = items.length ? '<table><thead><tr>' + inventorySortHeader() + '</tr></thead><tbody>' + items.map(item => {
    const history = item.itemType === 'DISH' ? '' : button(item, 'history', 'Price history');
    const actions = item.removed ? button(item, 'restore', 'Restore') : button(item, 'edit', 'Edit') + history + button(item, item.visible ? 'hide' : 'show', item.visible ? 'Hide' : 'Show', eye(item.visible)) + button(item, 'remove', 'Remove');
    const handle = item.removed ? '' : `<button type="button" class="inventory-drag secondary" data-inventory-drag="${item.id}" aria-label="Reorder ${escapeHTML(item.name)}. Drag or use Up and Down arrow keys." title="Drag up or down to reorder within this bucket. You can also focus this grip and use the Up/Down arrow keys.">⠿</button>`;
    const stock = item.itemType === 'DISH' ? '<span class="muted">Not stock tracked</span>' : inventoryQuantity(item.onHand, item.unit);
    const price = item.itemType === 'DISH' ? '<span class="muted">Not applicable</span>' : `${requestMoney(item.usualPrice)} / ${escapeHTML(item.unit || 'kg')}`;
    return `<tr data-inventory-row="${item.id}"><td>${handle}</td><td>${escapeHTML(item.name)}</td><td>${escapeHTML(item.itemType === 'DISH' ? 'Prepared dish' : item.category)}</td><td class="inventory-value">${stock}</td><td class="inventory-value">${price}</td><td>${item.removed ? 'Removed' : item.visible ? 'Shown' : 'Hidden'}</td><td class="inventory-actions">${actions}</td></tr>`;
  }).join('') + '</tbody></table>' : '<p class="muted">Add your first inventory item below.</p>';
  applyInventorySort();
  lockInventoryManager();
}
async function saveInventoryChange(body) {
  if (!inventoryManagementAvailable || state.busy || !oversightRoles.includes(state.user.role)) return;
  const storageKey = key('pending', 'inventory-management');
  const previous = store.get(storageKey);
  const pending = previous && !previous.blocked ? previous : { key: id(), body, path: '/api/inventory/manage', createdAt: previous?.createdAt || Date.now() };
  state.busy = true;
  $('#station-select').disabled = true;
  lockInventoryManager();
  let saved = false;
  try {
    store.set(storageKey, pending);
    await postAction('/api/inventory/manage', pending.key, pending.body);
    if (pending.body.action === 'move') {
      inventorySort.key = 'order';
      inventorySort.direction = 1;
    }
    store.set(storageKey, null);
    saved = true;
    resetInventoryForm();
    $('#inventory-management-status').textContent = 'Inventory updated.';
    await refreshStock();
    await loadInventoryManager();
  } catch (error) {
    if (!saved && !error.uncertain) store.set(storageKey, null);
    $('#inventory-management-status').textContent = saved ? 'Saved. Reopen Manage inventory to refresh the list.' : error.uncertain ? 'Change awaiting confirmation. Use Retry pending change before editing.' : error.message;
  } finally {
    state.busy = false;
    $('#station-select').disabled = false;
    lockInventoryManager();
    updateSyncStatus();
  }
}
let cookedBatches = [];
let cookedBatchesAvailable = false;
function displayAllocation() {
  const batch = cookedBatches.find(batch => batch.id === Number($('#display-batch').value));
  const text = $('#display-kilos').value.trim();
  const kilos = Number(text);
  const valid = Boolean(batch && /^\d+(\.\d+)?$/.test(text) && Number.isFinite(kilos) && kilos > 0 && kilos <= batch.standby);
  return { batch, kilos, valid };
}
async function loadCookedBatches() {
  const userId = state.user.id;
  let batches;
  try {
    ({ batches } = await api('/api/cooked-batches'));
  } catch (error) {
    if (state.user.id !== userId) return;
    cookedBatchesAvailable = false;
    cookedBatches = [];
    $('#cooked-batches').textContent = error.status === 404
      ? 'Restart the Tong server in its original PowerShell window (Ctrl+C, then npm start), then click Refresh batches to enable cooked batch allocation.'
      : `Cooked batches could not load. Click Refresh batches to retry. ${error.message}`;
    $('#display-batch').innerHTML = '<option value="">Cooked batches unavailable</option>';
    $('#display-input').textContent = 'Cooked batch allocation is unavailable until the server reconnects.';
    lockForm('display', false);
    return;
  }
  if (state.user.id !== userId) return;
  cookedBatchesAvailable = true;
  cookedBatches = batches;
  const select = $('#display-batch');
  const previous = select.value || store.get(key('draft', 'display'), {})['display-batch'];
  select.innerHTML = '<option value="">Choose a cooked batch</option>' + batches.filter(batch => batch.standby > 0).map(batch => `<option value="${batch.id}">${batchCode(batch.id)} · ${escapeHTML(batch.name)} · ${escapeHTML(batch.service)} · ${kg(batch.standby)} standby</option>`).join('');
  if (previous) select.value = previous;
  $('#cooked-batches').innerHTML = batches.length ? `<table><thead><tr><th>Batch / Dish</th><th>Service</th><th>Cooked (kg)</th><th>Display (kg)</th><th>Standby (kg)</th><th>Freezer (kg)</th><th>Valid</th></tr></thead><tbody>${batches.map(batch => `<tr><td>${batchCode(batch.id)} · ${escapeHTML(batch.name)}</td><td>${escapeHTML(batch.service)}</td><td>${kg(batch.cooked)}</td><td>${kg(batch.display)}</td><td>${kg(batch.standby)}</td><td>${kg(batch.freezer)}</td><td>${batch.standby >= 0 && Math.abs(batch.cooked - batch.display - batch.standby - batch.freezer) < 1e-8 ? 'Yes' : 'No'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No cooked batches yet. Kitchen cooking logs will appear here.</p>';
  updateSummary('display');
  lockForm('display', false);
}
function updateSummary(task) {
  availableHints();
  const form = document.getElementById(forms[task]);
  if (!form) return;
  if (task === 'request') return updateRequestSummary();
  if (task === 'display') {
    const { batch, kilos, valid } = displayAllocation();
    $('#display-input').textContent = batch ? `Cooked input: ${kg(batch.cooked)} · Already displayed: ${kg(batch.display)} · Standby: ${kg(batch.standby)} · Freezer: ${kg(batch.freezer)}` : 'Choose a batch logged by Kitchen.';
    $('.entry-summary', form).textContent = batch && valid ? `Display ${kg(kilos)} more · Total display: ${kg(batch.display + kilos)} · Standby: ${kg(batch.standby - kilos)} · Valid: Yes` : 'Valid: No · Choose a batch and enter positive display kilos within its standby quantity.';
    return;
  }
  if (task === 'service') {
    const leftover = $('input[name="event-kind"]:checked').value === 'LEFTOVER';
    $('#leftover-fields').hidden = !leftover;
    const discard = leftover && $('#service-decision').value === 'DISCARD';
    $('#reason-field').hidden = !discard;
    $('#service-reason').required = discard;
  }
  let text = '';
  const item = (selector) => (selector === '#service-item' || selector === '#batch-dish' ? state.bootstrap.dishes || [] : state.bootstrap.items).find((entry) => entry.id === Number($(selector).value))?.name || '';
  if (task === 'batch' && $('#raw-kilos').value) text = `${item('#batch-dish')} · ${item('#batch-item')} · ${kg($('#raw-kilos').value)} raw → ${kg($('#cooked-kilos').value)} cooked`;
  if (task === 'service' && $('#service-kilos').value) text = `${$('input[name="event-kind"]:checked').nextElementSibling.textContent} · ${item('#service-item')} · ${kg($('#service-kilos').value)}`;
  if (task === 'delivery') text = deliveryRows().filter((row) => row.name.trim() && Number(row.kilos) > 0).map((row) => `${row.name.trim()} ${kg(row.kilos)}`).join(' · ');
  $('.entry-summary', form).textContent = text ? `${text} · ${$('#current-service').selectedOptions[0].textContent}` : 'Enter quantities to prepare this entry.';
}
async function setTask(task, focus = true) {
  if (state.busy) return;
  if (['request', 'dishes', 'inventory', 'reports', 'valuation', 'people'].includes(task) && !oversightRoles.includes(state.user.role)) return;
  if (state.task === 'eod' || task === 'eod') resetEodPreview();
  state.task = task;
  store.set(`task:${state.user.id}`, task);
  const inOversight = task === 'override' || oversightTasks.includes(task);
  $$('[data-task]').forEach((button) => {
    const active = button.dataset.task === task || (button.dataset.task === 'override' && inOversight);
    if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  });
  $$('[data-panel]').forEach((panel) => panel.classList.toggle('active', panel.dataset.panel === task));
  $('#task-title').textContent = titles[task];
  $('#refresh-stock').hidden = task !== 'overview';
  $('#manage-inventory').hidden = task !== 'overview' || !oversightRoles.includes(state.user.role);
  $('#print-eod').hidden = task !== 'eod' || $('#eod-results').hidden;
  $$('[data-page-action]').forEach(button => {
    button.hidden = button.dataset.pageAction !== task || (button.id === 'toggle-payment-form' && state.user.role !== 'ACCOUNTANT');
  });
  if (task === 'override') $('#override-task').value = '';
  $('#return-to-override').classList.toggle('hidden', !oversightRoles.includes(state.user.role) || !oversightTasks.includes(task));
  if (forms[task] && focus) $('select, input:not([type=radio]), button', document.getElementById(forms[task]))?.focus();
  try {
    if (task === 'activity') await loadActivity();
    if (task === 'request') await loadRequests();
    if (task === 'service') await loadCookedBatches();
    if (task === 'overview') await loadOverview();
    if (task === 'inventory') await loadInventoryManager();
    if (task === 'dishes') await loadDishStatus();
    if (task === 'payments') await loadPayments();
    if (task === 'payments') await loadPayables();
    if (task === 'approvals') await loadApprovals();
    if (task === 'reports') await loadEodInbox();
    if (task === 'reports') await loadReports();
    if (task === 'valuation') await loadValuation();
    if (task === 'prices') await loadPrices();
    if (task === 'backup') await loadBackups();
    if (task === 'people') await loadPeople();
  } catch (error) { feedback(`Could not refresh ${titles[task].toLowerCase()}. ${error.message}`, true); }
}
function confirmAction(message, label = 'Confirm') {
  const dialog = $('#confirm-dialog');
  $('#confirm-message').textContent = message;
  $('button[value=confirm]', dialog).textContent = label;
  dialog.returnValue = '';
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
    dialog.showModal();
  });
}
function payload(task) {
  const service = $('#current-service').value;
  if (task === 'display') {
    const { batch, kilos, valid } = displayAllocation();
    if (!valid) throw new Error('Choose a cooked batch and enter positive display kilos within its standby quantity.');
    return { path: `/api/batches/${batch.id}/display`, body: { kilos } };
  }
  if (task === 'request') return { path: '/api/requests', body: { service, notes: $('#request-notes').value, items: requestItemsPayload() } };
  if (task === 'delivery') {
    const names = new Set();
    const items = deliveryRows().map((row) => {
      const name = row.name.trim().replace(/\s+/g, ' ');
      if (!name || !Number.isFinite(Number(row.kilos)) || Number(row.kilos) <= 0) throw new Error('Choose or type a food and enter positive accepted kilos for each row.');
      const normalized = name.toLocaleLowerCase();
      if (names.has(normalized)) throw new Error(`Combine ${name} into one row to avoid counting it twice.`);
      names.add(normalized);
      const stock = state.bootstrap.items.find((item) => item.name.toLocaleLowerCase() === normalized);
      return { ...(stock ? { stockItemId: stock.id } : { name }), category: row.category, kilos: Number(row.kilos), acceptedKilos: Number(row.kilos), rejectedKilos: 0 };
    });
    if (!items.length) throw new Error('Enter accepted kilos for at least one item.');
    return { path: '/api/deliveries', body: { supplierName: $('#supplier-name').value.trim(), photoPath: $('#delivery-photo').value, items } };
  }
  if (task === 'batch') {
    const rawKilos = Number($('#raw-kilos').value), cookedKilos = Number($('#cooked-kilos').value), freezerKilos = Number($('#freezer-kilos').value);
    if (freezerKilos > cookedKilos) throw new Error('Freezer kilos cannot exceed cooked kilos.');
    const stock = state.bootstrap.items.find((item) => item.id === Number($('#batch-item').value));
    const dish = (state.bootstrap.dishes || []).find(dish => dish.id === Number($('#batch-dish').value));
    if (!dish || !stock) throw new Error('Choose a prepared dish and a raw material.');
    if (rawKilos > stock.onHand - stock.reserved) throw new Error('Raw kilos exceed available stock. Adjust the quantity or refresh availability.');
    return { path: '/api/batches', body: { stockItemId: stock.id, dishId: dish.id, rawKilos, cookedKilos, freezerKilos, service } };
  }
  const kind = $('input[name="event-kind"]:checked').value;
  const decision = kind === 'LEFTOVER' ? $('#service-decision').value : '';
  return { path: '/api/service-logs', body: { kind, stockItemId: Number($('#service-item').value), kilos: Number($('#service-kilos').value), service, decision, reason: decision === 'DISCARD' ? $('#service-reason').value.trim() : '' } };
}
async function refreshStock() {
  const { items, dishes } = await api('/api/inventory');
  if (dishes) state.bootstrap.dishes = dishes;
  state.bootstrap.items = normalizeStockItems(items);
  populateStockOptions();
  availableHints();
  renderStockOverview();
  if (state.task === 'dishes') await loadDishStatus();
  else if (state.user && ['KITCHEN', 'WAITER', 'MANAGER', 'OWNER'].includes(state.user.role)) await loadCookedBatches();
}
async function submitEntry(event, task) {
  event.preventDefault();
  if (state.busy) return;
  const form = event.target;
  let pending = store.get(key('pending', task));
  const originalCreatedAt = pending?.createdAt;
  if (pending?.blocked) pending = null;
  state.busy = true;
  $('#station-select').disabled = true;
  $('#current-service').disabled = true;
  formError(form, '');
  try {
    if (!pending) {
      const entry = payload(task);
      const summary = $('.entry-summary', form).textContent;
      const quantities = [entry.body.kilos, entry.body.rawKilos, ...(entry.body.items || []).map((item) => item.kilos)].filter(Number.isFinite);
      if ((entry.body.decision === 'DISCARD' || quantities.some((quantity) => quantity >= 50)) && !await confirmAction(`${summary}${entry.body.decision === 'DISCARD' ? ' · Discard: ' + entry.body.reason : ''}. Save this entry?`, 'Save entry')) return;
      pending = { ...entry, body: { ...entry.body, deviceId }, draft: fieldValues(form), key: id(), summary, createdAt: originalCreatedAt || Date.now() };
      store.set(key('pending', task), pending);
    }
    lockForm(task, true);
    const result = await api(pending.path, { method: 'POST', headers: { 'idempotency-key': pending.key }, body: JSON.stringify({ ...pending.body, deviceId: pending.body.deviceId || deviceId }) });
    store.set(key('pending', task), null);
    let undo = result.receipt ? { path: `/api/custody/${result.receipt.id}/undo`, key: id() } : { path: `/api/requests/${result.request.id}/cancel`, key: id() };
    const previous = fieldValues(form);
    form.reset();
    // Keep context for rapid repeated entries; quantities and notes must be entered again.
    $$('.item-select, .dish-select', form).forEach((field) => { field.value = previous[field.id]; });
    if (task === 'service') $$('input[name="event-kind"]', form).find((field) => field.value === previous.eventKind).checked = true;
    if (task === 'delivery') { renderDeliveryRows(); $('#supplier-name').value = previous['supplier-name']; }
    if (task === 'request') renderRequestRows();
    saveDraft(form, task);
    updateSummary(task);
    feedback(`Saved: ${pending.summary}`, false, undo);
    const focusTarget = $('input[type=number]', form);
    lockForm(task, false);
    focusTarget?.focus();
    if (focusTarget && window.matchMedia('(max-width: 800px)').matches) focusTarget.scrollIntoView({ block: 'center' });
    try { await refreshStock(); if (task === 'request') await loadRequests(); } catch { feedback(`Saved: ${pending.summary}. Availability could not refresh.`, false, undo); }
  } catch (error) {
    if (!error.uncertain) store.set(key('pending', task), null);
    formError(form, error.message);
    if (error.status === 409) { try { await refreshStock(); } catch { /* Keep the form available for recovery. */ } }
  } finally {
    state.busy = false;
    $('#station-select').disabled = false;
    $('#current-service').disabled = false;
    lockForm(task, false);
    updateSyncStatus();
  }
}
async function postAction(path, actionKey = id(), body = {}) {
  const existing = pendingSync.entries().find(entry => entry.key === actionKey);
  const storageKey = existing ? existing.storageKeys[0].slice(5) : key('pending', `action:${actionKey}`);
  const previous = store.get(storageKey);
  const pending = { ...previous, key: actionKey, path, body, createdAt: previous?.createdAt || Date.now() };
  store.set(storageKey, pending);
  try {
    const result = await api(path, { method: 'POST', headers: { 'idempotency-key': actionKey }, body: JSON.stringify(body) });
    store.set(storageKey, null);
    return result;
  } catch (error) { if (!error.uncertain) store.set(storageKey, null); throw error; }
  finally { updateSyncStatus(); }
}
async function undoEntry(action, button) {
  if (state.busy) return;
  state.busy = true;
  button.disabled = true;
  $('#station-select').disabled = true;
  try {
    await postAction(action.path, action.key, { deviceId });
    store.set(`last-undo:${state.user.id}`, null);
    feedback(action.path.includes('/requests/') ? 'Draft request cancelled.' : 'Entry undone. The original receipt remains in history.');
    try { await refreshStock(); await loadActivity(); if (oversightRoles.includes(state.user.role)) await loadRequests(); } catch { feedback('Entry undone. History could not refresh; reopen Recent activity to retry.'); }
  } catch (error) {
    if (!error.uncertain) store.set(`last-undo:${state.user.id}`, null);
    feedback(error.message, true, error.uncertain ? action : null);
  }
  finally { button.disabled = false; state.busy = false; $('#station-select').disabled = false; }
}
async function loadRequests() {
  if (!oversightRoles.includes(state.user.role)) return;
  const { requests } = await api('/api/requests');
  $('#requests').innerHTML = requests.length ? `<table><thead><tr><th>Request</th><th>Requested by</th><th>Service / quantity</th><th>Overall cost</th><th>Status</th><th>Action</th></tr></thead><tbody>${requests.map((request) => {
    const actions = [];
    if (request.status === 'DRAFT' && ['MANAGER', 'OWNER'].includes(state.user.role)) actions.push(`<button class="secondary" data-request="${request.id}" data-action="approve">Approve</button>`);
    if (request.status === 'APPROVED' && oversightRoles.includes(state.user.role)) actions.push(`<button class="secondary" data-request="${request.id}" data-action="reserve">Reserve stock</button>`);
    if (oversightRoles.includes(state.user.role)) {
      const ready = request.status === 'PENDING_FULFILLMENT';
      const explanation = request.status === 'DRAFT' ? 'Awaiting approval' : request.status === 'APPROVED' ? 'Awaiting stock reservation' : '';
      actions.push(`<button class="secondary" data-request="${request.id}" data-action="received" ${ready ? '' : 'disabled'} title="${escapeHTML(explanation)}">Mark received</button>`);
    }
    if (request.status === 'DRAFT' && oversightRoles.includes(state.user.role)) actions.push(`<button class="text-button" data-request="${request.id}" data-action="cancel">Cancel request</button>`);
    return `<tr><td>${escapeHTML(request.reference)}</td><td>${escapeHTML(request.requested_by_name)}</td><td>${escapeHTML(request.service)} · ${Number(request.kilos)} in item units</td><td>${request.total_cost == null ? '—' : requestMoney(request.total_cost)}</td><td>${escapeHTML(request.status.replaceAll('_', ' '))}</td><td>${actions.join(' ')}</td></tr>`;
  }).join('')}</tbody></table>` : '<p class="muted">No requests yet.</p>';
  $$('[data-request]').forEach((button) => button.addEventListener('click', async () => {
    if (state.busy) return;
    if (button.disabled) return;
    state.busy = true;
    button.disabled = true;
    $('#station-select').disabled = true;
    try {
      if (button.dataset.action === 'cancel' && !await confirmAction('Cancel this draft request?', 'Cancel request')) return;
      button.dataset.key ||= id();
      await postAction(`/api/requests/${button.dataset.request}/${button.dataset.action}`, button.dataset.key);
      const messages = { cancel: 'cancelled', approve: 'approved', reserve: 'stock reserved', received: 'marked received' };
      feedback(`Request ${messages[button.dataset.action] || button.dataset.action}.`);
      await loadRequests(); await refreshStock();
    } catch (error) { feedback(error.message, true); }
    finally { button.disabled = false; state.busy = false; $('#station-select').disabled = false; }
  }));
}
let approvalLoad = 0;
async function loadApprovals() {
  if (!oversightRoles.includes(state.user.role)) return;
  const userId = state.user.id;
  const load = ++approvalLoad;
  const list = $('#approvals-list');
  const status = $('#approvals-status');
  list.replaceChildren();
  status.textContent = 'Loading approvals…';
  let results;
  try {
    results = await Promise.all([api('/api/requests'), api('/api/purchases'), api('/api/payments')]);
  } catch (error) {
    if (load === approvalLoad && state.user.id === userId) status.textContent = 'Could not load approvals. Use Refresh approvals to try again.';
    throw error;
  }
  if (load !== approvalLoad || state.user.id !== userId) return;
  const [{ requests }, { purchases }, { payments }] = results;
  const money = (value) => Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const entries = [
    ...requests.filter((entry) => ['DRAFT', 'APPROVED'].includes(entry.status)).map((entry) => ({
      ...entry, kind: 'requests', label: 'Stock request', action: entry.status === 'DRAFT' ? 'approve' : 'reserve',
      button: entry.status === 'DRAFT' ? 'Approve request' : 'Reserve stock',
      detail: `${entry.requested_by_name} · ${entry.service} · ${kg(entry.kilos)}`
    })),
    ...purchases.filter((entry) => entry.status === 'PENDING_APPROVAL').map((entry) => ({
      ...entry, kind: 'purchases', label: 'Purchase request', action: 'approve', button: 'Approve purchase',
      detail: `${entry.prepared_by_name} · ${entry.supplier_name || 'No supplier specified'} · Estimate ${money(entry.total_estimate)} · Authorized with 5% allowance: ${money(entry.authorization_limit)}`
    })),
    ...payments.filter((entry) => entry.status === 'PENDING_APPROVAL').map((entry) => ({
      ...entry, kind: 'payments', label: 'Payment', action: 'approve', button: 'Approve payment',
      detail: `${entry.prepared_by_name} · ${entry.purchase_reference} · ${money(entry.amount)} · ${entry.method}`
    }))
  ];
  status.textContent = entries.length ? `${entries.length} item${entries.length === 1 ? '' : 's'} to review.` : 'All clear. No pending approvals or stock reservations.';
  list.innerHTML = entries.map((entry, index) => {
    const ownEntry = entry.kind !== 'requests' && entry.prepared_by === userId;
    return `<article class="receipt"><h3>${escapeHTML(entry.label)} · ${escapeHTML(entry.reference)}</h3><p>${escapeHTML(entry.detail)}</p><p class="small">${entry.action === 'reserve' ? 'Approved · awaiting stock reservation' : 'Awaiting approval'}</p>${ownEntry ? '<p class="muted">Another manager or owner must approve this entry because you prepared it.</p>' : ''}<div class="actions"><button class="primary" data-approval-index="${index}" ${ownEntry ? 'disabled' : ''}>${entry.button}</button></div></article>`;
  }).join('');
  $$('[data-approval-index]', list).forEach((button) => button.addEventListener('click', async () => {
    if (state.busy || state.user.id !== userId) return;
    const entry = entries[Number(button.dataset.approvalIndex)];
    state.busy = true;
    button.disabled = true;
    $('#station-select').disabled = true;
    $('#refresh-approvals').disabled = true;
    try {
      if (!await confirmAction(`${entry.reference} · ${entry.detail}. ${entry.button}?`, entry.button)) return;
      await postAction(`/api/${entry.kind}/${entry.id}/${entry.action}`, button.dataset.key ||= id());
      feedback(`${entry.reference}: ${entry.action === 'reserve' ? 'stock reserved' : 'approved'}.`);
      try { await loadApprovals(); }
      catch { feedback(`${entry.reference} saved. Refresh approvals to update the list.`); }
    } catch (error) {
      feedback(error.message, true);
    } finally {
      state.busy = false;
      button.disabled = false;
      $('#station-select').disabled = false;
      $('#refresh-approvals').disabled = false;
    }
  }));
}
let approvedPaymentPurchases = [];
let paymentPage = 1;
let paymentLoad = 0;
function lockPaymentForm() {
  const pending = store.get(key('pending', 'payment'));
  $$('input, select, button', $('#payment-form')).forEach(control => { control.disabled = state.busy || Boolean(pending && !pending.blocked); });
  const submit = $('#payment-form button[type="submit"]');
  submit.disabled = state.busy;
  submit.textContent = pending && !pending.blocked ? 'Retry saved payment' : 'Record payment';
}
function setPaymentFormOpen(open) {
  const visible = open && state.user.role === 'ACCOUNTANT';
  $('#payment-form').hidden = !visible;
  $('#toggle-payment-form').setAttribute('aria-expanded', String(visible));
  $('#toggle-payment-form').textContent = visible ? 'Close payment form' : 'Record payment';
  if (visible) $('#payment-purchase').focus();
}
function paymentPurchaseMatches(value) {
  const query = value.trim().toLowerCase();
  return approvedPaymentPurchases.filter(purchase => `${purchase.reference} ${purchase.supplier_name || ''}`.toLowerCase().includes(query))
    .sort((a, b) => Number(b.reference.toLowerCase().startsWith(query)) - Number(a.reference.toLowerCase().startsWith(query)) || a.reference.localeCompare(b.reference));
}
function updatePaymentPurchaseMatches() {
  const input = $('#payment-purchase');
  const matches = paymentPurchaseMatches(input.value);
  input.setCustomValidity('');
  $('#payment-purchase-options').innerHTML = matches.map(purchase => `<option value="${escapeHTML(purchase.reference)}">${escapeHTML(purchase.supplier_name || '')} · Authorized up to ${Number(purchase.authorization_limit ?? purchase.total_estimate ?? 0).toFixed(2)}</option>`).join('');
  const exact = matches.find(purchase => purchase.reference.toLowerCase() === input.value.trim().toLowerCase());
  $('#payment-purchase-match').textContent = exact ? `Selected: ${exact.reference} · ${exact.supplier_name || ''}` : input.value.trim() && matches.length ? `Closest match: ${matches[0].reference} · ${matches[0].supplier_name || ''}. Select a suggested purchase to confirm.` : matches.length ? 'Type a purchase reference or supplier to find a match.' : 'No approved purchases match.';
}
async function loadPayments(page = paymentPage) {
  const load = ++paymentLoad;
  const userId = state.user.id;
  const from = $('#payment-from').value, to = $('#payment-to').value;
  const amount = $('#payment-filter-amount').value, method = $('#payment-filter-method').value, paymentStatus = $('#payment-status-select').value;
  if (from && to && from > to) { $('#payments').innerHTML = ''; $('#payments-previous').disabled = true; $('#payments-next').disabled = true; $('#payments-page').textContent = ''; $('#payment-filter-status').textContent = 'From must be on or before To.'; return; }
  $('#payments-previous').disabled = true;
  $('#payments-next').disabled = true;
  $('#payments').innerHTML = '';
  $('#payments-page').textContent = 'Loading…';
  const query = new URLSearchParams({ page: String(page) });
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  if (amount !== '') query.set('amount', amount);
  if (method) query.set('method', method);
  if (paymentStatus) query.set('status', paymentStatus);
  const [{ payments, page: currentPage, totalPages, total }, { purchases }] = await Promise.all([api(`/api/payments?${query}`), api('/api/purchases?status=APPROVED')]);
  if (state.user.id !== userId || load !== paymentLoad) return;
  paymentPage = currentPage;
  $('#payments-page').textContent = `Page ${currentPage} of ${totalPages}`;
  $('#payments-previous').disabled = currentPage <= 1;
  $('#payments-next').disabled = currentPage >= totalPages;
  approvedPaymentPurchases = purchases.filter(purchase => purchase.status === 'APPROVED');
  const pendingPayment = store.get(key('pending', 'payment'));
  if (pendingPayment && !$('#payment-purchase').value && state.user.role === 'ACCOUNTANT') {
    $('#payment-purchase').value = approvedPaymentPurchases.find(purchase => purchase.id === pendingPayment.body.purchaseRequestId)?.reference || pendingPayment.purchaseReference || '';
    $('#payment-amount').value = pendingPayment.body.amount;
    $('#payment-method').value = pendingPayment.body.method;
    $('#payment-proof').value = pendingPayment.body.proofPhoto || '';
    setPaymentFormOpen(true);
  }
  lockPaymentForm();
  $('#toggle-payment-form').hidden = state.task !== 'payments' || state.user.role !== 'ACCOUNTANT';
  if (state.user.role !== 'ACCOUNTANT') setPaymentFormOpen(false);
  updatePaymentPurchaseMatches();
  $('#payment-filter-status').textContent = `${payments.length} of ${total} payment records shown. Dates use Asia/Manila.`;
  if (state.user.role === 'ACCOUNTANT') {
    $('#payment-form h3').textContent = `Record payment (5% allowance included)`;
  }
  $('#payments').innerHTML = payments.length ? `<table><thead><tr><th>Payment</th><th>Date</th><th>Purchase</th><th>Amount</th><th>Method</th><th>Status</th><th>Action</th></tr></thead><tbody>${payments.map((payment) => {
    const action = payment.status === 'PENDING_APPROVAL' && ['MANAGER', 'OWNER'].includes(state.user.role)
      ? `<button class="secondary" data-payment="${payment.id}" data-action="approve">Approve payment</button>`
      : payment.status === 'APPROVED' && state.user.role === 'ACCOUNTANT'
        ? `<button class="secondary" data-payment="${payment.id}" data-action="release">Release money</button>`
        : '';
    const remaining = Math.max(0, Number(payment.authorization_limit || 0) - Number(payment.payment_total || 0));
    return `<tr><td>${escapeHTML(payment.reference)}</td><td>${escapeHTML(new Date(payment.created_at).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila' }))}</td><td>${escapeHTML(payment.purchase_reference)}</td><td>${Number(payment.amount).toFixed(2)}</td><td>${escapeHTML(payment.method)}</td><td>${escapeHTML(payment.status.replaceAll('_', ' '))}<br><small>Remaining: ${remaining.toFixed(2)}</small></td><td>${action}</td></tr>`;
  }).join('')}</tbody></table>` : `<p class="muted">${from || to || amount !== '' || method ? 'No payments match these filters.' : 'No payments recorded yet.'}</p>`;
  $$('[data-payment]').forEach((button) => button.addEventListener('click', async () => {
    if (state.busy) return;
    state.busy = true;
    button.disabled = true;
    try {
      await postAction(`/api/payments/${button.dataset.payment}/${button.dataset.action}`, button.dataset.key ||= id());
      feedback(button.dataset.action === 'approve' ? 'Payment approved.' : 'Payment released.');
      await loadPayments();
    } catch (error) { feedback(error.message, true); }
    finally { state.busy = false; }
  }));
}
$('#payment-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (state.busy) return;
  const error = $('#payment-error');
  error.classList.add('hidden');
  state.busy = true;
  const button = $('button[type="submit"]', event.target);
  button.disabled = true;
  try {
    let pending = store.get(key('pending', 'payment'));
    if (!pending || pending.blocked) {
      const purchase = approvedPaymentPurchases.find(purchase => purchase.reference.toLowerCase() === $('#payment-purchase').value.trim().toLowerCase());
      if (!purchase) throw new Error('Choose an approved purchase from the matching suggestions.');
      pending = { key: id(), path: '/api/payments', purchaseReference: purchase.reference, createdAt: pending?.createdAt || Date.now(), body: {
        purchaseRequestId: purchase.id,
        amount: Number($('#payment-amount').value),
        method: $('#payment-method').value,
        proofPhoto: $('#payment-proof').value.trim()
      } };
      store.set(key('pending', 'payment'), pending);
    }
    await postAction(pending.path, pending.key, pending.body);
    store.set(key('pending', 'payment'), null);
    event.target.reset();
    setPaymentFormOpen(false);
    feedback('Payment recorded and sent for approval.');
    await loadPayments(1);
  } catch (apiError) {
    if (!apiError.uncertain) store.set(key('pending', 'payment'), null);
    error.textContent = apiError.message;
    error.classList.remove('hidden');
  } finally {
    state.busy = false;
    lockPaymentForm();
    updateSyncStatus();
  }
});
$('#payment-purchase').addEventListener('input', updatePaymentPurchaseMatches);
$('#toggle-payment-form').addEventListener('click', () => { if (!state.busy) setPaymentFormOpen($('#payment-form').hidden); });
$('#toggle-payment-filter').addEventListener('click', () => {
  const filter = $('#payment-filter');
  filter.hidden = !filter.hidden;
  $('#toggle-payment-filter').setAttribute('aria-expanded', String(!filter.hidden));
  $('#toggle-payment-filter').textContent = filter.hidden ? 'Filter payments' : 'Hide filters';
});
$('#payment-filter').addEventListener('submit', event => {
  event.preventDefault();
  loadPayments(1).catch(error => { $('#payments').innerHTML = ''; $('#payment-filter-status').textContent = error.message; });
});
$('#clear-payment-filter').addEventListener('click', () => {
  $('#payment-filter').reset();
  loadPayments(1).catch(error => { $('#payments').innerHTML = ''; $('#payment-filter-status').textContent = error.message; });
});
$('#payments-previous').addEventListener('click', () => { if (!state.busy && paymentPage > 1) loadPayments(paymentPage - 1).catch(error => feedback(error.message, true)); });
$('#payments-next').addEventListener('click', () => { if (!state.busy) loadPayments(paymentPage + 1).catch(error => feedback(error.message, true)); });
function populateActivityFilters() {
  const receipts = state.activityReceipts;
  const person = $('#activity-person').value;
  const personReceipts = person ? receipts.filter(receipt => receipt.actor_id === person) : receipts;
  const people = new Map((state.bootstrap?.users || []).map(user => [user.id, user.name]));
  receipts.forEach(receipt => { if (!people.has(receipt.actor_id)) people.set(receipt.actor_id, receipt.actor_name || receipt.actor_id); });
  const readable = value => value.replaceAll('_', ' ').toLowerCase().replace(/^./, letter => letter.toUpperCase());
  for (const [selector, all, options] of [
    ['#activity-person', 'All people', [...people]],
    ['#activity-user-id', 'All users', [...people].map(([userId, name]) => [userId, `${userId} (${name})`])],
    ['#activity-action', 'All actions', [...new Set(personReceipts.map(receipt => receipt.action))].map(value => [value, readable(value)])]
  ]) {
    const select = $(selector), previous = selector === '#activity-user-id' ? person : select.value;
    select.innerHTML = `<option value="">${all}</option>` + options.sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => `<option value="${escapeHTML(value)}">${escapeHTML(label)}</option>`).join('');
    const available = options.some(([value]) => value === previous);
    const keepMissing = !person || selector !== '#activity-action';
    // Keep missing selections only when they are not constrained to a person's history.
    if (previous && !available && keepMissing) select.innerHTML += `<option value="${escapeHTML(previous)}">${escapeHTML(readable(previous))}</option>`;
    select.value = available || keepMissing ? previous : '';
  }
}
function renderActivity() {
  const from = $('#activity-from').value ? new Date($('#activity-from').value).getTime() : -Infinity;
  const to = $('#activity-to').value ? new Date($('#activity-to').value).getTime() : Infinity;
  if (Number.isNaN(from) || Number.isNaN(to) || from > to) {
    $('#activity-filter-status').textContent = 'Enter a valid time range. The From time must be earlier than or equal to the To time.';
    return;
  }
  const person = $('#activity-person').value;
  const action = $('#activity-action').value, service = $('#activity-service').value;
  // shortcut: filters cover the latest 200 receipts, move filtering to the API when full-history search is needed.
  const filtered = state.activityReceipts.filter((receipt) => {
    const timestamp = new Date(receipt.created_at).getTime();
    return timestamp >= from && timestamp <= to && (!person || receipt.actor_id === person) && (!action || receipt.action === action) && (!service || receipt.service === service);
  });
  const reversed = new Set(state.activityReceipts.filter((receipt) => receipt.reversed).map((receipt) => receipt.id));
  $('#activity-filter-status').textContent = `${filtered.length} of ${state.activityReceipts.length} receipt${state.activityReceipts.length === 1 ? '' : 's'} shown.`;
  $('#activity').innerHTML = filtered.length ? filtered.map((receipt) => {
    const eligible = receipt.reversible && !reversed.has(receipt.id) && (receipt.actor_id === state.user.id || ['OWNER', 'MANAGER'].includes(state.user.role));
    return `<article class="receipt ${reversed.has(receipt.id) ? 'reversed' : ''}"><h3>${escapeHTML(receipt.action.replaceAll('_', ' '))} · ${kg(receipt.kilos)}${reversed.has(receipt.id) ? ' · Undone' : ''}</h3><p>${escapeHTML(receipt.actor_name || receipt.actor_id)} · ${escapeHTML(receipt.source_reference)} · ${escapeHTML(receipt.station)}${receipt.service ? ` · ${escapeHTML(receipt.service)}` : ''}</p><p class="small">${escapeHTML(new Date(receipt.created_at).toLocaleString())} · ${escapeHTML(receipt.receipt_number)}${receipt.correction_of ? ` · Linked to receipt #${receipt.correction_of}` : ''}</p>${receipt.condition ? `<p>${escapeHTML(receipt.condition)}</p>` : ''}<div class="actions">${eligible ? `<button class="secondary" data-undo="${receipt.id}">Undo entry</button>` : ''}${!receipt.correction_of ? `<button class="text-button" data-correct="${receipt.id}">Add correction note</button>` : ''}</div></article>`;
  }).join('') : `<p class="card muted">${state.activityReceipts.length ? 'No receipts match these filters.' : 'No activity yet. Saved handoffs will appear here.'}</p>`;
  $$('[data-undo]').forEach((button) => button.addEventListener('click', async () => {
    if (state.busy) return;
    if (await confirmAction('Undo this entry? Its original receipt will stay in history.', 'Undo entry')) { button.dataset.key ||= id(); await undoEntry({ path: `/api/custody/${button.dataset.undo}/undo`, key: button.dataset.key }, button); }
  }));
  $$('[data-correct]').forEach((button) => button.addEventListener('click', () => {
    state.correction = { receiptId: button.dataset.correct, key: id() };
    $('#correction-form').reset();
    $('#correction-note').readOnly = false;
    $('#cancel-correction').disabled = false;
    formError($('#correction-form'), '');
    $('#correction-dialog').showModal();
  }));
}
async function loadActivity() {
  const userId = state.user.id;
  const { receipts } = await api('/api/custody');
  if (state.user.id !== userId) return;
  state.activityReceipts = receipts;
  populateActivityFilters();
  renderActivity();
}
let eodLoad = 0;
let eodPreview = null;
let eodAttempt = null;
function resetEodPreview() {
  eodLoad++;
  eodPreview = null;
  $('#eod-results').hidden = true;
  $('#eod-results').classList.remove('eod-appear');
  $('#eod-submit-form').hidden = true;
  $('#eod-submit-form').classList.remove('eod-appear');
  $('#print-eod').hidden = true;
  $('#eod-status').textContent = '';
}
function updateAccountantPaymentMethods(restore = null) {
  const fieldset = $('fieldset[data-eod-role="ACCOUNTANT"]');
  const buttons = $$('[data-eod-method]', fieldset);
  const activeMethod = restore === null
    ? buttons.find(button => button.getAttribute('aria-selected') === 'true')?.dataset.eodMethod || ''
    : String(restore || '');
  for (const button of buttons) {
    const active = activeMethod === button.dataset.eodMethod;
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
    button.classList.toggle('selected', active);
    const panel = $(`[data-eod-method-panel="${button.dataset.eodMethod}"]`, fieldset);
    panel.hidden = !active;
    panel.classList.toggle('eod-appear', active);
    const input = $('[name]', panel);
    if (input) {
      input.disabled = !active || fieldset.hidden;
      input.required = active && !fieldset.hidden;
    }
  }
  $('#eod-active-payment-method').value = activeMethod;
}
function spoilageTable(entries) {
  return reportTable(entries, [['Source', 'source_reference'], ['Dish', 'name'], ['Quantity', 'kilos', kg], ['Reason', 'reason'], ['Service', 'service'], ['Status', 'reversed', value => value ? 'Reversed after submission' : 'Recorded']], 'No spoilage logs linked.');
}
function renderEodSpoilage(report) {
  const panel = $('#eod-spoilage');
  panel.hidden = !['WAITER', 'KITCHEN'].includes(report.role);
  const list = $('#eod-spoilage-options');
  list.innerHTML = '';
  if (panel.hidden) return;
  const saved = report.submission?.spoilage || [];
  const selected = new Set(saved.map(row => row.service_log_id));
  const options = report.spoilageOptions || [];
  const eligible = new Set(options.map(row => row.service_log_id));
  const rows = [...options, ...saved.filter(row => !eligible.has(row.service_log_id))];
  const locked = report.submission && report.submission.status !== 'CORRECTION_REQUESTED';
  list.innerHTML = rows.map(row => {
    const unavailable = !eligible.has(row.service_log_id);
    return `<label class="eod-spoilage-option"><input type="checkbox" data-spoilage-log="${row.service_log_id}" ${selected.has(row.service_log_id) && (locked || !unavailable) ? 'checked' : ''} ${locked || unavailable ? 'disabled' : ''}><span><strong>${escapeHTML(row.name)} · ${escapeHTML(kg(row.kilos))}</strong><br>${escapeHTML(row.reason)}<br><small>${escapeHTML(row.source_reference)} · ${escapeHTML(row.service || 'Unspecified service')}${row.reversed ? ' · Reversed' : ''}${unavailable && !locked ? ' · Unavailable; excluded from this correction' : ''}</small></span></label>`;
  }).join('') || '<p class="muted">No eligible spoilage logs for this date and service.</p>';
}
function eodHistoryHTML(history) {
  if (!history?.revisions?.length) return '';
  return `<section class="card"><h3>Saved EOD history</h3>${history.revisions.map(revision => {
    const stock = revision.stock_snapshot;
    const snapshot = revision.report_snapshot;
    const balances = stock ? `<p>Stock recorded at ${escapeHTML(revision.captured_at)}. This is a system snapshot, not a verified physical closing count. Freezer quantities are recorded allocations.</p>
      ${reportTable(stock.items, [['Item', 'name'], ['Unit', 'unit'], ['On hand', 'on_hand'], ['Reserved', 'reserved'], ['Available', 'available'], ['Freezer allocation', 'recorded_freezer_allocation']])}
      <h4>Cooked batch freezer allocations (kg)</h4>${reportTable(stock.batches, [['Batch', 'reference'], ['Dish', 'name'], ['Allocation (kg)', 'recorded_freezer_allocation']])}`
      : '<p>Historical stock balances unavailable. No current stock has been substituted.</p>';
    return `<details open><summary>Revision ${escapeHTML(revision.revision_number)}${revision.legacy_baseline ? ' - Legacy baseline (earlier history unavailable)' : ''} - ${escapeHTML(revision.captured_at)}</summary>
      <p>Submitted by ${escapeHTML(revision.actor_id)} - ${escapeHTML(snapshot.status)}${revision.legacy_baseline ? ' - Baseline captured on upgrade; original submission: ' + escapeHTML(snapshot.created_at) : ''}</p>
      ${Object.entries(snapshot.payload || {}).map(([key, value]) => `<p><strong>${escapeHTML(key)}:</strong> ${escapeHTML(typeof value === 'object' ? JSON.stringify(value) : value ?? '')}</p>`).join('')}
      ${snapshot.reviewer_note ? `<p>Saved review note: ${escapeHTML(snapshot.reviewer_note)}</p>` : ''}
      <h4>Submitted spoilage snapshot</h4>${spoilageTable(revision.spoilage_snapshot)}${balances}
      <h4>Review history</h4>${reportTable(history.reviews.filter(event => event.revision_id === revision.id), [['Action', 'action'], ['Reviewer', 'reviewer_id'], ['Note', 'note'], ['Time', 'created_at']])}</details>`;
  }).join('')}</section>`;
}
function renderEod(report) {
  const accountant = report.role === 'ACCOUNTANT';
  const description = {
    WAITER: 'Your recorded service and handoff activity for this date and service.',
    KITCHEN: 'Your cooking batches, service logs, and handoffs for this date and service.',
    ACCOUNTANT: 'Your payments and their approval and release status for this date.'
  }[report.role];
  $('#eod-description').textContent = `${description} Record operational activity separately before generating EOD.`;
  const totals = accountant
    ? `<div class="metrics eod-metrics"><div class="metric"><strong>${report.totals.count}</strong><span>Payments entered</span></div><div class="metric"><strong>${requestMoney(report.totals.amount)}</strong><span>Total amount</span></div><div class="metric"><strong>${report.totals.released}</strong><span>Released</span></div><div class="metric"><strong>${report.totals.pending}</strong><span>Awaiting approval</span></div></div>`
    : `<div class="metrics eod-metrics"><div class="metric"><strong>${report.totals.count}</strong><span>Entries</span></div><div class="metric"><strong>${kg(report.totals.kilos)}</strong><span>Recorded quantity</span></div><div class="metric"><strong>${report.totals.reversed}</strong><span>Reversed</span></div>${report.role === 'KITCHEN' ? `<div class="metric"><strong>${kg(report.kitchen.used_today)}</strong><span>Raw stock used</span></div><div class="metric"><strong>See saved snapshot</strong><span>Raw stock balances</span></div><div class="metric"><strong>${kg(report.kitchen.cooked_today)}</strong><span>Cooked today</span></div><div class="metric"><strong>${kg(report.kitchen.displayed_today)}</strong><span>Displayed today</span></div><div class="metric"><strong>See saved snapshot</strong><span>Freezer allocations</span></div><div class="metric"><strong>${report.kitchen.dishes_made}</strong><span>Dishes cooked</span></div><div class="metric"><strong>${report.kitchen.batches_made}</strong><span>Batches made</span></div>` : ''}</div>`;
  const rows = accountant
    ? reportTable(report.entries, [['Time', 'created_at', value => new Date(value).toLocaleTimeString()], ['Payment', 'reference'], ['Purchase', 'purchase_reference'], ['Supplier', 'supplier_name'], ['Amount', 'amount', requestMoney], ['Method', 'method'], ['Status', 'status'], ['Approved by', 'approved_by_name'], ['Released by', 'released_by_name']])
    : reportTable(report.entries, [['Time', 'created_at', value => new Date(value).toLocaleTimeString()], ['Activity', 'action', value => String(value || '').replaceAll('_', ' ')], ['Items', 'items', items => (items || []).map(item => `${item.name || 'Item'} ${kg(item.kilos)}`).join(', ') || '—'], ['Source', 'source_reference'], ['Service', 'service'], ['Quantity', 'kilos', kg], ['Details', 'condition'], ['Status', 'reversed', value => value ? 'Reversed' : 'Recorded']]);
  const deliveries = accountant && report.deliveries?.length ? `<h3>Deliveries received</h3><div class="table-card eod-table">${reportTable(report.deliveries, [['Time', 'created_at', value => new Date(value).toLocaleTimeString()], ['Supplier', 'supplier_name'], ['Reference', 'source_reference'], ['Accepted quantity', 'kilos', kg], ['Condition', 'condition']])}</div>` : '';
  $('#eod-results').innerHTML = `<div class="card"><div class="section-heading"><div><h3>${escapeHTML(report.role)} EOD</h3><p class="muted">${escapeHTML(report.date)} · ${escapeHTML(report.service)} · ${escapeHTML(state.user.name)}</p></div></div>${totals}<div class="table-card eod-table">${rows}</div>${deliveries}</div>`;
  if (!accountant && report.submission) $('#eod-results').insertAdjacentHTML('beforeend', `<div class="card"><h3>Submitted spoilage logs</h3><div class="table-card">${spoilageTable(report.submission.spoilage || [])}</div></div>`);
  if (report.submission?.history) $('#eod-results').insertAdjacentHTML('beforeend', eodHistoryHTML(report.submission.history));
  $('#eod-results').hidden = false;
  $('#eod-results').classList.remove('eod-appear');
  void $('#eod-results').offsetWidth;
  $('#eod-results').classList.add('eod-appear');
  $('#print-eod').hidden = false;
  const form = $('#eod-submit-form');
  form.hidden = false;
  form.classList.remove('eod-appear');
  void form.offsetWidth;
  form.classList.add('eod-appear');
  form.querySelectorAll('[data-eod-role]').forEach(fieldset => {
    fieldset.hidden = fieldset.dataset.eodRole !== report.role;
    fieldset.querySelectorAll('[name]').forEach(field => {
      field.disabled = fieldset.hidden;
      field.required = !fieldset.hidden && (report.role === 'WAITER' && ['clockIn','clockOut'].includes(field.name) || report.role === 'ACCOUNTANT' && field.name === 'variance');
      const saved = report.submission?.payload?.[field.name];
      field.value = saved ?? (field.name === 'spoiledFood' && Number(report.submission?.payload?.spoiledKilos) > 0 ? `${report.submission.payload.spoiledKilos} kg` : '');
    });
  });
  updateAccountantPaymentMethods(report.role === 'ACCOUNTANT' ? report.submission?.payload?.activePaymentMethod || report.submission?.payload?.paymentMethods?.split(',').at(-1) || '' : '');
  const submitted = report.submission && report.submission.status !== 'CORRECTION_REQUESTED';
  renderEodSpoilage(report);
  form.querySelector('button[type="submit"]').hidden = Boolean(submitted);
  form.querySelectorAll('[name]').forEach(field => { if (submitted && !field.closest('fieldset').hidden) field.disabled = true; });
  $$('[data-eod-method]', form).forEach(button => { button.disabled = Boolean(submitted); });
  $('#eod-review-note').hidden = !report.submission?.reviewer_note;
  $('#eod-review-note').textContent = report.submission?.reviewer_note ? `Correction requested by ${report.submission.reviewer_name || 'Manager/Owner'}: ${report.submission.reviewer_note}` : '';
  $('#eod-submit-status').textContent = report.submission ? `Report ${report.submission.reference} · ${report.submission.status.replaceAll('_', ' ')}${submitted ? '' : '. Update the requested fields and resubmit.'}` : '';
}
async function loadEod() {
  if (!['WAITER', 'KITCHEN', 'ACCOUNTANT'].includes(state.user.role)) return;
  resetEodPreview();
  const load = eodLoad;
  const userId = state.user.id;
  const date = $('#eod-date').value;
  const service = $('#eod-service').value;
  const isCurrent = () => load === eodLoad && state.user.id === userId && state.task === 'eod'
    && $('#eod-date').value === date && $('#eod-service').value === service;
  $('#eod-status').textContent = 'Generating your EOD…';
  try {
    const report = await api(`/api/eod?date=${encodeURIComponent(date)}&service=${encodeURIComponent(service)}`);
    if (!isCurrent()) return;
    renderEod(report);
    if (report.submission && report.submission.status !== 'CORRECTION_REQUESTED') eodAttempt = null;
    eodPreview = { userId, date: report.date, service: report.service };
    $('#eod-status').textContent = `${report.totals.count} recorded entr${report.totals.count === 1 ? 'y' : 'ies'}.`;
  } catch (error) {
    if (!isCurrent()) return;
    $('#eod-status').textContent = error.status === 404 ? 'EOD API is missing from the running TONG server. Stop the server, run npm start, then refresh the page.' : `Could not generate EOD. ${error.message}`;
  }
}
async function submitEod(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (state.busy) return;
  const preview = eodPreview;
  if (!preview || preview.userId !== state.user.id || state.task !== 'eod'
      || preview.date !== $('#eod-date').value || preview.service !== $('#eod-service').value) {
    resetEodPreview();
    $('#eod-status').textContent = 'Generate EOD for the selected date and service before submitting.';
    return;
  }
  const payload = Object.fromEntries(new FormData(form).entries());
  if (state.user.role === 'ACCOUNTANT') {
    const active = $('#eod-active-payment-method').value;
    if (!active) { $('#eod-submit-status').textContent = 'Choose a payment type or No payments before submitting.'; return; }
    const amountFields = { CASH: 'cashCount', BANK: 'bankTotal', GCASH: 'gcashTotal', OTHER: 'otherTotal' };
    const methods = active === 'NONE' ? ['NONE'] : Object.entries(amountFields).filter(([method, name]) => form.elements.namedItem(name).value !== '' || method === active).map(([method]) => method);
    payload.paymentMethods = methods.join(',');
    payload.activePaymentMethod = active;
    for (const name of Object.values(amountFields)) payload[name] = active === 'NONE' ? '' : form.elements.namedItem(name).value;
  }
  state.busy = true;
  $('#station-select').disabled = true;
  const filters = $$('#eod-filter input, #eod-filter select, #eod-filter button');
  filters.forEach(field => { field.disabled = true; });
  const button = $('button[type="submit"]', form);
  button.disabled = true;
  $('#eod-submit-status').textContent = 'Submitting EOD…';
  const spoilageLogIds = state.user.role === 'ACCOUNTANT' ? [] : $$('#eod-spoilage-options [data-spoilage-log]:checked:not(:disabled)').map(input => Number(input.dataset.spoilageLog));
  const body = JSON.stringify({ date: preview.date, service: preview.service, payload, spoilageLogIds });
  if (!eodAttempt || eodAttempt.userId !== preview.userId || eodAttempt.body !== body) eodAttempt = { userId: preview.userId, body, key: id() };
  try {
    const result = await api('/api/eod', { method: 'POST', headers: { 'x-user-id': preview.userId, 'idempotency-key': eodAttempt.key }, body });
    eodAttempt = null;
    $('#eod-submit-status').textContent = `${result.report.reference} submitted to Manager and Owner for review.`;
    await loadEod();
  } catch (error) { $('#eod-submit-status').textContent = `EOD was not submitted. ${error.message}`; }
  finally { state.busy = false; $('#station-select').disabled = false; button.disabled = false; filters.forEach(field => { field.disabled = false; }); }
}
function renderEodInbox(reports) {
  const pending = reports.filter(report => ['SUBMITTED', 'RESUBMITTED'].includes(report.status)).length;
  const alert = $('#reports-eod-alert');
  if (alert) {
    alert.hidden = pending === 0;
    $('#reports-eod-alert-text').textContent = `${pending} staff end-of-day report${pending === 1 ? '' : 's'} awaiting review.`;
  }
  const list = $('#eod-inbox-list');
  list.innerHTML = reports.length ? reports.map(report => {
    const payload = report.payload || {};
    const details = Object.entries(payload).map(([key, value]) => `<p><strong>${escapeHTML(key.replace(/[A-Z]/g, letter => ` ${letter.toLowerCase()}`))}:</strong> ${escapeHTML(value && typeof value === 'object' ? JSON.stringify(value) : value ?? '—')}</p>`).join('')
      + (report.role === 'ACCOUNTANT' ? '' : `<h4>Linked spoilage</h4><div class="table-card">${spoilageTable(report.spoilage || [])}</div>`);
    return `<article class="receipt"><h3>${escapeHTML(report.role)} EOD · ${escapeHTML(report.reference)}</h3><p>${escapeHTML(report.submitted_by_name)} · ${escapeHTML(report.report_date)} · ${escapeHTML(report.service)} · ${escapeHTML(report.status.replaceAll('_', ' '))}</p>${details}${eodHistoryHTML(report.history)}${report.reviewer_note ? `<p><strong>Previous review note:</strong> ${escapeHTML(report.reviewer_note)}</p>` : ''}${report.status === 'REVIEWED' ? '' : `<label>Review note<textarea data-eod-note="${report.id}" data-eod-revision="${report.history?.revisions?.[0]?.id || ''}" rows="2" maxlength="2000" placeholder="Required when requesting a correction"></textarea></label><div class="actions"><button type="button" class="secondary" data-eod-correction="${report.id}">Request correction</button><button type="button" class="primary" data-eod-review="${report.id}">Mark reviewed</button></div>`}</article>`;
  }).join('') : '<p class="muted">No EOD reports have been submitted yet.</p>';
  $$('[data-eod-correction]', list).forEach(button => button.addEventListener('click', () => reviewEod(button.dataset.eodCorrection, 'correction')));
  $$('[data-eod-review]', list).forEach(button => button.addEventListener('click', () => reviewEod(button.dataset.eodReview, 'review')));
}
async function loadEodInbox() {
  const panel = $('#eod-inbox');
  if (!['OWNER', 'MANAGER'].includes(state.user.role)) { panel.hidden = true; return; }
  panel.hidden = false;
  $('#eod-inbox-status').textContent = 'Loading staff EODs…';
  try {
    const { reports } = await api('/api/eod/submissions');
    renderEodInbox(reports);
    $('#eod-inbox-status').textContent = `${reports.filter(report => ['SUBMITTED', 'RESUBMITTED'].includes(report.status)).length} awaiting review · ${reports.length} total.`;
  } catch (error) { $('#eod-inbox-status').textContent = error.status === 404 ? 'EOD review API is missing from the running server. Restart TONG using npm start.' : `Could not load EOD reports. ${error.message}`; }
}
async function reviewEod(reportId, action) {
  const noteField = $(`[data-eod-note="${reportId}"]`);
  const note = noteField?.value.trim() || '';
  const revisionId = Number(noteField?.dataset.eodRevision) || undefined;
  if (action === 'correction' && !note) { $('#eod-inbox-status').textContent = 'Add a review note explaining what needs correction.'; return; }
  try {
    await api(`/api/eod/submissions/${reportId}/${action}`, { method: 'POST', body: JSON.stringify({ note, revisionId }) });
    $('#eod-inbox-status').textContent = action === 'correction' ? 'Correction requested; the staff member can revise and resubmit.' : 'EOD marked reviewed.';
    await loadEodInbox();
  } catch (error) { $('#eod-inbox-status').textContent = `Review action failed. ${error.message}`; }
}
async function loadOverview() {
  const data = await api('/api/dashboard');
  await refreshStock();
  renderStockOverview();
  $('#metrics').innerHTML = [['Available stock', kg(data.onHand - data.reserved)], ['Freezer', kg(data.freezer)], ['Cooked today', kg(data.cooked)]].map(([label, value]) => `<div class="metric"><strong>${value}</strong><span>${label}</span></div>`).join('');
}
function batchCode(batchId) {
  return `B-${Number(batchId).toString(36).toUpperCase().padStart(4, '0')}`;
}
function manilaDishDate(value = new Date()) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
let dishStatusDate = '';
function refreshDishStatusDate() {
  if (state.task === 'dishes' && dishStatusDate !== manilaDishDate()) loadDishStatus();
}
async function loadDishStatus() {
  if (!oversightRoles.includes(state.user.role)) return;
  const userId = state.user.id;
  dishStatusDate = manilaDishDate();
  $('#dish-status-message').textContent = 'Loading today’s dish allocations…';
  $('#dish-status-table').innerHTML = '';
  try {
    const { batches: allBatches } = await api('/api/cooked-batches');
    if (state.user.id !== userId) return;
    const today = manilaDishDate();
    dishStatusDate = today;
    const batches = allBatches.filter(batch => manilaDishDate(batch.created_at) === today);
    $('#dish-status-table').innerHTML = reportTable(batches, [
      ['Dish', 'name'], ['Batch', 'id', batchCode], ['Cooked at', 'created_at', value => new Date(value).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })],
      ['Service', 'service'], ['Display', 'display', kg], ['Standby', 'standby', kg], ['Freezer', 'freezer', kg]
    ], 'No cooked batches today. Today’s cooking logs will appear here.');
    $('#dish-status-message').textContent = `${batches.length} batch${batches.length === 1 ? '' : 'es'} shown for today (${today}, Manila). Quantities are in kilograms.`;
  } catch (error) {
    if (state.user.id !== userId) return;
    $('#dish-status-message').textContent = error.status === 404
      ? 'Restart the Tong server in its original PowerShell window (Ctrl+C, then npm start), then click Refresh dishes.'
      : `Dish allocations could not load. Click Refresh dishes to retry. ${error.message}`;
  }
}
function reportTable(rows, columns, emptyText = 'No data for this period.') {
  if (!rows.length) return `<p class="muted">${emptyText}</p>`;
  return `<table><thead><tr>${columns.map(([label]) => `<th>${escapeHTML(label)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${columns.map(([, key, format]) => `<td>${escapeHTML(format ? format(row[key], row) : row[key] ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
function barChart(rows, labelKey, valueKey, formatter = (value) => kg(value)) {
  if (!rows.length) return '<p class="muted">No data for this period.</p>';
  const max = Math.max(1, ...rows.map((row) => Number(row[valueKey]) || 0));
  return `<div class="bar-chart">${rows.map((row) => {
    const value = Number(row[valueKey]) || 0;
    const width = Math.max(value > 0 ? 2 : 0, Math.round(value / max * 100));
    return `<div class="bar-row"><span class="bar-label">${escapeHTML(row[labelKey])}</span><span class="bar-track"><span class="bar-fill" style="width:${width}%"></span></span><span class="bar-value">${escapeHTML(formatter(value))}</span></div>`;
  }).join('')}</div>`;
}
function wasteTrendChart(rows) {
  if (!rows.length) return '<p class="muted report-empty">No waste recorded for this period.</p>';
  const sorted = [...rows].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const max = Math.max(1, ...sorted.map(row => Number(row.total_kilos) || 0));
  const point = (row, i) => [48 + (sorted.length === 1 ? 212 : i * 424 / (sorted.length - 1)), 178 - Number(row.total_kilos || 0) / max * 142];
  const points = sorted.map((row, i) => point(row, i).join(',')).join(' ');
  const lines = [0, 0.5, 1].map(fraction => `<line x1="48" x2="472" y1="${178 - fraction * 142}" y2="${178 - fraction * 142}" stroke="#e3e9e7"/><text x="4" y="${182 - fraction * 142}">${escapeHTML(Number(max * fraction).toFixed(1))}</text>`).join('');
  const dots = sorted.map((row, i) => {
    const [x, y] = point(row, i);
    return `<circle cx="${x}" cy="${y}" r="4"><title>${escapeHTML(row.date)}: ${escapeHTML(kg(row.total_kilos))}</title></circle>`;
  }).join('');
  return `<svg class="report-trend-svg" viewBox="0 0 500 218" role="img" aria-label="Daily discarded waste in kilograms"><g class="report-axis">${lines}<text x="48" y="208">${escapeHTML(sorted[0].date)}</text><text x="472" y="208" text-anchor="end">${escapeHTML(sorted[sorted.length - 1].date)}</text></g><polyline points="${points}" fill="none" stroke="#0f5c4d" stroke-width="3" stroke-linejoin="round"/><g fill="white" stroke="#0f5c4d" stroke-width="2">${dots}</g></svg><details class="report-data"><summary>View daily quantities</summary>${reportTable(sorted, [['Date', 'date'], ['Discarded', 'total_kilos', kg]])}</details>`;
}
let reportLoad = 0;
async function loadReports() {
  const load = ++reportLoad;
  const userId = state.user.id;
  $('#reports-results').hidden = true;
  $('#print-reports').disabled = true;
  const period = $('#reports-period')?.value || 'monthly';
  $$('[data-report-period]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.reportPeriod === period)));
  const status = $('#reports-status');
  if (status) status.textContent = 'Loading reports…';
  const query = `?period=${encodeURIComponent(period)}`;
  let results;
  try { results = await Promise.all([
    api(`/api/reports/waste${query}`), api(`/api/reports/inventory-turnover${query}`),
    api('/api/reports/supplier-performance'), api(`/api/reports/cost-tracking${query}`),
    api(`/api/reports/fulfillment-times${query}`), api(`/api/reports/service-cost${query}`),
    api('/api/reports/forecast?days=30')
  ]); } catch (error) {
    if (load === reportLoad && state.user.id === userId) status.textContent = 'Could not load reports. Refresh reports to try again.';
    throw error;
  }
  if (load !== reportLoad || state.user.id !== userId) return;
  const [waste, turnover, supplier, costs, fulfillment, serviceCost, forecast] = results;
  const metrics = $('#reports-metrics');
  if (metrics) metrics.innerHTML = [
    ['Discarded waste', kg(waste.totalWaste), 'Recorded discarded food'], ['Estimated purchases', `₱${Number(costs.summary.totalEstimated || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'Purchase estimates in this period'],
    ['Payments released', `₱${Number(costs.summary.totalPaid || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'Released purchase payments'], ['Suppliers tracked', supplier.suppliers.length, 'Suppliers with deliveries in 90 days']
  ].map(([label, value, note]) => `<div class="metric"><span>${escapeHTML(label)}</span><strong>${escapeHTML(value)}</strong><small>${escapeHTML(note)}</small></div>`).join('');
  const total = $('#waste-total'); if (total) total.textContent = `${kg(waste.totalWaste)} discarded`;
  const wasteRows = waste.wasteByDish.map((row) => ({ ...row, average: row.occurrences ? Number(row.total_kilos) / Number(row.occurrences) : 0 }));
  const wasteChart = $('#waste-chart'); if (wasteChart) wasteChart.innerHTML = barChart(wasteRows.slice(0, 10), 'name', 'total_kilos');
  const wasteTable = $('#waste-table'); if (wasteTable) wasteTable.innerHTML = reportTable(wasteRows, [['Dish', 'name'], ['Total discarded', 'total_kilos', kg], ['Events', 'occurrences'], ['Average / event', 'average', kg], ['Reasons', 'reasons']]);
  const trend = $('#waste-trend-chart'); if (trend) trend.innerHTML = wasteTrendChart(waste.wasteByTime);
  const turnoverSummary = $('#turnover-summary'); if (turnoverSummary) turnoverSummary.textContent = `${turnover.turnover.length} stock items`;
  const supplierSummary = $('#supplier-summary'); if (supplierSummary) supplierSummary.textContent = `${supplier.suppliers.length} suppliers · Last 90 days`;
  const serviceSummary = $('#service-cost-summary'); if (serviceSummary) serviceSummary.textContent = `${serviceCost.services.length} services · Estimated cost`;
  const turnoverTable = $('#turnover-table'); if (turnoverTable) turnoverTable.innerHTML = reportTable(turnover.turnover, [['Item', 'name'], ['Category', 'category'], ['Received', 'received', kg], ['Consumed', 'consumed', kg], ['On hand', 'on_hand', kg], ['Turnover ratio', 'turnover_ratio']]);
  const supplierTable = $('#supplier-table'); if (supplierTable) supplierTable.innerHTML = reportTable(supplier.suppliers, [['Supplier', 'supplier_name'], ['Deliveries', 'delivery_count'], ['Accepted', 'total_accepted', kg], ['Rejected', 'total_rejected', kg], ['Quality score', 'quality_score', (value) => `${value}%`], ['Last delivery', 'last_delivery', (value) => value ? new Date(value).toLocaleDateString() : '—']]);
  const costSummary = $('#cost-summary'); if (costSummary) costSummary.textContent = `Estimated ${Number(costs.summary.totalEstimated || 0).toFixed(2)} · Paid ${Number(costs.summary.totalPaid || 0).toFixed(2)}`;
  const costTable = $('#cost-table'); if (costTable) costTable.innerHTML = reportTable(costs.variance, [['Purchase', 'reference'], ['Estimate', 'total_estimate', (value) => Number(value).toFixed(2)], ['Paid', 'paid', (value) => Number(value).toFixed(2)], ['Variance', 'variance', (value) => Number(value).toFixed(2)]]);
  const avg = fulfillment.averages || {};
  const avgText = (value) => value == null ? '—' : `${Number(value).toFixed(1)} min`;
  const averageEl = $('#fulfillment-averages'); if (averageEl) averageEl.textContent = `Avg approval ${avgText(avg.avg_approval_minutes)} · fulfillment ${avgText(avg.avg_fulfillment_minutes)} · total ${avgText(avg.avg_total_minutes)}`;
  const fulfillmentTable = $('#fulfillment-table'); if (fulfillmentTable) fulfillmentTable.innerHTML = reportTable(fulfillment.requests, [['Request', 'reference'], ['Service', 'service'], ['Status', 'status'], ['Requested by', 'requested_by_name'], ['Approval', 'approval_minutes', avgText], ['Fulfillment', 'fulfillment_minutes', avgText], ['Total', 'total_minutes', avgText]]);
  const serviceCostTable = $('#service-cost-table'); if (serviceCostTable) serviceCostTable.innerHTML = reportTable(serviceCost.services, [['Service', 'service'], ['Batches', 'batches'], ['Raw input', 'raw_kilos', kg], ['Cooked output', 'cooked_kilos', kg], ['Yield', 'average_yield'], ['Estimated cost', 'estimated_food_cost', (value) => Number(value || 0).toFixed(2)]]);
  const forecastTable = $('#forecast-table'); if (forecastTable) forecastTable.innerHTML = reportTable(forecast.forecast, [['Item', 'name'], ['Consumed in period', 'consumed_kilos', kg], ['Observed weeks', 'observed_weeks'], ['Avg weekly', 'avg_weekly_kilos', kg], ['Next 2 weeks', 'forecast_next_2_weeks', kg], ['Suggested reorder', 'suggested_reorder_kilos', kg]]);
  if (status) status.textContent = `Updated ${new Date().toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit' })} · ${ { daily: 'Today', weekly: 'Last 7 days', monthly: 'Last 30 days' }[period]} · Manila`;
  $('#reports-results').hidden = false;
  $('#print-reports').disabled = false;
}
let backupLoad = 0;
async function loadBackups() {
  const load = ++backupLoad;
  const userId = state.user.id;
  const container = $('#backups');
  if (container) container.innerHTML = '<p class="muted">Loading backups…</p>';
  let result;
  try { result = await api('/api/backups'); }
  catch (error) {
    if (load === backupLoad && state.user.id === userId) container.innerHTML = '<p class="muted">Could not load backups. Refresh backups to try again.</p>';
    throw error;
  }
  if (load !== backupLoad || state.user.id !== userId) return;
  const { backups } = result;
  if (container) container.innerHTML = backups.length ? `<table><thead><tr><th>Backup</th><th>Created</th><th>Size</th><th>Actions</th></tr></thead><tbody>${backups.map((backup) => `<tr><td>${escapeHTML(backup.name)}</td><td>${escapeHTML(new Date(backup.created).toLocaleString())}</td><td>${(backup.size / 1024 / 1024).toFixed(2)} MB</td><td><button class="secondary" data-download-backup="${escapeHTML(backup.name)}">Download</button>${state.user.role === 'OWNER' ? ` <button class="secondary" data-restore-backup="${escapeHTML(backup.name)}">Restore</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No backups yet. Create one above.</p>';
  $$('[data-download-backup]').forEach((button) => button.addEventListener('click', async () => {
    try {
      const response = await fetch('/api/backups/download?name=' + encodeURIComponent(button.dataset.downloadBackup), { headers: { 'x-user-id': state.user.id } });
      if (!response.ok) throw new Error('Could not download backup.');
      const blob = await response.blob(); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = button.dataset.downloadBackup; link.click(); URL.revokeObjectURL(link.href);
    } catch (error) { feedback(error.message, true); }
  }));
  $$('[data-restore-backup]').forEach((button) => button.addEventListener('click', async () => {
    if (state.busy || state.user.id !== userId) return;
    state.busy = true;
    $('#station-select').disabled = true;
    button.disabled = true;
    try {
      if (!await confirmAction(`Restore ${button.dataset.restoreBackup} on the next server start? Records added since this snapshot will be replaced. A safety backup of the current records will be saved first.`, 'Stage restore')) return;
      const result = await api('/api/backups/restore', { method: 'POST', body: JSON.stringify({ name: button.dataset.restoreBackup }) }); feedback(result.note);
    }
    catch (error) { feedback(error.message, true); }
    finally { button.disabled = false; state.busy = false; $('#station-select').disabled = false; }
  }));
}
let valuationLoad = 0;
const manilaDay = (offsetDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + offsetDays * 86400000));
async function loadValuation() {
  const load = ++valuationLoad;
  const userId = state.user.id;
  if (!oversightRoles.includes(state.user.role)) return;
  if (!$('#valuation-date').value) $('#valuation-date').value = manilaDay();
  if (!$('#valuation-from').value) $('#valuation-from').value = manilaDay(-6);
  if (!$('#valuation-to').value) $('#valuation-to').value = manilaDay();
  const date = $('#valuation-date').value, from = $('#valuation-from').value, to = $('#valuation-to').value;
  const status = $('#valuation-status');
  $('#valuation-results').hidden = true;
  status.textContent = 'Loading valuation…';
  let report;
  try {
    report = await api(`/api/reports/inventory-valuation?date=${encodeURIComponent(date)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  } catch (error) {
    if (load === valuationLoad && state.user.id === userId) status.textContent = `Valuation could not load. Update the report to retry. ${error.message}`;
    throw error;
  }
  if (load !== valuationLoad || state.user.id !== userId) return;
  $('#valuation-metrics').innerHTML = [
    ['Closing stock value', requestMoney(report.totalValue), `${report.date} end of day, Manila`],
    ['Items valued', report.items.length, 'Raw food and grocery'],
    ['Usage cost in range', requestMoney(report.usageTotal), `${report.from} to ${report.to}`]
  ].map(([label, value, note]) => `<div class="metric"><span>${escapeHTML(label)}</span><strong>${escapeHTML(String(value))}</strong><small>${escapeHTML(note)}</small></div>`).join('');
  $('#valuation-table').innerHTML = reportTable(report.items, [
    ['Item', 'name'],
    ['Bucket', 'category'],
    ['Kilos on hand', 'kilos', (value, row) => inventoryQuantity(value, row.unit)],
    ['Price applied', 'price', (value, row) => `${requestMoney(value)}${row.noHistory ? ' (no history)' : ''}`],
    ['Value', 'value', requestMoney]
  ], `No raw stock to value on ${report.date}.`) + `<p class="muted"><strong>Total closing value: ${escapeHTML(requestMoney(report.totalValue))}</strong></p>`;
  $('#valuation-usage-table').innerHTML = reportTable(report.usage, [
    ['Date', 'date'],
    ['Kilos issued', 'kilos', kg],
    ['Cost', 'value', requestMoney]
  ], 'No kilos were issued in this range.') + `<p class="muted"><strong>Total usage cost: ${escapeHTML(requestMoney(report.usageTotal))}</strong></p>`;
  $('#valuation-results').hidden = false;
  status.textContent = `Valued ${report.items.length} raw item${report.items.length === 1 ? '' : 's'} as of ${report.date}, priced from history on or before that day.`;
}
let billLoad = 0;
let payables = [];
const billStatusLabel = status => ({ UNPAID: 'Unpaid', PARTIALLY_PAID: 'Partially paid', PAID: 'Paid' }[status] || status);
function billStatusBadge(bill) {
  const label = escapeHTML(billStatusLabel(bill.payment_status));
  if (bill.payment_status === 'PAID') return `<span style="color:#17634d;font-weight:700">${label}</span>`;
  if (bill.payment_status === 'PARTIALLY_PAID') return `<span style="color:#8a4b00;font-weight:700">${label}</span>`;
  return `<span style="color:#a12622;font-weight:700">${label}</span>${bill.overdue ? ' <span class="muted">overdue</span>' : ''}`;
}
function populateBillPurchases() {
  const select = $('#bill-purchase');
  if (!select) return;
  const current = select.value;
  select.innerHTML = payables.map(bill => `<option value="${bill.id}">${escapeHTML(bill.reference)} · ${escapeHTML(bill.supplier_name || 'No supplier')}</option>`).join('');
  if (current && select.options && [...select.options].some(option => option.value === String(current))) select.value = String(current);
}
function renderBills(result) {
  const bills = result.payables;
  const head = ['Bill', 'Supplier', 'Due date', 'Amount due', 'Paid so far', 'Balance', 'Status'];
  $('#bills').innerHTML = bills.length ? `<table><thead><tr>${head.map(label => `<th>${label}</th>`).join('')}</tr></thead><tbody>${bills.map(bill => `<tr><td>${escapeHTML(bill.reference)}</td><td>${escapeHTML(bill.supplier_name || '—')}</td><td>${escapeHTML(bill.due_date || 'No due date')}</td><td>${escapeHTML(requestMoney(bill.amount_due))}</td><td>${escapeHTML(requestMoney(bill.amount_paid))}</td><td>${escapeHTML(requestMoney(bill.balance))}</td><td>${billStatusBadge(bill)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No supplier bills match these filters.</p>';
  $('#bill-status-text').textContent = `${result.totals.count} bill${result.totals.count === 1 ? '' : 's'} · due ${requestMoney(result.totals.due)} · paid ${requestMoney(result.totals.paid)} · balance ${requestMoney(result.totals.balance)} · ${result.totals.overdue} overdue · ${result.totals.dueToday} due today`;
  if (!oversightRoles.includes(state.user.role)) { $('#bills-due').innerHTML = ''; return; }
  const urgent = bills.filter(bill => bill.overdue || bill.due_today);
  $('#bills-due').innerHTML = '<h4>Due today / overdue</h4>' + (urgent.length
    ? `<div class="table-card"><table><thead><tr><th>Bill</th><th>Supplier</th><th>Due</th><th>Balance</th><th>When</th></tr></thead><tbody>${urgent.map(bill => `<tr><td>${escapeHTML(bill.reference)}</td><td>${escapeHTML(bill.supplier_name || '—')}</td><td>${escapeHTML(bill.due_date)}</td><td>${escapeHTML(requestMoney(bill.balance))}</td><td>${bill.overdue ? '<span style="color:#a12622;font-weight:700">Overdue</span>' : '<span style="color:#8a4b00;font-weight:700">Due today</span>'}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="muted">No bill is due today, and nothing is overdue.</p>');
}
async function loadPayables() {
  const load = ++billLoad;
  const userId = state.user.id;
  const status = $('#bill-status').value, from = $('#bill-from').value, to = $('#bill-to').value;
  if (from && to && from > to) { $('#bills').innerHTML = ''; $('#bill-status-text').textContent = 'From must be on or before To.'; return; }
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  let result;
  try { result = await api(`/api/payables${query.toString() ? `?${query}` : ''}`); }
  catch (error) {
    if (load === billLoad && state.user.id === userId) $('#bill-status-text').textContent = `Supplier bills could not load. Apply filter to retry. ${error.message}`;
    throw error;
  }
  if (load !== billLoad || state.user.id !== userId) return;
  payables = result.payables;
  renderBills(result);
  populateBillPurchases();
}
let priceLoad = 0;
function populatePriceItems() {
  const select = $('#price-item');
  if (!select || !state.bootstrap?.items) return;
  const current = select.value;
  select.innerHTML = state.bootstrap.items.map(item => `<option value="${item.id}">${escapeHTML(item.name)}</option>`).join('');
  if (current && select.options && [...select.options].some(option => option.value === String(current))) select.value = String(current);
}
// Red on a rise, green on a fall, so a shrimp price jump is obvious at a glance.
function priceChangeBadge(change) {
  if (change === null || change === undefined || !Number.isFinite(Number(change))) return '<span class="muted">—</span>';
  const rise = Number(change) > 0;
  return `<span style="color:${rise ? '#a12622' : '#17634d'};font-weight:700" title="${rise ? 'Price rise' : 'Price fall'}">${rise ? '▲' : '▼'} ${Math.abs(Number(change)).toFixed(1)}%</span>`;
}
function priceTrendChart(rows) {
  if (rows.length < 2) return '<p class="muted">At least two recorded prices are needed to draw the trend.</p>';
  const values = rows.map(row => Number(row.price) || 0);
  const low = Math.min(...values), high = Math.max(...values), span = high - low || 1;
  const point = (value, index) => [48 + index * 424 / (rows.length - 1), 178 - (value - low) / span * 142];
  const lines = [0, 0.5, 1].map(fraction => `<line x1="48" x2="472" y1="${178 - fraction * 142}" y2="${178 - fraction * 142}" stroke="#e3e9e7"/><text x="4" y="${182 - fraction * 142}">${escapeHTML((low + span * fraction).toFixed(2))}</text>`).join('');
  const dots = values.map((value, index) => {
    const [x, y] = point(value, index);
    const moved = index === 0 || !values[index - 1] ? 0 : value - values[index - 1];
    const stroke = moved === 0 ? '#0f5c4d' : moved > 0 ? '#a12622' : '#17634d';
    return `<circle cx="${x}" cy="${y}" r="4" stroke="${stroke}"><title>${escapeHTML(String(rows[index].effective_date))}: ${escapeHTML(requestMoney(value))}</title></circle>`;
  }).join('');
  const points = values.map((value, index) => point(value, index).join(',')).join(' ');
  return `<svg class="report-trend-svg" viewBox="0 0 500 218" role="img" aria-label="Recorded price over time"><g class="report-axis">${lines}<text x="48" y="208">${escapeHTML(String(rows[0].effective_date))}</text><text x="472" y="208" text-anchor="end">${escapeHTML(String(rows[rows.length - 1].effective_date))}</text></g><polyline points="${points}" fill="none" stroke="#0f5c4d" stroke-width="3" stroke-linejoin="round"/><g fill="white" stroke-width="2">${dots}</g></svg>`;
}
function priceHistoryTable(rows) {
  if (!rows.length) return '<p class="muted">No price was recorded for this item in this range.</p>';
  const head = ['Date', 'Price', 'Change', 'Source', 'Recorded by', 'Note', 'Delivery'];
  return `<table><thead><tr>${head.map(label => `<th>${label}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr><td>${escapeHTML(String(row.effective_date))}</td><td>${escapeHTML(requestMoney(row.price))}</td><td>${priceChangeBadge(row.change)}</td><td>${escapeHTML(row.source || '—')}</td><td>${escapeHTML(row.changedByName || row.changed_by || '—')}</td><td>${escapeHTML(row.note || '—')}</td><td>${escapeHTML(row.deliveryReference || '—')}</td></tr>`).join('')}</tbody></table>`;
}
async function loadPrices() {
  const load = ++priceLoad;
  const userId = state.user.id;
  populatePriceItems();
  const status = $('#price-status');
  if (!$('#price-item').value) { status.textContent = 'Add an inventory item before viewing price history.'; return; }
  if (!$('#price-from').value) $('#price-from').value = manilaDay(-90);
  if (!$('#price-to').value) $('#price-to').value = manilaDay();
  const stockItemId = Number($('#price-item').value), from = $('#price-from').value, to = $('#price-to').value;
  $('#price-results').hidden = true;
  status.textContent = 'Loading price history…';
  let report;
  try {
    report = await api(`/api/price-history?stockItemId=${encodeURIComponent(stockItemId)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  } catch (error) {
    if (load === priceLoad && state.user.id === userId) status.textContent = `Price history could not load. Show history to retry. ${error.message}`;
    throw error;
  }
  if (load !== priceLoad || state.user.id !== userId) return;
  const { item, rows, stats, alerts, threshold } = report;
  $('#price-threshold').value = threshold;
  const basis = stats ? `${stats.count} recorded price${stats.count === 1 ? '' : 's'} in range` : 'No history in range, so the usual price is shown';
  const metric = (label, value, note, markup = false) => `<div class="metric"><span>${escapeHTML(label)}</span><strong>${markup ? value : escapeHTML(String(value))}</strong><small>${escapeHTML(note)}</small></div>`;
  $('#price-metrics').innerHTML = [
    metric('Minimum', requestMoney(stats ? stats.min : item.usualPrice), basis),
    metric('Maximum', requestMoney(stats ? stats.max : item.usualPrice), basis),
    metric('Average', requestMoney(stats ? stats.average : item.usualPrice), basis),
    metric('First to last', priceChangeBadge(stats ? stats.changePct : null), stats ? `${requestMoney(stats.first)} to ${requestMoney(stats.last)}` : 'No history in range', true),
    metric('Alarm threshold', `${threshold}%`, 'Manager and Owner can change it')
  ].join('');
  const withChange = rows.map((row, index) => {
    const previous = index === 0 ? null : Number(rows[index - 1].price);
    return { ...row, change: previous ? (Number(row.price) - previous) / previous * 100 : null };
  });
  $('#price-chart').innerHTML = priceTrendChart(rows);
  $('#price-table').innerHTML = priceHistoryTable(withChange);
  $('#price-alerts').innerHTML = alerts.length
    ? `<table><thead><tr><th>When</th><th>Alert</th><th>Status</th></tr></thead><tbody>${alerts.map(alert => `<tr><td>${escapeHTML(new Date(alert.created_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }))}</td><td>${escapeHTML(alert.message)}</td><td>${escapeHTML(alert.status === 'OPEN' ? 'Open' : 'Acknowledged')}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">No price-jump alert has been raised for this item.</p>';
  $('#price-results').hidden = false;
  status.textContent = stats
    ? `${item.name}: ${stats.count} recorded price${stats.count === 1 ? '' : 's'} between ${report.from} and ${report.to}.`
    : `${item.name} has no recorded price between ${report.from} and ${report.to}.`;
}
function useStation(user, initial = false) {
  state.user = user;
  resetPersonForm();
  peopleRecords = [];
  peopleAvailable = false;
  peopleAttempt = null;
  $('#people-list').innerHTML = '';
  $('#people-message').textContent = '';
  setPaymentFormOpen(false);
  $('#toggle-payment-form').hidden = user.role !== 'ACCOUNTANT';
  cookedBatches = [];
  cookedBatchesAvailable = false;
  $('#cooked-batches').innerHTML = '';
  $('#dish-status-table').innerHTML = '';
  $('#dish-status-message').textContent = '';
  $('#display-batch').innerHTML = '<option value="">Choose a cooked batch</option>';
  $('#display-form').hidden = !['WAITER', 'MANAGER', 'OWNER'].includes(user.role);
  store.set('station', user.id);
  $('#station-select').value = user.id;
  const hasOversightTab = oversightRoles.includes(user.role);
  const allowed = [...tasks[user.role], 'activity', 'overview', 'prices', ...(hasOversightTab ? ['override', 'approvals', 'backup', 'dishes', 'inventory', 'people'] : []), ...(hasOversightTab ? ['reports', 'valuation'] : []), ...(['WAITER', 'KITCHEN', 'ACCOUNTANT'].includes(user.role) ? ['eod'] : [])];
  $('#approval-shortcut').hidden = !hasOversightTab;
  $('#inventory-management').hidden = !hasOversightTab;
  // Everyone can read price history; only Manager and Owner can move the alarm threshold.
  $('#price-threshold').disabled = !hasOversightTab;
  $('#price-threshold-save').disabled = !hasOversightTab;
  // Bills are readable by the accountant, but the amount due and due date stay with Manager and Owner.
  $('#bill-form').hidden = !hasOversightTab;
  $('#bills-due').hidden = !hasOversightTab;
  if (!hasOversightTab) $('#price-threshold-help').textContent = 'Alerts fire when a delivery or an edited price moves an item by more than this percentage, up or down. Only Manager and Owner can change it.';
  inventoryManagementAvailable = false;
  resetInventoryForm();
  $('#inventory-management-list').innerHTML = '';
  $('#inventory-management-status').textContent = '';
  lockInventoryManager();
  document.querySelector('.tabs').classList.toggle('owner-nav', ['OWNER', 'MANAGER'].includes(user.role));
  $$('nav.tabs > [data-task]').forEach((button) => {
    button.hidden = button.dataset.task === 'override' ? !hasOversightTab : hasOversightTab && oversightTasks.includes(button.dataset.task) ? true : !allowed.includes(button.dataset.task);
  });
  $('[data-task="request"]').textContent = 'Request stock';
  $('#request-form').hidden = !oversightRoles.includes(user.role);
  $('#requests').parentElement.open = oversightRoles.includes(user.role);
  Object.keys(forms).forEach(restoreForm);
  $('#feedback').hidden = true;
  const lastUndo = store.get(`last-undo:${user.id}`);
  if (lastUndo) feedback('Your last saved entry can be undone or reviewed in Recent activity.', false, lastUndo);
  const last = store.get(`task:${user.id}`);
  const startingTask = ['OWNER', 'MANAGER'].includes(user.role) ? 'overview' : (allowed.includes(last) ? last : tasks[user.role][0]);
  $('#eod-date').value = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  $('#eod-service').value = store.get('eod-service', 'ALL');
  resetEodPreview();
  setTask(startingTask, !initial);
}
async function start() {
  $('#retry-start').disabled = true;
  try {
    state.bootstrap = await api('/api/bootstrap');
    state.bootstrap.items = normalizeStockItems(state.bootstrap.items);
    $('#station-select').innerHTML = state.bootstrap.users.map((user) => `<option value="${escapeHTML(user.id)}">${escapeHTML(user.station.replace(' PC', ''))}</option>`).join('');
    populateStockOptions();
    $('#suppliers').innerHTML = state.bootstrap.suppliers.map((supplier) => `<option value="${escapeHTML(supplier.name)}"></option>`).join('');
    $('#current-service').value = store.get('service', new Date().getHours() >= 15 ? 'DINNER' : 'LUNCH');
    $('#workspace-content').hidden = false;
    $('#startup-error').classList.add('hidden');
    useStation(state.bootstrap.users.find((user) => user.id === store.get('station')) || state.bootstrap.users.find((user) => user.role === 'KITCHEN'), true);
    await checkConnection();
  } catch { $('#startup-error').classList.remove('hidden'); }
  finally { $('#retry-start').disabled = false; }
}
async function checkConnection() {
  let connected = false;
  try { const response = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) }); connected = response.ok; } catch { /* Report server reachability, not just browser connectivity. */ }
  $('#connection').textContent = connected ? '● Connected' : '○ Offline · drafts kept';
  $('#connection').classList.toggle('offline', !connected);
  updateSyncStatus();
  if (connected && !state.user && !$('#retry-start').disabled) { await start(); return; }
  if (connected) await syncPendingEntries();
}
$('#retry-sync').addEventListener('click', async () => {
  if (state.busy) return;
  try {
    for (const entry of pendingSync.entries()) for (const storageKey of entry.storageKeys) {
      const value = store.get(storageKey.slice(5));
      store.set(storageKey.slice(5), { ...value, blocked: false, error: null });
    }
    await checkConnection();
  } catch (error) { feedback(error.message, true); }
});
for (const [task, formId] of Object.entries(forms)) {
  const form = document.getElementById(formId);
  $('button[type=submit]', form).dataset.label = $('button[type=submit]', form).textContent;
  form.addEventListener('submit', (event) => submitEntry(event, task));
  ['input', 'change'].forEach((eventName) => form.addEventListener(eventName, () => { if (!state.user) return; saveDraft(form, task); updateSummary(task); }));
  $('.clear-draft', form).addEventListener('click', async () => {
    if (!await confirmAction('Clear this unsaved entry?', 'Clear entry')) return;
    store.set(key('draft', task), null); restoreForm(task); $('select, input', form)?.focus();
  });
}
$$('[data-task]').forEach((button) => button.addEventListener('click', () => {
  if (button.dataset.task === 'override') return setTask('override');
  setTask(button.dataset.task);
}));
$('#eod-filter').addEventListener('submit', (event) => { event.preventDefault(); loadEod(); });
$('#eod-submit-form').addEventListener('submit', submitEod);
$$('[data-eod-method]').forEach(button => button.addEventListener('click', () => {
  updateAccountantPaymentMethods(button.dataset.eodMethod);
}));
$('#eod-service').addEventListener('change', () => { store.set('eod-service', $('#eod-service').value); resetEodPreview(); });
$('#eod-date').addEventListener('change', resetEodPreview);
$('#print-eod').addEventListener('click', () => window.print());
$('#refresh-eod-inbox').addEventListener('click', loadEodInbox);
$('#override-task').addEventListener('change', (event) => setTask(event.target.value));
$('#return-to-override').addEventListener('click', () => setTask('override'));
$('#station-select').addEventListener('change', (event) => useStation(state.bootstrap.users.find((user) => user.id === event.target.value)));
$('#current-service').addEventListener('change', () => { store.set('service', $('#current-service').value); Object.keys(forms).forEach(updateSummary); });
$('#undo-button').addEventListener('click', () => state.undo && undoEntry(state.undo, $('#undo-button')));
$('#print-custody').addEventListener('click', () => window.print());
$('#refresh-cooked').addEventListener('click', () => { if (!state.busy) loadCookedBatches().catch(error => feedback(error.message, true)); });
$('#refresh-dishes').addEventListener('click', () => { if (!state.busy) loadDishStatus(); });
$('#display-all').addEventListener('click', () => {
  if (state.busy || store.get(key('pending', 'display'))) return;
  const { batch } = displayAllocation();
  if (batch) $('#display-kilos').value = batch.standby;
  saveDraft($('#display-form'), 'display');
  updateSummary('display');
});
$('#activity-filter').addEventListener('submit', (event) => {
  event.preventDefault();
  renderActivity();
});
$('#activity-person').addEventListener('change', () => {
  populateActivityFilters();
  renderActivity();
});
$('#activity-user-id').addEventListener('change', () => {
  $('#activity-person').value = $('#activity-user-id').value;
  populateActivityFilters();
  renderActivity();
});
$('#clear-activity-filter').addEventListener('click', () => {
  $('#activity-filter').reset();
  populateActivityFilters();
  renderActivity();
});
$('#reports-filter')?.addEventListener('submit', (event) => {
  event.preventDefault();
  loadReports().catch((error) => feedback(error.message, true));
});
$$('[data-report-period]').forEach(button => button.addEventListener('click', () => {
  if (state.busy) return;
  $('#reports-period').value = button.dataset.reportPeriod;
  loadReports().catch(error => feedback(error.message, true));
}));
$('#review-report-eods').addEventListener('click', () => {
  $('#eod-inbox').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('#refresh-eod-inbox').focus({ preventScroll: true });
});
$('#download-report').addEventListener('click', () => {
  const exportType = $('#reports-export')?.value;
  if (exportType) {
    $('#download-report').disabled = true;
      fetch(`/api/reports/export?type=${encodeURIComponent(exportType)}&period=${encodeURIComponent($('#reports-period').value)}`, { headers: { 'x-user-id': state.user.id } })
      .then(async (response) => {
        if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || 'Export failed.');
        const blob = await response.blob();
        const filename = response.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/)?.[1] || `${exportType}-report.csv`;
        const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = filename; link.click(); URL.revokeObjectURL(link.href);
      })
      .catch((error) => feedback(error.message, true))
      .finally(() => { $('#download-report').disabled = false; });
    return;
  }
  $('#reports-status').textContent = 'Choose an export type before downloading.';
  $('#reports-export').focus();
});
$('#refresh-reports')?.addEventListener('click', () => loadReports().catch((error) => feedback(error.message, true)));
$('#valuation-form')?.addEventListener('submit', (event) => {
  event.preventDefault();
  loadValuation().catch((error) => feedback(error.message, true));
});
$('#price-form')?.addEventListener('submit', (event) => {
  event.preventDefault();
  loadPrices().catch((error) => feedback(error.message, true));
});
$('#price-threshold-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (state.busy) return;
  const status = $('#price-threshold-status');
  if (!oversightRoles.includes(state.user.role)) { status.textContent = 'Only Manager or Owner can change the price-jump threshold.'; return; }
  state.busy = true;
  $('#station-select').disabled = true;
  $('#price-threshold-save').disabled = true;
  try {
    const { threshold } = await api('/api/price-threshold', { method: 'POST', body: JSON.stringify({ threshold: $('#price-threshold').value }) });
    $('#price-threshold').value = threshold;
    status.textContent = `Threshold saved at ${threshold}%.`;
    feedback(`Price-jump threshold set to ${threshold}%.`);
  } catch (error) { status.textContent = error.message; feedback(error.message, true); }
  finally { state.busy = false; $('#station-select').disabled = false; $('#price-threshold-save').disabled = !oversightRoles.includes(state.user.role); }
});
$('#bill-filter')?.addEventListener('submit', (event) => {
  event.preventDefault();
  loadPayables().catch((error) => feedback(error.message, true));
});
$('#clear-bill-filter')?.addEventListener('click', () => {
  $('#bill-filter').reset();
  loadPayables().catch((error) => feedback(error.message, true));
});
$('#bill-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (state.busy) return;
  const status = $('#bill-form-status');
  if (!oversightRoles.includes(state.user.role)) { status.textContent = 'Only Manager or Owner can set a bill amount or due date.'; return; }
  const billId = $('#bill-purchase').value;
  if (!billId) { status.textContent = 'Choose a supplier bill first.'; return; }
  state.busy = true;
  status.textContent = 'Saving…';
  try {
    await api(`/api/purchases/${encodeURIComponent(billId)}/due`, { method: 'POST', body: JSON.stringify({ amountDue: $('#bill-amount').value, dueDate: $('#bill-date').value || null }) });
    feedback('Supplier bill updated.');
    status.textContent = 'Saved.';
    await loadPayables();
  } catch (error) { status.textContent = error.message; feedback(error.message, true); }
  finally { state.busy = false; }
});
$('#print-reports')?.addEventListener('click', () => window.print());
let reportPrintState = [];
window.addEventListener('beforeprint', () => {
  if (state.task !== 'reports') return;
  reportPrintState = $$('#reports-results details').map(section => ({ section, open: section.open }));
  reportPrintState.forEach(({ section }) => { section.open = true; });
});
window.addEventListener('afterprint', () => {
  reportPrintState.forEach(({ section, open }) => { section.open = open; });
  reportPrintState = [];
});
$('#refresh-backups')?.addEventListener('click', () => { if (!state.busy) loadBackups().catch((error) => feedback(error.message, true)); });
$('#backup-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (state.busy) return;
  state.busy = true;
  $('#station-select').disabled = true;
  const form = event.currentTarget;
  const button = $('button[type="submit"]', form);
  if (button) button.disabled = true;
  formError(form, '');
  try {
    const result = await api('/api/backups', { method: 'POST', body: JSON.stringify({ label: $('#backup-label')?.value.trim() || 'manual' }) });
    $('#backup-label').value = '';
    feedback(`Backup created: ${result.backup.name}`);
    await loadBackups();
  } catch (error) { formError(form, error.message); }
  finally { if (button) button.disabled = false; state.busy = false; $('#station-select').disabled = false; }
});
$('#review-approvals').addEventListener('click', () => setTask('approvals'));
$('#refresh-approvals').addEventListener('click', () => {
  if (!state.busy) loadApprovals().catch((error) => feedback(error.message, true));
});
$('#stock-overview-table').addEventListener('click', event => {
  const button = event.target.closest('[data-stock-bucket]');
  if (!button) return;
  const bucket = button.dataset.stockBucket;
  if (expandedOverviewBuckets.has(bucket)) expandedOverviewBuckets.delete(bucket);
  else expandedOverviewBuckets.add(bucket);
  const id = button.id;
  renderStockOverview();
  $('#' + id).focus();
});
$('#export-stock-xlsx').addEventListener('click', () => {
  const blob = createStockWorkbook(overviewStockItems(), $('#stock-overview-date').textContent);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `stock-on-hand-${manilaDishDate()}.xlsx`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$('#print-stock-pdf').addEventListener('click', () => {
  document.body.classList.add('printing-stock');
  window.print();
});
window.addEventListener('afterprint', () => document.body.classList.remove('printing-stock'));
$('#manage-inventory').addEventListener('click', () => {
  if (state.busy || !oversightRoles.includes(state.user.role)) return;
  setTask('inventory');
});
$('#refresh-stock').addEventListener('click', async () => {
  const button = $('#refresh-stock');
  button.disabled = true;
  try { await refreshStock(); if (state.task === 'inventory') await loadInventoryManager(); feedback('Stock availability updated.'); }
  catch (error) { feedback(error.message, true); }
  finally { button.disabled = false; }
});
const personRoleNames = { OWNER: 'Owner', MANAGER: 'Manager', ACCOUNTANT: 'Accountant', KITCHEN: 'Kitchen', WAITER: 'Waiter' };
let peopleRecords = [];
let peopleAvailable = false;
let peopleAttempt = null;
function resetPersonForm() {
  $('#person-form').reset();
  $('#person-form').elements.namedItem('id').value = '';
  $('#person-form-title').textContent = 'Add person';
  $('#person-save').textContent = 'Add person';
  $('#person-save').formNoValidate = false;
  $('#person-error').hidden = true;
}
function lockPeople(saving) {
  $$('#person-form input, #person-form select, #person-form button, #people-list button, #refresh-people').forEach(control => { control.disabled = saving || !peopleAvailable || Boolean(peopleAttempt && !['person-save', 'refresh-people'].includes(control.id)); });
}
async function loadPeople() {
  if (!oversightRoles.includes(state.user.role)) return;
  const actorId = state.user.id;
  peopleAvailable = false;
  $('#people-list').innerHTML = '';
  lockPeople(true);
  $('#people-message').textContent = 'Loading people…';
  try {
    const { people, roles } = await api('/api/people');
    if (state.user.id !== actorId) return;
    peopleRecords = people;
    const role = $('#person-role').value;
    $('#person-role').innerHTML = '<option value="">Choose a role</option>' + roles.map(value => `<option value="${value}">${personRoleNames[value]}</option>`).join('');
    if (roles.includes(role)) $('#person-role').value = role;
    $('#people-list').innerHTML = people.length ? `<table><thead><tr><th scope="col">Full name</th><th scope="col">Username</th><th scope="col">Access</th><th scope="col">Actions</th></tr></thead><tbody>${people.map(person => `<tr><td>${escapeHTML(person.fullName)}</td><td>${escapeHTML(person.username)}</td><td>${personRoleNames[person.role]}</td><td class="people-actions">${person.canManage ? `<button type="button" class="secondary" data-person-edit="${person.id}" aria-label="Edit ${escapeHTML(person.fullName)}">Edit</button><button type="button" class="text-button" data-person-delete="${person.id}" aria-label="Delete ${escapeHTML(person.fullName)}">Delete</button>` : '<span class="muted">Owner only</span>'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No people added yet.</p>';
    peopleAvailable = true;
    $('#people-message').textContent = `${people.length} ${people.length === 1 ? 'person' : 'people'}`;
  } catch (error) {
    if (state.user.id !== actorId) return;
    $('#people-message').textContent = `Could not load people. ${error.message}`;
  } finally {
    if (state.user.id === actorId) { lockPeople(false); $('#refresh-people').disabled = false; }
  }
}
async function savePerson(body) {
  if (state.busy || !peopleAvailable || !oversightRoles.includes(state.user.role)) return;
  if (peopleAttempt && JSON.stringify(peopleAttempt.body) !== JSON.stringify(body)) {
    $('#person-error').textContent = 'Retry the previous change with its original values before making another change.';
    $('#person-error').hidden = false;
    return;
  }
  peopleAttempt ||= { key: id(), body };
  state.busy = true;
  $('#station-select').disabled = true;
  lockPeople(true);
  $('#person-error').hidden = true;
  let saved = false;
  try {
    await api('/api/people', { method: 'POST', headers: { 'idempotency-key': peopleAttempt.key }, body: JSON.stringify(peopleAttempt.body) });
    peopleAttempt = null;
    saved = true;
    resetPersonForm();
    await loadPeople();
    $('#people-message').textContent = peopleAvailable ? (body.action === 'delete' ? 'Person deleted.' : 'Person saved.') : 'Change saved. Refresh people to load the list.';
  } catch (error) {
    if (!error.uncertain) peopleAttempt = null;
    $('#person-error').textContent = error.uncertain ? 'Connection interrupted. Retry the same change to confirm it safely.' : error.message;
    $('#person-error').hidden = false;
  } finally {
    state.busy = false;
    $('#station-select').disabled = false;
    lockPeople(false);
    $('#person-save').textContent = peopleAttempt?.body.action === 'delete' ? 'Retry delete' : peopleAttempt ? 'Retry save' : saved || !$('#person-form').elements.namedItem('id').value ? 'Add person' : 'Save changes';
    $('#person-save').formNoValidate = Boolean(peopleAttempt);
  }
}
$('#person-form').addEventListener('submit', event => {
  event.preventDefault();
  if (peopleAttempt) { savePerson(peopleAttempt.body); return; }
  const data = Object.fromEntries(new FormData(event.currentTarget));
  savePerson({ action: data.id ? 'edit' : 'add', ...data });
});
$('#person-cancel').addEventListener('click', () => { if (!state.busy && !peopleAttempt) resetPersonForm(); });
$('#refresh-people').addEventListener('click', () => { if (!state.busy) loadPeople(); });
$('#people-list').addEventListener('click', async event => {
  if (state.busy || peopleAttempt) return;
  const edit = event.target.closest('[data-person-edit]');
  const remove = event.target.closest('[data-person-delete]');
  if (!edit && !remove) return;
  const person = peopleRecords.find(person => person.id === Number(edit?.dataset.personEdit || remove?.dataset.personDelete));
  if (!person?.canManage) return;
  if (edit) {
    const form = $('#person-form');
    for (const field of ['id', 'fullName', 'username', 'role']) form.elements.namedItem(field).value = person[field];
    $('#person-form-title').textContent = 'Edit person';
    $('#person-save').textContent = 'Save changes';
    $('#person-error').hidden = true;
    form.elements.namedItem('fullName').focus();
  } else if (await confirmAction(`Delete ${person.fullName} (${person.username})?`, 'Delete person')) {
    savePerson({ action: 'delete', id: person.id });
  }
});
$('#retry-start').addEventListener('click', start);
$('#add-request-item').addEventListener('click', () => {
  if (state.busy || store.get(key('pending', 'request'))) return;
  $('#request-catalog').open = true;
  $('#request-catalog-table button')?.focus();
});
$('#request-catalog-table').addEventListener('click', event => {
  const button = event.target.closest('[data-add-request]');
  if (!button || state.busy || !oversightRoles.includes(state.user.role) || store.get(key('pending', 'request'))) return;
  const rows = requestRows();
  const stockItemId = Number(button.dataset.addRequest);
  let index = rows.findIndex(row => row.stockItemId === stockItemId);
  if (index < 0) { index = rows.length; rows.push({ stockItemId }); }
  renderRequestRows(rows);
  saveDraft($('#request-form'), 'request');
  updateSummary('request');
  $$('#request-items .request-quantity')[index].focus();
});
$('#request-items').addEventListener('click', event => {
  const button = event.target.closest('.remove-request-item');
  if (!button || state.busy || store.get(key('pending', 'request'))) return;
  const rows = requestRows();
  rows.splice($$('#request-items tr[data-stock-item]').indexOf(button.closest('tr')), 1);
  renderRequestRows(rows);
  saveDraft($('#request-form'), 'request');
  updateSummary('request');
  $('#add-request-item').focus();
});
$('#add-delivery-item').addEventListener('click', () => {
  if (state.busy || store.get(key('pending', 'delivery'))) return;
  renderDeliveryRows([...deliveryRows(), {}]);
  saveDraft($('#delivery-form'), 'delivery');
  updateSummary('delivery');
  $$('#delivery-items .delivery-food').at(-1).focus();
});
$('#delivery-items').addEventListener('input', event => {
  if (!event.target.matches('.delivery-food')) return;
  const name = event.target.value.trim().replace(/\s+/g, ' ').toLowerCase();
  const item = state.bootstrap.items.find(item => item.name.toLowerCase() === name);
  const bucket = $('.delivery-bucket', event.target.closest('.delivery-row'));
  if (item) bucket.value = item.category;
  else if (['ice', 'water', 'ice cubes', 'cube ice', 'tube ice', 'drinking water', 'bottled water', 'purified water', 'mineral water'].includes(name)) bucket.value = 'grocery (food & non-food)';
});
$('#delivery-items').addEventListener('click', (event) => {
  const button = event.target.closest('.remove-delivery-item');
  if (!button || state.busy || store.get(key('pending', 'delivery'))) return;
  const rows = deliveryRows();
  rows.splice($$('#delivery-items .delivery-row').indexOf(button.closest('.delivery-row')), 1);
  renderDeliveryRows(rows.length ? rows : [{}]);
  saveDraft($('#delivery-form'), 'delivery');
  updateSummary('delivery');
  $('#delivery-items .delivery-food').focus();
});
$('#cancel-correction').addEventListener('click', () => { if (!state.busy) $('#correction-dialog').close(); });
$('#correction-dialog').addEventListener('cancel', (event) => { if (state.busy || $('#correction-note').readOnly) event.preventDefault(); });
$('#correction-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  if (state.busy) return;
  const condition = $('#correction-note').value.trim();
  if (!condition) return formError(form, 'Enter a correction note.');
  state.busy = true;
  const button = $('button.primary', form); button.disabled = true;
  try {
    // Preserve the same note and key after an uncertain response.
    state.correction.condition ||= condition;
    await postAction(`/api/custody/${state.correction.receiptId}/correct`, state.correction.key, { condition: state.correction.condition, deviceId });
    $('#correction-dialog').close(); feedback('Correction note saved. Stock quantities are unchanged.');
    try { await loadActivity(); } catch { /* Saved note remains recorded. */ }
  } catch (error) {
    if (!error.uncertain) { state.correction.key = id(); state.correction.condition = null; }
    else { $('#correction-note').readOnly = true; $('#cancel-correction').disabled = true; }
    formError(form, error.message);
  } finally { button.disabled = false; state.busy = false; }
});
$('#inventory-item-type').addEventListener('change', updateInventoryFields);
$('#inventory-item-form').addEventListener('submit', event => {
  event.preventDefault();
  const pending = store.get(key('pending', 'inventory-management'));
  if (pending && !pending.blocked) { saveInventoryChange(pending.body); return; }
  const form = event.currentTarget;
  const body = Object.fromEntries(new FormData(form));
  body.action = body.id ? 'edit' : 'add';
  if (body.id) body.expectedOnHand = managedInventory.find(item => item.id === Number(body.id))?.onHand;
  saveInventoryChange(body);
});
$('#inventory-cancel-edit').addEventListener('click', () => { if (!state.busy) resetInventoryForm(); });
$('#inventory-open-editor').addEventListener('click', () => {
  $('#inventory-editor').showModal();
  $('#inventory-item-form').elements.namedItem('name').focus();
});
$('#inventory-close-editor').addEventListener('click', () => { if (!state.busy) $('#inventory-editor').close(); });
$('#inventory-editor').addEventListener('cancel', event => { if (state.busy) event.preventDefault(); });
let inventoryDrag = null;
function finishInventoryDrag(save = false) {
  const drag = inventoryDrag;
  inventoryDrag = null;
  $$('.inventory-dragging, .inventory-drop-before, .inventory-drop-after').forEach(row => row.classList.remove('inventory-dragging', 'inventory-drop-before', 'inventory-drop-after'));
  if (save && drag?.targetId && drag.userId === state.user.id) saveInventoryChange({ action: 'move', id: drag.id, targetId: drag.targetId, position: drag.position });
}
$('#inventory-management-list').addEventListener('pointerdown', event => {
  const handle = event.target.closest('[data-inventory-drag]');
  if (!handle || handle.disabled || event.button !== 0 || state.busy || !oversightRoles.includes(state.user.role) || store.get(key('pending', 'inventory-management'))) return;
  inventoryDrag = { id: Number(handle.dataset.inventoryDrag), userId: state.user.id, pointerId: event.pointerId, startY: event.clientY };
  handle.setPointerCapture(event.pointerId);
  handle.closest('tr').classList.add('inventory-dragging');
});
$('#inventory-management-list').addEventListener('pointermove', event => {
  if (!inventoryDrag || inventoryDrag.pointerId !== event.pointerId || Math.abs(event.clientY - inventoryDrag.startY) < 4) return;
  const row = document.elementFromPoint(event.clientX, event.clientY)?.closest('#inventory-management-list tr[data-inventory-row]');
  $$('.inventory-drop-before, .inventory-drop-after').forEach(row => row.classList.remove('inventory-drop-before', 'inventory-drop-after'));
  inventoryDrag.targetId = null;
  const source = managedInventory.find(item => item.id === inventoryDrag.id);
  const target = managedInventory.find(item => item.id === Number(row?.dataset.inventoryRow));
  if (!source || !target || target.removed || target.id === source.id || target.category !== source.category || target.itemType !== source.itemType) return;
  inventoryDrag.targetId = target.id;
  const bounds = row.getBoundingClientRect();
  inventoryDrag.position = event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after';
  row.classList.add(`inventory-drop-${inventoryDrag.position}`);
});
$('#inventory-management-list').addEventListener('pointerup', event => {
  if (inventoryDrag?.pointerId === event.pointerId) finishInventoryDrag(true);
});
$('#inventory-management-list').addEventListener('pointercancel', () => finishInventoryDrag());
$('#inventory-management-list').addEventListener('lostpointercapture', () => finishInventoryDrag());
$('#inventory-management-list').addEventListener('keydown', async event => {
  const handle = event.target.closest('[data-inventory-drag]');
  if (!handle || handle.disabled || !['ArrowUp', 'ArrowDown'].includes(event.key) || state.busy || !oversightRoles.includes(state.user.role)) return;
  event.preventDefault();
  const item = managedInventory.find(item => item.id === Number(handle.dataset.inventoryDrag));
  if (!item) return;
  const siblings = sortedInventory().filter(row => !row.removed && row.category === item.category && row.itemType === item.itemType);
  const target = siblings[siblings.indexOf(item) + (event.key === 'ArrowUp' ? -1 : 1)];
  if (target) {
    await saveInventoryChange({ action: 'move', id: item.id, targetId: target.id, position: event.key === 'ArrowUp' ? 'before' : 'after' });
    $(`[data-inventory-drag="${item.id}"]`)?.focus();
  }
});
$('#inventory-reset-sort').addEventListener('click', () => {
  inventorySort.key = 'order';
  inventorySort.direction = 1;
  applyInventorySort();
});
$('#inventory-management-list').addEventListener('click', async event => {
  const sortButton = event.target.closest('[data-inventory-sort]');
  if (sortButton && !sortButton.disabled) {
    const key = sortButton.dataset.inventorySort;
    inventorySort.direction = inventorySort.key === key ? -inventorySort.direction : 1;
    inventorySort.key = key;
    applyInventorySort();
    return;
  }
  const button = event.target.closest('[data-inventory-action]');
  if (!button || button.disabled || state.busy || !oversightRoles.includes(state.user.role)) return;
  const item = managedInventory.find(item => item.id === Number(button.dataset.inventoryId));
  if (!item) return;
  const action = button.dataset.inventoryAction;
  if (action === 'edit') {
    const form = $('#inventory-item-form');
    for (const field of ['id', 'name', 'category', 'unit', 'onHand', 'reorderPoint', 'usualPrice']) form.elements.namedItem(field).value = item[field];
    form.elements.namedItem('itemType').value = item.itemType || 'RAW';
    updateInventoryFields();
    form.elements.namedItem('reason').value = '';
    form.elements.namedItem('priceNote').value = '';
    $('button[type="submit"]', form).textContent = 'Save changes';
    $('#inventory-editor').showModal();
    form.elements.namedItem('name').focus();
    return;
  }
  if (action === 'history') {
    populatePriceItems();
    $('#price-item').value = String(item.id);
    await setTask('prices');
    return;
  }
  if (action === 'remove' && !await confirmAction(`Remove ${item.name} from active inventory? Historical records will remain. You can restore the item here.`, 'Remove item')) return;
  await saveInventoryChange({ action, id: item.id });
});
document.addEventListener('keydown', event => {
  if (event.target.matches('input[type="number"]') && ['ArrowUp', 'ArrowDown'].includes(event.key)) event.preventDefault();
});
window.addEventListener('storage', updateSyncStatus);
window.addEventListener('online', checkConnection);
window.addEventListener('offline', checkConnection);
window.setInterval(checkConnection, 30000);
window.setInterval(refreshDishStatusDate, 1000);
window.addEventListener('focus', refreshDishStatusDate);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshDishStatusDate(); });
let installPrompt;
window.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); installPrompt = event; $('#install-button').classList.remove('hidden'); });
$('#install-button').addEventListener('click', async () => { if (installPrompt) { await installPrompt.prompt(); installPrompt = null; $('#install-button').classList.add('hidden'); } });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
start();
