import {openEnergyHistory} from './energy-history.js';
import {gpuEconomics} from './gpu-economics.js';
const {sites,profiles,parameters,traces}=JSON.parse(document.querySelector('#data').textContent);
const $=id=>document.getElementById(id);
const elem=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const dollars=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});
const million=n=>(n<0?'−':'')+'$'+(Math.abs(n)/1e6).toFixed(2)+'M';
const mw=n=>(n/1000).toFixed(2)+' MW';
const names=['No Battery','Low Battery','High Battery'];
sites.forEach((s,i)=>$('campus').add(new Option(s.name,i)));
const initialCampus=new URLSearchParams(location.search).get('campus');
const initialIndex=sites.findIndex(site=>site.code===initialCampus);
if(initialIndex>=0) $('campus').selectedIndex=initialIndex;
if(window.frameElement) {
  document.querySelector('main > header').hidden=true;
  document.querySelector('main > header').style.display='none';
  new ResizeObserver(()=>{window.frameElement.style.height=document.querySelector('main').offsetHeight+36+'px'}).observe(document.querySelector('main'));
}
for(const [id,title] of Object.entries({power:'Site power',fleet:'Compute capacity',revenue:'GPU rental revenue',cost:'Project costs',returns:'Project returns'})){
  const panel=elem('details',''),summary=elem('summary',title),metric=elem('output',''),body=elem('div','');
  metric.id=id+'Value';body.id=id;body.className='body';summary.append(metric);panel.append(summary,body);$('sections').append(panel);
}
function inputs(section,fields){
  const form=elem('div','');form.className='inputs';
  for(const [id,title,value,max] of fields){
    const label=elem('label',title),input=document.createElement('input');
    Object.assign(input,{type:'number',min:'0',step:'any',value,id});if(max)input.max=max;
    input.required=true;if(id==='price')input.min='1';
    input.oninput=dirty;label.append(input);form.append(label);
  }
  $(section).append(form);
}
inputs('revenue',[['rate','Rental rate ($/GPU-hour)',1],['util','Billable utilization (%)',70,100]]);
inputs('cost',[['price','Configured rack hardware ($)',3200000],['electric','Energy rate ($/kWh)',.12],['demand','Demand ($/kW-month)',10],['additional','Additional operating costs ($/year)',0]]);
for(const id of ['power','fleet','revenue','cost','returns']){const slot=elem('div','');slot.id=id+'Rows';$(id).append(slot)}
function panel(id,metric,items){$(id+'Value').textContent=metric;const slot=$(id+'Rows');slot.replaceChildren();for(const [label,value] of items){const row=elem('div','');row.className='line';row.append(elem('span',label),elem('b',value));slot.append(row)}}
import {siteScenarios} from './site-scenarios.mjs';
function dirty(){$('status').textContent='Pending changes'}
function svgNode(parent,tag,attrs,text){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
  if(text!==undefined)node.textContent=text;
  parent.append(node);return node;
}
function comparison(steps, titles, lo, hi) {
  const table=elem('table','');
  table.setAttribute('aria-label','Annual project economics by battery scenario');
  const head=table.createTHead().insertRow();
  const campus=elem('th',sites[$('campus').value].name);
  campus.scope='col'; head.append(campus);
  for(const title of titles){
    const th=elem('th',title); th.scope='col'; head.append(th);
  }
  const body=table.createTBody();
  const totals=steps.map(()=>0);
  const x=value=>2+(value-lo)*96/(hi-lo||1);
  ['Revenue','Electricity cost','Other costs','GPU depreciation','Net profit'].forEach((label,rowIndex)=>{
    const row=body.insertRow(), heading=elem('th',label);
    heading.scope='row';row.append(heading);
    steps.forEach((amounts,column)=>{
      const amount=amounts[rowIndex],isNet=rowIndex===4;
      const start=isNet?0:totals[column],end=start+amount;
      const cell=row.insertCell(), wrap=elem('div','');
      const plot=svgNode(wrap,'svg',{viewBox:'0 0 100 36',preserveAspectRatio:'none','aria-hidden':'true'});
      svgNode(plot,'line',{x1:x(0),x2:x(0),y1:0,y2:36,stroke:'#bdc8bc'});
      const connector=(value,y1,y2)=>svgNode(plot,'line',{x1:x(value),x2:x(value),y1,y2,stroke:'#8f9e90','stroke-dasharray':'2 2'});
      if(rowIndex)connector(totals[column],0,11);
      if(!isNet)connector(end,25,36);
      svgNode(plot,'rect',{x:Math.min(x(start),x(end)),y:11,width:Math.abs(x(start)-x(end)),height:14,rx:1.4,
        fill:isNet?(end<0?'#8b4037':'#214d38'):rowIndex===0?'#47795b':'#bc8972'});
      const value=elem('span',million(amount));value.title=dollars(amount);
      wrap.append(value);cell.append(wrap);totals[column]=end;
    });
  });
  return table;
}
let lastKey='', physical;
function calculate(){
  const site=sites[$('campus').value],trace=traces[site.profile];
  const capacity=parameters.capacity,service=capacity/1000,peak=Math.max(...trace.load)/1000;
  const lowPct=$('low').valueAsNumber,highPct=$('high').valueAsNumber;
  const key=[site.profile,capacity,lowPct,highPct].join('/');
  if(key!==lastKey){
    const start=Date.parse(trace.start);
    const dates=trace.load.map((_,i)=>new Date(start+i*trace.dt*3600000).toISOString());
    physical=siteScenarios({dt:trace.dt,load:trace.load,dates,synthetic:true},{...parameters,capacity,lowPct,highPct,batteryBasis:'site_connection'});
    lastKey=key;
  }
  const n=id=>$(id).valueAsNumber;
  const all=[0,1,3].map(i=>physical[i]);
  const rackKW=120;
  const results=all.map(s=>gpuEconomics(s,{pue:parameters.pue,systemKW:rackKW,gpusPerSystem:72,externalITShare:.1,utilization:n('util')/100,availability:1,gpuHourRate:n('rate'),installedSystemPrice:n('price'),lifeYears:4,residualShare:0,electricityRate:n('electric'),demandRate:n('demand'),annualOperatingCosts:{operations:s.otherOpex-parameters.lease,additional:n('additional')}}));
  const steps=results.map(r=>[r.revenue,-r.electricity,r.electricity-r.cashCost,-r.depreciation,r.afterHardwareDepreciation]);
  const vals=steps.flatMap(a=>[0,a[0],a[0]+a[1],a[0]+a[1]+a[2],a[4]]);
  $('charts').replaceChildren(comparison(steps,[names[0],names[1]+' · '+lowPct+'%',names[2]+' · '+highPct+'%'],Math.min(...vals),Math.max(...vals)));
  const i=selected,s=all[i],r=results[i];
  panel('power',mw(s.facility)+' facility',[['Interconnection size',service+' MW'],['Peak site usage',peak+' MW']]);
  const history=elem('button','Click here to see your current energy consumption');
  history.className='history-link';history.onclick=()=>openEnergyHistory($('historyDialog'),site,trace);
  const minimum=elem('strong','Minimum Viable Site Potential · '+mw(all[0].facility));
  minimum.className='site-minimum';$('powerRows').prepend(history);$('powerRows').append(minimum);
  const gpuKW=s.it*.9;
  panel('fleet',r.systems+' racks',[]);
  const slot=$('fleetRows');
  function powerBar(label,kW,emphasize=false){
    const row=elem('div','');row.className='capacity-step';
    const track=elem('div',''),bar=elem('i','');bar.style.width=(s.facility?kW/s.facility*100:0)+'%';
    track.append(bar);row.append(elem(emphasize?'strong':'span',label),track,elem('b',mw(kW)));slot.append(row);
  }
  function factor(label,value){
    const row=elem('div','');row.className='line';row.append(elem('span',label),elem('b',value));slot.append(row);
  }
  powerBar('Energy headroom',s.facility);
  factor('PUE (total energy used / energy available for compute)',parameters.pue.toFixed(2));
  powerBar('Compute power available',s.it);
  factor('External networking and storage','10%');
  powerBar('GPU capacity available',gpuKW,true);
  const title=elem('h3','Compute Clusters');
  title.className='cluster-heading';
  const label=elem('label','Cluster type'),picker=elem('select','');
  label.className='line';
  for(const model of ['GB200','GB300'])picker.add(new Option(model,model));
  picker.onchange=()=>{
    if(picker.value==='GB200')return;
    picker.value='GB200';
    $('rackNotice').showModal();
  };
  label.append(picker);slot.append(title,label);
  factor('Energy per NVL rack',rackKW+' kW');
  factor('Number of racks',r.systems.toLocaleString());
  panel('revenue',million(r.revenue)+' / year',[['Rental rate per GPU-hour',n('rate').toLocaleString('en-US',{style:'currency',currency:'USD'})],['Billable utilization',n('util')+'%'],['Annual billed GPU-hours',Math.round(r.billedGPUHours).toLocaleString()]]);
  panel('cost',million(r.cashCost)+' / year operating',[['Electricity incl. demand',dollars(r.electricity)],['Other annual operating costs',dollars(r.cashCost-r.electricity)],['Facility and battery investment',dollars(s.capex)],['GPU rack hardware investment',dollars(r.hardwareCost)],['GPU depreciation · 4 years, straight line',dollars(r.depreciation)]]);
  const pct=x=>x===null?'—':(100*x).toFixed(1)+'%';
  panel('returns',pct(r.returnAfterHardwareDepreciation)+' / year after depreciation',[['Total upfront investment',dollars(r.investment)],['Operating profit before depreciation',dollars(r.contribution)],['Net profit after GPU depreciation',dollars(r.afterHardwareDepreciation)],['Before-depreciation profit ÷ total investment',pct(r.cashReturn)],['After-depreciation profit ÷ total investment',pct(r.returnAfterHardwareDepreciation)]]);
  $('status').textContent='';
}
const economicInputs=document.querySelectorAll('#sections .inputs input');
if(location.hostname==='internal.nookinfra.com'){
  $('workspace').href='/portal#customers';
  $('workspace').textContent='Customer Review';
  $('change').hidden=true;
  $('change').style.display='none';
}
$('setup').oninput=dirty;
$('setup').onsubmit=e=>{
  e.preventDefault();const invalid=[...economicInputs].find(x=>!x.validity.valid);
  if(invalid){invalid.closest('details').open=true;invalid.reportValidity();return}
  try{calculate()}catch(error){$('status').textContent=error.message}
};
function loadSite(){
  $('service').textContent=mw(parameters.capacity);
  $('peak').textContent=mw(Math.max(...traces[sites[$('campus').value].profile].load));
  $('requestStatus').textContent='';
  // Discard any incomplete inputs before showing the new campus.
  for(const x of economicInputs)if(!x.validity.valid)x.value=x.defaultValue;
  calculate();
}
for(const x of economicInputs)x.defaultValue=x.value;
let selected=0;
const choices=Array.from(document.querySelectorAll('.choice'));
choices.forEach((button,i)=>button.onclick=()=>{
  selected=i;choices.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));dirty();
});
let requestId;
$('change').onclick=()=>{$('changeDialog').showModal()};
$('cancel').onclick=()=>$('changeDialog').close();
$('note').oninput=()=>{requestId=null;$('requestStatus').textContent=''};
$('request').onsubmit=async event=>{
  event.preventDefault();
  const note=$('note').value.trim();
  if(!note){$('requestStatus').textContent='Enter a change.';return}
  const site=sites[$('campus').value];
  requestId??=crypto.randomUUID();
  $('send').disabled=true;$('note').readOnly=true;$('requestStatus').textContent='Sending…';
  try{
    const result=await fetch('/site-files/change-request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:requestId,site:site.code,note})});
    if(!result.ok)throw Error();
    $('note').value='';requestId=null;$('requestStatus').textContent='Request received.';
  }catch{$('requestStatus').textContent='Could not save. Please try again.'}
  finally{$('send').disabled=false;$('note').readOnly=false}
};
$('campus').onchange=()=>{
  if(window.frameElement){
    const url=new URL(parent.location.href);
    url.searchParams.set('campus',sites[$('campus').value].code);
    parent.history.replaceState(null,'',url);
  }
$('note').value='';requestId=null;loadSite()};loadSite();
