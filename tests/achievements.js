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
};
