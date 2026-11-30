import { screenAnswers } from './engine.mjs';

const categories={plan:'Site plan',proof:'Capacity document',bills:'Utility bills',interval:'Interval data',zdocs:'Zoning evidence'};
const known=v=>v!=null && String(v).trim()!=='' && v!=='Unknown';
const formatted=n=>n.toLocaleString('en-US',{maximumFractionDigits:2});

// Evaluate current evidence on opening a record, including submissions made before these checks existed.
export function qualifyAssessment(row, files) {
  const a=row.answers, overrides=row.overrides||{};
  const report=row.status==='queued'?null:row.report;
  const base=screenAnswers(a), sampled=report?.inputs?.measuredPeakKW;
  const capacity=overrides.capacityKW??base.capacityKW, growth=overrides.futureKW??base.futureKW;
  const peak=sampled??base.reportedPeakKW;
  const headroom=[capacity,growth,peak].every(Number.isFinite)?capacity-growth-peak:null;
  const findings=[];
  function flag(level,title,detail){findings.push({level,title,detail});}
  const has=kind=>files.some(f=>f.kind===kind);
  let disputed=false;
  if(headroom!==null && headroom<0){disputed=true;flag('Check','Site demand exceeds the connection','Confirm the import limit, meter boundary and planned load before allocating power.');}
  if(capacity>=1000 && peak!==null && peak<capacity*.01){
    disputed=true;
    flag('Check','Confirm the peak demand units',formatted(peak)+' kW is below 1% of the '+formatted(capacity)+' kW connection. Check kW versus MW and confirm the meters cover the whole facility.');
  }
  if(Number.isFinite(sampled) && base.reportedPeakKW!==null && base.reportedPeakKW>sampled+.01){
    disputed=true;
    flag('Check','Reported peak exceeds the meter data','The reported peak is '+formatted(base.reportedPeakKW)+' kW. The interval maximum is '+formatted(sampled)+' kW. Reconcile the dates and meters.');
  }
  if(row.status==='processing error') flag('Check','Processing needs attention',report?.gaps?.[0]||'Inspect the source data and rerun the assessment.');
  if(capacity===null) flag('Missing','Connection limit','Add a positive import limit and its unit from the service agreement.');
  if(peak===null && !has('interval')) flag('Missing','Peak demand','Enter the highest measured kW and its measurement period for an initial headroom estimate.');
  if(growth===null) flag('Missing','Planned site load','Confirm zero growth or the additional coincident demand in kW.');
  if(!known(a.utility)||!known(a.meters)) flag('Missing','Utility or meter coverage','Identify the serving utility and the buildings included in the meter data.');
  if(!has('proof')||!['Service agreement','Utility-confirmed import limit'].includes(a.basis)) flag('Verify','Capacity evidence','Match the import limit to the utility agreement or confirmation letter.');
  if(!has('interval')) flag('Missing','Annual meter data','Upload a full year of hourly or 15-minute meter readings to size the battery and model ROI.');
  else if(!row.profile && row.status!=='queued' && row.status!=='processing error'){
    const message=report?.gaps?.find(s=>/CSV|timestamp|readings|column|year|interval|continuous|duplicate|meter data/i.test(s));
    flag('Check','Interval file needs review',message||'Supply a supported CSV covering a full year for the same meter boundary.');
  }
  if(!has('bills')) flag('Missing','Utility bills','Provide the last 12 months of bills to check cost and demand charges.');
  if(!known(overrides.energyRate??a.energyRate)||!known(overrides.demandRate??a.demandRate)) flag('Missing','Electricity rates','Confirm both the energy price and monthly demand charge for the financial model.');
  if(!known(a.space)||!known(a.control)) flag('Missing','Site space or control','Confirm the available footprint and who controls the property.');
  if(!known(a.fiber)||!known(a.isp)||a.fiber==='No known fiber') flag('Verify','Fiber connection','Confirm the provider and where fiber reaches the site.');
  if(!known(a.zone)||a.allowed!=='Both permitted') flag(a.allowed==='One or both restricted'?'Check':'Verify','Zoning and permissions','Verify that both data center and battery use are permitted in this district.');
  const hashes=new Map();
  for(const f of files){
    if(f.sha256){const kinds=hashes.get(f.sha256)||new Set();kinds.add(categories[f.kind]||f.kind);hashes.set(f.sha256,kinds);}
    if(/\.(html?|exe|js|sh)$/i.test(f.name)) flag('Verify','Check '+(categories[f.kind]||'document').toLowerCase()+' format',f.name+' — confirm it contains the requested evidence.');
    else if(/white[ _-]?paper|pitch[ _-]?deck|agree[ _-]?to[ _-]?disagree/i.test(f.name) && f.kind!=='interval')
      flag('Verify','Check '+(categories[f.kind]||'document').toLowerCase()+' relevance','The filename “'+f.name+'” suggests it may be unrelated. Open it and confirm.');
  }
  for(const kinds of hashes.values()) if(kinds.size>1) flag('Verify','Identical file in multiple categories',[...kinds].join(' and ')+' contain identical bytes. Check each requested document is present.');
  const priority={Check:0,Missing:1,Verify:2};
  findings.sort((a,b)=>priority[a.level]-priority[b.level]);
  const modeled=report?.scenarios||[];
  const state=row.status==='queued'?'Processing':disputed?'Power inputs need verification':modeled.some(s=>s.finance)?'ROI estimate available':modeled.length?'Capacity modeled':headroom!=null?'Preliminary power screen':'More inputs needed';
  return {state,findings,capacity,peak,growth,headroom,disputed,metered:Number.isFinite(sampled)};
}
