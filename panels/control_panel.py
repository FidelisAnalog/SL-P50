#!/usr/bin/env python3
"""SL-P50P control panel: CD door, keypad, jog dial, fader start, fader, on-line keys.   render(logo_svg) -> SVG text

The geometry is the approved HD v4 panel, unchanged: every feature sits at its trace x plus OX.
What the page drives carries its own id, class and (for keys) scan code. LEDs are drawn unlit;
the page lights them with the class slp-on. The door window is a real hole: the four shapes that
lie over it are clipped, so the disc layered behind the panel shows through.
usage: python3 control_panel.py [out.svg] [path/to/CDDAlogo.svg]"""
import math, os, re, sys
from geometry import (pid, CTL_W as W, CTL_H as H, OX, KEYPAD, ONLINE_KEYS, OPEN_KEY, KEY_COLS, KEY_ROWS, KEY_B, KEY_C,
                      JOG, FADER_SCALE, FADER_INF_Y, FADER_KNOB, FADER_SLOT, WINDOW_PATH)

LED_ON = '#e8961e'


def logo_group(logo_svg):
    """The artwork group of CDDAlogo.svg, recoloured to silkscreen."""
    m = re.search(r'<g[^>]*transform="matrix.*?</g></g>', logo_svg, re.S)
    assert m, 'CDDAlogo.svg: artwork group not found'
    art = re.sub(r'\s+id="[^"]*"', '', m.group(0))          # the drawing program's ids (g10, path14 ...) are not ours to put in a page
    return art.replace('#000000', '#d2d6dc')


def render(logo_svg):
    el, door = [], []
    E = el.append
    G = lambda n: 'url(#%s)' % pid('cp-' + n)
    K = lambda *names: ' class="%s"' % ' '.join(pid(n) for n in names)

    def rbot(x, y, w, h, r):          # rectangle with the two bottom corners rounded
        x = x + OX
        return f'M {x} {y} L {x+w} {y} L {x+w} {y+h-r} Q {x+w} {y+h} {x+w-r} {y+h} L {x+r} {y+h} Q {x} {y+h} {x} {y+h-r} Z'

    def rtop(x, y, w, h, r):          # rectangle with the two top corners rounded
        x = x + OX
        return f'M {x} {y+r} Q {x} {y} {x+r} {y} L {x+w-r} {y} Q {x+w} {y} {x+w} {y+r} L {x+w} {y+h} L {x} {y+h} Z'

    def T(x, y, s, size=33, bold=False, anchor='middle'):
        b = ' font-weight="700"' if bold else ''
        E(f'<text x="{x+OX:.1f}" y="{y+0.32*size:.1f}" text-anchor="{anchor}" font-size="{size}"{b}{K("cpl")}>{s}</text>')

    def key(code, name, x, y, w, h):  # flat square key: soft shadow, then the face, which is the hit target
        x = x + OX
        E(f'<rect x="{x}" y="{y}" width="{w}" height="{h}"{K("kshadow")}/>')
        E(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{G("keyFace")}" stroke="#17171a" stroke-width="2"'
          f'{K("hit", "key")} data-code="{code}" role="button" tabindex="0" aria-label="{name}"/>')

    def pushbtn(x, y, w, h, attrs):   # square metal pushbutton in a recessed cutout
        x = x + OX; c = 6
        E(f'<rect x="{x-c}" y="{y-c}" width="{w+2*c}" height="{h+2*c}" fill="{G("cutout")}" stroke="#0d0d10" stroke-width="2"/>')
        E(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{G("btnMetal")}" stroke="#5a5b61" stroke-width="1.2"{attrs}/>')

    def led(name, x, y):              # standard rectangle LED, 40 x 16
        E(f'<rect id="{pid(name)}" x="{x+OX}" y="{y}" width="40" height="16" rx="2" fill="{LED_ON}" stroke="#7a4a05" stroke-width="1"{K("led")}/>')

    def barled(name, x, y):           # button indicator bar, 71 x 8
        E(f'<rect id="{pid(name)}" x="{x+OX}" y="{y}" width="71" height="8" rx="2" fill="{LED_ON}" stroke="#2a2d30" stroke-width="1"{K("led")}/>')

    def wf(d): E(f'<path d="{d}" fill="#f2f5f8"/>')                 # white glyph, x already offset by the caller

    def wsr(x, y, w, h): E(f'<rect x="{x+OX}" y="{y}" width="{w}" height="{h}" fill="#f2f5f8"/>')

    # ===== the shapes that lie over the door window (clipped so the window is a hole) =====
    door.append(f'<rect width="{W}" height="{H}" fill="{G("panelBg")}"/>')
    door.append(f'<path d="{rbot(57,29,1174,1004,23)}" fill="#111115" stroke="#15151a" stroke-width="2.5"/>')        # door gap
    door.append(f'<path d="{rbot(68,41,1152,980,20)}" fill="{G("doorFace")}" stroke="#2c2c33" stroke-width="2"/>')  # door
    door.append(f'<rect x="{109+OX}" y="324" width="1070" height="575" rx="6" fill="{G("glassGrad")}" stroke="#0c0c10" stroke-width="2.5"/>')  # blacked-out glass

    # ===== CD door: logo, open button and LED =====
    lsc = 93 / 437.33334              # logo viewBox 437.33 x 268 -> the 93 x 57 logo area
    E(f'<g transform="translate({1041+OX},375) scale({lsc:.5f})">{logo_group(logo_svg)}</g>')
    code, name, x, y, w, h = OPEN_KEY
    pushbtn(x, y, w, h, f'{K("hit", "key")} data-code="{code}" role="button" tabindex="0" aria-label="{name}"')
    led('led-open', 263, 1078); T(281, 1117, 'open', 34)

    # ===== keypad =====
    E(f'<rect x="{1319+OX}" y="29" width="653" height="1004" fill="{G("wellGrad")}" stroke="#17171b" stroke-width="2"/>')
    for k in KEYPAD: key(*k)
    T(1424, 108, 'start', 32, bold=True); T(1573, 108, 'actual', 32, bold=True)
    T(1721, 108, 'track', 32, bold=True); T(1870, 108, 'disc', 32, bold=True)
    wf(f'M {1370+OX} 285 L {1401+OX} 268 L {1401+OX} 283 L {1429+OX} 283 L {1429+OX} 288 L {1401+OX} 288 L {1401+OX} 301 Z')
    wf(f'M {1624+OX} 284.5 L {1592+OX} 266 L {1592+OX} 281 L {1566+OX} 281 L {1566+OX} 286 L {1592+OX} 286 L {1592+OX} 299 Z')
    (c1, c2, c3), ry = KEY_COLS, KEY_ROWS
    dxo, dyo = 0.202 * KEY_B[0], 0.286 * KEY_B[1]
    for kx, ky, s in [(c1, ry[1], '7'), (c2, ry[1], '8'), (c3, ry[1], '9'), (c1, ry[2], '4'), (c2, ry[2], '5'), (c3, ry[2], '6'),
                      (c1, ry[3], '1'), (c2, ry[3], '2'), (c3, ry[3], '3')]:
        T(kx + dxo, ky + dyo, s, 40)
    T(c1 + 0.501 * KEY_C[0], ry[4] + 0.330 * KEY_C[1], '0', 40); T(c3 + 0.248 * KEY_B[0], ry[4] + 0.370 * KEY_B[1], 'C', 40)
    T(1874, 729, 'search', 34)
    for cx, name in ((1424, 'led-start'), (1573, 'led-actual'), (1721, 'led-track'), (1870, 'led-disc')): barled(name, cx - 35.5, 55)
    barled('led-mon', 1615, 882); barled('led-standby', 1840, 882)
    led('led-slow', 1810, 649); led('led-fast', 1896, 649)
    T(1830, 628, 'slow', 33); T(1918, 627, 'fast', 33)
    T(1495, 208, 'location', 33); T(1756, 208, 'remain', 33); T(1856, 208, 'time', 33)
    T(1424, 861, 'stop', 33); T(1613, 861, 'monitor', 33); T(1716, 861, 'play', 33); T(1879, 861, 'standby', 33)
    wsr(1405.5, 943.5, 29, 27)
    wf(f'M {1629+OX} 943.5 L {1629+OX} 970.5 L {1667+OX} 957 Z')
    wsr(1857, 943.5, 11, 27); wsr(1880, 943.5, 11, 27)

    # ===== jog dial (brushed metal). The page drags the disc and rotates the finger grip about the dial centre =====
    jx = JOG['cx'] + OX
    E(f'<circle cx="{jx}" cy="{JOG["cy"]}" r="{JOG["bezel_r"]}" fill="{G("dialBezel")}" stroke="#0e0e10" stroke-width="2"/>')
    E(f'<circle id="{pid("jogDisc")}" cx="{jx}" cy="{JOG["cy"]}" r="{JOG["disc_r"]}" fill="{G("dialMetal")}" stroke="#55555c" stroke-width="1.5"{K("hit", "drag")}/>')
    E(f'<circle id="{pid("jogFinger")}" cx="{JOG["finger_cx"]+OX}" cy="{JOG["finger_cy"]}" r="{JOG["finger_r"]}" fill="{G("sphere")}" stroke="#44444a" stroke-width="1.5"/>')
    for k in range(10):
        a = math.radians(17.4 + k * 36)
        E(f'<circle cx="{jx + JOG["dot_r"]*math.cos(a):.1f}" cy="{JOG["cy"] + JOG["dot_r"]*math.sin(a):.1f}" r="4.5" fill="#dfe4ea"/>')

    # ===== fader start =====
    pushbtn(2585, 83, 115, 55, f' id="{pid("fstartBtn")}"{K("hit", "push")} role="button" tabindex="0" aria-label="fader start" aria-pressed="false"')
    T(2603, 169, 'fader', 33); T(2693, 170, 'start', 33)
    led('led-fstart', 2626, 246)
    T(2626, 195, 'off', 27); T(2693, 197, 'on', 27)
    E(f'<path d="M {2690+OX} 208 L {2690+OX} 217 L {2644+OX} 217 L {2644+OX} 241" fill="none"{K("wthin")}/>')

    # ===== fader: slot, scale on the chassis, then the knob on top as one sliding group =====
    s = FADER_SLOT
    E(f'<rect x="{s["x"]+OX}" y="{s["y"]}" width="{s["w"]}" height="{s["h"]}" rx="9" fill="{G("slotGrad")}" stroke="#0c0c0e" stroke-width="1.5"/>')
    numc = {'+10': (2758, 132), '+5': (2764, 201), '0': (2764, 270), '5': (2764, 340), '10': (2758, 411), '15': (2758, 481),
            '20': (2757, 551), '25': (2756, 620), '30': (2757, 691), '40': (2757, 776), '50': (2756, 802)}
    for lab, _db, y in FADER_SCALE + [('∞', None, FADER_INF_Y)]:
        E(f'<line x1="{2778+OX}" y1="{y}" x2="{2831+OX}" y2="{y}"{K("wtick")}/>')
        if lab == '∞': T(2756, 828, '∞', 41)
        elif lab[0] == '+': cx, cy = numc[lab]; T(cx, cy, lab[1:], 26); T(2731, cy, '+', 26)
        else: cx, cy = numc[lab]; T(cx, cy, lab, 26)
    ys = [y for lab, _db, y in FADER_SCALE if lab != '50']                # four minor ticks per gap from +10 down to 40
    for a, b in zip(ys[:-1], ys[1:]):
        for m in range(1, 5):
            ym = a + (b - a) * m / 5.0
            E(f'<line x1="{2786+OX}" y1="{ym:.1f}" x2="{2831+OX}" y2="{ym:.1f}"{K("wmtick")}/>')
    k = FADER_KNOB
    E(f'<g id="{pid("faderKnob")}"{K("hit", "drag")}>')
    E(f'<rect x="{k["x"]+OX}" y="{k["y"]}" width="{k["w"]}" height="{k["h"]}"{K("kshadow")}/>')
    E(f'<rect x="{k["x"]+OX}" y="{k["y"]}" width="{k["w"]}" height="{k["h"]}" fill="{G("knobGrad")}" stroke="#17171a" stroke-width="2"/>')
    E(f'<line x1="{k["x"]+OX}" y1="{k["line_y"]}" x2="{k["x"]+k["w"]+OX}" y2="{k["line_y"]}" stroke="#c9ced4" stroke-width="2.5"/>')
    E('</g>')
    T(2767, 100, 'dB', 34, anchor='end')

    # ===== on-line: the raised surround, key wells, keys =====
    # One outline, three surfaces, all standing above the panel (heights from the player, as JP describes them):
    #   the rectangle round the two keys slopes: 3-4 mm proud along its top edge, 1-2 mm along its bottom edge, and that
    #     surface carries on to the right, under the end of the rail;
    #   the long rail up the right of the fader is level and nearly 10 mm proud;
    #   the short dark band across the rail's lower end is the drop from the one height to the other.
    # Shaded so that higher is lighter: the rail lightest and even, the sloped part a little lighter than the panel beside
    # it at its top edge and nearly the panel's shade at its bottom edge, and darker than the key faces throughout.
    surround = (f'M {2932+OX} 43 L {2932+OX} 903 Q {2932+OX} 933 {2902+OX} 933 L {2748+OX} 933 Q {2735+OX} 933 {2735+OX} 920 '
                f'L {2735+OX} 823 Q {2735+OX} 810 {2722+OX} 810 L {2312+OX} 810 Q {2299+OX} 810 {2299+OX} 822 L {2300+OX} 1024 L {2928+OX} 1024 '
                f'Q {2988+OX} 1024 {2988+OX} 964 L {2988+OX} 43 Z')
    E(f'<path d="{surround}" fill="{G("slopeGrad")}"/>')
    E(f'<rect x="{2932+OX}" y="43" width="56" height="854" fill="{G("railGrad")}"/>')
    E(f'<rect x="{2932+OX}" y="897" width="56" height="21" fill="#141417"/>')
    E(f'<path d="{surround}" fill="none" stroke="#17171b" stroke-width="2"/>')
    E(f'<path d="{rtop(2322,856,155,145,5)}" fill="{G("wellGrad")}" stroke="#17171b" stroke-width="1.5"/>')
    E(f'<path d="{rtop(2554,854,155,145,5)}" fill="{G("wellGrad")}" stroke="#17171b" stroke-width="1.5"/>')
    for kdef in ONLINE_KEYS: key(*kdef)
    wsr(2384.5, 938.5, 29, 27)
    wf(f'M {2612+OX} 937.5 L {2612+OX} 964.5 L {2650+OX} 951 Z')
    barled('led-online', 2594, 877)
    T(2399, 783, 'stop', 33); T(2629, 783, 'play', 33)
    T(2482, 744, 'on', 33); T(2538, 744, 'line', 33)
    E(f'<rect x="{2457+OX}" y="722" width="115" height="44" rx="3" fill="none"{K("wthin")}/>')
    E(f'<path d="M {2450+OX} 745 L {2397+OX} 745 L {2397+OX} 770" fill="none"{K("wthin")}/>')
    E(f'<path d="M {2579+OX} 745 L {2632+OX} 745 L {2632+OX} 768" fill="none"{K("wthin")}/>')
    # translucent glass over the window hole, so the disc reads as behind a window
    E(f'<path d="{WINDOW_PATH}" fill="#243039" opacity="0.55"/>')

    d = lambda n: pid('cp-' + n)
    lin = lambda n, stops, x2=0, y2=1: (f' <linearGradient id="{d(n)}" x1="0" y1="0" x2="{x2}" y2="{y2}">'
                                        + ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops) + '</linearGradient>')
    rad = lambda n, cx, cy, r, stops: (f' <radialGradient id="{d(n)}" cx="{cx}" cy="{cy}" r="{r}">'
                                       + ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops) + '</radialGradient>')
    defs = '\n'.join([
        '<defs>',
        lin('keyFace', [(0, '#43434a'), (1, '#3a3a40')]),
        lin('knobGrad', [(0, '#5a5b63'), (1, '#303036')]),
        lin('wellGrad', [(0, '#232327'), (1, '#2d2d32')]),
        lin('railGrad', [(0, '#4c4c52'), (1, '#48484e')]),               # the level rail: one tone, near enough
        lin('slopeGrad', [(0.78, '#35353a'), (1, '#2c2c31')]),           # the sloped part: its top edge is 0.78 of the way down the outline
        lin('doorFace', [(0, '#3a3b41'), (1, '#2c2c32')]),
        lin('glassGrad', [(0, '#101216'), (1, '#05060a')]),
        lin('slotGrad', [(0, '#0a0a0c'), (0.5, '#1c1c20'), (1, '#0a0a0c')], x2=1, y2=0),
        rad('dialBezel', 0.5, 0.42, 0.6, [(0.9, '#1e1e22'), (1, '#404047')]),
        rad('dialMetal', 0.4, 0.34, 0.75, [(0, '#e2e3e7'), (0.4, '#b3b4ba'), (0.75, '#8a8b92'), (1, '#5e5f66')]),
        rad('sphere', 0.36, 0.3, 0.75, [(0, '#f0f1f4'), (0.4, '#9fa0a7'), (1, '#2d2e33')]),
        lin('btnMetal', [(0, '#cbccd1'), (0.5, '#9a9ba2'), (1, '#7f8087')]),
        lin('cutout', [(0, '#0b0b0e'), (1, '#222226')]),
        lin('panelBg', [(0, '#3a3a3f'), (1, '#28282c')]),
        f' <filter id="{d("softsh")}" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#000" flood-opacity="0.55"/></filter>',
        f' <clipPath id="{d("doorclip")}"><path clip-rule="evenodd" d="M 0 0 L {W} 0 L {W} {H} L 0 {H} Z {WINDOW_PATH}"/></clipPath>',
        '</defs>'])
    root = '#' + pid('cp')
    c = lambda n: root + ' .' + pid(n)
    css = f'''
 {root}{{font-family:Helvetica,Arial,sans-serif}} {root} text{{fill:#eef1f5}}
 {c("kshadow")}{{fill:#000;opacity:0.5;filter:url(#{d("softsh")})}}
 {c("wthin")}{{stroke:#e8eef5;stroke-width:2;fill:none}}
 {c("wtick")}{{stroke:#d7dde4;stroke-width:2}} {c("wmtick")}{{stroke:#aeb4bc;stroke-width:1.4}}
'''
    nl = chr(10)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" id="{pid("cp")}" viewBox="0 0 {W} {H}" font-family="Helvetica,Arial,sans-serif">
{defs}
<style>{css}</style>
<g clip-path="url(#{d("doorclip")})">
{nl.join(door)}
</g>
{nl.join(el)}
</svg>'''


if __name__ == '__main__':
    here = os.path.dirname(os.path.abspath(__file__))
    out = sys.argv[1] if len(sys.argv) > 1 else 'control_panel.svg'
    logo = sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, '..', 'ref', 'CDDAlogo.svg')
    svg = render(open(logo, encoding='utf-8').read())
    open(out, 'w', encoding='utf-8').write(svg)
    print(out, len(svg), 'characters')
