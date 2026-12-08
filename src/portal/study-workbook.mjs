import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';

// The input layout and formulas below target this exact template revision.
export const studyWorkbookRevision = 'e8476d2386f44be2adb52144731ed1c946c1fe57c7e91cebc3fdad563602a03a';
const workbookLocations = {
  SGR: 'Sugar Land Regional, TX',
  BNA: 'Nashville International, TN',
  DVT: 'Phoenix Deer Valley, AZ',
  OPF: 'Miami-Opa Locka Executive, FL',
};
const studyInputRanges = {
  interconnectionMW: [.1, 50], peakShavePct: [0, 100], pue: [1, 2],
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
    Number.isInteger(settings.peakShavePct) &&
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

export function createStudyWorkbook(bytes, settings, model) {
  const archive = unzipSync(bytes);
  const worksheet = number => 'xl/worksheets/sheet' + number + '.xml';
  const read = part => strFromU8(archive[part]);
  const write = (part, value) => { archive[part] = strToU8(value); };
  const inputPart = worksheet(2);
  const rack = model.racks[settings.rackId];
  const pueCase = Object.keys(model.pueCases).find(name => model.pueCases[name] === settings.pue);
  const controls = {
    B6: workbookLocations[settings.campus], B7: rack.name, B8: settings.interconnectionMW,
    B11: pueCase ?? 'Base', B14: null, B15: settings.peakShavePct / 100,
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
  inputs = inputs.replace(/<x:row r="(34|35|36|39)"/g, '<x:row hidden="1" r="$1"');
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
  write(inputPart, inputs);
  const summaryPart = worksheet(1);
  write(summaryPart, lifetimeBreakevenSummary(read(summaryPart)));

  // Excel recalculates the saved formulas on open, with the template's existing iterative settings.
  for (const part of Object.keys(archive).filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))) {
    write(part, read(part).replace(/(<x:f\b[^>]*>[\s\S]*?<\/x:f>)<x:v>[^<]*<\/x:v>/g, '$1'));
  }
  const workbookPart = 'xl/workbook.xml';
  write(workbookPart, read(workbookPart).replace('<x:calcPr ', '<x:calcPr fullCalcOnLoad="1" forceFullCalc="1" '));
  return zipSync(archive, {level: 1});
}
