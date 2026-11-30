import {analyze} from './model.mjs';
export function siteScenarios(data,parameters){
  const {scenarios, hours, minRaw} = analyze(data, parameters, {includeTraces:false});
  return scenarios.map((s, i) => {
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
