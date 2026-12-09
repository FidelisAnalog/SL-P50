// Self-test scenarios for the SL-P50P virtual test bench. Each test builds a fresh machine, drives it through the
// front panel only, and checks what the firmware does. Shared by the page and by the Node check script.
"use strict";
function SLP50P_TESTS(newMachine) {
  const K = { D: function (n) { return 0x80 + n; }, RIGHT: 0x91, LEFT: 0x92, CLEAR: 0x94, START: 0x48, ACTUAL: 0x44, TRACK: 0x42, DISC: 0x41,
              STOP: 0x20, MON: 0x22, STANDBY: 0x24, SEARCH: 0x28, PLAY: 0x26, LSTOP: 0x2A, OPEN: 0x2C };
  const DISC = [{ len: 75 * 200 }, { len: 75 * 180 }, { len: 75 * 240, pre: true }, { len: 75 * 150 }, { len: 75 * 300 }];
  const hx = function (x) { return (x < 16 ? '0' : '') + x.toString(16).toUpperCase(); };
  const un = function (b) { return (b >> 4) * 10 + (b & 15); };
  function mk(noDisc) { const m = newMachine(); if (!noDisc) m.loadDisc(DISC); return m; }
  function run(m, s) { m.run(Math.round(s * m.CLOCK)); }
  function key(m, c) { m.keyDown(c); run(m, 0.12); m.keyUp(c); run(m, 0.12); }
  function digits(m, n) { key(m, K.D((n / 10) | 0)); key(m, K.D(n % 10)); }
  function absFrame(m) { const q = m.world.lastQ; return q ? un(q.abs[0]) * 4500 + un(q.abs[1]) * 75 + un(q.abs[2]) : -1; }
  function booted(m) { run(m, 6); for (let i = 0; i < 300 && (m.mode() & 0xF0) !== 0x30 && (m.mode() & 0xF0) !== 0x90; i++) run(m, 0.05); run(m, 0.5); return m; }
  // a disc with samples: 4 tracks; track 2 has an index 02 and 100 silent frames at its start; track 3 has pre-emphasis.
  // Every sample is a function of its position, so what comes out can be compared with what should.
  const IDISC = [{ len: 75 * 30 }, { len: 75 * 40, idx: [75 * 20] }, { len: 75 * 30, pre: true }, { len: 75 * 30 }];
  const ISIL = { a: 150 + 2250 + 150, n: 100 };
  function isample(af, i) { return (af >= ISIL.a - 150 && af < ISIL.a + ISIL.n) ? 0 : ((af * 7 + i) % 30000) - 15000; }
  function ipcm() { const out = new Int16Array(1176); return function (af) { for (let i = 0; i < 1176; i++) out[i] = isample(af, i); return out; }; }
  function mkI() { const m = newMachine(); m.loadDisc(IDISC, 1.25, { pcm: ipcm(), name: 'self-test' }); return m; }
  function listen(m) { const got = []; m.onAudio = function (b) { got.push({ af: b.af, on: !!(b.pcm && b.open && (b.mon || b.line)), mon: b.mon, line: b.line, emph: b.emph, ok: b.pcm ? (b.pcm[0] === isample(b.af, 0) && b.pcm[1175] === isample(b.af, 1175)) : true }); }; return got; }
  function ramTime(m, a) { return hx(m.mem[a]) + ':' + hx(m.mem[a + 1]) + ':' + hx(m.mem[a + 2]); }
  const T = [];
  function test(name, fn) { T.push({ name: name, fn: fn }); }

  test('Power-on test: everything lit, then SL-P50', function () {
    const m = mk(); run(m, 1.0); const d1 = m.display();
    const allOn = d1.text === '88 88 88:88:88' && Object.keys(d1.leds).every(function (k) { return d1.leds[k]; });
    run(m, 3.9); const d2 = m.display();
    return { ok: allOn && d2.track === '5L' && d2.min === '-P' && d2.sec === '50', got: 'at 1.0 s "' + d1.text + '", at 4.9 s "' + d2.text + '" (S shows as 5)' };
  });
  test('Disc read-in: table of contents matches the disc', function () {
    const m = booted(mk()), d = m.world.disc; let ok = (m.mode() & 0xF0) === 0x30 && m.mem[0x812C] === 1 && m.mem[0x812F] === 5;
    const want = [], got = [];
    for (let i = 0; i < 5; i++) { const f = d.tracks[i].start; want.push(hx(((f / 4500 | 0) / 10 | 0) * 16 + (f / 4500 | 0) % 10) + ':' + hx((((f / 75 | 0) % 60) / 10 | 0) * 16 + ((f / 75 | 0) % 60) % 10) + ':' + hx(((f % 75) / 10 | 0) * 16 + (f % 75) % 10)); got.push(hx(m.mem[0x8000 + i]) + ':' + hx(m.mem[0x8064 + i]) + ':' + hx(m.mem[0x80C8 + i])); }
    ok = ok && want.join() === got.join() && ramTime(m, 0x8132) === '18:00:00';
    return { ok: ok, got: 'mode ' + hx(m.mode()) + ', tracks ' + hx(m.mem[0x812C]) + '-' + hx(m.mem[0x812F]) + ', starts ' + got.join(' ') + ', lead-out ' + ramTime(m, 0x8132) };
  });
  test('Graphic display: a bar at each track start and at the lead-out', function () {
    const m = booted(mk()), bars = Object.keys(m.world.fl.trackBars).join(',');
    return { ok: bars === '1,4,7,11,14,19', got: 'bars at positions ' + bars + ', digits ' + m.world.fl.digits.join('') };
  });
  test('Seek and hold: track 4 at 01:10:25, standby', function () {
    const m = booted(mk()); digits(m, 4); digits(m, 1); digits(m, 10); digits(m, 25); key(m, K.STANDBY); run(m, 4);
    const target = m.world.disc.tracks[3].start + 75 * 70 + 25; let lo = 1e9, hi = -1;
    for (let i = 0; i < 40; i++) { run(m, 0.05); const f = absFrame(m); lo = Math.min(lo, f); hi = Math.max(hi, f); }
    return { ok: (m.mode() & 0xF0) === 0x40 && hi <= target + 1 && hi >= target - 2 && lo >= target - 30 && m.display().leds.STANDBY, got: 'mode ' + hx(m.mode()) + ', holding between ' + (lo - target) + ' and ' + (hi - target) + ' frames of the target' };
  });
  test('Monitor play: 75 frames a second, MONITOR on, ON LINE off', function () {
    const m = booted(mk()); key(m, K.MON); run(m, 1); const a = absFrame(m); run(m, 4); const b = absFrame(m);
    return { ok: (m.mode() & 0xF0) === 0x70 && Math.abs((b - a) - 300) <= 3 && m.sig.MONITOR() && !m.sig.ONLINE() && m.display().leds.MON, got: (b - a) + ' frames in 4 s, MONITOR ' + (m.sig.MONITOR() ? 'on' : 'off') + ', ON LINE ' + (m.sig.ONLINE() ? 'on' : 'off') };
  });
  test('On-line play: ON LINE on, STOP refused, ON LINE STOP works', function () {
    const m = booted(mk()); key(m, K.PLAY); run(m, 2); const on = m.sig.ONLINE() && !m.sig.MONITOR() && (m.mode() & 0xF0) === 0x80 && m.display().ind.online;
    key(m, K.STOP); const still = (m.mode() & 0xF0) === 0x80; key(m, K.OPEN); const still2 = (m.mode() & 0xF0) === 0x80; key(m, K.LSTOP); run(m, 0.5);
    return { ok: on && still && still2 && (m.mode() & 0xF0) === 0x30 && !m.sig.ONLINE(), got: 'play ' + (on ? 'ok' : 'FAILED') + ', STOP ' + (still ? 'refused' : 'ACCEPTED') + ', OPEN ' + (still2 ? 'refused' : 'ACCEPTED') + ', then mode ' + hx(m.mode()) };
  });
  test('Search slow: one frame per dial step', function () {
    const m = booted(mk()); digits(m, 2); digits(m, 1); digits(m, 0); digits(m, 0); key(m, K.STANDBY); run(m, 3); key(m, K.SEARCH); run(m, 1);
    m.dial(30); run(m, 2); const a = ramTime(m, 0x8156); m.dial(-75); run(m, 2); const b = ramTime(m, 0x8156);
    return { ok: a === '01:00:30' && b === '00:59:30' && m.display().leds.SLOW, got: 'start location after +30: ' + a + ', after -75: ' + b };
  });
  test('Search fast: dial steps become track jumps', function () {
    const m = booted(mk()); digits(m, 2); digits(m, 1); digits(m, 0); digits(m, 0); key(m, K.STANDBY); run(m, 3); key(m, K.SEARCH); run(m, 0.5); key(m, K.SEARCH); run(m, 1);
    const k0 = m.stats.kicks, a = absFrame(m); m.dial(20); run(m, 3); const b = absFrame(m);
    return { ok: (m.mode() & 0xF0) === 0x60 && m.display().leds.FAST && b > a + 100, got: 'mode ' + hx(m.mode()) + ', moved ' + (b - a) + ' frames forward with ' + (m.stats.kicks - k0) + ' track jumps' };
  });
  test('Auto pause: play stops before the next track', function () {
    const m = mk(); m.setSwitch('autoPause', true); booted(m); digits(m, 1); digits(m, 3); digits(m, 10); key(m, K.STANDBY); run(m, 3); key(m, K.MON); run(m, 14);
    const q = m.world.lastQ;
    return { ok: (m.mode() & 0xF0) === 0x30 && q.tno === 2 && q.idx === 0, got: 'mode ' + hx(m.mode()) + ', stopped in track ' + hx(q.tno) + ' index ' + hx(q.idx) + ' at ' + q.rel.map(hx).join(':') };
  });
  test('Without auto pause: play runs on into the next track', function () {
    const m = booted(mk()); digits(m, 1); digits(m, 3); digits(m, 10); key(m, K.STANDBY); run(m, 3); key(m, K.MON); run(m, 16);
    const q = m.world.lastQ;
    return { ok: (m.mode() & 0xF0) === 0x70 && q.tno === 2 && q.idx === 1, got: 'mode ' + hx(m.mode()) + ', playing track ' + hx(q.tno) + ' index ' + hx(q.idx) + ' at ' + q.rel.map(hx).join(':') };
  });
  test('Fader start: raising the fader starts on-line play', function () {
    const m = booted(mk()); m.setSwitch('faderStart', true); run(m, 0.5); const armed = m.display().ind.fader && (m.mode() & 0xF0) === 0x30;
    m.setSwitch('faderUp', true); run(m, 1);
    return { ok: armed && (m.mode() & 0xF0) === 0x80 && m.sig.ONLINE(), got: 'armed ' + (armed ? 'yes' : 'NO') + ', after raising the fader mode ' + hx(m.mode()) };
  });
  test('Auto search: standby with only a track number finds the first sound', function () {
    const m = booted(mk()); m.world.silenceFrames = 30; digits(m, 2); key(m, K.STANDBY); run(m, 0.6); const led = m.display().leds.STANDBY, srch = m.world.fl.search; run(m, 4);
    const t = ramTime(m, 0x8156), fr = un(m.mem[0x8158]) + 75 * un(m.mem[0x8157]);
    return { ok: led && srch && (m.mode() & 0xF0) === 0x40 && m.mem[0x8154] === 2 && fr >= 28 && fr <= 34, got: 'search indicator ' + (srch ? 'on' : 'off') + ', start location track ' + hx(m.mem[0x8154]) + ' at ' + t + ' (sound placed 30 frames in)' };
  });
  test('Auto search with no sound: standby at the track start after 5 seconds', function () {
    const m = booted(mk()); m.world.autoSEon = false; digits(m, 2); key(m, K.STANDBY); run(m, 4); const early = (m.mode() & 0xF0); run(m, 4);
    return { ok: early === 0x70 && (m.mode() & 0xF0) === 0x40 && m.mem[0x8154] === 2 && ramTime(m, 0x8156) === '00:00:00', got: 'mode at 4 s ' + hx(early) + ', at 8 s ' + hx(m.mode()) + ', start location ' + ramTime(m, 0x8156) };
  });
  test('Bad subcode frames: position keeps running through 30 percent errors', function () {
    const m = booted(mk()); m.world.frameErrRate = 0.3; key(m, K.MON); run(m, 1); const a = un(m.mem[0x813C]) * 4500 + un(m.mem[0x813D]) * 75 + un(m.mem[0x813E]); run(m, 6);
    const b = un(m.mem[0x813C]) * 4500 + un(m.mem[0x813D]) * 75 + un(m.mem[0x813E]);
    return { ok: Math.abs((b - a) - 450) <= 4 && m.stats.badFrames > 100, got: 'firmware position advanced ' + (b - a) + ' frames in 6 s with ' + m.stats.badFrames + ' bad frames of ' + m.stats.frames };
  });
  test('Open: spindle off, pickup parked, door released', function () {
    const m = booted(mk()); key(m, K.OPEN); run(m, 3);
    return { ok: (m.mode() & 0xF0) === 0x10 && !m.world.doorClosed && m.world.spindleOnAt < 0 && m.world.n < -900 && m.display().ind.open, got: 'mode ' + hx(m.mode()) + ', door ' + (m.world.doorClosed ? 'closed' : 'open') + ', pickup at track ' + Math.round(m.world.n) };
  });
  test('Door closed with no disc: no-disc state', function () {
    const m = mk(true); run(m, 13);
    return { ok: (m.mode() & 0xF0) === 0x90 && m.world.spindleOnAt < 0, got: 'mode ' + hx(m.mode()) + ', spindle ' + (m.world.spindleOnAt < 0 ? 'off' : 'on') };
  });
  test('End of disc: play into the lead-out returns to track 1', function () {
    const m = booted(mk()); digits(m, 5); digits(m, 4); digits(m, 50); key(m, K.STANDBY); run(m, 3); key(m, K.MON); run(m, 16); const q = m.world.lastQ;
    return { ok: (m.mode() & 0xF0) === 0x30 && q.tno === 1, got: 'mode ' + hx(m.mode()) + ', at track ' + hx(q.tno) + ' ' + q.rel.map(hx).join(':') };
  });
  test('Remaining-time displays', function () {
    const m = booted(mk()); key(m, K.DISC); const d1 = m.display().text; key(m, K.TRACK); const d2 = m.display().text;
    return { ok: /^ 5 /.test(d1) && /17:5[5-9]/.test(d1) && /3:2[0-2]/.test(d2), got: 'DISC "' + d1 + '", TRACK "' + d2 + '"' };
  });
  test('Entry check: track above the last track is flagged', function () {
    const m = booted(mk()); digits(m, 9); run(m, 0.5);
    return { ok: (m.mem[0x8185] & 0x10) !== 0 && m.display().ind.error, got: 'error flags ' + hx(m.mem[0x8185]) + ', error indicator ' + (m.display().ind.error ? 'on' : 'off') };
  });
  test('Two minutes idle in stop, then a command', function () {
    const m = booted(mk()); run(m, 120); const k0 = m.stats.kicks; run(m, 4); const held = m.stats.kicks - k0, q = m.world.lastQ;
    digits(m, 3); key(m, K.STANDBY); run(m, 5);
    return { ok: held > 20 && q.tno === 1 && (m.mode() & 0xF0) === 0x40 && m.mem[0x8136] === 0xFF && m.mem[0x8154] === 3 && !m.trap, got: 'still holding track ' + hx(q.tno) + ' at ' + q.rel.map(hx).join(':') + ' after 2 min (' + held + ' jumps back in 4 s), then standby at track ' + hx(m.mem[0x8154]) + ', mode ' + hx(m.mode()) };
  });
  test('Disc image: play sends every frame once, in order, with the right samples', function () {
    const m = booted(mkI()); key(m, K.MON); run(m, 1); const got = listen(m); run(m, 8); const on = got.filter(function (b) { return b.on; });
    let seq = 0, bad = 0; for (let i = 1; i < on.length; i++) if (on[i].af === on[i - 1].af + 1) seq++; on.forEach(function (b) { if (!b.ok) bad++; });
    return { ok: got.length === 600 && on.length === 600 && seq === 599 && bad === 0, got: got.length + ' blocks in 8 s, ' + on.length + ' audible, ' + (on.length - 1 - seq) + ' breaks in the frame order, ' + bad + ' with wrong samples' };
  });
  test('Disc image: silent in stop, standby and seeks; each play mode on its own output', function () {
    const m = booted(mkI()), got = listen(m), cnt = function () { const n = got.filter(function (b) { return b.on; }).length, mo = got.filter(function (b) { return b.on && b.mon && !b.line; }).length, li = got.filter(function (b) { return b.on && b.line && !b.mon; }).length; got.length = 0; return [n, mo, li]; };
    run(m, 2); const stop = cnt(); digits(m, 3); digits(m, 0); digits(m, 10); key(m, K.STANDBY); run(m, 4); const stby = cnt();
    key(m, K.MON); run(m, 2); got.length = 0; run(m, 2); const mon = cnt(); key(m, K.STOP); run(m, 1); got.length = 0; key(m, K.PLAY); run(m, 2); got.length = 0; run(m, 2); const line = cnt(); key(m, K.LSTOP); run(m, 1);
    return { ok: stop[0] === 0 && stby[0] === 0 && mon[0] === 150 && mon[1] === 150 && line[0] === 150 && line[2] === 150, got: 'audible blocks: stop ' + stop[0] + ', seek and standby ' + stby[0] + ', monitor play ' + mon[1] + ' of 150 on MONITOR, on-line play ' + line[2] + ' of 150 on ON LINE' };
  });
  test('Disc image: auto search finds the first sound in the samples', function () {
    const m = booted(mkI()); digits(m, 2); key(m, K.STANDBY); run(m, 6); const fr = un(m.mem[0x8158]) + 75 * un(m.mem[0x8157]);
    return { ok: (m.mode() & 0xF0) === 0x40 && m.mem[0x8154] === 2 && fr >= ISIL.n - 3 && fr <= ISIL.n, got: 'sound starts ' + ISIL.n + ' frames into track 2; start location set at ' + ramTime(m, 0x8156) + ' (' + fr + ' frames), mode ' + hx(m.mode()) };
  });
  test('Disc image: index points and the pre-emphasis flag reach the firmware', function () {
    const m = booted(mkI()); digits(m, 2); digits(m, 0); digits(m, 19); key(m, K.STANDBY); run(m, 3); key(m, K.MON); run(m, 3); key(m, K.ACTUAL); run(m, 0.3); const d1 = m.display(), e1 = m.sig.EMPHA();
    key(m, K.STOP); key(m, K.CLEAR); digits(m, 3); digits(m, 0); digits(m, 5); key(m, K.STANDBY); run(m, 3); key(m, K.MON); run(m, 2); const e2 = m.sig.EMPHA(), d2 = m.display();
    return { ok: d1.index === ' 2' && !e1 && e2 && d2.ind.emphasis, got: 'track 2 past 00:20:00 shows index "' + d1.index.trim() + '", EMPHA ' + (e1 ? 'on' : 'off') + '; track 3 EMPHA ' + (e2 ? 'on' : 'off') + ', emphasis indicator ' + (d2.ind.emphasis ? 'on' : 'off') };
  });
  test('Whole session: no trap, no stray memory write, no unknown port', function () {
    const m = booted(mk()); digits(m, 3); key(m, K.STANDBY); run(m, 6); key(m, K.MON); run(m, 3); key(m, K.SEARCH); m.dial(40); run(m, 2); key(m, K.STOP); key(m, K.PLAY); run(m, 3); key(m, K.LSTOP); key(m, K.OPEN); run(m, 3);
    return { ok: !m.trap && m.stats.badWrites === 0 && m.stats.unknownIO === 0, got: 'trap ' + (m.trap ? m.trap.why : 'none') + ', writes outside RAM ' + m.stats.badWrites + ', unknown port accesses ' + m.stats.unknownIO + ', interrupts ' + m.stats.irqs };
  });
  return T;
}
if (typeof module !== 'undefined') { module.exports = SLP50P_TESTS; }
