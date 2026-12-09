// What the firmware does with a disc at the limits the page enforces.   node test/limits-check.js
// Discs with no sound, laid out as a disc made from loose files is (2 s before track 1, no gaps between tracks).
// Checked (a failure here fails the run): the contents table reads in exactly at 99 tracks, at 74 minutes and with the
// lead-out at 80:00:00; on the 99-track and 74-minute discs the last track can be cued and play runs off the end and
// returns to track 1.
// Recorded, not checked: how long the firmware takes to cue tracks that start late on an 80-minute disc. In this
// emulation a target past about 72 minutes is slow or is not reached. Whether that is the firmware (written when discs
// ran to 74 minutes) or the mechanism model's geometry is not established.
const { machine, hx } = require('./common.js');
const run = function (m, s) { m.run(Math.round(s * m.CLOCK)); };
const key = function (m, c) { m.keyDown(c); run(m, 0.12); m.keyUp(c); run(m, 0.12); };
const digits = function (m, n) { key(m, 0x80 + ((n / 10) | 0)); key(m, 0x80 + n % 10); };
const un = function (b) { return (b >> 4) * 10 + (b & 15); };
const msf = function (f) { return [f / 4500 | 0, (f / 75 | 0) % 60, f % 75].map(function (v) { return String(v).padStart(2, '0'); }).join(':'); };
const STANDBY = 0x24, MON = 0x22, STOP = 0x20, CLEAR = 0x94;
const disc = function (lengths) { return lengths.map(function (len, i) { return { len: len, pregap: i ? 0 : 150 }; }); };
const equal = function (n, total) { const each = Math.floor((total - 150) / n); return disc(Array(n - 1).fill(each).concat([total - 150 - each * (n - 1)])); };

function boot(tracks) { const m = machine(), d = m.loadDisc(tracks); run(m, 6); for (let i = 0; i < 600 && (m.mode() & 0xF0) !== 0x30 && (m.mode() & 0xF0) !== 0x90; i++) run(m, 0.05); run(m, 0.5); return { m: m, d: d }; }
function contents(m, d) {
  const mem = m.mem, n = d.tracks.length, lead = [0x8132, 0x8133, 0x8134].map(function (a) { return hx(mem[a]); }).join(':');
  let wrong = ''; for (let i = 0; i < n && !wrong; i++) { const got = [0x8000 + i, 0x8064 + i, 0x80C8 + i].map(function (a) { return hx(mem[a]); }).join(':'); if (got !== msf(d.tracks[i].start)) wrong = 'track ' + (i + 1) + ' start read as ' + got + ', disc has ' + msf(d.tracks[i].start); }
  return { ok: un(mem[0x812C]) === 1 && un(mem[0x812F]) === n && lead === msf(d.leadOut) && !wrong, text: 'first ' + un(mem[0x812C]) + ', last ' + un(mem[0x812F]) + ', lead-out ' + lead + (wrong ? '; ' + wrong : '; every track start matches') };
}
// standby on a track: seconds until the firmware is in standby, on target, with the subcode in that track; null if not within the wait
function cue(m, track, wait) { key(m, STOP); key(m, CLEAR); digits(m, track); key(m, STANDBY); for (let s = 0.5; s <= wait; s += 0.5) { run(m, 0.5); const q = m.world.lastQ; if ((m.mode() & 0xF0) === 0x40 && q && un(q.tno) === track && (m.mem[0x8180] & 0x20)) return s; } return null; }

let bad = 0; const say = function (ok, text) { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + text); };
for (const [name, tracks] of [['99 tracks (98 of 44 s, last of 15 s)', disc(Array(98).fill(75 * 44).concat([75 * 15]))], ['74 minutes, 10 tracks', equal(10, 74 * 4500)]]) {
  const b = boot(tracks), m = b.m, d = b.d, last = tracks.length, c = contents(m, d);
  const t = cue(m, last, 40); key(m, MON); run(m, d.tracks[last - 1].len / 75 + 10); const q = m.world.lastQ, ended = (m.mode() & 0xF0) === 0x30 && q && un(q.tno) === 1;
  say(c.ok && t !== null && ended && !m.trap && !m.stats.badWrites && !m.stats.unknownIO, name + ', lead-out ' + msf(d.leadOut));
  console.log('       contents: ' + c.text + '\n       last track (starts ' + msf(d.tracks[last - 1].start) + ') cued in ' + (t === null ? 'NOT within 40 s' : t.toFixed(1) + ' s') + '; played off the end: mode ' + hx(m.mode()) + ' at track ' + (q ? hx(q.tno) : '--') + '; trap ' + (m.trap ? m.trap.why : 'none'));
}
{
  const b = boot(equal(10, 80 * 4500)), c = contents(b.m, b.d);
  say(c.ok && !b.m.trap, 'lead-out at 80:00:00, 10 tracks: contents read'); console.log('       contents: ' + c.text);
  console.log('Recorded, not checked: time to cue each track of that disc from stop (40 s allowed)');
  for (let k = 2; k <= 10; k++) { const t = cue(b.m, k, 40); console.log('       track ' + String(k).padStart(2) + ' starts ' + msf(b.d.tracks[k - 1].start) + ': ' + (t === null ? 'not reached within 40 s (mode ' + hx(b.m.mode()) + ', subcode at track ' + (b.m.world.lastQ ? hx(b.m.world.lastQ.tno) + ' ' + b.m.world.lastQ.abs.map(hx).join(':') : '--') + ')' : t.toFixed(1) + ' s')); }
}
process.exit(bad ? 1 : 0);
