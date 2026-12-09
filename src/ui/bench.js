// The bench under the player: run control, discs and images, ROM sockets, lamps, fault injection,
// and the firmware views. Text that comes from the user's files goes in with textContent, never as markup.
function makeBench(P, audio, source) {
  const $ = P.$, send = P.send, W = P.W, M = P.M, mem = P.mem, ON = 'slp-on';
  const hx = function (x, n) { return x.toString(16).toUpperCase().padStart(n || 2, '0'); };
  const el = function (tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const lamp = function (name, on) { $(name).classList.toggle(ON, !!on); };

  const MODES = { 0x00: 'power-on', 0x10: 'holder open', 0x20: 'disc read-in', 0x30: 'stop', 0x40: 'standby', 0x50: 'search slow', 0x60: 'search fast', 0x70: 'monitor play', 0x80: 'on line play', 0x90: 'no disc' };
  const TASKS = [[0x8380, 'Subcode reader'], [0x8680, 'Tick'], [0x8400, 'Limit supervisor'], [0x8480, 'Mechanism'], [0x8500, 'Display'], [0x8580, 'Panel'], [0x8600, 'Mode controller']];
  const TSTATE = { 0: 'not running', 1: 'asleep', 2: 'running', 4: 'ready to start', 5: 'woken', 7: 'interrupted' };
  const SYMS = SLP_DATA.syms, symAddrs = Object.keys(SYMS).map(function (k) { return parseInt(k, 16); }).sort(function (a, b) { return a - b; });
  function where(pc) { let lo = 0, hi = symAddrs.length - 1, r = -1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (symAddrs[mid] <= pc) { r = mid; lo = mid + 1; } else hi = mid - 1; } if (r < 0) return ''; const a = symAddrs[r]; return SYMS[hx(a, 4)] + (pc > a ? '+' + (pc - a).toString(16).toUpperCase() : ''); }

  // ---------------------------------------------------------------- run control
  $('bPower').onclick = function () { send({ type: 'power' }); };
  $('bRun').onclick = function () { send({ type: 'run', on: !P.running }); };
  $('speed').onchange = function () { audio.restart(); send({ type: 'speed', v: +$('speed').value }); };
  $('listen').onchange = function () { send({ type: 'listen', v: $('listen').value }); };
  // Meters: "1980s" is the service manual's calibration. "2000s" backs the meters off for discs mastered loud, which
  // otherwise sit against the end stop. "Auto" picks one of the two for each track from its average level (worker.js),
  // and the control shows which is in use. Not a control on the player.
  $('vuMode').onchange = function () { send({ type: 'vuMode', v: $('vuMode').value }); };

  // ---------------------------------------------------------------- discs
  const PRESETS = [
    ['Test disc: 5 tracks, 18 minutes (track 3 has pre-emphasis)', [{ len: 15000 }, { len: 13500 }, { len: 18000, pre: true }, { len: 11250 }, { len: 22500 }]],
    ['12 tracks, 46 minutes', Array.from({ length: 12 }, function (_, i) { return { len: 75 * (180 + ((i * 37) % 90)) }; })],
    ['1 track, 60 minutes', [{ len: 75 * 3600 }]],
    ['20 short tracks of 45 seconds', Array.from({ length: 20 }, function () { return { len: 75 * 45 }; })],
    ['Long disc: 9 tracks, 74 minutes', Array.from({ length: 9 }, function (_, i) { return { len: 75 * (480 + ((i * 53) % 60)) }; })],
    ['Audio and a data track (track 2 is data)', [{ len: 13500 }, { len: 9000, data: true }, { len: 13500 }]],
    ['Custom', null]
  ];
  const CUSTOM = PRESETS.length - 1;
  const group = function (label) { const g = el('optgroup'); g.label = label; return $('preset').appendChild(g); };
  const presetGroup = group('Preset discs (no sound)');
  PRESETS.forEach(function (p, i) { const o = el('option', '', p[0]); o.value = i; presetGroup.appendChild(o); });
  const imgOpt = el('option', '', 'none chosen'); imgOpt.value = 'img'; imgOpt.disabled = true; group('Disc image').appendChild(imgOpt);
  // the custom box is only on show while "Custom" is the disc chosen
  function showCustom() { const on = $('preset').value === String(CUSTOM); $('customLbl').hidden = !on; $('customBox').hidden = !on; }
  $('preset').onchange = showCustom; showCustom();
  let image = null;
  function customDisc() {
    const out = [];
    $('custom').value.split(',').forEach(function (s) { const m = /(\d+):(\d+)/.exec(s); if (!m) return; out.push({ len: 75 * (parseInt(m[1], 10) * 60 + parseInt(m[2], 10)), pre: /pre/i.test(s), data: /data/i.test(s) }); });
    return out.length ? out : PRESETS[0][1];
  }
  function chosenDisc() {
    const v = parseFloat($('fVel').value) || 1.25;
    if ($('preset').value === 'img' && image) return { tracks: image.tracks, v: v, name: image.name, segs: image.segs, audio: image.audio, files: image.files };
    const p = PRESETS[+$('preset').value] || PRESETS[0]; return { tracks: p[1] || customDisc(), v: v, name: p[0] };
  }
  $('bLoad').onclick = function () { if (!W.doorClosed) send({ type: 'load', disc: chosenDisc() }); };
  $('bEmpty').onclick = function () { if (!W.doorClosed) send({ type: 'load', disc: null }); };
  const mmss = function (f) { return Math.floor(f / 4500) + ':' + String(Math.floor(f / 75) % 60).padStart(2, '0'); };
  // ---- the files chosen: a cue sheet with its files, a lone .iso, or loose sound files (see disc-source.js)
  function summary() {
    const na = image.tracks.filter(function (t) { return !t.data; }).length, nd = image.tracks.length - na;
    let s = image.name + ': ' + image.tracks.length + ' track' + (image.tracks.length > 1 ? 's' : '') + (nd ? ' (' + nd + ' data)' : '') + ', ' + mmss(image.frames) + (image.sound ? '' : ', no audio') + '.';
    if (image.kind === 'files') { const kinds = image.items.map(function (x) { return x.what + ', ' + x.how; }).filter(function (x, i, a) { return a.indexOf(x) === i; }); s += ' ' + kinds.join('; ') + '.'; }
    if (image.notes.length) s += ' ' + image.notes.join('; ') + '.';
    if (image.skipped.length) s += ' Skipped: ' + image.skipped.join(', ') + '.';
    if (image.left && image.left.length) s += ' Left off, no room within ' + mmss(SLP_IMAGE.LIMITS.frames) + ': ' + image.left.join(', ') + '.';
    return s;
  }
  let picking = 0;
  async function pickImage(list) {
    const stat = $('imgStat'), mine = ++picking; if (!list.length) return;
    try {
      const img = await source.choose(list, function (text) { if (mine === picking) { stat.className = 'slp-note'; stat.textContent = text; } });
      if (mine !== picking) return;                     // another selection was made while this one was being read
      image = img; imgOpt.textContent = image.name; imgOpt.disabled = false; $('preset').value = 'img'; showCustom();
      stat.className = 'slp-note'; stat.textContent = summary();
    } catch (e) { if (mine === picking) { stat.className = 'slp-note slp-err'; stat.textContent = 'Not loaded: ' + (e.message || e) + '.' + (image ? ' Still chosen: ' + image.name + '.' : ''); } }
    orderShow();
  }
  $('bImg').onclick = function () { $('imgFiles').value = ''; $('imgFiles').click(); };
  $('imgFiles').onchange = function () { pickImage($('imgFiles').files); };

  // ---- track order: for a disc of loose files, the list of tracks with a way to move each up or down
  let orderOpen = false;
  function orderShow() {
    const loose = !!image && image.kind === 'files', list = $('orderList');
    $('orderLbl').hidden = $('orderBox').hidden = !loose; if (!loose) return;
    $('orderToggle').textContent = orderOpen ? 'Hide tracks' : 'Show tracks'; $('orderToggle').setAttribute('aria-expanded', orderOpen ? 'true' : 'false');
    $('orderReset').hidden = list.hidden = !orderOpen; if (!orderOpen) return;
    list.textContent = '';
    const head = list.insertRow(); ['', 'File', 'Length', 'Holds', 'Taken in', 'Move'].forEach(function (h) { head.appendChild(el('th', '', h)); });
    image.items.forEach(function (x, k) {
      const tr = list.insertRow(), cell = function (text, cls) { const c = tr.insertCell(); c.textContent = text; if (cls) c.className = cls; return c; };
      cell(String(k + 1), 'slp-mono'); cell(x.name); cell(mmss(image.tracks[k].len), 'slp-mono'); cell(x.what); cell(x.how);
      const mv = tr.insertCell(); mv.className = 'slp-nowrap';
      [[-1, '\u25B2', 'up'], [1, '\u25BC', 'down']].forEach(function (d) {
        const btn = mv.appendChild(el('button', 'slp-btn slp-mini', d[1])); btn.type = 'button'; btn.setAttribute('aria-label', 'Move track ' + (k + 1) + ' ' + d[2]);
        btn.disabled = k + d[0] < 0 || k + d[0] >= image.items.length; btn.onclick = function () { reorder(function () { source.move(image, k, d[0]); }); };
      });
    });
  }
  // a new order renumbers the tracks; it reaches the player the next time the holder is closed with this disc
  function reorder(change) { try { change(); $('imgStat').className = 'slp-note'; $('imgStat').textContent = summary(); } catch (e) { $('imgStat').className = 'slp-note slp-err'; $('imgStat').textContent = (e.message || e) + '.'; } orderShow(); }
  $('orderToggle').onclick = function () { orderOpen = !orderOpen; orderShow(); };
  $('orderReset').onclick = function () { reorder(function () { source.nameOrder(image); }); };
  orderShow();

  // ---------------------------------------------------------------- ROM sockets
  const romDef = P.romDef, romCur = new Uint8Array(romDef), BUILT_IN = ['built-in (0_1.BIN)', 'built-in (1_1.BIN)'], romName = BUILT_IN.slice();
  let romSlot = 0;
  function romShow(msg) {
    for (let s = 0; s < 2; s++) {
      let diff = 0; for (let i = 0; i < 0x2000; i++) if (romCur[s * 0x2000 + i] !== romDef[s * 0x2000 + i]) diff++;
      const e = $('rom' + s + 'n'); e.className = ''; e.textContent = romName[s] + (romName[s] === BUILT_IN[s] ? '' : (diff ? ', differs from the built-in image in ' + diff + ' bytes' : ', identical to the built-in image'));
    }
    if (msg) { const e = $('rom' + msg[0] + 'n'); e.className = 'slp-err'; e.textContent = msg[1] + ' Still loaded: ' + e.textContent; }
  }
  function romSet(slot, bytes, name) { romCur.set(bytes, slot * 0x2000); romName[slot] = name; send({ type: 'rom', slot: slot, bytes: bytes.slice().buffer }); M.log.length = 0; W.fl.msgs.length = 0; romShow(); }
  P.root.querySelectorAll('[data-romload]').forEach(function (b) { b.onclick = function () { romSlot = +b.dataset.romload; $('romFile').value = ''; $('romFile').click(); }; });
  P.root.querySelectorAll('[data-romdef]').forEach(function (b) { b.onclick = function () { const s = +b.dataset.romdef; romSet(s, romDef.slice(s * 0x2000, (s + 1) * 0x2000), BUILT_IN[s]); }; });
  $('romFile').onchange = async function () { const f = $('romFile').files[0]; if (!f) return; if (f.size !== 8192) { romShow([romSlot, '"' + f.name + '" is ' + f.size + ' bytes, not 8192; not loaded.']); return; } romSet(romSlot, new Uint8Array(await f.arrayBuffer()), f.name); };
  romShow();

  // ---------------------------------------------------------------- switches and bench settings
  P.root.querySelectorAll('[data-sw]').forEach(function (c) { c.onchange = function () { send({ type: 'sw', name: c.dataset.sw, on: c.checked }); }; });
  const param = function (n, v) { send({ type: 'param', name: n, value: v }); };
  $('aseOn').onchange = function () { param('autoSEon', $('aseOn').checked); };
  $('aseSil').onchange = function () { param('silenceFrames', +$('aseSil').value || 0); };
  $('aseDb').onchange = function () { param('seThreshold', Math.max(1, Math.round(32768 * Math.pow(10, Math.min(0, +$('aseDb').value || -50) / 20)))); };
  $('bAse').onclick = function () { send({ type: 'pulseSE' }); };
  $('fErr').onchange = function () { param('frameErrRate', Math.max(0, Math.min(100, +$('fErr').value || 0)) / 100); };
  $('fKick').onchange = function () { param('kickGlitch', +$('fKick').value || 0); };
  $('fTrav').onchange = function () { param('traverseRate', +$('fTrav').value || 6000); };
  $('fSpin').onchange = function () { param('spinUp', +$('fSpin').value || 0); };

  // ---------------------------------------------------------------- pickup position strip
  const pk = $('pick').getContext('2d');
  function drawPick() {
    const c = pk, w = 900, h = 120, d = W.disc; c.clearRect(0, 0, w, h);
    const n0 = -W.leadInTracks - 200, n1 = (d ? d.outerSwitch : 21000) + 200, X = function (n) { return 10 + (n - n0) / (n1 - n0) * (w - 20); };
    c.textBaseline = 'middle'; c.textAlign = 'left';
    c.fillStyle = '#2b3036'; c.fillRect(10, 34, w - 20, 44);
    if (d) {
      c.fillStyle = '#4a4f57'; c.fillRect(X(-W.leadInTracks), 34, X(0) - X(-W.leadInTracks), 44);
      const tk = function (fr) { return (-W.r0 + Math.sqrt(W.r0 * W.r0 + W.pitch * W.v * (Math.max(0, fr) / 75) / Math.PI)) / W.pitch; };
      d.tracks.forEach(function (t, i) { const a = X(tk(t.start - t.pregap)), b = X(tk(t.start + t.len)); c.fillStyle = t.data ? '#7a5a1e' : (i % 2 ? '#2f5f8f' : '#3f7fbf'); c.fillRect(a, 34, b - a, 44); c.fillStyle = '#e6e8ea'; c.font = '20px sans-serif'; if (b - a > 24) c.fillText(String(t.no), a + 5, 57); });
      c.fillStyle = '#5c3b3b'; c.fillRect(X(tk(d.leadOut)), 34, X(d.nEnd) - X(tk(d.leadOut)), 44);
    }
    c.fillStyle = '#ffcc00'; c.fillRect(X(W.innerSwitch) - 1, 24, 3, 64); if (d) c.fillRect(X(d.outerSwitch) - 1, 24, 3, 64);
    const x = X(W.n); c.fillStyle = '#ff3b30'; c.beginPath(); c.moveTo(x, 34); c.lineTo(x - 10, 8); c.lineTo(x + 10, 8); c.fill(); c.fillRect(x - 1, 34, 3, 44);
    c.fillStyle = '#9aa3ad'; c.font = '19px sans-serif'; c.fillText('lead-in', X(-W.leadInTracks), 104); if (d) { c.textAlign = 'right'; c.fillText('lead-out', X(d.nEnd), 104); }
  }

  // ---------------------------------------------------------------- label / value grids
  function grid(host, labels) {
    const cells = {}; labels.forEach(function (l) { host.appendChild(el('div', '', l)); cells[l] = host.appendChild(el('div')); });
    const set = function (l, text) { if (cells[l].textContent !== text) cells[l].textContent = text; };
    set.cell = function (l) { return cells[l]; };
    return set;
  }
  const mech = grid($('mech'), ['Disc', 'Pickup', 'Subcode now', 'Counts', 'Port B6 / FA', 'Sound']);
  const fw = grid($('fw'), ['Uptime', 'Processor', 'Mode / command', 'Tasks', 'Current position 8137', 'Working location 813F', 'Start location 8154', 'Saved position 8189',
    'Flags 8180 mechanism', 'Flags 8185 errors', 'Contents in RAM', 'Display bytes 8536']);
  // Text for a box that is redrawn on every update (the log, the display messages, the RAM dump). It is written only when
  // it has changed, and then into the text node already there. Giving such a box a new text node on every update, about
  // 30 times a second, made Safari fight the page's own scrolling while that tab was showing.
  function put(el, text) {
    const n = el.firstChild;
    if (n && n.nodeType === 3 && !n.nextSibling) { if (n.nodeValue !== text) n.nodeValue = text; } else el.textContent = text;
  }
  // tasks: one fixed cell each, name then state, so a state changing length moves nothing. The task the scheduler is in is marked.
  const taskCells = (function () {
    const host = fw.cell('Tasks'); host.className = 'slp-tasks';
    return TASKS.map(function (t) { const c = host.appendChild(el('span', 'slp-task')); c.appendChild(el('span', '', t[1])); return { el: c, state: c.appendChild(el('span')), addr: t[0], last: null, cur: null }; });
  })();
  function rec(a, n) { let s = ''; for (let i = 0; i < n; i++) s += hx(mem[a + i]) + (i < n - 1 ? ' ' : ''); return s; }
  function pos8(a) { const m = mem; return 'track ' + hx(m[a]) + ' index ' + hx(m[a + 1]) + ' track time ' + hx(m[a + 2]) + ':' + hx(m[a + 3]) + ':' + hx(m[a + 4]) + ' disc time ' + hx(m[a + 5]) + ':' + hx(m[a + 6]) + ':' + hx(m[a + 7]); }
  function bits(v) { let s = ''; for (let i = 7; i >= 0; i--) s += (v >> i) & 1; return s; }

  // ---------------------------------------------------------------- tabs
  let tab = 'fw';
  const tabButtons = Array.prototype.slice.call($('tabs').querySelectorAll('[data-tab]'));
  tabButtons.forEach(function (b) {
    b.onclick = function () {
      tab = b.dataset.tab;
      tabButtons.forEach(function (x) { x.classList.toggle(ON, x === b); $('p-' + x.dataset.tab).classList.toggle(ON, x === b); });
      if (P.S) panes(P.S);
    };
  });
  function panes(S) {
    const m = mem, md = S.mode;
    if (tab === 'fw') {
      fw('Uptime', S.t.toFixed(2) + ' s');
      fw('Processor', 'PC ' + hx(S.pc, 4) + ' ' + where(S.pc) + ' SP ' + hx(S.sp, 4) + ' interrupts ' + (S.iff ? 'on' : 'off') + ' ' + S.stats.irqs + ' taken');
      fw('Mode / command', hx(md) + ' ' + (MODES[md & 0xF0] || '') + ' / ' + hx(m[0x8136]) + ' queue ' + rec(0x8168, 10));
      taskCells.forEach(function (t) {
        const cur = S.iy === t.addr, st = (TSTATE[m[t.addr]] || hx(m[t.addr])) + (cur ? ' *' : '');
        if (st !== t.last) { t.last = st; t.state.textContent = st; }
        if (cur !== t.cur) { t.cur = cur; t.el.classList.toggle(ON, cur); }
      });
      fw('Current position 8137', pos8(0x8137)); fw('Working location 813F', pos8(0x813F));
      fw('Start location 8154', 'track ' + hx(m[0x8154]) + ' index ' + hx(m[0x8155]) + ' ' + hx(m[0x8156]) + ':' + hx(m[0x8157]) + ':' + hx(m[0x8158]) + ' dial total 8159 = ' + hx(m[0x8159]));
      fw('Saved position 8189', pos8(0x8189));
      fw('Flags 8180 mechanism', bits(m[0x8180]) + ' 8181 inputs ' + bits(m[0x8181]) + ' 8183 fields ' + bits(m[0x8183]) + ' 8184 cursor ' + bits(m[0x8184]));
      fw('Flags 8185 errors', bits(m[0x8185]) + ' 8186 panel ' + bits(m[0x8186]) + ' 8187 controller ' + bits(m[0x8187]) + ' 8188 switches ' + bits(m[0x8188]) + ' 8167 display ' + hx(m[0x8167]));
      let toc = ''; for (let i = 0; i < 100 && m[0x8000 + i] !== 0xFF; i++) toc += (i + 1) + '=' + hx(m[0x8000 + i]) + ':' + hx(m[0x8064 + i]) + ':' + hx(m[0x80C8 + i]) + ' ';
      fw('Contents in RAM', 'first ' + hx(m[0x812C]) + ' last ' + hx(m[0x812F]) + ' lead-out ' + hx(m[0x8132]) + ':' + hx(m[0x8133]) + ':' + hx(m[0x8134]) + '\n' + (toc || 'empty'));
      fw('Display bytes 8536', rec(0x8536, 11));
    } else if (tab === 'log') { put($('log'), M.log.slice(-200).map(function (e) { return (e.t / M.CLOCK).toFixed(3).padStart(9) + ' s  ' + e.kind.padEnd(6) + e.text; }).reverse().join('\n')); }
    else if (tab === 'fl') { put($('flmsg'), W.fl.msgs.slice(-120).map(function (e) { return (e.t / M.CLOCK).toFixed(3).padStart(9) + ' s  ' + e.hex; }).reverse().join('\n')); }
    else if (tab === 'mem') { let a = parseInt($('memAt').value, 16); if (isNaN(a)) a = 0x8000; a = Math.max(0x8000, Math.min(0x8700, a & 0xFFF0)); let s = ''; for (let r = 0; r < 16; r++) { s += hx(a + r * 16, 4) + '  '; for (let i = 0; i < 16; i++) s += hx(mem[a + r * 16 + i]) + ' '; s += '\n'; } put($('mem'), s); }
  }

  // ---------------------------------------------------------------- breakpoints
  symAddrs.forEach(function (a) { const o = el('option', '', hx(a, 4) + ' ' + SYMS[hx(a, 4)]); o.value = hx(a, 4); $('bpSym').appendChild(o); });
  function bpShow() { const k = Object.keys(M.breakpoints); $('bpList').textContent = k.length ? k.map(function (a) { return hx(+a, 4) + ' ' + where(+a); }).join('\n') : 'none set'; send({ type: 'bp', list: k.map(Number) }); }
  $('bpAdd').onclick = function () { const v = $('bpAt').value.trim() || $('bpSym').value, a = parseInt(v, 16); if (!isNaN(a)) { M.breakpoints[a & 0xFFFF] = true; bpShow(); } };
  $('bpClr').onclick = function () { M.breakpoints = {}; bpShow(); };

  // ---------------------------------------------------------------- self-test: the firmware scenarios, on a second machine
  // in a worker of its own, so the player keeps running. It tests the firmware in the sockets, not this page.
  let tRows = null, tSum = null;
  function testMsg(m) {
    if (m.type === 'tests') {
      const box = $('tests'), t = el('table', 'slp-table'), head = t.insertRow(); box.textContent = '';
      [['Result', '60px'], ['Test', ''], ['What the firmware did', '']].forEach(function (h) { const th = el('th', '', h[0]); if (h[1]) th.style.width = h[1]; head.appendChild(th); });
      tRows = m.names.map(function (n, i) { const tr = t.insertRow(); tr.insertCell().textContent = i ? '' : 'running'; tr.insertCell().textContent = n; tr.insertCell(); return tr; });
      box.appendChild(t); tSum = box.appendChild(el('div', 'slp-note')); tSum.id = 'slp-tsum';
    } else if (m.type === 'test') {
      const c = tRows[m.i].cells; c[0].textContent = ''; c[0].appendChild(el('span', m.ok ? 'slp-pass' : 'slp-fail', m.ok ? 'PASS' : 'FAIL')); c[2].textContent = m.got;
      if (tRows[m.i + 1]) tRows[m.i + 1].cells[0].textContent = 'running';
    } else if (m.type === 'testsDone') { tSum.textContent = m.pass + ' of ' + m.n + ' passed'; $('bTest').disabled = false; }
  }
  $('bTest').onclick = function () {
    $('bTest').disabled = true; $('tests').textContent = '';
    const tw = P.spawn(); tw.onmessage = function (ev) { testMsg(ev.data); if (ev.data.type === 'testsDone') tw.terminate(); };
    tw.postMessage({ type: 'selftest', rom: romCur.slice().buffer });
  };

  // ---------------------------------------------------------------- once per snapshot
  let slow = 0, outHold = 0;
  function draw(S) {
    const inp = S.inputs, md = S.mode, sg = S.sig, fa = S.fa;
    lamp('M_inner', inp & 1); lamp('M_outer', inp & 2); lamp('M_door', inp & 4); lamp('M_ready', inp & 8); lamp('M_disc', inp & 16);
    lamp('M_tton', sg.TTON); lamp('M_tron', sg.TRON); lamp('M_fwd', sg.FWD); lamp('M_rev', sg.REV); lamp('M_sol', sg.SOL);
    lamp('S_line', sg.ONLINE); lamp('S_mon', sg.MONITOR); lamp('S_b4', fa & 0x10); lamp('S_emph', sg.EMPHA); lamp('S_b6', fa & 0x40); lamp('S_b7', fa & 0x80); lamp('S_ase', !W.autoSE);
    if (S.audio.on && audio.running()) outHold = 4; else if (outHold > 0) outHold--; lamp('S_out', outHold > 0);
    $('sMode').textContent = hx(md) + ': ' + (MODES[md & 0xF0] || '?');
    $('bRun').textContent = P.running ? 'Running' : 'Paused'; $('bRun').classList.toggle(ON, P.running);
    const autoOpt = $('vuMode').options[0], autoTxt = $('vuMode').value === 'auto' ? 'Auto (' + S.vu.scale + ')' : 'Auto'; if (autoOpt.textContent !== autoTxt) autoOpt.textContent = autoTxt;
    const bp = !P.running && S.hit !== null, trap = $('sTrap');
    trap.hidden = !(S.trap || bp);
    if (S.trap) { trap.className = 'slp-notice slp-trap'; trap.textContent = 'PROCESSOR STOPPED: ' + S.trap.why + (S.trap.detail ? '. ' + S.trap.detail : ''); }
    else if (bp) { trap.className = 'slp-notice'; trap.textContent = 'breakpoint at ' + hx(S.hit, 4) + ' ' + where(S.hit); }
    const door = W.doorClosed ? (W.disc ? 'closed, disc in: ' + (W.disc.name || 'disc') : 'closed, empty') : 'open';
    if ($('door').textContent !== door) $('door').textContent = door;
    const hint = W.doorClosed ? 'The holder is closed. Press "open" on the player: the firmware releases it.' : 'The holder is open. Pick a disc below, then close.';
    if ($('doorHint').textContent !== hint) $('doorHint').textContent = hint;
    $('bLoad').disabled = $('bEmpty').disabled = W.doorClosed;
    drawPick();
    if (++slow % 3) return;                              // the text below changes slowly: every third snapshot
    const q = W.lastQ, st = S.stats, A = audio.A, pair = function (x) { return hx(x); };
    mech('Disc', W.disc ? (W.disc.name || 'disc') + (W.disc.pcm ? ' (with sound)' : ' (no sound)') : 'none');
    mech('Pickup', 'track ' + Math.round(W.n) + ' from programme start, radius ' + ((W.r0 + W.pitch * W.n) * 1000).toFixed(2) + ' mm');
    mech('Subcode now', q ? 'track ' + hx(q.tno) + ' index ' + hx(q.idx) + ' ' + q.rel.map(pair).join(':') + ' disc ' + q.abs.map(pair).join(':') + (q.bad ? ' (bad CRC)' : '') : 'none yet');
    mech('Counts', 'frames ' + st.frames + ', bad ' + st.badFrames + ', track jumps ' + st.kicks + ', TCNT pulses ' + st.tcnt);
    mech('Port B6 / FA', hx(S.b6) + ' / ' + hx(fa));
    mech('Sound', !audio.started() ? 'starts with the first click on the player' : S.speed !== 1 ? 'only at 1x speed'
      : 'queue ' + Math.round(A.lead * 1000) + ' ms ahead, speed correction ' + ((A.rate - 1) * 100).toFixed(2) + '%, gaps ' + A.underruns + (A.ctxRate && A.ctxRate !== S.audio.rate ? ', output at ' + A.ctxRate + ' Hz (resampled)' : ''));
    panes(S);
  }

  // send the worker the bench's settings as they stand; called once the worker has its machine
  function sync() { ['aseOn', 'aseSil', 'aseDb', 'vuMode'].forEach(function (id) { $(id).onchange(); }); bpShow(); }
  function presetDisc(i) { return { tracks: PRESETS[i][1], v: 1.25, name: PRESETS[i][0] }; }
  return { draw: draw, pickImage: pickImage, image: function () { return image; }, sync: sync, presetDisc: presetDisc };
}
