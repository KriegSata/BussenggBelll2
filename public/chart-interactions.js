// CSS desktop magnification scales DOM pointer offsets; ECharts actions use local chart pixels.
function attachScaledChartPointer(element,getChart) {
  function scaled(){
    const zoom=element.currentCSSZoom??parseFloat(getComputedStyle(document.documentElement).zoom);
    return Number.isFinite(zoom)&&Math.abs(zoom-1)>.001;
  }
  function hide(chart){chart.dispatchAction({type:'updateAxisPointer',currTrigger:'leave'});chart.dispatchAction({type:'hideTip'});}
  function move(event){
    const chart=getChart();if(!chart||!scaled())return;
    const point=event.touches?.[0]||event;
    if(!Number.isFinite(point.clientX)||!Number.isFinite(point.clientY))return;
    const bounds=element.getBoundingClientRect();if(!bounds.width||!bounds.height)return;
    event.stopPropagation();
    const x=(point.clientX-bounds.left)*chart.getWidth()/bounds.width;
    const y=(point.clientY-bounds.top)*chart.getHeight()/bounds.height;
    if(chart.containPixel('grid',[x,y]))chart.dispatchAction({type:'showTip',x,y});else hide(chart);
  }
  for(const type of ['pointermove','mousemove','click','touchstart','touchmove'])element.addEventListener(type,move,{capture:true,passive:true});
  element.addEventListener('mouseleave',()=>{const chart=getChart();if(chart&&scaled())hide(chart);});
}
