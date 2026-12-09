// Reads what an audio file holds from its header: sample rate, channels, sample depth and, for plain PCM,
// where the samples are. No DOM and no decoding: used by the page before it decides how to take a file in,
// and by the Node checks. The page needs the rate because a browser's decoder converts to whatever rate it is
// asked for and does not say what the file's own was.
//   SLP_AUDIOFILE.probe(name, size, read) -> Promise of
//     { format, rate, channels, bits, pcm }      rate 0 = could not be read
//     pcm (WAV and AIFF holding plain samples only): { offset, bytes, bits, float, bigEndian, channels }
//   read(offset, length) -> Promise of Uint8Array (shorter at the end of the file)
"use strict";
const SLP_AUDIOFILE = (function () {
  const tag = function (b, o) { return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]); };
  const be16 = function (b, o) { return (b[o] << 8) | b[o + 1]; }, be32 = function (b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; };
  const le16 = function (b, o) { return b[o] | (b[o + 1] << 8); }, le32 = function (b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; };
  const EXT = { wav: 'wav', wave: 'wav', aif: 'aiff', aiff: 'aiff', aifc: 'aiff', flac: 'flac', mp3: 'mp3', m4a: 'm4a', mp4: 'm4a', aac: 'aac', ogg: 'ogg', oga: 'ogg', opus: 'ogg' };
  function kind(name) { const m = /\.([^.]+)$/.exec(name); return (m && EXT[m[1].toLowerCase()]) || null; }

  // ---- RIFF WAVE: 'fmt ' and 'data' chunks
  async function wav(size, read) {
    const h = await read(0, 12); if (tag(h, 0) !== 'RIFF' || tag(h, 8) !== 'WAVE') throw new Error('not a WAV file');
    let o = 12, f = null;
    while (o + 8 <= size) {
      const c = await read(o, 8); if (c.length < 8) break; const id = tag(c, 0), n = le32(c, 4);
      if (id === 'fmt ') {
        const d = await read(o + 8, Math.min(n, 40)); let code = le16(d, 0); if (code === 0xFFFE && d.length >= 26) code = le16(d, 24);   // extensible: the real code heads the sub-format
        if (code !== 1 && code !== 3) throw new Error('WAV holds compressed sound (format ' + code + '), not plain samples');
        f = { channels: le16(d, 2), rate: le32(d, 4), bits: le16(d, 14), float: code === 3 };
      } else if (id === 'data') {
        if (!f) throw new Error('WAV has no format block before its samples');
        return { format: 'wav', rate: f.rate, channels: f.channels, bits: f.bits, pcm: { offset: o + 8, bytes: Math.min(n, size - (o + 8)), bits: f.bits, float: f.float, bigEndian: false, channels: f.channels } };
      }
      o += 8 + n + (n & 1);
    }
    throw new Error('WAV has no sample block');
  }

  // ---- AIFF and AIFF-C: 'COMM' and 'SSND' chunks, in either order
  function ext80(b, o) { const e = ((b[o] & 0x7F) << 8) | b[o + 1]; return (be32(b, o + 2) * Math.pow(2, e - 16383 - 31)) + (be32(b, o + 6) * Math.pow(2, e - 16383 - 63)); }
  async function aiff(size, read) {
    const h = await read(0, 12), form = tag(h, 8); if (tag(h, 0) !== 'FORM' || (form !== 'AIFF' && form !== 'AIFC')) throw new Error('not an AIFF file');
    let o = 12, f = null, s = null;
    while (o + 8 <= size && !(f && s)) {
      const c = await read(o, 8); if (c.length < 8) break; const id = tag(c, 0), n = be32(c, 4);
      if (id === 'COMM') {
        const d = await read(o + 8, Math.min(n, 22)), comp = form === 'AIFC' && d.length >= 22 ? tag(d, 18) : 'NONE';
        f = { channels: be16(d, 0), frames: be32(d, 2), bits: be16(d, 6), rate: Math.round(ext80(d, 8)), comp: comp };
      } else if (id === 'SSND') { const d = await read(o + 8, 4); s = { offset: o + 16 + be32(d, 0), bytes: n - 8 - be32(d, 0) }; }
      o += 8 + n + (n & 1);
    }
    if (!f || !s) throw new Error('AIFF is missing its ' + (f ? 'sample' : 'format') + ' block');
    const how = { NONE: [false, true], twos: [false, true], sowt: [false, false], in24: [false, true], in32: [false, true], fl32: [true, true], FL32: [true, true] }[f.comp];
    if (!how) throw new Error('AIFF-C holds compressed sound (' + f.comp + '), not plain samples');
    const bits = how[0] ? 32 : f.bits, bytes = Math.min(s.bytes, size - s.offset, f.frames * f.channels * Math.ceil(bits / 8));
    return { format: 'aiff', rate: f.rate, channels: f.channels, bits: bits, pcm: { offset: s.offset, bytes: bytes, bits: bits, float: how[0], bigEndian: how[1], channels: f.channels } };
  }

  // ---- an ID3v2 tag in front of the sound (MP3, sometimes FLAC): how many bytes to step over
  async function id3(read) { const h = await read(0, 10); return (h.length === 10 && h[0] === 0x49 && h[1] === 0x44 && h[2] === 0x33) ? 10 + ((h[6] & 0x7F) << 21 | (h[7] & 0x7F) << 14 | (h[8] & 0x7F) << 7 | (h[9] & 0x7F)) + ((h[5] & 0x10) ? 10 : 0) : 0; }

  // ---- FLAC: the STREAMINFO block that always comes first
  async function flac(size, read) {
    const skip = await id3(read), h = await read(skip, 26); if (tag(h, 0) !== 'fLaC') throw new Error('not a FLAC file');
    return { format: 'flac', rate: (h[18] << 12) | (h[19] << 4) | (h[20] >> 4), channels: ((h[20] >> 1) & 7) + 1, bits: (((h[20] & 1) << 4) | (h[21] >> 4)) + 1, pcm: null };
  }

  // ---- MP3: the first two frame headers that agree
  const MP3_RATE = [[11025, 12000, 8000], null, [22050, 24000, 16000], [44100, 48000, 32000]];             // by version bits: 2.5, -, 2, 1
  const MP3_KBPS = { 3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };   // layer III: version 1, others
  function mp3Frame(b, o) {
    if (o + 4 > b.length || b[o] !== 0xFF || (b[o + 1] & 0xE0) !== 0xE0) return null;
    const ver = (b[o + 1] >> 3) & 3, layer = (b[o + 1] >> 1) & 3, br = b[o + 2] >> 4, sr = (b[o + 2] >> 2) & 3, pad = (b[o + 2] >> 1) & 1;
    if (ver === 1 || layer !== 1 || br === 0 || br === 15 || sr === 3) return null;                          // layer III only
    const rate = MP3_RATE[ver][sr], kbps = (ver === 3 ? MP3_KBPS[3] : MP3_KBPS[2])[br];
    return { rate: rate, channels: (b[o + 3] >> 6) === 3 ? 1 : 2, length: Math.floor((ver === 3 ? 144000 : 72000) * kbps / rate) + pad };
  }
  async function mp3(size, read) {
    const skip = await id3(read), b = await read(skip, 65536);
    for (let o = 0; o + 4 <= b.length; o++) { const f = mp3Frame(b, o); if (!f) continue; const g = mp3Frame(b, o + f.length); if (g && g.rate === f.rate) return { format: 'mp3', rate: f.rate, channels: f.channels, bits: 0, pcm: null }; }
    throw new Error('no MP3 frames found');
  }

  // ---- MP4 (M4A): moov > trak > mdia, the sound track's mdhd timescale. moov may sit after the sound, so the boxes are walked.
  async function m4a(size, read) {
    async function boxes(from, to, want) {              // -> [start of contents, end] of the first box of that type, or null
      let o = from;
      while (o + 8 <= to) {
        const h = await read(o, 16); if (h.length < 8) return null; let n = be32(h, 0), head = 8; const t = tag(h, 4);
        if (n === 1) { n = be32(h, 8) * 4294967296 + be32(h, 12); head = 16; } else if (n === 0) n = to - o;
        if (n < head) return null; if (t === want) return [o + head, o + n]; o += n;
      }
      return null;
    }
    const moov = await boxes(0, size, 'moov'); if (!moov) throw new Error('not an MP4 sound file');
    let o = moov[0];
    for (;;) {                                           // each trak in turn
      const trak = await boxes(o, moov[1], 'trak'); if (!trak) break; o = trak[1];
      const mdia = await boxes(trak[0], trak[1], 'mdia'); if (!mdia) continue;
      const hdlr = await boxes(mdia[0], mdia[1], 'hdlr'), mdhd = await boxes(mdia[0], mdia[1], 'mdhd'); if (!hdlr || !mdhd) continue;
      if (tag(await read(hdlr[0] + 8, 4), 0) !== 'soun') continue;
      const m = await read(mdhd[0], 24), rate = m[0] === 1 ? be32(m, 20) : be32(m, 12);
      return { format: 'm4a', rate: rate, channels: 0, bits: 0, pcm: null };
    }
    throw new Error('MP4 file has no sound track');
  }

  // ---- Ogg: the first packet of the first page (Vorbis or Opus)
  async function ogg(size, read) {
    const h = await read(0, 27); if (tag(h, 0) !== 'OggS') throw new Error('not an Ogg file');
    const p = await read(27 + h[26], 32), id = String.fromCharCode.apply(null, p.subarray(0, 8));
    if (id.slice(1, 7) === 'vorbis') return { format: 'ogg', rate: le32(p, 12), channels: p[11], bits: 0, pcm: null };
    if (id === 'OpusHead') return { format: 'ogg', rate: 48000, channels: p[9], bits: 0, pcm: null };      // Opus is always decoded at 48 kHz
    throw new Error('Ogg file holds neither Vorbis nor Opus');
  }

  const READERS = { wav: wav, aiff: aiff, flac: flac, mp3: mp3, m4a: m4a, ogg: ogg };
  // What the header says. A file whose header cannot be read comes back with rate 0 and the reason, for the caller to decide.
  async function probe(name, size, read) {
    const k = kind(name);
    if (!READERS[k]) return { format: k || 'unknown', rate: 0, channels: 0, bits: 0, pcm: null, why: 'no header reader for this kind of file' };
    try { return await READERS[k](size, read); } catch (e) { return { format: k, rate: 0, channels: 0, bits: 0, pcm: null, why: e.message }; }
  }
  // file names in the order a person would put them: numbers by value ("2" before "10"), case ignored
  function byName(a, b) { return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }) || (a < b ? -1 : a > b ? 1 : 0); }
  return { probe: probe, kind: kind, byName: byName };
})();
if (typeof module !== 'undefined') { module.exports = SLP_AUDIOFILE; }
