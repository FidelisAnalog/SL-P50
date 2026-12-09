// Sound files for the loose-file disc checks, in test/tmp/audio.   node test/mkimg.js && node test/mkaudio.js
// Position-coded where a check compares samples exactly: every sample is a function of its place in the file.
//   a1..a4.aiff    the four tracks of the mkimg disc as big-endian AIFF, 44.1 kHz 16-bit (same samples as "multi 0N.wav")
//   a1-le.aifc     track 1 again as AIFF-C with little-endian samples ('sowt')
//   hires.wav      96 kHz 24-bit stereo, 6 s:   left = (7n mod 6000000) - 3000000, right = (n mod 8000000) - 4000000
//   w48.wav        48 kHz 16-bit stereo, 6 s:   left = (7n mod 30000) - 15000,    right = (n mod 60000) - 30000
//   odd.wav        44.1 kHz 16-bit stereo, 4.5 s and 100 samples (does not end on a frame): coded as w48
//   mono.wav       44.1 kHz 16-bit mono, 5 s, 1 kHz sine at half scale
//   sine.wav       44.1 kHz 16-bit stereo, 10 s, 1 kHz sine at half scale (source for the lossy copies)
//   r32.wav        32 kHz (a rate 75 does not divide) and short.wav (2 s): to be refused.   bad.mp3: not sound at all
// With ffmpeg on the path, also: a1.flac (16-bit), hires.flac (24-bit 96 kHz), sine.mp3, sine.m4a, sine48.m4a (48 kHz).
const fs = require('fs'), path = require('path'), cp = require('child_process');
const G = require('./mkimg.js'), SRC = path.join(__dirname, 'tmp') + path.sep, D = path.join(SRC, 'audio') + path.sep; fs.mkdirSync(D, { recursive: true });
const hi = { L: function (n) { return ((n * 7) % 6000000) - 3000000; }, R: function (n) { return (n % 8000000) - 4000000; } };
const lo = { L: function (n) { return ((n * 7) % 30000) - 15000; }, R: function (n) { return (n % 60000) - 30000; } };
const sine = function (rate) { return function (n) { return Math.round(16384 * Math.sin(2 * Math.PI * 1000 * n / rate)); }; };
function wav(name, rate, ch, bits, n, L, R) {
  const bps = bits / 8, body = Buffer.alloc(n * ch * bps), put = function (v, o) { if (bps === 2) body.writeInt16LE(v, o); else body.writeIntLE(v, o, 3); };
  for (let i = 0, o = 0; i < n; i++) { put(L(i), o); o += bps; if (ch === 2) { put(R(i), o); o += bps; } }
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + body.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(ch, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * ch * bps, 28); h.writeUInt16LE(ch * bps, 32); h.writeUInt16LE(bits, 34); h.write('data', 36); h.writeUInt32LE(body.length, 40); fs.writeFileSync(D + name, Buffer.concat([h, body]));
}
function ext80(v) { const b = Buffer.alloc(10); let e = 16383 + 31, m = v; while (m < 0x80000000) { m *= 2; e--; } b.writeUInt16BE(e, 0); b.writeUInt32BE(Math.floor(m), 2); return b; }
function aiff(name, pcmLE, sowt) {            // 44.1 kHz 16-bit stereo from little-endian samples
  const data = Buffer.from(pcmLE); if (!sowt) data.swap16(); const frames = data.length / 4;
  const comm = Buffer.concat([Buffer.from('COMM'), Buffer.alloc(4), (function () { const c = Buffer.alloc(8); c.writeUInt16BE(2, 0); c.writeUInt32BE(frames, 2); c.writeUInt16BE(16, 6); return c; })(), ext80(44100), sowt ? Buffer.from('sowt\0\0') : Buffer.alloc(0)]);
  comm.writeUInt32BE(comm.length - 8, 4);
  const ssnd = Buffer.concat([Buffer.from('SSND'), Buffer.alloc(12), data]); ssnd.writeUInt32BE(data.length + 8, 4);
  const body = Buffer.concat([Buffer.from(sowt ? 'AIFC' : 'AIFF'), comm, ssnd]), head = Buffer.concat([Buffer.from('FORM'), Buffer.alloc(4)]); head.writeUInt32BE(body.length, 4);
  fs.writeFileSync(D + name, Buffer.concat([head, body]));
}
const bin = fs.readFileSync(SRC + 'test.bin'), cut = [0, G.T2i1, G.T3, G.T4, G.NF];
for (let k = 0; k < 4; k++) aiff('a' + (k + 1) + '.aiff', bin.subarray(cut[k] * 2352, cut[k + 1] * 2352));
aiff('a1-le.aifc', bin.subarray(0, cut[1] * 2352), true);
wav('hires.wav', 96000, 2, 24, 96000 * 6, hi.L, hi.R); wav('w48.wav', 48000, 2, 16, 48000 * 6, lo.L, lo.R); wav('odd.wav', 44100, 2, 16, 44100 * 4.5 + 100, lo.L, lo.R);
wav('mono.wav', 44100, 1, 16, 44100 * 5, sine(44100)); wav('sine.wav', 44100, 2, 16, 44100 * 10, sine(44100), sine(44100));
wav('r32.wav', 32000, 2, 16, 32000 * 5, lo.L, lo.R); wav('short.wav', 44100, 2, 16, 44100 * 2, lo.L, lo.R);
fs.writeFileSync(D + 'bad.mp3', Buffer.alloc(40000, 0x55));
let ff = true; try { cp.execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch (e) { ff = false; }
if (ff) {
  const run = function (args) { cp.execFileSync('ffmpeg', ['-y', '-loglevel', 'error'].concat(args)); };
  run(['-i', SRC + 'multi 01.wav', '-c:a', 'flac', D + 'a1.flac']); run(['-i', D + 'hires.wav', '-c:a', 'flac', '-sample_fmt', 's32', '-bits_per_raw_sample', '24', D + 'hires.flac']);
  run(['-i', D + 'sine.wav', '-c:a', 'libmp3lame', '-b:a', '192k', D + 'sine.mp3']); run(['-i', D + 'sine.wav', '-c:a', 'aac', '-b:a', '192k', D + 'sine.m4a']);
  run(['-i', D + 'sine.wav', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', D + 'sine48.m4a']);
}
console.log('written to test/tmp/audio:', fs.readdirSync(D).join(', ') + (ff ? '' : '   (ffmpeg not found: no FLAC, MP3 or M4A copies)'));
module.exports = { D: D, hi: hi, lo: lo, ffmpeg: ff };
