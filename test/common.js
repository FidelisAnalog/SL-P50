const fs = require('fs'), path = require('path'); const SRC = path.join(__dirname, '..', 'src', 'engine');
const Z80 = require(path.join(SRC, 'z80core.js')), SLP = require(path.join(SRC, 'machine.js')), IMG = require(path.join(SRC, 'image.js')), TESTS = require(path.join(SRC, 'tests.js'));
const rom = new Uint8Array(Buffer.concat([fs.readFileSync(path.join(__dirname, '..', 'rom', '0_1.BIN')), fs.readFileSync(path.join(__dirname, '..', 'rom', '1_1.BIN'))]));
const TMP = path.join(__dirname, 'tmp') + path.sep;
// cue sheet + files on disk -> { d: layout for M.loadDisc, pcm: sample source }
function load(cuePath) {
  const dir = path.dirname(cuePath) + path.sep, cue = IMG.parseCue(fs.readFileSync(cuePath, 'utf8')), info = {}, fds = [];
  cue.files.forEach(function (f) { const p = dir + f.name, st = fs.statSync(p); let off = 0; if (f.type === 'WAVE') { const h = Buffer.alloc(4096), fd = fs.openSync(p, 'r'); fs.readSync(fd, h, 0, 4096, 0); fs.closeSync(fd); off = IMG.wavInfo(new Uint8Array(h), st.size).dataOffset; } info[IMG.base(f.name)] = { bytes: st.size, dataOffset: off }; fds.push(fs.openSync(p, 'r')); });
  const d = IMG.buildDisc(cue, info), read = function (k, o, n) { const b = Buffer.alloc(n), got = fs.readSync(fds[k], b, 0, n, o); return new Uint8Array(b.buffer, b.byteOffset, got); };
  return { d: d, pcm: IMG.makePcm(d.segs, read) };
}
const hx = function (x) { return x.toString(16).padStart(2, '0'); };
function machine() { return SLP(Z80, rom); }
function run(m, s) { m.run(Math.round(s * m.CLOCK)); }
function key(m, c) { m.keyDown(c); run(m, 0.12); m.keyUp(c); run(m, 0.12); }
function boot(m) { run(m, 6); while ((m.mode() & 0xF0) !== 0x30 && (m.mode() & 0xF0) !== 0x90) run(m, 0.05); run(m, 0.5); return m; }
module.exports = { fs, path, Z80, SLP, IMG, TESTS, rom, TMP, load, hx, machine, run, key, boot };
