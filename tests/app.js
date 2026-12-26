/* Starts the real index.html in jsdom. */
const fs = require('fs'), path = require('path');
const { webcrypto } = require('crypto');
const { JSDOM, VirtualConsole } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function boot(errors, { fetch, storage } = {}) {
  const vc = new VirtualConsole();
  // Observers can still fire while a window is being closed; that is not an app error.
  let closed = false;
  vc.on('jsdomError', e => closed || errors.push(String((e.detail && e.detail.stack) || e.message).slice(0, 300)));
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
      w.fetch = fetch || (async () => { throw new TypeError('offline test'); });
      w.localStorage.setItem('beerScale.space.v1', 'test');
      w.localStorage.setItem('beerScale.profileSpace.v3', 'a'.repeat(64));
      for (const [k, v] of Object.entries(storage || {})) w.localStorage.setItem(k, v);
    },
  });
  const close = dom.window.close.bind(dom.window);
  dom.window.close = () => { closed = true; close(); };
  await sleep(2000);
  return dom.window;
}

module.exports = { boot, html, sleep };
