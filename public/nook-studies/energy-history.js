const dayMs=86400000;
const iso=date=>date.toISOString().slice(0,10);
const fmt=(value,places)=>value.toLocaleString('en-US',{maximumFractionDigits:places});
const svgNS='http://www.w3.org/2000/svg';

// Short door-motor pulses and staggered equipment duty cycles. Each zero-mean
// shape preserves its source interval energy and respects the imposed 6 MW peak.
export function intervalPoints(mean,motor,seed){
  const points=[],start=(seed>>>0)%49,phase=(seed>>>8)%60;
  for(let i=0;i<60;i++){
    const pulse=(i>=start&&i<start+12?5:0)-1;
    points.push(motor*pulse+mean*.035*Math.sin(2*Math.PI*(i+phase)/60));
  }
  const scale=Math.min(1,(6000-mean)/Math.max(1,...points),mean/Math.max(1,...points.map(v=>-v)));
  return points.map(v=>(mean+v*scale)/1000);
}

export function openEnergyHistory(dialog,site,trace){
  const find=id=>dialog.querySelector('#'+id),year=find('energyYear'),month=find('energyMonth'),day=find('energyDay');
  const scroll=find('energyScroll'),plot=find('energyPlot'),cursor=find('energyCursor');
  const last=Number(trace.start.slice(0,4)),series={...trace.history,[last]:trace},years=Object.keys(series).sort();
  const first=years[0],tabs=[...dialog.querySelectorAll('[data-period]')];let period='Yearly';
  year.replaceChildren(...years.map(y=>new Option(y,y)));year.value=last;
  month.min=first+'-01';month.max=last+'-12';month.value=last+'-07';
  day.min=first+'-01-01';day.max=last+'-12-31';day.value=last+'-07-15';
  find('energyCampus').textContent=site.name;
  find('energyBasis').textContent='Simulated operations · UTC. Years are independently modeled. The 15-second curve estimates equipment cycling within each 15-minute study interval.';
  function svg(tag,attrs,label){
    const node=document.createElementNS(svgNS,tag);for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
    if(label)node.textContent=label;plot.append(node);return node;
  }
  function render(){
    for(const tab of tabs)tab.setAttribute('aria-pressed',String(tab.dataset.period===period));
    for(const [control,match] of [[year,'Yearly'],[month,'Monthly'],[day,'Daily']])control.parentElement.hidden=period!==match;
    const control={Yearly:year,Monthly:month,Daily:day}[period],y=Number(control.value.slice(0,4)),data=series[y];
    plot.replaceChildren();cursor.oninput=null;plot.onpointermove=null;
    if(!data||!control.validity.valid){find('energyReading').textContent='Choose a date within the modeled years.';find('energyTotal').textContent='';return}
    const origin=Date.UTC(y,0,1),rows=[],daily=period==='Daily';
    const stamp=d=>new Date(d).toISOString().slice(11,19);
    function sum(start,end){let total=0;for(let i=(start-origin)/900000;i<(end-origin)/900000;i++)total+=data.load[i];return total*.25/1000}
    if(period==='Yearly'){
      for(let m=0;m<12;m++){const t=Date.UTC(y,m,1);rows.push([iso(new Date(t)).slice(0,7),sum(t,Date.UTC(y,m+1,1))])}
    }else if(period==='Monthly'){
      const t=Date.parse(month.value+'-01T00:00Z'),end=Date.UTC(y,new Date(t).getUTCMonth()+1,1);
      for(let d=t;d<end;d+=dayMs)rows.push([iso(new Date(d)),sum(d,d+dayMs)]);
    }else{
      const t=Date.parse(day.value+'T00:00Z'),offset=(t-origin)/900000;
      for(let j=0;j<96;j++){
        const idx=offset+j,seed=Math.imul(idx+y*365+site.code.charCodeAt(0),2654435761);
        intervalPoints(data.load[idx],data.motor[idx],seed).forEach((v,k)=>rows.push([stamp(t+j*900000+k*15000),v]));
      }
    }
    const unit=daily?'MW':'MWh';
    const max=Math.max(...rows.map(r=>r[1]),.001);
    const width=Math.max(scroll.clientWidth,daily?4800:rows.length*48),left=40,right=width-48;
    plot.setAttribute('width',width);plot.setAttribute('height',178);scroll.scrollLeft=0;
    const x=i=>left+i*(right-left)/(rows.length-1),py=v=>145-v/max*118;
    for(const frac of [0,.5,1]){
      const v=max*frac;svg('line',{x1:left,x2:right,y1:py(v),y2:py(v),stroke:'#d8dfd6'});
      svg('text',{x:left-3,y:py(v)+4,'text-anchor':'end','font-size':10},fmt(v,1));
    }
    const ticks=daily?12:Math.min(6,rows.length);
    for(let k=0;k<ticks;k++){
      const i=Math.round(k*(rows.length-1)/(ticks-1));svg('text',{x:x(i),y:167,'text-anchor':'middle','font-size':10},rows[i][0]);
    }
    svg('polyline',{points:rows.map((r,i)=>x(i).toFixed(2)+','+py(r[1]).toFixed(2)).join(' '),fill:'none',stroke:'#31614a','stroke-width':2});
    const dot=svg('circle',{r:4,fill:'#173f30'});
    find('energyTotal').textContent=daily?day.value+' · Load (MW)':'Total · '+fmt(rows.reduce((s,r)=>s+r[1],0),0)+' MWh';
    cursor.max=rows.length-1;
    function inspect(i,reveal){
      const [label,value]=rows[i];cursor.value=i;dot.setAttribute('cx',x(i));dot.setAttribute('cy',py(value));
      find('energyReading').textContent=label+' · '+fmt(value,3)+' '+unit;
      if(reveal&&(x(i)<scroll.scrollLeft+12||x(i)>scroll.scrollLeft+scroll.clientWidth-12))scroll.scrollLeft=x(i)-scroll.clientWidth/2;
    }
    const point=event=>inspect(Math.max(0,Math.min(rows.length-1,Math.round((event.clientX-plot.getBoundingClientRect().left-left)/(right-left)*(rows.length-1)))),false);
    plot.onpointermove=point;plot.onclick=point;cursor.oninput=()=>inspect(Number(cursor.value),true);inspect(0,false);
  }
  for(const control of [year,month,day])control.onchange=render;
  for(const tab of tabs)tab.onclick=()=>{period=tab.dataset.period;render()};
  dialog.showModal();render();
}
