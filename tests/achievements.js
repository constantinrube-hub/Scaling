/* Achievement counters, recounted here on their own from the stored games. */
module.exports = function achievementTests(check, w) {
  const run = (setup, name) => {
    w.__setup = JSON.stringify(setup); w.__name = name;
    return JSON.parse(w.eval(`(()=>{const gs=JSON.parse(__setup),s=V105.achievementState(__name,gs);
      return JSON.stringify({un:[...s.unlocked],pr:s.progress,oc:s.occurrences});})()`));
  };
  const db = JSON.parse(w.eval('JSON.stringify(BeerScale.Analytics.canonicalizeNames(DB,canonicalNameMap()))'));
  const names = [...new Set(db.flatMap(g => g.p))];

  // Mirror Match: same distance, other side, never 0.0g, once per round.
  const off = (r, i) => (r.w[i] == null || r.dv[i] == null ? 0 : Math.round((r.w[i] - (r.pt && r.pt[i] != null ? r.pt[i] : r.tg)) * 10));
  const mirror = n => db.reduce((sum, g) => {
    const i = g.p.indexOf(n);
    return i < 0 ? sum : sum + g.r.filter(r => off(r, i) !== 0 && g.p.some((_, j) => j !== i && off(r, j) === -off(r, i))).length;
  }, 0);
  const wrong = names.filter(n => run(db, n).pr.mirrormatch[0] !== mirror(n));
  check('Mirror Match counts every mirrored round once', !wrong.length && names.some(n => mirror(n) > 0), wrong.join(', '));

  // Tiebreak Titan: A and B tie for last, B loses the tiebreaker, C is not involved.
  const game = (id, d, tm, more = {}) => ({ id, sid: id, d, tm, n: 1, p: ['A', 'B', 'C'], mn: 20, mx: 50, sw: [600, 600, 600], ai: 0,
    r: [[9, 1, 2], [1, 9, 2], [3, 2, 1]].map((dv, k) => ({ tg: 570 - 30 * k, w: dv.map(x => 570 - 30 * k + x), dv, h: [false, false, false], l: k === 2 ? null : k, lt: null, td: null, rt: null })),
    f: { l: null, dv: [1, 1, 1], fe: [300, 300, 300], fw: [301, 301, 301] }, ...more });
  const tied = Array.from({ length: 5 }, (_, k) => game(`t${k}`, `2026-10-0${k + 1}`, '20:00', { tb: [{ l: 1, idx: [0, 1], act: 100, est: [110, 150], obj: 'Key' }] }));
  w.__g = JSON.stringify(tied[0]);
  const o = JSON.parse(w.eval('JSON.stringify(BeerScale.Analytics.gameOutcome(JSON.parse(__g)))'));
  const titan = n => run(tied, n).pr.tbtitan[0];
  check('Tiebreak Titan counts only tiebreakers you were in and survived',
    o.decided && o.loser === 'B' && titan('A') === 5 && titan('B') === 0 && titan('C') === 0 && run(tied, 'A').un.includes('tbtitan'), JSON.stringify([o, titan('A'), titan('B'), titan('C')]));

  // New Year's Resolution: C wins each of these games.
  const has = (gs, n) => run(gs, n).un.includes('newyearsresolution');
  const other = game('x', '2027-01-03', '20:00', { p: ['A', 'B', 'D'] });
  check('New Year\'s Resolution looks at your own first game of the year',
    has([other, game('y', '2027-01-04', '20:00')], 'C') && !has([game('z', '2026-12-30', '20:00')], 'C'));
  check('A game before 9:00 on 1 January belongs to the old year', !has([game('n', '2027-01-01', '02:00')], 'C') && has([game('m', '2027-01-01', '09:00')], 'C'));

  // Good Morning: one short session is enough. 9:00 is too late.
  const morning = tm => run([game(`e${tm}`, '2026-10-02', tm)], 'C').un.includes('goodmorning');
  check('Good Morning counts in short sessions too', morning('04:00') && morning('08:59') && !morning('03:59') && !morning('09:00'));

  // Post-Credits Scene: the tiebreaker has to be in game 11 or later of the session.
  const night = k => Array.from({ length: 11 }, (_, j) => game(`n${k}-${10 + j}`, '2026-10-02', `${10 + j}:00`, j === k ? { tb: tied[0].tb } : {}));
  const credits = (k, n) => run(night(k), n).un.includes('postcredits');
  check('Post-Credits Scene needs a survived tiebreaker after 10 games', credits(10, 'A') && !credits(10, 'B') && !credits(10, 'C') && !credits(9, 'A'));

  // Podium Regular: with three players everybody would be on it.
  const sessions = players => Array.from({ length: 6 }, (_, d) => Array.from({ length: 5 }, (_, j) => {
    const g = game(`p${players}-${d}-${j}`, `2026-10-0${d + 1}`, `${15 + j}:00`);
    if (players === 4) { g.p.push('D'); g.sw.push(600); g.r.forEach(r => { r.w.push(r.tg + 2); r.dv.push(2); r.h.push(false); }); g.f.dv.push(1); g.f.fe.push(300); g.f.fw.push(301); }
    return g;
  })).flat();
  const podium = k => run(sessions(k), 'C').pr.podiumregular[0];
  check('Podium Regular needs four players in the session', podium(3) === 0 && podium(4) === 5, `${podium(3)}, ${podium(4)}`);

  const totals = names.map(n => { w.__name = n; return JSON.parse(w.eval(`(()=>{const gs=BeerScale.Analytics.canonicalizeNames(DB,canonicalNameMap()),s=V105.achievementState(__name,gs),d=document.createElement('div');
    const e=V105.profileExtras(__name,gs);d.innerHTML=e.achievements;return JSON.stringify([e.unlocked,V105.DEF.filter(x=>s.unlocked.has(x[0])).length,s.unlocked.size])})()`)); });
  check('The profile total leaves out removed achievements', totals.every(([shown, real]) => shown === real) && totals.some(([, real, raw]) => raw > real));

  // Nemesis Slayer and Revenge Tour: B wins while A is far off, then A wins.
  const duel = (id, k, winner) => {
    const good = [1, 1, 1], bad = [9, 9, 9], a = winner === 'A' ? good : bad, b = winner === 'A' ? bad : good;
    return { id: `${id}${10 + k}`, sid: `${id}${10 + k}`, d: '2026-10-02', tm: '20:00', n: k + 1, p: ['A', 'B'], mn: 20, mx: 50, sw: [600, 600], ai: 0,
      r: a.map((x, j) => ({ tg: 570 - 30 * j, w: [570 - 30 * j + x, 570 - 30 * j + b[j]], dv: [x, b[j]], h: [false, false], l: winner === 'A' ? 1 : 0, lt: null, td: null, rt: null })),
      f: { l: winner === 'A' ? 1 : 0, dv: winner === 'A' ? [1, 5] : [5, 1], fe: [300, 300], fw: winner === 'A' ? [301, 305] : [305, 301] } };
  };
  const series = (id, results) => run([...results].map((x, k) => duel(id, k, x)), 'A').un;
  check('Nemesis Slayer needs 5 shared games before the three wins',
    series('q', 'BBBBBAAA').includes('nem') && !series('r', 'BBBBAAA').includes('nem') && !series('s', 'BBBBBAABA').includes('nem'));
  check('Nemesis Slayer stays after a later loss', series('u', 'BBBBBAAAB').includes('nem'));
  check('Revenge Tour counts five answered losses', series('v', 'BABABABABA').includes('revenge') && !series('w', 'BABABABAA').includes('revenge'));
  // A game without the opponent in between does not end the chance for revenge.
  const apart = [0, 1, 2, 3, 4].flatMap(k => {
    const solo = duel('y', 30 + k, 'B'); solo.p = ['A', 'Z'];
    return [Object.assign(duel('x', 3 * k, 'B')), solo, duel('x', 3 * k + 2, 'A')].map((g, j) => ({ ...g, id: `x${10 + 3 * k + j}`, sid: `x${10 + 3 * k + j}` }));
  });
  check('Revenge Tour waits for the next shared game', run(apart, 'A').un.includes('revenge'));

  // Slump Buster: five games without a win before midnight, the win after it.
  const late = (id, date, tm) => ['BBBBB', 'A'].flatMap((part, half) => [...part].map((winner, k) => {
    const g = duel(id, half * 5 + k, winner);
    return half ? { ...g, d: date, tm } : { ...g, tm: `${19 + k}:00` };
  }));
  check('Slump Buster follows the session past midnight, not the calendar day',
    run(late('l', '2026-10-03', '00:30'), 'A').un.includes('slumpbuster') && !run(late('k', '2026-10-03', '20:00'), 'A').un.includes('slumpbuster'));

  // Standings during a game, scored here on their own: Points, Lightnings and Horses from the stored rounds.
  const standings = (g, n) => {
    const rows = g.p.map(() => [0, 0, 0]);
    g.r.slice(0, n).forEach(r => {
      if (r.l != null) rows[r.l][0]++;
      if (r.ta && r.ta.length) r.ta.forEach(([i, k]) => { rows[i][0] += k; }); else if (r.rt != null) rows[r.rt][0] += Math.max(1, r.rtn || 1);
      (r.h || []).forEach((h, i) => { if (h) rows[i][1]++; });
      if (r.lt != null) rows[r.lt][2]++;
      (r.mli || []).forEach((m, i) => { rows[i][2] += m || 0; });
    });
    const key = rows.map(([p, h, l]) => (p + Math.floor(l / 3) - Math.floor(h / 3)) * 100 - (h % 3) * 10 + (l % 3));
    return key.map(k => 1 + key.filter(o => o < k).length);
  };
  const plain = db.filter(g => { const c = g.cfg || {}; return [c.horseConversion, c.lightningConversion].every(v => v == null || +v === 3) && !c.startPointHandicap && !c.startHorseHandicap
    && (!(g.ml || []).some(Number) || [...g.r, g.f].some(r => r && (r.mli || []).some(Number))); });
  w.__plain = JSON.stringify(plain);
  const appRanks = JSON.parse(w.eval('JSON.stringify(JSON.parse(__plain).map(g=>g.r.map((_,n)=>g.p.map(p=>__beerscale_standingsAfter(g,n+1).find(x=>x.name===p).rank))))'));
  const offRanks = plain.filter((g, k) => JSON.stringify(appRanks[k]) !== JSON.stringify(g.r.map((_, n) => standings(g, n + 1))));
  check('Standings during a game follow the rounds', plain.length > 0 && !offRanks.length && appRanks.some(g => g.some(r => Math.max(...r) > 1)), `${offRanks.length} of ${plain.length} games differ`);

  // Escape Artist and Wire to Wire on hand-made games: A never loses a round, B loses two, C one.
  const clear = (id, losers, final) => { const g = game(id, '2026-10-05', '20:00'); g.r.forEach((r, k) => { r.l = losers[k]; }); g.f = { l: final, dv: [1, 1, 1].map((x, i) => x + (i === final ? 4 : 0)), fe: [300, 300, 300], fw: [1, 1, 1].map((x, i) => 300 + x + (i === final ? 4 : 0)) }; return g; };
  check('Wire to Wire needs first place after every round', run([clear('wa', [1, 1, 2], 2)], 'A').un.includes('wire') && !run([clear('wb', [0, 1, 1], 2)], 'A').un.includes('wire'));
  check('Escape Artist needs last place before the Final Round', run([clear('ea', [1, 2, 1], 2)], 'C').un.includes('escape') === false
    && run([clear('eb', [1, 2, 1], 0)], 'A').un.includes('escape') === false);

  // Containers: the older label and mixed games count.
  const sip = (id, more) => ({ ...clear(id, [1, 1, 2], 2), ...more });
  const crown = run([sip('ca', { dt: 'Glass' }), sip('cb', { dk: 'Beer (Can)' }), sip('cc', { dk: 'Bottle' })], 'A');
  check('Container Crown counts games with the older container label', crown.un.includes('containercrown'));
  check('Mixed Master counts mixed games', run([sip('cd', { mm: 1, pdt: ['Can', 'Glass', 'Glass'] })], 'A').pr.mixedmaster[0] === 1);

  // Clutch Horse: A and B go into the Final Round level, one Point each. A's Horse there decides it.
  const clutch = (id, more = {}) => { const g = game(id, '2026-10-06', '20:00');
    g.r.forEach((r, k) => { r.l = [0, 1, null][k]; });
    g.f = { l: null, dv: [0, 3, 1], fe: [300, 300, 300], fw: [300, 303, 301], ...more }; return g; };
  const lostAnyway = { ...clutch('cz'), r: clutch('cz').r.map((r, k) => ({ ...r, h: [false, k === 0, false] })), tb: [{ l: 0, idx: [0, 1], act: 100, est: [150, 110], obj: 'Key' }] };
  w.__g = JSON.stringify(lostAnyway);
  const lostBy = w.eval('BeerScale.Analytics.gameOutcome(JSON.parse(__g)).loser');
  check('Clutch Horse is not awarded for a game lost in the tiebreaker',
    run([clutch('cy')], 'A').un.includes('clutchhorse') && lostBy === 'A' && !run([lostAnyway], 'A').un.includes('clutchhorse'), String(lostBy));

  // Medals have to follow the numbers in the description.
  const defs = JSON.parse(w.eval('JSON.stringify(V105.DEF)')), num = t => Number(t.replace('−', '-'));
  const mismatch = [];
  for (const n of names) {
    w.__name = n;
    const s = JSON.parse(w.eval('JSON.stringify((({progress,tiers})=>({progress,tiers}))(V105.achievementState(__name,BeerScale.Analytics.canonicalizeNames(DB,canonicalNameMap()))))'));
    for (const [id, , title, text] of defs) {
      const steps = ['🥉', '🥈', '🥇'].map(m => (text.match(new RegExp(`${m} (?:over )?([−-]?[0-9.]+)`, 'u')) || [])[1]);
      const value = s.progress[id] && s.progress[id][0];
      // These two store the medal reached, not the measured value.
      if (['untouch', 'groupchaos'].includes(id) || steps.some(x => x == null) || value == null) continue;
      const [a, , c] = steps.map(num), down = a > c, got = steps.map(num).filter(x => (down ? value <= x : value >= x)).length;
      const level = ['Bronze', 'Silver', 'Gold'].indexOf((s.tiers[id] || {}).level) + 1;
      if (level !== got) mismatch.push(`${title}: ${value} gives ${level}, text says ${got}`);
    }
  }
  check('Medals match the numbers in the description', !mismatch.length, [...new Set(mismatch)].slice(0, 12).join('\n      '));

  // Student: the third target leaves the bounds of 20 to 50g.
  const calls = Array.from({ length: 10 }, (_, k) => { const g = clear(`st${k}`, [0, 0, 1], 1); g.r.forEach((r, j) => { r.an = 0; r.tg = [570, 540, 480][j]; r.w = r.dv.map(x => r.tg + x); }); return g; });
  check('Student leaves out targets outside the bounds', run(calls, 'A').pr.prof[0] === 20, String(run(calls, 'A').pr.prof[0]));
};
