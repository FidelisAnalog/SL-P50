#!/usr/bin/env python3
"""Builds the SL-P50P virtual player.   python3 build.py

Reads only this folder: src/, panels/, rom/, syms.json and ref/CDDAlogo.svg. Writes only build/ and dist/.
Python standard library only. The same inputs always give the same bytes; a SHA-256 of each output is printed.

  build/top_panel.svg, control_panel.svg, disc.svg, geometry.json    what the generators produced (to look at)
  dist/standalone/SL-P50 Virtual Player.html        one file, everything inline; open it in a browser
  dist/embed/sl-p50p.js, sl-p50p.css                the same player as two files, for a page on another site
  dist/embed/embed-test.html                        a host page with its own styles and clashing names, for checking the embed
  dist/embed/sl-p50p.md                             a page for the docs site, in the form its other tools use

Both outputs carry the same script, which defines SLP50P.mount(element). It is put together as:
  data (page template with the panels in it, geometry, engine source for the worker, ROM, routine names)
  + src/engine/image.js + src/engine/audiofile.js + src/ui/*.js, inside one function scope.
Every substitution is a named placeholder that must occur exactly once."""
import base64, hashlib, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'panels'))
import geometry, top_panel, control_panel, disc   # noqa: E402

ENGINE = ['z80core.js', 'machine.js', 'tests.js', 'image.js', 'worker.js']     # order matters: worker.js uses the rest
UI = ['audio-out.js', 'controls.js', 'display.js', 'disc-source.js', 'bench.js', 'main.js']
STANDALONE = 'SL-P50 Virtual Player.html'


def read(*parts, binary=False):
    with open(os.path.join(HERE, *parts), 'rb' if binary else 'r', **({} if binary else {'encoding': 'utf-8'})) as f:
        return f.read()


def write(text, *parts):
    path = os.path.join(HERE, *parts)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = text.encode('utf-8')
    with open(path, 'wb') as f:
        f.write(data)
    print('%s  %8d bytes  %s' % (hashlib.sha256(data).hexdigest()[:16], len(data), os.path.relpath(path, HERE)))


def fill(text, slots):
    for name, value in slots.items():
        assert text.count(name) == 1, '%s occurs %d times' % (name, text.count(name))
        text = text.replace(name, value)
    return text


def script(*parts):
    """A source file that will sit inside a <script> element."""
    s = read(*parts)
    assert '</script' not in s.lower() and '<!--' not in s, parts
    return s


def js_string(value):
    """A value as a JavaScript literal that is safe inside a <script> element."""
    return (json.dumps(value, ensure_ascii=False, separators=(',', ':'))
            .replace('</', '<\\/').replace('<!--', '<\\!--').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029'))


def strip_metadata(svg):
    """Drop <metadata> blocks (content-credential stamps some tools add to SVG files) and the namespace they use."""
    svg = re.sub(r'<metadata\b.*?</metadata>', '', svg, flags=re.S)
    return re.sub(r'\s+xmlns:c2pa="[^"]*"', '', svg)


def main():
    # ---- panels and geometry
    geo = geometry.export()
    top = top_panel.render()
    logo = strip_metadata(read('ref', 'CDDAlogo.svg'))
    ctl = control_panel.render(logo)
    dsc = disc.render(logo)
    write(top, 'build', 'top_panel.svg'); write(ctl, 'build', 'control_panel.svg'); write(dsc, 'build', 'disc.svg')
    write(json.dumps(geo, indent=1, ensure_ascii=False) + '\n', 'build', 'geometry.json')

    # ---- page template with the panels in their slots
    template = fill(read('src', 'player.html'), {'<!--slp:top-->': top, '<!--slp:ctl-->': ctl, '<!--slp:disc-->': dsc})

    # ---- data
    rom = read('rom', '0_1.BIN', binary=True) + read('rom', '1_1.BIN', binary=True)
    assert len(rom) == 16384
    syms = dict(sorted(json.loads(read('syms.json')).items()))      # address -> routine name, for the firmware views
    worker = '\n'.join(script('src', 'engine', n) for n in ENGINE)
    data = ('const SLP_DATA = {\ntemplate: %s,\ngeo: %s,\nworker: %s,\nrom: %s,\nsyms: %s\n};'
            % (js_string(template), js_string(geo), js_string(worker), js_string(base64.b64encode(rom).decode()), js_string(syms)))

    # ---- the script: one function scope around data, the disc-image code and the page code
    bundle = '\n'.join(
        ['/* SL-P50P virtual player. Built by build.py from v7/src: edit the sources, not this file.',
         '   (c) 2026 John P. Jones III. Common Public Attribution License 1.0: https://github.com/FidelisAnalog/SL-P50/blob/main/LICENSE',
         '   Includes a Z80 interpreter (c) Molly Howell, MIT licence, modified: see src/engine/Z80-LICENSE.md. */',
         '(function () {', '"use strict";', data, script('src', 'engine', 'image.js'), script('src', 'engine', 'audiofile.js')]
        + [script('src', 'ui', n) for n in UI] + ['})();', ''])
    assert '</script' not in bundle.lower() and '<!--' not in bundle
    css = read('src', 'player.css')
    assert '</style' not in css.lower()
    for name, text in (('script', bundle), ('css', css)):
        assert 'c2pa' not in text, 'content-credential stamp left in the ' + name

    # ---- outputs
    write(fill(read('src', 'standalone.html'), {'/*slp:css*/': css, '/*slp:js*/': bundle}), 'dist', 'standalone', STANDALONE)
    write(bundle, 'dist', 'embed', 'sl-p50p.js')
    write(css, 'dist', 'embed', 'sl-p50p.css')
    write(read('src', 'embed-test.html'), 'dist', 'embed', 'embed-test.html')
    write(read('src', 'embed.md'), 'dist', 'embed', 'sl-p50p.md')
    print('%d routine names, %d keys, worker source %d characters' % (len(syms), len(geo['keys']), len(worker)))


if __name__ == '__main__':
    main()
