function createReportCharts({$,$$,escapeHTML:esc,kg}) {
  const plots=new Map(),orange='#C2410C',navy='#0F2340',muted='#526079';
  const dateLabel=value=>new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Manila',month:'short',day:'numeric'}).format(new Date(value));
  const number=value=>Number(value).toLocaleString('en-PH',{maximumFractionDigits:2});
  function describe(plot) {
    const svg=plot.element.querySelector?.('svg');if(!svg||!plot.chart)return;
    svg.setAttribute('role','img');svg.setAttribute('aria-label',plot.description);
    svg.setAttribute('viewBox','0 0 '+plot.chart.getWidth()+' '+plot.chart.getHeight());
  }
  function draw(plot) {
    const {element,kind,rows,range}=plot;
    const section=element.closest?.('.report-chart-card');
    if(section&&!section.open)return;
    if(!element.clientWidth)return;
    if(!plot.chart) {
      plot.chart=echarts.init(element,null,{renderer:'svg',height:250});
      plot.chart.on('updateAxisPointer',event=>{const entry=event.seriesDataIndices?.find(row=>row.seriesIndex===0);if(entry)plot.index=entry.dataIndex;});
    }
    const bar=kind==='dish';
    const labelWidth=element.clientWidth<360?90:110;
    const values=rows.map(row=>Number(row.total_kilos)),maximum=Math.max(1,...values),latest=rows.at(-1);
    const maximumTick=Math.pow(10,Math.floor(Math.log10(maximum)));
    const cap=Math.ceil(maximum*1.2/maximumTick)*maximumTick;
    const valueAxis={type:'value',min:0,max:cap,splitNumber:4,
      axisLine:{show:false},axisTick:{show:false},axisLabel:{color:muted,fontSize:12,hideOverlap:true,formatter:value=>number(value)+(bar?' kg':'')},
      splitLine:{show:true,lineStyle:{color:'#D3DCE9',width:1,type:[3,4]}}};
    const tooltip={trigger:'axis',confine:true,backgroundColor:navy,borderWidth:0,borderRadius:8,padding:[8,12],textStyle:{color:'#fff',fontSize:12,fontWeight:600},
      axisPointer:{type:'line',snap:true,lineStyle:{color:muted,width:1}},formatter:entries=>{
        const row=rows[entries[0]?.dataIndex];if(!row)return '';
        return esc(bar?row.name:row.date)+'<br>'+esc(kg(row.total_kilos));
      }};
    const series=bar?{name:'Discarded waste',type:'bar',barMaxWidth:18,data:values,showBackground:true,
      backgroundStyle:{color:'rgba(194,65,12,.1)',borderRadius:[0,5,5,0]},itemStyle:{color:orange,borderRadius:[0,5,5,0]},
      label:{show:true,position:'right',color:navy,fontSize:12,fontWeight:600,formatter:params=>kg(params.value)}}:
      {name:'Discarded waste',type:'line',data:rows.map(row=>[row.timestamp,Number(row.total_kilos)]),symbol:'circle',symbolSize:10,showSymbol:true,
        lineStyle:{color:orange,width:3,cap:'round',join:'round'},itemStyle:{color:'#fff',borderColor:orange,borderWidth:3},
        areaStyle:{color:orange,opacity:.1},emphasis:{scale:1.2},markPoint:latest?{silent:true,symbol:'circle',symbolSize:12,itemStyle:{color:orange,borderWidth:0},data:[{coord:[latest.timestamp,Number(latest.total_kilos)],value:Number(latest.total_kilos)}],
          label:{show:true,position:'top',distance:10,color:'#fff',fontSize:12,fontWeight:600,backgroundColor:navy,borderRadius:8,padding:[7,12],formatter:()=>kg(latest.total_kilos)}}:undefined};
    plot.chart.setOption({animation:false,backgroundColor:'#F7F9FC',textStyle:{fontFamily:'inherit'},grid:{left:bar?labelWidth+15:48,right:bar?55:30,top:24,bottom:45},tooltip,
      xAxis:bar?valueAxis:{type:'time',min:Date.parse(range.start+'T00:00:00+08:00'),max:Date.parse(range.end+'T23:59:59+08:00'),splitNumber:3,
        axisLine:{lineStyle:{color:'#D3DCE9'}},axisTick:{show:false},axisLabel:{color:muted,fontSize:12,hideOverlap:true,formatter:dateLabel},splitLine:{show:false}},
      yAxis:bar?{type:'category',inverse:true,data:rows.map(row=>row.name),axisLine:{show:false},axisTick:{show:false},axisLabel:{color:muted,fontSize:12,width:labelWidth,overflow:'truncate'},splitLine:{show:false}}:valueAxis,
      series:[series]
    },{notMerge:true});
    plot.chart.resize({height:250});describe(plot);
  }
  for(const [selector,kind] of [['#waste-chart','dish'],['#waste-trend-chart','trend']]) {
    const element=$(selector);if(!element)continue;
    const plot={element,kind,chart:null,rows:[],range:null,index:-1,description:''};plots.set(selector,plot);
    attachScaledChartPointer(element,()=>plot.chart);
    element.closest?.('.report-chart-card')?.addEventListener('toggle',()=>{if(plot.range)draw(plot);});
    element.addEventListener('keydown',event=>{
      if(!plot.chart||!plot.rows.length||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
      event.preventDefault();
      const forward=event.key==='ArrowRight'||event.key==='ArrowDown';
      plot.index=event.key==='Home'?0:event.key==='End'?plot.rows.length-1:Math.max(0,Math.min(plot.rows.length-1,plot.index+(forward?1:-1)));
      plot.chart.dispatchAction({type:'showTip',seriesIndex:0,dataIndex:plot.index});
      const row=plot.rows[plot.index];$(selector+'-announcement').textContent=(kind==='dish'?row.name:row.date)+': '+kg(row.total_kilos);
    });
    if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{if(plot.range&&element.clientWidth){draw(plot);}}).observe(element);
  }
  function render(waste,range) {
    for(const [selector,plot] of plots) {
      const bar=plot.kind==='dish';
      plot.rows=bar?(waste.wasteByDish||[]).filter(row=>Number.isFinite(Number(row.total_kilos))).slice().sort((a,b)=>Number(b.total_kilos)-Number(a.total_kilos)).slice(0,4):
        (waste.wasteByTime||[]).map(row=>({...row,timestamp:Date.parse(row.date+'T00:00:00+08:00')})).filter(row=>Number.isFinite(row.timestamp)&&Number.isFinite(Number(row.total_kilos))).sort((a,b)=>a.timestamp-b.timestamp);
      plot.range=range;plot.index=-1;
      plot.description=bar?'Discarded waste by dish in kilograms. '+plot.rows.map(row=>row.name+': '+kg(row.total_kilos)).join('; '):'Daily discarded waste in kilograms, '+range.start+' to '+range.end+'. '+plot.rows.map(row=>row.date+': '+kg(row.total_kilos)).join('; ');
      if(!plot.rows.length)plot.description+=' No waste recorded for this period.';
      $(selector+'-empty').hidden=plot.rows.length>0;$(selector+'-announcement').textContent='';draw(plot);
    }
  }
  function clear() {
    for(const [selector,plot] of plots){plot.chart?.dispose();plot.chart=null;plot.range=null;plot.rows=[];plot.element.replaceChildren();$(selector+'-empty').hidden=true;$(selector+'-announcement').textContent='';}
  }
  function resize(){for(const plot of plots.values())if(plot.range)draw(plot);}
  if(typeof window!=='undefined'){window.addEventListener('beforeprint',resize);window.addEventListener('afterprint',resize);}
  return {render,clear,resize};
}
