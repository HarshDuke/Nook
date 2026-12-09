function bisect(fn, low, high) {
  const positiveAtLow = fn(low) > 0;
  for (let i = 0; i < 90; i++) {
    const mid = low + (high - low) / 2;
    const value = fn(mid);
    if (value === 0) return mid;
    if ((value > 0) === positiveAtLow) low = mid;
    else high = mid;
  }
  return low + (high - low) / 2;
}

function annualizedIRR(initial, monthly, final, term) {
  if (initial >= 0) return {irr: null, multipleIRRs: false};
  // Solve for the positive monthly discount factor q = 1 / (1 + monthly IRR).
  const cash = [initial, ...Array(term - 1).fill(monthly), final];
  const value = q => q <= 1
    ? cash.reduceRight((sum, flow) => sum * q + flow, 0)
    : cash.reduce((sum, flow) => sum / q + flow, 0); // NPV divided by q^term
  const upperBound = fn => {
    let hi = 1;
    while (fn(hi) < 0 && hi < 2 ** 52) hi *= 2;
    return hi;
  };
  let roots;
  if (final < 0 && monthly > 0) {
    // An exit balloon can make the NPV polynomial rise and then fall.
    const negativeScaledDerivative = q => {
      let scaled = term * final;
      for (let month = 1; month < term; month++) {
        scaled += month * monthly * q ** (month - term);
      }
      return -scaled;
    };
    const peak = bisect(negativeScaledDerivative, 0, upperBound(negativeScaledDerivative));
    const maximum = value(peak);
    if (maximum < 0) return {irr: null, multipleIRRs: false};
    if (maximum === 0) roots = [peak];
    else {
      let hi = peak * 2;
      while (value(hi) > 0 && hi < 2 ** 52) hi *= 2;
      roots = [bisect(value, 0, peak), bisect(value, peak, hi)];
    }
  } else if (final > 0 || (monthly > 0 && final === 0)) {
    const hi = upperBound(value);
    if (value(hi) < 0) return {irr: null, multipleIRRs: false};
    roots = [bisect(value, 0, hi)];
  } else {
    return {irr: null, multipleIRRs: false};
  }
  // Prefer the monthly return closest to the workbook's 8% IRR starting guess.
  const rates = roots.map(q => 1 / q - 1);
  const rate = rates.reduce((best, current) =>
    Math.abs(current - .08) < Math.abs(best - .08) ? current : best);
  return {irr: Math.expm1(12 * Math.log1p(rate)), multipleIRRs: rates.length > 1};
}

function returns(initial, monthly, exit, {cashCosts, fullGPUHours, rent, billableGPUHours, term, requiredReturn}) {
  let cumulative = initial;
  let payback = null;
  for (let month = 1; month <= term && initial < 0; month++) {
    cumulative += monthly + (month === term ? exit : 0);
    if (cumulative >= 0) {
      payback = month;
      break;
    }
  }
  const logMonthlyDiscount = Math.log1p(requiredReturn) / 12;
  const exitDiscount = Math.exp(-term * logMonthlyDiscount);
  const annuity = logMonthlyDiscount === 0 ? term
    : -Math.expm1(-term * logMonthlyDiscount) / Math.expm1(logMonthlyDiscount);
  const requiredRevenue = Math.max(0, cashCosts - (initial + exit * exitDiscount) / annuity);
  return {
    ...annualizedIRR(initial, monthly, monthly + exit, term),
    payback, investedCapital: -initial,
    breakevenUtilization: fullGPUHours > 0 && rent > 0 ? requiredRevenue / (fullGPUHours * rent) : null,
    breakevenRent: billableGPUHours > 0 ? requiredRevenue / billableGPUHours : null,
  };
}

export function studyFinancials({
  rackId, campus, interconnectionMW, maximumUsageMW, debtShare, interestRate,
  commercialUtilization, ratePerGPUHour, residualShare, projectRequiredReturn, equityRequiredReturn,
  loadMode = 'manual', peakShavePct = 0, intervalShavePct, pue,
}, model) {
  const a = model.assumptions;
  projectRequiredReturn ??= a.projectRequiredReturn;
  equityRequiredReturn ??= a.equityRequiredReturn;
  if (![projectRequiredReturn, equityRequiredReturn].every(rate => Number.isFinite(rate) && rate >= 0 && rate <= 1)) {
    throw new Error('Choose annual required returns from 0 to 100%.');
  }
  const activePue = pue ?? a.pue;
  if (!Number.isFinite(activePue) || activePue < 1 || activePue > 2) {
    throw new Error('Choose a PUE between 1.00 and 2.00.');
  }
  const rack = model.racks[rackId];
  const location = model.campuses[campus];
  if (!rack || !location) throw new Error('Choose a supported campus and rack.');
  const electricityRate = location.rate;
  commercialUtilization ??= a.customerUtilization;
  ratePerGPUHour ??= rack.rent;
  residualShare ??= a.residualShare;
  if (![interconnectionMW, maximumUsageMW, debtShare, interestRate].every(Number.isFinite) ||
      interconnectionMW <= 0 || maximumUsageMW < 0 || debtShare < 0 || debtShare > 1 ||
      interestRate < 0 || interestRate > 1) {
    throw new Error('Enter a positive interconnection size, nonnegative usage, and percentages from 0 to 100.');
  }
  if (![commercialUtilization, ratePerGPUHour, residualShare].every(Number.isFinite) ||
      commercialUtilization < 0 || commercialUtilization > 1 || ratePerGPUHour < 0 ||
      residualShare < 0 || residualShare > 1) {
    throw new Error('Enter a nonnegative GPU-hour rate and commercial utilization and residual value from 0 to 100%.');
  }
  const profile = model.battery[campus + '|0'];
  let target, sized, effectiveUsageMW, batteryPowerMW, batteryUsableMWh, annualBatteryLossesMWh, shavingMWh, batteryStatus;
  if (intervalShavePct !== undefined) {
    if (![0, 2].includes(intervalShavePct)) throw new Error('Select either 0% or 2% of host-load intervals.');
    const trace = model.intervalProfiles[campus];
    const shave = intervalShavePct === 2 && interconnectionMW > trace.ceilingMW;
    effectiveUsageMW = shave ? trace.ceilingMW : trace.peakMW;
    const facilityMW = Math.max(0, interconnectionMW - effectiveUsageMW);
    // Enough inverter power to back up Nook, shave the highest peak, and recharge under the ceiling.
    batteryPowerMW = shave ? Math.max(facilityMW, trace.peakMW - trace.ceilingMW, trace.ceilingMW) : facilityMW;
    shavingMWh = shave ? trace.shavingMWh : 0;
    batteryUsableMWh = facilityMW * model.backupHours + shavingMWh;
    annualBatteryLossesMWh = shave ? trace.annualDischargeMWh * (1 / a.batteryEfficiency - 1) : 0;
    sized = batteryPowerMW > 0;
    batteryStatus = shave ? '2% peak shaving' : 'No peak shaving';
  } else {
    target = loadMode === 'profile' ? model.battery[campus + '|' + peakShavePct] : null;
    if (loadMode === 'profile' && !target) throw new Error('Select a valid peak-shave target.');
    sized = target?.feasible && peakShavePct > 0;
    effectiveUsageMW = target ? (sized ? target.gridMW : profile.peakMW) : maximumUsageMW;
    batteryPowerMW = sized ? target.powerMW : 0;
    batteryUsableMWh = sized ? target.usableMWh : 0;
    annualBatteryLossesMWh = sized ? target.lossesMWh : 0;
    shavingMWh = batteryUsableMWh;
    batteryStatus = !target ? 'Manual peak override' : !target.feasible ? 'Target infeasible. Using no battery.'
      : sized ? 'Profile / sized battery' : 'Profile / no battery';
  }
  const batteryCapex = sized
    ? 1000 * (batteryPowerMW * a.batteryPowerCost + batteryUsableMWh * a.batteryEnergyCost)
    : 0;
  const monthlyBatteryOM = sized ? batteryCapex * a.batteryOM / 12 : 0;
  const headroomKW = Math.max(0, interconnectionMW - effectiveUsageMW) * 1000;
  const itKW = headroomKW / activePue;
  const rackKW = itKW * (1 - a.offRackShare) * a.engineeringUtilization;
  const racks = Math.floor(rackKW / rack.powerKW);
  const gpus = racks * rack.gpus;
  const serverCapex = racks * rack.price;
  const designITMW = racks > 0 ? (racks * rack.powerKW + itKW * a.offRackShare) / 1000 : 0;
  const retrofitCapex = designITMW * a.facilityCostPerITMW;
  const capex = serverCapex + retrofitCapex + batteryCapex;
  const debt = capex * debtShare, interest = debt * interestRate / 12;
  const fullGPUHours = gpus * a.availability * a.hoursPerMonth;
  const billableGPUHours = fullGPUHours * commercialUtilization;
  const monthlyRevenue = billableGPUHours * ratePerGPUHour;
  const annualElectricityKWh = headroomKW * a.hoursPerMonth * 12 + annualBatteryLossesMWh * 1000;
  const monthlyElectricity = annualElectricityKWh * electricityRate / 12;
  const monthlyStaffing = itKW / 1000 * a.staffPerITMW * a.salary / 12;
  const cashCosts = monthlyElectricity + monthlyStaffing + monthlyBatteryOM;
  const monthly = monthlyRevenue - cashCosts;
  const residual = serverCapex * residualShare;
  const breakevenBasis = {cashCosts, fullGPUHours, rent: ratePerGPUHour, billableGPUHours, term: a.term};
  return {
    rack, electricityRate, pue: activePue, headroomKW, itKW, rackKW, racks, gpus, capex, debt, interest,
    effectiveUsageMW, batteryPowerMW, batteryUsableMWh, annualBatteryLossesMWh,
    batteryStatus, shavingMWh,
    designITMW, serverCapex, retrofitCapex, batteryCapex, monthlyBatteryOM,
    billableGPUHours, monthlyRevenue, monthlyElectricity, monthlyStaffing, residual,
    fullGPUHours, ratePerGPUHour, commercialUtilization, annualElectricityKWh,
    annualOperatingCosts: cashCosts * 12, yearlyProjectCashFlow: monthly * 12,
    monthlyDepreciation: serverCapex / a.depreciationMonths +
      (sized ? batteryCapex / a.batteryDepreciationMonths : 0),
    project: returns(-capex, monthly, residual, {...breakevenBasis, requiredReturn: projectRequiredReturn}),
    equity: returns(debt - capex, monthly - interest, residual - debt, {
      ...breakevenBasis, cashCosts: cashCosts + interest, requiredReturn: equityRequiredReturn,
    }),
  };
}

// Each row is a cash flow to the project before financing and to equity after financing.
export function cashFlowSteps(result, period) {
  if (period === 'investment') {
    return [
      ['Server capex', -result.serverCapex, -result.serverCapex],
      ['Facility CapEx', -result.retrofitCapex, -result.retrofitCapex],
      ['Battery capex', -result.batteryCapex, -result.batteryCapex],
      ['Debt funding', null, result.debt],
    ];
  }
  const steps = [
    ['GPU rental revenue', result.monthlyRevenue, result.monthlyRevenue],
    ['Electricity', -result.monthlyElectricity, -result.monthlyElectricity],
    ['Staffing', -result.monthlyStaffing, -result.monthlyStaffing],
    ['Fixed battery O&M', -result.monthlyBatteryOM, -result.monthlyBatteryOM],
    ['Interest expense', null, -result.interest],
  ];
  if (period === 'exit') {
    steps.push(
      ['Server residual proceeds', result.residual, result.residual],
      ['Debt principal repaid', null, -result.debt],
    );
  }
  return steps;
}

export function cashFlowPeriods(result, termMonths) {
  const periods = [{label: 'Year 0', stage: 'investment', rows: cashFlowSteps(result, 'investment')}];
  for (let start = 1; start < termMonths; start += 12) {
    const months = Math.min(12, termMonths - start);
    const rows = cashFlowSteps(result, 'operation').map(([label, project, equity]) =>
      [label, project === null ? null : project * months, equity * months]);
    periods.push({label: 'Year ' + (1 + (start - 1) / 12), stage: 'operation', start, months, rows});
  }
  periods.push({label: 'Exit', stage: 'exit', rows: cashFlowSteps(result, 'exit')});
  return periods;
}
