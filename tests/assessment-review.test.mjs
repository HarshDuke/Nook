import test from 'node:test';
import assert from 'node:assert/strict';
import {qualifyAssessment} from '../src/assessment/review.mjs';
const answers={capacity:'10',unit:'MW',growth:'None planned',peak:'2'};
test('flags conflicting-looking units and duplicate evidence on an existing peak-only record',()=>{
  const screen=qualifyAssessment({answers,status:'needs review'},[
    {kind:'plan',name:'Whitepaper.pdf',sha256:'same'},{kind:'bills',name:'statement.pdf',sha256:'same'},
    {kind:'zdocs',name:'labels.html',sha256:'other'}]);
  assert.equal(screen.headroom,9998);
  assert.equal(screen.disputed,true);
  assert.equal(screen.state,'Power inputs need verification');
  assert.equal(screen.findings[0].level,'Check');
  assert.ok(screen.findings.some(f=>f.title==='Identical file in multiple categories'));
  assert.ok(screen.findings.some(f=>f.title.includes('format')));
  assert.ok(screen.findings.some(f=>f.title==='Annual meter data'));
});
test('uses measured peaks and verified inputs, preserving unknowns and deficits',()=>{
  const row={answers:{...answers,growth:'Unknown'},status:'ROI modeled',
    overrides:{capacityKW:9000,futureKW:100},profile:'normalized',report:{inputs:{measuredPeakKW:6000},scenarios:[{finance:{}}]}};
  assert.equal(qualifyAssessment(row,[]).headroom,2900);
  assert.equal(qualifyAssessment(row,[]).state,'ROI estimate available');
  assert.equal(qualifyAssessment({answers:{},status:'needs review'},[]).headroom,null);
  assert.equal(qualifyAssessment({...row,overrides:{futureKW:5000}},[]).headroom,-1000);
  assert.equal(qualifyAssessment({...row,status:'queued'},[]).metered,false);
});
