/* Offline changes and the player window, against a small in-memory stand-in for
   the cloud API that follows the same revision rules. */
const { boot, sleep } = require('./app');

function fakeCloud() {
  const rows = new Map(), state = { online: true, loseResponse: false, writes: 0, rows };
  const reply = (body, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => JSON.parse(JSON.stringify(body)) });
  state.put = (slim, op = 'other device') => {
    const id = `test:${slim.id}`, old = rows.get(id);
    const row = { id, sid: slim.sid, space: 'test', slim, revision: (old ? old.revision : 0) + 1, created_at: slim.t,
      updated_at: new Date().toISOString(), deleted_at: slim.da || null, last_operation_id: op };
    rows.set(id, row);
    return row;
  };
  state.fetch = async (url, init = {}) => {
    if (!state.online) throw new TypeError('Failed to fetch');
    const u = new URL(url);
    if (u.pathname === '/games') return reply([...rows.values()].filter(r => !u.searchParams.get('id') || r.id === u.searchParams.get('id')));
    if (u.pathname === '/changes') return reply({ now: new Date().toISOString(), rows: [], purged: [] });
    if (u.pathname !== '/rpc/beer_apply_game_mutation_v2') return reply([]);
    const a = JSON.parse(init.body), row = rows.get(a.p_row_id);
    if (row && row.last_operation_id === a.p_operation_id) return reply({ status: 'idempotent', row });
    if ((row ? row.revision : 0) !== a.p_base_revision) return reply({ status: 'conflict', row: row || null });
    state.writes++;
    const saved = state.put(a.p_slim, a.p_operation_id);
    if (state.loseResponse) { state.loseResponse = false; throw new TypeError('connection lost'); }
    return reply({ status: 'applied', row: saved });
  };
  return state;
}

module.exports = async function (check, games) {
  const cloud = fakeCloud(), errors = [];
  games.slice(-6).forEach(g => cloud.put(JSON.parse(JSON.stringify(g))));
  let w = await boot(errors, { fetch: cloud.fetch });
  const ids = JSON.parse(w.eval('JSON.stringify(DB.map(gameKey))'));
  const reload = async () => {
    const storage = Object.fromEntries(Object.keys(w.localStorage).map(k => [k, w.localStorage.getItem(k)]));
    w.close();
    w = await boot(errors, { fetch: cloud.fetch, storage });
  };
  const abv = id => w.eval(`(getAnyGame('${id}')||{}).abv`), cloudAbv = id => cloud.rows.get(`test:${id}`).slim.abv;
  const edit = (id, v) => w.eval(`(()=>{const g=cloneJson(getAnyGame('${id}'));g.abv=${v};return dbUpdateGame('${id}',g,'test').ok})()`);
  const pending = () => w.eval('OUTBOX.length');
  check('Cloud games load', ids.length === 6 && pending() === 0, `${ids.length} games, ${pending()} pending`);

  cloud.online = false;
  edit(ids[0], 7.1);
  w.eval(`dbDeleteGame('${ids[1]}')`);
  w.eval(`(()=>{const g=cloneJson(getAnyGame('${ids[2]}'));g.id='1700000000000';g.sid='BS-TESTNEW';delete g.rv;dbInsert(g,'test')})()`);
  await sleep(200);
  cloud.online = true;
  await reload();
  check('Offline edit survives a reload and uploads', abv(ids[0]) === 7.1 && cloudAbv(ids[0]) === 7.1);
  check('Offline delete survives a reload and uploads', w.eval(`!!getAnyGame('${ids[1]}').da`) && !!cloud.rows.get(`test:${ids[1]}`).deleted_at);
  check('Offline new game uploads after a reload', cloud.rows.has('test:1700000000000') && pending() === 0, `${pending()} pending`);

  cloud.online = false;
  edit(ids[0], 7.2);
  await sleep(200);
  cloud.online = true;
  w.dispatchEvent(new w.Event('online'));
  await sleep(300);
  check('Offline edit uploads when the connection returns', cloudAbv(ids[0]) === 7.2 && pending() === 0);

  cloud.online = false;
  edit(ids[2], 7.3);
  await sleep(200);
  cloud.put({ ...cloud.rows.get(`test:${ids[2]}`).slim, abv: 9.9 });
  cloud.online = true;
  await reload();
  check('A newer change from another device still wins', abv(ids[2]) === 9.9 && cloudAbv(ids[2]) === 9.9 && pending() === 0);

  for (const withReload of [true, false]) {
    const id = ids[withReload ? 3 : 4];
    cloud.loseResponse = true;
    edit(id, 5.1);
    await sleep(200);
    cloud.online = false;
    edit(id, 5.2);
    await sleep(200);
    cloud.online = true;
    if (withReload) await reload(); else { w.dispatchEvent(new w.Event('online')); await sleep(300); }
    check(`Second edit after a lost response is kept (${withReload ? 'reload' : 'reconnect'})`, abv(id) === 5.2 && cloudAbv(id) === 5.2 && pending() === 0,
      `local ${abv(id)}, cloud ${cloudAbv(id)}, ${pending()} pending`);
  }

  const writes = cloud.writes;
  w.eval(`(()=>{const g=getAnyGame('${ids[5]}');queueMutation('upsert',g,Number(g.rv)||0,false)})()`);
  await reload();
  check('Automatic migrations are not uploaded on their own', cloud.writes === writes && pending() === 0, `${cloud.writes - writes} writes`);

  w.document.querySelector('.nav-tab[data-tab="db"]').click();
  await sleep(300);
  const openPlayers = () => { w.document.getElementById('dbManagePlayers').click(); return w.document.querySelector('[data-save-profile]').dataset.saveProfile; };
  const field = (a, id) => w.document.querySelector(`[data-player-${a}="${id}"]`);
  const save = id => w.document.querySelector(`[data-save-profile="${id}"]`).click();
  const pid = openPlayers();
  field('name', pid).value = 'Renamed Player';
  field('height', pid).value = '180';
  save(pid);
  await sleep(300);
  const person = JSON.parse(w.eval(`JSON.stringify({name:playerDirectory().find(p=>p.id==='${pid}').name,height:window.__beerscale_playerMetaFor('${pid}').height})`));
  check('Save profile also saves a changed name', person.name === 'Renamed Player' && person.height === 180, JSON.stringify(person));
  openPlayers();
  const other = w.eval(`playerDirectory().find(p=>p.id!=='${pid}').name`);
  field('name', pid).value = other;
  save(pid);
  check('Save profile reports a name that is already taken', /already uses/.test(w.document.getElementById('p2PlayerError').textContent));

  // Merge two people who never played together, through the buttons and while offline.
  const pair = JSON.parse(w.eval(`JSON.stringify((()=>{const d=playerDirectory();for(const a of d)for(const b of d)
    if(a.id!==b.id&&a.games&&b.games&&![...DB,...TRASH].some(g=>g.pid.includes(a.id)&&g.pid.includes(b.id)))return {from:a.id,to:b.id,total:a.games+b.games};})())`));
  w.eval(`window.__beerscale_setPlayerMeta('${pair.from}',playerDirectory().find(p=>p.id==='${pair.from}').name,{height:191})`);
  const ratings = fresh => w.eval(`JSON.stringify(A.${fresh ? 'eachGameRating' : 'glickoRatings'}?(()=>{const gs=DB.slice();
    if(${!fresh})return A.glickoRatings(gs).game.map(r=>[r.name,r.rating]).sort();
    let s={};A.eachGameRating(gs,(g,x)=>{s=x});return Object.entries(s).map(([n,r])=>[n,r.rating]).sort();})():null)`);
  ratings(false);
  cloud.online = false;
  openPlayers();
  w.document.querySelector(`[data-merge-target="${pair.from}"]`).value = pair.to;
  w.document.querySelector(`[data-merge-player="${pair.from}"]`).click();
  w.document.getElementById('merge-confirm').click();
  await sleep(200);
  const merged = () => JSON.parse(w.eval(`JSON.stringify({from:playerDirectory().some(p=>p.id==='${pair.from}'),to:playerDirectory().find(p=>p.id==='${pair.to}').games,height:window.__beerscale_playerMetaFor('${pair.to}').height})`));
  const ok = m => !m.from && m.to === pair.total && m.height === 191;
  check('Merging two players moves every game and the profile', ok(merged()), JSON.stringify([pair, merged()]));
  check('Ratings follow a merge before it is uploaded', ratings(false) === ratings(true));
  cloud.online = true;
  await reload();
  await sleep(300);
  const inCloud = [...cloud.rows.values()].filter(r => r.slim.pid && r.slim.pid.includes(pair.from)).length;
  check('A merge survives a reload and uploads', !merged().from && merged().to === pair.total && inCloud === 0 && pending() === 0, `${inCloud} old, ${pending()} pending`);
  check('Sync and player checks ran without errors', !errors.length, errors.join('; '));
  w.close();
};
