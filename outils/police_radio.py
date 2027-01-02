"""Construit RadioLCD.woff à partir de polices.js. Usage : python outils/police_radio.py dist"""
from pathlib import Path
import json
import re
import sys

import contourpy
import numpy as np
from scipy.ndimage import gaussian_filter
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('.')
source = (root / 'polices.js').read_text()
tables = {key: json.loads(re.search(r'\b' + key + r':\s*(\[[^\]]+\])', source)[1])
          for key in ('small', 'big')}
shapes, metrics, cmap, features = {}, {}, {}, []
em, samples = 1000, 6


def outline(columns, height, advance):
    pen = TTGlyphPen(None)
    bits = np.array([[(column >> y) & 1 for column in columns]
                     for y in range(height)], dtype=float)
    scale = em / height
    # Contour anticrénelé. Le lissage est inférieur à un pixel de la matrice du poste.
    field = np.repeat(np.repeat(np.pad(bits, 1), samples, axis=0), samples, axis=1)
    outlines = contourpy.contour_generator(z=gaussian_filter(field, samples * .34)).lines(.5)
    points_x = []
    for loop in outlines:
        points = [(round(((x + .5) / samples - 1) * scale),
                   round((height + 1 - (y + .5) / samples) * scale)) for x, y in loop[:-1]]
        # Éliminer les points alignés produits par l'échantillonnage.
        corners = []
        for i, p in enumerate(points):
            a, b = points[i - 1], points[(i + 1) % len(points)]
            if (p[0] - a[0]) * (b[1] - p[1]) != (p[1] - a[1]) * (b[0] - p[0]):
                corners.append(p)
        if len(corners) < 3:
            continue
        pen.moveTo(corners[0])
        for p in corners[1:]:
            pen.lineTo(p)
        pen.closePath()
        points_x.extend(p[0] for p in corners)
    return pen.glyph(), (round(advance * scale), min(points_x, default=0))


def add(name, columns, height, advance):
    shapes[name], metrics[name] = outline(columns, height, advance)


add('.notdef', [0], 7, 4)
add('space', [0], 7, 4)
cmap[32] = 'space'
for family, encoded in enumerate(tables['small']):
    data = bytes.fromhex(encoded)
    rules = []
    for code in range(33, 127):
        key = 'u%04X' % code
        name = key if family == 0 else f'{key}.t{family}'
        index = (code - 33) * 6
        add(name, data[index:index+6], 7, 7)
        if family == 0:
            cmap[code] = name
        else:
            rules.append(f'sub {key} by {name};')
    if rules:
        features.append((f'ss0{5 + family}', rules))
for family, encoded in enumerate(tables['big']):
    data = bytes.fromhex(encoded)
    rules = []
    for digit in range(10):
        key = cmap[48 + digit]
        name = f'{key}.d{family}'
        start = digit * 26
        columns = [data[start + i] | data[start + 13 + i] << 8 for i in range(13)]
        add(name, columns, 16, 13)
        rules.append(f'sub {key} by {name};')
    for ch in '.,':
        key = cmap[ord(ch)]
        name = f'{key}.d{family}'
        add(name, [0x6000] * 3, 16, 4)
        rules.append(f'sub {key} by {name};')
    features.append((f'ss0{family + 1}', rules))
font = FontBuilder(em, isTTF=True)
font.setupGlyphOrder(list(shapes))
font.setupCharacterMap(cmap)
font.setupGlyf(shapes)
font.setupHorizontalMetrics(metrics)
font.setupHorizontalHeader(ascent=em, descent=0)
font.setupNameTable({'familyName':'Radio LCD F4HWN', 'styleName':'Regular',
                     'psName':'RadioLCD-F4HWN', 'copyright':'Glyphs: Dual Tachyon, F4HWN and Fusion PTT. Apache License 2.0.',
                     'licenseDescription':'Vector contours derived from radio glyphs, Apache License 2.0.'})
font.setupOS2(sTypoAscender=em, sTypoDescender=0, usWinAscent=em, usWinDescent=0)
font.setupPost()
font.setupMaxp()
addOpenTypeFeaturesFromString(font.font, '\n'.join(
    'feature '+tag+' { '+' '.join(rules)+' } '+tag+';' for tag, rules in features))
font.font.flavor = 'woff'
font.font.recalcTimestamp = False
font.font['head'].created = font.font['head'].modified = 2082844800
font.save(root / 'fonts' / 'RadioLCD.woff')
