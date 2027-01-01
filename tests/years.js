/* Year filter under All-time in Pour Report, Honours and Database. */
const { sleep } = require('./app');

module.exports = async function yearTests(check, w, games) {
  const doc = w.document, errors = [];
  const onError = e => errors.push(e.message);
  w.addEventListener('error', onError);
  // Counted here on its own: games before 9:00 belong to the evening before.
  const yearOf = g => {
    const d = new Date(`${g.d}T12:00:00Z`);
    if (g.tm && Number(g.tm.split(':')[0]) < 9) d.setUTCDate(d.getUTCDate() - 1);
    return String(d.getUTCFullYear());
  };
  const count = y => games.filter(g => yearOf(g) === y).length;
  const open = async tab => { doc.querySelector(`.nav-tab[data-tab="${tab}"]`).click(); await sleep(600); };
  const root = { report: '#report-root', honours: '#hon-scope', db: '#db-scope' };
  const select = tab => doc.querySelector(`${root[tab]} .scope-year`);
  const pick = async (tab, y) => { const s = select(tab); s.value = y; s.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(900); };
  const view = { report: 'RPT', honours: 'HONOURS', db: 'DBTAB' };
  const shown = tab => w.eval(`${view[tab]}.currentGames().map(g=>g.sid)`);
  const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

  check('New Year\'s Eve belongs to the old year until 9:00', w.eval(`
    gameYear({d:'2027-01-01',tm:'02:00'})==='2026' && gameYear({d:'2027-01-01',tm:'09:00'})==='2027' && gameYear({d:'2026-12-31',tm:'23:59'})==='2026'`));

  for (const tab of Object.keys(view)) {
    await open(tab);
    check(`${tab}: all years is the default`, select(tab) && select(tab).value === '' && shown(tab).length === games.length);
    for (const y of ['2024', '2025']) {
      await pick(tab, y);
      check(`${tab}: ${y} shows exactly its games`, count(y) > 0 && same(shown(tab), games.filter(g => yearOf(g) === y).map(g => g.sid)),
        `${shown(tab).length} instead of ${count(y)}`);
    }
    const now = [...select(tab).options].map(o => o.value).filter(Boolean).sort().pop();
    await pick(tab, now);
    check(`${tab}: a year without games says so`, new RegExp(`No games in ${now} yet`).test(doc.querySelector(`#panel-${tab}`).textContent));
    await pick(tab, '');
  }

  await open('honours');
  const ladder = () => [...doc.querySelectorAll('#hon-ladder .lad-row')].map(r => r.textContent.replace(/\s+/g, ' ').trim()).join('|');
  const badges = () => w.eval('JSON.stringify([...computeRankLadder().byName.values()])');
  const records = () => doc.querySelector('#hon-records').textContent;
  const all = ladder(), allBadges = badges(), allRecords = records();
  await pick('honours', '2025');
  const want = w.eval(`JSON.stringify(BeerScale.Analytics.glickoRatings(BeerScale.Analytics.canonicalizeNames(DB.filter(g=>gameYear(g)==='2025'),canonicalNameMap())).game.map(r=>[r.name,r.rating]).sort())`);
  const got = w.eval(`JSON.stringify([...computeRankLadder('2025').byName.values()].map(r=>[r.name,r.rating]).sort())`);
  check('The ladder is rated from that year\'s games only', want === got && ladder() !== all);
  check('Records follow the year', records() !== allRecords);
  check('Rank badges elsewhere keep counting all years', badges() === allBadges);
  const ach = w.eval('HONOURS.achievementGames().length');
  check('Achievements keep counting all years', ach === games.length, String(ach));
  check('The achievements section stays when a filter changes', !!doc.querySelector('#hon-achievements'));
  doc.querySelector('#hon-scope [data-sbscope="lastgame"]').click(); await sleep(300);
  check('Other views ignore the year', shown('honours').length === 1 && !select('honours') && ladder() === all);
  doc.querySelector('#hon-scope [data-sbscope="all"]').click(); await sleep(300);
  await pick('honours', '');
  check('All years brings the full ladder and records back', ladder() === all && records() === allRecords);

  await open('db'); await pick('db', '2025');
  const old = games.find(g => yearOf(g) === '2024');
  w.__beerscale_openGame(old.sid); await sleep(600);
  check('A link to a game from another year still opens it', !!doc.querySelector('#db-games .db-body.open') && select('db').value === '');
  w.removeEventListener('error', onError);
  check('The year filter ran without errors', !errors.length, errors.join('; '));
};
