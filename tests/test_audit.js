"use strict";

// The whole app walked through the way somebody would, looking for what has
// come loose rather than for any one feature (147). Written after the helper
// was found lighting up a Feed button nobody could see: breastfed or mixed,
// Feed is split into L | R and the plain button is hidden, and nothing had
// ever asked the helper anything with the split showing. So:
//
//   - every helper answer with a Show me button, in every way of feeding,
//     ends on a screen that is open and, where it lights something, on
//     something that can actually be seen;
//   - every button in the top bar and behind ⋯ opens one screen, and that
//     screen's ← comes back to the main one;
//   - every element the script looks up by id is in the page, and every
//     place the helper sends you to exists;
//   - and none of it throws.
//
// This is also what the monthly check runs first: it costs nothing to run,
// and a failure here names the thing that broke.

const h = require('./helpers');
const t = h.tally();
const ok = t.ok;
const TZ = process.env.TZ || 'UTC';

const src = h.source('app.js');
const html = h.source('index.html');

// ---------- ids: the script and the page agree ----------
const htmlIds = new Set();
html.replace(/\sid="([^"]+)"/g, (m, id) => { htmlIds.add(id); return m; });
const missing = [];
src.replace(/getElementById\("([^"]+)"\)/g, (m, id) => { if (!htmlIds.has(id)) missing.push(id); return m; });
ok('every id the script looks up is in the page', missing.length === 0, missing);

const start = src.indexOf('var HELPER_TOPICS = [');
const end = src.indexOf('\n  ];', start);
// eslint-disable-next-line no-eval
const topics = eval(src.slice(start + 'var HELPER_TOPICS = '.length, end + 4));
ok('the helper topics can be read', Array.isArray(topics) && topics.length > 30, topics && topics.length);
const goIds = [];
topics.forEach(x => { if (x.go) goIds.push(x.go.main || x.go.settings || x.go.click); });
src.replace(/go: \{ (?:main|settings|click): "([^"]+)" \}/g, (m, id) => { goIds.push(id); return m; });
const goMissing = goIds.filter(id => !htmlIds.has(id));
ok('everywhere the helper sends you to exists', goMissing.length === 0, goMissing);

const FEEDING = { 'not set': '', breastfed: 'breast', mixed: 'mixed', formula: 'formula' };

(async () => {
  const b = await h.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: TZ });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));

  async function fresh(feeding) {
    await page.goto(h.APP);
    await page.evaluate(f => {
      localStorage.clear();
      if (f) localStorage.setItem('baby-tracker-feeding', f);
    }, feeding);
    await page.goto(h.APP);
    await page.waitForTimeout(250);
  }
  const screens = () => page.evaluate(() =>
    Array.from(document.querySelectorAll('.screen')).filter(s => !s.hidden).map(s => s.id));

  // ---------- every Show me, every way of feeding ----------
  const unlit = [];
  const unopened = [];
  const unreached = [];
  for (const [name, feeding] of Object.entries(FEEDING)) {
    await fresh(feeding);
    for (const topic of topics) {
      if (!topic.go) continue;
      // The way of feeding changes only the main screen's buttons.
      if (name !== 'not set' && !topic.go.main) continue;
      await page.evaluate(() => {
        if (document.getElementById('screenHelper').hidden) document.getElementById('helperTopOpen').click();
      });
      await page.waitForTimeout(60);
      await page.fill('#helperInput', topic.title.en);
      await page.press('#helperInput', 'Enter');
      await page.waitForTimeout(80);
      // Asked by its own name; failing that, offered as "or did you mean".
      let found = await page.evaluate(id => !!document.querySelector('[data-topic="' + id + '"]'), topic.id);
      if (!found) {
        await page.evaluate(title => {
          const alt = Array.from(document.querySelectorAll('.helper-more .helper-action')).find(x => x.textContent === title);
          if (alt) alt.click();
        }, topic.title.en);
        await page.waitForTimeout(80);
        found = await page.evaluate(id => !!document.querySelector('[data-topic="' + id + '"]'), topic.id);
      }
      if (!found) { if (name === 'not set') unreached.push(topic.id); continue; }
      await page.evaluate(id => {
        const bubble = document.querySelector('[data-topic="' + id + '"]');
        const go = Array.from(bubble.querySelectorAll('.helper-action')).find(x => /Show me|Открыть/.test(x.textContent));
        go.click();
      }, topic.id);
      await page.waitForTimeout(400);
      const seen = await screens();
      if (topic.go.click) {
        if (seen.length !== 1 || seen[0] === 'screenHelper') unopened.push(name + ': ' + topic.id + ' → ' + seen.join());
        continue;
      }
      const lit = await page.evaluate(() => {
        const spot = document.querySelector('.helper-spot');
        if (!spot) return null;
        const r = spot.getBoundingClientRect();
        return { id: spot.id || spot.className, seen: r.width > 0 && r.height > 0 };
      });
      if (!lit || !lit.seen) unlit.push(name + ': ' + topic.id + ' → ' + (lit ? lit.id + ' (hidden)' : 'nothing lit'));
    }
  }
  ok('every helper topic with a Show me can be reached by its own name', unreached.length === 0, unreached);
  ok('every Show me that opens a screen opens one', unopened.length === 0, unopened);
  ok('every Show me that lights something lights something you can see, whatever the feeding', unlit.length === 0, unlit);

  // The two that went wrong, by name.
  await fresh('breast');
  await page.evaluate(() => document.getElementById('helperTopOpen').click());
  await page.fill('#helperInput', 'как записать кормление');
  await page.press('#helperInput', 'Enter');
  await page.waitForTimeout(100);
  await page.evaluate(() => document.querySelector('[data-topic="log-feed"] .helper-action').click());
  await page.waitForTimeout(400);
  ok('breastfed, "how do I log a feed" lights the L | R buttons',
    await page.evaluate(() => document.getElementById('feedSplit').classList.contains('helper-spot')));

  // ---------- every screen opens and comes back ----------
  await fresh('');
  const openers = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.topbar button[id], .more-item[id]')).map(x => x.id));
  ok('the top bar and ⋯ are found', openers.length >= 12, openers);
  const broken = [];
  for (const id of openers) {
    await fresh('');
    await page.evaluate(x => document.getElementById(x).click(), id);
    await page.waitForTimeout(200);
    const open = await screens();
    if (open.length !== 1) { broken.push(id + ': ' + open.join()); continue; }
    if (open[0] === 'screenMain') continue;   // opens something on the main screen (⋯ itself)
    const back = await page.evaluate(sid => {
      const btn = document.querySelector('#' + sid + ' .topbar .icon-btn');
      if (!btn) return false;
      btn.click();
      return true;
    }, open[0]);
    await page.waitForTimeout(150);
    const after = await screens();
    if (!back) broken.push(id + ': ' + open[0] + ' has no ←');
    else if (after.join() !== 'screenMain') broken.push(id + ': ← from ' + open[0] + ' → ' + after.join());
  }
  ok('every screen opens on its own and its ← comes back to the main one', broken.length === 0, broken);

  ok('no page errors', errs.length === 0, errs);
  await b.close();
  t.done();
})().catch(e => { console.error(e); process.exit(1); });
