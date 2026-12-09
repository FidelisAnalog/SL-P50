// SL-P50P virtual hardware (v2: disc images with audio, loadable ROM sockets):
// SL-P50P virtual hardware: memory, PIOs, CTCs, interrupts, and the world behind the ports
// (disc, pickup, spindle, subcode source, front panel). No DOM code here: runs in Node and in a page.
"use strict";

function SLP50P(Z80ctor, romBytes, opts) {
  opts = opts || {};
  const CLOCK = 4000000;
  const FRAME_T = CLOCK / 75;            // one subcode frame in clock cycles
  const BYTE_T = Math.floor(FRAME_T / 12.25); // spacing of the 12 Q bytes inside a frame

  // ------------------------------------------------------------------ memory
  const mem = new Uint8Array(0x10000).fill(0xFF);
  mem.set(romBytes.subarray(0, 0x4000), 0);
  function mem_read(a) { return mem[a & 0xFFFF]; }
  function mem_write(a, v) { a &= 0xFFFF; if (a >= 0x8000 && a < 0x8800) mem[a] = v & 0xFF; else M.stats.badWrites++; }

  let T = 0;                              // clock cycles since reset
  const M = { stats: { badWrites: 0, unknownIO: 0, irqs: 0, frames: 0, badFrames: 0, kicks: 0, tcnt: 0, audioBlocks: 0 }, log: [], onLog: null, onAudio: null };
  function log(kind, text) {
    const e = { t: T, kind: kind, text: text };
    M.log.push(e); if (M.log.length > 4000) M.log.splice(0, 1000);
    if (M.onLog) M.onLog(e);
  }

  // ------------------------------------------------------------------ PIO
  function mkPort(name) {
    return { name: name, mode: 1, dir: 0xFF, out: 0xFF, ie: false, icw: 0, mask: 0xFF, vec: 0, expDir: false, expMask: false,
             req: false, cond: false, pins: function () { return 0xFF; }, onWrite: null, onDir: null };
  }
  function pioCtrl(p, v) {
    if (p.expDir) { p.dir = v; p.expDir = false; if (p.onDir) p.onDir(v); return; }
    if (p.expMask) { p.mask = v; p.expMask = false; return; }
    if ((v & 0x0F) === 0x0F) { p.mode = v >> 6; if (p.mode === 3) p.expDir = true; else if (p.mode === 0) p.dir = 0x00; else p.dir = 0xFF; }
    else if ((v & 0x0F) === 0x07) { p.icw = v; p.ie = !!(v & 0x80); if (v & 0x10) { p.expMask = true; p.req = false; } }
    else if ((v & 0x0F) === 0x03) { p.ie = !!(v & 0x80); }
    else if ((v & 1) === 0) { p.vec = v; }
  }
  function pioRead(p) {
    if (p.mode === 3) return ((p.out & ~p.dir) | (p.pins() & p.dir)) & 0xFF;
    if (p.mode === 0) return p.out;
    return p.pins() & 0xFF;
  }
  function pioWrite(p, v) { const old = p.out; p.out = v & 0xFF; if (p.onWrite) p.onWrite(p.out, old); }
  function pioStrobe(p) { p.req = true; }                       // mode 1 input strobe
  function pioEvalBits(p) {                                     // mode 3 bit-monitor interrupt
    const mon = (~p.mask) & p.dir & 0xFF; if (!mon) { p.cond = false; return; }
    const pins = p.pins() & 0xFF, act = (p.icw & 0x20) ? pins : (~pins & 0xFF);
    const c = (p.icw & 0x40) ? ((act & mon) === mon) : ((act & mon) !== 0);
    if (c && !p.cond) p.req = true;
    p.cond = c;
  }
  const P601A = mkPort('IC601.A'), P601B = mkPort('IC601.B'), P713A = mkPort('IC713.A'), P713B = mkPort('IC713.B'),
        P709A = mkPort('IC709.A'), P709B = mkPort('IC709.B'), PX_A = mkPort('none.A'), PX_B = mkPort('none.B');
  const pioMap = { 0xF8: P601A, 0xFA: P601B, 0xB4: P713A, 0xB6: P713B, 0x78: P709A, 0x7A: P709B, 0x6C: PX_A, 0x6E: PX_B };

  // ------------------------------------------------------------------ CTC
  function mkCtc(name) {
    const c = { name: name, base: 0, ch: [] };
    for (let i = 0; i < 4; i++) c.ch.push({ ctl: 0, tc: 256, cnt: 256, run: false, wantTC: false, ie: false, counter: false, pre: 16, acc: 0, req: false, zc: null });
    return c;
  }
  function ctcWrite(c, n, v) {
    const h = c.ch[n];
    if (h.wantTC) { h.tc = v === 0 ? 256 : v; h.cnt = h.tc; h.acc = 0; h.run = true; h.wantTC = false; return; }
    if ((v & 1) === 0) { if (n === 0) c.base = v & 0xF8; return; }
    h.ctl = v; h.ie = !!(v & 0x80); h.counter = !!(v & 0x40); h.pre = (v & 0x20) ? 256 : 16;
    if (!h.ie) h.req = false;
    if (v & 0x04) h.wantTC = true;
    if (v & 0x02) { h.run = false; }
  }
  function ctcRead(c, n) { return c.ch[n].cnt & 0xFF; }
  function ctcZero(h) { h.cnt = h.tc; if (h.ie) h.req = true; if (h.zc) h.zc(); }
  function ctcTime(c, t) {
    for (let i = 0; i < 4; i++) {
      const h = c.ch[i]; if (!h.run || h.counter) continue;
      h.acc += t;
      while (h.acc >= h.pre) { h.acc -= h.pre; if (--h.cnt <= 0) ctcZero(h); }
    }
  }
  function ctcPulse(h) { if (!h.run || !h.counter) return; if (--h.cnt <= 0) ctcZero(h); }
  const C712 = mkCtc('IC712'), C710 = mkCtc('IC710');
  C712.ch[2].zc = function () { ctcPulse(C712.ch[3]); };            // divided TCNT clocks channel 3

  // ------------------------------------------------------------------ disc and pickup
  const W = M.world = {
    v: 1.25, r0: 0.025, pitch: 1.6e-6,       // disc linear velocity (m/s), programme start radius (m), track pitch (m)
    leadInTracks: 1250, innerSwitch: -1100, traverseRate: 6000, spinUp: 1.0, settle: 0.02, leadOutSec: 90,
    disc: null, doorClosed: true, n: -1000, af: 0, frameErrRate: 0, kickGlitch: 0,
    spindleOnAt: -1, frameAt: 0, byteIdx: 0, qBytes: new Uint8Array(12), curByte: 0, curPos: 0, settleUntil: 0, tcntAcc: 0,
    autoSE: 1, autoSEon: true, silenceFrames: 30, seThreshold: 104, audNext: 0, audPend: null, audPendT: 0, peak: 0, soundWas: false, autoSEuntil: 0, lastMoveT: 0, glitchFrames: 0,
    keys: {}, sw: { faderStart: false, faderUp: false, autoPause: false, s5: false, s6: false, s7: false }, dialQ: [], dialNext: 0,
    led: new Uint8Array(11).fill(0xFF), ledBits: [], fl: { digits: ['', '', '', '', '', ''], trackBars: {}, actual: 0, start: 0, search: false, msgs: [] },
    flBits: 0, flCount: 0, flMsg: null, flCur: null, flLast: 0, lastQ: null
  };
  function framesAtTrack(n) { return 75 * 2 * Math.PI * (W.r0 * n + W.pitch * n * n / 2) / W.v; }
  function trackAtFrames(f) { const t = f / 75; return (-W.r0 + Math.sqrt(W.r0 * W.r0 + W.pitch * W.v * t / Math.PI)) / W.pitch; }
  function framesPerRev(n) { return 75 * 2 * Math.PI * (W.r0 + W.pitch * n) / W.v; }
  const bcd = function (x) { x = Math.max(0, Math.min(99, x | 0)); return ((x / 10 | 0) << 4) | (x % 10); };
  const msf = function (f) { f = Math.max(0, f | 0); return [bcd(f / 4500 | 0), bcd((f / 75 | 0) % 60), bcd(f % 75)]; };

  // tracks: [{len: frames of music, pregap: frames before it (index 0), pre: bool, data: bool}]
  //          optional: no: track number, idx: [frames after the track start where index 02, 03 ... begin]
  // extra:   optional {pcm: function(absolute frame) -> that frame's interleaved stereo samples, or null; name: text}
  //          The samples are an Int16Array (full scale 32768) or a Float32Array (full scale 1). The rate in samples per
  //          second is the array's own .rate, else the function's .rate, else the CD rate.
  M.loadDisc = function (tracks, v, extra) {
    if (v) W.v = v;
    let f = 0; const tr = [];
    for (let i = 0; i < tracks.length; i++) {
      const pg = tracks[i].pregap === undefined ? 150 : tracks[i].pregap;
      f += pg; tr.push({ no: tracks[i].no || (i + 1), start: f, pregap: pg, len: tracks[i].len, pre: !!tracks[i].pre, data: !!tracks[i].data, idx: (tracks[i].idx || []).slice() }); f += tracks[i].len;
    }
    const d = { tracks: tr, leadOut: f, end: f + W.leadOutSec * 75, toc: [], pcm: (extra && extra.pcm) || null, scanPcm: (extra && extra.scanPcm) || null, name: (extra && extra.name) || '' };
    tr.forEach(function (t) { d.toc.push({ point: bcd(t.no), p: msf(t.start), ctl: (t.pre ? 0x10 : 0) | (t.data ? 0x40 : 0) }); });
    d.toc.push({ point: 0xA0, p: [bcd(tr[0].no), 0, 0], ctl: 0 });
    d.toc.push({ point: 0xA1, p: [bcd(tr[tr.length - 1].no), 0, 0], ctl: 0 });
    d.toc.push({ point: 0xA2, p: msf(d.leadOut), ctl: 0 });
    d.nEnd = trackAtFrames(d.end); d.outerSwitch = d.nEnd + 300;
    W.disc = d; W.discVer = (W.discVer || 0) + 1; log('disc', 'disc loaded: ' + tr.length + ' tracks, lead-out at frame ' + d.leadOut + (d.pcm ? ', with audio' : ''));
    return d;
  };
  M.removeDisc = function () { W.disc = null; W.discVer = (W.discVer || 0) + 1; };
  M.setDoor = function (closed) { W.doorClosed = !!closed; log('door', closed ? 'door closed' : 'door open'); };

  function crc16(bytes, n) { let c = 0; for (let i = 0; i < n; i++) { c ^= bytes[i] << 8; for (let k = 0; k < 8; k++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF; } return c; }
  function buildQ(af) {
    const d = W.disc, q = W.qBytes; let ctl = 0;
    const f = Math.floor(af); W.curTrack = null;
    if (f < 0) {                                              // lead-in: table of contents, each item three frames running
      const k = Math.floor((f + 400000) / 3) % d.toc.length, it = d.toc[k], run = msf(f + 9000 > 0 ? (f + 9000) % 9000 : 0);
      q[0] = it.ctl | 0x01; q[1] = 0x00; q[2] = it.point; q[3] = run[0]; q[4] = run[1]; q[5] = run[2]; q[6] = 0; q[7] = it.p[0]; q[8] = it.p[1]; q[9] = it.p[2];
    } else if (f >= d.leadOut) {
      const r = msf(f - d.leadOut), a = msf(f);
      q[0] = 0x01; q[1] = 0xAA; q[2] = 0x01; q[3] = r[0]; q[4] = r[1]; q[5] = r[2]; q[6] = 0; q[7] = a[0]; q[8] = a[1]; q[9] = a[2];
    } else {
      let t = d.tracks[0];
      for (let i = 0; i < d.tracks.length; i++) { if (f >= d.tracks[i].start - d.tracks[i].pregap) t = d.tracks[i]; else break; }
      const inGap = f < t.start, r = msf(inGap ? t.start - f : f - t.start), a = msf(f);
      ctl = (t.pre ? 0x10 : 0) | (t.data ? 0x40 : 0);
      let ix = 1; for (let i = 0; i < t.idx.length; i++) if (f - t.start >= t.idx[i]) ix = i + 2;
      W.curTrack = t;
      q[0] = ctl | 0x01; q[1] = bcd(t.no); q[2] = inGap ? 0x00 : bcd(ix); q[3] = r[0]; q[4] = r[1]; q[5] = r[2]; q[6] = 0; q[7] = a[0]; q[8] = a[1]; q[9] = a[2];
    }
    let c = crc16(q, 10) ^ 0xFFFF;                             // recorded inverted
    let bad = false;
    if (W.glitchFrames > 0) { W.glitchFrames--; bad = true; }
    if (W.frameErrRate > 0 && Math.random() < W.frameErrRate) bad = true;
    if (bad) { c ^= 0x0101; M.stats.badFrames++; }
    q[10] = c >> 8; q[11] = c & 0xFF;
    W.lastQ = { tno: q[1], idx: q[2], rel: [q[3], q[4], q[5]], abs: [q[7], q[8], q[9]], bad: bad };
  }

  // signals derived from the output latches
  function b6() { return P713B.out; }
  const sig = M.sig = {
    SOL: function () { return !(b6() & 0x01); }, REV: function () { return !(b6() & 0x04); }, FWD: function () { return !(b6() & 0x08); },
    KICKFWD: function () { return !!(b6() & 0x10); }, TRON: function () { return !(b6() & 0x40); }, TTON: function () { return !(b6() & 0x80); },
    MONITOR: function () { return !(P601B.out & 0x01); }, ONLINE: function () { return !!(P601B.out & 0x02); }, EMPHA: function () { return !!(P601B.out & 0x04); },
    QSEL: function () { return !!(P601B.out & 0x08); }, MUTE: function () { return !!(P601B.out & 0x10); }
  };
  function spindleReady() { return W.spindleOnAt >= 0 && (T - W.spindleOnAt) >= W.spinUp * CLOCK; }
  function overDisc() { return !!W.disc && W.n >= -W.leadInTracks && W.n <= W.disc.nEnd; }
  function traverseDir() { const r = sig.REV(), f = sig.FWD(); return (r && !f) ? -1 : (f && !r) ? 1 : 0; }
  M.inputs = function () {                                    // logical switch inputs, as the firmware stores them in 8181
    const d = W.disc;
    return (W.n <= W.innerSwitch ? 1 : 0) | ((d ? W.n >= d.outerSwitch : W.n >= 22000) ? 2 : 0) | (W.doorClosed ? 4 : 0) |
           ((W.doorClosed && spindleReady() && overDisc()) ? 8 : 0) | ((W.doorClosed && d) ? 16 : 0);
  };
  P713A.pins = function () {                                  // M DATA 0-3 on bits 2-5, active low, selected by M STB 0/1 (bits 0,1, low = selected)
    const inp = M.inputs(); let nib = 0;
    if (!(P713A.out & 0x02)) nib |= (inp & 0x0F);             // M STB 1 low: inputs 0-3
    if (!(P713A.out & 0x01)) nib |= ((inp >> 4) & 0x0F);      // M STB 0 low: inputs 4-7
    return (((~nib) & 0x0F) << 2) | 0xC3;
  };
  P713B.pins = function () { return 0xFF; };
  P713B.onWrite = function (v, old) {
    if ((old & 0x20) && !(v & 0x20)) {                        // KICK falling edge: one track jump
      if (W.disc && spindleReady()) {
        const dir = (v & 0x10) ? 1 : -1; W.n += dir; W.af = framesAtTrack(W.n); M.stats.kicks++;
        W.settleUntil = Math.max(W.settleUntil, T + 0.002 * CLOCK); if (W.kickGlitch) W.glitchFrames = W.kickGlitch;
      }
    }
    if ((old & 0x80) && !(v & 0x80)) { W.spindleOnAt = T; log('mech', 'spindle on'); }
    if (!(old & 0x80) && (v & 0x80)) { W.spindleOnAt = -1; log('mech', 'spindle off'); }
    if ((old & 0x01) && !(v & 0x01)) { log('mech', 'door solenoid on'); if (W.doorClosed) { W.doorClosed = false; log('door', 'door released by SOL'); if (M.onDoor) M.onDoor(); } }
    if ((old ^ v) & 0x0C) log('mech', 'traverse ' + (['reverse', 'stop', 'forward'])[traverseDir() + 1] + ' at track ' + Math.round(W.n));
  };

  // subcode interface
  P601A.pins = function () { return sig.QSEL() ? W.curByte : (W.curPos & 0x0F); };
  P601B.pins = function () { return 0xDF | (W.autoSE ? 0x20 : 0); };
  P601B.onWrite = function (v, old) { if ((old ^ v) & 0x17) { /* audio switching changed */ } };

  // front panel
  const KEYPOS = {};                                           // key code -> [strobe, kdata]
  (function () {
    const rows = [[0x48, 0x91, 0x85, 0x80, 0x20], [0x44, 0x87, 0x86, 0x94, 0x22], [0x42, 0x88, 0x81, 0x28, 0x24], [0x41, 0x89, 0x82, 0x2A, 0x26], [0x92, 0x84, 0x83, 0x2C, null]];
    for (let s = 0; s < 5; s++) for (let j = 0; j < 5; j++) if (rows[s][j] !== null) KEYPOS[rows[s][j]] = [s, 4 - j];
  })();
  M.KEYPOS = KEYPOS;
  M.keyDown = function (code) { W.keys[code] = true; };
  M.keyUp = function (code) { delete W.keys[code]; };
  M.setSwitch = function (name, on) { W.sw[name] = !!on; };
  M.pulseAutoSE = function () { if (W.autoSE === 1) { W.autoSE = 0; W.autoSEuntil = T + 0.005 * CLOCK; pioEvalBits(P601B); log('audio', 'AUTO SE pulse (manual)'); } };
  M.dial = function (steps) { for (let i = 0; i < Math.abs(steps); i++) W.dialQ.push(steps > 0 ? 1 : -1); };
  P709A.pins = function () {                                   // K DATA 0-4 on bits 3-7, low when a closed contact sits on a selected (low) strobe
    const stb = P709B.out & 0x3F; let low = 0;
    for (const c in W.keys) { const p = KEYPOS[c]; if (p && !(stb & (1 << p[0]))) low |= 1 << p[1]; }
    if (!(stb & 0x10) && W.sw.autoPause) low |= 1;             // K STB 4, K DATA 0
    if (!(stb & 0x20)) { if (W.sw.faderStart) low |= 1; if (W.sw.faderUp) low |= 2; if (W.sw.s5) low |= 4; if (W.sw.s6) low |= 8; if (W.sw.s7) low |= 16; }
    return (((~low) & 0x1F) << 3) | 0x07;
  };
  P709A.onWrite = function (v, old) {                          // LED chain: bit0 data, bit1 clock, bit2 strobe
    if ((old & 0x02) && !(v & 0x02) && (v & 0x04)) W.ledBits.push(v & 1);
    if ((old & 0x04) && !(v & 0x04)) {
      if (W.ledBits.length >= 88) {
        const bits = W.ledBits.slice(W.ledBits.length - 88);
        for (let i = 0; i < 11; i++) { let x = 0; for (let k = 0; k < 8; k++) x |= bits[i * 8 + k] << k; W.led[i] = x; }
        M.stats.ledFrames = (M.stats.ledFrames || 0) + 1;
      }
      W.ledBits = [];
    }
  };
  P709B.pins = function () { return 0xFF; };
  P709B.onWrite = function (v, old) {                          // FL link: bit6 data (inverted), bit7 clock; sample on the falling clock edge
    if ((old & 0x80) && !(v & 0x80) && W.flMsg) {
      W.flBits |= ((v & 0x40) ? 0 : 1) << W.flCount;
      if (++W.flCount === 8) { flByte(W.flBits); W.flBits = 0; W.flCount = 0; }
    }
  };
  P709B.onDir = function (dir) { W.flMsg = (dir === 0x00) ? true : null; if (dir === 0x00) { W.flBits = 0; W.flCount = 0; } };
  // a byte whose high digit is 0 is a header and starts a new message; the others carry position (high digit) and data (low digit)
  function flByte(b) {
    if ((b >> 4) === 0) { flFlush(); W.flCur = [b]; } else if (W.flCur) W.flCur.push(b);
    W.flLast = T;
  }
  function flFlush() { if (W.flCur && W.flCur.length) { const m = W.flCur; W.flCur = null; flMessage(m); } }
  function flMessage(m) {
    const fl = W.fl, hdr = m[0], hex = m.map(function (x) { return (x < 16 ? '0' : '') + x.toString(16).toUpperCase(); }).join(' ');
    fl.msgs.push({ t: T, hex: hex }); if (fl.msgs.length > 300) fl.msgs.shift(); M.stats.flMsgs = (M.stats.flMsgs || 0) + 1;
    const val = function (i) { return (i + 1 < m.length) ? ((m[i] & 0x0F) * 10 + (m[i + 1] & 0x0F)) : -1; };
    if (hdr === 0x00) { for (let i = 1; i < m.length; i++) { const pos = m[i] >> 4, dg = m[i] & 0x0F; if (pos >= 1 && pos <= 6) fl.digits[pos - 1] = dg < 10 ? String(dg) : (dg === 10 ? '-' : ' '); } }
    else if (hdr === 0x01) { fl.actual = val(1); }
    else if (hdr === 0x02) { const p = val(1); if (p > 0) fl.trackBars[p] = true; }
    else if (hdr === 0x03) { fl.start = val(1); }
    else if (hdr === 0x05) { const p = val(1); if (p === fl.start) fl.start = 0; }
    else if (hdr === 0x0A) { const c = m[1] & 0x0F; if (c === 4) fl.search = true; else if (c === 5) fl.search = false; else if (c === 6) { fl.search = false; fl.trackBars = {}; fl.actual = 0; fl.start = 0; fl.digits = ['', '', '', '', '', '']; } }
    if (M.onFL) M.onFL(m);
  }

  // ------------------------------------------------------------------ I/O dispatch
  function io_read(port) {
    port &= 0xFF;
    const b = port & 0xFC, n = port & 3;
    if (b === 0xB8) return ctcRead(C712, n);
    if (b === 0x74) return ctcRead(C710, n);
    const p = pioMap[port & 0xFE];
    if (p && !(port & 1)) return pioRead(p);
    M.stats.unknownIO++; return 0xFF;
  }
  function io_write(port, v) {
    port &= 0xFF; v &= 0xFF;
    const b = port & 0xFC, n = port & 3;
    if (b === 0xB8) return ctcWrite(C712, n, v);
    if (b === 0x74) return ctcWrite(C710, n, v);
    const p = pioMap[port & 0xFE];
    if (p) { if (port & 1) pioCtrl(p, v); else pioWrite(p, v); return; }
    M.stats.unknownIO++;
  }
  const cpu = Z80ctor({ mem_read: mem_read, mem_write: mem_write, io_read: io_read, io_write: io_write });

  // ------------------------------------------------------------------ time
  // Audio: exactly one block per 1/75 s of machine time. The frame handler leaves the frame it has just started as "pending";
  // each tick sends the pending frame if that frame's own start time is not after the tick's, otherwise a silent block.
  // In steady play that is one frame per tick with no slips; at a jump a frame can be lost, as on the player.
  const SILENT = { af: -1, pcm: null, rate: 0, open: false, mon: false, line: false, emph: false };
  function world(t) {
    world0(t);
    while (T >= W.audNext) {
      const at = W.audNext; W.audNext += FRAME_T; let b = SILENT;
      if (W.audPend && W.audPendT <= at) { b = W.audPend; W.audPend = null; }
      M.stats.audioBlocks++; if (M.onAudio) M.onAudio(b);
    }
  }
  function world0(t) {
    // traverse
    const dir = traverseDir();
    if (dir !== 0) {
      const dn = W.traverseRate * t / CLOCK; W.n += dir * dn; W.tcntAcc += dn; W.lastMoveT = T;
      while (W.tcntAcc >= 1) { W.tcntAcc -= 1; M.stats.tcnt++; ctcPulse(C712.ch[2]); }
      if (W.n < -3000) W.n = -3000; if (W.n > 26000) W.n = 26000;
      W.af = framesAtTrack(W.n); W.settleUntil = T + W.settle * CLOCK; W.byteIdx = 0; W.frameAt = W.settleUntil;
    }
    // search dial pulses
    if (W.dialQ.length && T >= W.dialNext) { const s = W.dialQ.shift(); ctcPulse(s > 0 ? C710.ch[2] : C710.ch[3]); W.dialNext = T + 0.002 * CLOCK; }
    if (W.flCur && T - W.flLast > 0.012 * CLOCK) flFlush();
    // AUTO SE pulse
    if (W.autoSE === 0 && T >= W.autoSEuntil) { W.autoSE = 1; pioEvalBits(P601B); }
    // subcode
    const reading = W.disc && W.doorClosed && spindleReady() && sig.TRON() && dir === 0 && overDisc();
    if (!reading) { W.byteIdx = 0; if (W.frameAt < T) W.frameAt = T + 0.001 * CLOCK; return; }
    if (T < W.settleUntil) { if (W.frameAt < W.settleUntil) W.frameAt = W.settleUntil; W.byteIdx = 0; return; }
    while (T >= W.frameAt + W.byteIdx * BYTE_T) {
      if (W.byteIdx === 0) {
        buildQ(W.af); M.stats.frames++;
        // AUTO SE: modelled as "sound present" while the audio path is open (FA bit 4 high) and play is past the silence at the start of a track
        //          With a disc image the test is the real signal: the frame's peak sample against a threshold.
        const audioOpen = !!(P601B.out & 0x10), q = W.lastQ, d = W.disc;
        const pcm = (d.pcm && W.curTrack && !W.curTrack.data) ? d.pcm(Math.floor(W.af)) : null;
        let sound;
        if (d.pcm) { let pk = 0; if (pcm) for (let i = 0; i < pcm.length; i++) { const a = pcm[i] < 0 ? -pcm[i] : pcm[i]; if (a > pk) pk = a; } if (pcm && pcm.BYTES_PER_ELEMENT === 4) pk *= 32768; W.peak = pk; sound = W.autoSEon && audioOpen && pk >= W.seThreshold; }   // the threshold is in 16-bit units
        else sound = W.autoSEon && audioOpen && q && q.tno !== 0 && q.tno !== 0xAA && q.idx !== 0 && ((q.rel[0] >> 4) * 10 + (q.rel[0] & 15)) * 4500 + ((q.rel[1] >> 4) * 10 + (q.rel[1] & 15)) * 75 + ((q.rel[2] >> 4) * 10 + (q.rel[2] & 15)) >= W.silenceFrames;
        W.audPend = { af: Math.floor(W.af), pcm: pcm, rate: (pcm && (pcm.rate || d.pcm.rate)) || 0, open: audioOpen, mon: sig.MONITOR(), line: sig.ONLINE(), emph: sig.EMPHA() }; W.audPendT = W.frameAt;
        if (sound && !W.soundWas && W.autoSE === 1) { W.autoSE = 0; W.autoSEuntil = T + 0.005 * CLOCK; pioEvalBits(P601B); log('audio', 'AUTO SE pulse'); }
        W.soundWas = sound;
      }
      W.curByte = W.qBytes[W.byteIdx]; W.curPos = W.byteIdx + 1; W.byteIdx++;
      pioStrobe(P601A);
      if (W.byteIdx === 12) { W.byteIdx = 0; W.frameAt += FRAME_T; W.af += 1; W.n = trackAtFrames(W.af); if (W.disc && W.af > W.disc.end + 2000) W.af = W.disc.end + 2000; }
    }
  }
  function pendingVector() {
    if (P601A.req && P601A.ie) { P601A.req = false; return P601A.vec; }
    if (P601B.req && P601B.ie) { P601B.req = false; return P601B.vec; }
    for (let i = 0; i < 4; i++) if (C712.ch[i].req) { C712.ch[i].req = false; return C712.base | (i << 1); }
    for (let i = 0; i < 4; i++) if (C710.ch[i].req) { C710.ch[i].req = false; return C710.base | (i << 1); }
    return -1;
  }
  function anyPending() {
    if ((P601A.req && P601A.ie) || (P601B.req && P601B.ie)) return true;
    for (let i = 0; i < 4; i++) if (C712.ch[i].req || C710.ch[i].req) return true;
    return false;
  }
  M.breakpoints = {}; M.hit = null; M.trap = null;
  const TRAPS = { 0x00F0: 'unexpected interrupt', 0x00F6: 'unexpected interrupt', 0x0219: 'no free software timer', 0x0E66: 'unknown mode' };
  // The firmware's seven tasks, by the address of each one's control block (the same names the bench shows).
  const TASK_NAMES = { 0x8380: 'Subcode reader', 0x8680: 'Tick', 0x8400: 'Limit supervisor', 0x8480: 'Mechanism', 0x8500: 'Display', 0x8580: 'Panel', 0x8600: 'Mode controller' };
  const taskName = function (a) { return TASK_NAMES[a] || 'unknown task at ' + a.toString(16).toUpperCase(); };
  // What the stop at 0219 leaves to read: the task that asked for a delay (IY is its control block) and, for each of the
  // eight delay slots 8318-831F, the task holding it and the milliseconds left on its counter at 832C-8333.
  // A slot byte is the task's block address packed as bits 11-4 (so 8380 is held as 38); 00 is a free slot.
  function timerSlots() {
    const held = [];
    for (let n = 0; n < 8; n++) { const b = mem[0x8318 + n]; held.push(b ? taskName(0x8000 | b << 4) + ' ' + (mem[0x832C + n] || 256) + ' ms' : 'free'); }
    return 'Asked by: ' + taskName(cpu.get_iy()) + '. Slots 1 to 8: ' + held.join(', ');
  }
  M.run = function (cycles) {
    const end = T + cycles; M.hit = null;
    while (T < end) {
      const t = cpu.run_instruction();
      T += t; ctcTime(C712, t); ctcTime(C710, t); world(t);
      if (cpu.get_iff1() && anyPending()) { const v = pendingVector(); if (v >= 0) { cpu.interrupt(false, v); M.stats.irqs++; T += 19; } }
      const pc = cpu.get_pc();
      if (TRAPS[pc] && !cpu.get_iff1() && !M.trap) { M.trap = { pc: pc, why: TRAPS[pc], t: T, detail: pc === 0x0219 ? timerSlots() : '' }; log('trap', 'processor stopped at ' + pc.toString(16).toUpperCase() + ': ' + TRAPS[pc] + (M.trap.detail ? '. ' + M.trap.detail : '')); }
      if (M.breakpoints[pc]) { M.hit = pc; break; }
    }
    return T;
  };
  M.reset = function () {
    cpu.reset(); T = 0; for (let a = 0x8000; a < 0x8800; a++) mem[a] = (Math.random() * 256) | 0;
    [P601A, P601B, P713A, P713B, P709A, P709B, PX_A, PX_B].forEach(function (p) { p.mode = 1; p.dir = 0xFF; p.out = 0xFF; p.ie = false; p.req = false; p.cond = false; p.expDir = p.expMask = false; });
    [C712, C710].forEach(function (c) { c.ch.forEach(function (h) { h.run = false; h.req = false; h.ie = false; h.wantTC = false; h.cnt = h.tc = 256; }); });
    W.led.fill(0xFF); W.ledBits = []; W.fl = { digits: ['', '', '', '', '', ''], trackBars: {}, actual: 0, start: 0, search: false, msgs: [] };
    W.spindleOnAt = -1; W.frameAt = 0; W.byteIdx = 0; W.settleUntil = 0; W.autoSE = 1; W.audNext = 0; W.audPend = null; W.soundWas = false; W.keys = {}; W.dialQ = []; M.trap = null;
    M.stats = { badWrites: 0, unknownIO: 0, irqs: 0, frames: 0, badFrames: 0, kicks: 0, tcnt: 0, audioBlocks: 0 };
    log('reset', 'power-on reset');
  };
  // ------------------------------------------------------------------ views for a front end
  M.T = function () { return T; };
  M.seconds = function () { return T / CLOCK; };
  M.mem = mem; M.cpu = cpu; M.CLOCK = CLOCK; M.FRAME_T = FRAME_T;
  M.setRom = function (bytes) { mem.set(bytes.subarray(0, 0x4000), 0); };       // both sockets: 0000-1FFF and 2000-3FFF; caller power-cycles
  M.ports = { P601A: P601A, P601B: P601B, P713A: P713A, P713B: P713B, P709A: P709A, P709B: P709B, C712: C712, C710: C710 };
  M.mode = function () { return mem[0x8135]; };
  // seven-segment decode: segment letter -> bit number, for the two wirings in the firmware tables
  const WIRE_A = { g: 1, c: 2, b: 3, d: 4, f: 5, a: 6, e: 7 }, WIRE_B = { g: 1, c: 2, d: 3, a: 4, e: 5, f: 6, b: 7 };
  const WIRING = [WIRE_A, WIRE_A, WIRE_B, WIRE_B, WIRE_B, WIRE_B, WIRE_A, WIRE_A, WIRE_B, WIRE_B];   // display bytes 8536..853F
  const SHAPES = { 'abcdef': '0', 'bc': '1', 'abdeg': '2', 'abcdg': '3', 'bcfg': '4', 'acdfg': '5', 'acdefg': '6', 'abc': '7', 'abcf': '7', 'abcdefg': '8', 'abcdfg': '9', '': ' ', 'g': '-', 'def': 'L', 'abefg': 'P' };
  M.segments = function (i) { const b = W.led[i], w = WIRING[i]; let s = ''; for (const k of 'abcdefg') if (!(b & (1 << w[k]))) s += k; return s; };
  M.display = function () {
    const ch = []; for (let i = 0; i < 10; i++) { const s = M.segments(i); ch.push(SHAPES[s] === undefined ? '?' : SHAPES[s]); }
    const L = W.led, ind = function (i) { return !(L[i] & 1); };
    return {
      track: ch[9] + ch[8], index: ch[7] + ch[6], min: ch[5] + ch[4], sec: ch[3] + ch[2], frame: ch[1] + ch[0],
      text: ch[9] + ch[8] + ' ' + ch[7] + ch[6] + ' ' + ch[5] + ch[4] + ':' + ch[3] + ch[2] + ':' + ch[1] + ch[0],
      ind: { online: ind(0), open: ind(2), fader: ind(4), error: ind(6), emphasis: ind(8) },
      cursor: { frame: ind(1), sec: ind(3), min: ind(5), index: ind(7), track: ind(9) },
      leds: { DISC: !(L[10] & 1), TRACK: !(L[10] & 2), ACTUAL: !(L[10] & 4), START: !(L[10] & 8), MON: !(L[10] & 16), STANDBY: !(L[10] & 32), SLOW: !(L[10] & 64), FAST: !(L[10] & 128) }
    };
  };
  M.reset();
  return M;
}
if (typeof module !== 'undefined') { module.exports = SLP50P; }
