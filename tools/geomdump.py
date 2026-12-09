#!/usr/bin/env python3
"""Geometry dump of a panel SVG, for comparing one build of a panel with another.

One line per element in document order: the tag, then every attribute that affects what is drawn.
Left out on purpose: id, class, data-*, role, tabindex and aria-* (naming and behaviour, not
geometry), <style> and <metadata> blocks, and <g> wrappers that carry no transform. References such
as url(#slp-cp-keyFace) are reduced to the bare name so a renamed gradient still compares equal.

usage: python3 geomdump.py panel.svg            (prints the dump)
       python3 geomdump.py a.svg b.svg          (prints a unified diff of the two dumps)"""
import difflib, re, sys
import xml.etree.ElementTree as ET

SKIP_ATTR = re.compile(r'^(id|class|role|tabindex|data-.*|aria-.*)$')
SKIP_TAG = {'style', 'metadata'}
REF = re.compile(r'url\(#(?:slp-(?:tp|cp|dc)-)?([^)]+)\)')
NUM = re.compile(r'-?\d+\.\d+')


def norm(v):
    v = REF.sub(r'url(#\1)', v)
    return NUM.sub(lambda m: ('%f' % float(m.group(0))).rstrip('0').rstrip('.'), v)


def dump(path):
    return dump_text(open(path, encoding='utf-8').read())


def dump_text(svg):
    out = []

    def walk(e):
        tag = e.tag.split('}')[-1]
        if tag in SKIP_TAG: return
        attrs = sorted((k.split('}')[-1], norm(v)) for k, v in e.attrib.items() if not SKIP_ATTR.match(k.split('}')[-1]))
        if tag == 'g' and not any(k == 'transform' for k, _ in attrs):
            attrs = None                                     # a plain wrapper: only its children matter
        if attrs is not None:
            txt = (e.text or '').strip() if tag in ('text', 'tspan') else ''
            out.append(tag + ''.join(' %s=%s' % kv for kv in attrs) + (' | ' + txt if txt else ''))
        for c in e: walk(c)

    walk(ET.fromstring(svg))
    return out


if __name__ == '__main__':
    if len(sys.argv) == 2:
        print('\n'.join(dump(sys.argv[1])))
    else:
        a, b = dump(sys.argv[1]), dump(sys.argv[2])
        d = list(difflib.unified_diff(a, b, sys.argv[1], sys.argv[2], lineterm='', n=0))
        print('\n'.join(d) if d else 'identical: %d elements' % len(a))
