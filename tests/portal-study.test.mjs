import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
test('study files require verified membership and both shared reports', async t => {
  const env={PORTAL_ORIGIN:'https://portal.example',CONVEX_SITE_URL:'https://backend.example',SITE_ASSETS:{fetch:async()=>new Response('study')}};
  const call=(path,cookie='demo')=>worker.fetch(new Request(env.PORTAL_ORIGIN+path,{headers:cookie?{Cookie:cookie}:{}}),env);
  let member={linked:true,status:'approved',company:'Other'};
  let reports=[{site:'Sugar Land Regional Airport'}];
  t.mock.method(globalThis,'fetch',async url=>Response.json(url.pathname.endsWith('/me')?member:reports));
  assert.equal((await call('/site-files/models.zip','')).status,401);
  assert.equal((await call('/internal-studies/models.zip')).status,404);
  assert.equal((await call('/site-files/study.html')).status,403);
  member.company='Sky Harbour';
  assert.equal((await call('/site-files/models.zip')).status,403);
  reports.push({site:'Nashville International Airport'});
  assert.equal(await (await call('/site-files/models.zip')).text(),'study');
  member.company='Sky Harbour sample';
  assert.equal(await (await call('/site-files/models.zip')).text(),'study');
  member.status='revoked';
  assert.equal((await call('/site-files/models.zip')).status,403);
});

test('Excel exports require approved Sky Harbour access and uploads require an internal administrator', async t => {
  const app = 'https://app.example';
  const internal = 'https://internal.nookinfra.com';
  const download = '/site-files/study-model.xlsx';
  const upload = '/site-files/manage-study-workbook';
  const study = '<footer id="study-download" hidden>Excel</footer>';
  const env = {
    PORTAL_ORIGIN: app, CONVEX_SITE_URL: 'https://backend.example',
    SITE_ASSETS: {fetch: async () => new Response(study)},
    DB: {prepare: () => ({bind: () => ({first: async () => ({present: 1})})})},
  };
  let me = {linked: true, status: 'approved', company: 'Other'};
  const reports = [{site: 'Sugar Land Regional Airport'}, {site: 'Nashville International Airport'}];
  t.mock.method(globalThis, 'fetch', async url => Response.json(url.pathname.endsWith('/me') ? me : reports));
  const request = (path, {host = app, method = 'GET', origin = host, cookie = 'session', body, type = 'application/json'} = {}) => worker.fetch(
    new Request(host + path, {method, headers: {
      ...(cookie && {Cookie: cookie}), ...(method === 'POST' && {Origin: origin, 'Content-Type': type}),
    }, body}), env);

  assert.equal((await request(download, {method: 'POST', cookie: ''})).status, 401);
  assert.equal((await request(download, {method: 'POST'})).status, 403);
  assert.equal((await request('/site-files/study.html')).status, 403);
  me.company = 'Sky Harbour sample';
  assert.equal(await (await request('/site-files/study.html')).text(), '<footer id="study-download">Excel</footer>');
  assert.equal((await request(download, {method: 'POST', body: '{}'})).status, 400);
  const form = {
    method: 'POST', type: 'application/x-www-form-urlencoded',
    body: new URLSearchParams({settings: JSON.stringify({
      campus:'BNA', rackId:'h100', interconnectionMW:10.3, peakShavePct:24, retrofitCase:'Major upgrades',
      pue:1.13, debtShare:.53, interestRate:.083, commercialUtilization:.72, ratePerGPUHour:3.11, residualShare:.13,
    })}),
  };
  // The fixture has no template bytes. A 503 shows the form passed authentication and settings validation.
  assert.equal((await request(download, form)).status, 503);
  assert.equal((await request(download, {...form, origin:'https://external.example'})).status, 403);
  me.status = 'pending';
  assert.equal((await request(download, {method: 'POST', body: '{}'})).status, 403);
  me.status = 'approved';
  me.company = 'Sky Harbour';
  assert.equal((await request(download, {method: 'POST', origin: 'https://external.example'})).status, 403);
  assert.equal((await request(download, {method: 'POST', body: '{"rackId":{}}'})).status, 400);
  assert.equal(await (await request('/site-files/study.html')).text(), '<footer id="study-download">Excel</footer>');
  assert.equal((await request(upload)).status, 403);
  assert.equal((await request(upload, {host: internal})).status, 403);
  me.admin = true;
  assert.match(await (await request(upload, {host: internal})).text(), /current template is available/);
  assert.equal((await request(upload, {host: internal, method: 'POST', origin: app})).status, 403);
});
