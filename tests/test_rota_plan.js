"use strict";

// Carer shifts proposed by the diary chat (146): rota-plan.json in the synced
// repository is read, never written. A card on the main screen shows each
// date as what the rota says now → what it would say; Apply writes only those
// dates, signed and stamped like a tap on the week, and syncs; a date already
// gone is shown and skipped; Ignore answers that file for good, and a changed
// file is offered again. A file meant for one person's phone shows on that one.

const h = require('./helpers');
const t = h.tally();
const ok = t.ok;
const APP = h.APP;
const TZ = process.env.TZ || 'UTC';

const LOG = 'baby-tracker-log.json';
const PLAN = 'rota-plan.json';
const gh = { file: null, sha: null, n: 0, plan: null, planSha: 'r1', planWrites: 0 };

function store(text) {
  gh.n++;
  gh.file = text;
  gh.sha = 'sha' + gh.n;
}

function answer(url, method, body) {
  const reply = (status, obj) => ({ status, body: JSON.stringify(obj) });
  const blob = /\/git\/blobs\/([^/?]+)/.exec(url);
  if (blob) {
    if (blob[1] !== gh.sha) return reply(404, {});
    return reply(200, { sha: gh.sha, encoding: 'base64', content: Buffer.from(gh.file).toString('base64') });
  }
  const m = /\/contents\/([^?]*)/.exec(url);
  const path = m ? decodeURIComponent(m[1]) : '';
  if (path === '' && method === 'GET') {
    const list = gh.file === null ? [] : [{ type: 'file', name: LOG, sha: gh.sha }];
    if (gh.plan) list.push({ type: 'file', name: PLAN, sha: gh.planSha });
    return reply(200, list);
  }
  if (path === PLAN && method === 'GET') {
    if (!gh.plan) return reply(404, {});
    return reply(200, { name: PLAN, sha: gh.planSha, encoding: 'base64', content: Buffer.from(gh.plan).toString('base64') });
  }
  if (path === PLAN) { gh.planWrites++; return reply(403, {}); }   // the app must never write it
  if (path !== LOG) return reply(404, {});
  if (method === 'GET') {
    if (gh.file === null) return reply(404, {});
    return reply(200, { name: LOG, sha: gh.sha, encoding: 'base64', content: Buffer.from(gh.file).toString('base64') });
  }
  if (method === 'PUT') {
    const sent = JSON.parse(body);
    if (gh.file !== null && sent.sha !== gh.sha) return reply(409, {});
    store(Buffer.from(sent.content, 'base64').toString('utf8'));
    return reply(200, { content: { sha: gh.sha } });
  }
  return reply(404, {});
}

const errs = [];
const OLD = '2026-12-01T09:00:00.000Z';

async function phone(b, name, label) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 950 }, timezoneId: TZ });
  // Node runs in the same zone as the page, so this is 10:00 on 10 December there.
  await ctx.clock.install({ time: new Date(2026, 11, 10, 10, 0) });
  await ctx.exposeFunction('__gh', (url, method, body) => answer(url, method, body));
  await ctx.addInitScript(() => {
    const real = window.fetch;
    window.fetch = (url, opts) => {
      url = String(url);
      if (url.indexOf('api.github.com') === -1) return real(url, opts);
      return window.__gh(url, (opts && opts.method) || 'GET', (opts && opts.body) || null)
        .then(r => new Response(r.body, { status: r.status }));
    };
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  p.on('pageerror', e => errs.push(label + ': ' + e.message));
  const settled = () => p.waitForFunction(() => {
    const s = document.getElementById('syncStatus').textContent;
    return !/Syncing/.test(s) && /synced|Synced|took|couldn|Couldn/i.test(s);
  }, null, { timeout: 20000 }).catch(() => {});
  const sync = async () => {
    await p.evaluate(() => document.getElementById('syncNow').click());
    await p.waitForTimeout(150);
    await settled();
    await p.waitForTimeout(250);
  };
  await p.goto(APP);
  await p.evaluate(n => {
    localStorage.clear();
    localStorage.setItem('baby-tracker-author', n);
    localStorage.setItem('baby-tracker-sync', JSON.stringify({ repo: 'us/log', token: 'x', sha: null }));
  }, name);
  await p.goto(APP);
  await settled();
  await p.waitForTimeout(250);
  return { ctx, p, sync, settled };
}

const card = p => p.evaluate(() => ({
  shown: !document.getElementById('rotaPlanOffer').hidden,
  note: document.getElementById('rotaPlanNote').textContent,
  rows: Array.from(document.querySelectorAll('#rotaPlanList li')).map(li => ({
    cls: li.className, text: li.textContent.replace(/\s+/g, ' ').trim() }))
}));
const shifts = p => p.evaluate(() => {
  const out = {};
  JSON.parse(localStorage.getItem('baby-tracker-rota-shifts') || '[]').forEach(s => { out[s.date] = s; });
  return out;
});

(async () => {
  const b = await h.launch();

  // The rota as it stands, in the synced log.
  store(JSON.stringify({ app: 'baby-tracker', version: 4, meta: { updatedAt: OLD }, events: [],
    rotaShifts: [
      { id: '2026-12-09', date: '2026-12-09', hours: 5, start: '12:00', updatedAt: OLD },
      { id: '2026-12-11', date: '2026-12-11', off: true, updatedAt: OLD },
      { id: '2026-12-12', date: '2026-12-12', hours: 6, start: '12:00', updatedAt: OLD },
      { id: '2026-12-13', date: '2026-12-13', hours: 4, start: '10:00', updatedAt: OLD }
    ] }));
  gh.plan = JSON.stringify({ updatedAt: '2026-12-10T08:00:00Z', note: 'Няня: 10.12 14:00–20:00, 11.12 13:00–20:00',
    'for': 'Evgeny',
    shifts: [
      { date: '2026-12-09', off: true },
      { date: '2026-12-10', start: '14:00', hours: 6 },
      { date: '2026-12-11', start: '13:00', hours: 7 },
      { date: '2026-12-12', off: true },
      { date: '2026-12-13', start: '10:00', hours: 4 }
    ] });

  // ---------- the phone it is meant for ----------
  const me = await phone(b, 'Evgeny', 'evgeny');
  const p = me.p;
  let c = await card(p);
  ok('the card shows on the main screen once the file is read', c.shown, c);
  ok('with its note', c.note === 'Няня: 10.12 14:00–20:00, 11.12 13:00–20:00', c.note);
  const text = c.rows.map(r => r.text);
  ok('each date reads as now → then', text.length === 5 &&
    /^Thu 10 Dec\s*nothing set → 14:00–20:00$/.test(text[1]) &&
    /^Fri 11 Dec\s*Off → 13:00–20:00$/.test(text[2]) &&
    /^Sat 12 Dec\s*12:00–18:00 → Off$/.test(text[3]), text);
  ok('a date already gone is marked and skipped', c.rows[0].cls === 'rpl-past' &&
    /12:00–17:00 → Off past — skipped$/.test(text[0]), c.rows[0]);
  ok('a date that already reads the same says so', c.rows[4].cls === 'rpl-same' &&
    /10:00–14:00 — already set$/.test(text[4]), c.rows[4]);

  const before = await shifts(p);
  await p.click('#rotaPlanApply');
  await p.waitForTimeout(200);
  const after = await shifts(p);
  ok('apply writes the days still to come', after['2026-12-10'].start === '14:00' && after['2026-12-10'].hours === 6 &&
    after['2026-12-11'].start === '13:00' && after['2026-12-11'].hours === 7 && !after['2026-12-11'].off &&
    after['2026-12-12'].off === true && after['2026-12-12'].hours === undefined, after);
  ok('each one keyed by its date, stamped afresh and signed by this phone',
    ['2026-12-10', '2026-12-11', '2026-12-12'].every(d => after[d].id === d && after[d].by === 'Evgeny' &&
      after[d].updatedAt > OLD && !after[d].deleted), after);
  ok('the past date and the unchanged one are left alone',
    JSON.stringify(after['2026-12-09']) === JSON.stringify(before['2026-12-09']) &&
    JSON.stringify(after['2026-12-13']) === JSON.stringify(before['2026-12-13']), { before, after });
  c = await card(p);
  ok('and the card goes', !c.shown);

  await me.settled();
  await me.sync();
  const up = {};
  JSON.parse(gh.file).rotaShifts.forEach(s => { up[s.date] = s; });
  ok('the days go up with the next sync, like a tap on the week',
    up['2026-12-10'] && up['2026-12-10'].start === '14:00' && up['2026-12-10'].by === 'Evgeny' &&
    up['2026-12-12'] && up['2026-12-12'].off === true && up['2026-12-09'].hours === 5, up);
  ok('the same file is not offered again', !(await card(p)).shown);

  // A changed file is offered again; Ignore answers it, across a reload too.
  gh.planSha = 'r2';
  gh.plan = JSON.stringify({ updatedAt: '2026-12-10T09:30:00Z', note: 'Ещё суббота', 'for': 'Evgeny',
    shifts: [{ date: '2026-12-14', start: '09:00', hours: 8 }] });
  await me.sync();
  c = await card(p);
  ok('a changed file is offered again', c.shown && /nothing set → 09:00–17:00/.test(c.rows[0].text), c);
  await p.click('#rotaPlanIgnore');
  await p.waitForTimeout(200);
  ok('ignore hides it and leaves the rota as it was', !(await card(p)).shown && !(await shifts(p))['2026-12-14']);
  await p.reload();
  await me.settled();
  await p.waitForTimeout(300);
  ok('and it stays answered after a reload', !(await card(p)).shown);

  // ---------- another phone ----------
  gh.planSha = 'r3';
  gh.plan = JSON.stringify({ updatedAt: '2026-12-10T09:45:00Z', note: '', 'for': 'Evgeny',
    shifts: [{ date: '2026-12-15', off: true }] });
  const other = await phone(b, 'Anna', 'anna');
  ok('a file meant for one phone is not offered on another', !(await card(other.p)).shown);
  ok('the other phone has the applied days through sync',
    (await shifts(other.p))['2026-12-10'] && (await shifts(other.p))['2026-12-10'].by === 'Evgeny');

  // Without a name it is for any phone that syncs — but not once the days
  // already read the same here.
  gh.planSha = 'r4';
  gh.plan = JSON.stringify({ updatedAt: '2026-12-10T09:50:00Z', note: '',
    shifts: [{ date: '2026-12-10', start: '14:00', hours: 6 }, { date: '2026-12-12', off: true }] });
  await other.sync();
  ok('a file with nothing left to change is not offered', !(await card(other.p)).shown);
  gh.planSha = 'r5';
  gh.plan = JSON.stringify({ updatedAt: '2026-12-10T09:55:00Z', note: '',
    shifts: [{ date: '2026-12-16', start: '12:00', hours: 6 }] });
  await other.sync();
  ok('one with no name and a day to change is offered to any phone', (await card(other.p)).shown);
  await other.ctx.close();

  // ---------- no sync, no card ----------
  const lone = await b.newContext({ viewport: { width: 390, height: 950 }, timezoneId: TZ });
  const q = await lone.newPage();
  q.on('pageerror', e => errs.push('lone: ' + e.message));
  await q.goto(APP);
  await q.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('baby-tracker-rota-plan', JSON.stringify({ sha: 'x', answered: '',
      data: { updatedAt: '', note: '', shifts: [{ date: '2099-01-01', off: true }] } }));
  });
  await q.goto(APP);
  await q.waitForTimeout(300);
  ok('a phone without sync shows nothing', !(await card(q)).shown);
  await lone.close();

  ok('the app never writes the plan file', gh.planWrites === 0, gh.planWrites);
  await me.ctx.close();
  ok('no page errors', errs.length === 0, errs);
  await b.close();
  t.done();
})().catch(e => { console.error(e); process.exit(1); });
