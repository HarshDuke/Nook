const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 0,
});

function compactDollars(value) {
  const magnitude = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  if (magnitude >= 1e6) return sign + '$' + (magnitude / 1e6).toFixed(2) + 'M';
  if (magnitude >= 1e3) return sign + '$' + (magnitude / 1e3).toFixed(1) + 'k';
  return sign + dollars.format(magnitude);
}

function svgNode(parent, tag, attributes) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  parent.append(node);
  return node;
}

export function comparisonWaterfall({accessibleLabel, rows, titles}) {
  const table = document.createElement('table');
  table.setAttribute('aria-label', accessibleLabel);
  const head = table.createTHead().insertRow();
  for (const label of ['Cash flow item', ...titles]) {
    const column = document.createElement('th');
    column.scope = 'col';
    column.textContent = label;
    head.append(column);
  }

  const totals = titles.map(() => 0);
  const positions = [0];
  const steps = rows.map(([label, ...amounts]) => ({
    label,
    bars: amounts.map((amount, column) => {
      const start = totals[column];
      const end = start + (amount ?? 0);
      positions.push(end);
      totals[column] = end;
      return {amount, start, end};
    }),
  }));
  steps.push({
    label: 'Net cash flow',
    bars: totals.map(amount => ({amount, start: 0, end: amount})),
    total: true,
  });
  const min = Math.min(...positions), max = Math.max(...positions);
  const x = value => min === max ? 50 : 2 + (value - min) * 96 / (max - min);
  const body = table.createTBody();
  steps.forEach(({label, bars, total}, rowIndex) => {
    const row = body.insertRow();
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.textContent = label;
    row.append(heading);
    for (const {amount, start, end} of bars) {
      const cell = row.insertCell();
      const wrap = document.createElement('div');
      const plot = svgNode(wrap, 'svg', {
        viewBox: '0 0 100 36', preserveAspectRatio: 'none', 'aria-hidden': 'true',
      });
      svgNode(plot, 'line', {x1: x(0), x2: x(0), y1: 0, y2: 36, stroke: '#bdc8bc'});
      const connector = (value, y1, y2) => svgNode(plot, 'line', {
        x1: x(value), x2: x(value), y1, y2, stroke: '#8f9e90', 'stroke-dasharray': '2 2',
      });
      if (rowIndex && !total) connector(start, 0, 11);
      if (!total) connector(end, 25, 36);
      if (amount !== null && amount !== 0) {
        svgNode(plot, 'rect', {
          x: Math.min(x(start), x(end)), y: 11, width: Math.abs(x(start) - x(end)),
          height: 14, rx: 1.4, fill: total
            ? (amount < 0 ? '#8b4037' : '#214d38')
            : (amount < 0 ? '#bc8972' : '#47795b'),
        });
      }
      const value = document.createElement('span');
      value.textContent = amount === null ? '—' : compactDollars(amount);
      value.title = amount === null ? 'Not applicable' : dollars.format(amount);
      wrap.append(value);
      cell.append(wrap);
    }
  });
  return table;
}
