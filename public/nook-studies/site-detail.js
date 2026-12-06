import {cashFlowSteps, studyFinancials} from './financial-model.js';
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
    ['connection', ' MW'], ['peak-shave', '%'], ['pue', 'ratio'], ['debt', '%'], ['interest', '%'],
    ['utilization', '%'], ['gpu-rate', '$'], ['residual', '%'],
  ];
  const chip = form.elements.namedItem('chip');
  const cashFlowStages = [...document.querySelectorAll('[data-cash-flow]')];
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
    chip: defaultChip,
    ...Object.fromEntries(sliders.map(([id]) => [id, $(id).defaultValue])),
    connection: modelDefaults.interconnectionMW,
    debt: modelDefaults.debtShare * 100,
    interest: modelDefaults.interestRate * 100,
    utilization: assumptions.customerUtilization * 100,
    residual: assumptions.residualShare * 100,
    'gpu-rate': rackUnits[defaultChip].rent,
    pue: workbookModel.pueCases.Base,
    retrofit: modelDefaults.retrofitCase,
  };
  const pueButtons = [];
  $('retrofit-row').hidden = false;
  $('pue-row').hidden = false;
  for (const [name, share] of Object.entries(workbookModel.retrofitCases)) {
    const label = document.createElement('label');
    label.className = 'chip-choice';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'retrofit';
    input.value = name;
    const title = document.createElement('span');
    const amount = document.createElement('small');
    amount.textContent = percent.format(share) + ' of benchmark';
    title.append(name, amount);
    label.append(input, title);
    $('retrofit-options').append(label);
  }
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
  const retrofit = form.elements.namedItem('retrofit');

  function detailList(id, rows) {
    const list = $(id);
    list.replaceChildren();
    for (const [label, value] of rows) {
      const term = document.createElement('dt');
      term.textContent = label;
      const description = document.createElement('dd');
      description.textContent = value;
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
      maximumUsageMW: workbookModel.battery[campus.value + '|0'].peakMW,
      debtShare: $('debt').valueAsNumber / 100,
      interestRate: $('interest').valueAsNumber / 100,
      commercialUtilization: $('utilization').valueAsNumber / 100,
      ratePerGPUHour: $('gpu-rate').valueAsNumber,
      residualShare: $('residual').valueAsNumber / 100,
      loadMode: 'profile',
      peakShavePct: $('peak-shave').valueAsNumber,
      retrofitCase: retrofit?.value || defaults.retrofit,
      pue: $('pue').valueAsNumber,
    };
  }

  const download = $('download-model');
  const downloadStatus = $('download-status');
  download?.addEventListener('click', async () => {
    const settings = currentSettings();
    download.disabled = true;
    downloadStatus.textContent = 'Preparing your model…';
    try {
      const response = await fetch('/site-files/study-model.xlsx', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(settings),
      });
      if (!response.ok) {
        const problem = await response.json().catch(() => ({}));
        throw new Error(problem.error || 'The Excel model could not be downloaded.');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `Nook-${settings.campus}-${settings.rackId.toUpperCase()}-Model.xlsx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      downloadStatus.textContent = '';
    } catch (error) {
      downloadStatus.textContent = error.message;
    } finally {
      download.disabled = false;
    }
  });

  function renderCashFlow(result) {
    $('cash-flow-stages').hidden = !result;
    $('cash-flow-note').textContent = result
      ? 'Each stage uses its own scale.'
      : 'Enter valid inputs to see cash flow.';
    if (!result) return;
    for (const stage of cashFlowStages) {
      stage.querySelector('.charts').replaceChildren(comparisonWaterfall({
        accessibleLabel: stage.querySelector('h4').textContent + ' cash flow in US dollars',
        rows: cashFlowSteps(result, stage.dataset.cashFlow),
        titles: ['Unlevered project', 'Levered equity'],
      }));
    }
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
      ? result.batteryStatus + ' · ' + numbers.format(result.effectiveUsageMW) + ' MW effective grid load' +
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
    renderReturns('equity', result?.equity);
    renderCashFlow(result);
    updateEnergyHistory?.(campus.value, result);

    const notes = [];
    if (result?.equity.multipleIRRs) notes.push('The final debt repayment produces two possible equity IRRs. Shown is the one nearest the workbook’s monthly starting guess.');
    else if (result?.equity.investedCapital > 0 && result.equity.irr === null) notes.push('The modeled equity cash flows have no calculable IRR.');
    if (result?.project.breakevenUtilization > 1 || result?.equity.breakevenUtilization > 1) notes.push('Cash breakeven above 100% utilization exceeds billable capacity.');
    $('returns-note').textContent = notes.join(' ');

    const a = assumptions;
    detailList('assumptions', [
      ['Availability', percent.format(a.availability)],
      ['Engineering utilization', percent.format(a.engineeringUtilization)],
      ['Power usage effectiveness (PUE)', format(result?.pue, ratio)],
      ['Off-rack networking and management', percent.format(a.offRackShare)],
      ['Electricity price', result ? numbers.format(result.electricityRate * 100) + ' ¢/kWh' : '—'],
      ['Rental benchmark per GPU-hour', format(result?.rack.rent, price)],
      ['Rack capex reference', format(result?.rack.price, dollars)],
      ['Site retrofit share', format(workbookModel.retrofitCases[retrofit?.value], percent)],
      ['Battery round-trip efficiency', format(a.batteryEfficiency, percent)],
      ['Project term', a.term / 12 + ' years'],
      ['Debt structure', 'Interest-only, repaid at exit'],
    ]);
    detailList('operating-detail', [
      ['Server capex', format(result?.serverCapex, dollars)],
      ['Site retrofit capex', format(result?.retrofitCapex, dollars)],
      ['Battery capex', format(result?.batteryCapex, dollars)],
      ['IT load before off-rack networking', result ? numbers.format(result.itKW / 1000) + ' MW' : '—'],
      ['Compute power used for rack sizing', result ? numbers.format(result.rackKW / 1000) + ' MW' : '—'],
      ['Modeled power per rack', result ? numbers.format(result.rack.powerKW) + ' kW' : '—'],
      ['Billable GPU-hours per month', format(result?.billableGPUHours, numbers)],
      ['Monthly rental revenue', format(result?.monthlyRevenue, dollars)],
      ['Monthly electricity expense', format(result?.monthlyElectricity, dollars)],
      ['Monthly staffing expense', format(result?.monthlyStaffing, dollars)],
      ['Monthly fixed battery O&M', format(result?.monthlyBatteryOM, dollars)],
      ['Battery losses per year', result ? numbers.format(result.annualBatteryLossesMWh) + ' MWh' : '—'],
      ['Monthly interest expense', format(result?.interest, dollars)],
      ['Monthly depreciation', format(result?.monthlyDepreciation, dollars)],
      ['Server residual proceeds at exit', format(result?.residual, dollars)],
    ]);
  }

  function loadCampus() {
    const values = rememberedInputs.get(campus.value) ?? defaults;
    chip.value = values.chip;
    if (retrofit) retrofit.value = values.retrofit;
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
      chip: chip.value, retrofit: retrofit?.value ?? defaults.retrofit,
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
