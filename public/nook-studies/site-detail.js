import {cashFlowPeriods, studyFinancials} from './financial-model.js';
import {comparisonWaterfall} from './comparison-waterfall.js';
import {mountEnergyHistory} from './energy-history.js';

const {sites, workbookModel, traces} = JSON.parse(document.querySelector('#data').textContent);
const $ = id => document.getElementById(id);

function mountStudy() {
  const {assumptions, racks: rackUnits, defaults: modelDefaults} = workbookModel;
  const form = $('study-inputs');
  const campus = $('campus');
  const rememberedInputs = new Map();
  const dollars = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 0});
  const price = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 2});
  const numbers = new Intl.NumberFormat('en-US', {maximumFractionDigits: 2});
  const ratio = new Intl.NumberFormat('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const percent = new Intl.NumberFormat('en-US', {style: 'percent', maximumFractionDigits: 1});
  const sliders = [
    ['connection', ' MW'], ['pue', 'ratio'], ['debt', '%'], ['interest', '%'],
    ['utilization', '%'], ['gpu-rate', '$'], ['residual', '%'],
    ['project-return', '%'], ['equity-return', '%'],
  ];
  const chip = form.elements.namedItem('chip');
  const batteryUse = form.elements.namedItem('battery-use');
  let selectedPeriod = 0;
  async function loadEnergyProfile(code) {
    const trace = traces?.[code];
    if (!trace) throw new Error('Could not load the campus energy profile.');
    return {
      ...Object.fromEntries(Object.entries(trace.history).map(([year, data]) => [year, data.load])),
      [trace.start.slice(0, 4)]: trace.load,
    };
  }
  const updateEnergyHistory = traces
    ? mountEnergyHistory($('campus-energy'), loadEnergyProfile, assumptions.batteryEfficiency)
    : null;

  for (const site of sites) campus.add(new Option(site.name, site.code));
  const initialCampus = new URLSearchParams(location.search).get('campus');
  if (sites.some(site => site.code === initialCampus)) campus.value = initialCampus;

  const defaultChip = modelDefaults.rackId;
  const defaults = {
    chip: defaultChip, batteryUse: '0',
    ...Object.fromEntries(sliders.map(([id]) => [id, $(id).defaultValue])),
    connection: modelDefaults.interconnectionMW,
    debt: modelDefaults.debtShare * 100,
    interest: modelDefaults.interestRate * 100,
    utilization: assumptions.customerUtilization * 100,
    residual: assumptions.residualShare * 100,
    'gpu-rate': rackUnits[defaultChip].rent,
    pue: workbookModel.pueCases.Base,
    'project-return': assumptions.projectRequiredReturn * 100,
    'equity-return': assumptions.equityRequiredReturn * 100,
  };
  const pueButtons = [];
  $('pue-row').hidden = false;
  const pue = $('pue');
  for (const [name, value] of Object.entries(workbookModel.pueCases)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name + ' ' + ratio.format(value);
    button.style.left = ((value - Number(pue.min)) / (Number(pue.max) - Number(pue.min))) * 100 + '%';
    button.addEventListener('click', () => {
      pue.value = value;
      pue.dispatchEvent(new Event('input', {bubbles: true}));
    });
    pueButtons.push({button, value});
    $('pue-markers').append(button);
  }

  function detailList(id, rows) {
    const list = $(id);
    list.replaceChildren();
    for (const [label, value, explanation, isComponent] of rows) {
      const term = document.createElement('dt');
      term.textContent = label;
      if (explanation) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'assumption-info';
        button.textContent = 'i';
        button.setAttribute('aria-label', 'About ' + label);
        const tip = document.createElement('span');
        tip.id = 'tip-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        tip.className = 'assumption-tip';
        tip.setAttribute('role', 'tooltip');
        tip.textContent = explanation;
        button.setAttribute('aria-describedby', tip.id);
        button.addEventListener('click', () => button.focus());
        button.addEventListener('keydown', event => { if (event.key === 'Escape') button.blur(); });
        term.append(button, tip);
      }
      const description = document.createElement('dd');
      description.textContent = value;
      if (isComponent) {
        term.className = 'calculation-component';
        description.className = 'calculation-component';
      }
      list.append(term, description);
    }
  }

  function format(value, formatter) {
    return Number.isFinite(value) ? formatter.format(value) : '—';
  }

  function renderReturns(basis, result) {
    $(basis + '-irr').textContent = format(result?.irr, percent);
    $(basis + '-payback').textContent = result?.payback
      ? result.payback + (result.payback === 1 ? ' month' : ' months')
      : result?.investedCapital > 0 ? 'Not within 5 years' : '—';
    $(basis + '-utilization').textContent = format(result?.breakevenUtilization, percent);
    $(basis + '-rent').textContent = format(result?.breakevenRent, price);
  }

  function currentSettings() {
    return {
      rackId: chip.value, campus: campus.value,
      interconnectionMW: $('connection').valueAsNumber,
      maximumUsageMW: workbookModel.intervalProfiles[campus.value].peakMW,
      debtShare: $('debt').valueAsNumber / 100,
      interestRate: $('interest').valueAsNumber / 100,
      commercialUtilization: $('utilization').valueAsNumber / 100,
      ratePerGPUHour: $('gpu-rate').valueAsNumber,
      residualShare: $('residual').valueAsNumber / 100,
      loadMode: 'profile',
      intervalShavePct: Number(batteryUse.value),
      pue: $('pue').valueAsNumber,
      projectRequiredReturn: $('project-return').valueAsNumber / 100,
      equityRequiredReturn: $('equity-return').valueAsNumber / 100,
    };
  }

  const downloadForm = $('download-form');
  downloadForm?.addEventListener('submit', () => {
    downloadForm.elements.namedItem('settings').value = JSON.stringify(currentSettings());
  });

  function renderCashFlow(result) {
    $('cash-flow-content').hidden = !result;
    if (!result) return;
    const periods = cashFlowPeriods(result, assumptions.term);
    const titles = ['Unlevered', 'Levered (' + $('debt').valueAsNumber + '% debt)'];
    $('equity-chart-title').textContent = titles[1];
    const charts = [$('project-periods'), $('equity-periods')];
    const totals = [1, 2].map(column => periods.map(({rows}) =>
      rows.reduce((sum, row) => sum + (row[column] ?? 0), 0)));
    const max = Math.max(0, ...totals.flat());
    const range = max - Math.min(0, ...totals.flat()) || 1;
    const compact = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1});
    function select(index) {
      selectedPeriod = index;
      const period = periods[index];
      for (const chart of charts) {
        Array.from(chart.children).forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
      }
      $('period-heading').textContent = period.stage === 'operation' ? period.label + ' · Operations'
        : period.stage === 'investment' ? 'Initial investment' : 'Exit month';
      $('period-description').textContent = period.stage === 'operation'
        ? 'Months ' + period.start + '–' + (period.start + period.months - 1) + ' of operations.'
        : period.stage === 'investment' ? 'Month 0 · Upfront capital and debt funding.'
        : 'Month ' + assumptions.term + ' · Final operating cash flow, server sale and debt repayment.';
      $('period-waterfall').replaceChildren(comparisonWaterfall({
        accessibleLabel: $('period-heading').textContent + ' cash flow in US dollars', rows: period.rows,
        titles,
      }));
    }
    charts.forEach((chart, basis) => {
      chart.style.setProperty('--zero', (max / range * 100) + '%');
      chart.replaceChildren(...periods.map((period, i) => {
        const value = totals[basis][i];
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'period-button';
        button.dataset.stage = period.stage;
        button.setAttribute('aria-controls', 'period-detail');
        button.setAttribute('aria-label', titles[basis] + ', ' + period.label + ', ' + dollars.format(value));
        button.style.setProperty('--top', (max - Math.max(value, 0)) / range * 100 + '%');
        button.style.setProperty('--height', Math.abs(value) / range * 100 + '%');
        button.innerHTML = '<span class="period-plot"><span class="period-bar"></span></span><span class="period-label"></span><span class="period-amount"></span><span aria-hidden="true" class="period-arrow">↓</span>';
        button.querySelector('.period-label').textContent = period.label;
        button.querySelector('.period-amount').textContent = compact.format(value);
        button.addEventListener('click', () => select(i));
        return button;
      }));
    });
    select(selectedPeriod);
  }

  function render() {
    for (const [id, unit] of sliders) {
      const input = $(id);
      const value = unit === '$' ? price.format(input.valueAsNumber)
        : unit === 'ratio' ? ratio.format(input.valueAsNumber)
          : numbers.format(input.valueAsNumber) + unit;
      $(id + '-value').textContent = value;
      input.setAttribute('aria-valuetext', value);
    }
    for (const {button, value} of pueButtons) {
      button.setAttribute('aria-pressed', String(value === $('pue').valueAsNumber));
    }
    const issues = [];
    let result;
    if (!form.checkValidity()) {
      issues.push('Enter a positive interconnection size, nonnegative usage, and percentages from 0 to 100.');
    } else {
      result = studyFinancials(currentSettings(), workbookModel);
      if (result.headroomKW === 0) issues.push('Maximum usage leaves no interconnection capacity available for racks.');
      else if (result.racks === 0) issues.push('Available capacity is too small for one rack of the selected type.');
      else if (result.equity.investedCapital === 0) issues.push('At 100% debt, equity IRR and payback are undefined because there is no initial equity investment.');
    }
    $('status').textContent = issues.join(' ');
    $('battery-status').textContent = result
      ? (result.shavingMWh > 0 ? 'Shaves the highest 2% of site-load intervals' : result.batteryStatus) + ' · ' + numbers.format(result.effectiveUsageMW) + ' MW effective grid load' +
        (result.batteryPowerMW > 0
          ? ' · ' + numbers.format(result.batteryPowerMW) + ' MW / ' +
            numbers.format(result.batteryUsableMWh) + ' MWh usable battery'
          : '')
      : '';
    $('capex').textContent = format(result?.capex, dollars);
    $('deployment').textContent = result
      ? `${numbers.format(result.racks)} ${result.racks === 1 ? 'rack' : 'racks'} · ${numbers.format(result.gpus)} GPUs · ${numbers.format(result.headroomKW / 1000)} MW facility headroom`
      : '';
    renderReturns('project', result?.project);
    $('headline-payback').textContent = $('project-payback').textContent;
    $('yearly-cash-flow').textContent = format(result?.yearlyProjectCashFlow, dollars);
    renderReturns('equity', result?.equity);
    renderCashFlow(result);
    updateEnergyHistory?.(campus.value, result);

    const notes = [];
    if (result?.equity.investedCapital > 0 && result.equity.irr === null) notes.push('The modeled equity cash flows have no calculable IRR.');
    if (result?.project.breakevenUtilization > 1 || result?.equity.breakevenUtilization > 1) notes.push('Breakeven above 100% utilization means the selected GPU-hour rate cannot meet the required return at full capacity.');
    $('returns-note').textContent = notes.join(' ');

    const a = assumptions;
    detailList('assumptions', [
      ['Availability', percent.format(a.availability), 'Share of modeled hours the GPUs are available to rent. Commercial utilization is applied to these available hours.'],
      ['Engineering utilization', percent.format(a.engineeringUtilization), 'Share of rack power capacity used when sizing the deployment. The model rounds down to whole racks.'],
      ['Power usage effectiveness (PUE)', format(result?.pue, ratio), 'Total facility power divided by IT power. At a PUE of 1.40, delivering 1 MW to IT requires 1.40 MW at the facility.'],
      ['Off-rack networking and management', percent.format(a.offRackShare), 'Share of IT power reserved for networking and management equipment outside the compute racks.'],
      ['Electricity price', result ? numbers.format(result.electricityRate * 100) + ' ¢/kWh' : '—', (workbookModel.campuses[campus.value].rateSource ?? 'Modeled electricity price') + ', applied to facility energy and battery losses.'],
      ['Rental benchmark per GPU-hour', format(result?.rack.rent, price), 'Reference hourly rental price for one GPU of the selected type. Adjust scenario sets the hourly rate used for revenue.'],
      ['Rack capex reference', format(result?.rack.price, dollars), 'Estimated upfront purchase price of one complete server rack of the selected type.'],
      ['Battery round-trip efficiency', format(a.batteryEfficiency, percent), 'Share of charging energy recovered when the battery discharges.'],
      ['Project term', a.term / 12 + ' years', 'Length of the modeled cash flows used to calculate returns and payback.'],
      ['Debt structure', 'Interest-only, repaid at exit', 'The model pays interest monthly and repays the outstanding loan principal at the end of the project.'],
    ]);
    const r = result;
    const quantity = (value, unit) => Number.isFinite(value) ? numbers.format(value) + unit : '—';
    const money = value => format(value, dollars);
    const component = (label, value) => [label, value, null, true];
    const annualDepreciation = r?.monthlyDepreciation * 12;
    for (const [id, value] of [
      ['investment-total', r?.capex], ['revenue-total', r?.monthlyRevenue * 12],
      ['opex-total', r?.annualOperatingCosts + annualDepreciation], ['electricity-total', r?.monthlyElectricity * 12],
      ['staffing-total', r?.monthlyStaffing * 12], ['maintenance-total', r?.monthlyBatteryOM * 12],
      ['depreciation-total', annualDepreciation],
    ]) $(id).textContent = money(value);

    detailList('investment-rows', [
      ['Server racks', money(r?.serverCapex)],
      component('Rack count × price per rack', r ? r.racks + ' × ' + money(r.rack.price) : '—'),
      ['Facility CapEx', money(r?.retrofitCapex)],
      component('Design IT capacity × cost per MW', r ? quantity(r.designITMW, ' MW') + ' × ' + money(a.facilityCostPerITMW) : '—'),
      ['Battery CapEx', money(r?.batteryCapex)],
      component('Battery power × cost per kW', r ? quantity(r.batteryPowerMW * 1000, ' kW') + ' × ' + money(a.batteryPowerCost) : '—'),
      component('(+) Usable storage × cost per kWh', r ? quantity(r.batteryUsableMWh * 1000, ' kWh') + ' × ' + money(a.batteryEnergyCost) : '—'),
    ]);
    detailList('revenue-rows', [
      component('Installed GPUs', format(r?.gpus, numbers)),
      component('(×) Modeled hours per year', format(a.hoursPerMonth * 12, numbers)),
      component('(×) GPU availability', format(a.availability, percent)),
      ['(=) Available GPU-hours per year', format(r?.fullGPUHours * 12, numbers)],
      component('(×) Commercial utilization', format(r?.commercialUtilization, percent)),
      ['(=) Billable GPU-hours per year', format(r?.billableGPUHours * 12, numbers)],
      component('(×) Rental rate per billable GPU-hour', format(r?.ratePerGPUHour, price)),
    ]);
    detailList('electricity-rows', [
      component('Facility consumption per year', quantity(r?.headroomKW * a.hoursPerMonth * 12, ' kWh')),
      component('(+) Battery charging losses per year', quantity(r?.annualBatteryLossesMWh * 1000, ' kWh')),
      ['(=) Total electricity purchased per year', quantity(r?.annualElectricityKWh, ' kWh')],
      component('(×) Site electricity rate', quantity(r?.electricityRate * 100, ' ¢/kWh')),
    ]);
    detailList('staffing-rows', [
      component('IT capacity', quantity(r?.itKW / 1000, ' MW')),
      component('(×) Staff per MW of IT capacity', format(a.staffPerITMW, numbers)),
      component('(×) Annual cost per employee', money(a.salary)),
    ]);
    detailList('maintenance-rows', [
      component('Upfront battery cost (maintenance basis)', money(r?.batteryCapex)),
      component('(×) Annual maintenance rate', format(a.batteryOM, percent)),
    ]);
    detailList('depreciation-rows', [
      ['Server depreciation per year', money(r?.serverCapex * 12 / a.depreciationMonths)],
      component('Server CapEx ÷ depreciation term', r ? money(r.serverCapex) + ' ÷ ' + quantity(a.depreciationMonths / 12, ' years') : '—'),
      ['(+) Battery depreciation per year', money(r?.batteryCapex * 12 / a.batteryDepreciationMonths)],
      component('Battery CapEx ÷ depreciation term', r ? money(r.batteryCapex) + ' ÷ ' + quantity(a.batteryDepreciationMonths / 12, ' years') : '—'),
    ]);
  }

  function loadCampus() {
    const values = rememberedInputs.get(campus.value) ?? {
      ...defaults, connection: workbookModel.campuses[campus.value].interconnectionMW ?? defaults.connection,
    };
    chip.value = values.chip;
    batteryUse.value = values.batteryUse;
    for (const [id] of sliders) $(id).value = values[id];
    render();
  }
  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('reset', event => {
    event.preventDefault();
    rememberedInputs.delete(campus.value);
    loadCampus();
  });
  form.addEventListener('input', event => {
    if (event.target.name === 'chip') {
      const previousChip = (rememberedInputs.get(campus.value) ?? defaults).chip;
      const rate = $('gpu-rate');
      if (rate.valueAsNumber === rackUnits[previousChip].rent) rate.value = rackUnits[chip.value].rent;
    }
    rememberedInputs.set(campus.value, {
      chip: chip.value, batteryUse: batteryUse.value,
      ...Object.fromEntries(sliders.map(([id]) => [id, $(id).value])),
    });
    render();
  });
  campus.addEventListener('change', () => {
    const page = window.frameElement ? parent : window;
    const url = new URL(page.location.href);
    url.searchParams.set('campus', campus.value);
    page.history.replaceState(page.history.state, '', url);
    loadCampus();
  });

  loadCampus();
  $('model-unavailable').hidden = true;
  $('study-controls').hidden = false;
  $('financial-summary').hidden = false;
  $('cash-flow-waterfall').hidden = false;
  $('study-details').hidden = false;
}

if (location.hostname === 'internal.nookinfra.com') {
  $('workspace').href = '/portal#customers';
  $('workspace').textContent = 'Customer Review';
}
if (window.frameElement) {
  document.querySelector('main > header').hidden = true;
  document.querySelector('main > header').style.display = 'none';
  const main = document.querySelector('main');
  new ResizeObserver(() => { window.frameElement.style.height = main.offsetHeight + 36 + 'px'; }).observe(main);
}
if (workbookModel) mountStudy();
