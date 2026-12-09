// Runs in a Worker. Z80, SLP50P, SLP50P_TESTS and SLP_IMAGE are placed in front of this file by the build.
// One instance runs the bench in real time; a second one is started only to run the self-test.
"use strict";
(function () {
  let M = null, W = null, rom = null, running = true, speed = 1, trim = 1, listen = 'auto', sound = false, hitPc = null;
  let pendLog = [], pendFL = [], sentDisc = -1;
  const frs = (typeof FileReaderSync !== 'undefined') ? new FileReaderSync() : null;
  const post = function (m, tr) { self.postMessage(m, tr || []); };

  // ---------------------------------------------------------------- audio
  // The audio-block contract, machine -> worker -> page.
  //   The machine calls onAudio once per 1/75 s of machine time with one CD frame: { af, pcm, rate, open, mon, line, emph }
  //     pcm    that frame's interleaved stereo samples, or null for silence: an Int16Array (full scale 32768) or a Float32Array
  //            (full scale 1). The buffer is reused: copy before the next frame.
  //     rate   samples per second of pcm; 0 or absent means the CD rate. A frame holds rate / 75 samples per channel.
  //     open   the firmware has the audio path open (port FA bit 4).   mon, line: MONITOR and ON LINE are on.   emph: EMPHA is on.
  //   The worker posts { type: 'audio', n, rate, len, l, r }: n frames end to end, each len samples per channel, as two
  //   Float32Arrays of n * len samples. l and r are absent when all n frames are silent.
  //   Nothing from here on assumes 44.1 kHz or 588 samples: every loop takes its length from the block, and the page
  //   schedules from rate and len. The CD figures themselves are SLP_IMAGE.CD_AUDIO, the one place they are set.
  // Signal order, as on the player: samples -> de-emphasis (while EMPHA is on) -> VU meter tap -> level control of the
  // output being heard (monitor level, or the fader) -> output. The meter amp branches off ahead of the fader (block
  // diagram), so the meters show programme level in monitor play too and no level control moves them.
  const CD = SLP_IMAGE.CD_AUDIO, CH = 4;                              // CH: frames per message to the page
  let fRate = CD.rate, fLen = CD.frameSamples;                        // format of the chunk being filled
  let chL = new Float32Array(fLen * CH), chR = new Float32Array(fLen * CH), chN = 0, chAny = false, outPk = 0, outOn = false;
  let sL = new Float32Array(fLen), sR = new Float32Array(fLen);       // one frame, after de-emphasis
  let de = null, deRate = 0, deOn = false;
  let monGain = 0.8, faderGain = 1, speakerOn = true, gPrev = -1;     // gPrev: gain at the end of the last audible frame, -1 if it was silent
  // VU meters, calibrated as the service manual's alignment sets them: a 1 kHz tone at -20 dB reads -5. So 0 VU is a tone
  // 15 dB below full scale, which is an RMS level of -18 dBFS, and VU = RMS in dBFS + VU_REF.
  // What the page gets is the needle position as a fraction of the scale from -20 VU (0) to +3 VU (1), after the
  // ballistics: second order, damping 0.75, natural frequency 12 rad/s, stepped once per frame. That gives 99% of a
  // suddenly applied steady level in about 300 ms with 1.5% overshoot (IEC 60268-17 / ANSI C16.5).
  const VU_REF = 18, VU_DT = 1 / 75, VU_Z = 0.75, VU_WN = 12.0, VU_LO = -20, VU_HI = 3;
  // The Meters setting (not on the player). '1980s' is the calibration above. '2000s' makes the meters VU_2000S dB less
  // sensitive, for discs mastered loud, which sit against the end stop otherwise. 'auto' picks one of the two for each
  // track from the track's average level, measured from the samples when the disc goes in (SLP_IMAGE.levelScan):
  // above VU_AUTO_AT dBFS RMS it is 2000s. Until a track's level is known the scale stays as it was; a new disc starts at 1980s.
  const VU_2000S = 9, VU_AUTO_AT = -16;
  let vuL = 0, vuR = 0, vvL = 0, vvR = 0, vuMode = 'auto', vuNow = '1980s', scan = null, scanVer = -1, scanDone = true, vuTrk = 0;
  function vuScale(af) {                                                // settle which scale this frame is read on
    if (vuMode !== 'auto') { vuNow = vuMode; return; }
    const d = W.disc; if (!scan || !d) return;
    const tr = d.tracks; if (vuTrk >= tr.length) vuTrk = 0;
    while (vuTrk > 0 && af < tr[vuTrk].start) vuTrk--;                    // the frames ahead of a track's start count as that track
    while (vuTrk + 1 < tr.length && af >= tr[vuTrk + 1].start) vuTrk++;
    const lv = scan.levels[vuTrk]; if (lv !== null) vuNow = lv > VU_AUTO_AT ? '2000s' : '1980s';
  }
  function vuFrac(meanSquare) { const vu = 10 * Math.log10(meanSquare + 1e-18) + VU_REF - (vuNow === '2000s' ? VU_2000S : 0); return Math.max(0, Math.min(1.15, (vu - VU_LO) / (VU_HI - VU_LO))); }
  function vuReset() { vuL = vuR = vvL = vvR = 0; }
  function flush() {                                                   // send what is in the chunk, full or not
    if (chN && chAny) { const l = chN === CH ? chL : chL.slice(0, chN * fLen), r = chN === CH ? chR : chR.slice(0, chN * fLen); post({ type: 'audio', n: chN, rate: fRate, len: fLen, l: l, r: r }, [l.buffer, r.buffer]); }
    else if (chN) post({ type: 'audio', n: chN, rate: fRate, len: fLen });
    if (chAny) { chL = new Float32Array(fLen * CH); chR = new Float32Array(fLen * CH); }   // the old ones went to the page
    chN = 0; chAny = false;
  }
  function onAudio(b) {
    const live = !!(b.pcm && b.open && (b.mon || b.line));            // the firmware is passing programme
    let tgtL = 0, tgtR = 0;
    if (live) {
      const p = b.pcm, n = p.length >> 1, rate = b.rate || CD.rate;
      if (rate !== fRate || n !== fLen) { flush(); fRate = rate; fLen = n; chL = new Float32Array(n * CH); chR = new Float32Array(n * CH); sL = new Float32Array(n); sR = new Float32Array(n); }
      if (p.BYTES_PER_ELEMENT === 4) for (let i = 0, k = 0; i < n; i++, k += 2) { sL[i] = p[k]; sR[i] = p[k + 1]; }   // float frame, full scale 1
      else for (let i = 0, k = 0; i < n; i++, k += 2) { sL[i] = p[k] / 32768; sR[i] = p[k + 1] / 32768; }
      if (b.emph) { if (!deOn) { if (!de || deRate !== rate) { de = SLP_IMAGE.deemph(rate); deRate = rate; } de.reset(); deOn = true; } de.run(sL, sR, 0, n); } else deOn = false;
      let sl = 0, sr = 0; for (let i = 0; i < n; i++) { sl += sL[i] * sL[i]; sr += sR[i] * sR[i]; }
      vuScale(b.af);
      tgtL = vuFrac(sl / n); tgtR = vuFrac(sr / n);
    } else deOn = false;
    vvL += (VU_WN * VU_WN * (tgtL - vuL) - 2 * VU_Z * VU_WN * vvL) * VU_DT; vuL = Math.max(0, vuL + vvL * VU_DT);
    vvR += (VU_WN * VU_WN * (tgtR - vuR) - 2 * VU_Z * VU_WN * vvR) * VU_DT; vuR = Math.max(0, vuR + vvR * VU_DT);
    if (speed !== 1 || !sound) { chN = 0; chAny = false; outOn = false; gPrev = -1; return; }
    // Which output is heard. 'auto' follows the firmware: the line output, through the fader, while ON LINE is on;
    // otherwise the monitor speaker, through its switch and the monitor level. 'mon' and 'line' hold to one output.
    const viaLine = listen === 'line' || (listen === 'auto' && b.line);
    const heard = live && (viaLine ? b.line : (b.mon && speakerOn));
    const g = heard ? (viaLine ? faderGain : monGain) : 0;
    const on = heard && (g > 0 || gPrev > 0), n = fLen, o = chN * n;
    if (on) {
      // A level control that moved since the last frame is ramped across this one. A path opening or closing is a hard cut, as on the player.
      const g0 = gPrev >= 0 ? gPrev : g, dg = (g - g0) / n; let pk = 0;
      for (let i = 0; i < n; i++) {
        const gi = dg === 0 ? g : g0 + dg * (i + 1); let l = sL[i] * gi, r = sR[i] * gi;
        if (l > 1) l = 1; else if (l < -1) l = -1; if (r > 1) r = 1; else if (r < -1) r = -1;
        chL[o + i] = l; chR[o + i] = r; const a = l < 0 ? -l : l; if (a > pk) pk = a;
      }
      chAny = true; if (pk > outPk) outPk = pk;
    } else { chL.fill(0, o, o + n); chR.fill(0, o, o + n); }
    outOn = on; gPrev = on ? g : -1;
    if (++chN === CH) flush();
  }

  function make(romBytes) {
    const m = SLP50P(function (core) { return new Z80(core); }, romBytes);
    return m;
  }
  function snapshot() {
    const d = W.disc, c = M.cpu, s = {
      type: 'snap', t: M.seconds(), run: running, speed: speed, mode: M.mode(), trap: M.trap, hit: hitPc,
      pc: c.get_pc(), sp: c.get_sp(), iy: c.get_iy(), iff: c.get_iff1() ? 1 : 0, ram: M.mem.slice(0x8000, 0x8800),
      disp: M.display(), seg: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (i) { return M.segments(i); }), inputs: M.inputs(),
      sig: { TTON: M.sig.TTON(), TRON: M.sig.TRON(), FWD: M.sig.FWD(), REV: M.sig.REV(), SOL: M.sig.SOL(), ONLINE: M.sig.ONLINE(), MONITOR: M.sig.MONITOR(), EMPHA: M.sig.EMPHA() },
      fa: M.ports.P601B.out, b6: M.ports.P713B.out, stats: M.stats,
      fl: { digits: W.fl.digits, trackBars: W.fl.trackBars, actual: W.fl.actual, start: W.fl.start, search: W.fl.search },
      w: { n: W.n, lastQ: W.lastQ, doorClosed: W.doorClosed, autoSE: W.autoSE, peak: W.peak, spindle: W.spindleOnAt >= 0, disc: !!W.disc },
      log: pendLog, flm: pendFL, audio: { on: outOn, pk: outPk, rate: fRate, len: fLen }, vu: { l: vuL, r: vuR, scale: vuNow, levels: scan && scanDone ? scan.levels : null }
    };
    pendLog = []; pendFL = []; outPk = 0;
    if (sentDisc !== (W.discVer || 0)) {
      sentDisc = W.discVer || 0;
      s.disc = d ? { tracks: d.tracks.map(function (t) { return { no: t.no, start: t.start, pregap: t.pregap, len: t.len, data: t.data }; }), leadOut: d.leadOut, nEnd: d.nEnd, outerSwitch: d.outerSwitch, name: d.name, pcm: !!d.pcm } : null;
      s.geo = { leadInTracks: W.leadInTracks, innerSwitch: W.innerSwitch, r0: W.r0, pitch: W.pitch, v: W.v };
    }
    return s;
  }

  // ---------------------------------------------------------------- real-time loop
  let lastNow = 0, debt = 0, lastSnap = 0;
  function loop() {
    const now = performance.now(); let dt = (now - lastNow) / 1000; lastNow = now; if (dt > 0.25) dt = 0.25;
    if (running) {
      debt += dt * speed * trim * M.CLOCK; const t0 = now;
      while (debt > 0) {
        const tb = M.T(); M.run(Math.min(debt, 20000)); debt -= M.T() - tb;
        if (M.hit !== null) { running = false; hitPc = M.hit; debt = 0; break; }
        if (performance.now() - t0 > 30) { if (debt > 0.1 * M.CLOCK) debt = 0; break; }
      }
    }
    // a disc going in or out: start measuring its tracks' levels, a little on each pass so the player keeps running
    if (scanVer !== (W.discVer || 0)) { scanVer = W.discVer || 0; const d = W.disc; scan = d && d.scanPcm ? SLP_IMAGE.levelScan(d.tracks, d.scanPcm, function () { return performance.now(); }) : null; scanDone = !scan; vuTrk = 0; if (vuMode === 'auto') vuNow = '1980s'; }
    if (!scanDone) scanDone = scan.step(8);
    if (now - lastSnap >= 33) { lastSnap = now; post(snapshot()); }
    setTimeout(loop, 4);
  }

  function loadDisc(m) {
    if (W.doorClosed) return;
    if (!m.disc) { M.removeDisc(); M.setDoor(true); return; }
    let extra = { name: m.disc.name || '' };
    if (m.disc.files && frs && (m.disc.segs || m.disc.audio)) {   // a cue sheet's files, or loose sound files (as files on disk or as decoded blobs: both read the same way)
      const files = m.disc.files, read = function (k, off, n) { try { return new Uint8Array(frs.readAsArrayBuffer(files[k].slice(off, off + n))); } catch (e) { return null; } };
      const source = function () { return m.disc.segs ? SLP_IMAGE.makePcm(m.disc.segs, read) : SLP_IMAGE.makeFilePcm(m.disc.audio, read); };
      extra.pcm = source(); extra.scanPcm = source();          // the second is for measuring the tracks' levels (the meters' Auto setting)
    }
    M.loadDisc(m.disc.tracks, m.disc.v, extra); M.setDoor(true);
  }

  self.onmessage = function (ev) {
    const m = ev.data;
    switch (m.type) {
      case 'init':
        rom = new Uint8Array(m.rom); M = make(rom); W = M.world;
        M.onLog = function (e) { pendLog.push({ t: e.t, kind: e.kind, text: e.text }); if (pendLog.length > 500) pendLog.shift(); };
        M.onFL = function () { const x = W.fl.msgs[W.fl.msgs.length - 1]; if (x) pendFL.push({ t: x.t, hex: x.hex }); if (pendFL.length > 300) pendFL.shift(); };
        M.onAudio = onAudio;
        if (m.disc) { M.loadDisc(m.disc.tracks, m.disc.v, { name: m.disc.name }); }
        lastNow = performance.now(); loop(); break;
      case 'keyDown': M.keyDown(m.code); break;
      case 'keyUp': M.keyUp(m.code); break;
      case 'dial': M.dial(m.steps); break;
      case 'sw': M.setSwitch(m.name, m.on); break;
      case 'param': W[m.name] = m.value; break;
      case 'pulseSE': M.pulseAutoSE(); break;
      case 'load': loadDisc(m); break;
      case 'power': M.reset(); vuReset(); hitPc = null; running = true; debt = 0; break;
      case 'run': running = !!m.on; if (running) hitPc = null; debt = 0; break;
      case 'speed': speed = m.v; debt = 0; chN = 0; chAny = false; break;
      case 'trim': trim = m.v; break;
      case 'listen': listen = (m.v === 'mon' || m.v === 'line') ? m.v : 'auto'; break;
      case 'mon': monGain = m.v; break;
      case 'fader': faderGain = m.v; break;
      case 'speaker': speakerOn = !!m.on; break;
      case 'vuMode': vuMode = (m.v === '1980s' || m.v === '2000s') ? m.v : 'auto'; if (vuMode !== 'auto') vuNow = vuMode; break;
      case 'sound': sound = !!m.on; chN = 0; chAny = false; break;
      case 'bp': M.breakpoints = {}; m.list.forEach(function (a) { M.breakpoints[a] = true; }); break;
      case 'rom': rom.set(new Uint8Array(m.bytes), m.slot * 0x2000); M.setRom(rom); M.reset(); vuReset(); hitPc = null; running = true; debt = 0; break;
      case 'selftest': {
        const r = new Uint8Array(m.rom), tests = SLP50P_TESTS(function () { return make(r); }); let pass = 0;
        post({ type: 'tests', names: tests.map(function (t) { return t.name; }) });
        tests.forEach(function (t, i) { let res; try { res = t.fn(); } catch (e) { res = { ok: false, got: 'error: ' + e }; } if (res.ok) pass++; post({ type: 'test', i: i, ok: !!res.ok, got: res.got }); });
        post({ type: 'testsDone', pass: pass, n: tests.length }); break;
      }
    }
  };
})();
