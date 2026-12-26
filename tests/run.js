/* Boots the real index.html offline and checks it before every deployment.
   `npm test` runs the checks; `npm test -- --update` rewrites the expected
   results after an intended scoring change. */
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { webcrypto } = require('crypto');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const games = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/games.json'), 'utf8'));
const expectedFile = path.join(__dirname, 'fixtures/expected.json');
const sleep = ms => new Promise(r => setTimeout(r, ms));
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

async function boot(errors) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String((e.detail && e.detail.stack) || e.message).slice(0, 300)));
  vc.on('error', (...a) => errors.push(a.map(String).join(' ').slice(0, 300)));
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', url: 'https://scaling.test/', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      Object.defineProperty(w, 'crypto', { value: webcrypto });
      Object.assign(w, { isSecureContext: true, TextEncoder, TextDecoder, structuredClone, scrollTo() {} });
      w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
      w.Element.prototype.scrollIntoView = () => {};
      w.ResizeObserver = w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
      // Never contact the live database from a test.
      w.fetch = async () => { throw new TypeError('offline test'); };
      w.localStorage.setItem('beerScale.space.v1', 'test');
      w.localStorage.setItem('beerScale.profileSpace.v3', 'a'.repeat(64));
    },
  });
  await sleep(2000);
  return dom.window;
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
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
