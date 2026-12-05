function createDeliveryOrders({api,state,$,$$,escapeHTML:esc,renderDeliveryRows,deliveryRows,saveDraft,updateSummary,confirmAction,feedback,store,key}) {
  let orders=[], selected=new Set(), queue=[], loadNumber=0;
  const locked=()=>state.busy || Boolean(store.get(key('pending','delivery')));
  const dialog=$('#delivery-receive-dialog');
  $('#delivery-receive-close').addEventListener('click',()=>{if(!state.busy)dialog.close();});
  dialog.addEventListener('cancel',event=>{if(state.busy)event.preventDefault();});
  function render() {
    $('#delivery-order-table').innerHTML=orders.length ? '<table><thead><tr><th><input type="checkbox" id="delivery-order-all" aria-label="Select all pending orders" '+(selected.size===orders.length?'checked':'')+'></th><th>Approved request / order</th><th>Supplier</th><th>Items remaining</th><th>Approved</th></tr></thead><tbody>'+orders.map(order=>'<tr data-delivery-order-row="'+order.id+'"><td><input type="checkbox" data-delivery-order-select="'+order.id+'" aria-label="Select '+esc(order.reference)+'" '+(selected.has(order.id)?'checked':'')+'></td><td><button type="button" class="delivery-order-link" data-delivery-order-open="'+order.id+'">'+esc(order.requestReference || order.reference)+'</button>'+(order.requestReference?'<small>'+esc(order.reference)+'</small>':'')+'</td><td>'+esc(order.supplierName || 'Unassigned')+'</td><td>'+order.items.map(item=>esc(item.name)+' · '+esc(Number(item.remaining).toLocaleString()+' '+item.unit)).join('<br>')+'</td><td>'+esc(order.approvedAt?new Date(order.approvedAt).toLocaleDateString('en-PH'):'Not recorded')+'</td></tr>').join('')+'</tbody></table>' : '<p class="muted">No approved orders awaiting delivery.</p>';
    $('#delivery-order-selected').textContent=selected.size+' selected';
    $('#receive-selected-orders').disabled=selected.size===0;
    const all=$('#delivery-order-all');
    if(all) all.indeterminate=selected.size>0&&selected.size<orders.length;
  }
  async function load() {
    const userId=state.user.id, load=++loadNumber;
    $('#delivery-order-status').textContent='Loading approved orders…';
    try {
      const result=await api('/api/deliveries/pending-orders');
      if(load!==loadNumber||state.user.id!==userId) return;
      const grouped=new Map();
      for(const item of result.items) {
        const pid=Number(item.purchaseId);
        if(!grouped.has(pid)) grouped.set(pid,{...item,id:pid,items:[]});
        grouped.get(pid).items.push(item);
      }
      orders=[...grouped.values()];
      selected=new Set([...selected].map(Number).filter(id=>grouped.has(id)));
      $('#delivery-order-status').textContent=orders.length+' order'+(orders.length===1?'':'s')+' awaiting delivery';
      const current=orders.find(order=>order.id===Number($('#delivery-purchase-id').value));
      $('#delivery-order-current').textContent=current?'Receiving '+current.reference:'';
      render();
    } catch(error) {
      if(load!==loadNumber||state.user.id!==userId) return;
      orders=[];selected.clear();render();
      $('#delivery-order-status').textContent='Could not load approved orders. Refresh to retry.';
      throw error;
    }
  }
  function populate(order) {
    $('#delivery-purchase-id').value=order.id;
    $('#supplier-name').value=order.supplierName || '';
    $('#delivery-order-current').textContent='Receiving '+order.reference;
    renderDeliveryRows(order.items.map(item=>({name:item.name,category:item.category,kilos:Number(item.remaining)})));
    saveDraft($('#delivery-form'),'delivery');updateSummary('delivery');
    if(!dialog.open) dialog.showModal();
  }
  async function receive(ids) {
    if(locked()) return;
    const userId=state.user.id;
    if(deliveryRows().some(row=>row.name.trim() || Number(row.kilos)>0) && !await confirmAction('Replace the current delivery entry with the selected order?','Load order')) return;
    if(state.user.id!==userId || locked()) return;
    await load();
    if(state.user.id!==userId || locked()) return;
    const normalizedIds=ids.map(Number);
    queue=normalizedIds.filter(id=>orders.some(order=>order.id===id));
    const nextId=queue.shift();
    const next=orders.find(order=>order.id===nextId);
    if(next) populate(next); else feedback('The selected orders have already been received.');
  }
  $('#receive-selected-orders').addEventListener('click',()=>receive([...selected]).catch(error=>feedback(error.message,true)));
  $('#refresh-delivery-orders').addEventListener('click',()=>{if(!locked())load().catch(error=>feedback(error.message,true));});
  $('#delivery-order-table').addEventListener('change',event=>{
    if(locked()) return;
    if(event.target.id==='delivery-order-all') selected=new Set(event.target.checked?orders.map(order=>order.id):[]);
    else if(event.target.dataset.deliveryOrderSelect) {
      const id=Number(event.target.dataset.deliveryOrderSelect);
      event.target.checked?selected.add(id):selected.delete(id);
    } else return;
    render();
  });
  $('#delivery-order-table').addEventListener('click',event=>{
    if(locked()) return;
    const open=event.target.closest('[data-delivery-order-open]');
    if(open) { receive([Number(open.dataset.deliveryOrderOpen)]).catch(error=>feedback(error.message,true));return; }
    if(event.target.closest('input,button,a,label')) return;
    const row=event.target.closest('[data-delivery-order-row]');
    if(row) {const id=Number(row.dataset.deliveryOrderRow);selected.has(id)?selected.delete(id):selected.add(id);render();}
  });
  return {
    load,
    reset(){loadNumber++;orders=[];selected.clear();queue=[];render();$('#delivery-order-current').textContent='';if(dialog.open)dialog.close();},
    async saved(id){selected.delete(id);await load();const next=queue.map(id=>orders.find(order=>order.id===id)).find(Boolean);if(next){queue=queue.filter(id=>id!==next.id);populate(next);}else if(dialog.open)dialog.close();}
  };
}
if(typeof module!=='undefined') module.exports={createDeliveryOrders};
