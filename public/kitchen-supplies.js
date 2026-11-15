function createKitchenSuppliesUI({ api, state, $, $$, escapeHTML: esc, refreshStock, id }) {
  const categoryNames = { CLEANING: 'Cleaning', PACKAGING: 'Packaging', FUEL: 'Fuel', OTHER: 'Other / confirm' };
  const actionNames = { RECEIVE: 'Restocked', ISSUE: 'Pulled Out', RETURN: 'Returned', USE: 'Used', WASTE: 'Waste / damaged' };
  let items = [], movements = [], available = false, attempt = null, request = 0;
  const cart = new Map();
  const quantity = value => Number(value || 0).toLocaleString('en-PH', { maximumFractionDigits: 3 });
  const price = value => `PHP ${Number(value || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const message = (selector, value) => { $(selector).textContent = value; };

  function renderFoodStock() {
    const stock = state.bootstrap?.items || [];
    $('#kitchen-food-stock-table').innerHTML = stock.length
      ? `<table><thead><tr><th>Item</th><th>Bucket</th><th>On hand</th><th>Reserved</th><th>Available</th><th>Freezer</th></tr></thead><tbody>${stock.map(item => {
        const low = Number(item.onHand) - Number(item.reserved) <= Number(item.reorderPoint);
        return `<tr class="${low ? 'stock-low' : ''}"><td><strong>${esc(item.name)}</strong></td><td>${esc(item.category)}</td><td>${quantity(item.onHand)} ${esc(item.unit)}</td><td>${quantity(item.reserved)} ${esc(item.unit)}</td><td>${quantity(Number(item.onHand) - Number(item.reserved))} ${esc(item.unit)}</td><td>${quantity(item.freezer)} ${esc(item.unit)}</td></tr>`;
      }).join('')}</tbody></table>` : '<p class="muted">No tracked food stock is available.</p>';
  }

  function render() {
    $('#kitchen-supplies-table').innerHTML = items.length
      ? `<table><thead><tr><th>Supply</th><th>Type</th><th>Storeroom</th><th>In kitchen</th><th>Price / unit</th><th>Reorder point</th><th>Status</th></tr></thead><tbody>${items.map(item => {
        const low = Number(item.reorderPoint) > 0 && Number(item.storeroomOnHand) <= Number(item.reorderPoint);
        return `<tr class="${low ? 'stock-low' : ''}"><td><strong>${esc(item.name)}</strong></td><td>${esc(categoryNames[item.category] || item.category)}</td><td>${quantity(item.storeroomOnHand)} ${esc(item.unit)}</td><td>${quantity(item.kitchenOnHand)} ${esc(item.unit)}</td><td>${price(item.usualPrice)} / ${esc(item.unit)}</td><td>${quantity(item.reorderPoint)} ${esc(item.unit)}</td><td>${low ? 'Reorder soon' : 'OK'}</td></tr>`;
      }).join('')}</tbody></table>` : '<p class="muted">No kitchen supplies yet. Owner or Manager can add supplies below.</p>';
    $('#kitchen-supply-history').innerHTML = movements.length
      ? `<table><thead><tr><th>Time</th><th>Action</th><th>Items</th><th>Note / Reason</th><th>Staff Name</th></tr></thead><tbody>${movements.map(move => `<tr><td>${esc(new Date(move.createdAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }))}</td><td>${esc(actionNames[move.action] || move.action)}</td><td>${(move.items || []).map(line => `${esc(line.name)} · ${quantity(line.quantity)} ${esc(line.unit)}`).join('<br>')}</td><td>${esc(move.note || '—')}</td><td>${esc(move.actorName)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">No supply movements recorded yet.</p>';
    renderFoodStock(); renderSearch(); renderCart(); lock();
  }

  function renderSearch() {
    const query = $('#kitchen-supply-search').value.trim().toLocaleLowerCase();
    const matches = items.filter(item => !query || item.name.toLocaleLowerCase().includes(query) || item.category.toLocaleLowerCase().includes(query)).slice(0, 30);
    $('#kitchen-supply-search-results').innerHTML = matches.length
      ? `<table><thead><tr><th>Supply</th><th>Category</th><th>Storeroom</th><th>In kitchen</th><th></th></tr></thead><tbody>${matches.map(item => `<tr><td><strong>${esc(item.name)}</strong><br><span class="muted">${price(item.usualPrice)} / ${esc(item.unit)}</span></td><td>${esc(categoryNames[item.category] || item.category)}</td><td>${quantity(item.storeroomOnHand)} ${esc(item.unit)}</td><td>${quantity(item.kitchenOnHand)} ${esc(item.unit)}</td><td><button type="button" class="secondary" data-add-supply="${item.id}" ${cart.has(item.id) ? 'disabled' : ''}>Add</button></td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">No matching supplies found. Only items in the supplies catalog appear here.</p>';
  }

  function renderCart() {
    const action = $('#kitchen-supply-cart-action').value;
    const rows = [...cart.entries()].map(([itemId, amount]) => {
      const item = items.find(row => row.id === itemId);
      const availableQuantity = action === 'ISSUE' || action === 'RECEIVE' ? item?.storeroomOnHand : item?.kitchenOnHand;
      return item ? `<tr><td><strong>${esc(item.name)}</strong><br><span class="muted">${action === 'RECEIVE' ? 'Current storeroom' : 'Available'}: ${quantity(availableQuantity)} ${esc(item.unit)}</span></td><td><label class="visually-hidden" for="supply-quantity-${item.id}">Quantity for ${esc(item.name)}</label><input id="supply-quantity-${item.id}" type="number" min="0.001" max="1000000" step="0.001" inputmode="decimal" value="${esc(amount)}" data-supply-quantity="${item.id}" required></td><td>${esc(item.unit)}</td><td><button type="button" class="secondary" data-remove-supply="${item.id}">Remove</button></td></tr>` : '';
    });
    $('#kitchen-supply-cart-items').innerHTML = rows.length
      ? `<table><thead><tr><th>Item</th><th>Quantity</th><th>Unit</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table>`
      : '<p class="muted">Search and add supplies to begin.</p>';
  }

  function lock() {
    const disabled = state.busy || !available || Boolean(attempt);
    $$('#kitchen-supply-cart-form input, #kitchen-supply-cart-form select, #kitchen-supply-cart-form textarea, #kitchen-supply-cart-form button[type=submit], #kitchen-supply-add-form input, #kitchen-supply-add-form select, #kitchen-supply-add-form button[type=submit]').forEach(control => { control.disabled = disabled; });
    $('#kitchen-supply-add-form').hidden = !['OWNER', 'MANAGER'].includes(state.user?.role);
    $('#kitchen-supply-cart-action option[data-manager-only]').hidden = !['OWNER', 'MANAGER'].includes(state.user?.role);
    $('#retry-kitchen-supply').hidden = !attempt;
    $('#retry-kitchen-supply').disabled = state.busy;
    $('#refresh-kitchen-stock').disabled = state.busy;
    $('#open-kitchen-supply-cart').disabled = state.busy || !available;
  }

  async function load({ quiet = false } = {}) {
    if (!state.user) return;
    const userId = state.user.id, current = ++request;
    if (!quiet) message('#kitchen-supplies-status', 'Loading kitchen supplies…');
    try {
      const result = await api('/api/kitchen-supplies');
      if (current !== request || userId !== state.user.id) return;
      items = result.items; movements = result.movements; available = true; render();
      if (!quiet) message('#kitchen-supplies-status', '');
    } catch (error) {
      if (current !== request || userId !== state.user.id) return;
      available = false; items = []; movements = [];
      $('#kitchen-supplies-table').innerHTML = ''; $('#kitchen-supply-history').innerHTML = ''; lock();
      message('#kitchen-supplies-status', `Kitchen supplies could not load. Refresh to retry. ${error.message}`);
    }
  }

  async function post(path, body, statusSelector, onSuccess) {
    if (state.busy || !available) return;
    if (attempt && (attempt.path !== path || JSON.stringify(attempt.body) !== JSON.stringify(body))) {
      message(statusSelector, 'Retry the previous change before making another one.'); return;
    }
    attempt ||= { path, body, key: id(), statusSelector, onSuccess };
    state.busy = true; $('#station-select').disabled = true; lock();
    try {
      await api(attempt.path, { method: 'POST', headers: { 'idempotency-key': attempt.key }, body: JSON.stringify(attempt.body) });
      const savedAttempt = attempt; attempt = null; (savedAttempt.onSuccess || onSuccess)?.(); await load();
      message(statusSelector, available ? 'Saved. Balances and activity are up to date.' : 'Saved, but refresh to confirm the latest balances.');
    } catch (error) {
      if (!error.uncertain) attempt = null;
      message(statusSelector, error.uncertain ? 'Connection interrupted. Retry this same change to confirm it safely.' : error.message);
    } finally { state.busy = false; $('#station-select').disabled = false; lock(); }
  }

  function reset() {
    request++; items = []; movements = []; available = false; attempt = null; cart.clear();
    $('#kitchen-supply-cart-form').reset(); $('#kitchen-supply-add-form').reset(); $('#kitchen-supply-cart-dialog').close();
    $('#kitchen-supplies-table').innerHTML = ''; $('#kitchen-supply-history').innerHTML = ''; $('#kitchen-food-stock-table').innerHTML = '';
    message('#kitchen-supplies-status', ''); message('#kitchen-supply-movement-status', ''); message('#kitchen-supply-add-status', ''); lock();
  }

  $('#open-kitchen-supply-cart').addEventListener('click', () => { cart.clear(); $('#kitchen-supply-cart-form').reset(); renderSearch(); renderCart(); $('#kitchen-supply-cart-dialog').showModal(); });
  $('#close-kitchen-supply-cart').addEventListener('click', () => $('#kitchen-supply-cart-dialog').close());
  $('#kitchen-supply-search').addEventListener('input', renderSearch);
  $('#kitchen-supply-cart-action').addEventListener('change', renderCart);
  $('#kitchen-supply-search-results').addEventListener('click', event => {
    const button = event.target.closest('[data-add-supply]'); if (!button) return;
    const item = items.find(row => row.id === Number(button.dataset.addSupply));
    if (item && !cart.has(item.id)) cart.set(item.id, ''); renderSearch(); renderCart();
  });
  $('#kitchen-supply-cart-items').addEventListener('input', event => {
    const input = event.target.closest('[data-supply-quantity]'); if (input) cart.set(Number(input.dataset.supplyQuantity), input.value);
  });
  $('#kitchen-supply-cart-items').addEventListener('click', event => {
    const button = event.target.closest('[data-remove-supply]'); if (button) { cart.delete(Number(button.dataset.removeSupply)); renderSearch(); renderCart(); }
  });
  $('#kitchen-supply-cart-form').addEventListener('submit', event => {
    event.preventDefault();
    const body = { action: $('#kitchen-supply-cart-action').value, note: $('#kitchen-supply-cart-note').value,
      items: [...cart.entries()].map(([itemId, amount]) => ({ itemId, quantity: amount })) };
    if (!body.items.length || body.items.some(line => !line.quantity || !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0)) {
      message('#kitchen-supply-movement-status', 'Add at least one supply and enter a positive quantity for each item.'); return;
    }
    post('/api/kitchen-supplies/batch', body, '#kitchen-supply-movement-status', () => {
      cart.clear(); $('#kitchen-supply-cart-form').reset(); $('#kitchen-supply-cart-dialog').close();
    });
  });
  $('#kitchen-supply-add-form').addEventListener('submit', event => {
    event.preventDefault(); const body = Object.fromEntries(new FormData(event.currentTarget)); body.action = 'ADD';
    post('/api/kitchen-supplies/manage', body, '#kitchen-supply-add-status', () => event.currentTarget.reset());
  });
  $('#retry-kitchen-supply').addEventListener('click', () => { if (attempt) post(attempt.path, attempt.body, attempt.statusSelector); });
  $('#refresh-kitchen-stock').addEventListener('click', async () => {
    if (state.busy) return;
    try { await refreshStock(); await load(); }
    catch (error) { message('#kitchen-food-stock-status', `Food stock could not refresh. ${error.message}`); }
  });

  return { load, reset };
}
