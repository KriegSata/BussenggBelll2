function renderApprovalInbox({ list, entries: allEntries, userId, state, $, $$, escapeHTML: esc, requestMoney, confirmAction, postAction, id, feedback, reload, store, page = state.approvalPage || 1 }) {
  if(state.approvalPageUser!==userId) page=1;
  state.approvalPageUser=userId;
  const totalPages=Math.max(1,Math.ceil(allEntries.length/8));
  page=Math.max(1,Math.min(totalPages,Number(page)||1));
  state.approvalPage=page;
  const entries=allEntries.slice((page-1)*8,page*8);
  const dialog = $('#approval-detail-dialog');
  if (dialog.open) dialog.close();
  const seenKey = `approval-seen:${userId}`;
  const savedSeen = store?.get(seenKey, []) || [];
  const seen = new Set(Array.isArray(savedSeen) ? savedSeen : []);
  const seenId = entry => `${entry.kind}:${entry.id ?? entry.reference}:${entry.status || entry.action}`;
  const own = entry => entry.kind !== 'requests' && entry.prepared_by === userId;
  const blocked = entry => own(entry) || (entry.reviewRole && entry.reviewRole !== state.user.role);
  const eligible = entry => entry.action === 'approve' && !blocked(entry);
  if (!entries.length) { list.replaceChildren(); return; }
  list.innerHTML = `<div class="approval-bulk"><label><input type="checkbox" data-select-all> Select all</label><span data-selection-count role="status" aria-live="polite">0 selected</span><button type="button" class="primary" data-bulk="approve" disabled>Approve selected</button><button type="button" class="secondary" data-bulk="decline" disabled>Decline selected</button></div>` + entries.map((entry, index) => {
    const items = Array.isArray(entry.items) ? entry.items : [];
    const basis=entry.forecast_basis;
    const replenishmentInfo=basis ? '<div class="replenishment-basis"><p>Two-week buffer from '+esc(basis.days)+' days of raw-stock usage.</p><dl><dt>Average daily usage</dt><dd>'+Number(basis.averageDaily).toFixed(2)+'</dd><dt>14-day target</dt><dd>'+Number(basis.target).toFixed(2)+'</dd><dt>Available now</dt><dd>'+Number(basis.available).toFixed(2)+'</dd><dt>Already on order</dt><dd>'+Number(basis.onOrder).toFixed(2)+'</dd></dl><label>Quantity to approve<input type="number" min="0.01" max="1000000" step="0.01" data-replenishment="'+entry.id+'" value="'+Number(items[0]?.quantity||basis.suggested)+'"></label><label>Buying company<select data-replenishment-company="'+entry.id+'"><option value="">Assign later</option>'+((state.bootstrap?.suppliers||[]).map(company=>'<option value="'+company.id+'">'+esc(company.name)+'</option>').join(''))+'</select></label><p class="muted">Approval creates a purchase order. Hermes delivery is not connected yet.</p></div>' : '';
    const amount = entry.kind === 'requests' ? entry.total_cost : entry.kind === 'purchases' ? entry.total_estimate : entry.amount;
    return `<article class="approval-row ${seen.has(seenId(entry)) ? 'approval-seen' : 'approval-unseen'}"><input type="checkbox" data-select="${index}" aria-label="Select ${esc(entry.reference)}" ${eligible(entry) ? '' : 'disabled'}><div class="approval-row-content"><button type="button" class="approval-open" data-approval-details="${index}" aria-haspopup="dialog"><span class="approval-subject"><strong>${esc(entry.label)}</strong><span class="approval-reference">${esc(entry.reference)}</span><span class="approval-preview muted">${esc(entry.requested_by_name || entry.prepared_by_name || '')}</span></span><span class="approval-amount">${amount == null ? '—' : requestMoney(amount)}</span><span class="approval-status">${blocked(entry) ? (entry.reviewRole ? 'Owner review required' : 'Another reviewer needed') : entry.action === 'reserve' ? 'Awaiting reservation' : 'Awaiting approval'}</span></button><div class="approval-detail" hidden>${replenishmentInfo}<p>${esc(entry.detail)}</p>${entry.total_cost == null ? '' : '<p>Total: ' + requestMoney(entry.total_cost) + '</p>'}${entry.notes ? '<p>' + esc(entry.notes) + '</p>' : ''}${items.length ? '<div class="approval-items"><table><thead><tr><th>Item</th><th>Quantity</th><th>Unit price</th></tr></thead><tbody>' + items.map(item => '<tr><td>' + esc(item.description || item.name) + '</td><td>' + esc(item.quantity ?? item.kilos) + ' ' + esc(item.unit || 'kg') + '</td><td>' + (item.unitPrice == null ? '—' : requestMoney(item.unitPrice)) + '</td></tr>').join('') + '</tbody></table></div>' : ''}${blocked(entry) ? '<p class="muted">Another manager or owner must review this entry because you prepared it.</p>' : ''}<div class="actions"><button type="button" class="primary" data-entry="${index}" data-action="${entry.action}" ${blocked(entry) ? 'disabled' : ''}>${esc(entry.button)}</button>${entry.action === 'approve' ? `<button type="button" class="secondary" data-entry="${index}" data-action="decline" ${blocked(entry) ? 'disabled' : ''}>Decline</button>` : ''}</div></div></div></article>`;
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
    if (chosen.some(blocked)) return;
    for (const entry of chosen) { if (entry.replenishment_stock_item_id) { const input=$('[data-replenishment="'+entry.id+'"]'); if (input) entry.approvedQuantity=Number(input.value); const company=$('[data-replenishment-company="'+entry.id+'"]'); if(company) entry.supplierId=company.value; } }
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
        const url=`/api/${entry.kind}/${entry.id}/${action}`, actionKey=entry.actionKeys[action] ||= id();
        if(entry.replenishment_stock_item_id && action==='approve') await postAction(url,actionKey,{quantity:entry.approvedQuantity ?? entry.items?.[0]?.quantity ?? entry.forecast_basis.suggested,supplierId:entry.supplierId||null});
        else await postAction(url,actionKey);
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
  const pages=[...new Set([1,page-1,page,page+1,totalPages])].filter(number=>number>=1&&number<=totalPages).sort((a,b)=>a-b);
  let previous=0;
  const numbered=pages.map(number=>{
    const gap=previous&&number-previous>1?'<span class="activity-page-gap" aria-hidden="true">…</span>':'';
    previous=number;
    return gap+'<button type="button" class="secondary" data-approval-page="'+number+'" aria-label="Page '+number+'"'+(number===page?' aria-current="page"':'')+'>'+number+'</button>';
  }).join('');
  list.insertAdjacentHTML('beforeend','<div class="activity-pagination"><span class="activity-page-range">'+((page-1)*8+1)+'–'+Math.min(page*8,allEntries.length)+' of '+allEntries.length+'</span><nav aria-label="Approvals pages"><button type="button" class="secondary" data-approval-page="'+(page-1)+'" '+(page===1?'disabled':'')+'>Previous</button>'+numbered+'<button type="button" class="secondary" data-approval-page="'+(page+1)+'" '+(page===totalPages?'disabled':'')+'>Next</button></nav></div>');
  $$('[data-approval-page]',list).forEach(button=>button.addEventListener('click',()=>{
    if(state.busy||button.disabled)return;
    const status=$('#approvals-status');
    if(status)list.before(status);
    renderApprovalInbox({list,entries:allEntries,userId,state,$,$$,escapeHTML:esc,requestMoney,confirmAction,postAction,id,feedback,reload,store,page:Number(button.dataset.approvalPage)});
    if(status)$('[data-selection-count]',list)?.after(status);
    $('#approvals-list [aria-current="page"]')?.focus();
  }));
  update();
}
