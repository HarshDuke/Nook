import { siteScenarios } from '../capacity/site-scenarios.mjs';
import { gpuEconomics } from '../capacity/gpu-economics.mjs';

export const version = 'site-screen/1';
const number = value => value == null || String(value).trim() === '' ? null : Number(value);

// Capacity Lab screening assumptions and the GB200 NVL72 configuration used in Studies.
export const defaults = {
  pue:1.3, margin:5, growth:0, targetDays:99, batteryBasis:'site_connection',
  lowPct:10, normalPct:25, highPct:50, lowHours:4, normalHours:4, highHours:4,
  efficiency:85, depth:80, retention:80, dcCapex:6500, opex:180,
  battEnergy:250, battPower:250, battFixed:50000, battOM:3, lease:20000, enabling:150000,
  rent:150, occupancy:90, years:10, discount:10, refreshYear:8, refreshPct:50, alternative:0, delay:0
};
const hardware = {systemKW:120, gpusPerSystem:72, externalITShare:.1, utilization:1,
  availability:1, gpuHourRate:8, installedSystemPrice:3200000, lifeYears:4, residualShare:0};

export function screenAnswers(a) {
  const cap = number(a.capacity), peak = number(a.peak);
  const capacityKW = cap > 0 && ['kW','MW'].includes(a.unit) ? cap*(a.unit==='MW'?1000:1) : null;
  const futureKW = a.growth==='None planned' ? 0 : a.growth==='Expansion planned' ? number(a.extra) : null;
  const headroomKW = [capacityKW,peak,futureKW].every(Number.isFinite) ? capacityKW-peak-futureKW : null;
  return {capacityKW,reportedPeakKW:peak,futureKW,headroomKW};
}

// Inputs are consecutive exports for the same metered load. Never sum overlapping meters.
export function normalizeIntervals(exports) {
  const readings = [];
  for (const {name,text} of exports) {
    const lines = text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
    const cells = line => line.split(',').map(s=>s.trim().replace(/^"(.*)"$/,'$1'));
    const header = cells(lines.shift()).map(s=>s.toLowerCase());
    const ti = header.findIndex(s=>['timestamp','datetime','date_time'].includes(s));
    const li = header.findIndex(s=>['load_kw','load_mw','load_kwh'].includes(s));
    if (ti<0 || li<0) throw Error(name+' needs timestamp and load_kw, load_mw, or load_kwh columns.');
    for (const line of lines) {
      const row=cells(line), stamp=row[ti], raw=row[li];
      if (!stamp || !/(Z|[+-]\d\d:\d\d)$/i.test(stamp)) throw Error(name+' needs a UTC offset on each timestamp.');
      const ts=Date.parse(stamp), value=number(raw);
      if (!Number.isFinite(ts)||!Number.isFinite(value)||value<0) throw Error(name+' contains an invalid time or load.');
      readings.push({ts,value,unit:header[li],stamp});
      if (readings.length>72000) throw Error('Use up to two years of hourly or 15-minute readings.');
    }
  }
  if (readings.length<2) throw Error('Supply hourly or 15-minute readings for at least one full year.');
  readings.sort((a,b)=>a.ts-b.ts);
  const interval=readings[1].ts-readings[0].ts;
  if (![900000,3600000].includes(interval)) throw Error('Use hourly or 15-minute data from one meter boundary. Check duplicate timestamps.');
  if (readings.some((r,i)=>i && r.ts-readings[i-1].ts!==interval)) throw Error('Meter data contains a gap or overlapping timestamp.');
  // Use a fixed meter-clock offset so DST never duplicates or drops load intervals.
  const suffix=readings[0].stamp.match(/([+-])(\d\d):(\d\d)$/);
  const offsetMinutes=suffix?(suffix[1]==='-'?-1:1)*(60*Number(suffix[2])+Number(suffix[3])):0;
  const shift=offsetMinutes*60000, start=readings[0].ts+shift, end=readings.at(-1).ts+shift+interval;
  const cutoff=new Date(end);
  const finish=Date.UTC(cutoff.getUTCFullYear(),cutoff.getUTCMonth(),1);
  const begin=Date.UTC(cutoff.getUTCFullYear()-1,cutoff.getUTCMonth(),1);
  if (begin<start || (begin-start)%interval) throw Error('A continuous 12-month period beginning on the first of a month is needed for annual ROI.');
  const selected=readings.slice((begin-start)/interval,(finish-start)/interval), dt=interval/3600000;
  return {dt,offsetMinutes,startUTC:new Date(begin-shift).toISOString(),endUTC:new Date(finish-shift).toISOString(),
    modelStart:new Date(begin).toISOString(),load:selected.map(r=>r.value*(r.unit==='load_mw'?1000:r.unit==='load_kwh'?1/dt:1))};
}

export function evaluateSite(a, files, profile, issue, overrides={}) {
  const inputs=screenAnswers(a), gaps=[];
  inputs.capacityKW=overrides.capacityKW??inputs.capacityKW;
  inputs.futureKW=overrides.futureKW??inputs.futureKW;
  inputs.headroomKW=[inputs.capacityKW,inputs.reportedPeakKW,inputs.futureKW].every(Number.isFinite)
    ? inputs.capacityKW-inputs.reportedPeakKW-inputs.futureKW : null;
  const equipment={...hardware,gpuHourRate:overrides.gpuHourRate??hardware.gpuHourRate,
    utilization:(overrides.utilizationPct??(100*hardware.utilization))/100};
  if (inputs.capacityKW==null) gaps.push('Provide the utility import limit and its units.');
  if (inputs.futureKW==null) gaps.push('Confirm planned load growth, including coincident kW.');
  if (!['Service agreement','Utility-confirmed import limit'].includes(a.basis)||!files.includes('proof')) gaps.push('Verify the import limit against a utility document.');
  if (!a.meters||!a.space) gaps.push('Confirm the meter boundary and available space.');
  if (!a.isp||!a.fiber||a.fiber==='Unknown'||a.fiber==='No known fiber') gaps.push('Confirm a viable fiber connection.');
  if (!a.zone||a.allowed!=='Both permitted') gaps.push('Review zoning and required approvals.');
  const energyRate=overrides.energyRate??number(a.energyRate), demandRate=overrides.demandRate??number(a.demandRate);
  if (energyRate===null||demandRate===null) gaps.push('Confirm electricity and demand rates for ROI.');
  if (!profile) gaps.push(issue || 'Annual interval data is needed for battery sizing and ROI.');
  const result={version,inputs,gaps,scenarios:[],assumptions:{...defaults,hardware:equipment,annualLabor:250000,energyRate,demandRate}};
  if (!profile||inputs.capacityKW==null||inputs.futureKW==null) return result;
  const peak=profile.load.reduce((a,b)=>Math.max(a,b),0);
  Object.assign(inputs,{measuredPeakKW:peak,headroomKW:inputs.capacityKW-peak-inputs.futureKW,
    startUTC:profile.startUTC,endUTC:profile.endUTC,intervalMinutes:profile.dt*60,readings:profile.load.length});
  if (inputs.reportedPeakKW>peak+0.01) {gaps.push('Reported peak exceeds the interval maximum. Reconcile meter coverage before sizing.');return result;}
  if (inputs.headroomKW<0) {gaps.push('Planned site demand exceeds the connection.');return result;}
  const p={...defaults,capacity:inputs.capacityKW,future:inputs.futureKW,energyRate:energyRate??0,demandRate:demandRate??0};
  const start=Date.parse(profile.modelStart), dates=profile.load.map((_,i)=>new Date(start+i*profile.dt*3600000).toISOString());
  const physical=siteScenarios({load:profile.load,dt:profile.dt,dates,synthetic:false},p);
  result.scenarios=physical.map((s,i)=>{
    const row={name:['No battery','Low battery','Moderate battery','High battery'][i],itKW:s.it,facilityKW:s.facility,
      batteryKW:s.battery,batteryKWh:s.energy,energyKWh:s.energyKWh,unmetKWh:s.unmetKWh};
    if (energyRate!==null && demandRate!==null) {
      const finance=gpuEconomics(s,{...equipment,pue:p.pue,electricityRate:energyRate,demandRate,
        annualOperatingCosts:{operations:s.otherOpex,labor:250000}});
      row.finance=finance;
    }
    return row;
  });
  return result;
}
