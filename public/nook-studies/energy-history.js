const intervalHours = .25;
const intervalMs = 900_000;
const dayMs = 96 * intervalMs;
const epsilon = 1e-7;
const mw = kw => (kw / 1000).toLocaleString('en-US', {maximumFractionDigits: 3}) + ' MW';
const isoDate = time => new Date(time).toISOString().slice(0, 10);

// The workbook measures state of charge as energy deliverable at the meter.
// Charging absorbs the round-trip loss; the warm-up pass makes the year cyclic.
export function gridLoadAfterBattery(load, {ceilingKW, powerKW, usableKWh, efficiency}) {
  if (!powerKW || !usableKWh) return load;
  function dispatch(start, record) {
    let charge = start;
    for (let i = 0; i < load.length; i++) {
      const excess = load[i] - ceilingKW;
      if (excess > 0) {
        const required = excess * intervalHours;
        if (excess > powerKW + epsilon || required > charge + epsilon) {
          throw new Error('The sized battery cannot serve this profile.');
        }
        charge = Math.max(0, charge - required);
        if (record) record[i] = ceilingKW;
      } else {
        const chargingKW = Math.max(0, Math.min(powerKW, -excess,
          (usableKWh - charge) / (intervalHours * efficiency)));
        charge = Math.min(usableKWh, charge + chargingKW * intervalHours * efficiency);
        if (record) record[i] = load[i] + chargingKW;
      }
    }
    return charge;
  }
  const start = dispatch(usableKWh);
  const grid = new Float64Array(load.length);
  if (Math.abs(dispatch(start, grid) - start) > epsilon) {
    throw new Error('The sized battery did not return to its starting charge.');
  }
  return grid;
}

function bucketPeaks(before, after, year, period, date, month) {
  const origin = Date.UTC(year, 0, 1);
  const peak = (load, start, end) => {
    let top = 0;
    for (let i = (start - origin) / intervalMs; i < (end - origin) / intervalMs; i++) {
      top = Math.max(top, load[i]);
    }
    return top;
  };
  const row = (label, start, end) => ({
    label, before: peak(before, start, end), after: after ? peak(after, start, end) : null,
  });
  const rows = [];
  if (period === 'year') {
    for (let m = 0; m < 12; m++) {
      const start = Date.UTC(year, m, 1);
      rows.push(row(isoDate(start).slice(0, 7), start, Date.UTC(year, m + 1, 1)));
    }
  } else if (period === 'month') {
    const start = Date.parse(month + '-01T00:00Z');
    const end = Date.UTC(year, new Date(start).getUTCMonth() + 1, 1);
    for (let t = start; t < end; t += dayMs) rows.push(row(isoDate(t), t, t + dayMs));
  } else {
    const start = Date.parse(date + 'T00:00Z');
    for (let i = 0; i < 96; i++) {
      const t = start + i * intervalMs;
      rows.push(row(new Date(t).toISOString().slice(11, 16), t, t + intervalMs));
    }
  }
  return rows;
}

function renderPlot(svg, rows, slider, output, period) {
  const width = Math.max(240, Math.round(svg.clientWidth));
  const height = 238, left = 39, right = width - 17, bottom = 205, top = 18;
  const peak = Math.max(...rows.map(row => Math.max(row.before, row.after ?? 0)));
  const yMax = Math.max(1000, Math.ceil(peak / 1000) * 1000);
  const x = i => left + i * (right - left) / Math.max(1, rows.length - 1);
  const y = kw => bottom - kw / yMax * (bottom - top);
  const comparing = rows[0].after !== null;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('aria-label', comparing
    ? 'Simulated campus load and grid draw with the selected battery, in megawatts'
    : 'Simulated campus load in megawatts');
  svg.replaceChildren();
  function draw(tag, attrs, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== undefined) node.textContent = text;
    svg.append(node);
    return node;
  }
  for (const fraction of [0, .25, .5, .75, 1]) {
    const value = fraction * yMax;
    draw('line', {x1: left, x2: right, y1: y(value), y2: y(value), stroke: '#d8dfd6'});
    draw('text', {x: left - 6, y: y(value) + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#53665b'}, value / 1000);
  }
  draw('text', {x: left - 6, y: 10, 'text-anchor': 'end', 'font-size': 11, fill: '#53665b'}, 'MW');
  const tickCount = width < 480 ? 4 : 7;
  for (let tick = 0; tick < tickCount; tick++) {
    const i = Math.round(tick * (rows.length - 1) / (tickCount - 1));
    const label = period === 'day' ? rows[i].label : rows[i].label.slice(5);
    draw('text', {
      x: x(i), y: 226, 'text-anchor': tick === tickCount - 1 ? 'end' : 'middle',
      'font-size': 11, fill: '#53665b',
    }, label);
  }
  const series = comparing ? [['before', '#295e48'], ['after', '#a2582c']] : [['before', '#295e48']];
  for (const [key, color] of series) {
    draw('polyline', {
      points: rows.map((row, i) => x(i).toFixed(2) + ',' + y(row[key]).toFixed(2)).join(' '),
      fill: 'none', stroke: color, 'stroke-width': 2, ...(key === 'after' && {'stroke-dasharray': '5 3'}),
    });
  }
  const guide = draw('line', {y1: top, y2: bottom, stroke: '#889a8d'});
  const markers = series.map(([, color]) => draw('circle', {r: 3.5, fill: color, stroke: '#faf9f3'}));
  slider.max = rows.length - 1;
  function inspect(index) {
    const point = rows[index];
    slider.value = index;
    guide.setAttribute('x1', x(index));
    guide.setAttribute('x2', x(index));
    markers.forEach((marker, i) => {
      marker.setAttribute('cx', x(index));
      marker.setAttribute('cy', y(point[series[i][0]]));
    });
    const text = point.label + ' UTC · Before ' + mw(point.before) +
      (comparing ? ' · After ' + mw(point.after) : '');
    slider.setAttribute('aria-valuetext', text);
    output.textContent = text;
  }
  slider.oninput = () => inspect(slider.valueAsNumber);
  svg.onpointermove = event => {
    const i = Math.round((event.clientX - svg.getBoundingClientRect().left - left) * (rows.length - 1) / (right - left));
    inspect(Math.max(0, Math.min(rows.length - 1, i)));
  };
  inspect(slider.valueAsNumber);
}

export function mountEnergyHistory(root, loadProfile, efficiency) {
  const find = id => root.querySelector('#energy-' + id);
  const year = find('year'), period = find('period'), date = find('day'), month = find('month');
  const content = find('content'), status = find('status'), svg = find('chart'), slider = find('index');
  const cache = new Map();
  let model, activeCampus, data, rows, gridCache;

  function choosePeakDate() {
    const load = data[year.value];
    const origin = Date.UTC(Number(year.value), 0, 1);
    let highest = 0;
    for (let i = 1; i < load.length; i++) if (load[i] > load[highest]) highest = i;
    date.min = year.value + '-01-01';
    date.max = year.value + '-12-31';
    month.min = year.value + '-01';
    month.max = year.value + '-12';
    date.value = isoDate(origin + highest * intervalMs);
    month.value = date.value.slice(0, 7);
  }

  function render() {
    if (!root.open || !data || !model) return;
    const load = data[year.value];
    const mode = period.value;
    find('day-row').hidden = mode !== 'day';
    find('month-row').hidden = mode !== 'month';
    const control = mode === 'day' ? date : mode === 'month' ? month : year;
    if (!control.value || !control.validity.valid) return;
    const manual = model.batteryStatus === 'Manual peak override';
    const key = [year.value, model.effectiveUsageMW, model.batteryPowerMW, model.batteryUsableMWh].join('/');
    try {
      let after = null;
      if (!manual) {
        if (gridCache?.key !== key) {
          gridCache = {key, load: gridLoadAfterBattery(load, {
            ceilingKW: model.effectiveUsageMW * 1000, powerKW: model.batteryPowerMW * 1000,
            usableKWh: model.batteryUsableMWh * 1000, efficiency,
          })};
        }
        after = gridCache.load;
      }
      rows = bucketPeaks(load, after, Number(year.value), mode, date.value, month.value);
      const beforePeak = Math.max(...rows.map(row => row.before));
      const afterPeak = after ? Math.max(...rows.map(row => row.after)) : null;
      const message = manual ? 'Manual peak override bypasses battery dispatch.'
        : model.batteryPowerMW > 0 ? 'Grid draw includes battery charging and discharging.'
          : model.batteryStatus.startsWith('Target infeasible') ? 'The target is infeasible. The two lines overlap.'
            : 'A 0% shave target leaves the two lines overlapping.';
      const resolution = mode === 'day' ? '15-minute average load'
        : mode === 'month' ? 'Daily peaks from 15-minute averages' : 'Monthly peaks from 15-minute averages';
      find('basis').textContent = resolution + ' · UTC. ' + message;
      find('peaks').textContent = 'Before peak ' + mw(beforePeak) +
        (afterPeak === null ? '' : ' · After peak ' + mw(afterPeak));
      find('after').hidden = manual;
      status.textContent = '';
      content.hidden = false;
      renderPlot(svg, rows, slider, find('reading'), mode);
    } catch (error) {
      rows = null;
      content.hidden = true;
      status.textContent = error.message;
    }
  }

  async function sync() {
    if (!root.open || !model || !activeCampus) return;
    const code = activeCampus;
    if (!data) {
      status.textContent = 'Loading simulated campus data…';
      if (!cache.has(code)) {
        cache.set(code, loadProfile(code).catch(error => { cache.delete(code); throw error; }));
      }
      try {
        const profile = await cache.get(code);
        if (activeCampus !== code || !root.open) return;
        if (!data) {
          data = profile;
          const years = Object.keys(data).sort();
          year.replaceChildren(...years.map(value => new Option(value, value)));
          year.value = years.at(-1);
          choosePeakDate();
        }
      } catch (error) {
        if (activeCampus === code) status.textContent = error.message;
        return;
      }
    }
    render();
  }

  year.onchange = () => { choosePeakDate(); slider.value = 0; render(); };
  for (const control of [period, date, month]) control.onchange = () => { slider.value = 0; render(); };
  root.addEventListener('toggle', sync);
  let lastWidth;
  new ResizeObserver(([entry]) => {
    const width = Math.round(entry.contentRect.width);
    if (width > 0 && width !== lastWidth && rows && root.open && !content.hidden) {
      renderPlot(svg, rows, slider, find('reading'), period.value);
    }
    lastWidth = width;
  }).observe(svg);
  root.hidden = false;

  return (campus, result) => {
    if (campus !== activeCampus) {
      activeCampus = campus;
      data = rows = gridCache = null;
      content.hidden = true;
    }
    model = result;
    if (!model) {
      content.hidden = true;
      status.textContent = 'Enter valid inputs to compare load.';
      return;
    }
    sync();
  };
}
