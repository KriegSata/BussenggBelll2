const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = { user: null, bootstrap: null, task: null, undo: null, busy: false, correction: null, activityReceipts: [] };
const titles = { request: 'Request stock', delivery: 'Receive delivery', batch: 'Log cooking', service: 'Log service', activity: 'Recent activity', overview: 'Overview', inventory: 'Manage inventory', dishes: 'Dish status', override: 'Override', payments: 'Payments', bookingPayments: 'Booking payments', pendingInvoices: 'All Pending Invoices', editPrices: 'Edit Price', paymentHistory: 'Payment history', approvals: 'Approvals', reserve: 'Stock reservation', reports: 'Reports', backup: 'Backups', people: 'Add people', takeout: 'For takeout', kitchenStock: 'Kitchen stock', supplyHistory: 'Kitchen supply history', eod: 'EOD' };
const tasks = { KITCHEN: ['batch', 'service', 'takeout', 'kitchenStock', 'delivery'], WAITER: ['service'], ACCOUNTANT: ['payments', 'bookingPayments'], MANAGER: ['request', 'delivery', 'batch', 'service', 'payments', 'takeout', 'kitchenStock', 'supplyHistory'], OWNER: ['request', 'delivery', 'batch', 'service', 'payments', 'takeout', 'kitchenStock', 'supplyHistory'], ONLINE_MARKETING: ['overview'] };
const oversightRoles = ['MANAGER', 'OWNER'];
titles.bookings = 'Table bookings';
tasks.WAITER.push('bookings');
const oversightTasks = [...tasks.MANAGER, 'bookings', 'bookingSchedule'];
titles.bookingSchedule='Booking settings';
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
      if (state.task === 'kitchenStock') await kitchenSupplies.load();
      if (state.task === 'approvals') await loadApprovals();
    }
  } catch (error) { feedback(error.message, true); }
  finally {
    state.busy = false;
    $('#station-select').disabled = false;
    Object.keys(forms).forEach(task => lockForm(task, false));
    lockInventoryManager();
    updateSyncStatus();
  }
}
let feedbackTimer;
let feedbackSwipe = null;
function dismissFeedback() {
  clearTimeout(feedbackTimer);
  feedbackSwipe = null;
  $('#feedback').hidden = true;
}
$('#feedback-close').addEventListener('click', dismissFeedback);
$('#feedback').addEventListener('pointerdown', event => {
  if (event.pointerType !== 'touch' || $('#feedback').hidden || event.target.closest('button')) return;
  feedbackSwipe = { id:event.pointerId, x:event.clientX, y:event.clientY };
  $('#feedback').setPointerCapture?.(event.pointerId);
});
$('#feedback').addEventListener('pointerup', event => {
  if (!feedbackSwipe || feedbackSwipe.id !== event.pointerId) return;
  const dx = Math.abs(event.clientX-feedbackSwipe.x), dy = Math.abs(event.clientY-feedbackSwipe.y);
  feedbackSwipe = null;
  if (dx >= 60 && dx > dy*1.5) dismissFeedback();
});
$('#feedback').addEventListener('pointercancel', () => { feedbackSwipe = null; });
function feedback(message, error = false, undo = null) {
  clearTimeout(feedbackTimer);
  feedbackSwipe = null;
  $('#feedback').hidden = false;
  $('#feedback').classList.toggle('error', error);
  $('#feedback-message').textContent = message;
  state.undo = undo;
  $('#undo-button').hidden = !undo;
  if (undo) store.set(`last-undo:${state.user.id}`, undo);
  feedbackTimer = setTimeout(dismissFeedback, 4000);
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
  return $$('#delivery-items .delivery-row').map((row) => ({ name: $('.delivery-food', row).value, kilos: $('.accepted-kilos', row).value, rejectedKilos: $('.rejected-kilos', row)?.value || '', category: $('.delivery-bucket', row).value }));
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
  $('#delivery-items').innerHTML = rows.map((row, index) => `<div class="delivery-row"><label>Item<input class="delivery-food" list="food-options" maxlength="100" required placeholder="Choose or type item" value="${escapeHTML(row.name || '')}" aria-label="Food ${index + 1}"></label><label>Bucket<select class="delivery-bucket" aria-label="Bucket for item ${index + 1}">${['raw food', 'grocery (food & non-food)'].map(bucket => `<option value="${escapeHTML(bucket)}" ${(row.category || state.bootstrap?.items.find(item => item.name.toLowerCase() === (row.name || '').trim().toLowerCase())?.category || 'raw food') === bucket ? 'selected' : ''}>${escapeHTML(bucket)}</option>`).join('')}</select></label><label>Accepted kg<input class="accepted-kilos" type="number" min="0.1" step="0.1" inputmode="decimal" required placeholder="Kilos" value="${escapeHTML(row.kilos || '')}" aria-label="Accepted kilos for food ${index + 1}"></label><label>Rejected kg<input class="rejected-kilos" type="number" min="0" step="0.1" inputmode="decimal" placeholder="0" value="${escapeHTML(row.rejectedKilos || '')}" aria-label="Rejected kilos for food ${index + 1}"></label><button type="button" class="text-button remove-delivery-item" aria-label="Remove food ${index + 1}">Remove</button></div>`).join('');
}
function updateCookingIngredient(reset = false) {
  const nonFood = /^(?:alcohol|bleach|chlorine|detergent|dish\s*liquid|dishwashing\s*liquid|downy|fabric\s*conditioner|foil|aluminum\s*foil|cling\s*wrap|garbage\s*bag|trash\s*bag|gasul|lpg|napkin|tissue|paper\s*towel|plastic\s*(?:bag|cup|gloves)(?:\s*\([^)]*\))?|gloves|powder|soap|sponge|straw|toothpick|uling|charcoal|zonrox)$/i;
  const select = $('#batch-item'), previous = select.value;
  const dish = (state.bootstrap.dishes || []).find(dish => dish.id === Number($('#batch-dish').value));
  const linked = dish?.ingredientIds || [];
  const items = state.bootstrap.items.filter(item => !nonFood.test(String(item.name || '').trim().replace(/\s+/g, ' ')) && (!linked.length || linked.includes(item.id)));
  select.innerHTML = '<option value="" disabled selected>'+ (linked.length && !items.length ? 'Linked ingredients unavailable' : 'Choose a raw ingredient')+'</option>'+items.map(item=>'<option value="'+item.id+'">'+escapeHTML(item.name)+'</option>').join('');
  select.value = linked.length && items.length === 1 ? String(items[0].id) : !reset && items.some(item=>String(item.id)===previous) ? previous : '';
}
function populateStockOptions() {
  const options = '<option value="" disabled selected>Choose a raw material</option>' + state.bootstrap.items.map((item) => `<option value="${item.id}">${escapeHTML(item.name)}</option>`).join('');
  $$('.item-select').forEach((select) => { const previous = select.value; select.innerHTML = options; if (previous) select.value = previous; });
  const dishes = '<option value="" disabled selected>Choose a prepared dish</option>' + (state.bootstrap.dishes || []).map(dish => `<option value="${dish.id}">${escapeHTML(dish.name)}</option>`).join('');
  $$('.dish-select').forEach(select => { const previous = select.value; select.innerHTML = dishes; if (previous) select.value = previous; });
  updateCookingIngredient();
  $('#food-options').innerHTML = state.bootstrap.items.map((item) => `<option value="${escapeHTML(item.name)}"></option>`).join('');
  renderRequestCatalog();
}
function saveDraft(form, task) { store.set(key('draft', task), fieldValues(form)); }
function restoreForm(task) {
  const form = document.getElementById(forms[task]);
  if (!form) return;
  form.reset();
  if (task === 'delivery') $('#delivery-purchase-id').value = '';
  const draft = store.get(key('draft', task), {});
  if (task === 'delivery') renderDeliveryRows(draft.deliveryRows?.length ? draft.deliveryRows : [{}]);
  if (task === 'request') renderRequestRows(draft.requestRows || (draft['request-item'] ? [{ stockItemId: Number(draft['request-item']), quantity: draft['request-kilos'] }] : []));
  for (const [fieldId, value] of Object.entries(draft)) {
    const field = document.getElementById(fieldId);
    if (field && form.contains(field)) field.value = value;
  }
  if (task === 'batch') updateCookingIngredient();
  const savedKind = draft.eventKind === 'LEFTOVER' ? 'REFILL' : draft.eventKind;
  const radio = $$('input[name="event-kind"]', form).find((field) => field.value === savedKind);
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
    const emptyText = hint.dataset.stockFor === 'batch-item' && $('#batch-dish')?.value ? 'Choose a raw ingredient' : 'Choose a dish';
    hint.textContent = item ? `Available raw stock: ${kg(item.onHand - item.reserved)} · Freezer: ${kg(item.freezer)}` : emptyText;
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
  const needsReorder = item => Number(item.onHand || 0) - Number(item.reserved || 0) <= Number(item.reorderPoint || 0);
  return ['raw food', 'grocery (food & non-food)'].flatMap(bucket => {
    const rows = items.filter(item => item.category === bucket)
      .sort((a, b) => Number(needsReorder(b)) - Number(needsReorder(a)));
    return expandedOverviewBuckets.has(bucket) ? rows : rows.slice(0, 5);
  });
}
function renderStockOverview() {
  const items = overviewStockItems();
  $('#stock-overview-date').textContent = new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) + ' · Cebu';
  $('#stock-overview-table').innerHTML = ['raw food', 'grocery (food & non-food)'].map(bucket => {
    const expanded = expandedOverviewBuckets.has(bucket);
    const id = bucket === 'raw food' ? 'show-raw-stocks' : 'show-grocery-stocks';
    const rows = items.filter(item => item.category === bucket);
    return '<section class="stock-bucket"><div class="stock-bucket-heading"><h4>' + escapeHTML(bucket === 'raw food' ? 'Raw food' : 'Grocery (food & non-food)') + '</h4><button type="button" id="' + id + '" class="secondary stock-bucket-toggle" data-stock-bucket="' + escapeHTML(bucket) + '" aria-pressed="' + expanded + '" aria-controls="' + id + '-table">' + (expanded ? 'Show less' : 'Show all') + '</button></div><div id="' + id + '-table">' + (rows.length ? '<table><thead><tr><th>Stock item</th><th>On hand</th><th>Available</th><th>Reserved</th><th>Unit price (PHP)</th><th>Status</th></tr></thead><tbody>' + rows.map(item => {
      const available = Number(item.onHand || 0) - Number(item.reserved || 0);
      const low = available <= Number(item.reorderPoint || 0);
      return '<tr class="' + (low ? 'stock-low' : '') + '"><td><strong>' + escapeHTML(item.name) + '</strong></td><td>' + inventoryQuantity(item.onHand, item.unit) + '</td><td>' + inventoryQuantity(available, item.unit) + '</td><td>' + inventoryQuantity(item.reserved, item.unit) + '</td><td>' + requestMoney(item.usualPrice || 0) + ' / ' + escapeHTML(item.unit || 'kg') + '</td><td><span class="stock-status ' + (low ? 'stock-status-low' : 'stock-status-ok') + '">' + (low ? 'Reorder soon' : 'Available') + '</span></td></tr>';
    }).join('') + '</tbody></table>' : '<p class="muted">No stock items in this bucket.</p>') + '</div></section>';
  }).join('');
}
let managedInventory = [];
const inventorySort = { key: 'order', direction: 1 };
let inventoryPage = 0;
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
  if (!body) { applyInventoryPage(); return; }
  const rows = new Map($$('[data-inventory-row]', body).map(row => [Number(row.dataset.inventoryRow), row]));
  sortedInventory().forEach(item => { if (rows.has(item.id)) body.append(rows.get(item.id)); });
  $$('[data-inventory-sort]').forEach(button => {
    const active = button.dataset.inventorySort === inventorySort.key;
    button.closest('th').setAttribute('aria-sort', active ? (inventorySort.direction === 1 ? 'ascending' : 'descending') : 'none');
    $('span', button).textContent = active ? (inventorySort.direction === 1 ? '↑' : '↓') : '↕';
  });
  applyInventoryPage();
}
function applyInventoryPage() {
  const query = $('#inventory-name-filter').value.trim().toLocaleLowerCase();
  const items = sortedInventory().filter(item => item.name.toLocaleLowerCase().includes(query));
  const pages = Math.max(1, Math.ceil(items.length / 8));
  inventoryPage = Math.max(0, Math.min(inventoryPage, pages - 1));
  const visible = new Set(items.slice(inventoryPage * 8, (inventoryPage + 1) * 8).map(item => Number(item.id)));
  $$('[data-inventory-row]', $('#inventory-management-list')).forEach(row => { row.hidden = !visible.has(Number(row.dataset.inventoryRow)); });
  const shown = [...new Set([0, pages - 1, inventoryPage - 1, inventoryPage, inventoryPage + 1])].filter(page => page >= 0 && page < pages).sort((a, b) => a - b);
  const button = (page, label, disabled = false) => `<button type="button" data-inventory-page="${page}" ${disabled ? 'disabled' : ''} ${page === inventoryPage ? 'aria-current="page"' : ''}>${label}</button>`;
  $('#inventory-pagination').innerHTML = `<span class="report-table-range" role="status" aria-live="polite">${items.length ? `${inventoryPage * 8 + 1}–${Math.min((inventoryPage + 1) * 8, items.length)} of ${items.length} items` : 'No matching items.'}</span>`
    + (pages > 1 ? `<nav class="report-table-pages" aria-label="Inventory pages">${button(inventoryPage - 1, 'Previous', inventoryPage === 0)}${shown.map((page, index) => (index && page > shown[index - 1] + 1 ? '<span aria-hidden="true">…</span>' : '') + button(page, page + 1)).join('')}${button(inventoryPage + 1, 'Next', inventoryPage === pages - 1)}</nav>` : '');
}
let inventoryManagementAvailable = false;
function updateInventoryFields() {
  const form = $('#inventory-item-form');
  const dish = form.elements.namedItem('itemType').value === 'DISH';
  form.elements.namedItem('itemType').disabled = Boolean(form.elements.namedItem('id').value);
  $('#inventory-raw-fields').hidden = dish;
  $('#inventory-raw-fields').disabled = dish;
  const ingredients = $('#inventory-ingredients');
  $('#inventory-ingredient-field').hidden = !dish;
  ingredients.disabled = !dish;
  const nonFood = /^(?:alcohol|bleach|chlorine|detergent|dish\s*liquid|dishwashing\s*liquid|downy|fabric\s*conditioner|foil|aluminum\s*foil|cling\s*wrap|garbage\s*bag|trash\s*bag|gasul|lpg|napkin|tissue|paper\s*towel|plastic\s*(?:bag|cup|gloves)(?:\s*\([^)]*\))?|gloves|powder|soap|sponge|straw|toothpick|uling|charcoal|zonrox)$/i;
  const linked = managedInventory.find(item=>item.id===Number(form.elements.namedItem('id').value))?.ingredientIds || [];
  ingredients.innerHTML = managedInventory.filter(item=>item.itemType==='RAW'&&!item.removed&&!nonFood.test(String(item.name || '').trim().replace(/\s+/g, ' '))).map(item=>'<option value="'+item.id+'"'+(linked.includes(item.id)?' selected':'')+'>'+escapeHTML(item.name)+'</option>').join('');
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
async function loadInventoryManager(recentlyRemovedId = null) {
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
  items = items.filter(item => !Number(item.removed) || Number(item.id) === Number(recentlyRemovedId));
  if (!inventoryManagementAvailable) $('#inventory-management-status').textContent = '';
  inventoryManagementAvailable = true;
  managedInventory = items;
  const pendingInventory = store.get(key('pending', 'inventory-management'));
  if (pendingInventory?.body?.name && !$('#inventory-item-form').elements.namedItem('name').value) {
    const form = $('#inventory-item-form');
    for (const [name, value] of Object.entries(pendingInventory.body)) { const field = form.elements.namedItem(name); if (field) field.value = value; }
    updateInventoryFields();
  }
  const descriptions = { edit: 'Load this item into the form below to change its name or details.', hide: 'Hide this item from the stock overview. It stays available for operations.', show: 'Show this item in the stock overview again.', remove: 'Remove this item from active lists while keeping its history. You can restore it later.', restore: 'Return this removed item to active inventory.' };
  const button = (item, action, label, content = label) => `<button type="button" class="secondary" data-inventory-id="${item.id}" data-inventory-action="${action}" title="${escapeHTML(descriptions[action])}" aria-label="${escapeHTML(label + ' ' + item.name)}">${content}</button>`;
  const eye = visible => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>${visible ? '' : '<path d="m3 3 18 18"/>'}</svg>`;
  $('#inventory-management-list').innerHTML = items.length ? '<table><thead><tr>' + inventorySortHeader() + '</tr></thead><tbody>' + items.map(item => {
    const actions = item.removed ? button(item, 'restore', 'Restore') : button(item, 'edit', 'Edit') + button(item, item.visible ? 'hide' : 'show', item.visible ? 'Hide' : 'Show', eye(item.visible)) + button(item, 'remove', 'Remove');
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
    await loadInventoryManager(pending.body.action === 'remove' ? pending.body.id : null);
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
  select.innerHTML = '<option value="">Choose a cooked batch</option>' + batches.filter(batch => batch.standby > 0).map(batch => `<option value="${batch.id}">${batchCode(batch.id)} · ${escapeHTML(batch.name)} · ${escapeHTML(batch.service)} · ${kg(batch.standby)} standby · ${batch.hasDisplay ? 'Refill' : 'Display'}</option>`).join('');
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
    const action = batch?.hasDisplay ? 'Refill' : 'Display';
    $('#display-form h3').textContent = `${action} cooked food`;
    $('#display-form button[type=submit]').textContent = `Save ${action.toLowerCase()}`;
    $('#display-all').textContent = `${action} all standby`;
    $('#display-input').textContent = batch ? `Cooked input: ${kg(batch.cooked)} · Already displayed: ${kg(batch.display)} · Standby: ${kg(batch.standby)} · Freezer: ${kg(batch.freezer)}` : 'Choose a batch logged by Kitchen.';
    $('.entry-summary', form).textContent = batch && valid ? `${action} ${kg(kilos)} · Total sent to service: ${kg(batch.display + kilos)} · Standby: ${kg(batch.standby - kilos)} · Valid: Yes` : 'Valid: No · Choose a batch and enter positive display kilos within its standby quantity.';
    return;
  }
  if (task === 'service') {
    const kind = $('input[name="event-kind"]:checked')?.value || 'REFILL';
    const isLeftover = kind === 'LEFTOVER';
    const leftoverFields = $('#leftover-fields'), decisionField = $('#service-decision'), reasonField = $('#service-reason'), reasonWrap = $('#service-reason-wrap');
    if (leftoverFields) leftoverFields.hidden = !isLeftover;
    if (decisionField) decisionField.disabled = !isLeftover;
    const isDiscard = isLeftover && (decisionField?.value || 'DISCARD') === 'DISCARD';
    if (reasonWrap) reasonWrap.hidden = !isDiscard;
    if (reasonField) { reasonField.disabled = !isDiscard; reasonField.required = isDiscard; }
    $('#service-kilos').setAttribute('aria-label', `${$('input[name="event-kind"]:checked').nextElementSibling.textContent} quantity in kilograms`);
  }
  let text = '';
  const item = (selector) => (selector === '#service-item' || selector === '#batch-dish' ? state.bootstrap.dishes || [] : state.bootstrap.items).find((entry) => entry.id === Number($(selector).value))?.name || '';
  if (task === 'batch' && $('#raw-kilos').value) {
    const parts = [item('#batch-dish'), item('#batch-item'), `${kg($('#raw-kilos').value)} raw → ${kg($('#cooked-kilos').value)} cooked`].filter(Boolean);
    text = parts.join(' · ');
  }
  if (task === 'service' && $('#service-kilos').value) text = `${$('input[name="event-kind"]:checked').nextElementSibling.textContent} · ${item('#service-item')} · ${kg($('#service-kilos').value)}`;
  if (task === 'delivery') text = deliveryRows().filter((row) => row.name.trim() && Number(row.kilos) > 0).map((row) => `${row.name.trim()} ${kg(row.kilos)}`).join(' · ');
  $('.entry-summary', form).textContent = text ? `${text} · ${$('#current-service').selectedOptions[0].textContent}` : 'Enter quantities to prepare this entry.';
}
async function setTask(task, focus = true) {
  if (state.busy) return;
  if (task === 'bookingPayments' && state.user.role !== 'ACCOUNTANT') return;
  if (task === 'bookingSchedule' && !oversightRoles.includes(state.user.role)) return;
  if (task === 'bookings' && !['WAITER','MANAGER','OWNER'].includes(state.user.role)) return;
  if (state.user.role === 'ONLINE_MARKETING' && task !== 'overview') return;
  if (['pendingInvoices','editPrices','paymentHistory'].includes(task) && !['ACCOUNTANT','MANAGER','OWNER'].includes(state.user.role)) return;
  if (task === 'takeout' && !['OWNER', 'MANAGER', 'KITCHEN'].includes(state.user.role)) return;
  if (task === 'kitchenStock' && !['OWNER', 'MANAGER', 'KITCHEN'].includes(state.user.role)) return;
  if (['request', 'reserve', 'dishes', 'inventory', 'reports', 'people'].includes(task) && !oversightRoles.includes(state.user.role)) return;
  if (state.task === 'eod' || task === 'eod') resetEodPreview();
  const previousTask = state.task;
  state.task = task;
  store.set(`task:${state.user.id}`, task);
  const inOversight = task === 'override' || oversightTasks.includes(task);
  $$('[data-task]').forEach((button) => {
    const active = button.dataset.task === task || (button.dataset.task === 'payments' && ['pendingInvoices','editPrices','paymentHistory'].includes(task)) || (button.dataset.task === 'override' && inOversight);
    if (active) {
      button.setAttribute('aria-current', 'page');
      button.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    } else button.removeAttribute('aria-current');
  });
  $$('[data-panel]').forEach((panel) => panel.classList.toggle('active', panel.dataset.panel === task));
  if (task === 'payments' || task === 'pendingInvoices') {
    $(task === 'pendingInvoices' ? '#pending-invoices-page-content' : '#pending-invoices-home').append($('#pending-invoices-card'));
  }
  if (task === 'payments' || task === 'editPrices') {
    $(task === 'editPrices' ? '#edit-prices-page-content' : '#edit-prices-home').append($('#edit-prices-card'));
    updateEditPricePage();
  }
  if (task === 'payments' || task === 'paymentHistory' || task === 'reports') {
    const historyHome = task === 'paymentHistory' ? '#payment-history-page-content' : task === 'reports' ? '#reports-payment-history-home' : '#payment-history-home';
    $(historyHome).append($('#payment-history-section'));
    $('#payment-history-see-all').hidden = task !== 'payments';
    $('#payment-history-pagination').hidden = task === 'payments';
    if (previousTask !== task) paymentPage = 1;
  }
  $('#task-title').textContent = titles[task];
  $('#people-message').hidden = task !== 'people';
  $('#refresh-stock').hidden = task !== 'overview' || state.user.role === 'ONLINE_MARKETING';
  $('#refresh-stock').textContent = state.user.role === 'ONLINE_MARKETING' ? 'Refresh takeout' : 'Refresh stock';
  $('#refresh-payments').hidden = task !== 'payments';
  $('#manage-inventory').hidden = task !== 'overview' || !oversightRoles.includes(state.user.role);
  $('#print-eod').hidden = task !== 'eod' || $('#eod-results').hidden;
  $$('[data-page-action]').forEach(button => {
    button.hidden = button.dataset.pageAction !== (['pendingInvoices','editPrices','paymentHistory'].includes(task) ? 'payments' : task);
  });
  if (task === 'override') $('#override-task').value = '';
  $('#return-to-override').classList.toggle('hidden', !oversightRoles.includes(state.user.role) || !oversightTasks.includes(task));
  if (forms[task] && focus) $('select, input:not([type=radio]), button', document.getElementById(forms[task]))?.focus();
  try {
    if (task === 'activity') await loadActivity();
    if (task === 'request' || task === 'reserve') await loadRequests();
    if (task === 'service') await loadCookedBatches();
    if (task === 'delivery') await deliveryOrders.load();
    if (task === 'bookings') await tableBookings.load();
    if (task === 'bookingPayments') await bookingPaymentReview.load();
    if (task === 'bookingSchedule') await bookingSchedule.load();
    if (task === 'overview') { await loadOverview(); await loadKitchenMovementWidgets(); }
    if (task === 'inventory') await loadInventoryManager();
    if (task === 'dishes') await loadDishStatus();
    if ((task === 'payments' && previousTask !== 'editPrices') || task === 'pendingInvoices' || task === 'paymentHistory') await loadPayments();
    if (task === 'editPrices' && (paymentDataUser !== state.user.id || !['payments','editPrices'].includes(previousTask))) await loadPayments();
    if (task === 'approvals') await loadApprovals();
    if (task === 'reports') await loadEodInbox();
    if (task === 'reports') { await loadReports(); await loadPayments(); }
    if (task === 'backup') await loadBackups();
    if (task === 'people') await loadPeople();
    if (task === 'takeout') await takeout.load();
    if (task === 'kitchenStock') await kitchenSupplies.load();
    if (task === 'supplyHistory') await loadOwnerKitchenSupplyHistory();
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
      const accepted = Number(row.kilos), rejected = Number(row.rejectedKilos || 0);
      if (!name || !Number.isFinite(accepted) || accepted <= 0 || !Number.isFinite(rejected) || rejected < 0) throw new Error('Choose or type a food and enter positive accepted kilos and nonnegative rejected kilos for each row.');
      const normalized = name.toLocaleLowerCase();
      if (names.has(normalized)) throw new Error(`Combine ${name} into one row to avoid counting it twice.`);
      names.add(normalized);
      const stock = state.bootstrap.items.find((item) => item.name.toLocaleLowerCase() === normalized);
      return { ...(stock ? { stockItemId: stock.id, estimatedPrice: Number(stock.usualPrice || 0) } : { name, estimatedPrice: 0 }), category: row.category, kilos: accepted + rejected, acceptedKilos: accepted, rejectedKilos: rejected };
    });
    if (!items.length) throw new Error('Enter accepted kilos for at least one item.');
    return { path: '/api/deliveries', body: { purchaseRequestId: Number($('#delivery-purchase-id').value) || undefined, supplierName: $('#supplier-name').value.trim(), photoPath: $('#delivery-photo').value, items } };
  }
  if (task === 'batch') {
    const rawKilos = Number($('#raw-kilos').value), cookedKilos = Number($('#cooked-kilos').value), freezerKilos = Number($('#freezer-kilos').value);
    if (freezerKilos > cookedKilos) throw new Error('Freezer kilos cannot exceed cooked kilos.');
    const stock = state.bootstrap.items.find((item) => item.id === Number($('#batch-item').value));
    const dish = (state.bootstrap.dishes || []).find(dish => dish.id === Number($('#batch-dish').value));
    if (!dish || !stock) throw new Error('Choose a prepared dish and a raw material.');
    if (dish.ingredientIds?.length && !dish.ingredientIds.includes(stock.id)) throw new Error('Choose an ingredient linked to this dish.');
    if (rawKilos > stock.onHand - stock.reserved) throw new Error('Raw kilos exceed available stock. Adjust the quantity or refresh availability.');
    return { path: '/api/batches', body: { stockItemId: stock.id, dishId: dish.id, rawKilos, cookedKilos, freezerKilos, service } };
  }
  const kind = $('input[name="event-kind"]:checked').value;
  const decision = kind === 'LEFTOVER' ? ($('#service-decision')?.value || 'DISCARD') : undefined;
  const reason = kind === 'LEFTOVER' && decision === 'DISCARD' ? ($('#service-reason')?.value || '').trim() : undefined;
  if (kind === 'LEFTOVER' && decision === 'DISCARD' && !reason) throw new Error('Enter a discard reason for leftover waste.');
  return { path: '/api/service-logs', body: { kind, stockItemId: Number($('#service-item').value), kilos: Number($('#service-kilos').value), service, ...(decision ? { decision } : {}), ...(reason ? { reason } : {}) } };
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
    if (task === 'batch') {
      updateCookingIngredient();
      if (previous['batch-item']) $('#batch-item').value = previous['batch-item'];
    }
    if (task === 'service') {
      const savedKind = previous.eventKind === 'LEFTOVER' ? 'REFILL' : previous.eventKind;
      const radio = $$('input[name="event-kind"]', form).find((field) => field.value === savedKind);
      if (radio) radio.checked = true;
    }
    if (task === 'delivery') { $('#delivery-purchase-id').value = ''; renderDeliveryRows(); $('#supplier-name').value = previous['supplier-name']; }
    if (task === 'request') renderRequestRows();
    saveDraft(form, task);
    updateSummary(task);
    const handoffSummary = result.handoff
      ? `. Kitchen released ${result.handoff.releasedKilos} kg; Waiter received ${result.handoff.receivedKilos} kg; discrepancy ${result.handoff.discrepancyKilos} kg.`
      : '';
    const savedMessage = `Saved: ${pending.summary}${handoffSummary}`;
    feedback(savedMessage, false, undo);
    const focusTarget = $('input[type=number]', form);
    lockForm(task, false);
    focusTarget?.focus();
    if (focusTarget && window.matchMedia('(max-width: 800px)').matches) focusTarget.scrollIntoView({ block: 'center' });
    try { await refreshStock(); if (task === 'request' || task === 'reserve') await loadRequests(); if (task === 'delivery') await deliveryOrders.saved(Number(pending.body.purchaseRequestId || 0)); } catch { feedback(`${savedMessage}. Availability could not refresh.`, false, undo); }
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
  const userId=state.user.id, reservationPage=state.task==='reserve';
  const result = await api('/api/requests');
  if(state.user.id!==userId || !oversightRoles.includes(state.user.role))return;
  const requests=reservationPage?result.requests.filter(request=>request.status==='APPROVED'):result.requests;
  const list=$(reservationPage?'#reservation-requests':'#requests');
  list.innerHTML = requests.length ? `<table><thead><tr><th>Request</th><th>Requested by</th><th>Service / quantity</th><th>Overall cost</th><th>Status</th><th>Action</th></tr></thead><tbody>${requests.map((request) => {
    const actions = [];
    if (request.status === 'DRAFT') actions.push(`<button class="secondary" data-request="${request.id}" data-action="decline">Decline</button>`);
    if (request.status === 'DRAFT' && ['MANAGER', 'OWNER'].includes(state.user.role)) actions.push(`<button class="secondary" data-request="${request.id}" data-action="approve">Approve</button>`);
    if (reservationPage && request.status === 'APPROVED' && oversightRoles.includes(state.user.role)) actions.push(`<button class="secondary" data-request="${request.id}" data-action="reserve">Reserve stock</button>`);
    if (!reservationPage && oversightRoles.includes(state.user.role)) {
      const ready = request.status === 'PENDING_FULFILLMENT';
      const explanation = request.status === 'DRAFT' ? 'Awaiting approval' : request.status === 'APPROVED' ? 'Awaiting stock reservation' : '';
      actions.push(`<button class="secondary" data-request="${request.id}" data-action="received" ${ready ? '' : 'disabled'} title="${escapeHTML(explanation)}">Mark received</button>`);
    }
    if (request.status === 'DRAFT' && oversightRoles.includes(state.user.role)) actions.push(`<button class="text-button" data-request="${request.id}" data-action="cancel">Cancel request</button>`);
    return `<tr><td>${escapeHTML(request.reference)}</td><td>${escapeHTML(request.requested_by_name)}</td><td>${escapeHTML(request.service)} · ${Number(request.kilos)} in item units</td><td>${request.total_cost == null ? '—' : requestMoney(request.total_cost)}</td><td>${escapeHTML(request.status.replaceAll('_', ' '))}</td><td>${actions.join(' ')}${!reservationPage && request.status==='APPROVED'?'<span class="muted">Reserve from Stock reservation</span>':''}</td></tr>`;
  }).join('')}</tbody></table>` : `<p class="muted">${reservationPage?'No approved requests awaiting reservation.':'No requests yet.'}</p>`;
  $$('[data-request]', list).forEach((button) => button.addEventListener('click', async () => {
    if (state.busy) return;
    if (button.disabled) return;
    state.busy = true;
    button.disabled = true;
    $('#station-select').disabled = true;
    try {
      if (button.dataset.action === 'decline' && !await confirmAction('Decline this request?', 'Decline request')) return;
      if (button.dataset.action === 'cancel' && !await confirmAction('Cancel this draft request?', 'Cancel request')) return;
      button.dataset.key ||= id();
      await postAction(`/api/requests/${button.dataset.request}/${button.dataset.action}`, button.dataset.key);
      const messages = { decline: 'declined', cancel: 'cancelled', approve: 'approved', reserve: 'stock reserved', received: 'marked received' };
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
  list.before(status);
  list.replaceChildren();
  status.textContent = 'Loading approvals…';
  let results;
  try {
    results = await Promise.all([api('/api/requests'), api('/api/purchases'), api('/api/payments'), api('/api/approvals/price-changes')]);
  } catch (error) {
    if (load === approvalLoad && state.user.id === userId) {
      list.innerHTML = '<p class="muted">No pending approvals are available right now. Refresh to check again.</p>';
      status.textContent = 'Approvals could not be loaded. The page is still available; refresh to retry.';
    }
    return;
  }
  if (load !== approvalLoad || state.user.id !== userId) return;
  const [{ requests }, { purchases }, { payments }, { approvals }] = results;
  const money = (value) => Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const entries = [
    ...requests.filter((entry) => entry.status === 'DRAFT').map((entry) => ({
      ...entry, kind: 'requests', label: 'Stock request', action: 'approve',
      button: 'Approve request',
      detail: `${entry.requested_by_name} · ${entry.service} · ${kg(entry.kilos)}`
    })),
    ...purchases.filter((entry) => entry.status === 'PENDING_APPROVAL').map((entry) => ({
      ...entry, kind: 'purchases', label: 'Purchase request', action: 'approve', button: 'Approve purchase',
      detail: `${entry.prepared_by_name} · ${entry.supplier_name || 'No supplier specified'} · Estimate ${money(entry.total_estimate)} · Authorized with 5% allowance: ${money(entry.authorization_limit)}`
    })),
    ...payments.filter((entry) => entry.status === 'PENDING_APPROVAL').map((entry) => ({
      ...entry, kind: 'payments', label: 'Payment', action: 'approve', button: 'Approve payment',
      detail: `${entry.prepared_by_name} · ${entry.purchase_reference} · ${money(entry.amount)} · ${entry.method}`
    })),
    ...(approvals || []).map(entry => ({ ...entry, id: entry.id, reference: entry.invoice_reference, prepared_by: entry.requested_by, reviewRole: 'OWNER', kind: 'price-change', label: 'Price Change Request', action: 'approve', button: 'Approve price change', detail: `${entry.supplier_name || 'Supplier'} · Old price ${money(entry.original_price)} · Requested ${money(entry.requested_price)} · Qty ${entry.quantity ?? '—'} · ${entry.reason}` }))
  ];
  status.textContent = entries.length ? `${entries.length} item${entries.length === 1 ? '' : 's'} to review.` : 'All clear. No pending approvals.';
  renderApprovalInbox({ list, entries, userId, state, $, $$, escapeHTML, requestMoney, confirmAction, postAction, id, feedback, reload: loadApprovals, store });
  const selectionCount = $('[data-selection-count]', list);
  if (entries.length) selectionCount.after(status);
}
let approvedPaymentPurchases = [];
let paymentPage = 1;
let paymentLoad = 0;
let paymentDataUser = null;
let pendingInvoicePage = 1;
let pendingInvoiceFilters = '';
let selectedPaymentPurchases = new Set();
let visiblePaymentPurchases = [];
let paymentReviewEdits = new Map();
let paymentSortField = 'due_date';
let paymentSortAscending = { due_date: true, amount: false, reference: false, supplier: false, status: false };
const paymentSortColumns = [['due','due_date','Due date'],['amount','amount','Amount'],['invoice','reference','Invoice #'],['supplier','supplier','Supplier & category'],['status','status','Status']];
const paymentPriceChangeReasons = ['Market Fluctuation', 'Supplier Discount', 'Correction'];
function paymentReviewLines(purchase) {
  return Array.isArray(purchase.items) && purchase.items.length ? purchase.items : [{ id: null, name: purchase.invoice_description || 'Invoice total', quantity: 1, unit: 'invoice', unitPrice: Number(purchase.total_estimate || 0), actualPaidPrice: Number(purchase.effective_total_estimate ?? purchase.total_estimate ?? 0) }];
}
function paymentReviewEditKey(invoiceId, itemId) { return `${invoiceId}:${itemId ?? 'invoice'}`; }
function paymentReviewActualPrice(purchase, item) {
  const edit = paymentReviewEdits.get(paymentReviewEditKey(purchase.id, item.id));
  return Number(edit?.actualPaidPrice ?? item.draftPrice ?? item.actualPaidPrice ?? item.unitPrice ?? 0);
}
function paymentInvoiceGross(purchase) {
  return paymentReviewLines(purchase).reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.draftPrice ?? item.actualPaidPrice ?? item.unitPrice ?? 0), 0);
}
function paymentInvoiceBalance(purchase) {
  return Math.max(0, paymentInvoiceGross(purchase) - Number(purchase.payment_total ?? purchase.released_total ?? 0));
}
function updatePaymentSelectionBar() {
  const rows = approvedPaymentPurchases.filter(p => selectedPaymentPurchases.has(p.id));
  const canPay = state.user?.role === 'ACCOUNTANT';
  const selectAll = $('#payment-select-visible');
  const selectedVisible = visiblePaymentPurchases.filter(p => selectedPaymentPurchases.has(p.id)).length;
  if (selectAll) {
    selectAll.checked = visiblePaymentPurchases.length > 0 && selectedVisible === visiblePaymentPurchases.length;
    selectAll.indeterminate = selectedVisible > 0 && selectedVisible < visiblePaymentPurchases.length;
    selectAll.disabled = !canPay || visiblePaymentPurchases.length === 0;
    const selectAllLabel = selectAll.closest?.('label');
    if (selectAllLabel) selectAllLabel.hidden = !canPay;
  }
  const count = $('#payment-selection-count');
  if (count) { count.textContent = `${rows.length} selected`; count.hidden = !canPay; }
  const clear = $('#payment-clear-selection');
  if (clear) {
    clear.disabled = !canPay || rows.length === 0;
    clear.hidden = !canPay;
    clear.classList[canPay && rows.length ? 'add' : 'remove']('is-visible');
  }
  const total = rows.reduce((sum, p) => sum + paymentInvoiceBalance(p), 0);
  const bar = $('#payment-selection-bar');
  bar.classList[canPay && rows.length ? 'add' : 'remove']('is-visible');
  bar.hidden = !canPay;
  bar.setAttribute('aria-hidden', String(!canPay));
  $('#payment-review-selected').disabled = !canPay || rows.length === 0;
  $('#payment-selection-summary').textContent = `${rows.length} selected · ${requestMoney(total)}`;
}
function renderPaymentDashboard() {
  const canPay = state.user?.role === 'ACCOUNTANT';
  const dateKey = p => p.due_date ? String(p.due_date).slice(0, 10) : '9999-12-31';
  const amountDue = paymentInvoiceBalance;
  const pending = approvedPaymentPurchases.filter(p => amountDue(p) > 0.005);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const tomorrow3 = new Date(`${today}T00:00:00+08:00`); tomorrow3.setDate(tomorrow3.getDate() + 3);
  const soonEnd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(tomorrow3);
  const supplierSelect = $('#payment-supplier-filter');
  if (supplierSelect) {
    const selectedSupplier = supplierSelect.value;
    const suppliers = [...new Map(pending.map(p => [p.supplier_id, p.supplier_name]).filter(([id,name]) => id && name)).entries()].sort((a,b) => a[1].localeCompare(b[1]));
    supplierSelect.innerHTML = '<option value="">All suppliers</option>' + suppliers.map(([id,name]) => `<option value="${id}">${escapeHTML(name)}</option>`).join('');
    supplierSelect.value = selectedSupplier;
  }
  const query = ($('#payment-search')?.value || '').trim().toLowerCase();
  const supplierFilter = $('#payment-supplier-filter')?.value || '';
  const statusFilter = $('#payment-status-filter')?.value || 'PENDING';
  const visible = pending.filter(p => {
    const due = p.due_date ? dateKey(p) : '';
    const invoiceStatus = due && due < today ? 'OVERDUE' : due && due <= soonEnd ? 'DUE_SOON' : 'PENDING';
    return (!supplierFilter || String(p.supplier_id) === supplierFilter) && (!query || `${p.reference} ${p.supplier_name || ''}`.toLowerCase().includes(query)) && (statusFilter === 'ALL' || statusFilter === invoiceStatus);
  }).sort((a,b) => {
    const value = p => paymentSortField === 'amount' ? amountDue(p)
      : paymentSortField === 'reference' ? p.reference || ''
      : paymentSortField === 'supplier' ? (p.supplier_name || '')+' '+(p.supplier_category || '')
      : paymentSortField === 'status' ? (!p.due_date ? 'Pending' : dateKey(p) < today ? 'Overdue' : dateKey(p) <= soonEnd ? 'Due soon' : 'Pending')
      : dateKey(p);
    if (paymentSortField === 'due_date' && Boolean(a.due_date) !== Boolean(b.due_date)) return a.due_date ? -1 : 1;
    const cmp = paymentSortField === 'amount' ? value(a)-value(b) : String(value(a)).localeCompare(String(value(b)), 'en-PH', { numeric:true, sensitivity:'base' });
    return (paymentSortAscending[paymentSortField] ? cmp : -cmp) || a.id-b.id;
  });
  const allPage = state.task === 'pendingInvoices';
  const filterKey = JSON.stringify([state.user.id,query,supplierFilter,statusFilter,paymentSortField,paymentSortAscending[paymentSortField]]);
  if (filterKey !== pendingInvoiceFilters) pendingInvoicePage = 1;
  pendingInvoiceFilters = filterKey;
  const pages = Math.max(1,Math.ceil(visible.length/8));
  pendingInvoicePage = Math.max(1,Math.min(pages,pendingInvoicePage));
  const offset = allPage ? (pendingInvoicePage-1)*8 : 0;
  const shown = visible.slice(offset,offset+(allPage ? 8 : 5));
  visiblePaymentPurchases = shown;
  $('#pending-invoices-see-all').hidden = allPage;
  $('#pending-invoices-pagination').hidden = !allPage;
  $('#pending-invoices-page').textContent = 'Page '+pendingInvoicePage+' of '+pages;
  $('#pending-invoices-previous').disabled = pendingInvoicePage<=1;
  $('#pending-invoices-next').disabled = pendingInvoicePage>=pages;
  $('#payment-ledger-rows').innerHTML = shown.length ? shown.map(p => {
    const due = dateKey(p), status = due && due < today ? 'Overdue' : due && due <= soonEnd ? 'Due soon' : 'Pending';
    return `<tr data-payment-invoice="${p.id}"><td>${canPay ? `<input type="checkbox" aria-label="Select ${escapeHTML(p.reference)}" data-pay-select="${p.id}" ${selectedPaymentPurchases.has(p.id) ? 'checked' : ''}>` : ''}</td><td><button type="button" class="payment-invoice-link" data-pay-detail="${p.id}" aria-haspopup="dialog">${escapeHTML(p.reference)}</button></td><td><span class="payment-supplier-name">${escapeHTML(p.supplier_name || 'Unspecified')}</span>${p.supplier_category ? `<span class="payment-supplier-category">${escapeHTML(p.supplier_category)}</span>` : ''}</td><td>${p.due_date ? due : 'Not set'}</td><td>₱${amountDue(p).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td><span class="payment-ledger-status ${status === 'Overdue' ? 'is-overdue' : status === 'Due soon' ? 'is-due-soon' : 'is-pending'}">${status}</span></td></tr>`;
  }).join('') : `<tr><td colspan="6" class="muted">No pending invoices match these filters.</td></tr>`;
  $('#payment-table-summary').textContent = `${visible.length ? offset+1 : 0}–${offset+shown.length} of ${visible.length} matching invoices · Total payable: ₱${visible.reduce((sum,p)=>sum+amountDue(p),0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  paymentSortColumns.forEach(([id,field,label]) => {
    const button = $('#payment-sort-'+id), active = paymentSortField === field;
    button.textContent = label+' '+(active ? paymentSortAscending[field] ? '↑' : '↓' : '↕');
    button.setAttribute('aria-label', 'Sort '+label+' '+(paymentSortAscending[field] ? 'descending' : 'ascending'));
    button.closest?.('th')?.setAttribute('aria-sort', active ? paymentSortAscending[field] ? 'ascending' : 'descending' : 'none');
  });
  updatePaymentSelectionBar();
  $$('[data-pay-detail]').forEach(button => button.addEventListener('click', async event => {
    event.preventDefault();
    if (state.busy) return;
    const p = approvedPaymentPurchases.find(entry => entry.id === Number(button.dataset.payDetail));
    if (!p) return;
    if (canPay && !p.is_read) {
      p.is_read = true;
      renderPaymentDashboard();
      button.disabled = true;
      try {
        await postAction(`/api/purchases/${p.id}/read`, id());
      } catch (error) {
        p.is_read = false;
        renderPaymentDashboard();
        feedback(`Could not save invoice read status. ${error.message}`, true);
      } finally { button.disabled = false; }
    }
    const items = Array.isArray(p.items) ? p.items : [];
    const detail = $('#payment-detail-content');
    const info = [
      ['Supplier', p.supplier_name], ['Category', p.supplier_category], ['Status', p.status],
      ['Created', p.created_at], ['Due date', p.due_date], ['Prepared by', p.prepared_by],
      ['Approved by', p.approved_by], ['Invoice total', requestMoney(paymentInvoiceGross(p))],
      ['Released payments', requestMoney(p.released_total || 0)],
      ['Payments awaiting approval', requestMoney(Math.max(0, Number(p.payment_total ?? p.released_total ?? 0) - Number(p.released_total || 0)))],
      ['Available to pay', requestMoney(amountDue(p))], ['Bank / wallet', p.bank_name],
      ['Account name', p.account_name], ['Account number', p.account_number]
    ];
    detail.innerHTML = '<h2 id="payment-detail-title">'+escapeHTML(p.reference)+'</h2>' +
      (p.invoice_description ? '<p>'+escapeHTML(p.invoice_description)+'</p>' : '') +
      '<dl class="payment-invoice-metadata">'+info.map(([label,value])=>'<div><dt>'+escapeHTML(label)+'</dt><dd>'+escapeHTML(value ?? 'Not set')+'</dd></div>').join('')+'</dl>' +
      '<h3>Line items</h3>' + (items.length ? '<div class="table-surface"><table><thead><tr><th>Item</th><th>Quantity</th><th>Unit price</th><th>Subtotal</th></tr></thead><tbody>'+items.map(item=>'<tr><td>'+escapeHTML(item.name)+'</td><td>'+escapeHTML(Number(item.quantity).toLocaleString()+' '+(item.unit || ''))+'</td><td>'+requestMoney(item.actualPaidPrice ?? item.unitPrice ?? 0)+'</td><td>'+requestMoney(Number(item.quantity)*Number(item.actualPaidPrice ?? item.unitPrice ?? 0))+'</td></tr>').join('')+'</tbody></table></div>' : '<p>No line item details.</p>') +
      (p.payment_instructions ? '<h3>Payment instructions</h3><p>'+escapeHTML(p.payment_instructions)+'</p>' : '') +
      '<div class="form-actions">'+(canPay && amountDue(p)>0.005 ? '<button type="button" class="primary" id="payment-detail-pay">Review &amp; Pay</button>' : '')+'<button type="button" class="secondary" id="payment-detail-history">Payment history</button></div>';
    $('#payment-detail-pay')?.addEventListener('click', () => {
      $('#payment-detail-dialog').close();
      selectedPaymentPurchases.clear(); selectedPaymentPurchases.add(p.id);
      renderPaymentDashboard(); openPaymentReview();
    });
    $('#payment-detail-history').addEventListener('click', () => {
      $('#payment-detail-dialog').close();
      $('#payment-history-button').click();
    });
    $('#payment-detail-dialog').showModal();
  }));
  $$('[data-payment-invoice]').forEach(row => row.addEventListener('click', event => {
    if (event.target.closest('button,a,input,select,textarea,label') || state.busy) return;
    $('[data-pay-detail]', row)?.click();
  }));
}
let editPricePage = 1;
function updateEditPricePage() {
  const rows = [...$('#edit-price-rows').querySelectorAll('tr')];
  const query = $('#edit-price-search').value.trim().toLowerCase();
  const supplier = $('#edit-price-supplier').value;
  const matching = rows.filter(row => (!query || (row.dataset?.search || '').includes(query)) && (!supplier || row.dataset?.supplierId === supplier));
  const full = state.task === 'editPrices';
  const pages = Math.max(1,Math.ceil(matching.length/8));
  editPricePage = Math.max(1,Math.min(pages,editPricePage));
  const start = full ? (editPricePage-1)*8 : 0;
  rows.forEach(row => { row.hidden = true; });
  matching.slice(start,start+(full ? 8 : 5)).forEach(row => { row.hidden = false; });
  $('#edit-prices-empty').hidden = matching.length > 0;
  $('#edit-prices-see-all').hidden = full;
  $('#edit-prices-pagination').hidden = !full;
  $('#edit-prices-page').textContent = 'Page '+editPricePage+' of '+pages;
  $('#edit-prices-previous').disabled = editPricePage<=1;
  $('#edit-prices-next').disabled = editPricePage>=pages;
}
$('#edit-prices-see-all').addEventListener('click', () => { editPricePage=1; setTask('editPrices'); });
$('#edit-prices-back').addEventListener('click', () => setTask('payments'));
$('#edit-prices-previous').addEventListener('click', () => { if (state.busy) return; editPricePage--; updateEditPricePage(); });
$('#edit-prices-next').addEventListener('click', () => { if (state.busy) return; editPricePage++; updateEditPricePage(); });
$('#price-variance-table').addEventListener('click', event => {
  if (event.target.closest('thead')) queueMicrotask(updateEditPricePage);
});
$('#edit-price-search').addEventListener('input', () => { editPricePage=1; updateEditPricePage(); });
$('#edit-price-supplier').addEventListener('change', () => { editPricePage=1; updateEditPricePage(); });
function renderEditPriceTable(invoices) {
  const supplierSelect = $('#edit-price-supplier'), selected = supplierSelect.value;
  const suppliers = [...new Map(invoices.map(invoice => [String(invoice.supplier_id ?? ''),invoice.supplier_name || 'Unspecified'])).entries()];
  supplierSelect.innerHTML = '<option value="">All suppliers</option>'+suppliers.filter(([id])=>id).map(([id,name])=>'<option value="'+escapeHTML(id)+'">'+escapeHTML(name)+'</option>').join('');
  supplierSelect.value = suppliers.some(([id])=>id===selected) ? selected : '';
  return invoices
    .filter(invoice => Number(invoice.effective_total_estimate ?? invoice.total_estimate ?? 0) - Number(invoice.released_total || 0) > 0.005)
    .flatMap(invoice => {
      const items = Array.isArray(invoice.items) && invoice.items.length
        ? invoice.items
        : [{ name: invoice.invoice_description || 'Invoice total', quantity: 1, unit: 'invoice', unitPrice: Number(invoice.total_estimate || 0) }];
      return items.map(item => {
        const oldPrice = Number(item.unitPrice || 0);
        const initialPrice = Number(item.draftPrice ?? item.actualPaidPrice ?? oldPrice);
        const quantity = Number(item.quantity || 0);
        const supplier = `${invoice.supplier_name || 'Unspecified'}${invoice.supplier_category ? ` · ${invoice.supplier_category}` : ''}`;
        const name = item.name || invoice.reference || 'invoice';
        const category = item.category || state.bootstrap?.items?.find(stock => stock.name === item.name)?.category || 'Uncategorized';
        const needsApproval = initialPrice < oldPrice*0.95 || initialPrice > oldPrice*1.05;
        return `<tr data-invoice-id="${Number(invoice.id)}" data-item-id="${Number(item.id || 0)}" data-original-price="${oldPrice}" data-quantity="${quantity}" data-supplier-id="${escapeHTML(invoice.supplier_id ?? '')}" data-search="${escapeHTML((supplier+' '+name+' '+category+' '+invoice.reference).toLowerCase())}"><td><span class="edit-price-name">${escapeHTML(name)}</span><span class="edit-price-category">${escapeHTML(category)}</span><span class="edit-price-item">${escapeHTML(invoice.reference || '')}</span></td><td>${requestMoney(oldPrice)}</td><td><input type="number" class="actual-price-input" min="0" step="0.01" data-saved-price="${initialPrice.toFixed(2)}" aria-label="Current invoice price for ${escapeHTML(name)}" value="${initialPrice.toFixed(2)}"><button type="button" class="approval-btn" ${needsApproval ? '' : 'hidden'}>Request Approval</button></td></tr>`;

      });
    }).join('');
}
$('#price-variance-table').addEventListener('click', async event => {
  const button = event.target.closest('.approval-btn');
  if (!button || button.disabled) return;
  const row = button.closest('tr');
  const input = $('.actual-price-input', row);
  const originalPrice = Number(row.dataset.originalPrice);
  const requestedPrice = Number(input.value);
  const quantity = Number(row.dataset.quantity);
  const invoiceId = Number(row.dataset.invoiceId);
  if (!Number.isFinite(requestedPrice) || requestedPrice < 0) return feedback('Enter a valid requested price.', true);
  const reason = window.prompt('Reason for this price change?');
  if (!reason?.trim()) return;
  button.disabled = true;
  try {
    await api('/api/payments/request-price-approval', { method: 'POST', body: JSON.stringify({ invoice_id: invoiceId, purchase_item_id: Number(row.dataset.itemId), original_price: originalPrice, requested_price: requestedPrice, quantity, reason: reason.trim() }) });
    button.textContent = 'Approval requested';
    input.disabled = true;
    feedback('Price change request sent to Owner.');
  } catch (error) {
    button.disabled = false;
    feedback(`Could not request price approval. ${error.message}`, true);
  }
});
async function loadPayments(page = paymentPage) {
  const load = ++paymentLoad;
  const userId = state.user.id;
  $('#payments-previous').disabled = true;
  $('#payments-next').disabled = true;
  $('#payments').innerHTML = '';
  $('#payments-page').textContent = 'Loading…';
  const query = new URLSearchParams({ page: String(page) });
  if (['paymentHistory', 'reports'].includes(state.task)) query.set('pageSize','8');
  const [{ payments, page: currentPage, totalPages, total }, { purchases }] = await Promise.all([api(`/api/payments?${query}`), api('/api/purchases?status=PENDING_PAYMENT')]);
  if (state.user.id !== userId || load !== paymentLoad) return;
  paymentDataUser = userId;
  paymentPage = currentPage;
  $('#payments-page').textContent = `Page ${currentPage} of ${totalPages}`;
  $('#payments-previous').disabled = currentPage <= 1;
  $('#payments-next').disabled = currentPage >= totalPages;
  approvedPaymentPurchases = purchases.filter(purchase => ['APPROVED', 'PENDING_PAYMENT', 'PARTIAL'].includes(purchase.status));
  $('#edit-price-rows').innerHTML = renderEditPriceTable(approvedPaymentPurchases);
  updateEditPricePage();
  renderPaymentDashboard();
  $('#payments').innerHTML = payments.length ? `<table><thead><tr><th>Payment</th><th>Date</th><th>Purchase</th><th>Supplier</th><th>Amount</th><th>Method</th><th>Status</th><th>Action</th></tr></thead><tbody>${payments.map((payment) => {
    const action = payment.status === 'PENDING_APPROVAL' && ['MANAGER', 'OWNER'].includes(state.user.role)
      ? `<button class="secondary" data-payment="${payment.id}" data-action="approve">Approve payment</button>`
      : payment.status === 'APPROVED' && state.user.role === 'ACCOUNTANT'
        ? `<button class="secondary" data-payment="${payment.id}" data-action="release">Release money</button>`
        : '';
    const remaining = Math.max(0, Number(payment.remaining_balance ?? (Number(payment.total_estimate || 0) - Number(payment.payment_total || 0))));
    const remainingText = payment.status !== 'PENDING_APPROVAL' && remaining > 0 ? `<br><small>Remaining: ${escapeHTML(requestMoney(remaining))}</small>` : '';
    return `<tr><td>${escapeHTML(payment.reference)}</td><td>${escapeHTML(new Date(payment.created_at).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila' }))}</td><td>${escapeHTML(payment.purchase_reference)}</td><td>${escapeHTML(payment.supplier_name || '')}</td><td>${escapeHTML(requestMoney(payment.amount))}</td><td>${escapeHTML(payment.method)}</td><td>${escapeHTML(payment.status.replaceAll('_', ' '))}${remainingText}</td><td>${action}</td></tr>`;
  }).join('')}</tbody></table>` : '<p class="muted">No payments recorded yet.</p>';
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
$('#payments-previous').addEventListener('click', () => { if (!state.busy && paymentPage > 1) loadPayments(paymentPage - 1).catch(error => feedback(error.message, true)); });
$('#payments-next').addEventListener('click', () => { if (!state.busy) loadPayments(paymentPage + 1).catch(error => feedback(error.message, true)); });
$('#refresh-payments').addEventListener('click', async event => {
  const button = event.currentTarget;
  if (state.busy) return;
  button.disabled = true;
  try {
    await loadPayments(1);
    feedback('Payments refreshed.');
  } catch (error) {
    feedback(`Could not refresh payments. ${error.message}`, true);
  } finally {
    button.disabled = false;
  }
});
$('.price-variance-table').addEventListener('input', event => {
  const input = event.target.closest('.actual-price-input');
  if (!input) return;
  const row = input.closest('tr');
  const actualPrice = input.value.trim() === '' ? NaN : Number(input.value);
  const oldPrice = Number(row.dataset.originalPrice);
  const valid = Number.isFinite(actualPrice) && actualPrice >= 0;
  const withinRange = valid && actualPrice >= oldPrice*0.95 && actualPrice <= oldPrice*1.05;
  input.setAttribute('aria-invalid', String(!valid));
  row.classList.toggle('price-within-range', withinRange);
  row.classList.toggle('price-outside-range', valid && !withinRange);
  row.querySelector('.approval-btn').hidden = !valid || withinRange;
});
$('.price-variance-table').addEventListener('change', async event => {
  const input = event.target.closest?.('.actual-price-input');
  if (!input || state.user?.role !== 'ACCOUNTANT') return;
  const row = input.closest('tr');
  const invoiceId = Number(row.dataset.invoiceId), itemId = Number(row.dataset.itemId);
  const oldPrice = Number(row.dataset.originalPrice), savedPrice = Number(input.dataset.savedPrice);
  const actualPrice = input.value.trim() === '' ? NaN : Number(input.value);
  if (!itemId || !Number.isFinite(actualPrice) || actualPrice < oldPrice * 0.95 || actualPrice > oldPrice * 1.05 || Math.abs(actualPrice - savedPrice) <= 0.005) return;
  const rounded = Number(actualPrice.toFixed(2));
  input.disabled = true;
  try {
    await api(`/api/purchases/${invoiceId}/draft-price`, { method: 'PUT', body: JSON.stringify({ purchaseItemId: itemId, originalPrice: oldPrice, draftPrice: rounded }) });
    input.dataset.savedPrice = rounded.toFixed(2);
    input.value = rounded.toFixed(2);
    const purchase = approvedPaymentPurchases.find(entry => entry.id === invoiceId);
    const line = purchase?.items?.find(entry => Number(entry.id) === itemId);
    if (line) { line.draftPrice = rounded; line.actualPaidPrice = rounded; line.actualPaidReason = 'Correction'; }
    renderPaymentDashboard();
    feedback('Invoice price updated.');
  } catch (error) {
    feedback(`Could not save invoice price. ${error.message}`, true);
  } finally {
    input.disabled = false;
  }
});
$('#payment-search').addEventListener('input', renderPaymentDashboard);
$('#payment-supplier-filter').addEventListener('change', renderPaymentDashboard);
$('#payment-status-filter').addEventListener('change', renderPaymentDashboard);
paymentSortColumns.forEach(([id,field]) => $('#payment-sort-'+id).addEventListener('click', () => {
  paymentSortAscending[field] = !paymentSortAscending[field];
  paymentSortField = field; renderPaymentDashboard();
}));
$('#payment-history-button').addEventListener('click', () => setTask('paymentHistory'));
$('#payment-history-see-all').addEventListener('click', () => setTask('paymentHistory'));
$('#payment-history-back').addEventListener('click', () => setTask('payments'));
$('#pending-invoices-see-all').addEventListener('click', () => { pendingInvoicePage=1; setTask('pendingInvoices'); });
$('#pending-invoices-back').addEventListener('click', () => setTask('payments'));
$('#pending-invoices-previous').addEventListener('click', () => { if (state.busy) return; pendingInvoicePage--; renderPaymentDashboard(); });
$('#pending-invoices-next').addEventListener('click', () => { if (state.busy) return; pendingInvoicePage++; renderPaymentDashboard(); });
$('#payment-review-selected').addEventListener('click', openPaymentReview);
$('#payment-table').addEventListener('change', event => {
  if (event.target.matches('#payment-select-visible')) {
    $('#payment-table').querySelectorAll('tbody input[data-pay-select]').forEach(input => {
      const purchaseId = Number(input.dataset.paySelect);
      input.checked = event.target.checked;
      event.target.checked ? selectedPaymentPurchases.add(purchaseId) : selectedPaymentPurchases.delete(purchaseId);
    });
    renderPaymentDashboard();
    return;
  }
  const rowCheckbox = event.target.closest('tbody input[data-pay-select]');
  if (!rowCheckbox) return;
  const purchaseId = Number(rowCheckbox.dataset.paySelect);
  rowCheckbox.checked ? selectedPaymentPurchases.add(purchaseId) : selectedPaymentPurchases.delete(purchaseId);
  renderPaymentDashboard();
});
$('#payment-clear-selection').addEventListener('click', () => {
  selectedPaymentPurchases.clear();
  renderPaymentDashboard();
});
$$('[data-close-payment-dialog]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
function renderPaymentReview() {
  const groups = new Map();
  approvedPaymentPurchases.filter(p => selectedPaymentPurchases.has(p.id)).forEach(p => {
    const supplierKey = p.supplier_id == null ? `missing:${p.id}` : String(p.supplier_id);
    if (!groups.has(supplierKey)) groups.set(supplierKey, []);
    groups.get(supplierKey).push(p);
  });
  const content = $('#payment-review-content');
  if (!groups.size) {
    $('#payment-review-dialog').close();
    content.innerHTML = '';
    return;
  }
  content.innerHTML = [...groups.values()].map(rows => {
    const payee = rows[0];
    const method = /gcash/i.test(payee.bank_name || '') ? 'GCASH' : 'BANK';
    const methodLabel = method === 'GCASH' ? 'GCash' : 'Bank transfer';
    const supplierName = payee.supplier_name || 'Supplier not set';
    const invoiceSections = rows.map(p => {
      const lines = paymentReviewLines(p);
      const invoiceGross = paymentReviewLines(p).reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.draftPrice ?? item.actualPaidPrice ?? item.unitPrice ?? 0), 0);
      const invoiceBalance = paymentInvoiceBalance(p);
      const itemRows = lines.map(item => {
        const oldPrice = Number(item.unitPrice ?? p.total_estimate ?? 0);
        const actualPrice = Number(item.draftPrice ?? item.actualPaidPrice ?? item.unitPrice ?? p.total_estimate ?? 0);
        const quantity = Number(item.quantity ?? 1);
        return `<tr><td>${escapeHTML(item.name || p.invoice_description || 'Invoice total')}</td><td>${quantity.toLocaleString()} ${escapeHTML(item.unit || '')}</td><td>${requestMoney(oldPrice)}</td><td>${requestMoney(actualPrice)}</td><td data-review-line-amount data-amount="${quantity * actualPrice}">${requestMoney(quantity * actualPrice)}</td></tr>`;
      }).join('');
      return `<section class="payment-review-invoice" data-review-invoice data-invoice-id="${p.id}" data-released-total="${Number(p.released_total || 0)}" data-current-balance="${invoiceBalance}"><h4>Invoice ${escapeHTML(p.reference)}</h4><div class="payment-review-invoices"><table><thead><tr><th>Item</th><th>Quantity</th><th>Old PO Price</th><th>Actual Invoice Price</th><th>Amount</th></tr></thead><tbody>${itemRows}</tbody></table></div><div class="payment-review-invoice-totals"><span>Invoice total <strong data-review-invoice-gross data-value="${invoiceGross}">${requestMoney(invoiceGross)}</strong></span><span>Remaining to pay <strong data-review-invoice-balance data-value="${invoiceBalance}">${requestMoney(invoiceBalance)}</strong></span></div></section>`;
    }).join('');
    const total = rows.reduce((sum,p) => sum + paymentInvoiceBalance(p), 0);
    const validSupplier = payee.supplier_id != null;
    return `<section class="payment-review-group" data-review-supplier="${escapeHTML(payee.supplier_id ?? '')}"><h2>Review payment · ${escapeHTML(supplierName)}</h2><section class="payment-review-payee"><h3>Payee details</h3><dl><div><dt>Bank / wallet</dt><dd>${escapeHTML(payee.bank_name || 'Not provided')}</dd></div><div><dt>Account name</dt><dd>${escapeHTML(payee.account_name || 'Not provided')}</dd></div><div><dt>Account number</dt><dd>${escapeHTML(payee.account_number || 'Not provided')}</dd></div><div><dt>Payment method</dt><dd>${methodLabel}</dd></div></dl></section>${invoiceSections}<p class="payment-review-total"><span>Supplier subtotal</span><strong data-review-supplier-total>${requestMoney(total)}</strong></p><label class="payment-amount-field">Amount to Pay (₱)<input type="number" min="0.01" step="0.01" class="form-control" data-custom-pay-input value="${total.toFixed(2)}"></label><button type="button" class="primary" data-payment-confirm-supplier="${escapeHTML(payee.supplier_id ?? '')}" data-payment-method="${method}" ${validSupplier ? '' : 'disabled'}>Submit for approval</button></section>`;
  }).join('');
  updatePaymentReviewTotals();
  updatePaymentSelectionBar();
}
function updatePaymentReviewTotals() {
  const content = $('#payment-review-content');
  $$('[data-review-invoice]', content).forEach(invoiceSection => {
    const gross = $$('[data-review-line-amount]', invoiceSection).reduce((sum, amount) => sum + Number(amount.dataset.amount || 0), 0);
    const balance = Math.max(0, gross - Number(invoiceSection.dataset.releasedTotal || 0));
    invoiceSection.dataset.currentBalance = String(balance);
    const grossTotal = $('[data-review-invoice-gross]', invoiceSection);
    const remaining = $('[data-review-invoice-balance]', invoiceSection);
    grossTotal.dataset.value = String(gross);
    grossTotal.textContent = requestMoney(gross);
    remaining.dataset.value = String(balance);
    remaining.textContent = requestMoney(balance);
  });
  $$('[data-review-supplier]', content).forEach(group => {
    const total = $$('[data-review-invoice-balance]', group).reduce((sum, amount) => sum + Number(amount.dataset.value || 0), 0);
    $('[data-review-supplier-total]', group).textContent = requestMoney(total);
    updatePaymentAllocation(group);
  });
}
function updatePaymentAllocation(group) {
  const input = $('[data-custom-pay-input]', group);
  if (!input) return;
  let amount = Math.max(0, Number(input.value) || 0);
  $$('[data-review-invoice]', group).forEach(invoice => {
    const balance = Number(invoice.dataset.currentBalance || 0);
    const paid = Math.min(balance, amount);
    amount = Math.max(0, amount - paid);
    const remaining = $('[data-review-invoice-balance]', invoice);
    remaining.dataset.value = String(balance - paid);
    remaining.textContent = requestMoney(balance - paid);
  });
}
function updatePaymentReviewLine(input) {
  const purchase = approvedPaymentPurchases.find(p => p.id === Number(input.dataset.invoiceId));
  if (!purchase) return;
  const itemId = input.dataset.purchaseItemId ? Number(input.dataset.purchaseItemId) : null;
  const lineKey = paymentReviewEditKey(purchase.id, itemId);
  const existing = paymentReviewEdits.get(lineKey) || {};
  paymentReviewEdits.set(lineKey, { ...existing, actualPaidPrice: input.value });
  const line = input.closest('[data-review-line]');
  const oldPrice = Number(input.dataset.originalPrice);
  const newPrice = input.value === '' ? NaN : Number(input.value);
  const valid = Number.isFinite(newPrice) && newPrice >= 0;
  const variance = valid ? newPrice - oldPrice : NaN;
  const changed = valid && Math.abs(variance) > 0.005;
  const reasonWrap = $('.payment-price-reason', line);
  const reasonSelect = $('[data-review-reason]', line);
  reasonWrap.hidden = !changed;
  reasonSelect.required = changed;
  const varianceCell = $('[data-review-variance]', line);
  varianceCell.classList.remove('payment-variance-high', 'payment-variance-low');
  varianceCell.textContent = valid ? `${variance > 0 ? '+' : variance < 0 ? '−' : ''}${requestMoney(Math.abs(variance))}` : '—';
  if (changed) varianceCell.classList.add(variance > 0 ? 'payment-variance-high' : 'payment-variance-low');
  $('[data-review-line-subtotal]', line).textContent = valid ? requestMoney(Number(input.dataset.quantity) * newPrice) : '—';
  updatePaymentReviewTotals();
  updatePaymentSelectionBar();
}
function openPaymentReview() {
  renderPaymentReview();
  if (selectedPaymentPurchases.size) $('#payment-review-dialog').showModal();
}
$('#payment-review-content').addEventListener('input', event => {
  const input = event.target.closest('[data-review-price]');
  if (input) updatePaymentReviewLine(input);
  const amountInput = event.target.closest('[data-custom-pay-input]');
  if (amountInput) updatePaymentAllocation(amountInput.closest('[data-review-supplier]'));
});
$('#payment-review-content').addEventListener('change', event => {
  const select = event.target.closest('[data-review-reason]');
  if (!select) return;
  const line = select.closest('[data-review-line]');
  const priceInput = $('[data-review-price]', line);
  const key = paymentReviewEditKey(Number(select.dataset.invoiceId), select.dataset.purchaseItemId ? Number(select.dataset.purchaseItemId) : null);
  const edit = paymentReviewEdits.get(key) || { actualPaidPrice: priceInput.value };
  paymentReviewEdits.set(key, { ...edit, reasonForChange: select.value });
});
$('#payment-review-content').addEventListener('click', async event => {
  const button = event.target.closest('[data-payment-confirm-supplier]');
  if (!button || state.busy) return;
  const supplierId = Number(button.dataset.paymentConfirmSupplier);
  const rows = approvedPaymentPurchases.filter(p => selectedPaymentPurchases.has(p.id) && p.supplier_id === supplierId);
  if (!rows.length) return;
  const priceAdjustments = [];
  for (const purchase of rows) {
    for (const item of paymentReviewLines(purchase)) {
      const actualPaidPrice = Number(item.actualPaidPrice ?? item.unitPrice ?? 0);
      const originalPrice = Number(item.unitPrice ?? purchase.total_estimate ?? 0);
      const changed = Math.abs(actualPaidPrice - originalPrice) > 0.005;
      if (!Number.isFinite(actualPaidPrice) || actualPaidPrice < 0 || actualPaidPrice > 1000000) { feedback(`The saved price for ${item.name || purchase.reference} is invalid. Reload the invoice and try again.`, true); return; }
      if (changed && !paymentPriceChangeReasons.includes(item.actualPaidReason)) { feedback(`The saved price change for ${item.name || purchase.reference} has no valid approval reason.`, true); return; }
      priceAdjustments.push({
        invoice_id: purchase.id,
        purchase_item_id: item.id ?? null,
        original_price: Number(originalPrice.toFixed(2)),
        actual_paid_price: Number(actualPaidPrice.toFixed(2)),
        reason_for_change: changed ? item.actualPaidReason : null
      });
    }
    const savedGross = paymentReviewLines(purchase).reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.actualPaidPrice ?? item.unitPrice ?? 0), 0);
    if (savedGross - Number(purchase.released_total || 0) <= 0.005) { feedback(`The saved invoice price for ${purchase.reference} has no remaining balance to pay.`, true); return; }
  }
  state.busy = true;
  $$('[data-payment-confirm-supplier]', $('#payment-review-content')).forEach(control => { control.disabled = true; });
  try {
    const paidAmount = Number($('[data-custom-pay-input]', button.closest('[data-review-supplier]'))?.value);
    if (!Number.isFinite(paidAmount) || paidAmount <= 0) { feedback('Enter a valid positive payment amount.', true); return; }
    await postAction('/api/payments/batch', id(), { purchaseRequestIds: rows.map(p => p.id), method: button.dataset.paymentMethod, paid_amount: Number(paidAmount.toFixed(2)), priceAdjustments });
    rows.forEach(p => {
      selectedPaymentPurchases.delete(p.id);
      paymentReviewLines(p).forEach(item => paymentReviewEdits.delete(paymentReviewEditKey(p.id, item.id)));
    });
    feedback(`Payments to ${rows[0].supplier_name || 'supplier'} submitted for approval.`);
    await loadPayments(1);
    if (selectedPaymentPurchases.size) renderPaymentReview();
    else $('#payment-review-dialog').close();
  } catch (error) {
    feedback(error.message, true);
    $$('[data-payment-confirm-supplier]', $('#payment-review-content')).forEach(control => { control.disabled = false; });
  } finally { state.busy = false; }
});
function populateActivityFilters() {
  const receipts = state.activityReceipts;
  const hideManagement = state.user?.role === 'ACCOUNTANT';
  const eligibleRole = role => !hideManagement || !['OWNER', 'MANAGER'].includes(role);
  let person = $('#activity-person').value;
  if (hideManagement && person && receipts.some(receipt => receipt.actor_id === person && !eligibleRole(receipt.actor_role_name || receipt.actor_role))) {
    $('#activity-person').value = '';
    $('#activity-user-id').value = '';
    person = '';
  }
  const personReceipts = receipts.filter(receipt => eligibleRole(receipt.actor_role_name || receipt.actor_role) && (!person || receipt.actor_id === person));
  const activityUsers = [...(state.bootstrap?.users || []), ...(state.activityPeople || [])].filter(user => eligibleRole(user.role));
  const people = new Map(activityUsers.map(user => [user.id, user.name]));
  receipts.forEach(receipt => { if (eligibleRole(receipt.actor_role_name || receipt.actor_role) && !people.has(receipt.actor_id)) people.set(receipt.actor_id, receipt.actor_name || receipt.actor_id); });
  const uniquePeople = [];
  const seenNames = new Set();
  for (const [userId, name] of people) {
    const normalizedName = String(name || userId).trim().toLowerCase();
    if (userId === person || !seenNames.has(normalizedName)) {
      if (userId === person && seenNames.has(normalizedName)) {
        const existingIndex = uniquePeople.findIndex(([, label]) => String(label).trim().toLowerCase() === normalizedName);
        if (existingIndex !== -1) uniquePeople.splice(existingIndex, 1);
      }
      seenNames.add(normalizedName);
      uniquePeople.push([userId, name]);
    }
  }
  const readable = value => value.replaceAll('_', ' ').toLowerCase().replace(/^./, letter => letter.toUpperCase());
  for (const [selector, all, options] of [
    ['#activity-person', 'All people', uniquePeople],
    ['#activity-user-id', 'All users', [...people].map(([userId, name]) => [userId, `${userId} (${name})`])],
    ['#activity-action', 'All actions', [...new Set(personReceipts.map(receipt => receipt.action))].map(value => [value, readable(value)])]
  ]) {
    const select = $(selector), previous = selector === '#activity-user-id' ? person : select.value;
    select.innerHTML = `<option value="">${all}</option>` + options.sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => `<option value="${escapeHTML(value)}">${escapeHTML(label)}</option>`).join('');
    const available = options.some(([value]) => value === previous);
    const keepMissing = !hideManagement && (!person || selector !== '#activity-action');
    // Keep missing selections only when they are not constrained to a person's history.
    if (previous && !available && keepMissing) select.innerHTML += `<option value="${escapeHTML(previous)}">${escapeHTML(readable(previous))}</option>`;
    select.value = available || keepMissing ? previous : '';
  }
}
function renderActivity(page = state.activityPage || 1) {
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
  const filterKey=JSON.stringify([state.user.id,person,action,service,$('#activity-from').value,$('#activity-to').value]);
  if(state.activityPageFilter!==filterKey) page=1;
  state.activityPageFilter=filterKey;
  const totalPages=Math.max(1,Math.ceil(filtered.length/8));
  page=Math.max(1,Math.min(totalPages,Number(page)||1));
  state.activityPage=page;
  const pageReceipts=filtered.slice((page-1)*8,page*8);
  const reversed = new Set(state.activityReceipts.filter((receipt) => receipt.reversed).map((receipt) => receipt.id));
  const activityDialog=$('#activity-detail-dialog');
  if(activityDialog.open) activityDialog.close();
  const activityStore=typeof store==='undefined'?null:store;
  const seenKey=`activity-seen:${state.user.id}`;
  const storedSeen=activityStore?.get(seenKey,[])||[];
  const seen=new Set(Array.isArray(storedSeen)?storedSeen:[]);
  $('#activity-filter-status').textContent = `${filtered.length} of ${state.activityReceipts.length} receipt${state.activityReceipts.length === 1 ? '' : 's'} shown.`;
  $('#activity').innerHTML = filtered.length ? '<div class="approval-bulk activity-inbox-toolbar"><label><input type="checkbox" id="activity-select-all"> Select all</label><span id="activity-selection-count" role="status" aria-live="polite">0 selected</span><span class="activity-inbox-count">'+filtered.length+' entries</span><button type="button" class="secondary" id="activity-undo-selected" disabled>Undo</button><button type="button" class="secondary" data-mark-activity="seen" disabled>Mark seen</button><button type="button" class="secondary" data-mark-activity="unseen" disabled>Mark unseen</button></div>' + pageReceipts.map((receipt) => {
    const takeoutItem = receipt.source_type === 'TAKEOUT' ? JSON.parse(receipt.items_json || '[]')[0] : null;
    const receiptQuantity = takeoutItem ? escapeHTML(`${takeoutItem.quantity} ${takeoutItem.unit}`) : kg(receipt.kilos);
    const eligible = receipt.reversible && !reversed.has(receipt.id) && (receipt.actor_id === state.user.id || ['OWNER', 'MANAGER'].includes(state.user.role));
    const timestamp=new Date(receipt.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'});
    const subject=escapeHTML(receipt.action.replaceAll('_',' '));
    return `<article class="approval-row activity-row ${seen.has(String(receipt.id))?'approval-seen':'approval-unseen'} ${reversed.has(receipt.id)?'reversed':''}"><input type="checkbox" data-select-activity="${receipt.id}" aria-label="Select ${escapeHTML(receipt.receipt_number)}"><div class="approval-row-content"><button type="button" class="approval-open activity-open" data-open-activity="${receipt.id}" aria-haspopup="dialog"><span class="approval-subject activity-subject"><strong>${subject}${reversed.has(receipt.id)?' · Undone':''}</strong><span class="approval-reference">${escapeHTML(receipt.source_reference)}</span><span class="approval-preview activity-preview">${escapeHTML(receipt.actor_name||receipt.actor_id)}${receipt.service?' · '+escapeHTML(receipt.service):''}</span></span><span class="approval-amount activity-quantity">${Number(receipt.kilos)||takeoutItem ? receiptQuantity : '—'}</span><time datetime="${escapeHTML(receipt.created_at)}">${escapeHTML(timestamp)}</time></button><div class="activity-detail" hidden><h3>${subject} · ${receiptQuantity}${reversed.has(receipt.id)?' · Undone':''}</h3><dl class="activity-metadata"><dt>Person</dt><dd>${escapeHTML(receipt.actor_name||receipt.actor_id)}</dd><dt>UserID</dt><dd>${escapeHTML(receipt.actor_id)}</dd><dt>Reference</dt><dd>${escapeHTML(receipt.source_reference)}</dd><dt>Station</dt><dd>${escapeHTML(receipt.station)}</dd>${receipt.service?'<dt>Service</dt><dd>'+escapeHTML(receipt.service)+'</dd>':''}<dt>Date / time (Cebu)</dt><dd>${escapeHTML(new Date(receipt.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'}))}</dd><dt>Receipt</dt><dd>${escapeHTML(receipt.receipt_number)}</dd>${receipt.correction_of?'<dt>Linked receipt</dt><dd>#'+escapeHTML(receipt.correction_of)+'</dd>':''}</dl>${receipt.condition?'<p>'+escapeHTML(receipt.condition)+'</p>':''}<div class="actions">${eligible?`<button type="button" class="secondary" data-undo="${receipt.id}">Undo entry</button>`:''}${!receipt.correction_of?`<button type="button" class="text-button" data-correct="${receipt.id}">Add correction note</button>`:''}</div></div></div></article>`;
  }).join('') : `<p class="card muted">${state.activityReceipts.length ? 'No receipts match these filters.' : 'No activity yet. Saved handoffs will appear here.'}</p>`;
  if(filtered.length) {
    const pages=[...new Set([1,page-1,page,page+1,totalPages])].filter(number=>number>=1&&number<=totalPages).sort((a,b)=>a-b);
    let previous=0;
    const numbered=pages.map(number=>{
      const gap=previous&&number-previous>1?'<span class="activity-page-gap" aria-hidden="true">…</span>':'';
      previous=number;
      return gap+'<button type="button" class="secondary" data-activity-page="'+number+'" aria-label="Page '+number+'"'+(number===page?' aria-current="page"':'')+'>'+number+'</button>';
    }).join('');
    $('#activity').insertAdjacentHTML('beforeend','<div class="activity-pagination"><span class="activity-page-range">'+((page-1)*8+1)+'–'+Math.min(page*8,filtered.length)+' of '+filtered.length+'</span><nav aria-label="Recent activity pages"><button type="button" class="secondary" data-activity-page="'+(page-1)+'" '+(page===1?'disabled':'')+'>Previous</button>'+numbered+'<button type="button" class="secondary" data-activity-page="'+(page+1)+'" '+(page===totalPages?'disabled':'')+'>Next</button></nav></div>');
    $$('[data-activity-page]').forEach(button=>button.addEventListener('click',()=>{
      if(state.busy||button.disabled)return;
      renderActivity(Number(button.dataset.activityPage));
      const current=$('#activity [aria-current="page"]');
      current?.focus();
    }));
  }
  const activityChecks = $$('[data-select-activity]');
  const selectedActivity = () => activityChecks.filter(check=>check.checked);
  const selectedReceipts = () => selectedActivity().map(check=>filtered.find(receipt=>String(receipt.id)===check.dataset.selectActivity));
  const canUndoActivity = receipt => receipt && receipt.reversible && !receipt.correction_of && !reversed.has(receipt.id) && ['DELIVERY','BATCH','SERVICE_LOG'].includes(receipt.source_type) && (receipt.actor_id===state.user.id || ['OWNER','MANAGER'].includes(state.user.role));
  const updateActivitySelection = () => {
    const count=selectedActivity().length,all=$('#activity-select-all');
    if(!all)return;
    all.checked=activityChecks.length>0&&count===activityChecks.length;
    all.indeterminate=count>0&&count<activityChecks.length;
    $('#activity-selection-count').textContent=count+' selected';
    $('#activity-undo-selected').disabled=state.busy || !count || !selectedReceipts().every(canUndoActivity);
    $('#activity-undo-selected').title=count && !selectedReceipts().every(canUndoActivity) ? 'Select only entries you are allowed to undo.' : 'Undo selected entries';
    $$('[data-mark-activity]').forEach(button=>{button.disabled=!count;});
  };
  if(filtered.length) {
    $('#activity-undo-selected').addEventListener('click',async()=>{
      if(state.busy) return;
      const chosen=selectedReceipts().sort((a,b)=>Number(b.id)-Number(a.id));
      if(!chosen.length || !chosen.every(canUndoActivity)) return;
      state.busy=true;
      $('#station-select').disabled=true;
      const controls=$$('input,button',$('#activity')).map(control=>[control,control.disabled]);
      let attempted=false,completed=0;
      try {
        if(!await confirmAction(`Undo ${chosen.length} selected entr${chosen.length===1?'y':'ies'}? Original receipts will remain in history.`, 'Undo selected')) return;
        attempted=true;
        controls.forEach(([control])=>{control.disabled=true;});
        for(const receipt of chosen) {
          receipt.undoKey ||= id();
          await postAction(`/api/custody/${receipt.id}/undo`,receipt.undoKey,{deviceId});
          completed++;
        }
        activityStore?.set(`last-undo:${state.user.id}`,null);
        feedback(`${completed} entr${completed===1?'y':'ies'} undone. Original receipts remain in history.`);
      } catch(error) { feedback(`${completed} entr${completed===1?'y':'ies'} undone. ${error.message}`,true); }
      finally {
        controls.forEach(([control,disabled])=>{control.disabled=disabled;});
        state.busy=false;$('#station-select').disabled=false;
        if(attempted) {
          try { await refreshStock();await loadActivity(); }
          catch { feedback('Refresh Recent activity to see the latest undo status.',true); }
        } else updateActivitySelection();
      }
    });
    $('#activity-select-all').addEventListener('change',event=>{activityChecks.forEach(check=>{check.checked=event.target.checked;});updateActivitySelection();});
    activityChecks.forEach(check=>check.addEventListener('change',updateActivitySelection));
    $$('[data-mark-activity]').forEach(button=>button.addEventListener('click',()=>{
      if(state.busy) return;
      const markSeen=button.dataset.markActivity==='seen';
      selectedActivity().forEach(check=>{
        if(markSeen)seen.add(check.dataset.selectActivity);else seen.delete(check.dataset.selectActivity);
        const row=check.closest('.activity-row');
        row.classList.toggle('approval-seen',markSeen);row.classList.toggle('approval-unseen',!markSeen);
      });
      activityStore?.set(seenKey,[...seen].slice(-1000));
    }));
    updateActivitySelection();
  }
  $$('[data-open-activity]').forEach(trigger=>trigger.addEventListener('click',()=>{
    if(state.busy) return;
    const row=trigger.closest('.activity-row'),content=$('.activity-detail',row);
    const receipt=filtered.find(receipt=>String(receipt.id)===trigger.dataset.openActivity);
    $('#activity-detail-title').textContent=receipt.receipt_number;
    $('#activity-detail-content').replaceChildren(content);content.hidden=false;
    activityDialog.onclose=()=>{content.hidden=true;row.append(content);if(trigger.isConnected)trigger.focus();};
    $('#activity-detail-close').onclick=()=>activityDialog.close();
    activityDialog.showModal();
    seen.add(String(receipt.id));activityStore?.set(seenKey,[...seen].slice(-1000));
    row.classList.remove('approval-unseen');row.classList.add('approval-seen');
  }));
  $$('[data-undo]').forEach((button) => button.addEventListener('click', async () => {
    if (state.busy) return;
    if(activityDialog.open) activityDialog.close();
    if (await confirmAction('Undo this entry? Its original receipt will stay in history.', 'Undo entry')) { button.dataset.key ||= id(); await undoEntry({ path: `/api/custody/${button.dataset.undo}/undo`, key: button.dataset.key }, button); }
  }));
  $$('[data-correct]').forEach((button) => button.addEventListener('click', () => {
    if(state.busy) return;
    if(activityDialog.open) activityDialog.close();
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
  const { receipts, people = [] } = await api('/api/custody');
  if (state.user.id !== userId) return;
  state.activityReceipts = receipts;
  state.activityPeople = people;
  populateActivityFilters();
  renderActivity();
}
async function loadOwnerKitchenSupplyHistory() {
  const status = $('#owner-kitchen-supply-history-status');
  status.textContent = 'Loading kitchen supply history…';
  try {
    const { movements = [] } = await api('/api/kitchen-supplies');
    if (state.task !== 'supplyHistory') return;
    const actionName = { ISSUE: 'Pulled Out', RETURN: 'Put Back' };
    const rows = movements.filter(move => ['ISSUE', 'RETURN'].includes(move.action));
    $('#owner-kitchen-supply-history-table').innerHTML = rows.length
      ? `<table><thead><tr><th>Time</th><th>Action</th><th>Items and quantity</th><th>Note</th><th>Kitchen staff</th></tr></thead><tbody>${rows.map(move => `<tr><td>${escapeHTML(new Date(move.createdAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }))}</td><td>${actionName[move.action]}</td><td>${(move.items || []).map(item => `${escapeHTML(item.name)} · ${escapeHTML(item.quantity)} ${escapeHTML(item.unit)}`).join('<br>')}</td><td>${escapeHTML(move.note || '—')}</td><td>${escapeHTML(move.actorName)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">No kitchen supply pull-outs or returns have been recorded yet.</p>';
    status.textContent = `${rows.length} movement${rows.length === 1 ? '' : 's'} shown.`;
  } catch (error) {
    $('#owner-kitchen-supply-history-table').innerHTML = '';
    status.textContent = `Could not load kitchen supply history. ${error.message}`;
  }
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
function eodDetailsHTML(payload = {}, role = '') {
  const label = key => ({cashCount:'Cash total',bankTotal:'Bank total',gcashTotal:'GCash total',otherTotal:'Other payments',variance:'Variance',reconciliationNotes:'Reconciliation notes',pendingItems:'Pending for next shift',paymentMethods:'Payment methods',activePaymentMethod:'Selected payment method'}[key] || key.replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' '));
  const money = value => value === '' || value == null || !Number.isFinite(Number(value)) ? '—' : '₱' + Number(value).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
  const method = value => ({BANK:'Bank transfer',GCASH:'GCash',CASH:'Cash',CARD:'Card',GIFT_COUPON:'Gift Coupon',OTHER:'Other',NONE:'No payments'}[value] || value || '—');
  const time = value => {const date=new Date(value);return value && Number.isFinite(date.getTime()) ? date.toLocaleString('en-PH',{timeZone:'Asia/Manila',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) : '—';};
  const valueHTML = value => {
    if(value == null || value === '')return '<span class="muted">Not provided</span>';
    if(Array.isArray(value))return value.length ? '<ul class="eod-value-list">'+value.map(item=>'<li>'+valueHTML(item)+'</li>').join('')+'</ul>' : '<span class="muted">No entries</span>';
    if(typeof value === 'object')return '<dl class="report-eod-fields">'+Object.entries(value).map(([key,item])=>'<div><dt>'+escapeHTML(label(key))+'</dt><dd>'+valueHTML(item)+'</dd></div>').join('')+'</dl>';
    return escapeHTML(value);
  };
  let html='';
  const totals=['cashCount','bankTotal','gcashTotal','otherTotal','variance'].filter(key=>payload[key] !== '' && payload[key] != null);
  if(totals.length)html='<div class="eod-review-totals">'+totals.map(key=>'<div class="eod-review-total"><span>'+escapeHTML(label(key))+'</span><strong>'+escapeHTML(money(payload[key]))+'</strong>'+(key==='variance'?'<small>'+escapeHTML(Number(payload[key])===0?'Balanced':Number(payload[key])<0?'Short':'Over')+'</small>':'')+'</div>').join('')+'</div>';
  const activity=payload.activity;
  if(Array.isArray(activity) && activity.length && (role==='ACCOUNTANT' || activity.some(row=>row && 'amount' in row))) {
    html+='<section class="eod-review-section"><h4>Payment activity <span class="muted">('+activity.length+')</span></h4><div class="eod-review-table"><table><thead><tr><th scope="col">Payment / purchase</th><th scope="col">Supplier</th><th scope="col">Method</th><th scope="col">Amount</th><th scope="col">Status</th><th scope="col">Timeline · Cebu</th></tr></thead><tbody>'+activity.map(row=>'<tr><td><strong>'+escapeHTML(row.reference||'—')+'</strong><small>'+escapeHTML(row.purchase_reference||'')+'</small></td><td>'+escapeHTML(row.supplier_name||'—')+'</td><td>'+escapeHTML(method(row.method))+'</td><td class="eod-review-money">'+escapeHTML(money(row.amount))+'</td><td><span class="eod-review-pill">'+escapeHTML(String(row.status||'Not recorded').replaceAll('_',' ').toLowerCase())+'</span></td><td><small>Entered '+escapeHTML(time(row.created_at))+'</small><small>Approved '+escapeHTML(time(row.approved_at))+'</small><small>Released '+escapeHTML(time(row.released_at))+'</small></td></tr>').join('')+'</tbody></table></div></section>';
  } else if(activity)html+='<section class="eod-review-section"><h4>Activity</h4>'+valueHTML(activity)+'</section>';
  const skipped=new Set([...totals,'activity','deliveries','activePaymentMethod']);
  const fields=Object.entries(payload).filter(([key,value])=>!skipped.has(key) && value != null && value !== '');
  if(fields.length)html+='<dl class="report-eod-fields eod-review-notes">'+fields.map(([key,value])=>'<div><dt>'+escapeHTML(label(key))+'</dt><dd>'+(key==='paymentMethods'?escapeHTML(String(value).split(',').map(method).join(', ')):valueHTML(value))+'</dd></div>').join('')+'</dl>';
  return html || '<p class="muted">No reconciliation details recorded.</p>';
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
    return `<details><summary>Revision ${escapeHTML(revision.revision_number)}${revision.legacy_baseline ? ' - Legacy baseline (earlier history unavailable)' : ''} - ${escapeHTML(revision.captured_at)}</summary>
      <p>Submitted by ${escapeHTML(revision.actor_id)} - ${escapeHTML(snapshot.status)}${revision.legacy_baseline ? ' - Baseline captured on upgrade; original submission: ' + escapeHTML(snapshot.created_at) : ''}</p>
      ${eodDetailsHTML(snapshot.payload || {}, snapshot.role)}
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
  const deliveries = report.role === 'KITCHEN' && report.deliveries?.length ? `<h3>Deliveries received</h3><div class="table-card eod-table">${reportTable(report.deliveries, [['Time', 'created_at', value => new Date(value).toLocaleTimeString()], ['Supplier', 'supplier_name'], ['Reference', 'source_reference'], ['Accepted quantity', 'kilos', kg], ['Condition', 'condition']])}</div>` : '';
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
  reportPendingEods = pending;
  renderReportAlert();
  const list = $('#eod-inbox-list');
  const expanded = new Set($$('details.report-eod-row[open]', list).map(row => row.dataset.reportId));
  const waiting = report => ['SUBMITTED', 'RESUBMITTED'].includes(report.status);
  const ordered = [...reports].sort((a, b) => Number(waiting(b)) - Number(waiting(a)));
  const roleLabel = { WAITER: 'Waiter', KITCHEN: 'Kitchen', ACCOUNTANT: 'Accountant' };
  list.innerHTML = ordered.length ? ordered.map(report => {
    const payload = report.payload || {};
    const details = eodDetailsHTML(payload, report.role)
      + (report.role === 'ACCOUNTANT' ? '' : `<h4>Linked spoilage</h4><div class="table-card">${spoilageTable(report.spoilage || [])}</div>`);
    const date = new Date(`${String(report.report_date).slice(0, 10)}T00:00:00+08:00`);
    const dateLabel = Number.isFinite(date.getTime()) ? date.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', day: 'numeric', month: 'short' }) : report.report_date;
    const statusLabel = report.status === 'REVIEWED' ? 'Reviewed' : report.status === 'CORRECTION_REQUESTED' ? 'Correction requested' : report.status === 'RESUBMITTED' ? 'Resubmitted' : '';
    return `<details class="report-eod-row" data-report-id="${report.id}"${waiting(report) ? ' data-eod-pending' : ''}${expanded.has(String(report.id)) ? ' open' : ''}><summary><span class="report-eod-person"><strong>${escapeHTML(report.submitted_by_name)}</strong><span> · ${escapeHTML(roleLabel[report.role] || report.role)} · ${escapeHTML(dateLabel)} · ${escapeHTML(report.service.toLowerCase())}</span>${statusLabel ? `<small class="report-eod-status">${escapeHTML(statusLabel)}</small>` : ''}</span><span class="report-eod-open${waiting(report) ? ' needs-review' : ''}"><span class="report-eod-closed-label">${report.status === 'REVIEWED' ? 'View' : 'Review'}</span><span class="report-eod-expanded-label">Close</span></span></summary><div class="report-eod-content"><h4>${escapeHTML(report.reference)}</h4>${details}${eodHistoryHTML(report.history)}${report.reviewer_note ? `<p><strong>Previous review note:</strong> ${escapeHTML(report.reviewer_note)}</p>` : ''}${report.status === 'REVIEWED' ? '' : `<label>Review note<textarea data-eod-note="${report.id}" data-eod-revision="${report.history?.revisions?.[0]?.id || ''}" rows="2" maxlength="2000" placeholder="Required when requesting a correction"></textarea></label><div class="actions"><button type="button" class="secondary" data-eod-correction="${report.id}">Request correction</button><button type="button" class="primary" data-eod-review="${report.id}">Mark reviewed</button></div>`}</div></details>`;
  }).join('') : '<p class="muted">No EOD reports have been submitted yet.</p>';
  $$('[data-eod-correction]', list).forEach(button => button.addEventListener('click', () => reviewEod(button.dataset.eodCorrection, 'correction')));
  $$('[data-eod-review]', list).forEach(button => button.addEventListener('click', () => reviewEod(button.dataset.eodReview, 'review')));
}
async function loadEodInbox(preserveDrafts = false) {
  const panel = $('#eod-inbox');
  const userId = state.user.id;
  if (!['OWNER', 'MANAGER'].includes(state.user.role)) { panel.hidden = true; reportPendingEods = 0; renderReportAlert(); return; }
  panel.hidden = false;
  if (!preserveDrafts) $('#eod-inbox-status').textContent = 'Loading…';
  try {
    const { reports } = await api('/api/eod/submissions');
    if (state.user.id !== userId) return;
    if (preserveDrafts && (document.activeElement?.closest('#eod-inbox') || $$('#eod-inbox textarea').some(input => input.value.trim()))) return;
    renderEodInbox(reports);
    $('#eod-inbox-status').textContent = pendingEodLabel(reports);
  } catch (error) { if (state.user.id === userId) { $('#eod-inbox-status').textContent = 'Unavailable'; setEodReviewMessage(`Could not load EOD reports. ${error.message}`); } }
}
function pendingEodLabel(reports) {
  const count = reports.filter(report => ['SUBMITTED', 'RESUBMITTED'].includes(report.status)).length;
  return count ? `${count} awaiting review` : 'All caught up';
}
function setEodReviewMessage(text = '') {
  $('#eod-review-message').hidden = !text;
  $('#eod-review-message').textContent = text;
}
async function reviewEod(reportId, action) {
  if (state.busy) return;
  const noteField = $(`[data-eod-note="${reportId}"]`);
  const note = noteField?.value.trim() || '';
  const revisionId = Number(noteField?.dataset.eodRevision) || undefined;
  if (action === 'correction' && !note) { setEodReviewMessage('Add a review note explaining what needs correction.'); noteField?.focus(); return; }
  state.busy = true;
  $('#station-select').disabled = true;
  $$('#eod-inbox button').forEach(button => { button.disabled = true; });
  setEodReviewMessage('Saving review…');
  try {
    await api(`/api/eod/submissions/${reportId}/${action}`, { method: 'POST', body: JSON.stringify({ note, revisionId }) });
    await loadEodInbox();
    setEodReviewMessage(action === 'correction' ? 'Correction requested; the staff member can revise and resubmit.' : 'EOD marked reviewed.');
  } catch (error) { setEodReviewMessage(`Review action failed. ${error.message}`); }
  finally { state.busy = false; $('#station-select').disabled = false; $$('#eod-inbox button').forEach(button => { button.disabled = false; }); }
}
async function loadOverview() {

  await takeout.load();
  if (state.user.role === 'ONLINE_MARKETING') return;
  const data = await api('/api/dashboard');
  const badge = $('#overview-approval-count');
  const count = Number(data.awaitingApprovals);
  badge.textContent = Number.isFinite(count) ? String(count) : '—';
  badge.setAttribute('aria-label', Number.isFinite(count) ? `${count} pending approval${count === 1 ? '' : 's'}` : 'Approval count unavailable');
  badge.hidden = !oversightRoles.includes(state.user.role);
  await refreshStock();
  renderStockOverview();
  $('#metrics').innerHTML = [['Available stock', kg(data.onHand - data.reserved)], ['Freezer', kg(data.freezer)], ['Cooked today', kg(data.cooked)]].map(([label, value]) => `<div class="metric"><strong>${value}</strong><span>${label}</span></div>`).join('');
}
let kitchenMovementsCache = [];
let kitchenMovementLoad = 0;
function kitchenMovementsTable(rows) {
  return rows.length ? `<table><thead><tr><th>Date &amp; time</th><th>Item</th><th>Action</th><th>Quantity</th><th>Staff</th></tr></thead><tbody>${rows.map(row => `<tr><td>${escapeHTML(new Date(row.createdAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }))}</td><td>${escapeHTML(row.itemName)}</td><td>${row.action === 'ISSUE' ? 'Pull Out' : 'Pull Back'}</td><td>${escapeHTML(row.quantity)} ${escapeHTML(row.unit)}</td><td>${escapeHTML(row.staffName)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No kitchen pull-outs or returns recorded yet.</p>';
}
async function loadKitchenMovementWidgets() {
  const load = ++kitchenMovementLoad;
  const allowed = oversightRoles.includes(state.user.role);
  $('#overview-kitchen-movements').hidden = !allowed;
  $('#kitchen-movements-table').closest('details').hidden = !allowed;
  if (!allowed) { kitchenMovementsCache = []; return; }
  const userId = state.user.id;
  const summaries = [$('#overview-kitchen-movements-summary'), $('#kitchen-movements-summary')].filter(Boolean);
  try {
    const { movements = [] } = await api('/api/kitchen-movements');
    if (load !== kitchenMovementLoad || state.user.id !== userId) return;
    kitchenMovementsCache = movements;
    const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit' }).format(new Date());
    const thisMonth = movements.filter(row => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit' }).format(new Date(row.createdAt)) === month);
    summaries.forEach(summary => { summary.textContent = `${thisMonth.length} transfers this month`; summary.classList.remove('kitchen-movements-error'); });
    const overviewTable = $('#overview-kitchen-movements-table');
    if (overviewTable) overviewTable.innerHTML = kitchenMovementsTable(movements.slice(0, 5));
    const reportTableElement = $('#kitchen-movements-table');
    if (reportTableElement) reportTableElement.innerHTML = kitchenMovementsTable(movements.slice(0, 5));
    const select = $('#kitchen-movements-item');
    const old = select.value;
    select.innerHTML = '<option value="">All items</option>' + [...new Map(movements.map(row => [row.itemId, row.itemName])).entries()].map(([id, name]) => `<option value="${id}">${escapeHTML(name)}</option>`).join('');
    if (old) select.value = old;
    renderKitchenMovementsDialog();
  } catch (error) {
    if (load !== kitchenMovementLoad || state.user.id !== userId) return;
    console.error('Failed to load kitchen movements:', error);
    const errorText = 'Could not load movements. Refresh this page to retry.';
    summaries.forEach(summary => { summary.textContent = errorText; summary.classList.add('kitchen-movements-error'); });
    if ($('#overview-kitchen-movements-table')) $('#overview-kitchen-movements-table').innerHTML = `<p class="kitchen-movements-error">${errorText}</p>`;
    if ($('#kitchen-movements-table')) $('#kitchen-movements-table').innerHTML = `<p class="kitchen-movements-error">${errorText}</p>`;
  }
}
function renderKitchenMovementsDialog() {
  const from = $('#kitchen-movements-from').value, to = $('#kitchen-movements-to').value;
  const itemId = $('#kitchen-movements-item').value, action = $('#kitchen-movements-action').value;
  const filtered = kitchenMovementsCache.filter(row => (!itemId || String(row.itemId) === itemId) && (!action || row.action === action) &&
    (!from || cebuDishDate(row.createdAt) >= from) && (!to || cebuDishDate(row.createdAt) <= to));
  $('#kitchen-movements-dialog-table').innerHTML = kitchenMovementsTable(filtered);
  $('#kitchen-movements-dialog-status').textContent = `${filtered.length} transfers shown.`;
}
function batchCode(batchId) {
  return `B-${Number(batchId).toString(36).toUpperCase().padStart(4, '0')}`;
}
function cebuDishDate(value = new Date()) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
let dishStatusDate = '';
function refreshDishStatusDate() {
  if (state.task === 'dishes' && dishStatusDate !== cebuDishDate()) loadDishStatus();
}
async function loadDishStatus() {
  if (!oversightRoles.includes(state.user.role)) return;
  const userId = state.user.id;
  dishStatusDate = cebuDishDate();
  $('#dish-status-message').textContent = 'Loading today’s dish allocations…';
  $('#dish-status-table').innerHTML = '';
  try {
    const { batches: allBatches } = await api('/api/cooked-batches');
    if (state.user.id !== userId) return;
    const today = cebuDishDate();
    dishStatusDate = today;
    const batches = allBatches.filter(batch => cebuDishDate(batch.created_at) === today);
    $('#dish-status-table').innerHTML = reportTable(batches, [
      ['Dish', 'name'], ['Batch', 'id', batchCode], ['Cooked at', 'created_at', value => new Date(value).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })],
      ['Service', 'service'], ['Display', 'display', kg], ['Standby', 'standby', kg], ['Freezer', 'freezer', kg]
    ], 'No cooked batches today. Today’s cooking logs will appear here.');
    $('#dish-status-message').textContent = `${batches.length} batch${batches.length === 1 ? '' : 'es'} shown for today (${today}, Cebu). Quantities are in kilograms.`;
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
let reportLoad = 0;
let reportUpdatedAt = 0;
let reportLastAttemptAt = 0;
let reportLoadError = '';
let reportPendingEods = 0;
let reportWasteFlag = '';
let reportRefreshing = false;
function renderReportAlert() {
  const flags = [reportWasteFlag, reportPendingEods ? `${reportPendingEods} staff EOD${reportPendingEods === 1 ? '' : 's'} awaiting review.` : ''].filter(Boolean);
  $('#reports-eod-alert').hidden = !flags.length;
  $('#reports-eod-alert-text').textContent = flags.join(' ');
  $('#review-report-eods').hidden = !['OWNER', 'MANAGER'].includes(state.user.role) || !reportPendingEods;
}
function reportQuery() {
  const period = $('#reports-period').value || 'monthly';
  let query = `?period=${encodeURIComponent(period)}`;
  if (period === 'custom') {
    const start = $('#reports-start').value, end = $('#reports-end').value;
    if (!start || !end || start > end) throw new Error('Choose a valid start and end date.');
    query += `&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`;
  }
  return query;
}
function updateReportTimestamp() {
  const timestamp = reportUpdatedAt ? new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true
  }).format(new Date(reportUpdatedAt)) : '';
  const lastUpdate = timestamp ? `Last updated ${timestamp} (Cebu)` : '';
  const progress = reportRefreshing ? 'Refreshing reports…' : reportLoadError;
  $('#reports-status').textContent = [lastUpdate, progress].filter(Boolean).join(' · ') || 'Reports have not loaded yet.';
}
function reportComparison(current, previous, label, lowerIsBetter = false, format = kg) {
  current = Number(current || 0); previous = Number(previous || 0);
  const difference = current - previous;
  const direction = difference > 0 ? '▲' : difference < 0 ? '▼' : '—';
  const change = previous ? `${Math.abs(difference / previous * 100).toFixed(1)}%` : difference ? 'New activity' : 'No change';
  const tone = difference && lowerIsBetter ? (difference < 0 ? 'positive' : 'negative') : 'neutral';
  return `<small class="report-delta ${tone}">${direction} ${escapeHTML(change)} ${escapeHTML(label)}</small><small>Previous: ${escapeHTML(format(previous))}</small>`;
}
async function loadReports(background = false) {
  const load = ++reportLoad;
  const userId = state.user.id;
  if (!reportUpdatedAt) $('#reports-results').hidden = true;
  // Kitchen transfers are live operational data, independent of cached report totals.
  const movementRefresh = typeof loadKitchenMovementWidgets === 'function' ? loadKitchenMovementWidgets() : Promise.resolve();
  $('#print-reports').disabled = true;
  $$('[data-report-export]').forEach(button => { button.disabled = true; });
  reportRefreshing = true;
  reportLastAttemptAt = Date.now();
  reportLoadError = '';
  reportWasteFlag = '';
  renderReportAlert();
  const period = $('#reports-period')?.value || 'monthly';
  $$('[data-report-period]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.reportPeriod === period)));
  updateReportTimestamp();
  $('#reports-retry').hidden = true;
  let query;
  let results;
  let updatedAt;
  let cacheKey;
  try {
    query = reportQuery();
    cacheKey = `tong:reports:v1:${userId}:${query}`;
    let cached;
    try { cached = JSON.parse(sessionStorage.getItem(cacheKey)); } catch { /* Storage may be unavailable. */ }
    const age = Date.now() - Number(cached?.updatedAt);
    if (cached && age >= 0 && age < 20000 && Array.isArray(cached.results) && cached.results.length === 8) {
      results = cached.results;
      updatedAt = cached.updatedAt;
      reportLastAttemptAt = updatedAt;
    } else {
      results = await Promise.all([
    api(`/api/reports/waste${query}`), api(`/api/reports/inventory-turnover${query}`),
    api('/api/reports/supplier-performance'), api(`/api/reports/cost-tracking${query}`),
    api(`/api/reports/fulfillment-times${query}`), api(`/api/reports/service-cost${query}`),
    api('/api/reports/forecast?days=30'), api(`/api/reports/summary${query}`)
      ]);
      updatedAt = Date.now();
    }
  } catch (error) {
    if (load === reportLoad && state.user.id === userId) {
      reportRefreshing = false;
      $('#reports-results').hidden = true;
      reportCharts.clear();
      $('#reports-retry').hidden = false;
      reportLoadError = `Could not load reports. ${error.message}`;
      updateReportTimestamp();
    }
    throw error;
  }
  await movementRefresh;
  if (load !== reportLoad || state.user.id !== userId) return;
  const [waste, turnover, supplier, costs, fulfillment, serviceCost, forecast, summary] = results;
  const currencyFormatter=new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP',minimumFractionDigits:2,maximumFractionDigits:2});
  const money=value=>currencyFormatter.format(Number(value||0));
  const comparisonLabel = { weekly: 'vs last week', monthly: 'vs last month', quarterly: 'vs last quarter', custom: 'vs previous period', daily: 'vs yesterday' }[period];
  const current = summary.current, previous = summary.previous;
  const metrics = $('#reports-metrics');
  if (metrics) metrics.innerHTML = [
    ['Discarded waste', 'waste', kg, true],
    ['Total kilos out', 'kilos_out', kg, false],
    ['Estimated purchases', 'estimated', money, false],
    ['Payments released', 'paid', money, false]
  ].map(([label, key, format, lowerIsBetter]) => `<div class="metric"><span>${escapeHTML(label)}</span><strong>${escapeHTML(format(current[key]))}</strong>${reportComparison(current[key], previous[key], comparisonLabel, lowerIsBetter, format)}</div>`).join('');
  if (Number(previous.waste) > 0 && Number(current.waste) > Number(previous.waste)) reportWasteFlag = `Waste up ${((Number(current.waste) / Number(previous.waste) - 1) * 100).toFixed(1)}% ${comparisonLabel}.`;
  else if (!Number(previous.waste) && Number(current.waste) > 0) reportWasteFlag = `Waste recorded: ${kg(current.waste)}; none in the previous period.`;
  renderReportAlert();
  $('#waste-dish-summary').textContent = `${waste.wasteByDish.length} dishes · ${kg(waste.totalWaste)} discarded`;
  $('#waste-trend-summary').textContent = `${waste.wasteByTime.length} days with waste · ${kg(waste.totalWaste)} total`;
  $('#waste-table-summary').textContent = `· ${waste.wasteByDish.length} dishes`;
  const total = $('#waste-total'); if (total) total.textContent = `${kg(waste.totalWaste)} discarded`;
  const wasteRows = waste.wasteByDish.map((row) => ({ ...row, average: row.occurrences ? Number(row.total_kilos) / Number(row.occurrences) : 0 }));
  reportTables.render('#waste-table',wasteRows,[
    {label:'Dish',key:'name'},{label:'Discarded',key:'total_kilos',type:'number',format:kg},
    {label:'Events',key:'occurrences',type:'number'},{label:'Avg / event',key:'average',type:'number',format:kg},{label:'Reasons',key:'reasons'}
  ],{title:'Waste by dish'});
  const turnoverSummary = $('#turnover-summary'); if (turnoverSummary) turnoverSummary.textContent = `${turnover.turnover.length} stock items · ${kg(turnover.turnover.reduce((sum, row) => sum + Number(row.consumed || 0), 0))} used`;
  const supplierSummary = $('#supplier-summary'); if (supplierSummary) supplierSummary.textContent = `${supplier.suppliers.length} suppliers · Last 90 days`;
  const serviceSummary = $('#service-cost-summary'); if (serviceSummary) serviceSummary.textContent = `${serviceCost.services.length} ${serviceCost.services.length === 1 ? 'service' : 'services'} · ${money(serviceCost.services.reduce((sum, row) => sum + Number(row.estimated_food_cost || 0), 0))} estimated`;
  const number=value=>Number(value).toLocaleString('en-PH',{maximumFractionDigits:2});
  reportTables.render('#turnover-table',turnover.turnover,[
    {label:'Item',key:'name'},{label:'Category',key:'category'},
    ...[['Received','received'],['Consumed','consumed'],['On hand','on_hand']].map(([label,key])=>({label,key,type:'number',format:kg})),
    {label:'Turnover ratio',key:'turnover_ratio',type:'number',format:value=>Number(value).toFixed(2)}
  ],{title:'Inventory turnover'});
  reportTables.render('#supplier-table',supplier.suppliers,[
    {label:'Supplier',key:'supplier_name'},{label:'Deliveries',key:'delivery_count',type:'number'},
    {label:'Accepted',key:'total_accepted',type:'number',format:kg},{label:'Rejected',key:'total_rejected',type:'number',format:kg},
    {label:'Quality',key:'quality_score',type:'number',format:value=>number(value)+'%'},
    {label:'Last delivery',key:'last_delivery',type:'date',format:value=>new Date(value).toLocaleDateString('en-PH',{timeZone:'Asia/Manila',month:'short',day:'numeric',year:'numeric'})}
  ],{title:'Supplier performance'});
  const itemCosts=costs.items||[],invoicedItems=itemCosts.filter(item=>item.actual_cost!==null);
  const costSummary = $('#cost-summary'); if(costSummary)costSummary.textContent=invoicedItems.length+' invoiced items · Variance '+money(invoicedItems.reduce((sum,item)=>sum+Number(item.variance||0),0));
  reportTables.render('#cost-table',itemCosts,[
    {label:'Item',key:'name',search:row=>row.name+' '+row.unit,render:(value,row)=>'<button type="button" class="item-cost-link" data-item-cost="'+Number(row.stock_item_id)+'" aria-haspopup="dialog">'+escapeHTML(value)+'</button><small class="report-table-unit">per '+escapeHTML(row.unit)+'</small>'},
    {label:'Estimated cost',key:'estimated_cost',type:'currency',format:money},
    {label:'Invoice cost',key:'actual_cost',type:'currency',format:money},
    {label:'Variance',key:'variance',type:'variance',format:money}
  ],{title:'Cost tracking',emptyText:'No inventory items available.'});
  const avg = fulfillment.averages || {};
  const avgText = (value) => value == null ? '—' : `${Number(value).toFixed(1)} min`;
  const averageEl = $('#fulfillment-averages'); if (averageEl) averageEl.textContent = `Avg approval ${avgText(avg.avg_approval_minutes)} · fulfillment ${avgText(avg.avg_fulfillment_minutes)} · total ${avgText(avg.avg_total_minutes)}`;
  reportTables.render('#fulfillment-table',fulfillment.requests,[
    {label:'Request',key:'reference'},{label:'Service',key:'service'},{label:'Status',key:'status',type:'status'},
    {label:'Requested by',key:'requested_by_name'},
    ...[['Approval','approval_minutes'],['Fulfillment','fulfillment_minutes'],['Total time','total_minutes']].map(([label,key])=>({label,key,type:'number',format:avgText}))
  ],{title:'Request fulfillment'});
  reportTables.render('#service-cost-table',serviceCost.services,[
    {label:'Service',key:'service'},{label:'Batches',key:'batches',type:'number'},
    {label:'Raw input',key:'raw_kilos',type:'number',format:kg},{label:'Cooked output',key:'cooked_kilos',type:'number',format:kg},
    {label:'Yield',key:'average_yield',type:'number',format:value=>(Number(value)*100).toFixed(1)+'%'},
    {label:'Estimated cost',key:'estimated_food_cost',type:'currency',format:money}
  ],{title:'Service food cost'});
  reportTables.render('#forecast-table',forecast.forecast,[
    {label:'Item',key:'name'},
    {label:'Used',key:'consumed_kilos',type:'number',format:kg},
    ...[['Available','available'],['On order','on_order']].map(([label,key])=>({label,key,type:'number',format:(value,row)=>number(value)+(row.unit?' '+row.unit:'')})),
    {label:'Weeks tracked',key:'observed_weeks',type:'number'},
    ...[['Avg / week','avg_weekly_kilos'],['Next 2 weeks','forecast_next_2_weeks'],['Reorder','suggested_reorder_kilos']].map(([label,key])=>({label,key,type:'number',format:kg}))
  ],{title:'Demand forecast'});
  $('#forecast-summary').textContent = `${kg(forecast.forecast.reduce((sum, row) => sum + Number(row.forecast_next_2_weeks || 0), 0))} next 2 weeks · Based on 30 days`;
  reportUpdatedAt = updatedAt;
  try { sessionStorage.setItem(cacheKey, JSON.stringify({ updatedAt, results })); } catch { /* Reports still work without storage. */ }
  reportRefreshing = false;
  updateReportTimestamp();
  $('#reports-results').hidden = false;
  reportCharts.render(waste,summary.range);
  $('#print-reports').disabled = false;
  $$('[data-report-export]').forEach(button => { button.disabled = false; });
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
  $$('[data-download-backup]').forEach(button => button.addEventListener('click', () => exportUI.backups(backups, button.dataset.downloadBackup)));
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
function useStation(user, initial = false) {
  state.user = user;
  reportLoad++;
  reportUpdatedAt = 0;
  reportLastAttemptAt = 0;
  reportLoadError = '';
  reportRefreshing = false;
  reportPendingEods = 0;
  reportWasteFlag = '';
  $('#reports-results').hidden = true;
  renderReportAlert();
  setEodReviewMessage();
  $('#eod-inbox-list').innerHTML = '';
  takeout.reset();
  kitchenSupplies.reset();
  deliveryOrders.reset();
  tableBookings.reset();
  bookingPaymentReview.reset();
  bookingSchedule.reset();
  $('input[name="event-kind"][value="REFILL"]').nextElementSibling.textContent = user.role === 'WAITER' ? 'Received from Kitchen' : user.role === 'KITCHEN' ? 'Kitchen Out' : 'Refill';
  state.activityPeople = [];
  resetPersonForm();
  peopleRecords = [];
  peopleAvailable = false;
  peopleAttempt = null;
  $('#people-list').innerHTML = '';
  $('#people-message').textContent = '';
  cookedBatches = [];
  cookedBatchesAvailable = false;
  $('#cooked-batches').innerHTML = '';
  $('#dish-status-table').innerHTML = '';
  $('#dish-status-message').textContent = '';
  $('#display-batch').innerHTML = '<option value="">Choose a cooked batch</option>';
  $('#display-form').hidden = !['WAITER', 'MANAGER', 'OWNER'].includes(user.role);
  const deliveryTab = $('[data-task="delivery"]');
  const batchTab = $('[data-task="batch"]'), serviceTab = $('[data-task="service"]');
  if (user.role === 'KITCHEN') serviceTab.after(deliveryTab);
  else batchTab.before(deliveryTab);
  store.set('station', user.id);
  $('#station-select').value = user.id;
  const hasOversightTab = oversightRoles.includes(user.role);
  const allowed = [...tasks[user.role], ...(user.role === 'ONLINE_MARKETING' ? [] : ['activity']), 'overview', ...(hasOversightTab ? ['override', 'approvals', 'reserve', 'backup', 'dishes', 'inventory', 'people', 'bookingSchedule'] : []), ...(hasOversightTab ? ['reports'] : []), ...(['WAITER', 'KITCHEN', 'ACCOUNTANT'].includes(user.role) ? ['eod'] : [])];
  $('#approval-shortcut').hidden = !hasOversightTab;
  if (hasOversightTab) allowed.push('bookings');
  $('#inventory-management').hidden = !hasOversightTab;
  inventoryManagementAvailable = false;
  resetInventoryForm();
  $('#inventory-management-list').innerHTML = '';
  $('#inventory-management-status').textContent = '';
  lockInventoryManager();
  document.querySelector('.tabs').classList.toggle('owner-nav', ['OWNER', 'MANAGER'].includes(user.role));
  const navigation = document.querySelector('.tabs');
  const navigationButtons = $$('nav.tabs > [data-task]');
  navigationButtons.forEach((button, index) => { button.dataset.navPosition ??= String(index); });
  const navigationOrder = button => {
    if (['OWNER', 'MANAGER'].includes(user.role)) {
      if (button.dataset.task === 'overview') return -3;
      if (button.dataset.task === 'approvals') return -2;
      if (button.dataset.task === 'reserve') return -1;
      if (button.dataset.task === 'override') return navigationButtons.length;
    }
    return Number(button.dataset.navPosition);
  };
  navigationButtons.sort((a, b) => navigationOrder(a) - navigationOrder(b)).forEach(button => navigation.append(button));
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
  const startingTask = (allowed.includes(last) || (['pendingInvoices','editPrices','paymentHistory'].includes(last) && allowed.includes('payments'))) ? last : (['OWNER', 'MANAGER'].includes(user.role) ? 'overview' : tasks[user.role][0]);
  $('#eod-date').value = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  $('#eod-service').value = store.get('eod-service', 'ALL');
  resetEodPreview();
  setTask(startingTask, !initial);
}
async function start() {
  $('#retry-start').disabled = true;
  try {
    state.bootstrap = await api('/api/bootstrap', { headers: { 'x-user-id': store.get('station', 'kitchen-1') } });
    state.bootstrap.items = normalizeStockItems(state.bootstrap.items);
    // Prefer normally capitalized station labels over legacy uppercase duplicates.
    const stationLabel = user => user.station.replace(' PC', '').trim();
    const stationReplacements = new Map();
    for (const user of state.bootstrap.users) {
      const label = stationLabel(user);
      if (!/[A-Z]/.test(label) || label !== label.toUpperCase()) continue;
      const preferred = state.bootstrap.users.find(candidate => candidate.role === user.role
        && stationLabel(candidate).toLowerCase() === label.toLowerCase()
        && stationLabel(candidate) !== stationLabel(candidate).toUpperCase());
      if (preferred) stationReplacements.set(user.id, preferred.id);
    }
    const preferredStation = stationReplacements.get(store.get('station'));
    if (preferredStation) store.set('station', preferredStation);
    const roleOrder = ['OWNER', 'MANAGER', 'ACCOUNTANT', 'KITCHEN', 'WAITER', 'ONLINE_MARKETING'];
    state.bootstrap.users = state.bootstrap.users
      .filter(user => !stationReplacements.has(user.id))
      .sort((a, b) => {
        const rankA = roleOrder.indexOf(a.role), rankB = roleOrder.indexOf(b.role);
        return (rankA === -1 ? 99 : rankA) - (rankB === -1 ? 99 : rankB) || stationLabel(a).localeCompare(stationLabel(b));
      });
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
  if (checkConnection.inFlight || (typeof document !== 'undefined' && document.hidden) || state.reloading) return;
  checkConnection.inFlight = true;
  let connected = false;
  try { const response = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) }); connected = response.ok; } catch { /* Report server reachability, not just browser connectivity. */ }
  finally { checkConnection.inFlight = false; }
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
    store.set(key('draft', task), null); restoreForm(task); if(task==='delivery') { deliveryOrders.reset(); await deliveryOrders.load(); } $('select, input', form)?.focus();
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
$('#print-eod').addEventListener('click', () => exportUI.open('eod', 'print'));

$('#override-task').addEventListener('change', (event) => setTask(event.target.value));
$('#return-to-override').addEventListener('click', () => setTask('override'));
$('#station-select').addEventListener('change', event => {
  const user = state.bootstrap.users.find(user => user.id === event.target.value);
  if (state.user.role === 'ONLINE_MARKETING' || user.role === 'ONLINE_MARKETING') {
    state.reloading = true;
    store.set('station', user.id);
    location.reload();
  } else useStation(user);
});
$('#current-service').addEventListener('change', () => { store.set('service', $('#current-service').value); Object.keys(forms).forEach(updateSummary); });
$('#undo-button').addEventListener('click', () => state.undo && undoEntry(state.undo, $('#undo-button')));
$('#print-custody').addEventListener('click', () => exportUI.open('activity', 'print'));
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
  renderActivity(1);
});
$('#activity-person').addEventListener('change', () => {
  populateActivityFilters();
  renderActivity(1);
});
$('#activity-user-id').addEventListener('change', () => {
  $('#activity-person').value = $('#activity-user-id').value;
  populateActivityFilters();
  renderActivity(1);
});
$('#clear-activity-filter').addEventListener('click', () => {
  $('#activity-filter').reset();
  populateActivityFilters();
  renderActivity(1);
});
$('#reports-filter')?.addEventListener('submit', event => { event.preventDefault(); loadReports().catch(error => feedback(error.message, true)); });
function setReportCustomOpen(open) {
  $('#reports-custom-dates').hidden = !open;
  $('[data-report-period="custom"]').setAttribute('aria-expanded', String(open));
}
$$('[data-report-period]').forEach(button => button.addEventListener('click', () => {
  if (state.busy) return;
  const period = button.dataset.reportPeriod;
  if (period === 'custom' && $('#reports-period').value === 'custom') {
    setReportCustomOpen($('#reports-custom-dates').hidden);
    return;
  }
  $('#reports-period').value = period;
  setReportCustomOpen(period === 'custom');
  if (period === 'custom') $('#reports-export-menu').open = false;
  $$('#reports-custom-dates input').forEach(input => { input.disabled = period !== 'custom'; });
  if (period === 'custom' && (!$('#reports-start').value || !$('#reports-end').value)) {
    const end = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    $('#reports-end').value = end;
    $('#reports-start').value = new Date(Date.parse(end + 'T00:00:00Z') - 29 * 86400000).toISOString().slice(0, 10);
  }
  loadReports().catch(error => { if (typeof feedback === 'function') feedback(error.message, true); });
}));
$$('#reports-custom-dates input').forEach(input => input.addEventListener('change', () => {
  if ($('#reports-period').value === 'custom') loadReports().catch(error => { if (typeof feedback === 'function') feedback(error.message, true); });
}));
$('#review-report-eods').addEventListener('click', () => {
  const panel = $('#eod-inbox');
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  panel.focus({ preventScroll: true });
  const pending = $('[data-eod-pending]', panel);
  if (pending) { pending.open = true; pending.scrollIntoView({ behavior: 'smooth', block: 'center' }); $('summary', pending).focus({ preventScroll: true }); }
});
$$('[data-report-export]').forEach(button => button.addEventListener('click', () => {
  $('#reports-export-menu').open = false;
  exportUI.open('reports', 'csv', button.dataset.reportExport);
}));
$('#reports-retry').addEventListener('click', () => loadReports().catch(error => feedback(error.message, true)));
$('#print-reports').addEventListener('click', () => { $('#reports-export-menu').open = false; exportUI.open('reports', 'print'); });
document.addEventListener('click', event => {
  if (!event.target.closest('#reports-export-menu')) $('#reports-export-menu').open = false;
  if (!event.target.closest('.reports-custom-menu')) setReportCustomOpen(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('#reports-custom-dates').hidden) {
    setReportCustomOpen(false);
    $('[data-report-period="custom"]').focus();
  }
});
window.setInterval(async () => {
  if (state.task !== 'reports' || document.hidden || state.busy || reportRefreshing) return;
  updateReportTimestamp();
  if (!reportLastAttemptAt || Date.now() - reportLastAttemptAt < 20000 || $('#reports-export-menu').open || document.activeElement?.closest('#reports-custom-dates')) return;
  try {
    await loadReports(true);
    if (state.task === 'reports' && !document.activeElement?.closest('#eod-inbox') && !$$('#eod-inbox textarea').some(input => input.value.trim())) await loadEodInbox(true);
  } catch { /* The report status offers retry after a failed automatic update. */ }
}, 20000);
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
{
  const tbody = $('#reserve-table-body');
  const getRawItems = () => (state.bootstrap?.stockItems || []).filter((item) => item.itemType === 'RAW');
  const renderEmpty = () => {
    if (!tbody.querySelector('tr[data-reserve-row]')) {
      tbody.innerHTML = '<tr id="reserve-empty-row"><td colspan="4" class="muted">No items added yet. Click "+ Add item row" to choose an item.</td></tr>';
    }
  };
  const updateRowAvail = (tr) => {
    const item = getRawItems().find((i) => String(i.id) === tr.querySelector('[data-reserve-item]').value);
    const avail = item ? Math.max(0, Number(item.onHand || 0) - Number(item.reserved || 0)) : 0;
    tr.querySelector('[data-reserve-avail]').textContent = item ? `${avail.toLocaleString()} ${item.unit || 'kg'}` : '—';
  };
  $('#add-reserve-row')?.addEventListener('click', () => {
    $('#reserve-empty-row')?.remove();
    const items = getRawItems();
    const tr = document.createElement('tr');
    tr.dataset.reserveRow = '1';
    tr.innerHTML = `<td><select data-reserve-item>${items.map((i) => `<option value="${i.id}">${escapeHTML(i.name)} (${escapeHTML(i.unit || 'kg')})</option>`).join('')}</select></td><td data-reserve-avail>—</td><td><input type="number" data-reserve-qty min="0.01" step="any" placeholder="0"></td><td><button type="button" class="secondary" data-reserve-remove>Remove</button></td>`;
    tr.querySelector('[data-reserve-item]').addEventListener('change', () => updateRowAvail(tr));
    tr.querySelector('[data-reserve-remove]').addEventListener('click', () => { tr.remove(); renderEmpty(); });
    tbody.appendChild(tr);
    updateRowAvail(tr);
  });
  $('#clear-reserve-rows')?.addEventListener('click', () => { tbody.innerHTML = ''; renderEmpty(); });
  $('#submit-reserve-rows')?.addEventListener('click', async () => {
    const rows = [...tbody.querySelectorAll('tr[data-reserve-row]')].map((tr) => ({
      stockItemId: Number(tr.querySelector('[data-reserve-item]').value),
      quantity: Number(tr.querySelector('[data-reserve-qty]').value)
    })).filter((r) => r.stockItemId && r.quantity > 0);
    if (!rows.length) { feedback('Add at least one item with a quantity greater than 0.', true); return; }
    try {
      await api('/api/inventory/reserve', { method: 'POST', body: JSON.stringify({ items: rows }) });
      tbody.innerHTML = '';
      renderEmpty();
      await loadBootstrap();
      feedback(`Reserved stock for ${rows.length} item(s).`);
    } catch (error) { feedback(error.message, true); }
  });
}
$('#refresh-reservations').addEventListener('click', () => { if (!state.busy) loadRequests().catch(error => feedback(error.message,true)); });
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
$('#export-stock-xlsx').addEventListener('click', () => exportUI.open('stock', 'xlsx'));
$('#print-stock-pdf').addEventListener('click', () => exportUI.open('stock', 'print'));
$('#manage-inventory').addEventListener('click', () => {
  if (state.busy || !oversightRoles.includes(state.user.role)) return;
  setTask('inventory');
});
$('#refresh-stock').addEventListener('click', async () => {
  const button = $('#refresh-stock');
  button.disabled = true;
  try { if (state.task === 'overview') await loadOverview(); else if (state.user.role !== 'ONLINE_MARKETING') await refreshStock(); if (state.task === 'inventory') await loadInventoryManager(); feedback('Stock availability updated.'); }
  catch (error) { feedback(error.message, true); }
  finally { button.disabled = false; }
});
const personRoleNames = { ONLINE_MARKETING: 'Online Marketing', OWNER: 'Owner', MANAGER: 'Manager', ACCOUNTANT: 'Accountant', KITCHEN: 'Kitchen', WAITER: 'Waiter' };
const personRoleDescriptions = {
  ONLINE_MARKETING: 'View available takeout foods, quantities and prices.',
  OWNER: 'Full access to operations, backups and people.',
  MANAGER: 'Inventory, approvals, reports and staff accounts.',
  ACCOUNTANT: 'Deliveries, payments and end-of-day reports.',
  KITCHEN: 'Cooking, service logs, stock and end-of-day reports.',
  WAITER: 'Dish displays, service logs and end-of-day reports.'
};
let peopleRecords = [];
let peoplePage = 1;
const peoplePageSize = 5;
let peopleAvailable = false;
let peopleAttempt = null;
function resetPersonForm() {
  $('#person-form').reset();
  $('#person-form').elements.namedItem('id').value = '';
  $$('#person-role input').forEach(input => { input.checked = false; });
  $('#person-password').required = true;
  $('#person-password').type = 'password';
  $('#person-toggle-password').textContent = 'Show';
  $('#person-toggle-password').setAttribute('aria-pressed', 'false');
  $('#person-password-label').textContent = 'Password';
  $('#person-save').textContent = 'Add person';
  $('#person-save').formNoValidate = false;
  $('#person-delete').hidden = true;
  $('#person-error').hidden = true;
}
function lockPeople(saving) {
  $$('#person-form input, #person-form select, #person-form button, #people-list button, #refresh-people').forEach(control => { control.disabled = saving || !peopleAvailable || Boolean(peopleAttempt && !['person-save', 'refresh-people'].includes(control.id)); });
}
function renderPeople() {
  const pages = Math.max(1, Math.ceil(peopleRecords.length / peoplePageSize));
  peoplePage = Math.min(Math.max(1, peoplePage), pages);
  const start = (peoplePage - 1) * peoplePageSize;
  const visiblePeople = peopleRecords.slice(start, start + peoplePageSize);
    $('#people-list').innerHTML = peopleRecords.length ? `<table><thead><tr><th scope="col">UserID</th><th scope="col">Full name</th><th scope="col">Access</th><th scope="col">Actions</th></tr></thead><tbody>${visiblePeople.map(person => `<tr><td class="people-user-id">${escapeHTML(person.userId)}</td><td>${escapeHTML(person.fullName)}</td><td>${personRoleNames[person.role]}</td><td class="people-actions">${person.canManage ? `<button type="button" class="secondary" data-person-edit="${person.id}" aria-label="Edit ${escapeHTML(person.fullName)}">Edit</button>` : '<span class="muted">Owner only</span>'}</td></tr>`).join('')}</tbody></table>` : '<div class="people-empty"><strong>No people yet</strong><p>Fill in the form to add your first person.</p></div>';
  $('#people-pagination').hidden = !peopleRecords.length;
  $('#people-page-status').textContent = peopleRecords.length ? `${start + 1}–${Math.min(start + peoplePageSize, peopleRecords.length)} of ${peopleRecords.length} · Page ${peoplePage} of ${pages}` : 'No people';
  $('#people-previous').disabled = peoplePage === 1;
  $('#people-next').disabled = peoplePage === pages;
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
    $('#people-count').textContent = people.length;
    const role = $('#person-role input:checked')?.value;
    $('#person-role').innerHTML = roles.map(value => `<label class="people-role-card"><input type="radio" name="role" value="${escapeHTML(value)}" required ${value === role ? 'checked' : ''} aria-describedby="person-role-${value.toLowerCase()}-description"><span><strong>${personRoleNames[value]}</strong><small id="person-role-${value.toLowerCase()}-description">${personRoleDescriptions[value]}</small></span></label>`).join('');
    renderPeople();
    peopleAvailable = true;
    $('#people-message').textContent = '';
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
$('#person-toggle-password').addEventListener('click', () => {
  const visible = $('#person-password').type === 'password';
  $('#person-password').type = visible ? 'text' : 'password';
  $('#person-toggle-password').textContent = visible ? 'Hide' : 'Show';
  $('#person-toggle-password').setAttribute('aria-pressed', String(visible));
});
$('#person-cancel').addEventListener('click', () => { if (!state.busy && !peopleAttempt) resetPersonForm(); });
for (const [selector, step] of [['#people-previous', -1], ['#people-next', 1]]) {
  $(selector).addEventListener('click', () => {
    if (state.busy || peopleAttempt || !peopleAvailable) return;
    peoplePage += step;
    renderPeople();
  });
}
$('#refresh-people').addEventListener('click', () => { if (!state.busy) loadPeople(); });
$('#people-list').addEventListener('click', async event => {
  if (state.busy || peopleAttempt) return;
  const edit = event.target.closest('[data-person-edit]');
  if (!edit) return;
  const person = peopleRecords.find(person => person.id === Number(edit.dataset.personEdit));
  if (!person?.canManage) return;
  if (edit) {
    const form = $('#person-form');
    for (const field of ['id', 'fullName', 'username', 'role']) form.elements.namedItem(field).value = person[field];
    $('#person-password').value = '';
    $('#person-password').type = 'password';
    $('#person-toggle-password').textContent = 'Show';
    $('#person-toggle-password').setAttribute('aria-pressed', 'false');
    $('#person-password').required = false;
    $('#person-password-label').textContent = 'New password (optional)';
    $('#person-save').textContent = 'Save changes';
    $('#person-delete').hidden = false;
    $('#person-error').hidden = true;
    form.elements.namedItem('fullName').focus();
  }
});
$('#person-delete').addEventListener('click', async () => {
  if (state.busy || peopleAttempt || !peopleAvailable) return;
  const personId = Number($('#person-form').elements.namedItem('id').value);
  const person = peopleRecords.find(person => person.id === personId);
  if (!person?.canManage) return;
  if (await confirmAction(`Delete ${person.fullName} (${person.username})?`, 'Delete User')) {
    if (Number($('#person-form').elements.namedItem('id').value) !== personId) return;
    await savePerson({ action: 'delete', id: person.id });
  }
});
$('#retry-start').addEventListener('click', start);
$$('[data-open-kitchen-movements]').forEach(button => button.addEventListener('click', () => { renderKitchenMovementsDialog(); $('#kitchen-movements-dialog').showModal(); }));
$('#view-all-kitchen-movements').addEventListener('click', () => { renderKitchenMovementsDialog(); $('#kitchen-movements-dialog').showModal(); });
$$('[data-close-kitchen-movements]').forEach(button => button.addEventListener('click', () => $('#kitchen-movements-dialog').close()));
['kitchen-movements-from', 'kitchen-movements-to', 'kitchen-movements-item', 'kitchen-movements-action'].forEach(id => $(`#${id}`).addEventListener('change', renderKitchenMovementsDialog));
$('#refresh-kitchen-supply-history').addEventListener('click', () => { if (!state.busy && ['OWNER', 'MANAGER'].includes(state.user.role)) loadOwnerKitchenSupplyHistory(); });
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
$('#batch-dish').addEventListener('change', () => { formError($('#batch-form'), ''); updateCookingIngredient(true); availableHints(); updateSummary('batch'); });
$('#inventory-item-type').addEventListener('change', updateInventoryFields);
$('#inventory-item-form').addEventListener('submit', event => {
  event.preventDefault();
  const pending = store.get(key('pending', 'inventory-management'));
  if (pending && !pending.blocked) { saveInventoryChange(pending.body); return; }
  const form = event.currentTarget;
  const body = Object.fromEntries(new FormData(form));
  if(body.itemType==='DISH') body.ingredientIds = [...$('#inventory-ingredients').selectedOptions].map(option=>Number(option.value));
  else delete body.ingredientIds;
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
  inventoryPage = 0;
  applyInventorySort();
});
$('#inventory-name-filter').addEventListener('input', () => {
  inventoryPage = 0;
  applyInventoryPage();
});
$('#inventory-pagination').addEventListener('click', event => {
  const button = event.target.closest('[data-inventory-page]');
  if (!button || button.disabled) return;
  inventoryPage = Number(button.dataset.inventoryPage);
  applyInventoryPage();
  $('#inventory-pagination [aria-current="page"]')?.focus();
});
$('#inventory-management-list').addEventListener('click', async event => {
  const sortButton = event.target.closest('[data-inventory-sort]');
  if (sortButton && !sortButton.disabled) {
    const key = sortButton.dataset.inventorySort;
    inventorySort.direction = inventorySort.key === key ? -inventorySort.direction : 1;
    inventorySort.key = key;
    inventoryPage = 0;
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
    if (form.elements.namedItem('priceNote')) form.elements.namedItem('priceNote').value = '';
    $('button[type="submit"]', form).textContent = 'Save changes';
    $('#inventory-editor').showModal();
    form.elements.namedItem('name').focus();
    return;
  }
  if (action === 'remove' && !await confirmAction(`Remove ${item.name} from active inventory? Historical records will remain. You can restore the item here.`, 'Remove item')) return;
  await saveInventoryChange({ action, id: item.id });
});
document.addEventListener('keydown', event => {
  if (event.target.matches?.('input[type="number"]') && ['ArrowUp', 'ArrowDown'].includes(event.key)) event.preventDefault();
  if (event.key === 'Escape' && $('#reports-export-menu').open) { $('#reports-export-menu').open = false; $('#reports-export-menu summary').focus(); }
});
window.addEventListener('storage', updateSyncStatus);
window.addEventListener('online', checkConnection);
window.addEventListener('offline', checkConnection);
window.setInterval(checkConnection, 30000);
window.setInterval(() => {
  if (state.task === 'overview' && state.user && oversightRoles.includes(state.user.role)) loadKitchenMovementWidgets();
}, 30000);
window.addEventListener('focus', () => {
  if (['overview', 'reports'].includes(state.task) && state.user && oversightRoles.includes(state.user.role)) loadKitchenMovementWidgets();
});
window.setInterval(refreshDishStatusDate, 1000);
window.addEventListener('focus', refreshDishStatusDate);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshDishStatusDate(); });
let installPrompt;
window.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); installPrompt = event; $('#install-button').classList.remove('hidden'); });
$('#install-button').addEventListener('click', async () => { if (installPrompt) { await installPrompt.prompt(); installPrompt = null; $('#install-button').classList.add('hidden'); } });
const reportTables = createReportTables({ $, escapeHTML });
const reportCharts = createReportCharts({ $, $$, escapeHTML, kg });
const itemCostChart = createItemCostChart({ api, state, $, $$, escapeHTML });
const exportUI = createExportUI({ api, state, $, escapeHTML, today: cebuDishDate });
const takeout = createTakeoutUI({ api, state, $, $$, escapeHTML, requestMoney, confirmAction, refreshStock, id });
const deliveryOrders = createDeliveryOrders({api,state,$,$$,escapeHTML,renderDeliveryRows,deliveryRows,saveDraft,updateSummary,confirmAction,feedback,store,key});
const tableBookings = createTableBookings({root:$('#table-bookings-root'),request:api,staff:true,active:()=>state.task==='bookings'&&['WAITER','MANAGER','OWNER'].includes(state.user?.role)});
const bookingPaymentReview=createBookingPaymentReview({root:$('#booking-payment-review'),api,state,escapeHTML,feedback,confirmAction});
const bookingSchedule=createBookingSchedule({root:$('#booking-schedule-root'),api,state});
const kitchenSupplies = createKitchenSuppliesUI({ api, state, $, $$, escapeHTML, id });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
start();
