function createItemCostChart({api,state,$,$$,escapeHTML:esc}) {
  const dialog=$('#item-cost-dialog'),plot=$('#item-cost-svg'),cache=new Map();
  let itemId,period='monthly',requestId=0,trigger,chart,chartPoints=[],hoverIndex=-1,chartDescription='';
  attachScaledChartPointer(plot,()=>chart);
  const money=value=>'₱'+Number(value).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
  const quantity=value=>Number(value).toLocaleString('en-PH',{maximumFractionDigits:3});
  const periodLabel=()=>({weekly:'Selected week',monthly:'Selected month',yearly:'Selected year'}[period]);
  const dateText=timestamp=>new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Manila',month:'short',day:'numeric',year:'numeric'}).format(new Date(timestamp));
  const pointDate=point=>dateText(point.timestamp??point.x)+(point.timeKnown?' · '+new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Manila',hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(point.timestamp??point.x)):' · Time not recorded');
  const calendarDate=date=>dateText(Date.parse(date+'T00:00:00+08:00'));
  function renderMetrics(data) {
    const metrics=data.metrics||{},purchase=metrics.purchaseCost||{},change=purchase.change;
    const direction=change==null||change===0?'':change>0?'increase':'decrease';
    const arrow=direction?'<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="'+(change>0?'M8 14V2M3 7l5-5 5 5':'M8 2v12M3 9l5 5 5-5')+'" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>':'';
    const trend=change==null?'No previous purchase':change===0?'No change':money(Math.abs(change))+' vs previous purchase';
    const weight=metrics.totalKilograms==null?quantity(metrics.totalQuantity||0)+' '+data.item.unit+' · Weight not recorded':quantity(metrics.totalKilograms)+' kg purchased';
    $('#item-cost-totals').innerHTML='<div class="item-cost-hero"><span>Purchase cost</span><strong>'+esc(purchase.price==null?'—':money(purchase.price))+'<small> / '+esc(data.item.unit)+'</small></strong><div class="item-cost-badge '+direction+'" aria-label="'+esc((direction==='increase'?'Increase: ':direction==='decrease'?'Decrease: ':'')+(purchase.price==null?'No price recorded':trend))+'">'+arrow+esc(purchase.price==null?'No price recorded':trend)+'</div><p>Latest invoice · '+esc(periodLabel())+'</p></div>'+
      '<div class="item-cost-side-cards"><div class="item-cost-side-card"><span>Total cost</span><strong>'+esc(money(metrics.totalCost||0))+'</strong><small>'+esc(weight)+' · '+esc(periodLabel())+'</small></div><div class="item-cost-side-card"><span>Total wastage</span><strong>'+esc(quantity(metrics.totalWastage||0)+' kg')+'</strong><small>'+esc(metrics.wastageScope||'Recorded for this item')+' · '+esc(periodLabel())+'</small></div></div>';
  }
  function clearChart(message='') {
    chart?.dispose();chart=null;chartPoints=[];hoverIndex=-1;
    plot.hidden=true;
    $('#item-cost-empty').textContent=message;$('#item-cost-empty').hidden=!message;
    $('#item-cost-announcement').textContent='';
  }
  function describeSvg() {
    const svg=plot.querySelector?.('svg');if(!svg||!chart)return;
    svg.setAttribute('role','img');svg.setAttribute('aria-label',chartDescription);
    svg.setAttribute('viewBox','0 0 '+chart.getWidth()+' '+chart.getHeight());
  }
  function draw(data) {
    clearChart();
    chartPoints=(data.priceHistory||[]).filter(point=>point.price!=null&&Number.isFinite(Number(point.price))).map(point=>({...point,x:Number(point.timestamp),y:Number(point.price)}));
    const last=chartPoints.at(-1),first=chartPoints[0],hasEstimate=chartPoints.some(point=>point.estimatedPrice!=null);
    $('#item-cost-estimate-legend').hidden=!hasEstimate;
    if(!chartPoints.length){
      $('#item-cost-empty').textContent='No price recorded for this period.';$('#item-cost-empty').hidden=false;
      $('#item-cost-announcement').textContent='No price recorded for this period.';
    }
    chartDescription=chartPoints.length?'Price per '+data.item.unit+' for '+data.item.name+': '+chartPoints.length+' invoices, from '+money(first.y)+' to '+money(last.y)+', '+calendarDate(data.start)+' to '+calendarDate(data.end)+'.'+(hasEstimate?' Dashed line shows the purchase estimate.':''):'No price recorded for '+data.item.name+' from '+calendarDate(data.start)+' to '+calendarDate(data.end)+'.';
    plot.hidden=false;
    chart=echarts.init(plot,null,{renderer:'svg',height:250});
    const values=chartPoints.flatMap(point=>point.estimatedPrice==null?[point.y]:[point.y,Number(point.estimatedPrice)]);
    const low=values.length?Math.min(...values):0,high=values.length?Math.max(...values):1;
    const span=high-low||high*.1||1,base=Math.pow(10,Math.floor(Math.log10(span/4)));
    const step=([1,2,5,10].find(value=>value*base>=span/4)||10)*base;
    const min=values.length?Math.max(0,Math.floor((low-span*.1)/step)*step):0;
    const max=values.length?Math.ceil((high+span*.2)/step)*step:1;
    const priceSeries={name:'Price per '+data.item.unit,type:'line',data:chartPoints.map(point=>[point.x,point.y]),
      showSymbol:true,symbol:'circle',symbolSize:10,connectNulls:false,
      lineStyle:{color:'#C2410C',width:3,cap:'round',join:'round'},itemStyle:{color:'#ffffff',borderColor:'#C2410C',borderWidth:3},
      areaStyle:{color:'#C2410C',opacity:0.1},emphasis:{scale:1.2,itemStyle:{color:'#ffffff',borderColor:'#C2410C',borderWidth:3}},
      markPoint:last?{silent:true,symbol:'circle',symbolSize:12,itemStyle:{color:'#C2410C',borderWidth:0},data:[{coord:[last.x,last.y],value:last.y}],
        label:{show:true,position:'top',distance:10,color:'#ffffff',fontSize:12,fontWeight:600,backgroundColor:'#0F2340',borderRadius:8,padding:[7,12],formatter:()=>money(last.y)}}:undefined};
    chart.setOption({animation:false,backgroundColor:'#F7F9FC',textStyle:{fontFamily:'inherit'},
      grid:{left:56,right:40,top:20,bottom:50},
      tooltip:{trigger:'axis',confine:true,backgroundColor:'#0F2340',borderWidth:0,borderRadius:8,padding:[8,12],textStyle:{color:'#fff',fontSize:12,fontWeight:600},
        axisPointer:{type:'line',snap:true,lineStyle:{color:'#526079',width:1}},
        formatter:entries=>{const entry=entries.find(row=>row.seriesIndex===0);const point=chartPoints[entry?.dataIndex];return point?esc(pointDate(point))+'<br>'+esc('Price per '+data.item.unit+': '+money(point.y)):'';}},
      xAxis:{type:'time',min:Date.parse(data.start+'T00:00:00+08:00'),max:Date.parse(data.end+'T23:59:59+08:00'),splitNumber:3,
        axisLine:{lineStyle:{color:'#D3DCE9'}},axisTick:{show:false},axisLabel:{color:'#526079',fontSize:12,hideOverlap:true,formatter:value=>new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Manila',month:'short',...(period==='yearly'?{year:'2-digit'}:{day:'numeric'})}).format(new Date(value))},splitLine:{show:false}},
      yAxis:{type:'value',position:'left',scale:true,splitNumber:4,min,max,
        axisLine:{show:false},axisTick:{show:false},axisLabel:{color:'#526079',fontSize:12,formatter:value=>'₱'+Number(value).toLocaleString('en-PH',{maximumFractionDigits:2})},
        splitLine:{show:true,lineStyle:{color:'#D3DCE9',width:1,type:[3,4]}}},
      series:hasEstimate?[priceSeries,{name:'Estimate',type:'line',data:chartPoints.map(point=>[point.x,point.estimatedPrice??null]),showSymbol:false,
        lineStyle:{color:'#526079',width:1.5,type:[6,4]},itemStyle:{color:'#526079'},silent:true}]:[priceSeries]
    });
    chart.on('updateAxisPointer',event=>{const entry=event.seriesDataIndices?.find(row=>row.seriesIndex===0);if(entry)hoverIndex=entry.dataIndex;});
    describeSvg();
  }
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{if(chart&&!plot.hidden){chart.resize({height:250});describeSvg();}}).observe(plot);
  plot.addEventListener('keydown',event=>{
    if(!chart||!chartPoints.length||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    hoverIndex=event.key==='Home'?0:event.key==='End'?chartPoints.length-1:Math.max(0,Math.min(chartPoints.length-1,hoverIndex+(event.key==='ArrowRight'?1:-1)));
    chart.dispatchAction({type:'showTip',seriesIndex:0,dataIndex:hoverIndex});
    $('#item-cost-announcement').textContent=pointDate(chartPoints[hoverIndex])+', '+money(chartPoints[hoverIndex].y);
  });
  function renderHistory(data) {
    const rows=data.priceHistory||[];
    $('#item-cost-history-count').textContent=rows.length+' '+(rows.length===1?'invoice':'invoices');
    $('#item-cost-data').innerHTML='<table><thead><tr><th scope="col">Date</th><th scope="col">Price per '+esc(data.item.unit)+'</th><th scope="col">Invoice</th></tr></thead><tbody>'+rows.slice().reverse().map(point=>'<tr><td>'+esc(pointDate(point))+'</td><td>'+esc(money(point.price))+'</td><td>'+(point.hasAttachment!==false&&Number.isSafeInteger(Number(point.purchase_request_id))&&Number(point.purchase_request_id)>0?'<button type="button" class="item-cost-invoice-link" data-item-invoice="'+Number(point.purchase_request_id)+'" aria-label="View invoice '+esc(point.reference)+'">'+esc(point.reference)+'</button>':esc(point.reference))+'</td></tr>').join('')+'</tbody></table>'+(rows.length?'':'<p class="item-cost-history-empty">No invoice prices recorded for this period.</p>');
  }
  $('#item-cost-data').addEventListener('click',async event=>{
    const button=event.target.closest('[data-item-invoice]');if(!button||button.disabled)return;
    const actor=state.user.id,token=requestId;button.disabled=true;
    const status=$('#item-cost-invoice-status');status.hidden=false;status.textContent='Opening invoice…';
    try {
      const {invoice}=await api('/api/purchases/'+button.dataset.itemInvoice+'/invoice');
      if(token!==requestId||actor!==state.user.id||!dialog.open)return;
      if(!invoice?.file)throw new Error('Invoice attachment unavailable.');
      const match=invoice.file.match(/^data:([^;]+);base64,(.+)$/);if(!match)throw new Error('Invoice attachment unavailable.');
      const blob=new Blob([Uint8Array.from(atob(match[2]),character=>character.charCodeAt(0))],{type:match[1]});
      const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=invoice.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      status.textContent='Invoice downloaded.';
    }catch(error){if(token===requestId&&actor===state.user.id)status.textContent=error.message;}
    finally {button.disabled=false;}
  });
  async function load() {
    const token=++requestId,actor=state.user.id,key=actor+':'+itemId+':'+period;
    $$('[data-item-cost-period]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.itemCostPeriod===period)));
    $('#item-cost-date-menu').hidePopover?.();
    const status=$('#item-cost-status');status.hidden=false;status.textContent='Loading item prices…';$('#item-cost-retry').hidden=true;
    $('#item-cost-invoice-status').hidden=true;
    clearChart('Loading item prices…');$('#item-cost-body').setAttribute('aria-busy','true');
    for(const selector of ['#item-cost-totals','#item-cost-data'])$(selector).replaceChildren();
    $('#item-cost-history-count').textContent='Loading…';
    try {
      const saved=cache.get(key),cached=saved&&Date.now()-saved.at<20000;
      const data=cached?saved.data:await api('/api/reports/item-costs/'+itemId+'?period='+period);
      if(token!==requestId||actor!==state.user.id||!dialog.open)return;
      if(!cached)cache.set(key,{at:Date.now(),data});
      $('#item-cost-title').textContent=data.item.name;
      const range=calendarDate(data.start)+' – '+calendarDate(data.end)+' · Manila';
      $('#item-cost-range-label').textContent=range;$('#item-cost-date-range').textContent=range;
      status.textContent=range;status.hidden=true;
      renderMetrics(data);draw(data);renderHistory(data);$('#item-cost-note').textContent=data.note;
    }catch(error) {
      if(token!==requestId||actor!==state.user.id||!dialog.open)return;
      status.hidden=false;status.textContent='Could not load item prices. '+error.message;$('#item-cost-retry').hidden=false;
      clearChart('Could not load item prices. Try again.');
      for(const selector of ['#item-cost-totals','#item-cost-data'])$(selector).replaceChildren();
      $('#item-cost-history-count').textContent='Unavailable';$('#item-cost-note').textContent='';
    }finally {if(token===requestId)$('#item-cost-body').setAttribute('aria-busy','false');}
  }
  $('#cost-table').addEventListener('click',event=>{
    const button=event.target.closest('[data-item-cost]');if(!button||state.busy)return;
    itemId=Number(button.dataset.itemCost);period='monthly';trigger=button;
    $('#item-cost-title').textContent=button.textContent.trim();$('#item-cost-range-label').textContent='Date range · Manila';
    $('#item-cost-note').textContent='';dialog.showModal();load();
  });
  $$('[data-item-cost-period]').forEach(button=>button.addEventListener('click',()=>{if(itemId&&period!==button.dataset.itemCostPeriod){period=button.dataset.itemCostPeriod;load();}}));
  $('#item-cost-close').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{requestId++;clearChart();trigger?.focus();});
  $('#item-cost-retry').addEventListener('click',()=>{if(itemId)load();});
  return {draw};
}
