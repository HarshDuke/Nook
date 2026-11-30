import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeIntervals,evaluateSite,screenAnswers} from '../src/assessment/engine.mjs';

const answers={capacity:'10',unit:'MW',peak:'6000',growth:'Expansion planned',extra:'500',energyRate:'.12',demandRate:'0'};
function csv(start,days,unit='load_kw',v=6000){
  return ['timestamp,'+unit,...Array.from({length:24*days},(_,i)=>new Date(Date.parse(start)+i*3600000).toISOString()+','+v)].join('\n');
}
test('peak-only screen keeps unknown inputs and overloads explicit',()=>{
  assert.equal(screenAnswers(answers).headroomKW,3500);
  assert.equal(screenAnswers({...answers,growth:'Unknown'}).headroomKW,null);
  assert.equal(screenAnswers({...answers,peak:'11000'}).headroomKW,-1500);
  assert.deepEqual(evaluateSite(answers,[],null).scenarios,[]);
});
test('annual model handles unit conversion, zero demand charge and cash ROI',()=>{
  const profile=normalizeIntervals([{name:'second',text:csv('2025-01-01Z',365,'load_mw',6)},{name:'first',text:csv('2024-01-01Z',366)}]);
  assert.equal(profile.startUTC,'2025-01-01T00:00:00.000Z');
  const result=evaluateSite(answers,['interval'],profile);
  assert.equal(result.scenarios.length,4);
  assert.equal(result.inputs.measuredPeakKW,6000);
  assert.ok(Math.abs(result.scenarios[0].itKW-3500*.95/1.3)<1e-7);
  for(const s of result.scenarios) assert.equal(s.finance.cashReturn,s.finance.contribution/s.finance.investment);
  assert.equal(evaluateSite({...answers,energyRate:''},[],profile).scenarios[0].finance,undefined);
});
test('rejects overlapping, irregular or short exports',()=>{
  const text=csv('2025-01-01Z',2);
  assert.throws(()=>normalizeIntervals([{name:'x',text},{name:'y',text}]),/duplicate/i);
  assert.throws(()=>normalizeIntervals([{name:'short',text}]),/12-month/);
  assert.throws(()=>normalizeIntervals([{name:'gap',text:text.split('\n').filter((_,i)=>i!==6).join('\n')}]),/gap/i);
});
