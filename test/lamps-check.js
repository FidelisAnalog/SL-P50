// The three control-panel lamps the firmware lights: open, fader start, on-line.   node test/lamps-check.js [--chrome <path>]
// A short check (about half a minute) for changes that touch only the lamps. Each lamp must show what the firmware's
// LED-chain output says, including the two cases where that differs from the door or the switch: "open" lights before
// the holder releases, and "fader start" goes out once on-line play has started although the switch is still in.
// Needs puppeteer-core (or puppeteer) where Node can find it, or PUPPETEER_DIR=<a node_modules folder that has it>.
const path = require('path'), V7 = path.join(__dirname, '..');
const arg = function (n) { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
function puppeteer() { for (const d of [''].concat(process.env.PUPPETEER_DIR ? [process.env.PUPPETEER_DIR + path.sep] : [])) for (const n of ['puppeteer-core', 'puppeteer']) { try { return require(d + n); } catch (e) { /* next */ } } console.error('puppeteer-core not found'); process.exit(2); }
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
let pass = 0, fail = 0; function check(name, ok, got) { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + '\n       ' + got); }
(async function () {
  const b = await puppeteer().launch({ executablePath: arg('--chrome') || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1400 }); const errs = []; p.on('pageerror', function (e) { errs.push(e.message); });
  await p.goto('file://' + path.join(V7, 'dist', 'standalone', 'SL-P50 Virtual Player.html')); await p.waitForFunction(function () { return window.SLP50P && SLP50P.player && SLP50P.player.snap(); });
  const press = async function (code) { const c = await p.evaluate(function (s) { const e = document.querySelector(s); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, '[data-code="' + code + '"]'); await p.mouse.move(c.x, c.y); await p.mouse.down(); await sleep(160); await p.mouse.up(); await sleep(160); };
  const look = function () { return p.evaluate(function () { const s = SLP50P.player.snap(), on = function (n) { return document.getElementById('slp-led-' + n).classList.contains('slp-on'); }, f = s.disp.ind;
    return { mode: s.mode.toString(16), lamp: { open: on('open'), fstart: on('fstart'), online: on('online') }, firmware: { open: f.open, fstart: f.fader, online: f.online }, door: SLP50P.player.P.W.doorClosed ? 'closed' : 'open', switchIn: document.getElementById('slp-fstartBtn').getAttribute('aria-pressed') === 'true' }; }); };
  const same = function (s) { return s.lamp.open === s.firmware.open && s.lamp.fstart === s.firmware.fstart && s.lamp.online === s.firmware.online; }, J = JSON.stringify;
  await p.select('#slp-speed', '20'); await p.waitForFunction(function () { const s = SLP50P.player.snap(); return s.t > 6 && (s.mode & 0xF0) === 0x30; }, { timeout: 60000 }); await p.select('#slp-speed', '1'); await sleep(700);
  let s = await look(); check('Stop: all three out', same(s) && !s.lamp.open && !s.lamp.fstart && !s.lamp.online, J(s));
  await p.evaluate(function () { const c = SLP50P.player.controls, g = SLP50P.player.P.geo.fader; c.fader.set(g.infY); }); await p.click('#slp-fstartBtn'); await sleep(1200); s = await look();
  check('Fader start switched in, fader down: the firmware lights its lamp', same(s) && s.lamp.fstart && s.switchIn, J(s));
  await press('24'); await p.waitForFunction(function () { return (SLP50P.player.snap().mode & 0xF0) === 0x40; }, { timeout: 20000 }); await p.evaluate(function () { const f = SLP50P.player.controls.fader; f.set(f.zeroY); }); await p.waitForFunction(function () { return (SLP50P.player.snap().mode & 0xF0) === 0x80; }, { timeout: 10000 }); await sleep(600); s = await look();
  check('Fader raised in standby: on-line play, on-line lamp lit, fader-start lamp out though the switch is still in', same(s) && s.mode === '80' && s.lamp.online && !s.lamp.fstart && s.switchIn, J(s));
  await press('2A'); await sleep(500); await p.click('#slp-fstartBtn'); await press('20'); await sleep(600); s = await look(); check('On-line stop, switch out: all three out', same(s) && !s.lamp.online && !s.lamp.fstart, J(s));
  await press('2C'); await sleep(250); s = await look(); const early = s; await p.waitForFunction(function () { return !SLP50P.player.P.W.doorClosed; }, { timeout: 15000 }); const later = await look();
  check('Open pressed: the lamp lights at once, before the holder has released, and stays lit once it has', same(early) && early.lamp.open && early.door === 'closed' && same(later) && later.lamp.open && later.door === 'open', 'at once ' + J(early) + '\n       later   ' + J(later));
  check('No page errors', errs.length === 0, errs.join('; ') || 'none');
  console.log(pass + ' of ' + (pass + fail) + ' passed'); await b.close(); process.exit(fail ? 1 : 0);
})().catch(function (e) { console.error('SCRIPT FAILED', e && e.message); process.exit(1); });
