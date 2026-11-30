import test from 'node:test';
import assert from 'node:assert/strict';
import {gpuEconomics} from '../src/capacity/gpu-economics.mjs';
const site={it:100,facility:130,energyKWh:130*8760,demandKWMonths:1560,unmetKWh:0,capex:650000};
const inputs={pue:1.3,systemKW:10,gpusPerSystem:8,externalITShare:.15,utilization:.5,availability:1,gpuHourRate:2,installedSystemPrice:80000,lifeYears:4,residualShare:0,electricityRate:.1,demandRate:10,annualOperatingCosts:{staff:20000,lease:10000}};
test('whole servers, billed GPU-hours and four-year hardware depreciation',()=>{
  const r=gpuEconomics(site,inputs);
  assert.equal(r.gpus,64); assert.equal(r.revenue,64*8760);
  assert.equal(r.depreciation,160000);
  assert.equal(r.afterHardwareDepreciation,r.contribution-160000);
  const idle=gpuEconomics(site,{...inputs,utilization:0});
  assert.equal(idle.gpus,r.gpus); assert.equal(idle.revenue,0);
  assert.equal(gpuEconomics({...site,unmetKWh:130*876},{...inputs}).revenue,r.revenue*.9);
  assert.throws(()=>gpuEconomics(site,{...inputs,pue:1.4}));
});
