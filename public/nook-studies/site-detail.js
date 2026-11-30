import {gpuEconomics} from './gpu-economics.js';
const {sites,profiles,parameters}=JSON.parse(document.querySelector('#data').textContent);
const $=id=>document.getElementById(id);
const elem=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const dollars=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});
const million=n=>'$'+(n/1e6).toFixed(2)+'M';
const mw=n=>(n/1000).toFixed(2)+' MW';
let current=0;
const names=['No battery','Low · 10%','High · 50%'];
sites.forEach((s,i)=>$('campus').add(new Option(s.name,i)));
names.forEach((name,i)=>{
  const button=elem('button',name);button.append(elem('strong',''),elem('small',''));
  button.onclick=()=>{current=i;render()};$('choices').append(button);
});
for(const [id,title] of Object.entries({power:'Site power',fleet:'Compute capacity',revenue:'GPU rental revenue',cost:'Project costs',returns:'Project returns'})){
  const panel=elem('details',''),summary=elem('summary',title),metric=elem('output',''),body=elem('div','');
  metric.id=id+'Value';body.id=id;body.className='body';summary.append(metric);panel.append(summary,body);$('sections').append(panel);
}
function inputs(section,fields){
  const form=elem('div','');form.className='inputs';
  for(const [id,title,value,max] of fields){
    const label=elem('label',title),input=document.createElement('input');
    Object.assign(input,{type:'number',min:'0',step:'any',value,id});if(max)input.max=max;
    if(id!=='price')input.required=true;
    input.placeholder='Enter vendor quote';input.oninput=render;label.append(input);form.append(label);
  }
  $(section).append(form);
}
inputs('revenue',[['rate','Rental rate ($/GPU-hour)',1],['util','Billable utilization (%)',70,100]]);
inputs('cost',[['price','Installed price per rack ($)',''],['electric','Energy rate ($/kWh)',.12],['demand','Demand ($/kW-month)',10],['additional','Additional operating costs ($/year)',0]]);
for(const id of ['power','fleet','revenue','cost','returns']){const slot=elem('div','');slot.id=id+'Rows';$(id).append(slot)}
function panel(id,metric,items){$(id+'Value').textContent=metric;const slot=$(id+'Rows');slot.replaceChildren();for(const [label,value] of items){const row=elem('div','');row.className='line';row.append(elem('span',label),elem('b',value));slot.append(row)}}
function render(){
  const site=sites[$('campus').value],all=[0,1,3].map(i=>profiles[site.profile][i]),s=all[current];
  $('name').textContent=site.name;$('source').textContent=site.code+' · '+site.status+' · '+(site.code===site.profile?'Campus-specific synthetic load':'Sugar Land synthetic load used as a proxy');
  all.forEach((x,i)=>{const b=$('choices').children[i];b.setAttribute('aria-pressed',String(i===current));b.children[0].textContent=mw(x.it);b.children[1].textContent=Math.floor(x.it*.9/120)+' racks · '+(i?'99% of days':'all intervals')});
  const n=id=>$(id).valueAsNumber,valid=id=>$(id).checkValidity(),hasPrice=n('price')>0;
  const racks=Math.floor(s.it*.9/120);
  panel('power',mw(s.facility)+' facility',[['Assumed service / peak hangar load','10 MW / 6 MW'],['Reserve on remaining headroom','5%'],['Battery power / nameplate energy',mw(s.battery)+' / '+(s.energy/1000).toFixed(2)+' MWh'],['Fully served modeled days',(365-s.badDays)+' / 365']]);
  panel('fleet',racks+' racks · '+(racks*72).toLocaleString()+' GPUs',[['IT capacity at PUE 1.30',mw(s.it)],['IT power for external networking and storage','10%'],['GB200 NVL72 planning assumption','120 kW · 72 GPUs/rack']]);
  if(!['rate','util','price','electric','demand','additional'].every(valid)){
    $('headline').textContent='Check inputs';$('basis').textContent='';for(const id of ['revenue','cost','returns'])panel(id,'Check inputs',[]);return;
  }
  const r=gpuEconomics(s,{pue:1.3,systemKW:120,gpusPerSystem:72,externalITShare:.1,utilization:n('util')/100,availability:1,gpuHourRate:n('rate'),installedSystemPrice:hasPrice?n('price'):0,lifeYears:4,residualShare:0,electricityRate:n('electric'),demandRate:n('demand'),annualOperatingCosts:{operations:s.otherOpex-parameters.lease,additional:n('additional')}});
  $('headline').textContent=million(r.revenue);$('basis').textContent=racks+' racks · '+n('util')+'% utilization · $'+n('rate')+'/GPU-hour';
  panel('revenue',million(r.revenue)+' / year',[['Billable GPU-hours per year',Math.round(r.billedGPUHours).toLocaleString()],['Annual revenue per rack',dollars(r.revenue/racks)]]);
  panel('cost',million(r.cashCost)+' / year operating',[['Incremental electricity and demand',dollars(r.electricity)],['Facility operations and battery maintenance',dollars(s.otherOpex-parameters.lease)],['Facility and storage investment',dollars(s.capex)],['Hardware investment',hasPrice?dollars(r.hardwareCost):'Awaiting rack price'],['Annual hardware depreciation · 4 years',hasPrice?dollars(r.depreciation):'Awaiting rack price']]);
  panel('returns',hasPrice?(100*r.cashReturn).toFixed(1)+'% before depreciation':'Add rack price for ROI',[['Annual operating contribution',dollars(r.contribution)],['After hardware depreciation',hasPrice?dollars(r.afterHardwareDepreciation):'Awaiting rack price'],['Return on total investment after hardware depreciation',hasPrice?(100*r.returnAfterHardwareDepreciation).toFixed(1)+'%':'Awaiting rack price']]);
}
$('campus').onchange=render;render();
