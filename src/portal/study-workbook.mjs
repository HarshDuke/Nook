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
      Number.isFinite(settings[name]) && settings[name] >= min && settings[name] <= max);
}

const xmlText = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function writeStudyCell(xml, ref, value, style) {
  const cell = new RegExp('<x:c\\b([^>]*\\br="' + ref + '"[^>]*?)(?:\\s*\\/>|>[\\s\\S]*?<\\/x:c>)');
  if (!cell.test(xml)) throw new Error('Missing template input ' + ref);
  return xml.replace(cell, (_match, originalAttributes) => {
    let attributes = originalAttributes.replace(/ t="[^"]*"/, '').trimEnd();
    if (style) attributes = attributes.replace(/ s="[^"]*"/, '') + ' s="' + style + '"';
    if (value === null) return '<x:c' + attributes + '/>';
    const type = typeof value === 'number' ? 'n' : 'str';
    return '<x:c' + attributes + ' t="' + type + '"><x:v>' + xmlText(value) + '</x:v></x:c>';
  });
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

  if (!pueCase) {
    inputs = writeStudyCell(inputs, 'A12', 'Custom PUE override');
    inputs = writeStudyCell(inputs, 'B12', settings.pue, '245');
    const formula = xmlText('IF(B12="",INDEX(\'Location & Power\'!$F$4:$F$6,MATCH(B11,\'Location & Power\'!$E$4:$E$6,0)),B12)');
    inputs = inputs.replace('</x:sheetData>', '<x:row r="63"><x:c r="A63" t="str"><x:v>Active PUE</x:v></x:c>' +
      '<x:c r="B63"><x:f>' + formula + '</x:f></x:c></x:row></x:sheetData>');
    const pueLookup = /INDEX\('Location &amp; Power'!\$F\$4:\$F\$6,MATCH\(Inputs!\$?B\$?11,'Location &amp; Power'!\$E\$4:\$E\$6,0\)\)/g;
    for (const [number, count] of [[1, 1], [4, 1], [6, 64]]) {
      const part = worksheet(number);
      const xml = read(part);
      if ([...xml.matchAll(pueLookup)].length !== count) throw new Error('Template PUE formulas changed.');
      write(part, xml.replace(pueLookup, 'Inputs!$B$63'));
    }
  }
  write(inputPart, inputs);

  // Excel recalculates the saved formulas on open, with the template's existing iterative settings.
  for (const part of Object.keys(archive).filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))) {
    write(part, read(part).replace(/(<x:f\b[^>]*>[\s\S]*?<\/x:f>)<x:v>[^<]*<\/x:v>/g, '$1'));
  }
  const workbookPart = 'xl/workbook.xml';
  write(workbookPart, read(workbookPart).replace('<x:calcPr ', '<x:calcPr fullCalcOnLoad="1" forceFullCalc="1" '));
  return zipSync(archive, {level: 1});
}
