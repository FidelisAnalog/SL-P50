// The worker's audio path, checked against the audio-block contract in src/engine/worker.js.   node test/worker-audio.js
// Loads the real worker.js and image.js into a sandbox with a stand-in machine, feeds it frames as the
// machine would, and reads what it posts to the page. Rate and frame length are parameters of every
// helper here, so the same checks extend to other sample rates.
const vm = require('vm'), fs = require('fs'), path = require('path');
const E = path.join(__dirname, '..', 'src', 'engine'), src = function (n) { return fs.readFileSync(path.join(E, n), 'utf8'); };

function bench() {
  let now = 0, tick = null, t = 0; const posted = [];
  const machine = {                                    // only what worker.js touches outside onAudio
    CLOCK: 4000000, hit: null, trap: null, stats: {}, breakpoints: {}, mem: new Uint8Array(0x10000), onAudio: null,
    world: { fl: { digits: [], trackBars: {}, actual: 0, start: 0, search: false, msgs: [] }, disc: null, n: 0, lastQ: null, doorClosed: true, autoSE: 1, peak: 0, spindleOnAt: -1 },
    cpu: { get_pc: function () { return 0; }, get_sp: function () { return 0; }, get_iy: function () { return 0; }, get_iff1: function () { return 0; } },
    ports: { P601B: { out: 0 }, P713B: { out: 0 } }, sig: {}, T: function () { return t; }, run: function (c) { t += c; }, seconds: function () { return t / 4000000; },
    mode: function () { return 0x30; }, display: function () { return {}; }, segments: function () { return ''; }, inputs: function () { return 0; }, reset: function () {}, setRom: function () {}
  };
  ['TTON', 'TRON', 'FWD', 'REV', 'SOL', 'ONLINE', 'MONITOR', 'EMPHA'].forEach(function (k) { machine.sig[k] = function () { return false; }; });
  const self = { postMessage: function (m) { posted.push(m); }, onmessage: null };
  const ctx = vm.createContext({ self: self, console: console, performance: { now: function () { return now; } }, setTimeout: function (f) { tick = f; },
    Z80: function () {}, SLP50P: function () { return machine; }, SLP50P_TESTS: function () { return []; } });
  vm.runInContext(src('image.js'), ctx); vm.runInContext(src('worker.js'), ctx);
  const say = function (m) { self.onmessage({ data: m }); };
  say({ type: 'init', rom: new ArrayBuffer(16384), disc: null }); say({ type: 'sound', on: true });
  return {
    say: say, IMG: vm.runInContext('SLP_IMAGE', ctx), world: machine.world,
    feed: function (b) { machine.onAudio(Object.assign({ af: 0, pcm: null, rate: 0, open: true, mon: false, line: false, emph: false }, b)); },
    audio: function () { const a = posted.filter(function (m) { return m.type === 'audio'; }); posted.length = 0; return a; },
    vu: function () { posted.length = 0; now += 40; tick(); return posted.filter(function (m) { return m.type === 'snap'; }).pop().vu; }
  };
}
// one frame of interleaved 16-bit stereo: fn(sample index within the stream) -> value in -1..1
function frame(len, start, fn) { const p = new Int16Array(len * 2); for (let i = 0; i < len; i++) { const v = Math.max(-32768, Math.min(32767, Math.round(fn(start + i) * 32767))); p[2 * i] = v; p[2 * i + 1] = v; } return p; }
const sine = function (hz, rate, a) { return function (i) { return (a === undefined ? 1 : a) * Math.sin(2 * Math.PI * hz * i / rate); }; };
const toVU = function (frac) { return frac * 23 - 20; };

let pass = 0, fail = 0;
function check(name, ok, got) { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (got !== undefined ? '\n       ' + got : '')); }

const CD = bench().IMG.CD_AUDIO, RATE = CD.rate, LEN = CD.frameSamples;

{ // contract: four frames per message, carrying rate and length
  const b = bench(); b.say({ type: 'listen', v: 'line' }); b.say({ type: 'fader', v: 1 });
  const frames = []; for (let k = 0; k < 4; k++) { frames.push(frame(LEN, k * LEN, function (i) { return ((i * 7919) % 20001 - 10000) / 32767; })); b.feed({ pcm: frames[k], rate: RATE, line: true }); }
  const a = b.audio();
  check('Contract: one message per four frames, with rate and frame length', a.length === 1 && a[0].n === 4 && a[0].rate === RATE && a[0].len === LEN && a[0].l.length === 4 * LEN, JSON.stringify(a.map(function (m) { return { n: m.n, rate: m.rate, len: m.len, samples: m.l && m.l.length }; })));
  let wrong = 0; for (let k = 0; k < 4; k++) for (let i = 0; i < LEN; i++) if (a[0].l[k * LEN + i] !== frames[k][2 * i] / 32768 || a[0].r[k * LEN + i] !== frames[k][2 * i + 1] / 32768) wrong++;
  check('Line out at fader gain 1: every sample is the source sample, exactly', wrong === 0, wrong + ' of ' + 4 * LEN * 2 + ' samples differ');
}
{ // level controls scale the output
  const b = bench(); b.say({ type: 'mon', v: 0.5 }); const f = frame(LEN, 0, sine(1000, RATE, 0.5));
  for (let k = 0; k < 4; k++) b.feed({ pcm: f, rate: RATE, mon: true });
  const m = b.audio()[0]; let wrong = 0; for (let i = 0; i < LEN; i++) if (m.l[i] !== Math.fround(f[2 * i] / 32768 * 0.5)) wrong++;
  check('Monitor level 0.5: output is half the source', wrong === 0, wrong + ' samples differ');
}
{ // order: de-emphasis first, then gain, then clip
  const g = 3.1623, mk = function () { return frame(LEN, 0, sine(8000, RATE, 1)); };
  const b = bench(); b.say({ type: 'listen', v: 'line' }); b.say({ type: 'fader', v: g });
  for (let k = 0; k < 4; k++) b.feed({ pcm: mk(), rate: RATE, line: true, emph: true });
  const m = b.audio()[0], n = 4 * LEN, x = new Float32Array(n), y = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = y[i] = mk()[2 * (i % LEN)] / 32768;
  const right = Float32Array.from(x), d1 = b.IMG.deemph(RATE); d1.run(right, Float32Array.from(x), 0, n); for (let i = 0; i < n; i++) right[i] = Math.fround(Math.max(-1, Math.min(1, right[i] * g)));
  const other = new Float32Array(n); for (let i = 0; i < n; i++) other[i] = Math.max(-1, Math.min(1, x[i] * g)); const d2 = b.IMG.deemph(RATE); d2.run(other, Float32Array.from(other), 0, n);
  let eRight = 0, eOther = 0; for (let i = 0; i < n; i++) { eRight = Math.max(eRight, Math.abs(m.l[i] - right[i])); eOther = Math.max(eOther, Math.abs(m.l[i] - other[i])); }
  check('Order: de-emphasis, then gain, then clip', eRight < 1e-6 && eOther > 0.05, 'largest difference from that order ' + eRight.toExponential(1) + '; from gain-clip-de-emphasis ' + eOther.toFixed(3));
}
{ // VU meter
  const run = function (b, secs, blk) { const n = Math.round(secs * 75); let last; for (let k = 0; k < n; k++) { b.feed(blk(k)); last = b.vu(); } return last; };
  const fs1k = function (k) { return { pcm: frame(LEN, k * LEN, sine(1000, RATE, 0.1)), rate: RATE, mon: true }; };   // the alignment tone: 1 kHz at -20 dB
  let b = bench(); const steady = run(b, 3, fs1k);
  check('VU calibration: a 1 kHz tone at -20 dB reads -5, as the service manual sets it', Math.abs(toVU(steady.l) + 5) < 0.05 && Math.abs(toVU(steady.r) + 5) < 0.05, toVU(steady.l).toFixed(3) + ' VU');
  b = bench(); let t99 = null, peak = 0; for (let k = 0; k < 150; k++) { b.feed(fs1k(k)); const v = b.vu().l; if (t99 === null && v >= 0.99 * steady.l) t99 = (k + 1) / 75; if (v > peak) peak = v; }
  const over = (peak / steady.l - 1) * 100;
  check('VU ballistics: 99% of a suddenly applied level in about 300 ms, about 1.5% overshoot', Math.abs(t99 - 0.3) <= 0.02 && over > 1 && over < 2, (t99 * 1000).toFixed(0) + ' ms, ' + over.toFixed(2) + '% overshoot');
  b = bench(); b.say({ type: 'listen', v: 'line' }); b.say({ type: 'fader', v: 0.05 }); const low = run(b, 3, function (k) { return Object.assign(fs1k(k), { mon: false, line: true }); });
  check('VU taps ahead of the fader: fader at -26 dB does not move it', Math.abs(toVU(low.l) - toVU(steady.l)) < 0.01, toVU(low.l).toFixed(3) + ' VU');
  const hf = function (emph) { return function (k) { return { pcm: frame(LEN, k * LEN, sine(10000, RATE, 0.05)), rate: RATE, mon: true, emph: emph }; }; };
  const flat = toVU(run(bench(), 3, hf(false)).l), de = toVU(run(bench(), 3, hf(true)).l);
  check('VU taps after de-emphasis: 10 kHz reads about 7.6 dB lower with EMPHA on', Math.abs((flat - de) - 7.65) < 0.15, (flat - de).toFixed(2) + ' dB lower');
  b = bench(); b.say({ type: 'vuMode', v: '2000s' }); const backed = run(b, 3, fs1k);
  check('Meters at "2000s": the same tone reads 9 dB lower', Math.abs(toVU(backed.l) + 14) < 0.05 && backed.scale === '2000s', toVU(backed.l).toFixed(3) + ' VU');
  { // Auto: a disc of three tracks, 4 s each from frame 150: a tone at -20 dB, one at -6 dB, and silence
    const amp = [0.1, 0.5, 0], trk = function (af) { return Math.max(0, Math.min(2, Math.floor((af - 150) / 300))); };
    const src = function (af) { return af < 150 || af >= 1050 ? null : frame(LEN, af * LEN, sine(1000, RATE, amp[trk(af)])); };
    const disc = { tracks: [0, 1, 2].map(function (k) { return { no: k + 1, start: 150 + 300 * k, len: 300, pregap: k ? 0 : 150, data: false }; }), scanPcm: src, name: 'levels' };
    const play = function (b, from, n) { let v; for (let k = 0; k < n; k++) b.feed({ af: from + k, pcm: src(from + k), rate: RATE, mon: true }); v = b.vu(); return v; };
    b = bench(); b.world.disc = disc; b.world.discVer = 1; const first = b.vu();
    const lv = first.levels || [], q = play(b, 150, 225), loud = play(b, 450, 225), back = play(b, 160, 225);
    check('Auto: each track\'s average level is measured when the disc goes in', lv.length === 3 && Math.abs(lv[0] + 23.01) < 0.02 && Math.abs(lv[1] + 9.03) < 0.02 && lv[2] < -100, lv.map(function (x) { return x === null ? 'none' : x.toFixed(2); }).join(', ') + ' dBFS');
    check('Auto: a track averaging under -16 dBFS is read on the 1980s scale, one over it on the 2000s scale, and back again',
      q.scale === '1980s' && Math.abs(toVU(q.l) + 5) < 0.05 && loud.scale === '2000s' && Math.abs(toVU(loud.l) - 0) < 0.05 && back.scale === '1980s' && Math.abs(toVU(back.l) + 5) < 0.05,
      'track 1: ' + q.scale + ', ' + toVU(q.l).toFixed(2) + ' VU; track 2: ' + loud.scale + ', ' + toVU(loud.l).toFixed(2) + ' VU; track 1 again: ' + back.scale + ', ' + toVU(back.l).toFixed(2) + ' VU');
    b = bench(); b.say({ type: 'vuMode', v: '1980s' }); b.world.disc = disc; b.world.discVer = 1; b.vu(); const held = play(b, 450, 225);
    check('Meters at "1980s": the loud track stays on the 1980s scale', held.scale === '1980s' && toVU(held.l) > 3, held.scale + ', ' + toVU(held.l).toFixed(2) + ' VU');
    b = bench(); b.world.disc = disc; b.world.discVer = 1; b.vu(); play(b, 450, 225); b.world.disc = Object.assign({}, disc, { scanPcm: null }); b.world.discVer = 2; const fresh = b.vu();
    check('Auto: a new disc starts on the 1980s scale', fresh.scale === '1980s', fresh.scale);
  }
  b = bench(); run(b, 1, fs1k); b.say({ type: 'power' }); const z = b.vu();
  check('VU: power cycle returns the needles to rest', z.l === 0 && z.r === 0, JSON.stringify(z));
}
{ // which output is heard
  const f = frame(LEN, 0, sine(1000, RATE, 0.5));
  const heard = function (setup, blk) { const b = bench(); setup(b); for (let k = 0; k < 4; k++) b.feed(Object.assign({ pcm: f, rate: RATE }, blk)); const m = b.audio()[0]; return m.l ? Math.max.apply(null, Array.from(m.l).map(Math.abs)) : 0; };
  const set = function (listen, mon, fader, spk) { return function (b) { b.say({ type: 'listen', v: listen }); b.say({ type: 'mon', v: mon }); b.say({ type: 'fader', v: fader }); b.say({ type: 'speaker', on: spk }); }; };
  const r = {
    'follow, monitor play -> monitor level': heard(set('auto', 0.5, 1, true), { mon: true }),
    'follow, monitor play, speaker off -> silent': heard(set('auto', 0.5, 1, false), { mon: true }),
    'follow, on-line play -> fader, speaker switch ignored': heard(set('auto', 0.5, 1, false), { line: true }),
    'monitor only, on-line play -> silent': heard(set('mon', 0.5, 1, true), { line: true }),
    'line only, monitor play -> silent': heard(set('line', 0.5, 1, true), { mon: true }),
    'line only, on-line play -> fader': heard(set('line', 0.5, 1, true), { line: true }),
    'path closed by the firmware -> silent': heard(set('auto', 0.5, 1, true), { mon: true, open: false })
  }, want = [0.25, 0, 0.5, 0, 0, 0.5, 0], got = Object.keys(r).map(function (k) { return r[k]; });
  check('Listen selector, speaker switch and the firmware gate', got.every(function (v, i) { return Math.abs(v - want[i]) < 1e-4; }), Object.keys(r).map(function (k) { return k + ': peak ' + r[k].toFixed(3); }).join('\n       '));
}
{ // a level change is ramped across one frame; a closed path cuts
  const b = bench(); b.say({ type: 'listen', v: 'line' }); b.say({ type: 'fader', v: 1 }); const dc = frame(LEN, 0, function () { return 0.5; });
  b.feed({ pcm: dc, rate: RATE, line: true }); b.say({ type: 'fader', v: 0.5 }); b.feed({ pcm: dc, rate: RATE, line: true }); b.feed({ pcm: dc, rate: RATE, line: true }); b.feed({ pcm: dc, rate: RATE, line: true, open: false });
  const m = b.audio()[0], x = dc[0] / 32768, s = function (k, i) { return m.l[k * LEN + i]; };
  let mono = true, step = 0; for (let i = 1; i < LEN; i++) { if (s(1, i) > s(1, i - 1)) mono = false; step = Math.max(step, s(1, i - 1) - s(1, i)); }
  check('Fader moved between frames: ramped across the next frame, no step', s(0, LEN - 1) === Math.fround(x) && mono && step < 0.001 && Math.abs(s(1, LEN - 1) - x * 0.5) < 1e-6 && s(2, 0) === Math.fround(x * 0.5),
    'frame 1 ends at ' + s(0, LEN - 1).toFixed(4) + ', frame 2 runs ' + s(1, 0).toFixed(4) + ' to ' + s(1, LEN - 1).toFixed(4) + ' (largest step ' + step.toExponential(1) + '), frame 3 starts at ' + s(2, 0).toFixed(4));
  check('Path closed by the firmware: hard cut to silence', s(3, 0) === 0 && s(3, LEN - 1) === 0, 'frame 4 first and last sample ' + s(3, 0) + ', ' + s(3, LEN - 1));
}
{ // nothing assumes the CD rate or frame length
  const rate = 48000, len = rate / 75, b = bench(); b.say({ type: 'listen', v: 'line' }); b.say({ type: 'fader', v: 1 });
  const f = frame(len, 0, sine(1000, rate, 0.5)); for (let k = 0; k < 4; k++) b.feed({ pcm: f, rate: rate, line: true });
  const a = b.audio(); let wrong = 0; if (a[0] && a[0].l) for (let i = 0; i < len; i++) if (a[0].l[i] !== f[2 * i] / 32768) wrong++;
  check('A source at 48 kHz (640 samples a frame) passes through with its own rate and length', a.length === 1 && a[0].rate === rate && a[0].len === len && a[0].l.length === 4 * len && wrong === 0, JSON.stringify(a.map(function (m) { return { n: m.n, rate: m.rate, len: m.len, samples: m.l && m.l.length }; })) + ', ' + wrong + ' samples differ');
  const full = frame(len, 0, sine(1000, rate, 0.1)); let v; for (let k = 0; k < 225; k++) { b.feed({ pcm: full, rate: rate, line: true }); v = b.vu(); }
  check('VU at 48 kHz: the -20 dB tone still reads -5', Math.abs(toVU(v.l) + 5) < 0.05, toVU(v.l).toFixed(3) + ' VU');
  b.feed({ pcm: frame(LEN, 0, sine(1000, RATE, 0.5)), rate: RATE, line: true }); const sw = b.audio();
  check('A change of rate mid-stream closes the chunk and starts a new one', sw.length >= 1 && sw[0].rate === rate && sw.every(function (m) { return m.n * m.len === (m.l ? m.l.length : m.n * m.len); }), JSON.stringify(sw.map(function (m) { return { n: m.n, rate: m.rate, len: m.len }; })));
  let err = ''; try { b.IMG.deemph(48000); } catch (e) { err = e.message; }
  check('De-emphasis at a rate with no filter fitted is refused, not applied wrongly', /no de-emphasis filter/.test(err), err || 'no error');
}
{ // float frames, as a disc made from sound files supplies them
  const rate = 96000, len = rate / 75, b = bench(); b.say({ type: 'listen', v: 'line' }); b.say({ type: 'fader', v: 1 });
  const f = new Float32Array(len * 2); for (let i = 0; i < f.length; i++) f[i] = Math.fround(((i * 7919) % 16777216 - 8388608) / 8388608);   // 24-bit values
  for (let k = 0; k < 4; k++) b.feed({ pcm: f, rate: rate, line: true });
  const a = b.audio(); let wrong = 0; if (a[0] && a[0].l) for (let i = 0; i < len; i++) if (a[0].l[i] !== f[2 * i] || a[0].r[i] !== f[2 * i + 1]) wrong++;
  check('Float frames at 96 kHz (1280 a frame, 24-bit values) pass through unchanged at gain 1', a.length === 1 && a[0].rate === rate && a[0].len === len && wrong === 0, JSON.stringify(a.map(function (m) { return { n: m.n, rate: m.rate, len: m.len }; })) + ', ' + wrong + ' samples differ');
  const full = new Float32Array(len * 2); let v; for (let k = 0; k < 225; k++) { for (let i = 0; i < len; i++) full[2 * i] = full[2 * i + 1] = 0.1 * Math.sin(2 * Math.PI * 1000 * (k * len + i) / rate); b.feed({ pcm: full, rate: rate, line: true }); v = b.vu(); }
  check('VU from float frames: the -20 dB tone reads -5', Math.abs(toVU(v.l) + 5) < 0.05, toVU(v.l).toFixed(3) + ' VU');
}
console.log(pass + ' of ' + (pass + fail) + ' passed'); process.exit(fail ? 1 : 0);
