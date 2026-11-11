function renderApprovalInbox({ list, entries, userId, state, $, $$, escapeHTML: esc, requestMoney, confirmAction, postAction, id, feedback, reload, store }) {
  const dialog = $('#approval-detail-dialog');
  if (dialog.open) dialog.close();
  const seenKey = `approval-seen:${userId}`;
  const savedSeen = store?.get(seenKey, []) || [];
  const seen = new Set(Array.isArray(savedSeen) ? savedSeen : []);
  const seenId = entry => `${entry.kind}:${entry.id ?? entry.reference}:${entry.status || entry.action}`;
  const own = entry => entry.kind !== 'requests' && entry.prepared_by === userId;
  const eligible = entry => entry.action === 'approve' && !own(entry);
  if (!entries.length) { list.replaceChildren(); return; }
  list.innerHTML = `<div class="approval-bulk"><label><input type="checkbox" data-select-all> Select all</label><span data-selection-count role="status" aria-live="polite">0 selected</span><button type="button" class="primary" data-bulk="approve" disabled>Approve selected</button><button type="button" class="secondary" data-bulk="decline" disabled>Decline selected</button></div>` + entries.map((entry, index) => {
    const items = Array.isArray(entry.items) ? entry.items : [];
    const amount = entry.kind === 'requests' ? entry.total_cost : entry.kind === 'purchases' ? entry.total_estimate : entry.amount;
    return `<article class="approval-row ${seen.has(seenId(entry)) ? 'approval-seen' : 'approval-unseen'}"><input type="checkbox" data-select="${index}" aria-label="Select ${esc(entry.reference)}" ${eligible(entry) ? '' : 'disabled'}><div class="approval-row-content"><button type="button" class="approval-open" data-approval-details="${index}" aria-haspopup="dialog"><span class="approval-subject"><strong>${esc(entry.label)}</strong><span class="approval-reference">${esc(entry.reference)}</span><span class="approval-preview muted">${esc(entry.requested_by_name || entry.prepared_by_name || '')}</span></span><span class="approval-amount">${amount == null ? '—' : requestMoney(amount)}</span><span class="approval-status">${own(entry) ? 'Another reviewer needed' : entry.action === 'reserve' ? 'Awaiting reservation' : 'Awaiting approval'}</span></button><div class="approval-detail" hidden><p>${esc(entry.detail)}</p>${entry.total_cost == null ? '' : '<p>Total: ' + requestMoney(entry.total_cost) + '</p>'}${entry.notes ? '<p>' + esc(entry.notes) + '</p>' : ''}${items.length ? '<div class="approval-items"><table><thead><tr><th>Item</th><th>Quantity</th><th>Unit price</th></tr></thead><tbody>' + items.map(item => '<tr><td>' + esc(item.description || item.name) + '</td><td>' + esc(item.quantity ?? item.kilos) + ' ' + esc(item.unit || 'kg') + '</td><td>' + (item.unitPrice == null ? '—' : requestMoney(item.unitPrice)) + '</td></tr>').join('') + '</tbody></table></div>' : ''}${own(entry) ? '<p class="muted">Another manager or owner must review this entry because you prepared it.</p>' : ''}<div class="actions"><button type="button" class="primary" data-entry="${index}" data-action="${entry.action}" ${own(entry) ? 'disabled' : ''}>${esc(entry.button)}</button>${entry.action === 'approve' ? `<button type="button" class="secondary" data-entry="${index}" data-action="decline" ${own(entry) ? 'disabled' : ''}>Decline</button>` : ''}</div></div></div></article>`;
  }).join('');
  $$('[data-approval-details]', list).forEach(trigger => trigger.addEventListener('click', () => {
    if (state.busy || state.user.id !== userId) return;
    const entry = entries[Number(trigger.dataset.approvalDetails)];
    const row = trigger.closest('.approval-row');
    const content = $('.approval-detail', row);
    $('#approval-detail-title').textContent = entry.label + ' · ' + entry.reference;
    $('#approval-detail-content').replaceChildren(content);
    content.hidden = false;
    dialog.onclose = () => {
      content.hidden = true;
      $('.approval-row-content', row).append(content);
      if (trigger.isConnected) trigger.focus();
    };
    $('#approval-detail-close').onclick = () => dialog.close();
    dialog.showModal();
    seen.add(seenId(entry));
    store?.set(seenKey, [...seen].slice(-1000));
    row.classList.remove('approval-unseen');
    row.classList.add('approval-seen');
  }));
  const checks = $$('[data-select]', list);
  const selected = () => checks.filter(check => check.checked && eligible(entries[Number(check.dataset.select)])).map(check => entries[Number(check.dataset.select)]);
  function update() {
    const count = selected().length, total = entries.filter(eligible).length, all = $('[data-select-all]', list);
    all.checked = total > 0 && count === total;
    all.indeterminate = count > 0 && count < total;
    all.disabled = state.busy || !total;
    $('[data-selection-count]', list).textContent = `${count} selected`;
    $$('[data-bulk]', list).forEach(button => { button.disabled = state.busy || !count; });
  }
  $('[data-select-all]', list).addEventListener('change', event => { checks.forEach(check => { if (eligible(entries[Number(check.dataset.select)])) check.checked = event.target.checked; }); update(); });
  checks.forEach(check => check.addEventListener('change', update));
  async function review(chosen, action) {
    if (state.busy || state.user.id !== userId || !chosen.length) return;
    if (dialog.open) dialog.close();
    state.busy = true;
    $('#station-select').disabled = true;
    $('#refresh-approvals').disabled = true;
    const verb = action === 'decline' ? 'Decline' : action === 'reserve' ? 'Reserve stock for' : 'Approve';
    const disabled = $$('button, input', list).map(control => [control, control.disabled]);
    let attempted = false, completed = 0;
    try {
      if (!await confirmAction(`${verb} ${chosen.length} item(s)? ${chosen.map(entry => entry.reference).join(', ')}`, verb)) return;
      attempted = true;
      disabled.forEach(([control]) => { control.disabled = true; });
      for (const entry of chosen) {
        entry.actionKeys ||= {};
        await postAction(`/api/${entry.kind}/${entry.id}/${action}`, entry.actionKeys[action] ||= id());
        completed++;
      }
      feedback(`${completed} item(s) ${action === 'decline' ? 'declined' : action === 'reserve' ? 'reserved' : 'approved'}.`);
    } catch (error) { feedback(`${completed} item(s) saved. ${error.message}`, true); }
    finally {
      state.busy = false;
      $('#station-select').disabled = false;
      $('#refresh-approvals').disabled = false;
      disabled.forEach(([control, wasDisabled]) => { control.disabled = wasDisabled; });
      if (attempted) {
        try { await reload(); } catch { feedback('Refresh approvals to see the latest status.', true); }
      }
    }
  }
  $$('[data-entry]', list).forEach(button => button.addEventListener('click', () => review([entries[Number(button.dataset.entry)]], button.dataset.action)));
  $$('[data-bulk]', list).forEach(button => button.addEventListener('click', () => review(selected(), button.dataset.bulk)));
  update();
}
