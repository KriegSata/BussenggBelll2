function createProcurementUI({api,state,$,$$,escapeHTML:esc,feedback,postAction,id,today}) {
  let rows=[],loadId=0,invoiceLoad=0;
  const dialog=$('#invoice-dialog'),form=$('#invoice-form');
  const invoiceLines=()=>$$('#invoice-item-lines [data-invoice-stock]').map(row=>({
    stockItemId:Number(row.dataset.invoiceStock),quantity:Number($('[data-invoice-quantity]',row).value),unitPrice:Number($('[data-invoice-unit-price]',row).value)
  }));
  function updateInvoiceTotal() {
    let cents=0;
    $$('#invoice-item-lines [data-invoice-stock]').forEach(row=>{
      const quantity=Number($('[data-invoice-quantity]',row).value),price=$('[data-invoice-unit-price]',row);
      price.required=quantity>0;price.disabled=quantity===0;
      const line=Math.round(quantity*Number(price.value)*100);
      $('[data-invoice-line-total]',row).textContent='₱'+(line/100).toFixed(2);cents+=line;
    });
    $('#invoice-total').value=((cents+Math.round(Number($('#invoice-adjustment').value||0)*100))/100).toFixed(2);
  }
  $('#invoice-item-lines').addEventListener('input',updateInvoiceTotal);
  $('#invoice-adjustment').addEventListener('input',updateInvoiceTotal);
  dialog.addEventListener('close',()=>{invoiceLoad++;});
  async function load() {
    const actor=state.user.id,token=++loadId;
    const result=await api('/api/payment-obligations');
    if (actor!==state.user.id||token!==loadId) return;
    rows=result.obligations;
    $('#purchase-obligations').innerHTML=rows.length?'<table><thead><tr><th>Purchase / Items</th><th>Company</th><th>Outstanding</th><th>Deadline</th><th>Invoice / Purchase order</th><th>Actions</th></tr></thead><tbody>'+rows.map(row=>{
      const outstanding=Math.max(0,Number(row.invoice_amount??row.total_estimate)-Number(row.released));
      const overdue=row.due_date&&row.due_date<today()&&(outstanding>0||!row.invoice_reference);
      return '<tr class="'+(overdue?'stock-low':'')+'"><td><strong>'+esc(row.reference)+'</strong><br><small>'+esc(row.items||'')+'</small></td><td>'+esc(row.company||'Company not assigned')+'</td><td>₱'+outstanding.toFixed(2)+'<br><small>Released: ₱'+Number(row.released).toFixed(2)+'</small></td><td>'+esc(row.due_date||'Deadline not set')+(overdue?'<br><strong>Overdue</strong>':'')+'</td><td>'+esc(row.invoice_reference||'Invoice pending')+'<br><small>'+esc(row.hermes_status==='AWAITING_CONNECTOR'?'Awaiting Hermes connection':row.hermes_status||'Manual purchase')+'</small></td><td>'+(state.user.role==='ACCOUNTANT'?'<button type="button" class="secondary" data-record-invoice="'+row.id+'">'+(row.invoice_reference?'Update invoice':'Record invoice')+'</button>':'')+(row.invoice_reference?'<button type="button" class="secondary" data-view-invoice="'+row.id+'">View invoice</button>':'')+'</td></tr>';
    }).join('')+'</tbody></table>':'<p class="muted">No approved purchases yet.</p>';
    $$('[data-record-invoice]').forEach(button=>button.addEventListener('click',async()=>{
      if(state.busy)return;
      const token=++invoiceLoad,actor=state.user.id;
      form.reset();form.dataset.purchaseId=button.dataset.recordInvoice;
      const row=rows.find(row=>row.id===Number(button.dataset.recordInvoice));
      $('#invoice-title').textContent='Invoice · '+row.reference;
      $('#invoice-number').value=row.invoice_reference||'';
      $('#invoice-total').value=row.invoice_amount??row.total_estimate;
      $('#invoice-due').value=row.due_date||today();
      $('#invoice-error').textContent='';$('#invoice-save').disabled=true;$('#invoice-item-lines').textContent='Loading purchase items…';dialog.showModal();
      try {
        const result=await api('/api/purchases/'+row.id+'/invoice?metadata=1');
        if(token!==invoiceLoad||actor!==state.user.id||!dialog.open)return;
        $('#invoice-date').value=result.invoice?.invoice_date||today();
        $('#invoice-time').value=result.invoice?.invoice_time||'';
        $('#invoice-adjustment').value=result.invoice?.adjustment||0;
        $('#invoice-item-lines').innerHTML='<table><thead><tr><th>Item</th><th>Invoice quantity</th><th>Actual unit price (₱)</th><th>Line total</th></tr></thead><tbody>'+result.items.map(item=>'<tr data-invoice-stock="'+item.stockItemId+'"><td>'+esc(item.name)+'<br><small>'+esc(item.unit)+'</small></td><td><input type="number" data-invoice-quantity aria-label="Invoice quantity for '+esc(item.name)+'" min="0" max="'+Number(item.orderedQuantity)+'" step="0.0001" required value="'+Number(item.quantity??item.orderedQuantity)+'"></td><td><input type="number" data-invoice-unit-price aria-label="Actual invoice unit price for '+esc(item.name)+'" min="0" max="10000000000" step="0.01" required value="'+(item.actualUnitPrice??'')+'"></td><td data-invoice-line-total></td></tr>').join('')+'</tbody></table>';
        updateInvoiceTotal();$('#invoice-save').disabled=false;
      }catch(error){if(token===invoiceLoad)$('#invoice-error').textContent=error.message;}
    }));
    $$('[data-view-invoice]').forEach(button=>button.addEventListener('click',async()=>{
      try {
        const actor=state.user.id,{invoice}=await api('/api/purchases/'+button.dataset.viewInvoice+'/invoice');
        if(!invoice||actor!==state.user.id)return;
        const mime=invoice.file.match(/^data:([^;]+);base64,/)[1],bytes=atob(invoice.file.split(',')[1]);
        const blob=new Blob([Uint8Array.from(bytes,char=>char.charCodeAt(0))],{type:mime});
        const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=invoice.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      }catch(error){feedback(error.message,true);}
    }));
  }
  $('#invoice-close').addEventListener('click',()=>{if(!state.busy)dialog.close();});
  dialog.addEventListener('cancel',event=>{if(state.busy)event.preventDefault();});
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(state.busy)return;
    const file=$('#invoice-file').files[0];
    if(!file||file.size>1024*1024){$('#invoice-error').textContent='Attach an invoice file up to 1 MB.';return;}
    state.busy=true;$('#station-select').disabled=true;$('#invoice-save').disabled=true;
    try {
      const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Could not read the invoice.'));reader.readAsDataURL(file);});
      const body={invoiceReference:$('#invoice-number').value.trim(),invoiceAmount:Number($('#invoice-total').value),dueDate:$('#invoice-due').value,invoiceDate:$('#invoice-date').value,invoiceTime:$('#invoice-time').value,adjustment:Number($('#invoice-adjustment').value||0),items:invoiceLines().filter(line=>line.quantity>0),invoiceFilename:file.name,invoiceFile:data};
      await postAction('/api/purchases/'+form.dataset.purchaseId+'/invoice',id(),body);
      dialog.close();feedback('Invoice and payment deadline recorded.');await load();
    }catch(error){$('#invoice-error').textContent=error.message;}
    finally {state.busy=false;$('#station-select').disabled=false;$('#invoice-save').disabled=false;}
  });
  $('#refresh-obligations').addEventListener('click',()=>load().catch(error=>feedback(error.message,true)));
  return {load};
}
