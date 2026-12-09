#!/usr/bin/env python3
"""SL-P50P top panel: display glass, VU meters, monitor speaker.   render() -> SVG text

The geometry is the approved v10 panel, unchanged. Positions are fractions of the 1878 x 534
reference image, scaled to the native 3056 x 856 canvas. The digit heights were measured from the
reference images once and are constants here, so this file reads no image.

Everything the page drives carries its own id: 7-segment polygons, bar-graph lines, indicators,
VU needles, the speaker button and the monitor knob. Lit state is the class slp-on; everything is
drawn unlit.   usage: python3 top_panel.py [out.svg] [--allon]"""
import math, sys
from geometry import pid, TOP_W, TOP_H, REF_W as W, REF_H as H, TOP_S as S, TOP_OFFX as OFFX, TOP_OFFY as OFFY, MON_KNOB, BARS

SHEAR = 0.0515                       # italic slope of the digits
X = lambda f: round(f * W * S - OFFX)   # reference fraction -> panel x (whole px)
Y = lambda f: round(f * H * S - OFFY)
L = lambda f: round(f * W * S)          # x length / radius
LY = lambda f: round(f * H * S)         # y length

# top and bottom of each digit field as fractions of the reference height (measured once from the reference images)
DIGIT_Y = {
    'VFDt': (0.45374531835205995, 0.5024344569288389),
    'VFDtime': (0.45374531835205995, 0.5024344569288389),
    'mtrack': (0.6556179775280899, 0.7455056179775281),
    'mindex': (0.6762172284644195, 0.7436329588014982),
    'mmin': (0.65374531835206, 0.7436329588014982),
    'msec': (0.65187265917603, 0.7417602996254682),
    'mframe': (0.6762172284644195, 0.7436329588014982),
}
# field: (digit x extents, stroke thickness, class)
DIGITS = {
    'VFDt': ([(0.566, 0.577), (0.580, 0.590)], 3.5, 'segv'),
    'VFDtime': ([(0.627, 0.638), (0.640, 0.651), (0.660, 0.671), (0.673, 0.684)], 3.5, 'segv'),
    'mtrack': ([(0.471, 0.492), (0.500, 0.520)], 5.2, 'segm'),
    'mindex': ([(0.533, 0.547), (0.551, 0.565)], 5.2, 'segm'),
    'mmin': ([(0.579, 0.600), (0.608, 0.628)], 5.2, 'segm'),
    'msec': ([(0.640, 0.660), (0.668, 0.688)], 5.2, 'segm'),
    'mframe': ([(0.702, 0.716), (0.720, 0.734)], 5.2, 'segm'),
}
# The three VU legends sit on the alphabetic baseline, like all other text. An earlier build placed them with
# dominant-baseline (central for the signs, text-before-edge for "VU"). librsvg ignores that, and in a
# browser it ties the position to the font's ascent as rounded at the displayed size, so there the
# legends shifted against the artwork as the page width changed: measured in Chrome from 700 to 2560 px
# wide, the equivalent baseline offset ran 7.8 to 9.9 px for the signs and 27.7 to 31.8 px for "VU"
# (native px; means 8.7 and 30.2). These fixed offsets are the unrounded values at native scale
# (Helvetica: ascent 0.917 em, height 1.146 em), which sit inside that spread.
VU_SIGN_DY, VU_LABEL_DY = 8.6, 30.6


def render(allon=False):
    el = []
    lit = ['on'] if allon else []

    def K(*names):
        return ' class="%s"' % ' '.join(pid(n) for n in names)

    def I(name):
        return ' id="%s"' % pid(name) if name else ''

    def rect(x0, y0, x1, y1, c, id=None):
        el.append(f'<rect{I(id)} x="{X(x0)}" y="{Y(y0)}" width="{L(x1 - x0)}" height="{LY(y1 - y0)}" rx="0"{K(*c)}/>')

    def text(x, y, t, c, fs, a='middle', id=None):
        el.append(f'<text{I(id)} x="{X(x)}" y="{Y(y)}" text-anchor="{a}"{K(*c)} style="font-size:{round(fs * S)}px">{t}</text>')

    # ---- 7-segment digit: six-sided segments, italic shear pivoting on the bottom edge
    SH = SHEAR * (W / H)

    def seg7(fx0, fx1, fy0, fy1, t, prefix, c):
        t = t * S
        x0, x1, y0, y1 = X(fx0), X(fx1), Y(fy0), Y(fy1)
        ix = (x1 - x0) * 0.17
        xa = x0 + ix; xb = x1 - ix; ym = (y0 + y1) / 2
        h = t / 2.0; g = h * 0.35

        def P(x, y):
            return (x + SH * (y1 - y), y)

        def emit(name, pts):
            pp = ' '.join(f'{P(px, py)[0]:.0f},{P(px, py)[1]:.0f}' for px, py in pts)
            el.append(f'<polygon{I(prefix + "_" + name)} points="{pp}"{K(c, "seg", *lit)}/>')

        def hseg(name, Yc):
            A = xa + g; B = xb - g
            emit(name, [(A, Yc), (A + h, Yc - h), (B - h, Yc - h), (B, Yc), (B - h, Yc + h), (A + h, Yc + h)])

        def vseg(name, Xc, Ya, Yb):
            A = Ya + g; B = Yb - g
            emit(name, [(Xc, A), (Xc + h, A + h), (Xc + h, B - h), (Xc, B), (Xc - h, B - h), (Xc - h, A + h)])

        hseg('a', y0); hseg('g', ym); hseg('d', y1)
        vseg('f', xa, y0, ym); vseg('b', xb, y0, ym); vseg('e', xa, ym, y1); vseg('c', xb, ym, y1)

    def coldots(xc, ycs, r, c, italic_mid=None):
        for yc in ycs:
            x = xc + (SHEAR * (italic_mid - yc) if italic_mid is not None else 0)
            el.append(f'<circle cx="{X(x)}" cy="{Y(yc)}" r="{L(r)}"{K(c)}/>')

    # ---- recess and glass (bezel = uniform 12 px gap around the glass)
    rect(0.03961, 0.12353, 0.76539, 0.89847, ['recess'])
    rect(0.046, 0.146, 0.759, 0.876, ['glass'])
    # ---- indicators: box and legend light together
    rect(0.154, 0.760, 0.197, 0.833, ['abox', 'ind', *lit], id='I_cuebox'); text(0.1760, 0.8090, 'cue', ['amber', 'ind', *lit], 25, id='I_cue')
    rect(0.215, 0.764, 0.258, 0.830, ['abox', 'ind', *lit], id='I_onlinebox'); text(0.2367, 0.8090, 'on line', ['amber', 'ind', *lit], 25, id='I_online')
    rect(0.412, 0.652, 0.455, 0.719, ['ebox', 'ind', *lit], id='I_errorbox'); text(0.4342, 0.7023, 'error', ['err', 'ind', *lit], 26, id='I_error')
    rect(0.458, 0.463, 0.487, 0.496, ['vind', 'ind', *lit], id='I_searchbox'); text(0.4725, 0.487, 'search', ['scyan', 'ind', *lit], 14, id='I_search')
    rect(0.2929, 0.7659, 0.3024, 0.7753, ['aled', 'ind', *lit], id='I_emph')
    # ---- digits
    for k, (digs, t, c) in DIGITS.items():
        y0, y1 = DIGIT_Y[k]
        for i, (a, b) in enumerate(digs):
            seg7(a, b, y0, y1, t, f'{k}{i}', c)
    coldots(0.6569, [0.4706, 0.4894], 0.000905, 'segdotv', italic_mid=0.4800)
    coldots(0.6362, [0.6822, 0.7224], 0.001225, 'segdotm')
    # ---- silkscreen
    text(0.4325, 0.328, 'actual', ['silk'], 16); text(0.4325, 0.3943, 'track', ['silk'], 16); text(0.4325, 0.4173, 'start', ['silk'], 16)
    text(0.554, 0.487, 'track', ['scyan'], 14); text(0.616, 0.487, 'time', ['scyan'], 14)
    text(0.649, 0.531, 'min', ['silk'], 16); text(0.682, 0.531, 'sec', ['silk'], 16)
    for cx, lab in [(0.4955, 'track'), (0.549, 'index'), (0.6035, 'min'), (0.664, 'sec'), (0.718, 'frame')]:
        text(cx, 0.7906, lab, ['silk'], 17)
    for cx, nm in [(0.4952, 'track'), (0.5495, 'index'), (0.6033, 'min'), (0.6651, 'sec'), (0.7173, 'frame')]:   # cursor LEDs
        rect(cx - 0.0048, 0.8052, cx + 0.0048, 0.8146, ['aled', 'ind', *lit], id=f'I_cur_{nm}')
    text(0.297, 0.818, 'emphasis', ['silk'], 16)
    # ---- bar graph: eight decades of ten; actual, track and start rows, one line per position
    DS, DP, DW, NB = 0.4537, 0.0303, 0.0234, 10
    BS = DW / (NB - 1)
    assert 8 * NB == BARS
    Ds = lambda dd: DS + dd * DP
    for dd in range(8):
        x0 = Ds(dd); xm = x0 + DW / 2; x1 = x0 + DW
        el.append(f'<line x1="{X(x0)}" y1="{Y(0.2950)}" x2="{X(x1)}" y2="{Y(0.2950)}"{K("thin")} stroke-linecap="square"/>')
        for xt in (x0, xm, x1):
            el.append(f'<line x1="{X(xt)}" y1="{Y(0.2744)}" x2="{X(xt)}" y2="{Y(0.2950)}"{K("thin")}/>')
        text(x1, 0.268, str((dd + 1) * 10), ['scyan'], 16, a='end')
    for dd in range(8):
        for i in range(NB):
            n = dd * NB + i + 1; bx = Ds(dd) + i * BS
            el.append(f'<line{I(f"BA_{n}")} x1="{X(bx)}" y1="{Y(0.3043)}" x2="{X(bx)}" y2="{Y(0.3512)}"{K("bar", *lit)}/>')
            el.append(f'<line{I(f"BT_{n}")} x1="{X(bx)}" y1="{Y(0.3605)}" x2="{X(bx)}" y2="{Y(0.398)}"{K("bar", *lit)}/>')
    for dd in range(8):
        for i in range(NB):
            n = dd * NB + i + 1; bx = Ds(dd) + i * BS
            el.append(f'<line{I(f"BSTART_{n}")} x1="{X(bx)}" y1="{Y(0.4017)}" x2="{X(bx)}" y2="{Y(0.4298)}"{K("bar", *lit)}/>')

    # ---- VU meters. Pivot = hub = arc centre. The needle is drawn parked at -20; the page rotates it about its hub.
    VU_CY = 0.6335

    def draw_vu(cx, cy, name):
        Rd = 0.0850 * W; R = Rd * S; A20, A3 = -136.5, -43.5; WT = 4.0 * S; MAJ = 16 * S
        amp = lambda v: 10 ** (v / 20.0)
        Kf = (A3 - A20) / (amp(3) - amp(-20)); REST = A20 - Kf * amp(-20)
        ang = lambda v: REST + Kf * amp(v)

        def pt(a, r):
            t = math.radians(a); return (cx + r * math.cos(t), cy + r * math.sin(t))

        LB = [(-20, '20'), (-10, '10'), (-7, '7'), (-5, '5'), (-3, '3'), (-2, '2'), (-1, '1'), (0, '0'), (1, '1'), (2, '2'), (3, '3')]
        u = math.degrees(1.0 / Rd); a0 = ang(0)

        def aseg(a_lo, a_hi, c, r=R):
            p0 = pt(a_lo, r); p1 = pt(a_hi, r)
            el.append(f'<path d="M {p0[0]:.0f} {p0[1]:.0f} A {r:.0f} {r:.0f} 0 0 1 {p1[0]:.0f} {p1[1]:.0f}" fill="none"{K(c)}/>')

        aseg(A20 - u, a0 + u, 'vuw')
        aseg(a0 + 2 * u, A3 + u, 'vur', r=R + WT / 2)
        BOT = R - WT / 2

        def tick(v, length, c):
            a = ang(v); i = pt(a, BOT); o = pt(a, BOT + length); sw = ''
            if v == -20:
                ar = math.radians(a); px, py = -math.sin(ar), math.cos(ar)
                if px < 0: px, py = -px, -py
                i = (i[0] + px * 1.5, i[1] + py * 1.5); o = (o[0] + px * 1.5, o[1] + py * 1.5); sw = ' style="stroke-width:6"'
            el.append(f'<line x1="{i[0]:.0f}" y1="{i[1]:.0f}" x2="{o[0]:.0f}" y2="{o[1]:.0f}"{K(c)}{sw}/>')

        for v, _ in LB: tick(v, MAJ, 'vuwt' if v <= 0 else 'vurt')
        tick(-6, MAJ, 'vuwm'); tick(-4, MAJ, 'vuwm'); tick(-0.5, MAJ * 0.75, 'vuwm'); tick(0.5, MAJ * 0.75, 'vurm')
        for v, s in LB:
            a = ang(v); p = pt(a, BOT + MAJ + 5 * S); rot = a + 90
            anch = 'start' if v == -20 else ('end' if v == 3 else 'middle')
            el.append(f'<text x="{p[0]:.0f}" y="{p[1]:.0f}" text-anchor="{anch}" transform="rotate({rot:.1f} {p[0]:.0f} {p[1]:.0f})"{K("vunw" if v <= 0 else "vunr")}>{s}</text>')
        dth = math.degrees(8.0 / Rd)
        pm = pt(A20 - dth, R); pp = pt(A3 + dth, R)
        el.append(f'<text x="{pm[0]:.0f}" y="{round(pm[1] + 4.5 * S) + VU_SIGN_DY:.1f}" text-anchor="end"{K("vunw")}>−</text>')
        el.append(f'<text x="{pp[0]:.0f}" y="{round(pp[1] + 4.3 * S) + VU_SIGN_DY:.1f}" text-anchor="start"{K("vunr")}>+</text>')
        eby = cy + (R - WT / 2) * math.sin(math.radians(A20))
        el.append(f'<text x="{cx:.0f}" y="{round(eby + 16.5 * S) + VU_LABEL_DY:.1f}" text-anchor="middle"{K("vulbl")}>VU</text>')
        npt = pt(ang(-20), BOT + MAJ - 4 * S)
        el.append(f'<line{I(name + "_needle")} x1="{cx:.0f}" y1="{cy:.0f}" x2="{npt[0]:.0f}" y2="{npt[1]:.0f}"{K("vuneedle")}/>')

    for x0, x1, cxl, lab in [(0.071, 0.231, 0.151, 'left'), (0.241, 0.399, 0.320, 'right')]:
        clip = pid('tp-vuclip_' + lab)
        el.append(f'<clipPath id="{clip}"><rect x="{X(x0)}" y="{Y(0.215)}" width="{L(x1 - x0)}" height="{LY(0.505 - 0.215)}"/></clipPath>')
        el.append(f'<g clip-path="url(#{clip})">')
        draw_vu(X(cxl), Y(VU_CY), lab)
        el.append('</g>')
        text(cxl, 0.565, lab, ['silk'], 23)

    # ---- monitor speaker area (reference-pixel coordinates)
    PX = lambda v: round(v * S - OFFX)
    PY = lambda v: round(v * S - OFFY)
    PL = lambda v: round(v * S)

    def rrect(x, y, w, h, r, c):
        el.append(f'<rect x="{PX(x)}" y="{PY(y)}" width="{PL(w)}" height="{PL(h)}" rx="{PL(r)}" ry="{PL(r)}"{K(c)}/>')

    def label(x, y, t, fs):
        el.append(f'<text x="{PX(x)}" y="{PY(y)}" text-anchor="middle"{K("silk")} style="font-size:{round(fs * S)}px">{t}</text>')

    rrect(1482, 66, 332, 332, 13, 'recess')          # chassis recess
    rrect(1494, 78, 308, 308, 10, 'grille')          # speaker grille
    # speaker switch: metal pushbutton in a recessed cutout, same as the control panel's open button
    bx, by, bw, bh, c = PX(1503), PY(449), PL(71), PL(31), 6
    el.append(f'<rect x="{bx - c}" y="{by - c}" width="{bw + 2 * c}" height="{bh + 2 * c}" fill="url(#{pid("tp-cutout")})" stroke="#0d0d10" stroke-width="2"/>')
    el.append(f'<rect{I("spkBtn")} x="{bx}" y="{by}" width="{bw}" height="{bh}" fill="url(#{pid("tp-btnMetal")})" stroke="#5a5b61" stroke-width="1.2"'
              f'{K("hit", "push")} role="button" tabindex="0" aria-label="speaker" aria-pressed="false"/>')
    # monitor level knob: bezel ring, metal face, pointer (drawn straight up = mid travel)
    kx, ky = MON_KNOB['cx'], MON_KNOB['cy']
    el.append(f'<circle cx="{kx}" cy="{ky}" r="{MON_KNOB["bezel_r"]}" fill="#1c1c20" stroke="#0d0d10" stroke-width="2"/>')
    el.append(f'<circle{I("monKnob")} cx="{kx}" cy="{ky}" r="{MON_KNOB["face_r"]}" fill="url(#{pid("tp-knobFace")})" stroke="#55565c" stroke-width="1.5"{K("hit", "drag")}/>')
    pa = math.radians(-90)
    el.append(f'<line{I("monKnobPointer")} x1="{kx}" y1="{ky}" x2="{round(kx + MON_KNOB["pointer"] * math.cos(pa))}" y2="{round(ky + MON_KNOB["pointer"] * math.sin(pa))}"'
              ' stroke="#d7dbe0" stroke-width="3" stroke-linecap="round"/>')
    label(1537, 425, 'speaker', 22)
    label(1527, 439, 'off', 16); label(1568, 439, 'on', 16)
    label(1712, 423, 'monitor', 22); label(1784, 423, 'level', 22)
    label(1707, 503, 'min', 16); label(1777, 503, 'max', 16)
    # nameplate
    el.append(f'<text x="108" y="60" text-anchor="start"{K("silk")} style="font-size:36px;font-weight:bold">Compact Disc Player SL-P50</text>')

    root, g = '#' + pid('tp'), lambda n: 'url(#%s)' % pid('tp-' + n)
    c = lambda n: root + ' .' + pid(n)
    css = f'''
 {root}{{font-family:Helvetica,Arial,sans-serif}}
 {c("recess")}{{fill:{g("recessGrad")};stroke:#0b0b0e;stroke-width:3}}
 {c("glass")}{{fill:{g("glassGrad")};stroke:#0c0c10;stroke-width:3}}
 {c("grille")}{{fill:{g("grillePat")};stroke:#0b0b0e;stroke-width:2}}
 {c("segv")}{{fill:#CAF6F7}} {c("segm")}{{fill:#CBF794}}
 {c("segdotv")}{{fill:#CAF6F7}} {c("segdotm")}{{fill:#ffffff}}
 {c("thin")}{{stroke:#CAF6F7;stroke-width:5}}
 {c("silk")}{{fill:#ffffff}} {c("scyan")}{{fill:#CAF6F7}}
 {c("err")}{{fill:#e42b2b;font-weight:bold}}
 {c("vuw")}{{stroke:#ffffff;stroke-width:7;fill:none}} {c("vur")}{{stroke:#e8201c;stroke-width:13;fill:none}}
 {c("vuwt")}{{stroke:#ffffff;stroke-width:3}} {c("vurt")}{{stroke:#e8201c;stroke-width:3}}
 {c("vuwm")}{{stroke:#ffffff;stroke-width:2}} {c("vurm")}{{stroke:#e8201c;stroke-width:2}}
 {c("vunw")}{{fill:#ffffff;font-size:25px}} {c("vunr")}{{fill:#e8201c;font-size:25px}}
 {c("vulbl")}{{fill:#ffffff;font-size:33px;font-weight:bold}} {c("vuneedle")}{{stroke:#ffffff;stroke-width:3}}
 {c("ebox")}{{fill:none;stroke:#e42b2b;stroke-width:6}} {c("abox")}{{fill:none;stroke:#e8961e;stroke-width:5}}
 {c("amber")}{{fill:#e8961e}} {c("aled")}{{fill:#e8961e;stroke:none}} {c("vind")}{{fill:none;stroke:#CAF6F7;stroke-width:2}}
 {c("seg")}{{opacity:0.07}} {c("ind")}{{opacity:0.16}} {c("bar")}{{stroke:#CAF6F7;stroke-width:5;opacity:0.08}}
 {c("seg")}.{pid("on")},{c("ind")}.{pid("on")},{c("bar")}.{pid("on")}{{opacity:1}}
'''
    d = lambda n: pid('tp-' + n)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" id="{pid("tp")}" viewBox="0 0 {TOP_W} {TOP_H}" font-family="Helvetica,Arial,sans-serif">
<defs>
<linearGradient id="{d("panelBg")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3a3f"/><stop offset="1" stop-color="#28282c"/></linearGradient>
<linearGradient id="{d("recessGrad")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d1d21"/><stop offset="1" stop-color="#2e2e34"/></linearGradient>
<linearGradient id="{d("glassGrad")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d0f13"/><stop offset="1" stop-color="#05060a"/></linearGradient>
<linearGradient id="{d("btnMetal")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cbccd1"/><stop offset="0.5" stop-color="#9a9ba2"/><stop offset="1" stop-color="#7f8087"/></linearGradient>
<linearGradient id="{d("cutout")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b0b0e"/><stop offset="1" stop-color="#222226"/></linearGradient>
<radialGradient id="{d("knobFace")}" cx="0.38" cy="0.30" r="0.85"><stop offset="0" stop-color="#6c6d74"/><stop offset="0.5" stop-color="#45464c"/><stop offset="1" stop-color="#282a2f"/></radialGradient>
<pattern id="{d("grillePat")}" width="9" height="9" patternUnits="userSpaceOnUse"><rect width="9" height="9" fill="#0b0e10"/><circle cx="4.5" cy="4.5" r="2.5" fill="#1b2026"/></pattern>
</defs>
<style>{css}</style>
<rect x="0" y="0" width="{TOP_W}" height="{TOP_H}" fill="url(#{d("panelBg")})"/>
{chr(10).join(el)}
</svg>'''


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    svg = render(allon='--allon' in sys.argv)
    out = args[0] if args else 'top_panel.svg'
    open(out, 'w', encoding='utf-8').write(svg)
    print(out, len(svg), 'characters')
