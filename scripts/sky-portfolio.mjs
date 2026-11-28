import {generateSite} from '../examples/skyharbour-two-sites/generate.mjs';
import {generateSkyHarbour, PARAMETERS} from '../examples/skyharbour/generate.mjs';
import {analyze} from '../src/capacity/model.mjs';

const parameters = {...PARAMETERS, pue:1.3};
const profiles = {};
for (const code of ['SGR','BNA','SWF']) {
  const sample = code === 'SWF' ? generateSkyHarbour('electrified') : generateSite(code.toLowerCase());
  const {scenarios, hours, minRaw} = analyze(sample.data, parameters, {includeTraces:false});
  profiles[code] = scenarios.map((s, i) => {
    // The unbuffered baseline must fit every interval of the year.
    const facility = i ? s.facility : minRaw * (1 - parameters.margin / 100);
    const it = facility / parameters.pue;
    return {facility, it, battery:s.power, energy:s.energy, capex:it*parameters.dcCapex+s.battCapex+parameters.enabling,
      energyKWh:i ? s.energyExtra : facility*hours,
      demandKWMonths:i ? (s.bill-s.energyExtra*parameters.energyRate)/parameters.demandRate : facility*12,
      otherOpex:it*parameters.opex+parameters.lease+s.battCapex*parameters.battOM/100,
      batteryCapex:s.battCapex, badDays:i ? s.dispatch.badDays : 0, unmetKWh:i ? s.dispatch.unmetEnergy : 0,
      shortfallHours:i ? s.dispatch.shortfallHours : 0, sameTargetNoBattery:scenarios[0].it};
  });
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
console.log(JSON.stringify({parameters, profiles, sites}));
