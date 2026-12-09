// Generate test images in test/tmp (about 80 MB): position-coded samples so playback can be checked sample for sample.
const fs = require('fs'), path = require('path'); const D = path.join(__dirname, 'tmp') + path.sep; fs.mkdirSync(D, { recursive: true });
const NF = 130 * 75;                                   // 2:10:00 of file
const T2i0 = 30 * 75, T2i1 = 32 * 75, T2i2 = 50 * 75, T3 = 70 * 75, T4 = 100 * 75;
function sample(F, i) { return [((F * 7 + i) % 30000) - 15000, (F % 30000) - 15000 || 1]; }
function silent(F) { return (F >= T2i0 && F < T2i1 + 40) || (F >= T4 && F < T4 + 100); }   // T2 pregap + 40 frames; first 100 frames of T4
function frame(F) { const b = Buffer.alloc(2352); if (!silent(F)) for (let i = 0; i < 588; i++) { const s = sample(F, i); b.writeInt16LE(s[0], i * 4); b.writeInt16LE(s[1], i * 4 + 2); } return b; }
const all = []; for (let F = 0; F < NF; F++) all.push(frame(F)); const bin = Buffer.concat(all);
fs.writeFileSync(D + 'test.bin', bin);
const t = f => String(f / 4500 | 0).padStart(2, '0') + ':' + String((f / 75 | 0) % 60).padStart(2, '0') + ':' + String(f % 75).padStart(2, '0');
fs.writeFileSync(D + 'test.cue', ['REM generated test image', 'FILE "test.bin" BINARY', '  TRACK 01 AUDIO', '    INDEX 01 00:00:00', '  TRACK 02 AUDIO', '    INDEX 00 ' + t(T2i0), '    INDEX 01 ' + t(T2i1), '    INDEX 02 ' + t(T2i2),
  '  TRACK 03 AUDIO', '    FLAGS PRE', '    PREGAP 00:02:00', '    INDEX 01 ' + t(T3), '  TRACK 04 AUDIO', '    INDEX 01 ' + t(T4), ''].join('\r\n'));
// the same disc as one WAV per track (pregap of track 2 at the end of track 1's file, the usual ripper layout)
function wav(buf) { const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + buf.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(44100, 24); h.writeUInt32LE(176400, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(buf.length, 40); return Buffer.concat([h, buf]); }
const cut = [0, T2i1, T3, T4, NF];
for (let k = 0; k < 4; k++) fs.writeFileSync(D + 'multi 0' + (k + 1) + '.wav', wav(bin.subarray(cut[k] * 2352, cut[k + 1] * 2352)));
fs.writeFileSync(D + 'multi.cue', ['FILE "multi 01.wav" WAVE', '  TRACK 01 AUDIO', '    INDEX 01 00:00:00', '  TRACK 02 AUDIO', '    INDEX 00 ' + t(T2i0), 'FILE "multi 02.wav" WAVE', '    INDEX 01 00:00:00', '    INDEX 02 ' + t(T2i2 - T2i1),
  'FILE "multi 03.wav" WAVE', '  TRACK 03 AUDIO', '    FLAGS PRE', '    PREGAP 00:02:00', '    INDEX 01 00:00:00', 'FILE "multi 04.wav" WAVE', '  TRACK 04 AUDIO', '    INDEX 01 00:00:00', ''].join('\n'));
// big-endian copy
const sw = Buffer.from(bin); sw.swap16(); fs.writeFileSync(D + 'moto.bin', sw); fs.writeFileSync(D + 'moto.cue', fs.readFileSync(D + 'test.cue', 'latin1').replace('"test.bin" BINARY', '"moto.bin" MOTOROLA'));
// a plain data image
fs.writeFileSync(D + 'data.iso', Buffer.alloc(2048 * 75 * 60, 0x55));
console.log('written', fs.readdirSync(D).join(', '));
module.exports = { NF, T2i0, T2i1, T2i2, T3, T4, sample, silent };
