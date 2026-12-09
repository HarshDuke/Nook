import {generateSite} from '../examples/skyharbour-two-sites/generate.mjs';
import {generateSkyHarbour, PARAMETERS} from '../examples/skyharbour/generate.mjs';
import {siteScenarios} from '../src/capacity/site-scenarios.mjs';

const parameters = {...PARAMETERS, pue:1.25};
const profiles = {}, traces = {};
for (const code of ['SGR','BNA','DVT','OPF','SWF']) {
  const sample = code === 'SWF' ? generateSkyHarbour('electrified') : generateSite(code.toLowerCase());
  if(code!=="SWF")sample.data.load=sample.data.load.map(Math.round);
  profiles[code]=siteScenarios(sample.data,{...parameters,capacity:sample.assumptions?.assumedConnectionKW ?? parameters.capacity});
  traces[code]={start:sample.data.dates[0],dt:sample.data.dt,load:sample.data.load};
  if(code!=='SWF'){
    const pack=g=>({load:g.data.load.map(Math.round), motor:g.rows.map(row=>Math.round(row.components.doorMotor*g.normalizationFactor))});
    traces[code].motor=pack(sample).motor;
    traces[code].history={};
    for(const year of [2023,2024])traces[code].history[year]=pack(generateSite(code.toLowerCase(),year));
  }

}
const groups = {
  'Operating':['SGR|Sugar Land Regional, TX','BNA|Nashville International, TN','OPF|Miami-Opa locka Executive, FL','SJC|San José Mineta International, CA','CMA|Camarillo, CA','DVT|Phoenix Deer Valley, AZ','ADS|Addison, TX','APA|Centennial, CO'],
  'Construction':['BDL|Bradley International, CT','SLC|Salt Lake City International, UT','POU|Hudson Valley Regional, NY','ORL|Orlando Executive, FL'],
  'Preconstruction':['IAD|Washington Dulles International, VA','TTN|Trenton–Mercer, NJ','PWK|Chicago Executive, IL'],
  'Development':['SWF|New York Stewart International, NY','HIO|Portland–Hillsboro, OR','LGB|Long Beach, CA','FTW|Fort Worth Meacham International, TX'],
  'Ground lease approved':['VNY Woodley|Van Nuys · 7701 Woodley Avenue, CA','VNY Hart|Van Nuys · 16425 Hart Street, CA'],
  'Earlier rental · current status unverified':['BFI|King County International / Boeing Field, WA'],
  'Proposed · county agenda':['F45|North Palm Beach County General Aviation, FL']
};
const leaseAcres = {ADS:12.5, BDL:8, CMA:17.1, APA:19.7, PWK:15, FTW:4.5, HIO:13.2, POU:7.1, LGB:17.1, OPF:22.6, BNA:15.2, SWF:26, ORL:20, DVT:15.4, SLC:8.4, SJC:6.5, SGR:4.1, TTN:11.8, IAD:30};
const sites = Object.entries(groups).flatMap(([status, rows])=>rows.map(row=>{
  const [code, name]=row.split('|');
  return {code, name, status, acres:leaseAcres[code], profile:profiles[code] ? code : 'SGR'};
}));
console.log(JSON.stringify({parameters, profiles, sites, traces}));
