// Drives the built player in Chrome with real mouse and keyboard input and real file selections.
//   node test/mkimg.js && python3 build.py && node test/browser-check.js [--chrome <path to Chrome>]
// Needs puppeteer-core (or puppeteer) where Node can find it, or PUPPETEER_DIR=<a node_modules folder that has it>.
// Checks the standalone file (boot, page contract, image selection, sample-exact play, the listen selector, drags,
// switches, ROM sockets, all 24 keys, keyboard, that the self-test tab starts), then the embed inside a host page that
// has its own styles and clashing names: it must boot there and every element must be styled exactly as in the standalone file.
// The self-test's 25 scenarios test the firmware, not the page; they are run by test/runtests.js. Here only the tab is checked.
const fs = require('fs'), path = require('path');
const V7 = path.join(__dirname, '..'), IMG = path.join(__dirname, 'tmp') + path.sep, AUD = IMG + 'audio' + path.sep, ROMS = path.join(V7, 'rom') + path.sep;
const arg = function (n) { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
function puppeteer() {
  const dirs = [''].concat(process.env.PUPPETEER_DIR ? [process.env.PUPPETEER_DIR + path.sep] : []);
  for (const d of dirs) for (const n of ['puppeteer-core', 'puppeteer']) { try { return require(d + n); } catch (e) { /* try the next */ } }
  console.error('puppeteer-core not found. npm i puppeteer-core, or set PUPPETEER_DIR to a node_modules folder that has it.'); process.exit(2);
}
const CHROME = arg('--chrome') || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
let pass = 0, fail = 0;
function check(name, ok, got) { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (got !== undefined && got !== '' ? '\n       ' + got : '')); }

// ---- run in the page: what was queued for output, against the position-coded test files (test/mkimg.js, test/mkaudio.js)
// 44.1 kHz 16-bit: frame F has right = F - 15000 and left sample i = (7F + i) mod 30000 - 15000
function check441() {
  const k = SLP50P.player.audio.kept.filter(function (c) { return c.rate === 44100; }); let wrong = 0, frames = 0, first = null, last = null;
  for (let c = 0; c < k.length; c++) for (let b = 0; b < k[c].n; b++) {
    const o = b * k[c].len; let quiet = true; for (let i = 0; i < k[c].len && quiet; i++) if (k[c].l[o + i] !== 0 || k[c].r[o + i] !== 0) quiet = false;
    if (quiet) { if (last !== null) wrong++; continue; }
    const F = k[c].r[o] * 32768 + 15000; if (first === null) first = F; if (last !== null && F !== last + 1) wrong++; last = F; frames++;
    for (let i = 0; i < k[c].len; i++) if (k[c].l[o + i] * 32768 !== ((F * 7 + i) % 30000) - 15000) { wrong++; break; }
  }
  return { chunks: k.length, len: k[0] && k[0].len, frames: frames, first: first, last: last, wrong: wrong };
}
// 96 kHz 24-bit: sample n has right = n mod 8000000 - 4000000 and left = 7n mod 6000000 - 3000000
function check96() {
  const k = SLP50P.player.audio.kept.filter(function (c) { return c.rate === 96000; }); let wrong = 0, count = 0, n = null, first = null, done = false;
  for (let c = 0; c < k.length; c++) for (let i = 0; i < k[c].n * k[c].len; i++) {
    const L = k[c].l[i] * 8388608, R = k[c].r[i] * 8388608;
    if (L === 0 && R === 0) { if (n !== null) done = true; continue; }          // silence before the track, or the padding after it
    if (done) { wrong++; continue; }
    const s = R + 4000000; if (first === null) first = s; if (n !== null && s !== n + 1) wrong++; n = s; count++;
    if (L !== ((s * 7) % 6000000) - 3000000) wrong++;
  }
  return { chunks: k.length, len: k[0] && k[0].len, samples: count, first: first, last: n, wrong: wrong };
}

// what every element inside the player looks like, with the lit/pressed state forced off and then on
function styleSignature() {
  const PROPS = ['display', 'position', 'color', 'background-color', 'background-image', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant', 'line-height', 'letter-spacing', 'word-spacing',
    'text-transform', 'text-align', 'text-indent', 'text-decoration-line', 'text-shadow', 'white-space', 'vertical-align', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-style', 'border-left-style',
    'border-top-color', 'border-left-color', 'border-bottom-color', 'border-top-left-radius', 'border-collapse', 'box-shadow', 'box-sizing', 'opacity', 'fill', 'stroke', 'stroke-width', 'filter',
    'cursor', 'pointer-events', 'touch-action', 'min-width', 'max-width', 'min-height', 'max-height', 'outline-style', 'float', 'overflow-x'];
  const root = document.querySelector('.slp50p'), all = Array.prototype.slice.call(root.querySelectorAll('*')), was = all.map(function (e) { return e.getAttribute('class'); });
  const still = document.head.appendChild(document.createElement('style')); still.textContent = '*{transition:none !important}';   // read end states, not transitions in flight
  const out = [];
  [false, true].forEach(function (on) {
    all.forEach(function (e) { if (/slp-(seg|ind|bar|led|push|btn|lamp|pane|key|task)\b/.test(e.getAttribute('class') || '')) e.classList.toggle('slp-on', on); });
    all.forEach(function (e, i) { const cs = getComputedStyle(e); out.push((on ? 'on  ' : 'off ') + i + ' <' + e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '> ' + PROPS.map(function (p) { return p + ':' + cs.getPropertyValue(p); }).join(';')); });
  });
  all.forEach(function (e, i) { if (was[i] === null) e.removeAttribute('class'); else e.setAttribute('class', was[i]); });
  still.remove();
  return out;
}

(async function () {
  const browser = await puppeteer().launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=user-gesture-required', '--mute-audio'] });   // muted: nothing from this check reaches the speakers
  async function open(file, width) {
    const p = await browser.newPage(); await p.setViewport({ width: width || 1500, height: 1400 });
    p.errs = []; p.on('console', function (m) { if (m.type() === 'error') p.errs.push(m.text()); }); p.on('pageerror', function (e) { p.errs.push('PAGE ERROR ' + e.message); });
    await p.evaluateOnNewDocument(function () {       // record what the page sends its worker
      window.__ptr = [];                                // pointer events, in control-panel coordinates as measured when each arrived
      ['pointerdown', 'pointermove', 'pointerup'].forEach(function (t) { document.addEventListener(t, function (e) { const s = document.getElementById('slp-cp'); if (!s) return; const r = s.getBoundingClientRect(); window.__ptr.push({ t: t, x: (e.clientX - r.left) / r.width * 3056, y: (e.clientY - r.top) / r.height * 1198, top: r.top }); }, true); });
      window.__sent = []; const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (m) { if (m && m.type !== 'trim') window.__sent.push({ type: m.type, code: m.code, steps: m.steps, name: m.name, on: m.on, v: typeof m.v === 'number' || typeof m.v === 'string' ? m.v : undefined }); return post.apply(this, arguments); };
    });
    await p.goto('file://' + file); await p.waitForFunction(function () { return window.SLP50P && SLP50P.player && SLP50P.player.snap(); }, { timeout: 20000 });
    return p;
  }
  const state = function (p) { return p.evaluate(function () { const s = SLP50P.player.snap(), W = SLP50P.player.P.W; return { mode: s.mode.toString(16), t: +s.t.toFixed(1), door: W.doorClosed ? 'closed' : 'open', disc: W.disc ? W.disc.name + (W.disc.pcm ? ' +sound' : '') : null, trap: s.trap && s.trap.why }; }); };
  const waitMode = async function (p, hi, max) {
    await p.select('#slp-speed', '20');
    try { await p.waitForFunction(function (h) { const s = SLP50P.player.snap(); return s.t > 6 && (s.mode & 0xF0) === h; }, { timeout: max || 90000 }, hi); }
    catch (e) { throw new Error('mode ' + hi.toString(16) + ' not reached: ' + JSON.stringify(await state(p)) + ' | ' + (await text(p, '#slp-imgStat')) + ' | errors ' + JSON.stringify(p.errs)); }
    await p.select('#slp-speed', '1'); await sleep(700);
  };
  const centre = function (p, sel) { return p.evaluate(function (s) { const e = document.querySelector(s); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y); return { x: x, y: y, hit: hit === e || e.contains(hit) }; }, sel); };
  const press = async function (p, code) { const c = await centre(p, '[data-code="' + code + '"]'); await p.mouse.move(c.x, c.y); await p.mouse.down(); await sleep(160); await p.mouse.up(); await sleep(160); return c.hit; };
  const sent = function (p, type) { return p.evaluate(function (t) { const a = window.__sent.filter(function (m) { return m.type === t; }); window.__sent = []; return a; }, type); };
  const clearSent = function (p) { return p.evaluate(function () { window.__sent = []; window.__ptr = []; }); };
  const pointer = function (p) { return p.evaluate(function () { const a = window.__ptr; window.__ptr = []; return a; }); };
  const text = function (p, sel) { return p.$eval(sel, function (e) { return e.textContent; }); };
  // a point given in a panel's own coordinates -> page coordinates (the panel is scrolled into view first)
  const panelPoint = function (p, svgId, box, x, y) { return p.evaluate(function (id, bw, bh, px, py) { const s = document.getElementById(id); s.scrollIntoView({ block: 'center' }); const r = s.getBoundingClientRect(); return { x: r.left + px / bw * r.width, y: r.top + py / bh * r.height, scale: r.width / bw }; }, svgId, box.w, box.h, x, y); };

  // =========================================================== standalone
  const file = path.join(V7, 'dist', 'standalone', 'SL-P50 Virtual Player.html');
  const p = await open(file); const geo = await p.evaluate(function () { return SLP50P.player.P.geo; });
  await waitMode(p, 0x30); const booted = await state(p);
  check('Standalone: boots to stop with the built-in test disc', booted.mode === '30' && !booted.trap && booted.door === 'closed', JSON.stringify(booted));
  const dom = await p.evaluate(function () { const ids = Array.prototype.map.call(document.querySelectorAll('[id]'), function (e) { return e.id; }); return { n: ids.length, dup: ids.filter(function (x, i) { return ids.indexOf(x) !== i; }), foreign: ids.filter(function (x) { return !/^slp/.test(x); }), keys: document.querySelectorAll('[data-code]').length }; });
  check('Page contract: no duplicate ids, every id starts with "slp", 24 keys', dom.dup.length === 0 && dom.foreign.length === 0 && dom.keys === 24, JSON.stringify(dom));
  const css = fs.readFileSync(path.join(V7, 'dist', 'embed', 'sl-p50p.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const sels = []; css.replace(/@container[^{]*\{/g, '').replace(/([^{}]+)\{[^{}]*\}/g, function (m, s) { s.replace(/\([^()]*\)/g, '()').split(',').forEach(function (x) { sels.push(x.trim()); }); return ''; });
  const loose = sels.filter(function (s) { return s && !/^\.slp50p\b/.test(s); });
  check('Stylesheet: every selector is scoped to .slp50p, no !important', loose.length === 0 && !/!important/.test(css), sels.length + ' selectors' + (loose.length ? ', unscoped: ' + loose.join(' | ') : ''));

  // ---- layout: no bar on top; power, run, speed and mode under the player; uptime in the Firmware state tab
  const lay = await p.evaluate(function () {
    const q = function (s) { return document.querySelector(s); }, box = function (s) { return q(s).getBoundingClientRect(); };
    const bar = q('.slp-runbar'), has = function (id) { return bar.contains(document.getElementById(id)); };
    return { gone: !q('.slp-topbar') && !q('#slp-bStep') && !q('#slp-bSound') && !q('#slp-sTime'), first: q('.slp50p').firstElementChild.className,
      inStrip: has('slp-bPower') && has('slp-bRun') && has('slp-speed') && has('slp-vuMode') && has('slp-sMode'), below: box('.slp-runbar').top >= box('.slp-panels').bottom, above: box('.slp-runbar').bottom <= box('.slp-wrap').top, mode: q('#slp-sMode').textContent };
  });
  check('Layout: no top bar, Step or Sound button; Power, Run, Speed, Meters and Mode sit under the player and above the cards', lay.gone && lay.first === 'slp-stack' && lay.inStrip && lay.below && lay.above && lay.mode === '30: stop', JSON.stringify(lay));
  const up = function () { return p.evaluate(function () { const c = document.getElementById('slp-fw').children; return [c[0].textContent, c[1].textContent]; }); };
  const u1 = await up(); await sleep(700); const u2 = await up();
  check('Firmware state: the first row is Uptime, and it advances', u1[0] === 'Uptime' && / s$/.test(u1[1]) && parseFloat(u2[1]) > parseFloat(u1[1]), u1.join(' ') + ' -> ' + u2[1]);
  // task states sit in fixed cells; recorded here and compared after the player has been through its modes
  const taskBoxes = function () { return p.evaluate(function () { const h = document.querySelector('.slp-tasks').getBoundingClientRect(); return Array.prototype.map.call(document.querySelectorAll('.slp-task'), function (e) { const n = e.children[0].getBoundingClientRect(), s = e.children[1].getBoundingClientRect(); return e.children[0].textContent + '@' + [n.left - h.left, n.top - h.top, s.left - h.left].map(Math.round).join(',') + '=' + e.children[1].textContent; }); }); };
  const tasks0 = await taskBoxes();
  // Pause holds the disc in the window still, as it holds everything else
  const spin = function () { return p.$eval('#slp-discSpin', function (e) { return e.style.transform; }); };
  const turnA = await spin(); await sleep(400); const turnB = await spin(); await p.click('#slp-bRun'); await sleep(300); const stillA = await spin(); await sleep(600); const stillB = await spin(), label = await text(p, '#slp-bRun');
  await p.click('#slp-bRun'); await sleep(400); const turnC = await spin();
  check('Pause: the disc turns while running, stands still while paused, turns again on Running', turnA !== turnB && label === 'Paused' && stillA === stillB && turnC !== stillB, 'running ' + turnA + ' -> ' + turnB + '; paused ' + stillA + ' -> ' + stillB + '; running again ' + turnC);
  // The disc in the window: one label design shown in every copy; at speed, SMEAR copies fanned back over the angle turned in the frame
  const discLook = await p.evaluate(function () { const mix = document.getElementById('slp-discMix'), k = Array.prototype.slice.call(mix.children), first = k[0];
    const ang = function (e) { return parseFloat((e.style.transform.match(/rotate\(([-\d.]+)rad/) || [0, 'NaN'])[1]); };
    const shown = function (c) { return Array.prototype.filter.call(c.querySelectorAll('g[data-d]'), function (g) { return g.style.display !== 'none'; }).map(function (g) { return g.getAttribute('data-d'); }).join('+'); };
    const designs = k.map(shown).filter(function (v, i, a) { return a.indexOf(v) === i; }), fan = (ang(first) - ang(k[k.length - 1]) + 4 * Math.PI) % (2 * Math.PI) * 180 / Math.PI;
    return { copies: k.length, showing: k.filter(function (e) { return !e.hidden; }).length, designs: designs, pick: first.getAttribute('data-design'), fan: fan,
      names: Array.prototype.map.call(first.querySelectorAll('g[data-d]'), function (g) { return g.getAttribute('data-d'); }), filters: (first.style.filter + ' ' + mix.style.filter) }; });
  check('Disc in the window: 24 copies fanned over one frame\'s turn, all showing the one design tossed for, mixed through the light and screen filters',
    discLook.copies === 24 && discLook.showing === 24 && discLook.designs.length === 1 && discLook.designs[0] === discLook.pick && discLook.names.indexOf(discLook.pick) >= 0 && discLook.names.length === 2 &&
    discLook.fan > 5 && discLook.fan < 120 && /dc-light/.test(discLook.filters) && /dc-screen/.test(discLook.filters), JSON.stringify(discLook));
  const card = await p.evaluate(function () {
    const g = function (id) { return document.getElementById('slp-' + id); }, order = ['bLoad', 'bEmpty', 'preset', 'bImg', 'custom'].map(g);
    const inOrder = order.every(function (e, i) { return i === 0 || (order[i - 1].compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING); });
    const shown = function () { return g('customBox').getBoundingClientRect().height > 0 && g('customLbl').getBoundingClientRect().height > 0; };
    const sel = g('preset'), custom = String(sel.querySelectorAll('optgroup')[0].children.length - 1), before = shown();
    sel.value = custom; sel.onchange(); const during = shown(); sel.value = '0'; sel.onchange(); const after = shown();
    const cs = getComputedStyle(g('door').parentElement), d = getComputedStyle(g('door'));
    return { inOrder: !!inOrder, customShown: [before, during, after], groups: Array.prototype.map.call(sel.querySelectorAll('optgroup'), function (o) { return o.label + ' (' + o.children.length + ')'; }),
      holder: g('door').textContent, hint: g('doorHint').textContent, boxed: [cs.borderTopWidth, d.borderTopWidth, cs.backgroundColor, d.backgroundColor, d.borderTopLeftRadius].join(' ') };
  });
  check('Disc and door: close buttons, then disc, then file chooser, then custom; custom shows only when chosen; holder is plain text',
    card.inOrder && card.customShown.join() === 'false,true,false' && /^closed, disc in: Test disc/.test(card.holder) && /^The holder is closed/.test(card.hint) && card.boxed === '0px 0px rgba(0, 0, 0, 0) rgba(0, 0, 0, 0) 0px', JSON.stringify(card));

  // ---- digits reach the display (firmware in stop: a digit key edits the track entry)
  await press(p, '84'); await sleep(600);
  check('Key 4 in stop: the track digit on the main display shows 4', await p.evaluate(function () { return SLP50P.player.snap().seg[8] === 'bcfg' && document.getElementById('slp-mtrack1_g').classList.contains('slp-on'); }), await p.evaluate(function () { return 'segments ' + JSON.stringify(SLP50P.player.snap().seg); }));
  await press(p, '94');

  // ---- disc image: selection errors, then the image goes in
  if (!fs.existsSync(IMG + 'test.cue')) { console.error('test images missing: run node test/mkimg.js first'); process.exit(2); }
  await press(p, '2C'); await p.waitForFunction(function () { return !SLP50P.player.P.W.doorClosed; }, { timeout: 15000 });
  await p.waitForFunction(function () { return document.getElementById('slp-discSpin').hidden; }, { timeout: 5000 }).catch(function () {});   // the disc rests, then fades out
  check('Open key: the firmware releases the holder; the open lamp is lit, by the firmware\'s output', await p.evaluate(function () { return document.getElementById('slp-led-open').classList.contains('slp-on') && SLP50P.player.snap().disp.ind.open && document.getElementById('slp-discSpin').hidden; }), JSON.stringify(await state(p)));
  const pick = async function (names) { const h = await p.$('#slp-imgFiles'); await h.uploadFile.apply(h, names.map(function (n) { return IMG + n; })); await sleep(500); return text(p, '#slp-imgStat'); };
  const e1 = await pick(['test.cue']), e2 = await pick(['test.bin']), okSel = await pick(['test.cue', 'test.bin']);
  check('Image selection: cue alone and bin alone are refused with the reason; cue + bin is accepted', /not selected/.test(e1) && /no cue sheet and no sound files/.test(e2) && /^test\.cue: 4 tracks/.test(okSel), [e1, e2, okSel].join('\n       '));
  await p.click('#slp-bLoad'); await waitMode(p, 0x30);
  const toc = await p.evaluate(function () { const m = SLP50P.player.P.mem; return m[0x812F] + ' tracks, lead-out ' + [0x8132, 0x8133, 0x8134].map(function (a) { return m[a].toString(16).padStart(2, '0'); }).join(':'); });
  check('Image in the player: contents read, disc shown in the window', /^4 tracks, lead-out 02:14:00/.test(toc) && await p.evaluate(function () { return !document.getElementById('slp-discSpin').hidden; }), toc + ' ' + JSON.stringify(await state(p)));

  // ---- sample-exact play on the line output with the fader as found (on its 0 mark)
  await p.evaluate(function () { SLP50P.player.audio.keep = []; });
  await press(p, '26'); await sleep(8000);
  const play = await p.evaluate(function () {
    const k = SLP50P.player.audio.keep, A = SLP50P.player.audio; let wrong = 0, breaks = 0, frames = 0, silent = 0, first = null, last = null;
    for (let c = 0; c < k.length; c++) {
      if (c && k[c].at !== k[c - 1].at + k[c - 1].n * k[c - 1].len) breaks++;
      for (let b = 0; b < k[c].n; b++) {
        const o = b * k[c].len; let quiet = true; for (let i = 0; i < k[c].len && quiet; i++) if (k[c].l[o + i] !== 0 || k[c].r[o + i] !== 0) quiet = false;
        if (quiet) { silent++; if (last !== null) wrong++; continue; }
        const F = k[c].r[o] * 32768 + 15000; if (first === null) first = F; if (last !== null && F !== last + 1) wrong++; last = F; frames++;
        for (let i = 0; i < k[c].len; i++) if (k[c].l[o + i] * 32768 !== ((F * 7 + i) % 30000) - 15000) { wrong++; break; }
      }
    }
    return { chunks: k.length, frames: frames, first: first, last: last, silentBeforeStart: silent, wrong: wrong, queueBreaks: breaks, gaps: A.underruns, rate: k[0] && k[0].rate, len: k[0] && k[0].len, ctxRate: A.ctxRate, leadMs: Math.round(A.lead * 1000) };
  });
  check('On-line play, 8 s: every frame once, in order, every sample exactly the image\'s', play.frames > 500 && play.wrong === 0 && play.queueBreaks === 0 && play.gaps === 0, JSON.stringify(play));
  check('On-line play: on-line LEDs lit, sound-out lamp on', await p.evaluate(function () { const on = function (id) { return document.getElementById(id).classList.contains('slp-on'); }; return on('slp-led-online') && on('slp-I_online') && on('slp-S_out') && on('slp-S_line'); }), JSON.stringify(await state(p)));
  await press(p, '2A'); await sleep(600);
  const n1 = await p.evaluate(function () { return SLP50P.player.audio.audible; }); await sleep(2000); const n2 = await p.evaluate(function () { return SLP50P.player.audio.audible; });
  check('Stop: nothing is sent to the output', n2 === n1, (n2 - n1) + ' audible chunks in 2 s of stop');

  // ---- monitor play: monitor level applies; the listen selector holds to one output
  await p.evaluate(function () { SLP50P.player.audio.keep = []; }); await press(p, '22'); await sleep(2500);
  const mon = await p.evaluate(function () { const k = SLP50P.player.audio.keep, c = k[k.length - 1]; let ratio = null; for (let i = 0; i < c.len; i++) { const F = c.r[0] * 32768 + 15000, want = ((Math.round(F) * 7 + i) % 30000) - 15000; if (want) { ratio = c.l[i] * 32768 / want; break; } } return { chunks: k.length, ratio: ratio }; });
  check('Monitor play: with the monitor level as found (fully up, 0 dB) the output is the image\'s samples unchanged', mon.chunks > 5 && mon.ratio === 1, JSON.stringify(mon));
  await press(p, '20'); await sleep(400); await p.select('#slp-listen', 'line'); const m1 = await p.evaluate(function () { return SLP50P.player.audio.audible; });
  await press(p, '22'); await sleep(2000); const m2 = await p.evaluate(function () { return SLP50P.player.audio.audible; }); await press(p, '20'); await p.select('#slp-listen', 'auto');
  check('Listen to "line out only": monitor play is silent', m2 === m1, (m2 - m1) + ' audible chunks');

  // =========================================================== discs made from separate sound files
  {
  const img = function () { return p.evaluate(function () { const i = SLP50P.player.image(); return i && { kind: i.kind, name: i.name, n: i.tracks.length, lens: i.tracks.map(function (t) { return t.len; }), items: (i.items || []).map(function (x) { return { name: x.name, rate: x.rate, what: x.what, how: x.how }; }) }; }); };
  const chooseFiles = async function (paths) { const h = await p.$('#slp-imgFiles'); await h.uploadFile.apply(h, paths); await sleep(300); await p.waitForFunction(function () { return !/^Reading /.test(document.getElementById('slp-imgStat').textContent); }, { timeout: 60000 }); await sleep(150); return text(p, '#slp-imgStat'); };
  const openHolder = async function () { if ((await state(p)).door === 'open') return; await press(p, '2A'); await press(p, '20'); await press(p, '2C'); await p.waitForFunction(function () { return !SLP50P.player.P.W.doorClosed; }, { timeout: 20000 }); await sleep(3500); };   // the firmware needs a few seconds to finish opening: closed sooner, it ends in "no disc"
  const putIn = async function (paths) { await openHolder(); const s = await chooseFiles(paths); await p.click('#slp-bLoad'); await waitMode(p, 0x30); return s; };
  // on-line play for a while; what was queued is set aside as audio.kept before play is stopped, so the stop is not in it
  const playLine = async function (secs) { await p.evaluate(function () { SLP50P.player.audio.keep = []; }); await press(p, '26'); await sleep(secs * 1000); await p.evaluate(function () { const a = SLP50P.player.audio; a.kept = a.keep; a.keep = null; }); await press(p, '2A'); await sleep(300); };
  const A = function () { return p.evaluate(function () { const a = SLP50P.player.audio; return { ctxRate: a.ctxRate, switches: a.switches, gaps: a.underruns }; }); };
  const haveFF = fs.existsSync(AUD + 'a1.flac');
  if (!fs.existsSync(AUD + 'a1.aiff')) { console.error('test sound files missing: run node test/mkaudio.js first'); process.exit(2); }

  let said = await putIn([1, 2, 3, 4].map(function (k) { return IMG + 'multi 0' + k + '.wav'; })); let im = await img(), got; await playLine(5); got = await p.evaluate(check441);
  check('Loose WAV files: a four-track disc, read from disk, every sample exact', im.kind === 'files' && im.n === 4 && im.lens.join() === '2400,2850,2250,2250' && im.items.every(function (x) { return x.how === 'read from disk'; }) && got.frames > 300 && got.wrong === 0 && got.first <= 3,
    said + '\n       ' + JSON.stringify(got));
  said = await putIn([4, 2, 1, 3].map(function (k) { return AUD + 'a' + k + '.aiff'; })); im = await img(); await playLine(5); got = await p.evaluate(check441);
  check('Loose AIFF files, chosen out of order: put in name order, read from disk, every sample exact', im.items.map(function (x) { return x.name; }).join() === 'a1.aiff,a2.aiff,a3.aiff,a4.aiff' && im.items.every(function (x) { return x.how === 'read from disk'; }) && got.frames > 300 && got.wrong === 0 && got.first <= 3,
    said + '\n       ' + JSON.stringify(got));
  said = await putIn([AUD + 'hires.wav']); await playLine(5); got = await p.evaluate(check96); let out = await A();
  check('A 96 kHz 24-bit WAV: played at 96 kHz, 1280 samples a frame, every sample exact', got.len === 1280 && got.samples > 300000 && got.wrong === 0 && out.ctxRate === 96000, said + '\n       ' + JSON.stringify(got) + ' output ' + JSON.stringify(out));
  if (haveFF) {
    said = await putIn([AUD + 'a1.flac']); im = await img(); await playLine(5); got = await p.evaluate(check441);
    check('FLAC (16-bit 44.1 kHz): decoded by the browser at its own rate, every sample exact', im.items[0].how === 'decoded' && im.items[0].rate === 44100 && got.frames > 300 && got.wrong === 0, said + '\n       ' + JSON.stringify(got));
    said = await putIn([AUD + 'hires.flac']); im = await img(); await playLine(5); got = await p.evaluate(check96);
    check('FLAC (24-bit 96 kHz): decoded at 96 kHz, every sample exact', im.items[0].how === 'decoded' && im.items[0].rate === 96000 && got.samples > 300000 && got.wrong === 0, said + '\n       ' + JSON.stringify(got));
  }
  // two rates on one disc: hires.wav (6 s at 96 kHz) sorts before "multi 01.wav" (44.1 kHz); play across the change
  said = await putIn([IMG + 'multi 01.wav', AUD + 'hires.wav']); im = await img(); const sw0 = (await A()).switches; await playLine(10);
  const hiPart = await p.evaluate(check96), loPart = await p.evaluate(check441), join = await p.evaluate(function () { const k = SLP50P.player.audio.kept, a = k.filter(function (c) { return c.rate === 96000; }).pop(), b = k.filter(function (c) { return c.rate === 44100; })[0]; return a && b ? { gapMs: +(b.perf - (a.perf + a.n * a.len / 96 )).toFixed(1) } : null; });
  out = await A();
  check('Two rates on one disc: each track at its own rate, nothing lost at the change, output reopened there',
    im.items.map(function (x) { return x.rate; }).join() === '96000,44100' && hiPart.wrong === 0 && hiPart.last === 96000 * 6 - 1 && loPart.wrong === 0 && loPart.first === 0 && loPart.frames > 100 && out.switches === sw0 + 1 && join && Math.abs(join.gapMs) < 60,
    said + '\n       96 kHz part ' + JSON.stringify(hiPart) + '\n       44.1 kHz part ' + JSON.stringify(loPart) + '\n       silence between the last 96 kHz sample and the first 44.1 kHz one: ' + (join ? join.gapMs + ' ms' : 'not measured') + '; output ' + JSON.stringify(out));
  // the order section
  await p.click('#slp-orderToggle'); const rows0 = await p.$$eval('#slp-orderList tr', function (r) { return r.slice(1).map(function (x) { return x.cells[1].textContent + ' ' + x.cells[2].textContent; }); });
  await p.click('#slp-orderList [aria-label="Move track 2 up"]'); const moved = await img(); await openHolder(); await p.click('#slp-bLoad'); await waitMode(p, 0x30);
  const inPlayer = await p.evaluate(function () { return SLP50P.player.P.W.disc.tracks.map(function (t) { return t.len; }).join(); });
  await p.click('#slp-orderReset'); const back = await img(); await p.click('#slp-orderToggle');
  check('Track order: the list shows the tracks; moving track 2 up renumbers, and the new order is what goes into the player; "Name order" puts it back',
    rows0.join(' | ') === 'hires.wav 0:06 | multi 01.wav 0:32' && moved.items[0].name === 'multi 01.wav' && inPlayer === '2400,450' && back.items[0].name === 'hires.wav', 'listed: ' + rows0.join(' | ') + '; after the move: ' + moved.items.map(function (x) { return x.name; }).join(', ') + '; lengths in the player: ' + inPlayer);
  if (haveFF) {
    said = await putIn([AUD + 'sine.mp3', AUD + 'sine.m4a', AUD + 'sine48.m4a']); im = await img(); await playLine(3);
    const lvl = await p.evaluate(function () { const c = SLP50P.player.audio.kept.pop(); let s = 0; for (let i = 0; i < c.l.length; i++) s += c.l[i] * c.l[i]; return { rate: c.rate, dB: +(10 * Math.log10(s / c.l.length)).toFixed(2) }; });
    check('MP3 and M4A: decoded at their own rates (44.1 and 48 kHz), right length, right level', im.items.map(function (x) { return x.rate; }).join() === '44100,44100,48000' && im.lens.every(function (n) { return Math.abs(n - 750) <= 6; }) && Math.abs(lvl.dB + 9.03) < 0.5,
      said + '\n       track lengths ' + im.lens.join(', ') + ' frames (10 s = 750); a 1 kHz sine at half scale plays at ' + lvl.dB + ' dB (expected -9.03) at ' + lvl.rate + ' Hz');
  }
  said = await putIn([AUD + 'mono.wav']); await playLine(3);
  const mono = await p.evaluate(function () { const c = SLP50P.player.audio.kept.pop(); let same = true, peak = 0; for (let i = 0; i < c.l.length; i++) { if (c.l[i] !== c.r[i]) same = false; peak = Math.max(peak, Math.abs(c.l[i])); } return { same: same, peak: +peak.toFixed(3) }; });
  check('A mono file: the one channel on both outputs', mono.same && Math.abs(mono.peak - 0.5) < 0.01, said + '\n       ' + JSON.stringify(mono));
  // refusals: the reason is shown and the disc already chosen stays chosen
  fs.writeFileSync(AUD + 'cover.jpg', Buffer.alloc(2000, 7));
  const no1 = await chooseFiles([AUD + 'r32.wav']), no2 = await chooseFiles([AUD + 'short.wav', AUD + 'sine.wav']), no3 = await chooseFiles([AUD + 'bad.mp3']), still = await img(), yes = await chooseFiles([AUD + 'cover.jpg', AUD + 'sine.wav']);
  check('Refused with the reason, the chosen disc kept: a 32 kHz file, a 2 s track, a file that is not sound. A picture among the files is skipped and named',
    /32000 Hz/.test(no1) && /"short.wav" is 2.0 s long/.test(no2) && /"bad.mp3" could not be taken in/.test(no3) && /Still chosen: mono.wav/.test(no3) && still.name === 'mono.wav' && /^sine.wav: 1 track, 0:12/.test(yes) && /Skipped: cover.jpg/.test(yes),
    [no1, no2, no3, yes].join('\n       '));
  await putIn([IMG + 'test.cue', IMG + 'test.bin']);   // back to the cue disc for what follows
  }

  // ---- drags, with the mouse
  await clearSent(p);
  const F = geo.fader, k0 = await panelPoint(p, 'slp-cp', geo.ctl, 2865, F.restY); await p.mouse.move(k0.x, k0.y + 20 * k0.scale); await p.mouse.down(); await sleep(50);
  const t0 = await p.$eval('#slp-faderKnob', function (e) { return e.getAttribute('transform'); });
  const movePx = 100; await p.mouse.move(k0.x, k0.y + 20 * k0.scale + movePx, { steps: 8 }); await p.mouse.up(); await sleep(100);
  const t1 = await p.$eval('#slp-faderKnob', function (e) { return e.getAttribute('transform'); }), fm = await sent(p, 'fader'), fp = await pointer(p);
  const fDown = fp.filter(function (e) { return e.t === 'pointerdown'; })[0], fLast = fp.filter(function (e) { return e.t === 'pointermove'; }).pop(), travel = fLast.y - fDown.y;
  const wantY = F.restY + travel, db = (function (y) { const s = F.scale; for (let i = 0; i < s.length - 1; i++) if (y >= s[i][1] && y <= s[i + 1][1]) return s[i][0] + (s[i + 1][0] - s[i][0]) * (y - s[i][1]) / (s[i + 1][1] - s[i][1]); return null; })(wantY);
  const gotDy = parseFloat(/translate\(0 ([-\d.]+)\)/.exec(t1)[1]), gotG = fm.length ? fm[fm.length - 1].v : null;
  check('Fader: taking the knob does not move it; dragging slides it and sets the gain the scale shows', t0 === 'translate(0 0.0)' && travel > 100 && Math.abs(gotDy - travel) < 0.2 && Math.abs(20 * Math.log10(gotG) - db) < 0.05,
    'on press ' + t0 + '; pointer moved ' + travel.toFixed(1) + ' panel units down, knob ' + t1 + '; gain ' + (20 * Math.log10(gotG)).toFixed(2) + ' dB, scale there reads ' + db.toFixed(2) + ' dB; panel moved on screen during the drag by ' + (fLast.top - fDown.top).toFixed(1) + ' px');
  await p.evaluate(function () { const f = SLP50P.player.controls.fader; f.set(f.zeroY); }); await clearSent(p);

  const J = geo.jog, R = 150, jp = async function (deg) { return panelPoint(p, 'slp-cp', geo.ctl, J.cx + R * Math.cos(deg * Math.PI / 180), J.cy + R * Math.sin(deg * Math.PI / 180)); };
  let pt = await jp(0); await p.mouse.move(pt.x, pt.y); await p.mouse.down(); for (let d = 5; d <= 90; d += 5) { pt = await jp(d); await p.mouse.move(pt.x, pt.y); } await p.mouse.up(); await sleep(100);
  const dial = await sent(p, 'dial'), rot = await p.$eval('#slp-jogFinger', function (e) { return e.getAttribute('transform'); }), jpts = (await pointer(p)).filter(function (e) { return e.t !== 'pointerup'; });
  const jd = jpts.findIndex(function (e) { return e.t === 'pointerdown'; }), ang = function (e) { return Math.atan2(e.y - J.cy, e.x - J.cx) * 180 / Math.PI; }, turned = ang(jpts[jpts.length - 1]) - ang(jpts[jd]);
  const gotRot = parseFloat(/rotate\(([-\d.]+) /.exec(rot)[1]);
  check('Jog dial: about a quarter turn clockwise gives one step up per 12 degrees and turns the finger grip with the pointer', turned > 80 && turned < 100 && dial.length === Math.floor(turned / 12) && dial.every(function (m) { return m.steps === 1; }) && Math.abs(gotRot - turned) < 0.2,
    'pointer turned ' + turned.toFixed(1) + ' degrees about the dial centre: ' + dial.length + ' dial steps, finger ' + rot);
  pt = await jp(90); await p.mouse.move(pt.x, pt.y); await p.mouse.wheel({ deltaY: -100 }); await sleep(100); const wheel = await sent(p, 'dial');
  check('Jog dial: one wheel notch up gives one step', wheel.length === 1 && wheel[0].steps === 1, JSON.stringify(wheel));

  const K = geo.monKnob, kp = await panelPoint(p, 'slp-tp', geo.top, K.cx + 20 * Math.sin(Math.PI / 4), K.cy - 20 * Math.cos(Math.PI / 4));
  await p.mouse.move(kp.x, kp.y); await p.mouse.down(); await sleep(50); await p.mouse.up(); await sleep(100);
  const mm = await sent(p, 'mon'), gotDb = mm.length ? 20 * Math.log10(mm[mm.length - 1].v) : NaN;   // two thirds of travel: a third of the 60 dB range down
  check('Monitor level: pressing at 45 degrees right of top sets two thirds of travel, 20 dB down', Math.abs(gotDb + 20) < 0.5, 'gain ' + gotDb.toFixed(2) + ' dB, expected -20');
  await p.evaluate(function () { SLP50P.player.controls.monitor.set(100); }); await clearSent(p);

  let c = await centre(p, '#slp-spkBtn'); await p.mouse.click(c.x, c.y); await sleep(80); const sp1 = await sent(p, 'speaker'), ar1 = await p.$eval('#slp-spkBtn', function (e) { return e.getAttribute('aria-pressed'); });
  await p.mouse.click(c.x, c.y); await sleep(80); const sp2 = await sent(p, 'speaker');
  check('Speaker switch: push off, push on', c.hit && sp1.length === 1 && sp1[0].on === false && ar1 === 'false' && sp2.length === 1 && sp2[0].on === true, JSON.stringify([sp1, ar1, sp2]));
  // The firmware lights the fader start lamp only with the switch on and the fader down at its infinity mark.
  c = await centre(p, '#slp-fstartBtn'); await p.mouse.click(c.x, c.y); await sleep(80); const fs1 = (await sent(p, 'sw')).filter(function (m) { return m.name === 'faderStart'; });
  const lamp = function () { return p.evaluate(function () { return { lit: document.getElementById('slp-led-fstart').classList.contains('slp-on'), firmware: SLP50P.player.snap().disp.ind.fader }; }); };
  await sleep(1500); const ledUp = await lamp();                                            // switch on, fader on its 0 mark
  await p.evaluate(function () { SLP50P.player.controls.fader.set(1e9); }); await sleep(1500); const led = await lamp();   // fader slid down to infinity (set() stops at the end of the slot)
  await clearSent(p); await p.mouse.click(c.x, c.y); await sleep(80); const fs2 = (await sent(p, 'sw')).filter(function (m) { return m.name === 'faderStart'; }); await sleep(1500); const ledOff = await lamp();
  await p.evaluate(function () { const f = SLP50P.player.controls.fader; f.set(f.zeroY); }); await clearSent(p);
  check('Fader start switch: push on, push off; its lamp is the firmware\'s, lit in stop only with the switch on and the fader at infinity',
    c.hit && fs1.length === 1 && fs1[0].on === true && !ledUp.lit && !ledUp.firmware && led.lit && led.firmware && fs2.length === 1 && fs2[0].on === false && !ledOff.lit && !ledOff.firmware,
    JSON.stringify({ switchOn: fs1, faderAtZero: ledUp, faderAtInfinity: led, switchOff: fs2, after: ledOff }));

  // ---- ROM sockets
  const loadRom = async function (slot, f) { const [fc] = await Promise.all([p.waitForFileChooser(), p.click('[data-romload="' + slot + '"]')]); await fc.accept([f]); await sleep(500); };
  fs.writeFileSync(IMG + 'short.bin', Buffer.alloc(4096)); fs.copyFileSync(ROMS + '1_1.BIN', IMG + 'copy_of_1_1.bin');
  const bad = Buffer.from(fs.readFileSync(ROMS + '0_1.BIN')); for (let i = 0; i < bad.length; i += 3) bad[i] &= 0x7E; fs.writeFileSync(IMG + 'corrupt.bin', bad);
  await loadRom(0, IMG + 'short.bin'); const r1 = await text(p, '#slp-rom0n');
  await loadRom(1, IMG + 'copy_of_1_1.bin'); const r2 = await text(p, '#slp-rom1n');
  await loadRom(0, IMG + 'corrupt.bin'); const r3 = await text(p, '#slp-rom0n'); await p.select('#slp-speed', '20'); await sleep(2500); await p.select('#slp-speed', '1'); const stalled = await state(p);
  await p.click('[data-romdef="0"]'); await sleep(300); const r4 = await text(p, '#slp-rom0n'); await p.click('[data-romdef="1"]'); await waitMode(p, 0x30, 120000); const back = await state(p);
  check('ROM sockets: wrong size refused, a copy recognised, a corrupt image loads and differs, built-in restores and boots',
    /4096 bytes, not 8192/.test(r1) && /identical to the built-in image/.test(r2) && /differs from the built-in image in \d+ bytes/.test(r3) && r4 === 'built-in (0_1.BIN)' && back.mode === '30',
    [r1, r2, r3 + ' -> ' + JSON.stringify(stalled), r4 + ' -> ' + JSON.stringify(back)].join('\n       '));

  // ---- every key, by mouse; one by keyboard
  await clearSent(p); const keyRes = [];
  for (const kdef of geo.keys) { const hit = await press(p, kdef.code), s = await p.evaluate(function () { const a = window.__sent.filter(function (m) { return m.type === 'keyDown' || m.type === 'keyUp'; }); window.__sent = []; return a; }), n = parseInt(kdef.code, 16);
    keyRes.push({ key: kdef.name, ok: hit && s.length === 2 && s[0].type === 'keyDown' && s[0].code === n && s[1].type === 'keyUp' && s[1].code === n, why: (hit ? '' : 'covered at its centre; ') + 'sent ' + JSON.stringify(s) }); }
  check('All 24 keys: each is on top at its centre and sends its scan code down and up', keyRes.length === 24 && keyRes.every(function (r) { return r.ok; }), keyRes.filter(function (r) { return !r.ok; }).map(function (r) { return r.key + ': ' + r.why; }).join('\n       ') || keyRes.map(function (r) { return r.key; }).join(', '));
  await clearSent(p); await p.evaluate(function () { document.querySelector('[data-code="85"]').focus(); }); await p.keyboard.down('Space'); await sleep(160); await p.keyboard.up('Space'); await sleep(100);
  const kb = await p.evaluate(function () { return window.__sent.filter(function (m) { return m.type === 'keyDown' || m.type === 'keyUp'; }); });
  check('Keyboard: Space on a focused key presses and releases it', kb.length === 2 && kb[0].type === 'keyDown' && kb[0].code === 0x85 && kb[1].type === 'keyUp', JSON.stringify(kb));

  // watch the task row for a few seconds: the states change many times a second, the cells must not move
  const place = function (a) { return a.map(function (x) { return x.split('=')[0]; }).join(' '); }, said = function (a) { return a.map(function (x) { return x.split('=')[1]; }).join(' | '); };
  const seen = {}; let moved = 0; seen[said(tasks0)] = 1;
  for (let i = 0; i < 60; i++) { const t = await taskBoxes(); seen[said(t)] = 1; if (place(t) !== place(tasks0)) moved++; await sleep(50); }
  const kinds = Object.keys(seen);
  check('Firmware state: seven tasks in fixed cells; the states change, no cell moves', tasks0.length === 7 && moved === 0 && kinds.length > 1,
    kinds.length + ' different sets of states seen in 60 looks, cells moved in ' + moved + '\n       e.g. ' + kinds.slice(0, 3).join('\n            ') + '\n       cells (name x,y and state x within the row): ' + place(tasks0));
  // ---- the self-test tab starts, reports, and leaves the player running (the scenarios themselves: test/runtests.js)
  await p.click('#slp-tabs [data-tab="test"]'); const tBefore = (await state(p)).t; await p.click('#slp-bTest');
  await p.waitForFunction(function () { const r = document.querySelectorAll('#slp-tests tr'); return r.length > 1 && /PASS|FAIL/.test(r[1].cells[0].textContent); }, { timeout: 120000 });
  const tab = await p.evaluate(function () { const r = document.querySelectorAll('#slp-tests tr'); return { rows: r.length - 1, first: r[1].cells[0].textContent, done: /passed/.test(document.getElementById('slp-tsum').textContent) }; });
  await sleep(1000); const tAfter = (await state(p)).t;
  check('Self-test tab: lists the 25 scenarios, the first result arrives, and the player keeps running while the rest run', tab.rows === 25 && tab.first === 'PASS' && !tab.done && tAfter > tBefore + 0.5,
    JSON.stringify(tab) + ', player time ' + tBefore + ' s -> ' + tAfter + ' s');
  const inner = await p.evaluate(function () { const e = document.querySelector('.slp-panels'); return { scrollTop: e.scrollTop, scrollLeft: e.scrollLeft, overflowY: e.scrollHeight - e.clientHeight, overflowX: e.scrollWidth - e.clientWidth }; });
  check('Panels: nothing overflows the panel frame, so scrolling a key into view cannot shift the art', inner.scrollTop === 0 && inner.scrollLeft === 0 && inner.overflowY <= 0 && inner.overflowX <= 0, JSON.stringify(inner));
  const seam = await p.evaluate(function () { const top = function (id) { return document.getElementById(id).getBoundingClientRect().top; }, cp = top('slp-cp'), d = document.getElementById('slp-discSpin').getBoundingClientRect();
    const g = SLP50P.player.P.geo, k = document.getElementById('slp-cp').getBoundingClientRect().width / g.ctl.w; return { wrapBelowSeam: +(top('slp-discWrap') - cp).toFixed(2), discEdgeBelowSeam: +((g.window.hubY - g.window.discR) * k).toFixed(2), hubOff: [+(d.left + d.width / 2 - (document.getElementById('slp-cp').getBoundingClientRect().left + g.window.hubX * k)).toFixed(2), +(d.top + d.height / 2 - (cp + g.window.hubY * k)).toFixed(2)] }; });
  check('Disc: nothing of it lies above the top of the control panel, and it is still centred on the hub', seam.wrapBelowSeam >= -0.01 && seam.discEdgeBelowSeam > 0 && Math.abs(seam.hubOff[0]) < 0.6 && Math.abs(seam.hubOff[1]) < 0.6, JSON.stringify(seam) + ' (px)');
  check('Standalone: no errors on the console', p.errs.length === 0, p.errs.join('\n       '));

  // =========================================================== embedded in a host page
  const q = await open(path.join(V7, 'dist', 'embed', 'embed-test.html')); await waitMode(q, 0x30); const eb = await state(q);
  check('Embed: boots to stop inside the host page', eb.mode === '30' && !eb.trap, JSON.stringify(eb));
  const hostIds = await q.evaluate(function () { const ids = Array.prototype.map.call(document.querySelectorAll('[id]'), function (e) { return e.id; }); return ids.filter(function (x, i) { return ids.indexOf(x) !== i; }); });
  check('Embed: no id of the player collides with the host page\'s', hostIds.length === 0, hostIds.join(', '));
  // the standalone file again, at the width the host page gives the player, so lengths that follow the width compare too
  const width = await q.evaluate(function () { return document.querySelector('.slp50p').getBoundingClientRect().width; });
  const s2 = await open(file, Math.round(width)); await waitMode(s2, 0x30);
  const w2 = await s2.evaluate(function () { return document.querySelector('.slp50p').getBoundingClientRect().width; });
  // each page tosses for its own disc label; show the same one in both, so that what is compared is the styling and not the toss
  const sameDisc = function () { const g = document.querySelectorAll('#slp-discMix g[data-d]'), n = g[0].getAttribute('data-d'); Array.prototype.forEach.call(g, function (e) { e.style.display = e.getAttribute('data-d') === n ? '' : 'none'; }); };
  await s2.evaluate(sameDisc); await q.evaluate(sameDisc);
  const a = await s2.evaluate(styleSignature), b = await q.evaluate(styleSignature); let diffs = [];
  if (w2 !== width) diffs.push('player width differs: ' + w2 + ' standalone, ' + width + ' in the host page');
  if (a.length !== b.length) diffs.push('element count differs: ' + a.length / 2 + ' vs ' + b.length / 2);
  else for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { const x = a[i].split(';'), y = b[i].split(';'); diffs.push(a[i].split('> ')[0] + '>  ' + x.filter(function (v, j) { return v !== y[j]; }).map(function (v, j) { return v.replace(/^.*> /, '') + ' (host page: ' + y[x.indexOf(v)].split(':').slice(1).join(':') + ')'; }).join('; ')); }
  check('Embed: every element of the player is styled exactly as in the standalone file', diffs.length === 0, a.length / 2 + ' elements at ' + width + ' px wide, each compared unlit and lit' + (diffs.length ? '; ' + diffs.length + ' differ\n       ' + diffs.slice(0, 25).join('\n       ') : ''));
  // cards as they appear: grouped by column (left edge), top to bottom
  const cards = function (pg) { return pg.evaluate(function () { const cs = Array.prototype.map.call(document.querySelectorAll('.slp-wrap .slp-card'), function (e) { const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: r.top, t: e.firstElementChild.textContent.split(/[ ,]/)[0] }; });
    const xs = cs.map(function (c) { return c.x; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).sort(function (a, b) { return a - b; });
    return xs.map(function (x) { return cs.filter(function (c) { return c.x === x; }).sort(function (a, b) { return a.y - b.y; }).map(function (c) { return c.t; }).join(', '); }); }); };
  const wide = await cards(p), narrow = await cards(q);
  check('Card order: two columns at 1500 px as before; one column in the host\'s 744 px runs disc, pickup, firmware ROMs, fault, audio',
    wide.join(' | ') === 'Disc, Firmware, Fault | Pickup, Audio' && narrow.join(' | ') === 'Disc, Pickup, Firmware, Fault, Audio', 'at 1500 px: ' + wide.join(' | ') + '\n       at 744 px:  ' + narrow.join(' | '));
  const kc = await press(q, '85'); const ek = await q.evaluate(function () { return window.__sent.filter(function (m) { return m.type === 'keyDown'; }).map(function (m) { return m.code; }); });
  check('Embed: a key press reaches the worker', kc && ek.length === 1 && ek[0] === 0x85, JSON.stringify(ek));
  const hostLook = await q.evaluate(function () { const cs = function (s, p) { return getComputedStyle(document.querySelector(s)).getPropertyValue(p); }; return [cs('#speed', 'border-top-left-radius'), cs('#glass', 'border-top-style'), cs('.main-content > table td', 'text-align'), cs('.main-content > h2', 'text-transform')]; });
  check('Embed: the host page\'s own elements keep the host\'s styles', hostLook.join() === ['20px', 'dotted', 'center', 'uppercase'].join(), hostLook.join(', '));
  check('Embed: no errors on the console', q.errs.length === 0, q.errs.join('\n       '));

  console.log(pass + ' of ' + (pass + fail) + ' passed'); await browser.close(); process.exit(fail ? 1 : 0);
})().catch(function (e) { console.error('SCRIPT FAILED', e && e.message); process.exit(1); });
