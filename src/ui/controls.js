// The controls on the two panels: keys, jog dial, fader, monitor level, speaker and fader-start switches.
// Every position comes from the geometry the panel generators exported (P.geo); none is restated here.
function makeControls(P) {
  const $ = P.$, G = P.geo, send = P.send, ON = 'slp-on';
  const topSvg = $('tp'), ctlSvg = $('cp');
  // pointer position in a panel's own coordinates
  function at(svg, box, e) { const r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * box.w, y: (e.clientY - r.top) / r.height * box.h }; }
  function capture(el, e) { try { el.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ } }
  function isPress(e) { return e.key === ' ' || e.key === 'Enter'; }

  // ---- keys: every element with a scan code. Held while pressed; released when the pointer lifts or leaves.
  P.root.querySelectorAll('[data-code]').forEach(function (b) {
    const code = parseInt(b.dataset.code, 16); let held = false;
    const down = function () { if (held) return; held = true; send({ type: 'keyDown', code: code }); b.classList.add('slp-down'); };
    const up = function () { if (!held) return; held = false; send({ type: 'keyUp', code: code }); b.classList.remove('slp-down'); };
    b.addEventListener('pointerdown', function (e) { e.preventDefault(); down(); });
    b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up);
    b.addEventListener('keydown', function (e) { if (isPress(e)) { e.preventDefault(); if (!e.repeat) down(); } });
    b.addEventListener('keyup', function (e) { if (isPress(e)) up(); });
    b.addEventListener('blur', up);
  });

  // ---- search dial: drag round the centre to turn, wheel to nudge. One dial step per JOG_STEP of rotation.
  (function () {
    const JOG_STEP = 12 * Math.PI / 180;
    const disc = $('jogDisc'), finger = $('jogFinger'), c = G.jog;
    let rot = 0, dragging = false, last = 0, acc = 0;
    function angle(e) { const p = at(ctlSvg, G.ctl, e); return Math.atan2(p.y - c.cy, p.x - c.cx); }
    function place() { finger.setAttribute('transform', 'rotate(' + (rot * 180 / Math.PI).toFixed(1) + ' ' + c.cx + ' ' + c.cy + ')'); }
    disc.addEventListener('pointerdown', function (e) { e.preventDefault(); dragging = true; last = angle(e); capture(disc, e); });
    disc.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      const a = angle(e); let d = a - last; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
      acc += d; rot += d; last = a; place();
      while (acc >= JOG_STEP) { acc -= JOG_STEP; send({ type: 'dial', steps: 1 }); }
      while (acc <= -JOG_STEP) { acc += JOG_STEP; send({ type: 'dial', steps: -1 }); }
    });
    const end = function () { dragging = false; }; disc.addEventListener('pointerup', end); disc.addEventListener('pointercancel', end);
    disc.addEventListener('wheel', function (e) { e.preventDefault(); const s = e.deltaY < 0 ? 1 : -1; send({ type: 'dial', steps: s }); rot += s * JOG_STEP; place(); }, { passive: false });
  })();

  // ---- fader: the knob's centre line reads the printed scale. Position -> dB by the marks -> gain on the line output.
  const fader = (function () {
    const F = G.fader, yTop = F.scale[0][1], yBot = F.infY;
    const OFF_DB = -120;                               // what the infinity mark stands for when interpolating below the 50 mark
    const marks = F.scale.concat([[OFF_DB, yBot]]);
    const knob = $('faderKnob'); let y = 0;
    function dbAt(py) { for (let i = 0; i < marks.length - 1; i++) { const a = marks[i], b = marks[i + 1]; if (py >= a[1] && py <= b[1]) return a[0] + (b[0] - a[0]) * (py - a[1]) / (b[1] - a[1]); } return OFF_DB; }
    function set(py) {
      y = Math.max(yTop, Math.min(yBot, py));
      const db = dbAt(y);
      send({ type: 'fader', v: db <= OFF_DB + 1 ? 0 : Math.pow(10, db / 20) });
      send({ type: 'sw', name: 'faderUp', on: y < yBot });   // the fader's contacts: down only right at the infinity mark, up anywhere above it
      knob.setAttribute('transform', 'translate(0 ' + (y - F.restY).toFixed(1) + ')');
    }
    let drag = false, grab = 0;                        // grab: where on the knob it was taken, so it does not jump
    knob.addEventListener('pointerdown', function (e) { e.preventDefault(); drag = true; capture(knob, e); grab = at(ctlSvg, G.ctl, e).y - y; });
    knob.addEventListener('pointermove', function (e) { if (drag) set(at(ctlSvg, G.ctl, e).y - grab); });
    const end = function () { drag = false; }; knob.addEventListener('pointerup', end); knob.addEventListener('pointercancel', end);
    const zero = F.scale.filter(function (m) { return m[0] === 0; })[0][1];
    return { set: set, y: function () { return y; }, db: function () { return dbAt(y); }, zeroY: zero };
  })();

  // ---- monitor level: turn the knob. 0..100 over MON_SWEEP degrees either side of straight up.
  // A volume control that only turns down: fully clockwise is 0 dB (the level on-line play has with the fader on its 0 mark),
  // each step back is the same number of decibels, MON_RANGE_DB in all, and fully anticlockwise is off.
  const monitor = (function () {
    const MON_SWEEP = 135, MON_RANGE_DB = 60, K = G.monKnob;
    const knob = $('monKnob'), pointer = $('monKnobPointer'); let v = 0;
    function set(nv) {
      v = Math.max(0, Math.min(100, nv)); send({ type: 'mon', v: v <= 0 ? 0 : Math.pow(10, (v - 100) / 100 * MON_RANGE_DB / 20) });
      const a = (-MON_SWEEP + 2 * MON_SWEEP * v / 100) * Math.PI / 180;
      pointer.setAttribute('x2', (K.cx + K.pointer * Math.sin(a)).toFixed(1)); pointer.setAttribute('y2', (K.cy - K.pointer * Math.cos(a)).toFixed(1));
    }
    function valueAt(e) { const p = at(topSvg, G.top, e), a = Math.atan2(p.x - K.cx, -(p.y - K.cy)) * 180 / Math.PI; return (a + MON_SWEEP) / (2 * MON_SWEEP) * 100; }
    let drag = false;
    knob.addEventListener('pointerdown', function (e) { e.preventDefault(); drag = true; capture(knob, e); set(valueAt(e)); });
    knob.addEventListener('pointermove', function (e) { if (drag) set(valueAt(e)); });
    const end = function () { drag = false; }; knob.addEventListener('pointerup', end); knob.addEventListener('pointercancel', end);
    return { set: set, value: function () { return v; } };
  })();

  // ---- push-on, push-off switches
  function toggle(btn, apply) {
    let on = false;
    function set(v) { on = !!v; btn.classList.toggle(ON, on); btn.setAttribute('aria-pressed', on ? 'true' : 'false'); apply(on); }
    btn.addEventListener('click', function () { set(!on); });
    btn.addEventListener('keydown', function (e) { if (isPress(e)) { e.preventDefault(); if (!e.repeat) set(!on); } });
    return { set: set, on: function () { return on; } };
  }
  const speaker = toggle($('spkBtn'), function (on) { send({ type: 'speaker', on: on }); });
  const faderStart = toggle($('fstartBtn'), function (on) { send({ type: 'sw', name: 'faderStart', on: on }); });   // its lamp is the firmware's to light

  // ---- as the player is found: speaker on, fader start off, monitor level fully up (0 dB), fader on its 0 mark.
  // Called once the worker has its machine, since each setting is also sent to it.
  function sync() { speaker.set(true); faderStart.set(false); monitor.set(100); fader.set(fader.zeroY); }
  return { fader: fader, monitor: monitor, speaker: speaker, faderStart: faderStart, sync: sync };
}
