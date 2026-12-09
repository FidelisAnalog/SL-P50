// What the "processor stopped: no free software timer" stop records.   node test/trap-check.js
// The stop is forced: every delay slot that comes free is claimed here for a task that is not waiting on it, so the
// next task to ask for a delay finds none. Run twice: with all eight slots claimed, and with the eighth left free.
// The second shows the firmware stops with seven taken: its search (CPIR at 026D, then JP PO) also takes the stop
// when the one free slot is the last of the eight.
const { machine, boot, run } = require('./common.js');
let pass = 0, n = 0; const check = function (name, ok, got) { n++; if (ok) pass++; console.log((ok ? 'PASS ' : 'FAIL ') + name + '\n       ' + got); };
function force(slots) {
  const m = boot(machine()), mine = {}, fake = [0x38, 0x38, 0x40, 0x40, 0x48, 0x48, 0x60, 0x60]; let line = '';
  m.onLog = function (e) { if (e.kind === 'trap') line = e.text; };
  for (let i = 0; i < 20000 && !m.trap; i++) {
    for (let k = 0; k < slots; k++) if (mine[k] || !m.mem[0x8318 + k]) { mine[k] = 1; m.mem[0x8318 + k] = fake[k]; m.mem[0x832C + k] = 250; }
    run(m, 0.0002);
  }
  return { trap: m.trap, line: line };
}
const a = force(8), b = force(7), d = a.trap ? a.trap.detail : '';
check('The stop names the task that asked and the holder of each of the eight slots, in the notice and in the event log',
  !!a.trap && a.trap.why === 'no free software timer' && /^Asked by: [A-Z][a-z ]+\. Slots 1 to 8: /.test(d) && d.split(': ')[2].split(', ').length === 8 && !/free|unknown/.test(d) && a.line.indexOf(d) > 0, a.line || 'no stop');
check('With only the eighth slot free the firmware still stops', !!b.trap && / free$/.test(b.trap.detail), b.trap ? b.trap.detail : 'no stop');
console.log(pass + ' of ' + n + ' passed'); process.exit(pass === n ? 0 : 1);
