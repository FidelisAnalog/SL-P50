// Sound out. The worker sends audio in chunks of whole CD frames; each chunk says its own sample rate and
// frame length. They are queued end to end on an AudioContext at integer sample positions, about 150 ms ahead
// of the audio clock, and once a second the worker is told to run a little faster or slower to keep it there.
// The output runs at the source's rate. When that changes (a disc of files at different rates), a new output is
// opened at the new rate and its queue starts where the old one's ends; the old one plays out and is closed.
function makeAudioOut(P) {
  const TARGET = 0.15;                                  // seconds the queue is kept ahead
  const A = { chunks: 0, audible: 0, underruns: 0, lead: 0, rate: 1, ctxRate: 0, switches: 0, keep: null };   // keep: set to [] to record what is queued (tests)
  let ctx = null, gain = null, primed = false, leadAcc = 0, leadN = 0;
  let qRate = 0, nextS = 0;                             // the queue's sample rate, and its end as a sample count on the audio clock
  let joinAt = null, held = [], noOutputAt = 0;         // joinAt: when (performance.now) a newly opened output should start; held: chunks waiting for it
  const live = [];                                      // sources queued and not yet played out

  function open(rate) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    let c = null; try { c = rate ? new AC({ sampleRate: rate }) : new AC(); } catch (e) { c = null; }
    if (!c) return null;
    const g = c.createGain(); g.gain.value = 1; g.connect(c.destination); if (c.state === 'suspended') c.resume();
    return { ctx: c, gain: g };
  }
  function ensure() {                                   // called on the first press or key inside the player
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const o = open(P.S && P.S.audio.rate) || open(0); if (!o) return;   // at the source's rate where the browser allows, so nothing is resampled
    ctx = o.ctx; gain = o.gain; A.ctxRate = ctx.sampleRate;
    P.send({ type: 'sound', on: true });
  }
  function switchTo(rate) {
    const o = open(rate); if (!o) { noOutputAt = rate; return; }        // this browser has no output at that rate: stay, and let it resample
    joinAt = performance.now() + (primed ? Math.max(0, nextS / qRate - ctx.currentTime) : TARGET) * 1000;
    const old = ctx; setTimeout(function () { old.close(); }, 2000);    // it still has its queue to play out
    ctx = o.ctx; gain = o.gain; A.ctxRate = ctx.sampleRate; A.switches++;
  }
  function onAudio(m) {
    if (!ctx) return;
    if (m.rate !== ctx.sampleRate && m.rate !== noOutputAt) switchTo(m.rate);
    if (ctx.state !== 'running') { if (joinAt !== null && held.length < 40) held.push(m); return; }
    if (held.length) { const h = held; held = []; h.forEach(queue); }
    queue(m);
  }
  function queue(m) {
    const now = ctx.currentTime, total = m.n * m.len;
    let when = nextS / m.rate;
    if (joinAt !== null) {                              // first chunk on a newly opened output: start where the old queue ends
      qRate = m.rate; nextS = Math.round((now + Math.max(0.02, (joinAt - performance.now()) / 1000)) * qRate); when = nextS / qRate; joinAt = null; primed = true;
    } else if (m.rate !== qRate || when < now + 0.02 || when > now + 1) {   // first chunk or a gap: start a new run
      if (primed) A.underruns++;
      qRate = m.rate; nextS = Math.round((now + TARGET) * qRate); when = nextS / qRate; primed = true;
    }
    if (m.l) {
      const buf = ctx.createBuffer(2, total, m.rate); buf.getChannelData(0).set(m.l); buf.getChannelData(1).set(m.r);
      const src = ctx.createBufferSource(); src.buffer = buf; src.connect(gain); src.start(when);
      live.push(src); src.onended = function () { const i = live.indexOf(src); if (i >= 0) live.splice(i, 1); };
      A.audible++; if (A.keep) A.keep.push({ at: nextS, rate: m.rate, len: m.len, n: m.n, l: m.l, r: m.r, perf: performance.now() + (when - now) * 1000 });
    }
    nextS += total; A.chunks++; leadAcc += nextS / qRate - now; leadN++;
  }
  setInterval(function () {
    if (!leadN) { primed = false; return; }
    A.lead = leadAcc / leadN; leadAcc = 0; leadN = 0;
    A.rate = Math.max(0.99, Math.min(1.01, 1 + (TARGET - A.lead) * 0.1)); P.send({ type: 'trim', v: A.rate });
  }, 1000);
  P.root.addEventListener('pointerdown', ensure, true); P.root.addEventListener('keydown', ensure, true);
  // The page is going away (a refresh, a closed tab, a link followed). What is queued would otherwise be left in the
  // browser's output: Safari plays it when the next page opens its own output. So stop it and close the output here.
  // If the browser later brings this page back as it was, the next press inside the player opens a new output.
  function shut() {
    if (!ctx) return;
    live.splice(0).forEach(function (s) { try { s.onended = null; s.stop(); s.disconnect(); } catch (e) {} });
    try { gain.gain.value = 0; gain.disconnect(); ctx.close(); } catch (e) {}
    ctx = null; gain = null; primed = false; joinAt = null; held = []; A.ctxRate = 0;
  }
  window.addEventListener('pagehide', shut);

  return {
    A: A, onAudio: onAudio,
    restart: function () { primed = false; },           // the next chunk starts a new run without counting a gap
    started: function () { return !!ctx; }, running: function () { return !!ctx && ctx.state === 'running'; }
  };
}
