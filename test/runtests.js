// The self-test scenarios (the same list the page runs), from the command line.   node test/runtests.js
const { TESTS, machine } = require('./common.js');
const tests = TESTS(machine); let pass = 0; const t0 = Date.now();
for (const t of tests) { let r; try { r = t.fn(); } catch (e) { r = { ok: false, got: 'EXCEPTION ' + e.stack }; } if (r.ok) pass++; console.log((r.ok ? 'PASS ' : 'FAIL ') + t.name + '\n       ' + r.got); }
console.log(pass + ' of ' + tests.length + ' passed in ' + (Date.now() - t0) + ' ms'); process.exit(pass === tests.length ? 0 : 1);
