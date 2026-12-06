import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gridLoadAfterBattery} from '../public/nook-studies/energy-history.js';

test('daily chart dispatch respects the workbook ceiling and includes charging losses across the year boundary', () => {
  const load = [1000, 0, 0, 0, 1000];
  const grid = gridLoadAfterBattery(load, {
    ceilingKW: 500, powerKW: 500, usableKWh: 250, efficiency: .85,
  });
  assert.equal(Math.max(...grid), 500);
  assert.equal(grid[0], 500);
  assert.equal(grid.at(-1), 500);
  assert.equal(grid[1], 500);
  const loss = grid.reduce((total, kw, i) => total + (kw - load[i]) * .25, 0);
  assert.ok(Math.abs(loss - 250 * (1 / .85 - 1)) < 1e-9);
});

test('a zero battery preserves the original trace', () => {
  const load = [0, 500, 1000];
  assert.equal(gridLoadAfterBattery(load, {
    ceilingKW: 1000, powerKW: 0, usableKWh: 0, efficiency: .85,
  }), load);
});
