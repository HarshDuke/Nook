import test from 'node:test';
import assert from 'node:assert/strict';
import {generateSite} from '../examples/skyharbour-two-sites/generate.mjs';
import {PARAMETERS} from '../examples/skyharbour/generate.mjs';
import {siteScenarios} from '../src/capacity/site-scenarios.mjs';
test('site percentages size four-hour batteries against the connection and update dispatch and costs',()=>{
  const {data}=generateSite('sgr');
  const p={...PARAMETERS,pue:1.3,batteryBasis:'site_connection'};
  const base=siteScenarios(data,p);
  const changed=siteScenarios(data,{...p,lowPct:20,highPct:60});
  assert.deepEqual(base[0],changed[0]);
  for(const [i,kw] of [[1,2000],[3,6000]]){
    assert.equal(changed[i].battery,kw);assert.equal(changed[i].energy,4*kw);
    assert.ok(changed[i].badDays<=3);assert.ok(changed[i].capex>base[i].capex);
    assert.ok(changed[i].it>=base[i].it);assert.ok(changed[i].energyKWh>0);
  }
  assert.equal(base[1].battery,1000);assert.equal(base[3].battery,5000);
});
