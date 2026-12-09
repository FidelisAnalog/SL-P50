#!/usr/bin/env python3
"""Disc art seen through the door window: silver mirror disc, one black triangle on one half,
mirror band and centre hole. Transparent background; the page spins it.   render() -> SVG text
usage: python3 disc.py [out.svg]"""
import sys
from geometry import pid, DISC_VIEW, DISC_ART_R

def render():
    V, R = DISC_VIEW, float(DISC_ART_R)
    C = V / 2.0
    d = lambda n: pid('dc-' + n)
    tri = 'M %.1f %.1f L %.1f %.1f L %.1f %.1f Z' % (C + 40, C - R, C + 40, C + R, C + R, C)   # near-vertical edge, apex at the rim
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {V} {V}">
<defs>
 <radialGradient id="{d("silver")}" cx="40%" cy="36%" r="78%">
  <stop offset="0" stop-color="#eef1f3"/><stop offset="0.45" stop-color="#ccd0d4"/>
  <stop offset="0.8" stop-color="#b0b4b9"/><stop offset="1" stop-color="#90949a"/>
 </radialGradient>
 <radialGradient id="{d("mirror")}" cx="45%" cy="40%" r="60%">
  <stop offset="0" stop-color="#e7eaed"/><stop offset="1" stop-color="#9ea2a8"/>
 </radialGradient>
 <clipPath id="{d("clip")}"><circle cx="500" cy="500" r="{R}"/></clipPath>
</defs>
<g clip-path="url(#{d("clip")})">
 <circle cx="500" cy="500" r="{R}" fill="url(#{d("silver")})"/>
 <path d="{tri}" fill="#0b0b0d"/>
 <circle cx="500" cy="500" r="{R}" fill="none" stroke="#ffffff" stroke-width="2" opacity="0.18"/>
</g>
<circle cx="500" cy="500" r="150" fill="url(#{d("mirror")})"/>
<circle cx="500" cy="500" r="150" fill="none" stroke="#8d9196" stroke-width="2"/>
<circle cx="500" cy="500" r="40" fill="#2f3237" stroke="#1f2125" stroke-width="2"/>
<circle cx="500" cy="500" r="{R}" fill="none" stroke="#6c7076" stroke-width="3"/>
</svg>'''


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'disc.svg'
    svg = render()
    open(out, 'w', encoding='utf-8').write(svg)
    print(out, len(svg), 'characters')
