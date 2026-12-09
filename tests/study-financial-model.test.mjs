import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cashFlowPeriods, cashFlowSteps, studyFinancials} from '../public/nook-studies/financial-model.js';

const model = {
  assumptions: {
    facilityCostPerITMW: 10000000, pue: 1.2, engineeringUtilization: .8, offRackShare: .1, customerUtilization: .8,
    projectRequiredReturn: .12, equityRequiredReturn: .18,
    availability: .95, hoursPerMonth: 720, staffPerITMW: .25, salary: 100000,
    term: 36, depreciationMonths: 36, residualShare: .2,
    batteryPowerCost: 300, batteryEnergyCost: 200, batteryDepreciationMonths: 100, batteryOM: .02,
  },
  racks: {
    h100: {gpus: 16, powerKW: 30, price: 1000000, rent: 4},
    b200: {gpus: 24, powerKW: 40, price: 2000000, rent: 6},
  },
  campuses: {test: {cost: 8000000, rate: .1}},
  retrofitCases: {test: .5},
  defaults: {retrofitCase: 'test'},
  battery: {
    'test|0': {peakMW: 5, gridMW: 5, feasible: true},
    'test|20': {peakMW: 5, gridMW: 4, powerMW: 1, usableMWh: 2, lossesMWh: 4, feasible: true},
    'test|100': {peakMW: 5, gridMW: 0, feasible: false},
  },
};
const base = {
  rackId: 'b200', campus: 'test', interconnectionMW: 10, maximumUsageMW: 5,
  debtShare: .5, interestRate: .08, loadMode: 'profile', peakShavePct: 20,
};
const calculate = inputs => studyFinancials({...base, ...inputs}, model);

test('battery sizing, retrofit capex and server-only residual reconcile', () => {
  const result = calculate();
  assert.equal(result.effectiveUsageMW, 4);
  assert.equal(result.batteryCapex, 700000);
  assert.equal(result.capex, result.serverCapex + result.retrofitCapex + result.batteryCapex);
  assert.equal(result.residual, .2 * result.serverCapex);
  assert.ok(result.retrofitCapex > 0);
  const infeasible = calculate({peakShavePct: 100});
  assert.equal(infeasible.effectiveUsageMW, 5);
  assert.equal(infeasible.batteryCapex, 0);
});

test('financing and commercial inputs affect their respective returns', () => {
  const baseline = calculate();
  const higherRate = calculate({interestRate: .1});
  assert.deepEqual(higherRate.project, baseline.project);
  assert.ok(higherRate.equity.breakevenRent > baseline.equity.breakevenRent);
  assert.ok(calculate({commercialUtilization: .4}).monthlyRevenue < baseline.monthlyRevenue);
  assert.ok(calculate({ratePerGPUHour: 8}).monthlyRevenue > baseline.monthlyRevenue);
  assert.notEqual(calculate({rackId: 'h100'}).racks, baseline.racks);
  assert.equal(calculate({debtShare: 1}).equity.irr, null);
});

test('lifetime breakeven rent and utilization bring discounted cash flows to zero', () => {
  for (const [projectRequiredReturn, equityRequiredReturn] of [[0, 0], [.12, .18], [.16, .25]]) {
    const settings = {projectRequiredReturn, equityRequiredReturn};
    const baseline = calculate(settings);
    for (const [basis, column, rate] of [['project', 1, projectRequiredReturn], ['equity', 2, equityRequiredReturn]]) {
      for (const driver of ['ratePerGPUHour', 'commercialUtilization']) {
        const threshold = driver === 'ratePerGPUHour' ? baseline[basis].breakevenRent : baseline[basis].breakevenUtilization;
        const result = calculate({...settings, [driver]: threshold});
        const cash = stage => cashFlowSteps(result, stage).reduce((sum, row) => sum + (row[column] ?? 0), 0);
        const npv = cash('investment') + Array.from({length: model.assumptions.term}, (_, index) =>
          cash(index === model.assumptions.term - 1 ? 'exit' : 'operation') / (1 + rate) ** ((index + 1) / 12))
          .reduce((sum, discountedCash) => sum + discountedCash, 0);
        assert.ok(Math.abs(npv) < .00001, `${basis} ${driver} NPV: ${npv}`);
      }
    }
  }
  assert.equal(calculate({commercialUtilization: 0}).project.breakevenRent, null);
  assert.equal(calculate({ratePerGPUHour: 0}).equity.breakevenUtilization, null);
});

test('waterfall totals reconcile at investment, during operations and at exit', () => {
  const result = calculate();
  const total = (period, column) => cashFlowSteps(result, period)
    .reduce((sum, row) => sum + (row[column] ?? 0), 0);
  assert.equal(total('investment', 1), -result.capex);
  assert.equal(total('investment', 2), result.debt - result.capex);
  assert.equal(total('operation', 2), total('operation', 1) - result.interest);
  assert.ok(Math.abs(total('exit', 2) - (total('operation', 2) + result.residual - result.debt)) < 1e-6);
});


test('facility allowance follows installed IT MW independently of legacy retrofit selection', () => {
  const base = calculate();
  const expected = (base.racks * base.rack.powerKW + base.itKW * model.assumptions.offRackShare) * 10000;
  assert.equal(base.retrofitCapex, expected);
  for (const retrofitCase of ['Reuse with hookups', 'Targeted upgrades', 'Major upgrades']) {
    assert.deepEqual(calculate({retrofitCase}), base);
  }
  assert.equal(calculate({interconnectionMW: 1}).retrofitCapex, 0);
});

test('annual timeline assigns the last operating month to exit exactly once', () => {
  const result = calculate();
  const periods = cashFlowPeriods(result, 60);
  assert.deepEqual(periods.filter(p => p.stage === 'operation').map(p => p.months), [12,12,12,12,11]);
  for (const basis of [1,2]) {
    const sum = rows => rows.reduce((n,row) => n + (row[basis] ?? 0), 0);
    const expected = sum(cashFlowSteps(result, 'investment')) + 59 * sum(cashFlowSteps(result, 'operation')) + sum(cashFlowSteps(result, 'exit'));
    assert.ok(Math.abs(periods.reduce((n,p) => n + sum(p.rows), 0) - expected) < .00001);
  }
});

test('interval scenarios reserve five hours separately from peak shaving', async () => {
  const {readFile} = await import('node:fs/promises');
  const snapshot = JSON.parse(await readFile(new URL('../src/portal/study-model.json', import.meta.url)));
  for (const [intervalShavePct, power, energy, cash] of [
    [0, 4, 20, 46570306], [2, 7.172, 43.73875, 82343345],
  ]) {
    const result = studyFinancials({...snapshot.defaults, campus:'SGR', maximumUsageMW:6, intervalShavePct}, snapshot);
    assert.ok(Math.abs(result.batteryPowerMW - power) < 1e-8);
    assert.ok(Math.abs(result.batteryUsableMWh - energy) < 1e-8);
    assert.ok(Math.abs(result.batteryUsableMWh - result.shavingMWh - 5 * power) < 1e-8);
    assert.equal(Math.round(result.yearlyProjectCashFlow), cash);
    assert.equal(result.project.payback, 28);
  }
});
