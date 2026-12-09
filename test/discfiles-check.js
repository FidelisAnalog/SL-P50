// Discs made from separate sound files: header reading, layout, sample access, limits.   node test/mkimg.js && node test/mkaudio.js && node test/discfiles-check.js
// Engine code only (src/engine/audiofile.js and image.js) on the files test/mkaudio.js writes; no browser, so no decoding.
const fs = require('fs'), path = require('path');
const { IMG, machine } = require('./common.js'), AF = require(path.join(__dirname, '..', 'src', 'engine', 'audiofile.js'));
const TMP = path.join(__dirname, 'tmp') + path.sep, D = TMP + 'audio' + path.sep;
const lo = { L: function (n) { return ((n * 7) % 30000) - 15000; }, R: function (n) { return (n % 60000) - 30000; } }, hi = { L: function (n) { return ((n * 7) % 6000000) - 3000000; }, R: function (n) { return (n % 8000000) - 4000000; } };
const gen = { sample: function (F, i) { return [((F * 7 + i) % 30000) - 15000, (F % 30000) - 15000 || 1]; }, silent: function (F) { return (F >= 30 * 75 && F < 32 * 75 + 40) || (F >= 100 * 75 && F < 100 * 75 + 100); } };   // as test/mkimg.js
let pass = 0, fail = 0;
function check(name, ok, got) { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (got !== undefined && got !== '' ? '\n       ' + got : '')); }
const fileRead = function (p) { return function (off, len) { const fd = fs.openSync(p, 'r'), b = Buffer.alloc(len), n = fs.readSync(fd, b, 0, len, off); fs.closeSync(fd); return Promise.resolve(new Uint8Array(b.buffer, b.byteOffset, n)); }; };
const probe = function (name) { const p = (name.indexOf('multi') === 0 ? TMP : D) + name; return AF.probe(name, fs.statSync(p).size, fileRead(p)).then(function (i) { i.path = p; i.name = name; return i; }); };
// a probed plain-sample file -> the entry discFromFiles takes
const entry = function (i) { return { name: i.name, rate: i.rate, channels: i.pcm.channels, bits: i.pcm.bits, float: i.pcm.float, bigEndian: i.pcm.bigEndian, offset: i.pcm.offset, bytes: i.pcm.bytes }; };
function source(infos) { const d = IMG.discFromFiles(infos.map(entry)), fds = infos.map(function (i) { return fs.openSync(i.path, 'r'); });
  return { d: d, pcm: IMG.makeFilePcm(d.audio, function (k, off, n) { const b = Buffer.alloc(n), got = fs.readSync(fds[k], b, 0, n, off); return new Uint8Array(b.buffer, b.byteOffset, got); }) }; }

(async function () {
  // ---- headers
  const want = { 'multi 01.wav': [44100, 2, 16, 'le'], 'a1.aiff': [44100, 2, 16, 'be'], 'a1-le.aifc': [44100, 2, 16, 'le'], 'hires.wav': [96000, 2, 24, 'le'], 'w48.wav': [48000, 2, 16, 'le'], 'mono.wav': [44100, 1, 16, 'le'], 'r32.wav': [32000, 2, 16, 'le'],
    'a1.flac': [44100, 2, 16, null], 'hires.flac': [96000, 2, 24, null], 'sine.mp3': [44100, 2, 0, null], 'sine.m4a': [44100, 0, 0, null], 'sine48.m4a': [48000, 0, 0, null] };
  const rows = [], I = {};
  for (const name of Object.keys(want)) {
    if (!fs.existsSync((name.indexOf('multi') === 0 ? TMP : D) + name)) { rows.push(name + ': not made (no ffmpeg)'); continue; }
    const i = I[name] = await probe(name), w = want[name], ok = i.rate === w[0] && i.channels === w[1] && i.bits === w[2] && (w[3] === null ? i.pcm === null : !!i.pcm && i.pcm.bigEndian === (w[3] === 'be'));
    rows.push((ok ? '' : 'WRONG ') + name + ': ' + i.rate + ' Hz, ' + i.channels + ' ch, ' + i.bits + ' bit' + (i.pcm ? ', samples at ' + i.pcm.offset + ' for ' + i.pcm.bytes + ' bytes, ' + (i.pcm.bigEndian ? 'big' : 'little') + '-endian' : ', to be decoded') + (i.why ? ' (' + i.why + ')' : ''));
  }
  check('Headers: rate, channels, depth and where the samples are', rows.every(function (r) { return r.indexOf('WRONG') !== 0; }), rows.join('\n       '));
  const bad = await probe('bad.mp3');
  check('A file that is not sound: no rate, and the reason', bad.rate === 0 && !!bad.why, JSON.stringify({ rate: bad.rate, why: bad.why }));
  const order = ['10 x.wav', '2 x.wav', '1 X.wav', '02 a.wav', 'b.wav', 'A.wav'].sort(AF.byName).join(' | ');
  check('Name order: numbers by value, case ignored', order === '1 X.wav | 2 x.wav | 02 a.wav | 10 x.wav | A.wav | b.wav' || order === '1 X.wav | 02 a.wav | 2 x.wav | 10 x.wav | A.wav | b.wav', order);

  // ---- layout: the four AIFFs make the same disc as the same four tracks named by a plain cue sheet
  const four = ['a1.aiff', 'a2.aiff', 'a3.aiff', 'a4.aiff'].map(function (n) { return I[n]; }); for (const n of ['a2.aiff', 'a3.aiff', 'a4.aiff']) four[+n[1] - 1] = await probe(n);
  const A = source(four), cue = IMG.parseCue([1, 2, 3, 4].map(function (k) { return 'FILE "multi 0' + k + '.wav" WAVE\n  TRACK 0' + k + ' AUDIO\n    INDEX 01 00:00:00'; }).join('\n'));
  const info = {}; for (let k = 1; k <= 4; k++) { const p = TMP + 'multi 0' + k + '.wav', h = Buffer.alloc(4096), fd = fs.openSync(p, 'r'); fs.readSync(fd, h, 0, 4096, 0); fs.closeSync(fd); info['multi 0' + k + '.wav'] = { bytes: fs.statSync(p).size, dataOffset: IMG.wavInfo(new Uint8Array(h), fs.statSync(p).size).dataOffset }; }
  const C = IMG.buildDisc(cue, info), lens = function (t) { return t.map(function (x) { return x.pregap + '+' + x.len; }).join(' '); };
  check('Layout: loose files give the tracks a plain cue sheet of the same files gives (2 s before track 1, no gaps)', lens(A.d.tracks) === lens(C.tracks) && A.d.frames === C.frames, 'pregap+length in frames: ' + lens(A.d.tracks) + '; lead-out at frame ' + A.d.frames);

  // ---- samples, frame by frame, against the generator
  let wrong = 0, n = 0; const bound = [0, 32 * 75, 70 * 75, 100 * 75, 130 * 75];
  for (let af = 0; af < A.d.frames + 5; af++) { const p = A.pcm(af), F = af - 150; n++;
    if (F < 0 || F >= 130 * 75) { if (p !== null) wrong++; continue; }
    if (!p || p.rate !== 44100 || p.length !== 1176) { wrong++; continue; }
    for (const i of [0, 1, 293, 587]) { const e = gen.silent(F) ? [0, 0] : gen.sample(F, i); if (p[2 * i] * 32768 !== e[0] || p[2 * i + 1] * 32768 !== e[1]) { wrong++; break; } } }
  check('Samples: big-endian AIFF, every frame of the disc equals the generator exactly', wrong === 0, n + ' frames looked at, ' + wrong + ' wrong');
  const LE = source([await probe('a1-le.aifc')]); wrong = 0; for (let F = 0; F < 32 * 75; F += 7) { const p = LE.pcm(F + 150), e = gen.silent(F) ? [0, 0] : gen.sample(F, 5); if (!p || p[10] * 32768 !== e[0] || p[11] * 32768 !== e[1]) wrong++; }
  check('Samples: little-endian AIFF-C reads the same', wrong === 0, wrong + ' wrong');
  const H = source([I['hires.wav']]); wrong = 0; let frames = 0;
  for (let f = 0; f < H.d.tracks[0].len; f++) { const p = H.pcm(150 + f); frames++; if (!p || p.rate !== 96000 || p.length !== 2560) { wrong++; continue; } for (const i of [0, 639, 1279]) { const s = f * 1280 + i; if (p[2 * i] * 8388608 !== hi.L(s) || p[2 * i + 1] * 8388608 !== hi.R(s)) { wrong++; break; } } }
  check('Samples: 96 kHz 24-bit, 1280 a frame, every value exact', wrong === 0 && H.d.tracks[0].len === 450, frames + ' frames, ' + wrong + ' wrong');
  const O = source([await probe('odd.wav')]), last = O.d.tracks[0].len - 1, lp = Array.from(O.pcm(150 + last)), total = 44100 * 4.5 + 100, inLast = total - last * 588;
  check('Padding: a file that ends mid-frame gets one more frame, silent after its last sample', O.d.tracks[0].len === Math.ceil(total / 588) && lp[2 * (inLast - 1)] * 32768 === lo.L(total - 1) && lp.slice(2 * inLast).every(function (v) { return v === 0; }),
    total + ' samples = ' + O.d.tracks[0].len + ' frames; last frame has ' + inLast + ' samples then ' + (588 - inLast) + ' of silence');
  const M = source([await probe('mono.wav')]), mp = M.pcm(150 + 10); let same = true; for (let i = 0; i < 588; i++) if (mp[2 * i] !== mp[2 * i + 1]) same = false;
  check('Mono: the one channel goes to both', same && mp[2 * 11] !== 0, 'sample 11 of frame 10: ' + mp[22].toFixed(5) + ' / ' + mp[23].toFixed(5));

  // ---- a disc of mixed rates, and a changed order
  const mix = source([I['multi 01.wav'], I['hires.wav'], I['w48.wav']]), t = mix.d.tracks, starts = mix.d.audio.map(function (a) { return a.start; });
  const r = [mix.pcm(starts[0]).rate, mix.pcm(starts[1]).rate, mix.pcm(starts[2] + 3).rate], l = [mix.pcm(starts[0]).length, mix.pcm(starts[1]).length, mix.pcm(starts[2]).length];
  check('Mixed rates on one disc: each track at its own rate and frame length', r.join() === '44100,96000,48000' && l.join() === '1176,2560,1280' && t.map(function (x) { return x.len; }).join() === '2400,450,450', 'rates ' + r.join(', ') + '; samples per frame ' + l.map(function (x) { return x / 2; }).join(', ') + '; track lengths ' + t.map(function (x) { return x.len; }).join(', ') + ' frames');
  const swapped = source([I['hires.wav'], I['multi 01.wav']]), p0 = swapped.pcm(150);
  check('Order: the same files the other way round renumber and start accordingly', swapped.d.tracks[0].len === 450 && swapped.d.audio[1].start === 600 && p0.rate === 96000 && p0[1] * 8388608 === hi.R(0), 'track 1 is ' + swapped.d.tracks[0].len + ' frames at ' + p0.rate + ' Hz; track 2 starts at frame ' + swapped.d.audio[1].start);

  // ---- more files than fit: the first that does not fit and all after it are left off
  const mn = 44100 * 4 * 60, nm = function (n, m) { return Object.assign({}, entry(I['multi 01.wav']), { name: n, bytes: m * mn }); };
  const fit = IMG.fitFiles([nm('a', 30), nm('b', 30), nm('c', 20), nm('d', 5)]), fitD = IMG.discFromFiles(fit.keep);
  const exact = IMG.fitFiles([nm('a', 37), Object.assign(nm('b', 37), { bytes: 37 * mn - 2 * 44100 * 4 }), nm('c', 1)]), none = IMG.fitFiles([nm('long', 80), nm('b', 3)]);
  check('More than 74:00 of files: taken in order until one does not fit; that one and all after it are left off',
    fit.keep.map(function (f) { return f.name; }).join() === 'a,b' && fit.left.map(function (f) { return f.name; }).join() === 'c,d' && fitD.frames === 150 + 60 * 4500 &&
    exact.keep.length === 2 && exact.left.length === 1 && none.keep.length === 0 && none.left.length === 2,
    '30 + 30 + 20 + 5 min: kept ' + fit.keep.map(function (f) { return f.name; }).join(', ') + '; left off ' + fit.left.map(function (f) { return f.name; }).join(', ') + '\n       exactly 74:00 then one more: kept ' + exact.keep.length + ', left off ' + exact.left.length + '\n       a first file of 80 min: kept ' + none.keep.length);

  // ---- what is refused, and why
  const e = function (f) { try { f(); return 'accepted'; } catch (x) { return x.message; } }, base = entry(I['multi 01.wav']), with_ = function (o) { return Object.assign({}, base, o); };
  const min = 44100 * 4 * 60, refusals = {
    'a hundred files': e(function () { IMG.discFromFiles(Array(100).fill(base)); }),
    'a disc of 74:01': e(function () { IMG.discFromFiles([with_({ bytes: 36 * min }), with_({ bytes: 36 * min }), with_({ bytes: 2 * min - 4 * 44100 * 2 + 4 * 44100 * 3 })]); }),
    'a track of 2 s': e(function () { IMG.discFromFiles([entry(I['multi 01.wav']), Object.assign(entry(I['multi 01.wav']), { name: 'short.wav', bytes: 44100 * 2 * 4 })]); }),
    'a file at 32 kHz': e(function () { IMG.discFromFiles([entry(I['r32.wav'])]); }),
    'six channels': e(function () { IMG.discFromFiles([with_({ name: 'surround.wav', channels: 6 })]); }),
    'a cue sheet over 74 minutes': e(function () { IMG.buildDisc(IMG.parseCue('FILE "x.bin" BINARY\n TRACK 01 AUDIO\n  INDEX 01 00:00:00'), { 'x.bin': { bytes: 2352 * 75 * 60 * 75, dataOffset: 0 } }); })
  };
  const right = /100 tracks/.test(refusals['a hundred files']) && /would be 74:0[1-9] long/.test(refusals['a disc of 74:01']) && /"short.wav" is 2.0 s long/.test(refusals['a track of 2 s']) && /32000 Hz/.test(refusals['a file at 32 kHz']) && /6 channels/.test(refusals['six channels']) && /would be 75:0\d long/.test(refusals['a cue sheet over 74 minutes']);
  const at74 = e(function () { IMG.discFromFiles([with_({ bytes: 37 * min - 2 * 44100 * 4 }), with_({ bytes: 37 * min })]); });
  check('Refused with the reason: over 99 tracks, over 74:00, a track under 4 s, a rate 75 does not divide, more than two channels; exactly 74:00 is taken', right && at74 === 'accepted',
    Object.keys(refusals).map(function (k) { return k + ': ' + refusals[k]; }).join('\n       ') + '\n       a disc of exactly 74:00: ' + at74);

  // ---- the machine's AUTO SE test sees a float frame and a 16-bit frame of the same level alike
  const peak = function (frame) { const m = machine(); m.loadDisc([{ len: 75 * 60 }], 1.25, { pcm: function () { return frame; } }); m.run(6 * m.CLOCK); for (let i = 0; i < 300 && (m.mode() & 0xF0) !== 0x30; i++) m.run(m.CLOCK / 20); m.keyDown(0x22); m.run(m.CLOCK * 0.12); m.keyUp(0x22); m.run(3 * m.CLOCK); return m.world.peak; };
  const pi = peak(new Int16Array(1176).fill(8192)), pf = peak(Object.assign(new Float32Array(1176).fill(0.25), { rate: 44100 }));
  check('AUTO SE level: a float frame at 0.25 and a 16-bit frame at 8192 read the same', pi === 8192 && pf === 8192, '16-bit ' + pi + ', float ' + pf);

  console.log(pass + ' of ' + (pass + fail) + ' passed'); process.exit(fail ? 1 : 0);
})().catch(function (x) { console.error('SCRIPT FAILED', x); process.exit(1); });
