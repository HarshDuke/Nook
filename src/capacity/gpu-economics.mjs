// Input scenario is one result from the existing chronological capacity model.
// Annual amounts are USD. Power is kW, energy is kWh.
export function gpuEconomics(scenario, assumptions) {
  const {annualHours=8760, it, facility, energyKWh, demandKWMonths, unmetKWh, capex} = scenario;
  const {pue, systemKW, gpusPerSystem, externalITShare, utilization, availability,
    gpuHourRate, installedSystemPrice, lifeYears, residualShare, electricityRate,
    demandRate, annualOperatingCosts} = assumptions;
  if (![8760,8784].includes(annualHours)) throw Error("Annual GPU economics requires a full year.");
  const nonnegative = [it, facility, energyKWh, demandKWMonths, unmetKWh, capex,
    gpuHourRate, installedSystemPrice, electricityRate, demandRate];
  if (!annualOperatingCosts || typeof annualOperatingCosts !== 'object' || Array.isArray(annualOperatingCosts)) throw Error('Provide annual operating costs by category.');
  nonnegative.push(...Object.values(annualOperatingCosts));
  if (!nonnegative.every(n=>Number.isFinite(n) && n>=0)) throw Error('Costs and physical quantities must be finite and nonnegative.');
  if (![externalITShare,utilization,availability,residualShare].every(n=>Number.isFinite(n)&&n>=0&&n<=1)) throw Error('Shares must be between zero and one.');
  if (![lifeYears,systemKW,pue].every(n=>Number.isFinite(n)&&n>0) || pue<1 || !Number.isInteger(gpusPerSystem) || gpusPerSystem<1) throw Error('Check hardware, PUE and depreciation inputs.');
  if (Math.abs(facility-it*pue)>0.01) throw Error('Re-run the capacity simulation with the selected PUE.');
  const systems=Math.floor(it*(1-externalITShare)/systemKW);
  const gpus=systems*gpusPerSystem;
  // Proportional curtailment approximates partial IT load shedding. Availability
  // describes additional hardware/service outages, excluding modeled shortfalls.
  const servedShare=facility ? 1-unmetKWh/(facility*annualHours) : 0;
  if (servedShare<0) throw Error('Unmet energy exceeds annual demand.');
  const availableGPUHours=gpus*annualHours*servedShare*availability;
  const billedGPUHours=availableGPUHours*utilization;
  const revenue=billedGPUHours*gpuHourRate;
  const electricity=energyKWh*electricityRate+demandKWMonths*demandRate;
  const cashCost=electricity+Object.values(annualOperatingCosts).reduce((a,b)=>a+b,0);
  const hardwareCost=systems*installedSystemPrice;
  const investment=capex+hardwareCost;
  const depreciation=hardwareCost*(1-residualShare)/lifeYears;
  const contribution=revenue-cashCost;
  return {systems,gpus,billedGPUHours,revenue,electricity,cashCost,hardwareCost,investment,
    depreciation,contribution,afterHardwareDepreciation:contribution-depreciation,
    cashReturn:investment ? contribution/investment : null,
    returnAfterHardwareDepreciation:investment ? (contribution-depreciation)/investment : null,
    breakEvenUtilization:availableGPUHours*gpuHourRate ? cashCost/(availableGPUHours*gpuHourRate) : null};
}
