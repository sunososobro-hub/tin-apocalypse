#!/usr/bin/env python3
"""Outlines of the characters on the signs of the freeways (#1440), from Noto Sans CJK TC Bold (SIL OFL 1.1), as tools/sign_glyphs.py does it for shops.
    python3 tools/highways/glyphs.py [NotoSansCJK-Bold.ttc]     after build.mjs; writes src/resources/highwayGlyphs.json. Needs fonttools
Per character: how wide it is, then its polygons, each a list of rings (the first is the outline, the others are holes): x, y, x, y ... The em is
`em` units, y goes up and 0 is the middle of a Chinese character."""
import json, pathlib, sys
from fontTools.ttLib import TTCollection
from fontTools.pens.recordingPen import DecomposingRecordingPen

root = pathlib.Path(__file__).resolve().parent.parent.parent; EM = 160
data = json.loads((root / 'src/resources/highways.json').read_text())
chars = set('國道號向出口公里尺甲南北東西　km0123456789 ABCDEF')
for exit in data['exits']: chars |= set(''.join(exit))
fonts = TTCollection(sys.argv[1] if len(sys.argv) > 1 else '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc')
font = next(f for f in fonts if f['name'].getDebugName(1).startswith('Noto Sans CJK TC'))
glyphs, cmap, em = font.getGlyphSet(), font.getBestCmap(), font['head'].unitsPerEm
area = lambda r: sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:] + r[:1])) / 2

def inside(p, r):
    c = False
    for a, b in zip(r, r[1:] + r[:1]):
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]: c = not c
    return c

def thin(r):
    """without the points that lie on the line between their neighbours"""
    while True:
        keep = [b for a, b, c in zip(r[-1:] + r[:-1], r, r[1:] + r[:1]) if abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) > .5 * ((c[0] - a[0]) ** 2 + (c[1] - a[1]) ** 2) ** .5]
        if len(keep) == len(r): return r
        r = keep

def polygons(char):
    pen = DecomposingRecordingPen(glyphs); glyphs[cmap[ord(char)]].draw(pen); rings = []
    for op, args in pen.value:
        if op == 'moveTo': rings.append([args[0]])
        elif op == 'lineTo': rings[-1].append(args[0])
        elif op == 'curveTo':
            a, (b, c, d) = rings[-1][-1], args
            for t in (.5, 1): rings[-1].append(tuple((1 - t) ** 3 * a[i] + 3 * (1 - t) ** 2 * t * b[i] + 3 * (1 - t) * t * t * c[i] + t ** 3 * d[i] for i in (0, 1)))
    done = []
    for ring in rings:
        points = []
        for x, y in ring:
            p = (round(x / em * EM), round((y - .38 * em) / em * EM))
            if not points or points[-1] != p: points.append(p)
        if points[0] == points[-1]: points.pop()
        points = thin(points)
        if len(points) > 2: done.append(points)
    if not done: return []
    sign = 1 if area(max(done, key=lambda r: abs(area(r)))) > 0 else -1; outer = [[r] for r in done if area(r) * sign > 0]
    for hole in (r for r in done if area(r) * sign < 0):
        owners = [p for p in outer if sum(inside(q, p[0]) for q in hole) > len(hole) / 2]
        if owners: min(owners, key=lambda p: abs(area(p[0]))).append(hole)
    return [[[v for q in r for v in q] for r in p] for p in outer]

missing = [c for c in chars if ord(c) not in cmap]; assert not missing, missing
out = {c: [round(font['hmtx'][cmap[ord(c)]][0] / em * EM), *polygons(c)] for c in sorted(chars)}
head = {'font': 'Noto Sans CJK TC Bold, SIL OFL 1.1', 'em': EM}
(root / 'src/resources/highwayGlyphs.json').write_text(json.dumps({**head, 'glyphs': out}, ensure_ascii=False, separators=(',', ':')).replace('],"', '],\n"') + '\n')
print(len(out), 'characters')
