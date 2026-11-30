import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';

const app = 'https://app.nookinfra.com';
const internal = 'https://internal.nookinfra.com';
const env = {PORTAL_ORIGIN:app, CONVEX_SITE_URL:'https://backend.example'};
const request = (origin, path, options) => worker.fetch(new Request(origin+path, options),env);

for (const origin of [app, internal, 'https://nookinfra.com']) {
  for (const [path,destination] of [['/admin','/portal'],['/admin-login','/login']]) {
    test(origin+path+' delegates to founder console',async()=>{
      const response=await request(origin,path);
      assert.equal(response.status,302);
      assert.equal(response.headers.get('location'),internal+destination);
    });
  }
}
for (const [origin,path] of [[internal,'/api/portal/dashboard'],[app,'/api/internal/dashboard'],[internal,'/api/submissions'],[internal,'/capacity'],[internal,'/internal-studies/preview.txt']]) {
  test('rejects '+origin+path,async()=>{
    assert.ok([403,404].includes((await request(origin,path)).status));
  });
}
test('signed-out intake review redirects before loading submissions',async()=>{
  assert.equal((await request(internal,'/intake')).headers.get('location'),internal+'/login');
});
test('customer identity cannot read the internal intake directory',async t=>{
  t.mock.method(globalThis,'fetch',async()=>Response.json({admin:false}));
  assert.equal((await request(internal,'/intake',{headers:{Cookie:'demo'}})).status,403);
});
test('intake data is escaped and served only after founder verification',async t=>{
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url.pathname,'/api/internal/me');
    assert.equal(options.headers.Origin,internal);
    return Response.json({admin:true});
  });
  const DB={prepare:()=>({all:async()=>({results:[{created_at:0,contact_name:'<sample>'}]})})};
  const r=await worker.fetch(new Request(internal+'/intake',{headers:{Cookie:'demo'}}),{...env,DB});
  assert.equal(r.status,200);
  assert.match(await r.text(),/&lt;sample&gt;/);
});
for(const file of ['study.html','preview.html','models.zip']){
  test('requires a session for '+file,async()=>{
    assert.equal((await request(internal,'/site-files/'+file)).status,401);
  });
}
