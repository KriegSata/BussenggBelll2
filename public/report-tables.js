function createReportTables({$,escapeHTML:esc}) {
  const tables=new Map(),pageSize=8;
  let printing=false;
  const numeric=column=>['number','currency','variance'].includes(column.type);
  const missing=value=>value===null||value===undefined||value==='';
  function formatted(column,row) {
    const value=row[column.key];
    return missing(value)?'—':String(column.format?column.format(value,row):value);
  }
  function filtered(model) {
    const query=model.query.trim().toLocaleLowerCase();
    const rows=model.rows.map((row,index)=>({row,index})).filter(({row})=>!query||model.columns.some(column=>{
      const text=column.search?column.search(row):String(row[column.key]??'')+' '+formatted(column,row);
      return String(text).toLocaleLowerCase().includes(query);
    }));
    const column=model.columns[model.sort];
    if(column)rows.sort((a,b)=>{
      let first=a.row[column.key],second=b.row[column.key];
      if(numeric(column)){first=missing(first)||!Number.isFinite(Number(first))?null:Number(first);second=missing(second)||!Number.isFinite(Number(second))?null:Number(second);}
      else if(column.type==='date'){first=missing(first)?null:Date.parse(first);second=missing(second)?null:Date.parse(second);if(!Number.isFinite(first))first=null;if(!Number.isFinite(second))second=null;}
      if(missing(first)||missing(second))return missing(first)&&missing(second)?a.index-b.index:missing(first)?1:-1;
      const compared=numeric(column)||column.type==='date'?first-second:String(first).localeCompare(String(second),'en-PH',{numeric:true,sensitivity:'base'});
      return compared*model.direction||a.index-b.index;
    });
    return rows.map(entry=>entry.row);
  }
  function cell(column,row) {
    const value=row[column.key];
    if(column.render)return column.render(value,row);
    if(missing(value))return '<span class="report-table-missing">—</span>';
    if(column.type==='status'){
      const status=String(value).toUpperCase(),tone=['APPROVED','RECEIVED','FULFILLED','RELEASED','COMPLETED'].includes(status)?'complete':['DRAFT','PENDING','PENDING_FULFILLMENT','ORDERED'].includes(status)?'pending':'neutral';
      return '<span class="report-table-status '+tone+'">'+esc(status.toLowerCase().replaceAll('_',' ').replace(/^./,letter=>letter.toUpperCase()))+'</span>';
    }
    if(column.type==='variance') {
      const amount=Number(value),tone=amount>0?'increase':amount<0?'decrease':'neutral';
      return '<span class="report-table-variance '+tone+'">'+(amount>0?'↑ ':amount<0?'↓ ':'')+esc(formatted(column,row))+'</span>';
    }
    return esc(formatted(column,row));
  }
  function update(model) {
    const rows=filtered(model),pages=Math.max(1,Math.ceil(rows.length/pageSize));
    model.page=Math.max(0,Math.min(model.page,pages-1));
    const visible=printing?rows:rows.slice(model.page*pageSize,(model.page+1)*pageSize);
    const active=typeof document!=='undefined'?document.activeElement:null;
    const focus=model.host.contains?.(active)?active?.dataset:null;
    const head=model.host.querySelector('[data-report-head]'),body=model.host.querySelector('[data-report-body]');
    head.innerHTML='<tr>'+model.columns.map((column,index)=>{
      const selected=model.sort===index,sort=selected?(model.direction===1?'ascending':'descending'):'none';
      return '<th scope="col" class="'+(numeric(column)?'report-number':'')+'" aria-sort="'+sort+'"><button type="button" data-report-sort="'+index+'" aria-label="Sort '+esc(column.label)+' '+(selected&&model.direction===1?'descending':'ascending')+'"><span>'+esc(column.label)+'</span><span class="report-sort-icon" aria-hidden="true">'+(selected?(model.direction===1?'↑':'↓'):'↕')+'</span></button></th>';
    }).join('')+'</tr>';
    body.innerHTML=visible.length?visible.map(row=>'<tr>'+model.columns.map(column=>'<td class="'+(numeric(column)?'report-number ':'')+(column.type==='date'?'report-date':'')+'">'+cell(column,row)+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="'+model.columns.length+'" class="report-table-empty">'+esc(model.rows.length?'No matching records.':model.emptyText)+'</td></tr>';
    const count=model.host.querySelector('[data-report-count]');
    const countText=model.query.trim()?rows.length+' of '+model.rows.length+' records':model.rows.length+' '+(model.rows.length===1?'record':'records');
    if(count.textContent!==countText)count.textContent=countText;
    const footer=model.host.querySelector('[data-report-footer]');footer.hidden=printing||pages<=1;
    const shownPages=[...new Set([0,pages-1,model.page-1,model.page,model.page+1])].filter(index=>index>=0&&index<pages).sort((a,b)=>a-b);
    footer.innerHTML='<span class="report-table-range">'+(rows.length?model.page*pageSize+1:0)+'–'+Math.min((model.page+1)*pageSize,rows.length)+' of '+rows.length+'</span><nav class="report-table-pages" aria-label="'+esc(model.title)+' pages"><button type="button" data-report-page="'+(model.page-1)+'" '+(model.page===0?'disabled':'')+' aria-label="Previous page">‹</button>'+shownPages.map((index,position,shown)=>(position&&index>shown[position-1]+1?'<span aria-hidden="true">…</span>':'')+'<button type="button" data-report-page="'+index+'" '+(index===model.page?'aria-current="page"':'')+' aria-label="Page '+(index+1)+'">'+(index+1)+'</button>').join('')+'<button type="button" data-report-page="'+(model.page+1)+'" '+(model.page===pages-1?'disabled':'')+' aria-label="Next page">›</button></nav>';
    if(focus?.reportSort!==undefined)model.host.querySelector('[data-report-sort="'+Number(focus.reportSort)+'"]')?.focus();
    else if(focus?.reportPage!==undefined)model.host.querySelector('[data-report-page="'+model.page+'"]')?.focus();
  }
  function initialize(model) {
    model.host.innerHTML='<div class="report-table-shell"><div class="report-table-toolbar"><label class="report-table-search"><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4"/></svg><input type="search" data-report-search placeholder="Search '+esc(model.title.toLowerCase())+'" aria-label="Search '+esc(model.title)+'" autocomplete="off"></label><span data-report-count class="report-table-count" role="status" aria-live="polite"></span></div><div class="report-table-scroll" tabindex="0" role="region" aria-label="'+esc(model.title)+' table"><table class="report-data-table" style="min-width:'+Math.max(540,model.columns.length*120)+'px"><caption class="sr-only">'+esc(model.title)+'</caption><thead data-report-head></thead><tbody data-report-body></tbody></table></div><div data-report-footer class="report-table-footer"></div></div>';
    model.host.querySelector('[data-report-search]').value=model.query;model.initialized=true;
  }
  function render(selector,rows,columns,{title='Report',emptyText='No data for this period.'}={}) {
    const host=$(selector);if(!host)return;
    let model=tables.get(selector);
    if(!model){
      model={host,rows:[],columns:[],query:'',sort:null,direction:1,page:0,initialized:false};tables.set(selector,model);
      host.addEventListener('input',event=>{if(!event.target.matches('[data-report-search]'))return;model.query=event.target.value;model.page=0;update(model);});
      host.addEventListener('click',event=>{
        const sort=event.target.closest('[data-report-sort]'),page=event.target.closest('[data-report-page]');
        if(sort){const index=Number(sort.dataset.reportSort);if(!model.columns[index])return;model.direction=model.sort===index?-model.direction:1;model.sort=index;model.page=0;update(model);}
        else if(page&&!page.disabled){model.page=Number(page.dataset.reportPage);update(model);}
      });
    }
    model.rows=rows||[];model.columns=columns;model.title=title;model.emptyText=emptyText;
    if(model.sort!==null&&!columns[model.sort])model.sort=null;
    if(!model.initialized)initialize(model);
    update(model);
  }
  function clear(){for(const model of tables.values()){model.host.replaceChildren();model.rows=[];model.query='';model.page=0;model.sort=null;model.direction=1;model.initialized=false;}}
  if(typeof window!=='undefined'){
    window.addEventListener('beforeprint',()=>{printing=true;for(const model of tables.values())if(model.initialized)update(model);});
    window.addEventListener('afterprint',()=>{printing=false;for(const model of tables.values())if(model.initialized)update(model);});
  }
  return {render,clear};
}
