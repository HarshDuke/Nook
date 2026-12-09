import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';

// The input layout and formulas below target this exact template revision.
export const studyWorkbookRevision = 'e8476d2386f44be2adb52144731ed1c946c1fe57c7e91cebc3fdad563602a03a';
const workbookLocations = {
  DVT: {name: 'Phoenix Deer Valley, AZ', state: 'AZ'},
  OPF: {name: 'Miami-Opa Locka Executive, FL', state: 'FL'},
};
const studyInputRanges = {
  interconnectionMW: [.1, 50], pue: [1, 2],
  debtShare: [0, 1], interestRate: [0, .25], commercialUtilization: [0, 1],
  ratePerGPUHour: [0, 20], residualShare: [0, 1],
};
const projectReturnRow = 54;
const equityReturnRow = 55;

export async function matchesStudyWorkbook(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') === studyWorkbookRevision;
}

export function validStudyWorkbookSettings(settings, model) {
  return settings && ['campus', 'rackId'].every(key => typeof settings[key] === 'string') &&
    Object.hasOwn(workbookLocations, settings.campus) &&
    Object.hasOwn(model.racks, settings.rackId) &&
    ([0, 2].includes(settings.intervalShavePct) || (settings.intervalShavePct === undefined && Number.isInteger(settings.peakShavePct) && settings.peakShavePct >= 0 && settings.peakShavePct <= 100)) &&
    Object.entries(studyInputRanges).every(([name, [min, max]]) =>
      Number.isFinite(settings[name]) && settings[name] >= min && settings[name] <= max) &&
    ['projectRequiredReturn', 'equityRequiredReturn'].every(key => settings[key] === undefined ||
      (Number.isFinite(settings[key]) && settings[key] >= 0 && settings[key] <= 1));
}

const xmlText = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function writeStudyCell(xml, ref, value, style) {
  const cell = new RegExp('<x:c\\b([^>]*\\br="' + ref + '"[^>]*?)(?:\\s*\\/>|>[\\s\\S]*?<\\/x:c>)');
  if (!cell.test(xml)) throw new Error('Missing template input ' + ref);
  return xml.replace(cell, (_match, originalAttributes) => {
    let attributes = originalAttributes.replace(/ t="[^"]*"/, '').trimEnd();
    if (style) attributes = attributes.replace(/ s="[^"]*"/, '') + ' s="' + style + '"';
    if (value === null) return '<x:c' + attributes + '/>';
    if (typeof value === 'object') return '<x:c' + attributes + '><x:f>' + xmlText(value.formula) + '</x:f></x:c>';
    const type = typeof value === 'number' ? 'n' : 'str';
    return '<x:c' + attributes + ' t="' + type + '"><x:v>' + xmlText(value) + '</x:v></x:c>';
  });
}

function lifetimeBreakevenSummary(summary) {
  const labels = {
    A28: 'Lifetime breakeven utilization',
    D28: 'Utilization at selected rent for zero NPV over the project life.',
    A29: 'Lifetime breakeven rent ($/GPU-hour)',
    D29: 'Rent at selected utilization for zero NPV over the project life.',
    A31: 'Annual required return',
    D31: 'Edit the annual required returns on the Inputs tab.',
    A33: 'Monthly discount rate',
    A34: 'Present value of $1 per month',
    A35: 'Monthly revenue required for breakeven',
  };
  for (const [cell, label] of Object.entries(labels)) summary = writeStudyCell(summary, cell, label, '242');
  const months = 'ROUND(Inputs!$B$48*12,0)';
  const invalidTerm = 'OR(Inputs!$B$48*12<1,Inputs!$B$48*12>60,ABS(Inputs!$B$48*12-' + months + ')>0.000001)';
  for (const [column, inputRow, initial, costs, exit] of [
    ['B', projectReturnRow, 'Financials!C43', 'H8+H9+H11', 'SUM(Financials!D47:BK47)'],
    ['C', equityReturnRow, 'Financials!C48', 'H8+H9+H11+Financials!D55', 'SUM(Financials!D47:BK47)-SUM(Financials!D45:BK45)'],
  ]) {
    const monthlyRate = column + '33';
    const annuity = column + '34';
    const requiredRevenue = column + '35';
    const formulas = [
      [31, 'Inputs!B' + inputRow, '264'],
      [33, '(1+' + column + '31)^(1/12)-1', '264'],
      [34, 'PV(' + monthlyRate + ',' + months + ',-1)', '251'],
      [35, 'MAX(0,' + costs + '-(' + initial + '+(' + exit + ')/(1+' + monthlyRate + ')^' + months + ')/' + annuity + ')', '254'],
      [28, 'IFERROR(IF(' + invalidTerm + ',"n.a.",' + requiredRevenue + '/(E11*Inputs!B44*720*B11)),"n.a.")', '264'],
      [29, 'IFERROR(IF(' + invalidTerm + ',"n.a.",' + requiredRevenue + '/(E12*Inputs!B44*720*Inputs!B43)),"n.a.")', '276'],
    ];
    for (const [row, formula, style] of formulas) summary = writeStudyCell(summary, column + row, {formula}, style);
  }
  return summary;
}

function insertFinancingReturns(inputs, settings, assumptions) {
  // The pinned template has no merged cells or validation ranges below the insertion.
  const shifted = inputs
    .replace(/(<x:(?:row|c)\b[^>]*?\br="[A-Z]*)(\d+)"/g,
      (cell, prefix, row) => Number(row) >= projectReturnRow ? prefix + (Number(row) + 2) + '"' : cell)
    .replace(/(<x:f\b[^>]*>)([\s\S]*?)(<\/x:f>)/g, (_cell, start, formula, end) =>
      start + formula.replace(/\bB(56|57|58|62)\b/g, (_ref, row) => 'B' + (Number(row) + 2)) + end);
  const returns = [
    [projectReturnRow, 'Unlevered project required return', settings.projectRequiredReturn ?? assumptions.projectRequiredReturn],
    [equityReturnRow, 'Levered equity required return', settings.equityRequiredReturn ?? assumptions.equityRequiredReturn],
  ];
  const rows = returns.map(([row, label, value]) =>
    '<x:row r="' + row + '"><x:c r="A' + row + '" s="242" t="str"><x:v>' + label + '</x:v></x:c>' +
    '<x:c r="B' + row + '" s="246" t="n"><x:v>' + value + '</x:v></x:c>' +
    '<x:c r="C' + row + '" s="242" t="str"><x:v>% per year</x:v></x:c>' +
    '<x:c r="D' + row + '" s="242" t="str"><x:v>Editable financing assumption</x:v></x:c></x:row>').join('');
  return shifted.replace('<x:row r="56"', rows + '<x:row r="56"');
}

// The profile coefficients come from replaying three years of quarter-hour site demand.
function batteryWorksheet(model) {
  const rows = [
    ['Host-load interval scenarios'],
    ['Peak and 98th-percentile ceiling are in MW. Shaving energy is usable AC MWh at 85% round-trip efficiency.'],
    ['Campus', 'Peak MW', '2% ceiling MW', 'Shaving MWh', 'Annual discharge MWh'],
    ...Object.entries(workbookLocations).map(([code, {name}]) => {
      const p = model.intervalProfiles[code];
      return [name, p.peakMW, p.ceilingMW, p.shavingMWh, p.annualDischargeMWh];
    }),
    ['Backup hours', model.backupHours],
    ['No shaving', 0], ['Top 2% of intervals', .02],
  ];
  const content = rows.map((values, i) => '<x:row r="' + (i + 1) + '">' + values.map((value, j) =>
    '<x:c r="' + String.fromCharCode(65 + j) + (i + 1) + '" t="' + (typeof value === 'number' ? 'n' : 'str') +
    '"><x:v>' + xmlText(value) + '</x:v></x:c>').join('') + '</x:row>').join('');
  return '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:cols>' +
    '<x:col min="1" max="1" width="40" customWidth="1"/><x:col min="2" max="5" width="23" customWidth="1"/>' +
    '</x:cols><x:sheetData>' + content + '</x:sheetData></x:worksheet>';
}

function scenarioComparison(xml) {
  const lookup = (col, row) => 'INDEX(Battery!$' + col + '$4:$' + col + '$5,B' + row + ')';
  for (const [ref, value] of Object.entries({
    A24: 'Both cases reserve five hours for the full facility load. Shaving uses the highest 2% of host-load intervals.',
    L30: {formula: 'Inputs!B16'}, A25: {formula: 'Inputs!B16'}, A26: 'Intervals shaved', A28: .02,
  })) xml = writeStudyCell(xml, ref, value);
  for (const row of [83, 84]) {
    const peak = lookup('B', row), ceiling = lookup('C', row);
    const shave = 'AND(A' + row + '=2%,Inputs!B8>' + ceiling + ')';
    const formulas = {
      B: 'MATCH(Inputs!B6,Battery!$A$4:$A$5,0)', C: 'IF(OR(A' + row + '=0,' + shave + '),"Feasible","Infeasible")',
      D: 'IF(' + shave + ',' + ceiling + ',' + peak + ')',
      E: 'IF(' + shave + ',MAX(H' + row + ',' + peak + '-' + ceiling + ',' + ceiling + '),H' + row + ')',
      F: 'H' + row + '*Battery!$B$6+IF(' + shave + ',' + lookup('D', row) + ',0)',
      G: 'IF(' + shave + ',' + lookup('E', row) + '*(1/Inputs!B26-1),0)',
    };
    for (const [col, formula] of Object.entries(formulas)) xml = writeStudyCell(xml, col + row, {formula});
  }
  // Drop the retired third alternative and its helper calculations.
  return xml.replace(/<x:row\b[^>]*\br="(?:29|74|85)"[^>]*>[\s\S]*?<\/x:row>/g, '')
    .replaceAll('$E$13:$E$16', '$E$15:$E$16').replaceAll('$A$13:$A$16', '$A$15:$A$16');
}

export function createStudyWorkbook(bytes, settings, model) {
  const archive = unzipSync(bytes);
  const worksheet = number => 'xl/worksheets/sheet' + number + '.xml';
  const read = part => strFromU8(archive[part]);
  const write = (part, value) => { archive[part] = strToU8(value); };
  const inputPart = worksheet(2);
  const rack = model.racks[settings.rackId];
  const pueCase = Object.keys(model.pueCases).find(name => model.pueCases[name] === settings.pue);
  const controls = {
    B6: workbookLocations[settings.campus].name, B7: rack.name, B8: settings.interconnectionMW,
    B11: pueCase ?? 'Base', B14: null, B15: (settings.intervalShavePct ?? 0) / 100,
    A15: 'Host-load intervals shaved', C15: '% of intervals', D15: 'Choose 0% or 2%',
    F15: 'Both scenarios reserve five hours of backup for the full facility load.',
    B16: {formula:'IF(B19=0,"No peak shaving","2% peak shaving")'},
    B17: {formula:'INDEX(Battery!B4:B5,MATCH(B6,Battery!A4:A5,0))'},
    B18: {formula:'IF(B19=0,Sensitivity!D83,Sensitivity!D84)'},
    B19: {formula:'IF(AND(B15=2%,Sensitivity!C84="Feasible"),2%,0)'},
    A19: 'Applied interval share', C19: '% of intervals', D19: 'Selected feasible case',
    B20: {formula:'IF(B19=0,Sensitivity!E83,Sensitivity!E84)'},
    B21: {formula:'IF(B19=0,Sensitivity!F83,Sensitivity!F84)'},
    B27: {formula:'IF(B19=0,Sensitivity!G83,Sensitivity!G84)'}, D27: 'Three-year annual average',
    B26: model.assumptions.batteryEfficiency, D26: 'Fixed trace-sizing assumption',
    D16: 'Selected interval scenario', D18: 'Host-load ceiling', F18: 'Used to calculate facility headroom.',
    F19: 'Share of host-load intervals above the ceiling.', F20: 'Sized for backup and dispatch.',
    F21: 'Five-hour reserve plus energy for shaving.', F27: 'Annual discharge times the round-trip loss factor.',
    B33: 'Fixed facility allowance', B37: model.assumptions.facilityCostPerITMW, B39: 1,
    A32: 'Facility infrastructure', A33: 'Cost basis', D33: 'Fixed assumption',
    F33: 'Applied to installed design IT capacity.', A37: 'Facility cost per installed IT MW',
    D37: 'Fixed assumption', F37: 'Includes site work, power, cooling and installation.',
    A40: 'Facility infrastructure CapEx', D40: 'Facility calculation',
    F40: 'Installed design IT MW × facility cost per installed IT MW.', B43: settings.commercialUtilization, B45: settings.ratePerGPUHour * rack.gpus,
    B51: settings.debtShare, B52: settings.interestRate, B53: settings.residualShare,
  };
  let inputs = read(inputPart);
  for (const [ref, value] of Object.entries(controls)) inputs = writeStudyCell(inputs, ref, value);

  // These template rows held the retired scenarios. Leave the multiplier at one
  // for the existing sensitivity formulas, and suppress the old case selector.
  inputs = inputs.replace(/<x:row r="(14|34|35|36|39)"/g, '<x:row hidden="1" r="$1"');
  inputs = inputs.replace(/<x:dataValidations count="(\d+)"([^>]*)>([\s\S]*?)<\/x:dataValidations>/,
    (original, count, attrs, children) => {
      const remaining = children.replace(/<x:dataValidation\b[^>]*sqref="B33"[^>]*>[\s\S]*?<\/x:dataValidation>/, '');
      return remaining === children ? original : '<x:dataValidations count="' + (Number(count) - 1) + '"' + attrs + '>' + remaining + '</x:dataValidations>';
    });

  inputs = insertFinancingReturns(inputs, settings, model.assumptions);
  // Preserve links to the two staffing inputs that moved down with their section.
  for (const number of [1, 4]) {
    const part = worksheet(number);
    write(part, read(part).replace(/(Inputs!\$?B\$?)(55|59)\b/g,
      (_ref, prefix, row) => prefix + (Number(row) + 2)));
  }
  if (!pueCase) {
    inputs = writeStudyCell(inputs, 'A12', 'Custom PUE override');
    inputs = writeStudyCell(inputs, 'B12', settings.pue, '245');
    const formula = xmlText('IF(B12="",INDEX(\'Location & Power\'!$F$4:$F$6,MATCH(B11,\'Location & Power\'!$E$4:$E$6,0)),B12)');
    inputs = inputs.replace('</x:sheetData>', '<x:row r="65"><x:c r="A65" t="str"><x:v>Active PUE</x:v></x:c>' +
      '<x:c r="B65"><x:f>' + formula + '</x:f></x:c></x:row></x:sheetData>');
    const pueLookup = /INDEX\('Location &amp; Power'!\$F\$4:\$F\$6,MATCH\(Inputs!\$?B\$?11,'Location &amp; Power'!\$E\$4:\$E\$6,0\)\)/g;
    for (const [number, count] of [[1, 1], [4, 1], [6, 64]]) {
      const part = worksheet(number);
      const xml = read(part);
      if ([...xml.matchAll(pueLookup)].length !== count) throw new Error('Template PUE formulas changed.');
      write(part, xml.replace(pueLookup, 'Inputs!$B$65'));
    }
  }
  inputs = inputs.replace('$A$4:$A$7', '$A$4:$A$5')
    .replaceAll('$E$13:$E$16', '$E$15:$E$16').replaceAll('$A$13:$A$16', '$A$15:$A$16')
    .replace(/<x:dataValidation\b[^>]*sqref="B15"[^>]*>[\s\S]*?<\/x:dataValidation>/,
      '<x:dataValidation type="list" showErrorMessage="1" sqref="B15"><x:formula1>INDIRECT("Battery!B7:B8")</x:formula1></x:dataValidation>');
  let locations = read(worksheet(8));
  for (const [index, [code, {name, state}]] of Object.entries(workbookLocations).entries()) {
    const campus = model.campuses[code];
    const row = 4 + index;
    locations = writeStudyCell(locations, 'A' + row, name);
    locations = writeStudyCell(locations, 'B' + row, state);
    locations = writeStudyCell(locations, 'C' + row, campus.rate);
    locations = writeStudyCell(locations, 'D' + row, campus.rateSource ?? 'Modeled electricity price');
    locations = writeStudyCell(locations, 'A' + (15 + index), {formula: 'A' + row});
  }
  // Keep the PUE lookup in columns E:F while clearing the retired campus cells.
  for (const row of [6, 7]) {
    for (const col of ['A', 'B', 'C', 'D']) locations = writeStudyCell(locations, col + row, null);
  }
  locations = locations.replace(/<x:row\b[^>]*\br="(?:13|14)"[^>]*>[\s\S]*?<\/x:row>/g, '');
  write(worksheet(8), writeStudyCell(locations, 'A9', 'Electricity prices are planning benchmarks. See the source beside each campus.'));
  write(worksheet(6), batteryWorksheet(model));
  write(worksheet(4), scenarioComparison(read(worksheet(4))));
  write(inputPart, inputs);
  const summaryPart = worksheet(1);
  const summary = read(summaryPart).replace('$C$4:$C$7', '$C$4:$C$5').replace('$A$4:$A$7', '$A$4:$A$5');
  write(summaryPart, lifetimeBreakevenSummary(writeStudyCell(summary, 'A15', 'Host-load intervals shaved')));

  // Excel recalculates the saved formulas on open, with the template's existing iterative settings.
  for (const part of Object.keys(archive).filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))) {
    write(part, read(part).replace(/(<x:f\b[^>]*>[\s\S]*?<\/x:f>)<x:v>[^<]*<\/x:v>/g, '$1'));
  }
  const workbookPart = 'xl/workbook.xml';
  write(workbookPart, read(workbookPart).replace('<x:calcPr ', '<x:calcPr fullCalcOnLoad="1" forceFullCalc="1" '));
  return zipSync(archive, {level: 1});
}
