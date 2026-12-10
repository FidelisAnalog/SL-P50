// What the panels show: 7-segment digits, bar graph, indicators, key lamps, VU needles, the disc in the window.
// draw(S) runs once per snapshot from the worker and touches only elements whose state changed.
// animate(now) runs every display frame for the two things that move between snapshots: the needles and the disc.
// Both stand still while the machine is paused.
function makeDisplay(P) {
  const $ = P.$, G = P.geo, W = P.W, ON = 'slp-on';
  const state = new Map();                              // element -> what it was last set to
  function light(el, on) { on = !!on; if (state.get(el) === on) return; state.set(el, on); el.classList.toggle(ON, on); }

  // ---- digits
  const SEGS = 'abcdefg';
  const DSEG = { '0': 'abcdef', '1': 'bc', '2': 'abdeg', '3': 'abcdg', '4': 'bcfg', '5': 'acdfg', '6': 'acdefg', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg' };
  function digit(name) { return SEGS.split('').map(function (k) { return $(name + '_' + k); }); }
  function setDigit(els, segs) { for (let i = 0; i < 7; i++) light(els[i], segs.indexOf(SEGS[i]) >= 0); }
  // main display, left to right, with the position of each digit in the firmware's LED chain
  const MAIN = [['mtrack0', 9], ['mtrack1', 8], ['mindex0', 7], ['mindex1', 6], ['mmin0', 5], ['mmin1', 4], ['msec0', 3], ['msec1', 2], ['mframe0', 1], ['mframe1', 0]]
    .map(function (d) { return { els: digit(d[0]), src: d[1] }; });
  // small track / time readout: the six digits the firmware sends over the display link
  const SMALL = ['VFDt0', 'VFDt1', 'VFDtime0', 'VFDtime1', 'VFDtime2', 'VFDtime3'].map(digit);

  // ---- bar graph rows and indicators
  function row(name) { const a = []; for (let n = 1; n <= G.bars; n++) a.push($(name + '_' + n)); return a; }
  const BA = row('BA'), BT = row('BT'), BS = row('BSTART');
  function ind(name, boxed) { return boxed ? [$(name), $(name + 'box')] : [$(name)]; }   // boxed: the legend sits in an outline that lights with it
  // The "cue" legend in the glass is drawn but never lit. On the player it is not the firmware's: it is wired to pin 6 of
  // the REMOTE 1 socket and lights when an external unit grounds that pin (service manual p. 12; schematic, LED board).
  const I = { error: ind('I_error', true), online: ind('I_online', true), emph: ind('I_emph'), search: ind('I_search', true),
    track: ind('I_cur_track'), index: ind('I_cur_index'), min: ind('I_cur_min'), sec: ind('I_cur_sec'), frame: ind('I_cur_frame') };
  function setInd(els, on) { for (let i = 0; i < els.length; i++) light(els[i], on); }
  const LED = {}; ['start', 'actual', 'track', 'disc', 'mon', 'standby', 'online', 'slow', 'fast', 'open', 'fstart'].forEach(function (n) { LED[n] = $('led-' + n); });

  function draw(S) {
    const d = S.disp, f = W.fl;
    for (let i = 0; i < MAIN.length; i++) setDigit(MAIN[i].els, S.seg[MAIN[i].src] || '');
    for (let i = 0; i < SMALL.length; i++) setDigit(SMALL[i], DSEG[f.digits[i]] || '');
    for (let n = 1; n <= G.bars; n++) {
      light(BA[n - 1], f.actual > 0 && f.actual >= n); light(BT[n - 1], f.trackBars[n]); light(BS[n - 1], f.start === n);
    }
    setInd(I.error, d.ind.error); setInd(I.online, d.ind.online); setInd(I.emph, d.ind.emphasis); setInd(I.search, f.search);
    setInd(I.track, d.cursor.track); setInd(I.index, d.cursor.index); setInd(I.min, d.cursor.min); setInd(I.sec, d.cursor.sec); setInd(I.frame, d.cursor.frame);
    const L = d.leds;
    light(LED.start, L.START); light(LED.actual, L.ACTUAL); light(LED.track, L.TRACK); light(LED.disc, L.DISC);
    light(LED.slow, L.SLOW); light(LED.fast, L.FAST); light(LED.mon, L.MON); light(LED.standby, L.STANDBY);
    // open, fader start and on-line are the firmware's lamps too: spare outputs of the LED chain's digit drivers (schematic: OPEN LED,
    // FADER ST LED and ONLINE LED on connector CN754). The on-line line lights the lamp over the play key and the legend in the glass.
    light(LED.open, d.ind.open); light(LED.fstart, d.ind.fader); light(LED.online, d.ind.online);
  }

  // ---- VU needles. The worker sends each needle's position as a fraction of the scale from -20 VU (0) to +3 VU (1).
  // The face is drawn to a log law: angle from the -20 mark = VU_K * (10^(VU/20) - 10^(-20/20)), with VU_K fixed by the
  // face's end marks (-20 at -136.5 degrees, +3 at -43.5 degrees). The needle turns about its hub, the x1,y1 end.
  const VU_LO = -20, VU_HI = 3, VU_K = 70.857, amp = function (v) { return Math.pow(10, v / 20); };
  const needles = ['left_needle', 'right_needle'].map(function (n) { const el = $(n); return { el: el, cx: el.x1.baseVal.value, cy: el.y1.baseVal.value, last: '' }; });
  function needle(nd, frac) {
    const vu = Math.max(VU_LO, Math.min(VU_HI, VU_LO + frac * (VU_HI - VU_LO)));
    const t = 'rotate(' + (VU_K * (amp(vu) - amp(VU_LO))).toFixed(2) + ' ' + nd.cx.toFixed(2) + ' ' + nd.cy.toFixed(2) + ')';
    if (t !== nd.last) { nd.last = t; nd.el.setAttribute('transform', t); }
  }
  // Power-on flick (invented, see "What is modelled"): both needles are driven up to SURGE_VU as fast as the movement
  // allows, then released to fall back, with the same ballistics as the meters. It starts when the firmware's mode
  // byte goes to 00, which is what a power cycle does.
  const SURGE_VU = -8, SURGE_WN = 12.0, SURGE_Z = 0.75, SURGE_PEAK = (SURGE_VU - VU_LO) / (VU_HI - VU_LO);
  const surge = { v: 0, vv: 0, active: false, peaked: false }; let prevMode = null;
  function surgeStep(dt) {
    if (!surge.active) return null;
    const target = surge.peaked ? 0 : 1.15;
    surge.vv += (SURGE_WN * SURGE_WN * (target - surge.v) - 2 * SURGE_Z * SURGE_WN * surge.vv) * dt; surge.v = Math.max(0, surge.v + surge.vv * dt);
    if (!surge.peaked && surge.v >= SURGE_PEAK) { surge.peaked = true; surge.v = SURGE_PEAK; surge.vv = 0; }
    if (surge.peaked && surge.v <= 0.0008) { surge.active = false; return null; }
    return surge.v;
  }

  // ---- disc in the door window. It sits behind the control panel, centred on the hub.
  // Shown when a disc is in and the holder is closed. It turns at the rate of a 1.25 m/s disc at the pickup's position:
  // its linear speed over the radius under the pickup, about 480 rpm at the start and 205 rpm at the end of a 74 minute disc.
  // It takes SPIN_UP seconds to reach that rate after the spindle goes on and SPIN_DOWN to stop after it goes off. SPIN_DOWN
  // is inside the 0.52 s the firmware waits (at 27BC) between switching the spindle off and firing the door plunger, so the
  // disc is always still when the holder opens.
  //
  // Smear: a screen frame is a still picture, and a row of still pictures 20 to 48 degrees apart strobes. A real disc at
  // speed is a blur. So each frame shows the disc spread over the angle it turned in that frame: SMEAR copies of the art,
  // fanned evenly over that angle, stacked with opacities 1, 1/2, 1/3 ... so that each counts equally. Consecutive frames
  // then join up. The copies are mixed as light, not as screen values, by the two filters the disc drawing carries: each
  // copy through "light", the stack through "screen". A disc that is not turning is one sharp copy.
  //
  // Coming and going: when the holder closes on a disc the disc fades in over FADE seconds. When the holder opens, the disc
  // stays until it has been still for REST seconds and then fades out over FADE. The firmware fires the door plunger about
  // 0.75 s after it switches the spindle off, so the disc is in the window a little after the holder has opened, as a real
  // disc is until the operator lifts it out.
  //
  // The drawing holds every label design, each in a group marked data-d. One is shown; which one is tossed for each time a disc goes in.
  const SMEAR = 24, SPIN_UP = 1.0, SPIN_DOWN = 0.5, REST = 0.5, FADE = 0.25, TAU = 2 * Math.PI;
  const discEl = $('discSpin'), discMix = $('discMix'), discCopies = [];
  let discRot = 0, discShown = false, discSmear = false, discFrac = 0, discStill = 0, discFade = 0, discFadeSet = -1, discFor = null, discArt = [], discNames = [];
  (function () {
    // The disc art is a square of this side, centred on the hub. Its backing (the wrap) is that square cut off at the
    // top of the control panel, so nothing of it lies behind the display panel where the seam between the two could show it.
    const w = G.window, side = w.discR / (G.disc.r / G.disc.view), H = G.top.h + G.ctl.h, pct = function (v) { return (v * 100).toFixed(3) + '%'; };
    const top = Math.max(0, w.hubY - side / 2), cut = top - (w.hubY - side / 2), high = side - cut, ws = $('discWrap').style, ds = discEl.style;
    ws.left = pct((w.hubX - side / 2) / G.ctl.w); ws.top = pct((G.top.h + top) / H); ws.width = pct(side / G.ctl.w); ws.height = pct(high / H);
    ds.top = pct(-cut / high); ds.height = pct(side / high);
    // The filters are named here and not in the style sheet: a url() in a separate style sheet would point into that file.
    discMix.style.filter = 'url(#' + $('dc-screen').id + ')'; ds.filter = 'url(#' + $('dc-light').id + ')';
    for (let k = 1; k < SMEAR; k++) {
      const c = discEl.cloneNode(true), defs = c.querySelector('defs'); c.removeAttribute('id'); c.hidden = true;
      if (defs) defs.remove();                                   // the first copy's gradient, clip, logo and filters serve them all
      c.style.opacity = (1 / (k + 1)).toFixed(5); discMix.appendChild(c); discCopies.push(c);
    }
    discArt = Array.prototype.slice.call(discMix.querySelectorAll('g[data-d]'));
    discArt.forEach(function (g) { const n = g.getAttribute('data-d'); if (discNames.indexOf(n) < 0) discNames.push(n); });
    discToss();
  })();
  function discToss() { const name = discNames[Math.floor(Math.random() * discNames.length)]; discEl.setAttribute('data-design', name);
    for (let k = 0; k < discArt.length; k++) discArt[k].style.display = discArt[k].getAttribute('data-d') === name ? '' : 'none'; }
  function discSmearShow(on) { if (on === discSmear) return; discSmear = on; for (let k = 0; k < discCopies.length; k++) discCopies[k].hidden = !on; }

  let lastT = performance.now();
  function animate(now) {
    const S = P.S, gap = P.running ? Math.max(0, (now - lastT) / 1000) : 0, dt = Math.min(0.05, gap); lastT = now;   // paused: no time passes
    const mode = S ? (S.mode & 0xF0) : null;
    if (mode === 0x00 && prevMode !== 0x00) { surge.v = 0; surge.vv = 0; surge.active = true; surge.peaked = false; }
    prevMode = mode;
    const sv = surgeStep(dt);
    needle(needles[0], sv !== null ? sv : (S ? S.vu.l : 0)); needle(needles[1], sv !== null ? sv : (S ? S.vu.r : 0));
    if (W.disc && W.disc !== discFor) { discFor = W.disc; discToss(); }   // a disc has gone in (the holder is open, so the change is not seen)
    const want = !!(S && S.w.disc && W.doorClosed);
    if (gap > 0) {                                               // paused: nothing moves and nothing fades
      // the firmware switches the spindle on within a twentieth of a second of the holder closing: the run-up waits for the fade-in
      discFrac = (want && S.w.spindle && discFade >= 1) ? Math.min(1, discFrac + gap / SPIN_UP) : (want && S.w.spindle) ? discFrac : Math.max(0, discFrac - gap / SPIN_DOWN);
      const turned = W.v / Math.max(0.02, W.r0 + W.pitch * W.n) * discFrac * Math.min(0.1, gap);
      if (turned > 0) {
        discStill = 0; discRot = (discRot + turned) % TAU; discEl.style.transform = 'rotate(' + discRot.toFixed(4) + 'rad)';
        for (let k = 0; k < discCopies.length; k++) discCopies[k].style.transform = 'rotate(' + (discRot - turned * (k + 1) / SMEAR).toFixed(4) + 'rad)';
      } else discStill += gap;
      discSmearShow(turned > 0);
      if (want) discFade = Math.min(1, discFade + gap / FADE);
      else if (discStill >= REST) discFade = Math.max(0, discFade - gap / FADE);
    }
    const show = want || discFade > 0;
    if (show !== discShown) { discShown = show; discEl.hidden = !show; if (!show) discSmearShow(false); }
    if (discFade !== discFadeSet) { discFadeSet = discFade; discMix.style.opacity = discFade.toFixed(3); }
  }
  return { draw: draw, animate: animate };
}
