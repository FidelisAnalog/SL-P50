#!/usr/bin/env python3
"""Disc art seen through the door window. Label designs drawn from photos of early discs: the black triangle and the
target in three colourings. One drawing holds them all, each in a group marked data-d="name"; the page shows one and spins it.
Transparent background.   render(logo_svg) -> SVG text
usage: python3 disc.py [out.svg] [path/to/CDDAlogo.svg]"""
import os, re, sys
from geometry import pid, DISC_VIEW, DISC_ART_R

# Drawn from photos of real discs: layout and tones, the Compact Disc logo, no titles and no label marks.
# Positions are in disc radii from the centre, x to the right and y down, as the photos were measured.
BLACK, WHITE_INK = '#0b0b0d', '#e9ebee'

def _xy(x, y):
    return (DISC_VIEW / 2.0 + x * DISC_ART_R, DISC_VIEW / 2.0 + y * DISC_ART_R)

def _len(v):
    return v * DISC_ART_R

def _poly(pts, fill):
    return '<path d="M %s Z" fill="%s"/>' % (' L '.join('%.1f %.1f' % _xy(*q) for q in pts), fill)

def _rect(x0, y0, x1, y1, fill, extra=''):
    (ax, ay), (bx, by) = _xy(x0, y0), _xy(x1, y1)
    return '<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" fill="%s"%s/>' % (ax, ay, bx - ax, by - ay, fill, extra)

def _ring(r, fill='none', stroke=None, width=0.0, extra=''):
    c = DISC_VIEW / 2.0
    st = ' stroke="%s" stroke-width="%.1f"' % (stroke, _len(width)) if stroke else ''
    return '<circle cx="%.1f" cy="%.1f" r="%.1f" fill="%s"%s%s/>' % (c, c, _len(r), fill, st, extra)

LOGO_W, LOGO_H = 437.33334, 268.0                                            # CDDAlogo.svg's own drawing area; its artwork fills it

def _logo_def(d, logo_svg):
    """The artwork of CDDAlogo.svg (the same file the control panel's door uses), kept once and inked by whoever uses it."""
    m = re.search(r'<g[^>]*transform="matrix.*?</g></g>', logo_svg, re.S)
    assert m, 'CDDAlogo.svg: artwork group not found'
    art = re.sub(r'\s+id="[^"]*"', '', m.group(0)).replace('fill:#000000', 'fill:currentColor')
    return '<g id="%s">%s</g>' % (d('cd'), art)

def _disc_mark(d, x0, x1, cy, ink):
    """The Compact Disc Digital Audio logo, as wide as x0..x1 and centred on height cy."""
    (ax, ay) = _xy(x0, cy); k = _len(x1 - x0) / LOGO_W
    return '<use href="#%s" transform="translate(%.1f %.1f) scale(%.5f)" style="color:%s"/>' % (d('cd'), ax, ay - LOGO_H * k / 2, k, ink)

def _shield_mark(cx, cy, w, h, ink, ground):
    """Stand-in for a label's mark: a shield outline, a ground-coloured inner shield, a solid centre."""
    (x, y) = _xy(cx, cy); W, H = _len(w) / 2, _len(h) / 2
    d = 'M %.1f %.1f Q 0 %.1f %.1f %.1f C %.1f %.1f %.1f %.1f 0 %.1f C %.1f %.1f %.1f %.1f %.1f %.1f Z' % (
        -W, -0.76 * H, -1.05 * H, W, -0.76 * H, 1.05 * W, 0.2 * H, 0.6 * W, 0.7 * H, H, -0.6 * W, 0.7 * H, -1.05 * W, 0.2 * H, -W, -0.76 * H)
    return ('<g transform="translate(%.1f %.1f)"><path d="%s" fill="%s"/><path d="%s" fill="%s" transform="scale(0.8)"/>'
            '<path d="%s" fill="%s" transform="scale(0.5)"/></g>') % (x, y, d, ink, d, ground, d, ink)

def _small_print(r, height, ink, seed):
    """A band of fake small print round the disc at radius r: dashes of uneven width in word-like groups."""
    import math, random
    rnd = random.Random(seed); circ = 2 * math.pi * _len(r); h = _len(height); dash = []; total = 0.0
    while True:
        word = []
        for _ in range(rnd.randint(2, 10)):
            word += [round(h * rnd.choice((0.2, 0.34, 0.34, 0.42, 0.42, 0.5)), 1), round(h * 0.2, 1)]
        word[-1] = round(h * 0.7, 1)
        if total + sum(word) > circ: break
        dash += word; total += sum(word)
    dash[-1] = round(dash[-1] + circ - total, 1)
    return _ring(r, stroke=ink, width=height, extra=' stroke-dasharray="%s"' % ' '.join('%g' % v for v in dash))

def _centre(paint_to):
    """The middle of the disc: clear plastic, dark against the player's inside, out to where the print starts; then the hole."""
    return '\n '.join([_ring(paint_to, fill='#15161a'), _ring(paint_to * 0.8, stroke='#4a4d53', width=0.006),
                       _ring(min(paint_to * 0.62, 0.2), fill='#2b2d32'), _ring(0.125, fill='#0c0d0f')])

def _triangle(d):
    # Measured from a photo, in radii of the whole disc. The silver stops at 0.917; outside it the disc is black to its
    # edge. The triangle's upright side runs through the centre and its sloping sides are at 45 degrees, meeting that
    # black rim, so the triangle and the rim are one black shape. Outside each sloping side, after a hairline of silver,
    # run three stripes, each thinner and further from the last.
    k = 0.9284                                                               # the photo was first measured against the silver's edge
    o = [_ring(0.9585, stroke=BLACK, width=0.087)]                           # the black rim, 0.915 out past the edge
    o.append(_poly([(0, -1.011 * k), (0, 1.011 * k), (1.011 * k, 0)], BLACK))
    for a, b in ((0.019, 0.058), (0.081, 0.111), (0.144, 0.160)):            # across the stripe, along x, from the sloping side's line
        ca, cb = (1 + a) * k, (1 + b) * k
        o.append(_poly([(ca - 1.3, -1.3), (cb - 1.3, -1.3), (cb + 0.3, 0.3), (ca + 0.3, 0.3)], BLACK))   # above
        o.append(_poly([(ca - 1.3, 1.3), (cb - 1.3, 1.3), (cb + 0.3, -0.3), (ca + 0.3, -0.3)], BLACK))   # below
    o.append(_rect(-0.352 * k, -0.823 * k, -0.252 * k, -0.715 * k, BLACK, ' rx="%.1f"' % _len(0.02)))              # the two marks, top left
    o.append('<circle cx="%.1f" cy="%.1f" r="%.1f" fill="#d3d6da"/>' % (_xy(-0.302 * k, -0.769 * k) + (_len(0.028),)))
    (bx, by), (cx, cy) = _xy(-0.21 * k, -0.806 * k), _xy(-0.035 * k, -0.723 * k)
    o.append('<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" fill="none" stroke="%s" stroke-width="%.1f"/>' % (bx, by, cx - bx, cy - by, BLACK, _len(0.011)))
    for n in range(3): o.append(_rect((-0.19 + 0.05 * n) * k, -0.787 * k, (-0.155 + 0.05 * n) * k, -0.742 * k, BLACK))
    o.append(_disc_mark(d, 0.404, 0.745, -0.003, WHITE_INK))
    o.append(_centre(0.348))
    return '\n '.join(o)

def _target(d, face, accent, mark='#1b1b1d', ink='#1b1b1d', seed=7):
    # Measured from a photo, in radii of the whole disc. Paint out to a ring at 0.868; bare silver outside the ring with a
    # band of small print at 0.92 to 0.96; then the clear edge of the disc, which shows dark. A row of blocks across the
    # middle, in pairs either side of where the two marks sit; a block on the ring at top, bottom, left and right.
    hh = 0.0413                                                              # half the height of a block
    o = [_small_print(0.94, 0.028, ink, seed), _ring(0.985, stroke='#16171a', width=0.034),
         _ring(0.868, fill=face), _ring(0.868, stroke=accent, width=0.03)]
    for x0, x1 in ((0.214, 0.292), (0.304, 0.379), (0.656, 0.734), (0.747, 0.823), (0.853, 0.957)):
        o.append(_rect(x0, -hh, x1, hh, accent)); o.append(_rect(-x1, -hh, -x0, hh, accent))
    o.append(_rect(-hh, -0.957, hh, -0.853, accent)); o.append(_rect(-hh, 0.853, hh, 0.957, accent))
    o.append(_shield_mark(-0.515, 0.005, 0.189, 0.219, mark, face))            # mark: the ink of the two marks on the paint; ink: the small print on the silver
    o.append(_disc_mark(d, 0.401, 0.631, 0.010, mark))
    o.append(_centre(0.199))
    return '\n '.join(o)

# The page smears the spinning disc by stacking faint copies. Mixed as screen values that comes out too dark; a real blur
# mixes light. So each copy goes through "light" (screen value to light) and the stack through "screen" (back again).
BLEND = 2.2

DESIGNS = [('triangle', 'Triangle', lambda d: _triangle(d)),
           ('target-red', 'Target, red on grey', lambda d: _target(d, '#b6b8bc', '#c9391f')),
           ('target-yellow', 'Target, purple on yellow', lambda d: _target(d, '#d8d046', '#7a5ca6')),
           ('target-blue', 'Target, red on light blue', lambda d: _target(d, '#93d0d6', '#cf3d28', mark='#c6e8eb'))]

def render(logo_svg):
    V, R = DISC_VIEW, float(DISC_ART_R)
    d = lambda n: pid('dc-' + n)
    groups = '\n'.join('<g data-d="%s" clip-path="url(#%s)">\n %s\n</g>' % (name, d('clip'), draw(d)) for name, _, draw in DESIGNS)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {V} {V}">
<defs>
 <radialGradient id="{d("silver")}" cx="40%" cy="36%" r="78%">
  <stop offset="0" stop-color="#eef1f3"/><stop offset="0.45" stop-color="#ccd0d4"/>
  <stop offset="0.8" stop-color="#b0b4b9"/><stop offset="1" stop-color="#90949a"/>
 </radialGradient>
 <clipPath id="{d("clip")}"><circle cx="500" cy="500" r="{R}"/></clipPath>
 {_logo_def(d, logo_svg)}
 <filter id="{d("light")}" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1"><feComponentTransfer>
  <feFuncR type="gamma" exponent="{BLEND}"/><feFuncG type="gamma" exponent="{BLEND}"/><feFuncB type="gamma" exponent="{BLEND}"/></feComponentTransfer></filter>
 <filter id="{d("screen")}" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1"><feComponentTransfer>
  <feFuncR type="gamma" exponent="{1 / BLEND:.5f}"/><feFuncG type="gamma" exponent="{1 / BLEND:.5f}"/><feFuncB type="gamma" exponent="{1 / BLEND:.5f}"/></feComponentTransfer></filter>
</defs>
<circle cx="500" cy="500" r="{R}" fill="url(#{d("silver")})"/>
{groups}
<circle cx="500" cy="500" r="{R}" fill="none" stroke="#6c7076" stroke-width="3"/>
</svg>"""


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'disc.svg'
    logo = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'ref', 'CDDAlogo.svg')
    svg = render(open(logo, encoding='utf-8').read())
    open(out, 'w', encoding='utf-8').write(svg)
    print(out, len(svg), 'characters')
