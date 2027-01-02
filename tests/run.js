/* Boots the real index.html offline and checks it before every deployment.
   `npm test` runs the checks; `npm test -- --update` rewrites the expected
   results after an intended scoring change. */
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { boot, html, sleep } = require('./app');
const syncTests = require('./sync'), scaleTests = require('./scale'), yearTests = require('./years');

const games = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/games.json'), 'utf8'));
const expectedFile = path.join(__dirname, 'fixtures/expected.json');
let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n      ${detail}`}`);
}

function syntax() {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'scaling-')), 'script.js');
  const bad = [];
  let count = 0;
  for (const [, attrs, code] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/json/.test(attrs) || !code.trim()) continue;
    count++;
    fs.writeFileSync(tmp, code);
    try { execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' }); } catch (e) { bad.push(`script ${count}: ${String(e.stderr).slice(0, 200)}`); }
  }
  check(`${count} inline scripts have valid syntax`, count > 0 && !bad.length, bad.join('; '));
}

(async () => {
  syntax();
  const errors = [];
  const w = await boot(errors);
  check('App starts without errors', !errors.length, errors.join('; '));

  w.__fixture = JSON.stringify(games);
  const loaded = w.eval(`(()=>{suppressCloudSync=true;const n=mergeGames(JSON.parse(__fixture),'test');suppressCloudSync=false;
    return JSON.stringify({n,quarantined:QUARANTINE.length});})()`);
  check(`All ${games.length} test games load`, loaded === JSON.stringify({ n: games.length, quarantined: 0 }), loaded);

  const changed = JSON.parse(w.eval(`(()=>{const L=BeerScale.LegacyAdapter,bad=[];for(const g of DB){
    const a=JSON.stringify(L.domainToCompact(L.compactToDomain(g))),b=JSON.stringify(L.domainToCompact(L.compactToDomain(JSON.parse(a))));
    if(a!==b)bad.push(g.sid);}return JSON.stringify(bad);})()`));
  check('Every game survives the storage round trip byte for byte', !changed.length, changed.join(', '));

  const results = JSON.parse(w.eval(`JSON.stringify(Object.fromEntries(DB.map(g=>[g.sid,BeerScale.Analytics.gameOutcome(g)])))`));
  const text = '{\n' + Object.keys(results).sort().map(k => `${JSON.stringify(k)}:${JSON.stringify(results[k])}`).join(',\n') + '\n}\n';
  if (process.argv.includes('--update')) fs.writeFileSync(expectedFile, text);
  const expected = JSON.parse(fs.readFileSync(expectedFile, 'utf8'));
  const diff = Object.keys({ ...expected, ...results }).filter(k => JSON.stringify(expected[k]) !== JSON.stringify(results[k]));
  check('Winners, losers and points are unchanged', !diff.length, diff.join(', '));

  for (const gate of ['finalQaCore', 'finalReadyToShip', 'scalingReleaseGate']) {
    let r, detail = '';
    try { r = await w.BeerScale.Test[gate](); detail = JSON.stringify(r).slice(0, 1500); } catch (e) { detail = e.message; }
    check(`Built-in check ${gate}`, !!r && r.pass === true, detail);
  }

  errors.length = 0;
  w.__beerscale_dbChanged();
  for (const tab of [...new Set([...w.document.querySelectorAll('.nav-tab')].map(b => b.dataset.tab))]) {
    const before = errors.length;
    w.document.querySelector(`.nav-tab[data-tab="${tab}"]`).click();
    await sleep(1000);
    check(`Tab "${tab}" opens without errors`, errors.length === before, errors.slice(before).join('; '));
    if (tab === 'honours') {
      const rows = [...w.document.querySelectorAll('#hon-records .rec-tier-names')];
      check('Record holders are listed in full with links',
        rows.length > 0 && rows.every(r => r.querySelector('.player-link') && !r.querySelector('details') && !/others tied/.test(r.textContent)));
    }
  }
  const tabs = [...w.document.querySelectorAll('.nav-tab')].map(b => b.dataset.tab);
  check('Honours and Database come before the other tabs, Modes is last', tabs.join() === 'play,report,honours,db,import,settings,modes', tabs.join());

  w.document.querySelector('.nav-tab[data-tab="report"]').click();
  for (const scope of ['all', 'session', 'lastgame']) {
    w.document.querySelector(`#report-root [data-scope="${scope}"]`).click();
    await sleep(2500);
    const first = w.document.querySelector('#report-root > section');
    check(`Report "${scope}" starts with the highlights`, first.dataset.section === 'highlights' && first.querySelectorAll('.insight-item').length >= 3);
  }
  const extra = w.eval(`BeerScale.Insights.milestoneFacts([{kind:'achievement',who:'A',title:'X',value:'Silver tier reached · 5'},{kind:'global-record',who:'A',title:'🥇 Best game',value:'1.00g'},{kind:'global-record',tied:true,who:'B',title:'Y',value:'0.0g'}]).map(f=>f.headline)`);
  check('New records outrank tiers, tied records are left out', JSON.stringify(extra) === JSON.stringify(['A: Best game', 'A: X']), JSON.stringify(extra));
  const merged = w.eval(`(()=>{const games=DB.slice(0,2).map(g=>({...g})),name=games[0].p[0];games[1].p=games[0].p;
    const b=BeerScale.Insights.build(games,{scopeKind:'session',baselineGames:[],analysis:{},phase4:{}});return b.primary.length;})()`);
  check('Session highlights build without earlier games', merged >= 1, String(merged));
  const tierText = w.eval(`BeerScale.Insights.milestoneFacts([{kind:'achievement',who:'A',title:'T',value:'Gold tier reached · 1.8',info:'Stay sharp all night. Stay below 🥉 3g · 🥈 2g'}])[0].detail`);
  check('A tier highlight explains the achievement in full sentences', tierText === 'Gold tier. Stay sharp all night.', tierText);
  w.document.querySelector('#report-root [data-scope="all"]').click();
  await sleep(2500);
  const order = [...w.document.querySelectorAll('#report-root > section, #report-root > .rpt-group')].filter(x => x.style.display !== 'none').map(x => x.dataset.section || x.dataset.group);
  check('Report shows highlights, standings, then five folded groups', order.join() === 'highlights,standings,form,accuracy,points,drinks,numbers' && !w.document.querySelector('.rpt-group[open]'), order.join());
  const counts = w.eval(`JSON.stringify((()=>{const c={};for(const g of BeerScale.Analytics.canonicalizeNames(DB.slice(),canonicalNameMap()))for(const n of g.p)c[n]=(c[n]||0)+1;return c;})())`);
  const played = JSON.parse(counts), ranked = [...w.document.querySelectorAll('#rank .rank-row')].map(r => played[r.dataset.player] >= 5);
  check('Players under 5 games come after everyone else', ranked.lastIndexOf(true) < (ranked.indexOf(false) < 0 ? Infinity : ranked.indexOf(false)), ranked.join());
  for (const g of w.document.querySelectorAll('.rpt-group')) { g.open = true; g.dispatchEvent(new w.Event('toggle')); }
  for (const h of w.document.querySelectorAll('.rpt-group section.collapsed > .sec-head')) h.click();
  await sleep(12000);
  const unfinished = [...w.document.querySelectorAll('.rpt-group > section')].filter(x => x.style.display !== 'none' && (!x.dataset.v11Rendered || [...x.querySelectorAll('.v107-note')].some(n => n.textContent === 'Calculating…') || [...x.querySelectorAll('[data-v106-family-host]')].some(h => !h.textContent.trim())));
  check('Every part of every group fills in when opened', !unfinished.length, unfinished.map(x => x.id || x.dataset.adv || x.dataset.section).join());
  for (const g of w.document.querySelectorAll('.rpt-group')) { g.open = false; g.dispatchEvent(new w.Event('toggle')); }
  await sleep(1000);

  const regular = w.eval(`(()=>{const c={};for(const g of BeerScale.Analytics.canonicalizeNames(DB.slice(),canonicalNameMap()))for(const n of g.p)c[n]=(c[n]||0)+1;return JSON.stringify(Object.entries(c).sort((a,b)=>b[1]-a[1])[0]);})()`);
  const [regularName, regularGames] = JSON.parse(regular);
  w.BeerScale.Views.Drawer.open(regularName);
  w.document.querySelector('[data-profile-tab="performance"]').click();
  await sleep(1500);
  const points = () => (w.document.querySelector('.ga-card svg path').getAttribute('d').match(/[ML]/g) || []).length;
  check('The profile draws one point per game', points() === Math.min(50, regularGames), `${points()} points for ${regularGames} games`);
  w.document.querySelector('#drawerClose').click();

  await yearTests(check, w, games);
  const doc = w.document;
  check('No stray text between the page elements', ![...doc.body.childNodes].some(n => n.nodeType === 3 && n.data.trim()));
  doc.querySelector('.nav-tab[data-tab="play"]').click();
  const visible = s => [...doc.querySelectorAll(s)];
  visible('#app button').find(b => /Standard/.test(b.textContent)).click();
  while (visible('#app [data-rm]').length > 2) doc.querySelector('#app [data-rm]').click();
  while (visible('#app [data-rm]').length < 2) doc.querySelector('#app [data-pick]:not([disabled])').click();
  const type = (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
  doc.querySelector('#start').click();
  visible('#app input').forEach((el, i) => type(el, String(620 - i)));
  doc.querySelector('#toRound1').click();
  type(doc.querySelector('#targetW'), '580');
  type(doc.querySelector('[data-weight="0"]'), '581');
  doc.querySelector('#finish').click();
  check('"Finish round" names the missing player', /Still missing/.test(doc.querySelector('#warnLine').textContent)
    && doc.activeElement === doc.querySelector('[data-weight="1"]') && !doc.querySelector('[data-weight="0"]').classList.contains('missing'));
  type(doc.querySelector('[data-weight="1"]'), '583');
  doc.querySelector('#finish').click();
  check('A complete round is still recorded', !!doc.querySelector('#undoRound'));

  const progress = doc.createElement('div'), tiers = [];
  for (const g of games) {
    w.__g = JSON.stringify(g);
    progress.innerHTML = w.eval('V105.newAchievementHtml(DB.find(x=>x.sid===JSON.parse(__g).sid))');
    for (const row of progress.querySelectorAll('.new-achievement-row')) if (/tier reached/.test(row.textContent)) tiers.push(row);
    if (tiers.length) break;
  }
  check('Medal achievements on the results screen say what they are for',
    tiers.length > 0 && tiers.every(r => r.querySelectorAll('small').length === 2 && r.querySelector('small').textContent.trim()));

  w.BeerScalePerformance.record('test', 5);
  doc.body.insertAdjacentHTML('beforeend', '<div id="v11-perf-lines"></div>');
  let perf = '';
  try { w.BeerScalePerformance.renderDiagnostics(); perf = doc.querySelector('#v11-perf-lines').textContent; } catch (e) { perf = e.message; }
  check('Diagnostics lists the timings', /5 ms/.test(perf), perf);

  await syncTests(check, games);
  await scaleTests(check);

  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
