#!/usr/bin/env python3
"""Panel geometry gate.   python3 test/geometry-gate.py [--accept]

Renders both panels from panels/ and compares their geometry (tools/geomdump.py) with the approved
earlier panels, recorded in test/baseline/*_v6.geom.txt. The only differences allowed are the ones recorded
in test/baseline/*.expected.diff, each of which is a deliberate change:

  top      the six VU legends moved from dominant-baseline to the alphabetic baseline (same position)
  control  two unused gradients removed; the door window became a clipped hole (clip path added,
           the dead window fill removed, the glass overlay drawn by the generator); the eleven LEDs
           are filled in their own colour instead of being recoloured from CSS
           the surround of the on-line keys is shaded as three raised surfaces inside the one unchanged
           outline: the sloped part round the keys, the level rail up the right of the fader, and the
           dark band where the height drops (two gradients and two rectangles added, the outline
           stroked as a path of its own)

--accept rewrites the expected diffs from the current output. Read the diff before using it."""
import difflib, os, sys
here = os.path.dirname(os.path.abspath(__file__)); v7 = os.path.dirname(here)   # the repository root
sys.path[:0] = [os.path.join(v7, 'panels'), os.path.join(v7, 'tools')]
import top_panel, control_panel, geomdump

logo = open(os.path.join(v7, 'ref', 'CDDAlogo.svg'), encoding='utf-8').read()
ok = True
for name, svg in (('top', top_panel.render()), ('ctl', control_panel.render(logo))):
    base = open(os.path.join(here, 'baseline', name + '_v6.geom.txt'), encoding='utf-8').read().split('\n')
    if base and base[-1] == '': base.pop()
    now = geomdump.dump_text(svg)
    diff = '\n'.join(difflib.unified_diff(base, now, 'baseline', 'now', lineterm='', n=0)) + '\n'
    exp_path = os.path.join(here, 'baseline', name + '.expected.diff')
    if '--accept' in sys.argv:
        open(exp_path, 'w', encoding='utf-8').write(diff); print(name, 'expected diff written')
        continue
    exp = open(exp_path, encoding='utf-8').read()
    same = diff == exp
    ok = ok and same
    print('%-4s %d elements in the baseline, %d now: %s' % (name, len(base), len(now), 'only the recorded differences' if same else 'UNEXPECTED DIFFERENCE'))
    if not same:
        print('\n'.join(difflib.unified_diff(exp.split('\n'), diff.split('\n'), 'expected', 'got', lineterm='', n=1)))
sys.exit(0 if ok else 1)
