/* Automatic weighing, played with a fake Bluetooth scale that sends the byte
   frames of the real one. */
const { boot, sleep } = require('./app');

module.exports = async function scaleTests(check) {
  const errors = [];
  const w = await boot(errors), doc = w.document;
  let grams = 0;
  const channel = Object.assign(new w.EventTarget(), { startNotifications: async () => {} });
  const device = Object.assign(new w.EventTarget(), { gatt: {
    connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => channel }) }), disconnect() {},
  } });
  // Bluefy rejects the whole request with the number 2 unless every UUID is written in full.
  const full = u => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(u);
  const requestDevice = async o => { if (!(o.optionalServices || []).every(full)) throw 2; return device; };
  Object.defineProperty(w.navigator, 'bluetooth', { value: { requestDevice }, configurable: true });
  let last = 0;
  const timer = setInterval(() => {
    const v = new DataView(new ArrayBuffer(8));
    [0xAC, 5, 0, 0, 0, 0, grams === last ? 0xCA : 0xCE, 0].forEach((b, i) => v.setUint8(i, b));
    v.setUint16(3, Math.round(grams * 10)); last = grams;
    channel.value = v; channel.dispatchEvent(new w.Event('characteristicvaluechanged'));
  }, 50);
  const $ = s => doc.querySelector(s), click = s => $(s).click();
  const type = (s, v) => { $(s).value = v; $(s).dispatchEvent(new w.Event('input', { bubbles: true })); };
  const weigh = async g => { grams = g; await sleep(1300); grams = 0; await sleep(200); };
  const values = a => [0, 1, 2].map(i => $(`[data-${a}="${i}"]`).value).join();
  const rows = p => [...doc.querySelectorAll(`#play-root [id^="${p}"]`)].map(e => e.id.slice(p.length)).join('');
  const game = () => w.eval('JSON.parse(JSON.stringify(__beerscale_currentGame()))');

  check('The simulated scale is off outside previews', w.BeerScale.Scale.simAllowed() === false && w.BeerScale.Scale.simulate() === false);
  [...doc.querySelectorAll('#app button')].find(b => /Standard/.test(b.textContent)).click();
  for (const n of ['A', 'B', 'C']) { click('#newP'); type('#newPName', n); click('#newPAdd'); }
  click('#entryScale');
  const pick = w.navigator.bluetooth.requestDevice;
  w.navigator.bluetooth.requestDevice = async () => { throw 2; };
  click('#scaleConnect'); await sleep(100);
  check('Closing the device list is not shown as a failed connection', /^No scale selected/.test($('#scaleMsg').textContent), $('#scaleMsg').textContent);
  w.navigator.bluetooth.requestDevice = pick;
  click('#scaleConnect'); await sleep(700);
  check('The scale connects with full service IDs', w.BeerScale.Scale.state.status === 'connected', w.BeerScale.Scale.state.error);
  click('#start');
  click('#sname-2'); await weigh(500); await weigh(520); await weigh(490);
  check('Automatic start weights', values('sweight') === '520,490,500', values('sweight'));
  click('#toRound1');
  check('The first weigh-in sets the order, announcer first', rows('prow-') === '012' && game()._weighOrder.join('') === '201', rows('prow-'));
  await weigh(480);
  check('Nothing counts before the target', values('weight') === ',,', values('weight'));
  type('#targetW', '480'); await weigh(481); type('[data-weight="1"]', '490'); await weigh(478);
  check('A typed weight stays and the scale goes on', values('weight') === '481,490,478', values('weight'));
  click('[data-reweigh="round:2"]'); await weigh(479);
  check('Weigh again replaces one weight', values('weight') === '481,490,479', values('weight'));
  click('#finish');
  const r = game().rounds[0];
  check('How each weight was entered is stored', r.entrySources === 'smr' && r.entryFirst[2] === 478, JSON.stringify(r.entrySources));
  check('The next round starts with its announcer', rows('prow-') === '120', rows('prow-'));
  click('#toFinal');
  await weigh(14.6);
  check('No cup counts before every estimate', values('fw') === ',,', values('fw'));
  ['14', '60', '61'].forEach((v, i) => type(`[data-ft="${i}"]`, v));
  await weigh(60.4); await weigh(62); await weigh(14.6);
  check('Only the empty cups are weighed, light cans included', values('fw') === '14.6,60.4,62' && values('ft') === '14,60,61', values('fw'));
  click('#recF'); await sleep(300);
  const saved = JSON.parse(w.eval(`(()=>{const L=BeerScale.LegacyAdapter,s=DB.find(x=>x.id===__beerscale_currentGame().id),b=L.domainToCompact(L.compactToDomain(s));
    return JSON.stringify([s,b].map(g=>[g.ses,g.r[0].es,g.r[0].eo,g.f.es]))})()`));
  check('Entry sources survive the storage round trip', JSON.stringify(saved[0]) === JSON.stringify(saved[1]) && saved[0][0] === 'sss' && saved[0][3] === 'sss', JSON.stringify(saved));
  check('Automatic weighing ran without errors', !errors.length, errors.join('; '));
  clearInterval(timer); w.close();
};
