import { test, expect, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import schema from '../convex/schema.js';
const modules={...import.meta.glob('../convex/*.js'),'../convex/_generated/server.js':()=>import('convex/server')};
test('guest assessment stores raw evidence once, dispatches analysis and protects founder reads',async()=>{
  vi.useFakeTimers();
  const origin='https://app.nookinfra.com';
  vi.stubEnv('PORTAL_ORIGIN',origin);
  try {
    const t=convexTest(schema,modules), id=crypto.randomUUID();
    const csv=['timestamp,load_kw',...Array.from({length:8760},(_,i)=>new Date(Date.UTC(2025,0,1,i)).toISOString()+',6000')].join('\n');
    function submit(site='Test facility',detail='Bus depot'){
      const body=new FormData();
      for(const [k,v] of Object.entries({site,type:'Other',typeOther:detail,control:'Owner',controlOther:'stale value',address:'Sample street',email:'owner@example.test',consent:'yes',requestId:id,capacity:'10',unit:'MW',growth:'None planned',energyRate:'0.12',demandRate:'0'})) body.append(k,v);
      body.append('interval',new Blob([csv],{type:'text/csv'}),'meter.csv');
      return t.fetch('/api/portal/assessment',{method:'POST',headers:{Origin:origin},body});
    }
    expect((await submit('Test facility','  ')).status).toBe(400);
    const first=await submit();
    expect(first.status).toBe(201);
    const {reference}=await first.json();
    expect(reference).toMatch(/^[A-Z]{6}$/);
    expect(await (await submit()).json()).toEqual({reference});
    expect((await submit('Changed facility')).status).toBe(409);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const row=await t.run(ctx=>ctx.db.query('assessments').withIndex('reference',q=>q.eq('reference',reference)).unique());
    expect(row.status).toBe('ROI modeled');
    expect(row.report.scenarios).toHaveLength(4);
    expect(row.report.inputs.headroomKW).toBe(4000);
    expect(row.report.scenarios[0].finance.cashReturn).toBeTypeOf('number');
    expect(row.profile).toBeTruthy();
    expect(row.files[0].name).toBe('meter.csv');
    expect(row.answers.typeOther).toBe('Bus depot');
    expect(row.answers.controlOther).toBeUndefined();
    expect(row.answers.email).toBe('owner@example.test');
    const read=await t.fetch('/api/internal/assessmentDownload?id='+row._id+'&index=0');
    expect(read.status).toBe(403);
  } finally {vi.unstubAllEnvs();vi.useRealTimers();}
});
