// SLP50P.mount(element): puts the player into the element and starts it.
// The page holds no machine state. The machine runs in a Worker made from the engine source carried in SLP_DATA;
// the page draws from the snapshots the worker posts about 30 times a second and sends commands back.
// Everything is looked up inside the mount, by ids that start with "slp-". One player per page.
function mount(root) {
  if (!root) throw new Error('SLP50P.mount: no element given');
  if (mounted) throw new Error('SLP50P.mount: the player is already on this page');
  root.classList.add('slp50p');
  root.innerHTML = SLP_DATA.template;                   // built from src/player.html and the generated panels; no user text in it
  const byId = new Map(); root.querySelectorAll('[id]').forEach(function (e) { byId.set(e.id, e); });
  const $ = function (name) { const e = byId.get('slp-' + name); if (!e) throw new Error('SLP50P: no element slp-' + name); return e; };

  const romDef = Uint8Array.from(atob(SLP_DATA.rom), function (c) { return c.charCodeAt(0); });
  const workerUrl = URL.createObjectURL(new Blob([SLP_DATA.worker], { type: 'text/javascript' }));
  const worker = new Worker(workerUrl);
  const P = {
    root: root, $: $, geo: SLP_DATA.geo, romDef: romDef, send: function (m) { worker.postMessage(m); },
    spawn: function () { return new Worker(workerUrl); },   // a second machine, for the self-test
    S: null,                                            // latest snapshot
    running: true,
    mem: new Uint8Array(0x10000),                       // the page's copy of the machine's RAM (8000-87FF is kept current)
    M: { CLOCK: 4000000, log: [], breakpoints: {} },
    // the world behind the ports, as last reported
    W: { fl: { digits: ['', '', '', '', '', ''], trackBars: {}, actual: 0, start: 0, search: false, msgs: [] }, disc: null, n: -1000, lastQ: null,
      doorClosed: true, autoSE: 1, leadInTracks: 1250, innerSwitch: -1100, r0: 0.025, pitch: 1.6e-6, v: 1.25 }
  };
  const W = P.W, M = P.M;
  const audio = makeAudioOut(P), controls = makeControls(P), display = makeDisplay(P), bench = makeBench(P, audio, makeDiscSource());

  let fresh = false;                                    // a snapshot has arrived since the last draw
  worker.onmessage = function (ev) {
    const m = ev.data;
    if (m.type === 'audio') { audio.onAudio(m); return; }
    if (m.type !== 'snap') return;
    P.S = m; P.running = m.run; P.mem.set(m.ram, 0x8000); fresh = true;
    W.fl.digits = m.fl.digits; W.fl.trackBars = m.fl.trackBars; W.fl.actual = m.fl.actual; W.fl.start = m.fl.start; W.fl.search = m.fl.search;
    W.n = m.w.n; W.lastQ = m.w.lastQ; W.doorClosed = m.w.doorClosed; W.autoSE = m.w.autoSE;
    if (m.disc !== undefined) { W.disc = m.disc; W.leadInTracks = m.geo.leadInTracks; W.innerSwitch = m.geo.innerSwitch; W.r0 = m.geo.r0; W.pitch = m.geo.pitch; W.v = m.geo.v; }
    for (let i = 0; i < m.log.length; i++) { if (m.log[i].kind === 'reset') { M.log.length = 0; W.fl.msgs.length = 0; } M.log.push(m.log[i]); }
    if (M.log.length > 2000) M.log.splice(0, 500);
    for (let i = 0; i < m.flm.length; i++) W.fl.msgs.push(m.flm[i]);
    if (W.fl.msgs.length > 400) W.fl.msgs.splice(0, 100);
  };
  worker.onerror = function (e) { const t = $('sTrap'); t.hidden = false; t.className = 'slp-notice slp-trap'; t.textContent = 'player error: ' + (e.message || e); };

  const first = bench.presetDisc(0);
  P.send({ type: 'init', rom: romDef.slice().buffer, disc: first });
  controls.sync(); bench.sync();                        // the worker starts with its own defaults: send it the panel's and the bench's

  (function frame(now) {
    if (fresh) { fresh = false; display.draw(P.S); bench.draw(P.S); }
    display.animate(now === undefined ? performance.now() : now);
    requestAnimationFrame(frame);
  })();

  mounted = { root: root, P: P, audio: audio.A, controls: controls, snap: function () { return P.S; }, send: P.send, pickImage: bench.pickImage, image: bench.image };
  return mounted;
}
let mounted = null;
window.SLP50P = { mount: mount, get player() { return mounted; } };
