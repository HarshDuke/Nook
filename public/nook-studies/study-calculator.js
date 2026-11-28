const byId = id => document.getElementById(id);
const data = JSON.parse(byId('study-data').textContent);
const labels = ['No battery', 'Low · 10%', 'Moderate · 25%', 'High · 50%'];
const money = n => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(n);
const mw = kw => (kw / 1000).toFixed(2);
let site = data.sites[0], scenario = 0;
function node(tag,text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}
function field(key, label, value, min, max, mode) {
  const wrapper = node('label',label);
  const input = document.createElement('input');
  Object.assign(input,{type:'number',id:key,value,min,step:'any',required:true});
  if (max !== null) input.max = max;
  wrapper.dataset.mode = mode;
  wrapper.append(input);
  byId('inputs').append(wrapper);
}
field('occupancy','Leased capacity (%)',90,0,100,'colo');
field('rent','Monthly rent ($/IT kW)',250,0,null,'colo');
field('util','Compute utilization (%)',90,0,100,'inference');
field('throughput','Total tokens/sec per active IT kW',100,0,null,'inference');
field('inputShare','Input token share (%)',80,0,100,'inference');
field('inputPrice','Input $/million tokens',0.4,0,null,'inference');
field('outputPrice','Output $/million tokens',1.6,0,null,'inference');
field('energyRate','Energy ($/kWh)',0.12,0,null,'all');
field('demandRate','Monthly demand ($/kW)',10,0,null,'all');
function economics() {
  const mode = byId('workload').value;
  const values = {};
  const results = byId('financials');
  results.replaceChildren();
  byId('econ-note').textContent = '';
  for (const label of byId('inputs').children) {
    label.hidden = !['all',mode].includes(label.dataset.mode);
    if (!label.hidden) values[label.firstElementChild.id] = label.firstElementChild.valueAsNumber;
  }
  if (Array.from(byId('inputs').querySelectorAll('label:not([hidden]) input')).some(input=>!input.validity.valid)) {
    results.textContent = 'Enter a valid value in each visible field.';
    return;
  }
  const s = data.profiles[site.profile][scenario];
  const powerCost = s.energyKWh*values.energyRate + s.demandKWMonths*values.demandRate;
  const cost = powerCost+s.otherOpex;
  let revenue;
  if (mode === 'colo') {
    revenue = s.it*12*values.rent*values.occupancy/100;
    byId('econ-note').textContent = 'Lease revenue uses contracted occupancy. The power budget assumes full modeled draw throughout the year. All rates are screening assumptions.';
  } else {
    const blended = (values.inputShare*values.inputPrice+(100-values.inputShare)*values.outputPrice)/100;
    const servedKWh = s.it*8760-s.unmetKWh/data.parameters.pue;
    revenue = servedKWh*3600*values.util/100*values.throughput*blended/1e6;
    byId('econ-note').textContent = 'Blended price $'+blended.toFixed(3)+'/million tokens. Initial prices reference GPT-4.1 mini. Token mix and throughput are illustrative. Contribution excludes GPUs and inference software. Energy is budgeted at full modeled draw.';
  }
  for (const [label,value] of [['Annual revenue',revenue],['Annual electricity',powerCost],['Other annual operating costs',s.otherOpex],['Annual operating contribution',revenue-cost],['Upfront facility and battery cost',s.capex]]) {
    const row = node('div',''); row.className='row'; row.append(node('span',label),node('strong',money(value))); results.append(row);
  }
}
function choices(id, options, active, select, titles) {
  const nav = byId(id);
  for (const [i,label] of options.entries()) {
    const button = node('button',label);
    if(titles) button.title=titles[i];
    button.setAttribute('aria-pressed',String(i===active));
    button.onclick=()=>{
      for (const child of nav.children) child.setAttribute('aria-pressed',String(child===button));
      select(i); render();
    };
    nav.append(button);
  }
}
function render() {
  const rows = data.profiles[site.profile], s = rows[scenario];
  byId('site').textContent = site.name;
  const basis = site.profile!==site.code ? 'Uses the Sugar Land synthetic profile as a placeholder until site data is available.' : site.code==='SWF' ? 'Uses the Stewart future-campus simulation with electric heating.' : 'Uses a campus-specific synthetic hangar load profile.';
  byId('basis').textContent = site.code+' · '+site.status+' · '+(site.acres ? site.acres+' ground-lease acres (Q3 filing). ' : '')+basis;
  byId('capacity').textContent = mw(s.it)+' MW IT';
  byId('facility').textContent = mw(s.facility)+' MW total data center draw at PUE 1.30.';
  byId('battery').textContent = scenario ? mw(s.battery)+' MW battery power · '+mw(s.energy)+' MWh nameplate storage.' : 'The minimum available headroom sets this capacity.';
  byId('coverage').textContent = (365-s.badDays)+'/365 days fully served · '+s.shortfallHours.toFixed(2)+' hours with a modeled shortfall. At the battery cases’ 99% target, the same profile supports '+mw(s.sameTargetNoBattery)+' MW IT without storage.';
  const bars = byId('bars'); bars.replaceChildren();
  rows.forEach((row,i)=>{
    const label=node('div',''); label.className='row'; label.append(node('span',labels[i]),node('strong',mw(row.it)+' MW'));
    const track=node('div',''); track.className='bar'; const bar=node('i',''); bar.style.width=(row.it/Math.max(...rows.map(r=>r.it))*100)+'%';
    if(i===scenario) bar.className='selected';
    track.append(bar); bars.append(label,track);
  });
  economics();
}
choices('sites',data.sites.map(s=>s.code),0,i=>{site=data.sites[i]},data.sites.map(s=>s.name));
choices('scenarios',labels,0,i=>{scenario=i});
byId('workload').onchange=economics;
byId('inputs').oninput=economics;
render();
