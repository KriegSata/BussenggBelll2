function createKitchenSuppliesUI({ api, state, $, $$, escapeHTML: esc, id }) {
  const actionNames = { RECEIVE: 'Restocked', ISSUE: 'Pulled Out', RETURN: 'Returned', USE: 'Used', WASTE: 'Waste / damaged' };
  let items = [], movements = [], available = false, attempt = null, request = 0;
  const quantity = value => Number(value || 0).toLocaleString('en-PH', { maximumFractionDigits: 3 });
  const message = (selector, value) => { $(selector).textContent = value; };

  function render() {
    $('#kitchen-supply-history').innerHTML = movements.length
      ? `<table><thead><tr><th>Time</th><th>Action</th><th>Items</th><th>Staff Name</th></tr></thead><tbody>${movements.map(move => `<tr><td>${esc(new Date(move.createdAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }))}</td><td>${esc(actionNames[move.action] || move.action)}</td><td>${(move.items || []).map(line => `${esc(line.name)} · ${quantity(line.quantity)} ${esc(line.unit)}`).join('<br>')}</td><td>${esc(move.actorName)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">No supply movements recorded yet.</p>';
    populateSupplyOptions(); updateSupplyUnit(); lock();
  }

  function populateSupplyOptions() {
    const select = $('#kitchen-supply-choice');
    const selected = select.value;
    select.innerHTML = '<option value="">Choose a supply</option>' + items
      .map(item => `<option value="${item.id}">${esc(item.name)} (Storeroom: ${quantity(item.storeroomOnHand)} · Kitchen: ${quantity(item.kitchenOnHand)} ${esc(item.unit)})</option>`).join('');
    if (items.some(item => String(item.id) === selected)) select.value = selected;
  }

  function updateActionFields() {
    const isManager = ['OWNER', 'MANAGER'].includes(state.user?.role);
    const restockOption = $('#kitchen-supply-restock-option');
    if (restockOption) restockOption.hidden = !isManager;
    const checked = $('input[name="action"]:checked', $('#kitchen-supply-cart-form'));
    if (!isManager && checked?.value === 'receive') {
      const pullOut = $('input[name="action"][value="pull_out"]', $('#kitchen-supply-cart-form'));
      if (pullOut) pullOut.checked = true;
    }
    const action = $('input[name="action"]:checked', $('#kitchen-supply-cart-form'))?.value || 'pull_out';
    const noteWrap = $('#kitchen-supply-note-wrap'), noteInput = $('#kitchen-supply-note');
    if (noteWrap && noteInput) {
      noteWrap.hidden = action !== 'receive';
      noteInput.required = action === 'receive';
    }
    $('#kitchen-supply-cart-title').textContent = action === 'receive' ? 'Restock Storeroom Supplies' : action === 'return' ? 'Log Supplies Put-Back' : 'Log Supplies Pull-Out';
  }

  function updateSupplyUnit() {
    const item = items.find(row => String(row.id) === $('#kitchen-supply-choice').value);
    const unit = item?.unit || '';
    $('#kitchen-supply-quantity-label').textContent = unit ? `Quantity (${unit})` : 'Quantity';
    $('#kitchen-supply-unit').textContent = unit || 'Unit';
  }

  function lock() {
    const disabled = state.busy || !available || Boolean(attempt);
    $$('#kitchen-supply-cart-form input, #kitchen-supply-cart-form select, #kitchen-supply-cart-form textarea, #kitchen-supply-cart-form button[type=submit]').forEach(control => { control.disabled = disabled; });
    $('#retry-kitchen-supply').hidden = !attempt;
    $('#retry-kitchen-supply').disabled = state.busy;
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
      $('#kitchen-supply-history').innerHTML = ''; lock();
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
    request++; items = []; movements = []; available = false; attempt = null;
    $('#kitchen-supply-cart-form').reset(); $('#kitchen-supply-cart-dialog').close();
    $('#kitchen-supply-history').innerHTML = '';
    message('#kitchen-supplies-status', ''); message('#kitchen-supply-movement-status', ''); lock();
  }

  $('#open-kitchen-supply-cart').addEventListener('click', () => { $('#kitchen-supply-cart-form').reset(); updateActionFields(); updateSupplyUnit(); $('#kitchen-supply-cart-dialog').showModal(); });
  $('#close-kitchen-supply-cart').addEventListener('click', () => $('#kitchen-supply-cart-dialog').close());
  $('#kitchen-supply-choice').addEventListener('change', updateSupplyUnit);
  $$('input[name="action"]', $('#kitchen-supply-cart-form')).forEach(radio => radio.addEventListener('change', updateActionFields));
  $('#kitchen-supply-cart-form').addEventListener('submit', event => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    const supplyId = Number(body.supply_id);
    const qty = Number(body.quantity);
    if (!supplyId || !Number.isFinite(qty) || qty <= 0) {
      message('#kitchen-supply-movement-status', 'Choose a supply and enter a positive quantity.'); return;
    }
    if (body.action === 'receive') {
      const note = String(body.note || '').trim();
      if (!note) { message('#kitchen-supply-movement-status', 'Enter a note for the storeroom restock.'); return; }
      post('/api/kitchen-supplies/manage', { action: 'RECEIVE', itemId: supplyId, quantity: qty, note }, '#kitchen-supply-movement-status', () => {
        $('#kitchen-supply-cart-form').reset(); updateActionFields(); updateSupplyUnit(); $('#kitchen-supply-cart-dialog').close();
      });
      return;
    }
    body.action = body.action === 'pull_out' ? 'pull_out' : 'return';
    body.supply_id = supplyId;
    body.note = String(body.note || '').trim();
    post('/api/kitchen-supplies/movement', body, '#kitchen-supply-movement-status', () => {
      $('#kitchen-supply-cart-form').reset(); updateActionFields(); updateSupplyUnit(); $('#kitchen-supply-cart-dialog').close();
    });
  });
  $('#retry-kitchen-supply').addEventListener('click', () => { if (attempt) post(attempt.path, attempt.body, attempt.statusSelector); });
  return { load, reset };
}
