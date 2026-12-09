// Turns the files the user chose into a disc the player can take. Three kinds of selection:
//   a cue sheet with the files it names; a lone .iso (one data track); or loose sound files, one track each.
// Loose files keep their own sample rate and depth. A WAV or AIFF holding plain samples is not read here at all:
// the worker reads it from disk as the pickup reaches it. Anything else is decoded once, by the browser, at the
// rate its header gives, and kept as 32-bit float in a blob (which the worker reads the same way as a file).
// Nothing in here touches the page; bench.js shows what comes back.
function makeDiscSource() {
  const reader = function (f) { return function (off, len) { return f.slice(off, off + len).arrayBuffer().then(function (b) { return new Uint8Array(b); }); }; };
  const khz = function (r) { return (r / 1000) + ' kHz'; };
  const NAMES = { wav: 'WAV', aiff: 'AIFF', flac: 'FLAC', mp3: 'MP3', m4a: 'M4A', aac: 'AAC', ogg: 'Ogg' };

  // ---- a cue sheet and its files
  async function fromCue(cueF, others) {
    const cue = SLP_IMAGE.parseCue(await cueF.text()), info = {}, order = [];
    for (let k = 0; k < cue.files.length; k++) {
      const cf = cue.files[k], want = SLP_IMAGE.base(cf.name); let f = others.find(function (o) { return o.name.toLowerCase() === want; });
      if (!f && cue.files.length === 1 && others.length === 1) f = others[0];
      if (!f) throw new Error('"' + cf.name + '" is named in the cue sheet but was not selected');
      let off = 0, bytes = f.size;
      if (cf.type === 'WAVE') { const w = SLP_IMAGE.wavInfo(new Uint8Array(await f.slice(0, 1048576).arrayBuffer()), f.size); off = w.dataOffset; bytes = off + w.dataBytes; }
      info[want] = { bytes: bytes, dataOffset: off }; order.push(f);
    }
    const d = SLP_IMAGE.buildDisc(cue, info);
    return { kind: 'cue', name: cueF.name, tracks: d.tracks, segs: d.segs, files: order, frames: d.frames, sound: d.tracks.some(function (t) { return !t.data; }), notes: d.notes, skipped: [] };
  }
  function fromIso(f) {
    const n = Math.floor(f.size / 2048); if (n < 1) throw new Error('empty file');
    return { kind: 'iso', name: f.name, tracks: [{ len: n, data: true }], segs: null, files: null, frames: n + 150, sound: false, notes: [], skipped: [] };
  }

  // ---- one sound file -> what the disc layout and the worker need to know about it
  async function decode(file, rate) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext; let ctx, converted = !rate;
    try { ctx = new OAC(2, 1, rate || 44100); } catch (e) { ctx = new OAC(2, 1, 44100); converted = true; }   // a rate this browser will not decode at
    const data = await file.arrayBuffer();
    const ab = await new Promise(function (ok, no) { const p = ctx.decodeAudioData(data, ok, no); if (p && p.catch) p.catch(no); });
    if (ab.numberOfChannels > 2) throw new Error('has ' + ab.numberOfChannels + ' channels; one or two is what the player takes');
    const n = ab.length, L = ab.getChannelData(0), R = ab.numberOfChannels > 1 ? ab.getChannelData(1) : L, out = new Float32Array(n * 2);
    for (let i = 0, k = 0; i < n; i++, k += 2) { out[k] = L[i]; out[k + 1] = R[i]; }
    return { blob: new Blob([out.buffer]), rate: ab.sampleRate, bytes: n * 8, converted: converted };
  }
  async function take(f) {
    const info = await SLP_AUDIOFILE.probe(f.name, f.size, reader(f)), p = info.pcm, kind = NAMES[info.format] || 'sound file';
    if (p && (p.bits === 16 || p.bits === 24 || p.bits === 32) && (p.channels === 1 || p.channels === 2))
      return { name: f.name, file: f, rate: info.rate, channels: p.channels, bits: p.bits, float: p.float, bigEndian: p.bigEndian, offset: p.offset, bytes: p.bytes,
        how: 'read from disk', what: khz(info.rate) + ' ' + p.bits + '-bit' + (p.float ? ' float' : '') + (p.channels === 1 ? ' mono' : '') + ' ' + kind };
    let d; try { d = await decode(f, info.rate); } catch (e) { throw new Error('"' + f.name + '" could not be taken in: ' + ((e && e.message) || 'this browser cannot decode it') + (info.why ? ' (' + info.why + ')' : '')); }
    return { name: f.name, file: d.blob, rate: d.rate, channels: 2, bits: 32, float: true, bigEndian: false, offset: 0, bytes: d.bytes,
      how: d.converted ? 'decoded, converted to ' + khz(d.rate) : 'decoded', what: (d.converted ? '' : khz(d.rate) + ' ') + (info.bits ? info.bits + '-bit ' : '') + kind };
  }
  // the disc's layout from the items in their present order
  function layout(img) { const d = SLP_IMAGE.discFromFiles(img.items); img.tracks = d.tracks; img.audio = d.audio; img.frames = d.frames; img.files = img.items.map(function (x) { return x.file; }); return img; }
  async function fromSound(files, progress) {
    const sound = files.filter(function (f) { return SLP_AUDIOFILE.kind(f.name); }).sort(function (a, b) { return SLP_AUDIOFILE.byName(a.name, b.name); });
    if (!sound.length) throw new Error('no cue sheet and no sound files in the selection');
    if (sound.length > SLP_IMAGE.LIMITS.tracks) throw new Error(sound.length + ' sound files; the player takes up to ' + SLP_IMAGE.LIMITS.tracks + ' tracks');
    // Files are taken in order until the disc is full. The first that does not fit and all after it are left off, and not read.
    const items = []; let left = [];
    for (let k = 0; k < sound.length; k++) {
      progress('Reading ' + (k + 1) + ' of ' + sound.length + ': ' + sound[k].name); const it = await take(sound[k]);
      if (SLP_IMAGE.fitFiles(items.concat([it])).left.length) { left = sound.slice(k).map(function (f) { return f.name; }); break; }
      items.push(it);
    }
    if (!items.length) throw new Error('"' + sound[0].name + '" is too long for a disc on its own; the player takes up to ' + SLP_IMAGE.LIMITS.frames / 4500 + ' minutes');
    return layout({ kind: 'files', name: items.length === 1 ? items[0].name : items[0].name + ' + ' + (items.length - 1) + ' more', items: items, byName: items.slice(), sound: true, notes: [], left: left,
      skipped: files.filter(function (f) { return !SLP_AUDIOFILE.kind(f.name); }).map(function (f) { return f.name; }) });
  }

  return {
    // the selection -> Promise of an image: { kind, name, tracks, frames, sound, notes, skipped, files, and segs (cue) or audio, items and left (loose files) }
    choose: function (list, progress) {
      const files = Array.prototype.slice.call(list), cueF = files.find(function (f) { return /\.cue$/i.test(f.name); });
      if (cueF) return fromCue(cueF, files.filter(function (f) { return f !== cueF; }));
      if (files.length === 1 && /\.iso$/i.test(files[0].name)) return Promise.resolve().then(function () { return fromIso(files[0]); });
      return fromSound(files, progress || function () {});
    },
    // loose files only: move track k (from 0) one place up (-1) or down (+1); or put them back in name order
    move: function (img, k, by) { const j = k + by; if (j < 0 || j >= img.items.length) return img; const t = img.items[k]; img.items[k] = img.items[j]; img.items[j] = t; return layout(img); },
    nameOrder: function (img) { img.items = img.byName.slice(); return layout(img); }
  };
}
