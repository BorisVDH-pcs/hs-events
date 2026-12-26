#!/usr/bin/env python3
"""Build Region Bingo's map: web/public/regions/world.webp and areas.json.

The picture is Explv's render of the surface, 1 px per game tile, like
Territory's (territoryWorld.js) but 40 tiles further south so the Void
Knights' Outpost is on it. The outlines are worked out from two things:

  1. the picture: open water is told from land by its colour. Rivers and lakes
     count as land, since open water must be reached from the map's edge;
  2. region-places.json: some 580 places with the Leagues region the OSRS Wiki
     gives each ("leagueRegion" in its infobox), as [name, region, x, y] in
     game tiles. A mainland is shared out by growing every place over the land
     nearest to it, slowly across rivers, so borders settle on the rivers. An
     island belongs whole to the region of the places on it. One place differs
     from the wiki on purpose: Lone oak island, a rock off Rimmington nobody can
     walk on, is Asgarnia's here and Misthalin's there.

An island the wiki gives no region (the Sailing ones), or gives two (Lithkren),
gets no outline. Territory keeps its own map and outlines: its places are game
rules, and moving a border there would change who scores what.

    pip install numpy opencv-python-headless pillow
    python tools/region_map.py            # outlines, from the committed picture
    python tools/region_map.py --picture  # fetch the picture again first
"""
import heapq
import io
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / 'web/public/regions'
LEFT, TOP, W, H = 1016, 4160, 2960, 1540  # as WORLD in lib/regionWorld.js
REGIONS = ['misthalin', 'asgarnia', 'kandarin', 'fremennik', 'wilderness', 'morytania',
           'desert', 'karamja', 'tirannwn', 'kourend', 'varlamore']
TILES = 'https://raw.githubusercontent.com/Explv/osrs_map_tiles/master/0/6/{}/{}.png'
SHEET_X, SHEET_Y, SHEET_ROWS = 56, 8570, 45  # where this map starts on the tile sheet
DITCH = 3520  # the Wilderness starts here, whatever is nearest
RIVER, SEA, OVER_DITCH = 7, 30, 400  # cost of a step, against 1 on land
Q = 4  # the growing is done at a quarter of the size


def fetch_picture():
    cols = range(SHEET_X // 256, (SHEET_X + W) // 256 + 1)
    rows = range(SHEET_Y // 256, (SHEET_Y + H) // 256 + 1)

    def tile(at):
        url = TILES.format(at[0], SHEET_ROWS - 1 - at[1])
        with urllib.request.urlopen(url, timeout=30) as r:
            return at, Image.open(io.BytesIO(r.read())).convert('RGB')

    sheet = Image.new('RGB', (len(cols) * 256, len(rows) * 256))
    with ThreadPoolExecutor(16) as pool:
        for (x, y), im in pool.map(tile, [(x, y) for x in cols for y in rows]):
            sheet.paste(im, ((x - cols[0]) * 256, (y - rows[0]) * 256))
    x, y = SHEET_X - cols[0] * 256, SHEET_Y - rows[0] * 256
    OUT.mkdir(parents=True, exist_ok=True)
    sheet.crop((x, y, x + W, y + H)).save(OUT / 'world.webp', quality=80, method=6)


def disc(n):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))


def is_water(im):
    r, g, b = (im[..., i].astype(int) for i in range(3))
    return (b >= r + 9) & (b >= g - 6) & (b > 62)


def find_land(im):
    water = cv2.morphologyEx(is_water(cv2.medianBlur(im, 5)).astype(np.uint8), cv2.MORPH_CLOSE, disc(7))
    wide = cv2.copyMakeBorder(cv2.morphologyEx(water, cv2.MORPH_OPEN, disc(11)), 1, 1, 1, 1,
                              cv2.BORDER_CONSTANT, value=1)
    _, part = cv2.connectedComponents(wide, connectivity=4)
    sea = (part == part[0, 0])[1:-1, 1:-1].astype(np.uint8)
    sea |= cv2.dilate(sea, disc(5)) & water
    land = cv2.morphologyEx(1 - sea, cv2.MORPH_OPEN, disc(3))
    # The Iceberg is as blue as its sea: found by how bright it is instead.
    ice = np.zeros_like(land)
    box = np.s_[60:195, 1600:1680]
    ice[box] = im[box].min(2) > 165
    land |= cv2.morphologyEx(ice, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    n, part, stats, _ = cv2.connectedComponentsWithStats(land, connectivity=8)
    for i in range(1, n):
        if stats[i, 4] < 90:
            land[part == i] = 0
    return land


def grow(im, land, places):
    """Every pixel's region, as if all of it were one piece of land."""
    h, w = H // Q, W // Q
    ground = cv2.resize(land, (w, h), interpolation=cv2.INTER_AREA) > 0
    wet = is_water(cv2.resize(cv2.medianBlur(im, 5), (w, h), interpolation=cv2.INTER_AREA))
    cost = np.where(ground, np.where(wet, RIVER, 1), SEA)
    ditch, west, east = (TOP - DITCH) // Q, (2944 - LEFT) // Q, (3392 - LEFT) // Q
    dist, near, heap = np.full((h, w), np.inf), np.zeros((h, w), np.int16), []
    for region, x, y in places:
        dist[y // Q, x // Q], near[y // Q, x // Q] = 0, region
        heap.append((0., y // Q, x // Q))
    heapq.heapify(heap)
    steps = [(dy, dx, 1.41 if dx and dy else 1.) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dx or dy]
    while heap:
        d, a, b = heapq.heappop(heap)
        if d > dist[a, b]:
            continue
        for dy, dx, s in steps:
            y, x = a + dy, b + dx
            if not (0 <= y < h and 0 <= x < w):
                continue
            over = west <= x <= east and (a < ditch) != (y < ditch)
            e = d + s * (OVER_DITCH if over else cost[y, x])
            if e < dist[y, x]:
                dist[y, x], near[y, x] = e, near[a, b]
                heapq.heappush(heap, (e, y, x))
    soft = [cv2.GaussianBlur(cv2.resize((near == i).astype(np.float32), (W, H)), (0, 0), 7)
            for i in range(len(REGIONS))]
    return np.argmax(soft, 0).astype(np.int16)


def share_out(land, grown, places, nobodys):
    """Region of every pixel; -1 for sea and for islands with no region."""
    region = np.where(land > 0, grown, -1).astype(np.int16)
    n, part, stats, _ = cv2.connectedComponentsWithStats(land, connectivity=8)
    mainland = [i for i in range(1, n) if stats[i, 4] > 100_000]
    coast = np.where(np.isin(part, mainland), region, -1)
    for i in range(1, n):
        if i in mainland:
            continue
        x, y, w, h, area = stats[i]
        reach = cv2.dilate(cv2.copyMakeBorder((part[y:y + h, x:x + w] == i).astype(np.uint8),
                                              12, 12, 12, 12, cv2.BORDER_CONSTANT), np.ones((17, 17), np.uint8))

        def on(px, py):
            a, b = py - y + 12, px - x + 12
            return 0 <= a < reach.shape[0] and 0 <= b < reach.shape[1] and reach[a, b]

        here = [r for r, px, py in places if on(px, py)]
        to = -1
        if here:
            to = max(set(here), key=here.count)
        elif area < 1200 and not any(on(px, py) for px, py in nobodys):
            # A loose rock belongs to the coast it lies off.
            by = coast[max(0, y - 26):y + h + 26, max(0, x - 26):x + w + 26]
            by = by[by >= 0]
            if by.size > 20:
                to = np.bincount(by).argmax()
        region[part == i] = to
    return region


def path(mask, least=70):
    """The outline of a mask as absolute M/L/Z steps, in whole map pixels."""
    mask = (cv2.GaussianBlur(mask.astype(np.float32), (0, 0), 2.2) > .5).astype(np.uint8)
    double = cv2.resize(mask, None, fx=2, fy=2, interpolation=cv2.INTER_NEAREST)
    d = ''
    for c in cv2.findContours(double, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]:
        if cv2.contourArea(c) / 4 < least:
            continue
        c = (cv2.approxPolyDP(c, 3, True).reshape(-1, 2) / 2).round().astype(int)
        if len(c) > 3:
            d += 'M' + 'L'.join(f'{x} {y}' for x, y in c) + 'Z'
    return d


def main():
    if '--picture' in sys.argv:
        fetch_picture()
    im = np.array(Image.open(OUT / 'world.webp').convert('RGB'))
    data = json.loads((HERE / 'region-places.json').read_text())
    places = [(REGIONS.index(r), x - LEFT, TOP - y) for _, r, x, y in data['places']]
    nobodys = [(x - LEFT, TOP - y) for _, x, y in data['no_region']]
    land = find_land(im)
    region = share_out(land, grow(im, land, places), places, nobodys)
    close = lambda m, i: cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, disc(13)) & ((region < 0) | (region == i))
    out = {
        'regions': {k: path(close(region == i, i)) for i, k in enumerate(REGIONS)},
        'all': path(cv2.morphologyEx((region >= 0).astype(np.uint8), cv2.MORPH_CLOSE, disc(13))),
    }
    (OUT / 'areas.json').write_text(json.dumps(out, separators=(',', ':')) + '\n')
    print({k: d.count('M') for k, d in out['regions'].items()})


if __name__ == '__main__':
    main()
