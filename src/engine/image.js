// Disc images for the SL-P50P bench: cue-sheet parsing, disc layout, sample access, de-emphasis.
// No DOM code: used by the page, the worker and the Node checks.
"use strict";
const SLP_IMAGE = (function () {
  // CD audio: one subcode frame is 1/75 s and holds 588 stereo samples at 44.1 kHz. This is the one place those
  // figures are set. A sample source carries its own rate (see makePcm), and the worker and the page take the
  // rate and the frame length from each block, so a source at another rate needs no change downstream.
  const CD_AUDIO = { rate: 44100, frameSamples: 588 };
  const SECTOR = { 'AUDIO': 2352, 'CDG': 2448, 'MODE1/2048': 2048, 'MODE1/2352': 2352, 'MODE2/2048': 2048, 'MODE2/2324': 2324, 'MODE2/2336': 2336, 'MODE2/2352': 2352, 'CDI/2336': 2336, 'CDI/2352': 2352 };
  // What the player takes. Every disc the page makes, from a cue sheet or from loose files, is checked against these.
  // 74:00 is where the lead-out may start at the latest. See test/limits-check.js for what the firmware does up to there.
  const LIMITS = { tracks: 99, frames: 74 * 4500, minTrack: 4 * 75 };
  const mmss = function (f) { return Math.floor(f / 4500) + ':' + String(Math.floor(f / 75) % 60).padStart(2, '0'); };
  // tracks: [{len, data}] in frames; leadOut: the frame the lead-out starts at (00:00:00 = 0); names: optional, for the messages. Throws with the reason.
  function checkDisc(tracks, leadOut, names) {
    if (tracks.length > LIMITS.tracks) throw new Error(tracks.length + ' tracks; the player takes up to ' + LIMITS.tracks);
    tracks.forEach(function (t, k) { if (!t.data && t.len < LIMITS.minTrack) throw new Error((names ? '"' + names[k] + '"' : 'track ' + (t.no || k + 1)) + ' is ' + (t.len / 75).toFixed(1) + ' s long; a track must be at least ' + LIMITS.minTrack / 75 + ' s'); });
    if (leadOut > LIMITS.frames) throw new Error('the disc would be ' + mmss(leadOut) + ' long; the player takes up to ' + mmss(LIMITS.frames));
  }
  function msf(s) { const m = /^(\d+):(\d+):(\d+)$/.exec(s); if (!m) throw new Error('bad time "' + s + '"'); return (+m[1] * 60 + +m[2]) * 75 + +m[3]; }
  function base(name) { return name.replace(/^.*[\\\/]/, '').toLowerCase(); }

  // cue sheet text -> { files: [{ name, type }], tracks: [{ no, mode, pre, pregap, postgap, index: {n: {file, frame}} }] }
  // A track may continue into the next FILE (index 00 at the end of one file, index 01 at the start of the next).
  function parseCue(text) {
    const files = [], tracks = []; let track = null;
    text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach(function (line, ln) {
      line = line.trim(); if (!line) return;
      const m = /^(\S+)\s*(.*)$/.exec(line), cmd = m[1].toUpperCase(), rest = m[2];
      if (cmd === 'FILE') {
        const q = /^"(.*)"\s*(\S*)$/.exec(rest) || /^(\S+)\s*(\S*)$/.exec(rest); if (!q) throw new Error('line ' + (ln + 1) + ': bad FILE');
        files.push({ name: q[1], type: (q[2] || 'BINARY').toUpperCase() });
      } else if (cmd === 'TRACK') {
        const q = /^(\d+)\s+(\S+)/.exec(rest); if (!q || !files.length) throw new Error('line ' + (ln + 1) + ': TRACK without FILE');
        const mode = q[2].toUpperCase(); if (!SECTOR[mode]) throw new Error('line ' + (ln + 1) + ': track type ' + mode + ' not known');
        track = { no: +q[1], mode: mode, pre: false, pregap: 0, postgap: 0, index: {} }; tracks.push(track);
      } else if (cmd === 'INDEX') {
        const q = /^(\d+)\s+(\S+)/.exec(rest); if (!q || !track) throw new Error('line ' + (ln + 1) + ': INDEX without TRACK');
        track.index[+q[1]] = { file: files.length - 1, frame: msf(q[2]) };
      } else if (cmd === 'PREGAP' && track) track.pregap = msf(rest.trim());
      else if (cmd === 'POSTGAP' && track) track.postgap = msf(rest.trim());
      else if (cmd === 'FLAGS' && track) { if (/\bPRE\b/i.test(rest)) track.pre = true; }
    });
    if (!files.length) throw new Error('no FILE line in the cue sheet');
    if (!tracks.length) throw new Error('no TRACK line in the cue sheet');
    tracks.forEach(function (t) { if (t.index[1] === undefined) throw new Error('track ' + t.no + ' has no INDEX 01'); });
    return { files: files, tracks: tracks };
  }

  // 44-byte-or-longer WAV header -> { dataOffset, dataBytes } ; throws unless 44.1 kHz 16-bit stereo PCM
  function wavInfo(head, fileBytes) {
    const dv = new DataView(head.buffer, head.byteOffset, head.byteLength), tag = function (o) { return String.fromCharCode(head[o], head[o + 1], head[o + 2], head[o + 3]); };
    if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file');
    let o = 12, fmtOk = false;
    while (o + 8 <= head.length) {
      const id = tag(o), n = dv.getUint32(o + 4, true);
      if (id === 'fmt ') { const f = dv.getUint16(o + 8, true), ch = dv.getUint16(o + 10, true), sr = dv.getUint32(o + 12, true), bits = dv.getUint16(o + 22, true); if (!((f === 1 || f === 0xFFFE) && ch === 2 && sr === 44100 && bits === 16)) throw new Error('WAV is not 44.1 kHz 16-bit stereo'); fmtOk = true; }
      if (id === 'data') { if (!fmtOk) throw new Error('WAV has no format block'); return { dataOffset: o + 8, dataBytes: Math.min(n, fileBytes - (o + 8)) }; }
      o += 8 + n + (n & 1);
    }
    throw new Error('WAV data block not found in the first ' + head.length + ' bytes');
  }

  // cue + sizes -> what M.loadDisc takes, plus the map from disc position to file position.
  // info: { lowercase base name: { bytes, dataOffset (0 for raw) } }
  // returns { tracks: [{no,len,pregap,pre,data,idx}], segs: [{a0,a1,file,off,ss,swap}] (a = absolute frame, 00:00:00 = 0), frames, notes: [] }
  function buildDisc(cue, info) {
    const segs = [], ent = [], notes = [];
    let pos = 0, fi = -1, shift = 0, cut = 0, nf = 0, ss = 2352, off0 = 0, swap = false;   // pos: next free sector, 0 = 00:02:00; disc sector = file frame + shift
    const seg = function (a, b) { if (b > a) segs.push({ a0: a + shift + 150, a1: b + shift + 150, file: fi, off: off0 + a * ss, ss: ss, swap: swap }); };
    const openFile = function (k, mode) {
      if (fi >= 0) { seg(cut, nf); pos = shift + nf; }
      if (k !== fi + 1) throw new Error('"' + cue.files[k].name + '" is used out of order in the cue sheet');
      const f = cue.files[k], inf = info[base(f.name)]; if (!inf) throw new Error('file "' + f.name + '" named in the cue sheet was not selected');
      if (['BINARY', 'MOTOROLA', 'WAVE'].indexOf(f.type) < 0) throw new Error('file type ' + f.type + ' is not supported (BINARY, MOTOROLA and WAVE are)');
      fi = k; ss = SECTOR[mode]; off0 = inf.dataOffset || 0; swap = f.type === 'MOTOROLA'; nf = Math.floor((inf.bytes - off0) / ss); shift = pos; cut = 0;
    };
    let prevPost = 0;
    cue.tracks.forEach(function (t) {
      const nums = Object.keys(t.index).map(Number).sort(function (a, b) { return a - b; }), e = { no: t.no, data: t.mode !== 'AUDIO' && t.mode !== 'CDG', pre: t.pre, gap: 0, start: 0, idx: [] };
      nums.forEach(function (n, k) {
        const ix = t.index[n];
        if (ix.file !== fi) openFile(ix.file, t.mode);
        else if (k === 0 && SECTOR[t.mode] !== ss) notes.push('"' + cue.files[fi].name + '" mixes sector sizes; positions in it may be wrong');
        if (ix.frame > nf) throw new Error('track ' + t.no + ' index ' + n + ' is past the end of "' + cue.files[fi].name + '"');
        if (k === 0) { seg(cut, ix.frame); cut = ix.frame; shift += prevPost; e.gap = shift + ix.frame; shift += t.pregap; }
        if (n === 1) e.start = shift + ix.frame;
        if (n >= 2) e.idx.push(shift + ix.frame - e.start);
      });
      prevPost = t.postgap; ent.push(e);
    });
    seg(cut, nf); pos = shift + nf + prevPost;
    if (fi !== cue.files.length - 1) notes.push('the cue sheet names a file no track uses');
    ent[0].gap = -150;                                                       // the two seconds before 00:02:00 belong to the first track's pregap
    const tracks = ent.map(function (e, i) {
      const end = i + 1 < ent.length ? ent[i + 1].gap : pos;
      if (end <= e.start) throw new Error('track ' + e.no + ' has no length');
      return { no: e.no, len: end - e.start, pregap: e.start - e.gap, pre: e.pre, data: e.data, idx: e.idx };
    });
    checkDisc(tracks, pos + 150);
    return { tracks: tracks, segs: segs, frames: pos + 150, notes: notes };
  }

  // sample source for M.loadDisc: a function (absolute frame) -> that frame's interleaved 16-bit stereo samples, or null,
  // with a .rate property (samples per second). This one reads raw CD sectors (2352 bytes = 588 stereo samples) from a
  // cue sheet's files. read(fileIndex, byteOffset, byteLength) -> Uint8Array (synchronous). Reads ahead in blocks of 64 frames.
  function makePcm(segs, read) {
    const BLK = 64; let cSeg = null, cFirst = -1, cBuf = null, cN = 0; const out = new Int16Array(1176);
    const pcm = function (af) {
      let s = cSeg;
      if (!s || af < s.a0 || af >= s.a1) { s = null; let lo = 0, hi = segs.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (af < segs[m].a0) hi = m - 1; else if (af >= segs[m].a1) lo = m + 1; else { s = segs[m]; break; } } if (!s) return null; }
      if (s.ss !== 2352) return null;
      if (s !== cSeg || af < cFirst || af >= cFirst + cN) {
        cSeg = s; cFirst = af; cN = Math.min(BLK, s.a1 - af);
        cBuf = read(s.file, s.off + (af - s.a0) * 2352, cN * 2352); if (!cBuf || cBuf.length < 2352) { cSeg = null; return null; } cN = Math.floor(cBuf.length / 2352);
      }
      let p = (af - cFirst) * 2352;
      if (s.swap) for (let i = 0; i < 1176; i++, p += 2) out[i] = ((cBuf[p] << 8) | cBuf[p + 1]) << 16 >> 16;
      else for (let i = 0; i < 1176; i++, p += 2) out[i] = ((cBuf[p + 1] << 8) | cBuf[p]) << 16 >> 16;
      return out;
    };
    pcm.rate = CD_AUDIO.rate;
    return pcm;
  }

  // ---- a disc made from separate sound files, one track each, in the order given. Nothing is converted: each track keeps
  // its file's sample rate and depth. A frame is 1/75 s, so it holds rate / 75 samples per channel, which has to be a whole number.
  // list: [{ name, rate, channels, bits, float, bigEndian, offset, bytes }]  (where the file's plain samples are and what they are)
  // returns { tracks: what M.loadDisc takes, audio: what makeFilePcm takes, frames: where the lead-out starts }
  // Layout as burning software makes it: two seconds before track 1, no gaps after. A last part-frame is padded with silence.
  // how many frames one such file fills. Throws with the reason if the player cannot take the file at all.
  function fileFrames(f) {
    if (f.channels !== 1 && f.channels !== 2) throw new Error('"' + f.name + '" has ' + f.channels + ' channels; one or two is what the player takes');
    if (!f.rate || f.rate % 75) throw new Error('"' + f.name + '" is at ' + f.rate + ' Hz; the player runs at 75 frames a second, which does not divide that rate');
    return Math.ceil(f.bytes / (f.channels * (f.bits >> 3)) / (f.rate / 75));
  }
  // The files of a list that fit on one disc, in the order given. Files are taken until one would carry the disc past
  // LIMITS.frames; that one and every one after it are left off. Returns { keep, left }.
  function fitFiles(list) {
    let at = 150, k = 0;
    for (; k < list.length; k++) { const n = fileFrames(list[k]); if (at + n > LIMITS.frames) break; at += n; }
    return { keep: list.slice(0, k), left: list.slice(k) };
  }
  function discFromFiles(list) {
    if (!list.length) throw new Error('no sound files');
    const tracks = [], audio = []; let at = 150;
    list.forEach(function (f, k) {
      const n = fileFrames(f), spf = f.rate / 75;
      tracks.push({ no: k + 1, len: n, pregap: k ? 0 : 150, pre: false, data: false, idx: [] });
      audio.push({ start: at, frames: n, file: k, rate: f.rate, spf: spf, channels: f.channels, bits: f.bits, float: !!f.float, bigEndian: !!f.bigEndian, offset: f.offset, bytes: f.bytes });
      at += n;
    });
    checkDisc(tracks, at, list.map(function (f) { return f.name; }));
    return { tracks: tracks, audio: audio, frames: at };
  }
  // sample source for such a disc: a function (absolute frame) -> that frame's interleaved stereo samples as floats (full scale = 1),
  // or null, the array carrying its own .rate. read(fileIndex, byteOffset, byteLength) -> Uint8Array (synchronous). Reads ahead 32 frames.
  // Integer samples are divided by their full scale and nothing else, so what comes out is exactly what the file holds.
  function makeFilePcm(audio, read) {
    const BLK = 32; let cur = null, cFirst = -1, cN = 0, cBuf = null, dv = null, out = null;
    return function (af) {
      let t = cur;
      if (!t || af < t.start || af >= t.start + t.frames) { t = null; let lo = 0, hi = audio.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (af < audio[m].start) hi = m - 1; else if (af >= audio[m].start + audio[m].frames) lo = m + 1; else { t = audio[m]; break; } } if (!t) return null; }
      const bps = t.bits >> 3, sb = t.channels * bps, fb = t.spf * sb, f = af - t.start;
      if (t !== cur || f < cFirst || f >= cFirst + cN) {
        const o = f * fb, n = Math.min(BLK * fb, Math.max(0, t.bytes - o)), b = n > 0 ? read(t.file, t.offset + o, n) : new Uint8Array(0);
        if (!b) { cur = null; return null; }
        cur = t; cFirst = f; cN = Math.min(BLK, t.frames - f); cBuf = b; dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        if (!out || out.length !== t.spf * 2) out = new Float32Array(t.spf * 2); out.rate = t.rate;
      }
      const le = !t.bigEndian, end = cBuf.length - bps; let p = (f - cFirst) * fb;
      const get = t.float ? function (q) { return dv.getFloat32(q, le); }
        : bps === 2 ? function (q) { return dv.getInt16(q, le) / 32768; }
        : bps === 3 ? function (q) { const a = cBuf[q], m = cBuf[q + 1], c = cBuf[q + 2]; return ((le ? (c << 16 | m << 8 | a) : (a << 16 | m << 8 | c)) << 8 >> 8) / 8388608; }
        : bps === 4 ? function (q) { return dv.getInt32(q, le) / 2147483648; }
        : function (q) { return (cBuf[q] - 128) / 128; };                      // 8-bit WAV is unsigned
      for (let k = 0, w = 0; k < t.spf; k++, p += sb, w += 2) {
        if (p > end) { out[w] = 0; out[w + 1] = 0; continue; }                 // past the file's last sample: the padding
        const l = get(p); out[w] = l; out[w + 1] = t.channels === 2 ? (p + bps > end ? 0 : get(p + bps)) : l;
      }
      return out;
    };
  }

  // Average level of each track, for the meters' Auto setting: the RMS of every sample of both channels from the track's
  // start to its end, in dB below full scale (a full-scale sine is -3.01). Taken through a sample source of the disc's
  // own kind (makePcm or makeFilePcm), so every disc is measured the same way; it must be a source of its own, not the
  // one the player reads from, because a source keeps its place. tracks: [{ start, len, data }] in absolute frames.
  // Returns a job. step(ms) measures for about that long (now() gives milliseconds) and returns true once every track
  // is done. levels[k] is track k's level once known; null until then, and for a data track or one with no samples.
  function levelScan(tracks, pcm, now) {
    const levels = tracks.map(function () { return null; }); let k = 0, f = 0, sq = 0, n = 0;
    return { levels: levels, step: function (ms) {
      const t0 = now();
      while (k < tracks.length) {
        const t = tracks[k];
        for (let i = 0; i < 64 && !t.data && f < t.len; i++, f++) {
          const p = pcm(t.start + f); if (!p) continue;
          let q = 0; for (let j = 0; j < p.length; j++) q += p[j] * p[j];
          sq += p.BYTES_PER_ELEMENT === 4 ? q : q / 1073741824; n += p.length;      // 16-bit samples: full scale is 32768
        }
        if (t.data || f >= t.len) { levels[k] = n ? 10 * Math.log10(sq / n + 1e-18) : null; k++; f = 0; sq = 0; n = 0; }
        if (now() - t0 >= ms) return k >= tracks.length;
      }
      return true;
    } };
  }

  // CD de-emphasis, 50 and 15 microseconds: one pole and one zero, gain 1 at DC, for samples at the given rate.
  // Pole and zero are fitted to the analogue curve; at 44.1 kHz the result is within 0.08 dB of it from 20 Hz to 20 kHz.
  // Only the 44.1 kHz fit exists so far; another rate needs its own pair added to DEEMPH.
  const DEEMPH = { 44100: { p: 0.626641, z: 0.189531 } };
  function deemph(rate) {
    const c = DEEMPH[rate || CD_AUDIO.rate]; if (!c) throw new Error('no de-emphasis filter for ' + rate + ' Hz');
    const p = c.p, z = c.z, g = (1 - p) / (1 - z);
    let xl = 0, yl = 0, xr = 0, yr = 0;
    return {
      reset: function () { xl = yl = xr = yr = 0; },
      run: function (l, r, o, n) { for (let i = 0; i < n; i++) { const a = l[o + i], b = r[o + i]; yl = g * (a - z * xl) + p * yl; xl = a; l[o + i] = yl; yr = g * (b - z * xr) + p * yr; xr = b; r[o + i] = yr; } },
      coef: { p: p, z: z, g: g }
    };
  }
  return { parseCue: parseCue, buildDisc: buildDisc, wavInfo: wavInfo, makePcm: makePcm, deemph: deemph, base: base, SECTOR: SECTOR, CD_AUDIO: CD_AUDIO,
    LIMITS: LIMITS, checkDisc: checkDisc, discFromFiles: discFromFiles, fitFiles: fitFiles, makeFilePcm: makeFilePcm, levelScan: levelScan };
})();
if (typeof module !== 'undefined') { module.exports = SLP_IMAGE; }
