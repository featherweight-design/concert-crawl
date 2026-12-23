// Staging-only price flow run. Run from the repo's apps/e2e folder:
//   node probes/price-flows-staging.mjs probe | flows <e1> <e2> <e3> <nearEvent> | several <e1> <dummyPrice> <e2> | clean
// Credentials load in-process from apps/e2e/.env.local; nothing secret is printed.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
const mode = process.argv[2] ?? 'probe';
const WEB = 'https://staging.concertcrawl.app';
const req = createRequire(path.join(process.cwd(), 'package.json'));
const { chromium } = req('@playwright/test');
const imp = (f) => import(pathToFileURL(path.join(process.cwd(), f)).href);
const { signInWithClerk } = await imp('src/fixtures/auth.ts');
const { loadE2eEnvLocal } = await imp('src/fixtures/env-local.ts');
loadE2eEnvLocal();
const STATE = path.join(os.tmpdir(), 'cc-price-staging-state.json');
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : { subs: [], events: [] };
const save = () => fs.writeFileSync(STATE, JSON.stringify(state, null, 1));
const browser = await chromium.launch();
const acc = {}; let API = null;
for (const [role, prefix] of [['admin', 'E2E_AUDIT_ADMIN'], ['ann', 'E2E_AUDIT_USER'], ['bob', 'E2E_TEST_USER']]) {
  const email = (process.env[prefix + '_EMAIL'] ?? '').trim(); const pw = (process.env[prefix + '_PASSWORD'] ?? '').trim();
  if (!email || !pw) { console.log(role, prefix, 'credentials: NOT SET'); continue; }
  const page = await (await browser.newContext()).newPage();
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/v1/') && !/clerk/.test(u.host)) API ??= u.origin; });
  try {
    await page.goto(WEB + '/sign-in', { waitUntil: 'domcontentloaded' });
    await signInWithClerk(page, email, pw);
    await page.goto(WEB + '/events', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.Clerk?.session?.id, null, { timeout: 30000 });
    const uid = await page.evaluate(() => window.Clerk.user.id);
    if (Object.values(acc).some((a) => a.uid === uid)) { console.log(role, 'same account as another role, skipped'); continue; }
    acc[role] = { page, uid }; console.log(role, 'signed in', uid);
  } catch (e) { console.log(role, 'SIGN-IN FAILED:', String(e.message).split('\n')[0].replaceAll(email, '<email>').replaceAll(pw, '<pw>')); }
}
if (acc.ann && !API) { await acc.ann.page.waitForTimeout(8000); }
if (!API && process.env.STAGING_API) API = process.env.STAGING_API;
const shared = !acc.bob && !!acc.admin;
if (shared) { acc.bob = acc.admin; console.log('bob: no third account, the admin account acts as the second fan'); }
console.log('API origin', API);
if (!API || new URL(API).host === 'api.concertcrawl.app') { console.log('No staging API origin; stopping.'); await browser.close(); process.exit(2); }
const call = (role, method, p, body) => acc[role].page.evaluate(async ([api, method, p, body]) => {
  const t = await window.Clerk.session.getToken();
  const r = await fetch(api + p, { method, headers: { Authorization: 'Bearer ' + t, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const x = await r.text(); let j = null; try { j = JSON.parse(x); } catch {} return { s: r.status, j };
}, [API, method, p, body]);
if (mode === 'probe') {
  for (const r of Object.keys(acc)) console.log(r, 'admin API', (await call(r, 'GET', '/v1/admin/prices/tabs')).s, 'own list', (await call(r, 'GET', '/v1/users/me/submissions')).s);
}
if (mode === 'clean') {
  // Children (updates on another price) first, then the prices they point at.
  for (let pass = 0; pass < 3; pass++) for (const s of [...state.subs].reverse()) { if (s.gone || !acc[s.role]) continue; const r = await call(s.role, 'DELETE', '/v1/submissions/' + s.id); if (r.s === 204 || r.s === 404) s.gone = true; else console.log('left', s.id, r.s, r.j?.error); }
  save(); console.log('remaining', state.subs.filter((s) => !s.gone).map((s) => s.id));
  for (const id of state.events) if (acc.admin) console.log('event reset', id, (await call('admin', 'PATCH', '/v1/admin/events/' + id, { ticketPriceMin: null, ticketPriceMax: null })).s);
}
if (mode === 'flows') {
  let pass = 0, fail = 0;
  const ok = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); g === w ? pass++ : fail++; console.log(g === w ? 'PASS' : 'FAIL', name, g === w ? '' : `got ${g} want ${w}`); };
  const sub = async (role, ev, tiers, x = {}) => { const r = await call(role, 'POST', `/v1/events/${ev}/price-submissions/batch`, { vendor: 'AXS', howFound: 'saw_listing', sourceCategory: 'standard', tiers, ...x }); for (const d of r.j?.data ?? []) state.subs.push({ role, id: d.id }); if (!state.events.includes(ev)) state.events.push(ev); save(); return r; };
  const conf = (role, ev, id) => call(role, 'POST', `/v1/events/${ev}/price-submissions/${id}/confirm`, { method: 'same-vendor' });
  const disp = async (role, id, floor) => { const r = await call(role, 'POST', `/v1/submissions/${id}/dispute`, { floor }); if (r.s === 201) { state.subs.push({ role, id: r.j.data.id }); save(); } return r; };
  const block = async (role, ev, tier = 'GA') => { const r = await call(role, 'GET', '/v1/events/' + ev); return (r.j?.data ?? r.j).priceByTier?.find((b) => b.tier === tier) ?? null; };
  const mine = async (role, id) => (await call(role, 'GET', '/v1/users/me/submissions')).j.data.find((x) => x.id === id)?.status;
  const GA = (a, b) => ({ tier: 'GA', priceMin: a, ...(b ? { priceMax: b } : {}) });
  const [E1, E2, E3, NEAR] = process.argv.slice(3);
  // 1 submit, visible to others, self-confirm refused, second fan publishes
  let r = await sub('ann', E1, [GA(41, 61)]); ok('submit', r.s, 201); const p1 = r.j.data[0].id;
  let b = await block('bob', E1); ok('other fan sees it pending', [b?.pending?.[0]?.priceMin, b?.pending?.[0]?.confirmsNeeded, b?.headline ?? null], ['41.00', 2, null]);
  ok('own confirm refused', (await conf('ann', E1, p1)).s, 403); ok('duplicate tier refused', (await sub('ann', E1, [GA(42)])).s, 422);
  r = await conf('bob', E1, p1); ok('second fan publishes', [r.s, r.j.data?.submissionStatus], [200, 'corroborated']);
  b = await block('admin', E1); ok('live for everyone', b?.headline?.priceMin, '41.00'); ok('Submitted prices says confirmed', await mine('ann', p1), 'confirmed');
  ok('confirm after publish refused', (await conf('admin', E1, p1)).s, 400);
  // 2 Price check: filed, blocked duplicates, withdrawn, refiled, more info, resolved each way
  ok('own price cannot be checked', (await disp('ann', p1, 30)).s, 403);
  r = await disp('bob', p1, 31); ok('Price check opens', r.s, 201); const c1 = r.j.data.id;
  b = await block('ann', E1); ok('price stays up during the check', [b?.headline?.priceMin, !!b?.counterSubmission], ['41.00', true]);
  ok('same fan cannot stack', (await disp('bob', p1, 32)).s, 409); ok('third account update (same fan here)', (await disp('admin', p1, 33)).s, 409);
  ok('withdraw update', (await call('bob', 'DELETE', '/v1/submissions/' + c1)).s, 204); b = await block('ann', E1); ok('check closes, price kept', [b?.headline?.priceMin, b?.counterSubmission ?? null], ['41.00', null]);
  r = await disp('bob', p1, 31); const c2 = r.j.data.id; ok('fan cannot resolve', (await call('ann', 'POST', `/v1/admin/contests/prices/${p1}/resolve`, { resolution: 'parent_wins', reason: 'Staging test' })).s, 403);
  ok('admin asks for more info', (await call('admin', 'POST', `/v1/admin/contests/prices/${p1}/defer`, { reason: 'Staging test, please ignore' })).s, 200);
  ok('admin keeps price', (await call('admin', 'POST', `/v1/admin/contests/prices/${p1}/resolve`, { resolution: 'parent_wins', reason: 'Staging test, please ignore' })).s, 200);
  ok('loser reads closed', await mine('bob', c2), 'closed'); b = await block('ann', E1); ok('price kept', b?.headline?.priceMin, '41.00');
  r = await disp('bob', p1, 29); const c3 = r.j.data.id; ok('admin takes update', (await call('admin', 'POST', `/v1/admin/contests/prices/${p1}/resolve`, { resolution: 'challenger_wins', reason: 'Staging test, please ignore' })).s, 200);
  b = await block('ann', E1); ok('new price live', b?.headline?.priceMin, '29.00'); ok('winner confirmed', await mine('bob', c3), 'confirmed'); ok('second resolve refused', (await call('admin', 'POST', `/v1/admin/contests/prices/${p1}/resolve`, { resolution: 'challenger_wins', reason: 'Staging test' })).s, 409);
  for (const u of ['ann', 'bob']) { const n = await call(u, 'GET', '/v1/notifications'); const s = JSON.stringify(n.j); ok(u + ' got both notices', [s.includes('contest.needs_info'), s.includes('contest.resolved')], [true, true]); }
  // 3 update published by fans alone
  r = await sub('ann', E2, [GA(50), { tier: 'VIP', priceMin: 120 }]); ok('two tiers in one go', [r.s, r.j.data?.length, r.j.submissionsRemaining], [201, 2, 2]); const g2 = r.j.data.find((x) => x.tier === 'GA').id, v2 = r.j.data.find((x) => x.tier === 'VIP').id;
  ok('admin approves', (await call('admin', 'POST', `/v1/admin/prices/submissions/${g2}/approve`, {})).s, 200); ok('approve twice refused', (await call('admin', 'POST', `/v1/admin/prices/submissions/${g2}/approve`, {})).s, 409);
  if (shared) console.log('SKIP fan confirm settles a check (needs three accounts)');
  else { r = await disp('bob', g2, 45); ok('fan confirm settles check', (await conf('admin', E2, r.j.data.id)).j.data?.submissionStatus, 'corroborated'); b = await block('ann', E2); ok('settled price', b?.headline?.priceMin, '45.00'); }
  ok('admin turns VIP down', (await call('admin', 'POST', `/v1/admin/prices/submissions/${v2}/reject`, { reason: process.env.REJECT ?? 'wrong-amount' })).s, 200); ok('turned down reads closed', await mine('ann', v2), 'closed');
  // 4 bugs found on the private copy
  r = await sub('ann', E3, [GA(40, 60), { tier: 'VIP', priceMin: 90 }]); const g3 = r.j.data.find((x) => x.tier === 'GA').id;
  r = await call('ann', 'PATCH', '/v1/submissions/' + g3, { floor: 80, ceiling: null }); ok('BUG edit drops the top price', [r.s, r.j?.data?.priceMin, r.j?.data?.priceMax], [200, '80.00', null]);
  ok('BUG edit into a tier already waiting', (await call('ann', 'PATCH', '/v1/submissions/' + g3, { tier: 'VIP' })).s, 409);
  r = await sub('ann', E3, [{ tier: 'Pit', priceMin: 70 }], { sourceCategory: 'boxoffice' }); const x1 = r.j.data[0].id; r = await sub('bob', E3, [{ tier: 'Pit', priceMin: 75 }], { sourceCategory: 'boxoffice' }); const x2 = r.j.data[0].id;
  ok('approve box office', (await call('admin', 'POST', `/v1/admin/prices/submissions/${x1}/approve`, {})).s, 200); ok('BUG second box office price', (await call('admin', 'POST', `/v1/admin/prices/submissions/${x2}/approve`, {})).s, 409);
  r = await disp('bob', x1, 65); ok('BUG update cannot change tier', (await call('bob', 'PATCH', '/v1/submissions/' + r.j.data.id, { tier: 'Lawn' })).s, 409);
  ok('4th submission in 24h', [(await sub('ann', E3, [{ tier: 'Lawn', priceMin: 20 }])).s, (await sub('ann', E3, [{ tier: 'Reserved', priceMin: 21 }])).s], [201, 429]);
  // 5 near show needs three
  r = await sub('ann', NEAR, [GA(22)]); const n1 = r.j.data[0].id; ok('near show: two is not enough', (await conf('bob', NEAR, n1)).j.data?.submissionStatus, 'pending');
  r = await call('ann', 'PATCH', '/v1/submissions/' + n1, { floor: 5 }); b = await block('bob', NEAR); ok('BUG edited price drops old confirms', b?.pending?.[0]?.confirmsCount, 0);
  if ((await conf('bob', NEAR, n1)).s === 409) console.log('note: bob could not confirm again'); if (shared) console.log('SKIP near show: third fan publishes'); else ok('near show: third fan publishes', (await conf('admin', NEAR, n1)).j.data?.submissionStatus, 'corroborated');
  ok('$0 and $2001 refused', [(await sub('ann', NEAR, [{ tier: 'VIP', priceMin: 0 }])).s, (await sub('ann', NEAR, [{ tier: 'VIP', priceMin: 2001 }])).s], [422, 422]);
  console.log('TOTAL', pass, 'pass', fail, 'fail');
}
if (mode === 'several') {
  // several <event> <price owned by a dummy fan> <second event>: two fans' updates on one price (migration 0139), and a confirm from an old page.
  let pass = 0, fail = 0; const [EV, P, E2] = process.argv.slice(3);
  const ok = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); g === w ? pass++ : fail++; console.log(g === w ? 'PASS' : 'FAIL', name, g === w ? '' : `got ${g} want ${w}`); };
  const disp = async (role, floor) => { const r = await call(role, 'POST', `/v1/submissions/${P}/dispute`, { floor }); if (r.s === 201) { state.subs.push({ role, id: r.j.data.id }); save(); } return r; };
  const ga = async (role, ev) => { const r = await call(role, 'GET', '/v1/events/' + ev); return (r.j?.data ?? r.j).priceByTier?.find((b) => b.tier === 'GA') ?? null; };
  for (const e of [EV, E2]) if (!state.events.includes(e)) state.events.push(e); save();
  const a = await disp('ann', 45); ok('first fan update', a.s, 201);
  const c = await disp('admin', 47); ok('second fan update on the same price', c.s, 201);
  ok('same fan twice refused', (await disp('admin', 48)).s, 409);
  let b = await ga('ann', EV); ok('price stays up, two updates waiting', [b?.headline?.priceMin, b?.counterSubmission?.pendingCount], ['40.00', 2]);
  const items = (await call('admin', 'GET', '/v1/admin/needs-you?kind=price-check')).j.data.filter((x) => x.contestId === P);
  ok('Needs you lists the check once', items.map((x) => [x.counterId, x.checkedPrice]), [[a.j?.data?.id, '45.00']]);
  ok('Needs you answer', (await call('admin', 'POST', `/v1/admin/needs-you/items/${encodeURIComponent(items[0]?.key ?? 'x')}/answer`, { answer: 'use_checked_price', reason: 'Staging test, please ignore' })).s, 200);
  b = await ga('ann', EV); ok('the shown update is live', [b?.headline?.priceMin, b?.counterSubmission ?? null], ['45.00', null]);
  const r = await call('ann', 'POST', `/v1/events/${E2}/price-submissions/batch`, { vendor: 'AXS', howFound: 'saw_listing', sourceCategory: 'standard', tiers: [{ tier: 'GA', priceMin: 41 }] });
  const id = r.j?.data?.[0]?.id; if (id) { state.subs.push({ role: 'ann', id }); save(); } ok('submit', r.s, 201);
  ok('edit', (await call('ann', 'PATCH', '/v1/submissions/' + id, { floor: 42 })).s, 200);
  const conf = (min) => call('bob', 'POST', `/v1/events/${E2}/price-submissions/${id}/confirm`, { method: 'same-vendor', seen: { priceMin: min, priceMax: null, tier: 'GA' } });
  let x = await conf(41); ok('old page confirm refused', [x.s, x.j?.code], [409, 'price_edited']);
  x = await conf(42); ok('fresh page confirm publishes', [x.s, x.j?.data?.submissionStatus], [200, 'corroborated']);
  console.log('TOTAL', pass, 'pass', fail, 'fail');
}
await browser.close();
