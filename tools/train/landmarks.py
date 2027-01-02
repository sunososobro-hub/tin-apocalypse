"""Landmarks beside the line (#1356) out of https://github.com/pondahai/train_sim (MIT, Copyright (c) 2025-2026 彭大海; map data
in it © OpenStreetMap contributors, ODbL).

  GIT_LFS_SKIP_SMUDGE=1 git clone https://github.com/pondahai/train_sim <folder> && git -C <folder> checkout <commit of train.json>
  pip install numpy scipy pillow numba PyOpenGL pygame shapely
  python3 tools/train/landmarks.py <folder> [out folder, src/resources/landmarks] [--any]     --any takes another commit, to try it

Their scene_parser.py reads the scene, with the place and the turn of every file in it, and the vertex functions of their
renderer.py make the shapes: neither the format nor a place is written here. Which files, and what their pictures become, is in
landmarks.json; one more landmark is one more line there. Nothing of their pictures is taken: a picture is a material of the
game or a plain color, a palette is colors of ours by the place in it, and a card (a thin box that only carries a picture with
holes) is cut out as `card` says. What landmarks.json does not know is drawn plain and said at the end.

index.json, which the game always has: where each is, how far off it is seen, which ways of the map give way, and its decks.
  decks: [half a width, lanes one way, the other way, meters of sidewalk on each side, then x, z, y of each bend]. No lanes: for people.
    The game carries this file in its code, so it is small: x and z in 1/20 m, y in 1/50 m, each less the one of the bend before
  widths: only where a deck changes its width, by the number of the deck: half a width at each bend
  apart: paths of the map that come down from it by themselves, not as high as the ramp beside them
  stands: [x, z, meters around] where a tower of it stands that the map has as a building
  trim: what of its ways goes on past the ends of its decks is the map's again
  outline: rings [x, z, x, z, ...] around all of it, holes as well: what of the map is in there gives way (`clear` of landmarks.json: meters around it)
  anchors: where it stands on the ground [x, z]. Meters north and east of the origin; y over the land of the reference
What a landmark of landmarks.json may say, besides:
  ground: {over}: it stands on one spot, its lowest corner so far over the land. {y}: a bridge, the reference has its land at that height.
    {y, ends}: its land there is not flat: every deck that ends lower than `ends` over `y` ends on the ground, which lies between those as
    the game has its own
  decks: of each picture the lanes, or those by the width where it is widest, the sidewalks by the width, `sheet`: the box is a thin sheet on a girder and only its top is taken,
    `varies`: its width changes along the way, `keepsRight`: one way, with the same the other way on its left
  cut: {at, to} [lat, lon]: what is beyond `at`, seen that way, is left out
  stands: [lat, lon, metres around]: the map has buildings in the place of its towers, those give way
  trim: those of `ways` that go on past the ends of the decks are only given up as far as the decks go
  small: metres, a part with two sides below it is not seen from afar
  thin: {long, wide, color}: of those the ones as long as `long` are, as cables: so wide and in that color, or nothing would be left of them
  shorten: [lat, lon] of places on decks that end there, with what carries them: the map goes on from there
  join: metres, an end high up goes on so far at most to a deck it does not quite reach
  bends: {across, up}: metres a deck may be off where bends are left out

<name>.bin.gz: the shapes. Uint32 length of the JSON that follows, the JSON, then int32 (centimetres), little endian: all x, all y, all z, each
less the one before it, three vertices to a triangle. JSON: `vertices` and `groups`, each [material or "", how many vertices are seen from afar,
runs of [color, vertices], and how many of the first are only seen from afar, if any].
"""
import contextlib
import gzip
import io
import json
import math
import os
import subprocess
import sys

import numpy as np
import shapely

HERE = os.path.dirname(os.path.abspath(__file__))
WORLD = 20037508.34
PLAIN = '#bdb9b0'
# metres: a box no thicker than this carries a picture
CARD = 0.05
# metres: ends of decks closer than this are one, and a deck that ends lower over the land than `LAND` stands on it
JOINT = 1.2
LAND = 0.25
# metres: two decks over each other that differ by less are one road, and how much the narrower one goes below the other
LAYERED = 0.4
LOWER = 0.05
# metres: openings narrower than twice this, and square metres: yards smaller than this, are part of an outline
GAP = 1
HOLE = 60
# metres: how far an outline may be from what it goes around
SMOOTH = 1.5


def mercator(lat, lon):
    """MathUtils.degrees2meters of the game: x to the north, z to the east."""
    return math.log(math.tan((90 + lat) * math.pi / 360)) * WORLD / math.pi, lon * WORLD / 180


def ears(ring):
    """Triangles of a simple outline, by cutting off its corners."""
    cross = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    points = [tuple(p) for p in ring]
    if sum(a[0] * b[1] - a[1] * b[0] for a, b in zip(points, points[1:] + points[:1])) < 0:
        points.reverse()
    done = []
    while len(points) > 3:
        for i, b in enumerate(points):
            a, c = points[i - 1], points[(i + 1) % len(points)]
            if cross(a, b, c) > 1e-9 and not any(
                    p not in (a, b, c) and min(cross(a, b, p), cross(b, c, p), cross(c, a, p)) >= 0 for p in points):
                done.append((a, b, c))
                del points[i]
                break
        else:
            sys.exit('an outline of landmarks.json crosses itself')
    return done + [tuple(points)]


def outline_of(triangles, clear):
    """Rings around what triangles (n, 3, [x, z]) cover from above, `clear` meters away from it."""
    flat = shapely.polygons(triangles)
    whole = shapely.unary_union(flat[shapely.area(flat) > 1e-4])
    # rails and posts that nearly touch are one; no bends that nobody sees
    whole = whole.buffer(clear + GAP, join_style='mitre').buffer(-GAP, join_style='mitre').simplify(SMOOTH)
    rings = [ring for part in getattr(whole, 'geoms', [whole]) for ring in (part.exterior, *(hole for hole in part.interiors if shapely.Polygon(hole).area > HOLE))]
    return [[round(float(c), 1) for point in ring.coords[:-1] for c in point] for ring in rings]


def cut_out(card, wide, high):
    """The triangles of a card, 0..1 across and up."""
    if 'outline' in card:
        return ears(card['outline'])
    if 'star' in card:
        spikes, inner = card['star']
        ring = [(0.5 + 0.5 * r * math.sin(a), 0.5 + 0.5 * r * math.cos(a))
                for k in range(spikes * 2) for a, r in [(k * math.pi / spikes, 1 if k % 2 == 0 else inner)]]
        return [((0.5, 0.5), a, b) for a, b in zip(ring, ring[1:] + ring[:1])]
    bars = card['bars']
    half_u, half_v = bars['wide'] / 2 / wide, bars['wide'] / 2 / high
    boxes = [(0, v - half_v, 1, v + half_v) for v in bars['across']]
    # `up`: so many of them, `every`: one in so many meters
    count = bars['up'] if 'up' in bars else max(2, round(wide / bars['every']) + 1)
    boxes += [(u - half_u, bars['across'][0], u + half_u, bars['across'][-1]) for u in np.linspace(half_u, 1 - half_u, count)]
    return [t for a, b, c, d in boxes for t in (((a, b), (c, b), (c, d)), ((a, b), (c, d), (a, d)))]


def closest(p, chains):
    """The deck nearest to a place [x, z]: how far, which, after which bend and the share of the way to the next"""
    best = (math.inf,)
    for chain in chains:
        for i, (a, b) in enumerate(zip(chain['points'], chain['points'][1:])):
            way = (b - a)[[0, 2]]
            t = min(1, max(0, (p - a[[0, 2]]) @ way / (way @ way)))
            away = float(np.linalg.norm(p - a[[0, 2]] - way * t))
            if away < best[0]:
                best = (away, chain, i, t)
    return best


def is_on(p, chains):
    """Is a place [x, y, z, half] on one of these decks, as high as it is"""
    for chain in chains:
        away, _, i, t = closest(p[[0, 2]], [chain])
        at = chain['points'][i] + (chain['points'][i + 1] - chain['points'][i]) * t
        # past its end it is off it
        if away < at[3] and abs(at[1] - p[1]) < LAYERED and not (away > 0.1 and (i, t) in ((0, 0), (len(chain['points']) - 2, 1))):
            return True
    return False


def is_part(corners, deck):
    """Does a shape (n, 3) belong to a stretch of a deck: its girder, rail or pier"""
    middle = (corners.min(axis=0) + corners.max(axis=0)) / 2
    away, _, i, t = closest(middle[[0, 2]], [{'points': deck}])
    at = deck[i] + (deck[i + 1] - deck[i]) * t
    return away < at[3] + 0.4 and (i, t) not in ((0, 0), (len(deck) - 2, 1)) and -2.5 < corners[:, 1].max() - at[1] < 1.6


def simpler(points, across, up):
    """Which bends of a deck [x, y, z, half] stay, so that none is farther off than that"""
    if len(points) < 3:
        return points
    a, b = points[0], points[-1]
    way = (b - a)[[0, 2]]
    off = []
    for p in points[1:-1]:
        t = min(1, max(0, (p - a)[[0, 2]] @ way / (way @ way)))
        d = np.abs(p - a - (b - a) * t)
        off.append(max(math.hypot(d[0], d[2]) / across, d[3] / across, d[1] / up))
    worst = int(np.argmax(off))
    if off[worst] <= 1:
        return [a, b]
    return simpler(points[:worst + 2], across, up)[:-1] + simpler(points[worst + 1:], across, up)


def pack(deck, head=4, units=(20, 20, 50)):
    """The bends of a deck as `unpackDeck` of the game reads them"""
    bends = [round(v * units[i % 3]) for i, v in enumerate(deck[head:])]
    return [*deck[:head], *(v - (bends[i - 3] if i >= 3 else 0) for i, v in enumerate(bends))]


def main(ref, out, any_commit):
    with open(os.path.join(HERE, 'landmarks.json'), encoding='utf-8') as f:
        rules = json.load(f)
    with open(os.path.join(HERE, 'train.json'), encoding='utf-8') as f:
        pinned = json.load(f)
    head = subprocess.run(['git', '-C', ref, 'rev-parse', 'HEAD'], capture_output=True, text=True, check=True).stdout.strip()
    dirty = subprocess.run(['git', '-C', ref, 'status', '--porcelain', '--untracked-files=no'], capture_output=True, text=True, check=True).stdout
    if dirty or head != pinned['commit'] and not any_commit:
        sys.exit(f"the checkout has to be {pinned['commit']} and unchanged, it is {head}")
    sys.path.insert(0, os.path.abspath(ref))
    sys.dont_write_bytecode = True
    with contextlib.redirect_stdout(io.StringIO()):
        import renderer
        import scene_parser
        scene = scene_parser.parse_scene_file(os.path.join(os.path.abspath(ref), rules['scene']), load_textures=False)

    # of each kind: what makes its vertices, and where its picture and the place on it stand in the data
    kinds = {'building': (scene.buildings, renderer.building_world_vertices, 16, 10), 'cylinder': (scene.cylinders, renderer.cylinder_world_vertices, 15, 9),
             'sphere': (scene.spheres, renderer.sphere_world_vertices, 15, 9), 'flexroof': (scene.flexroofs, renderer.flexroof_world_vertices, 16, None)}
    wanted = {name for landmark in rules['landmarks'] for name in landmark['files']}
    objects, other = {name: [] for name in wanted}, {}
    for attr, listed in vars(scene).items():
        for entry in listed if isinstance(listed, list) else []:
            if isinstance(entry, tuple) and len(entry) == 2 and isinstance(entry[1], tuple):
                source = str(entry[0]).rsplit(':', 1)[0]
                if source in wanted:
                    kind = entry[1][0]
                    if kind in kinds:
                        objects[source].append((kind, entry[1]))
                    else:
                        other[f'{source}: {attr}'] = other.get(f'{source}: {attr}', 0) + 1

    def look_of(picture):
        return next((rules['pictures'][k] for k in sorted(rules['pictures'], key=len, reverse=True) if picture.startswith(k)), None)

    def swatch_of(look, uv):
        n = look['across']
        return int(uv[0] * n) + n * int((1 - uv[1]) * n)

    unknown, listed, report = {}, [], {}
    os.makedirs(out, exist_ok=True)
    for old in os.listdir(out):
        if old.endswith('.bin.gz'):
            os.remove(os.path.join(out, old))

    for landmark in rules['landmarks']:
        decks_of, leave = landmark.get('decks', {}), landmark.get('leave', [])
        shapes, segments, counts = [], [], {}
        for source in landmark['files']:
            if not objects[source]:
                sys.exit(f'{source} is not in the scene')
            for kind, data in objects[source]:
                _, vertices_of, file_at, uv_at = kinds[kind]
                picture = os.path.splitext(os.path.basename(data[file_at] or ''))[0]
                # a color of a palette alone: its name and the place of it
                look = look_of(picture) or {}
                swatch = swatch_of(look, data[uv_at:uv_at + 2]) if 'swatches' in look else None
                if picture in leave or f'{picture} {swatch}' in leave:
                    continue
                v = np.asarray(vertices_of(data), dtype=float)[:, :3]
                if not len(v) or len(v) % 3 or not np.isfinite(v).all():
                    continue
                shapes.append((kind, data, picture, v, data[uv_at:uv_at + 2] if uv_at else (0, 0)))
        land = landmark['ground'].get('y')
        if land is None:
            land = min(v[:, 1].min() for _, _, _, v, _ in shapes) + landmark['ground']['over']

        everything = np.concatenate([v for _, _, _, v, _ in shapes])
        middle = (everything.min(axis=0) + everything.max(axis=0)) / 2
        lat0, lon0 = scene.world_to_latlon(middle[0], middle[2])
        ox, oz = mercator(lat0, lon0)
        scale = 1 / math.cos(math.radians(lat0))
        # their world is flat and so is a landmark: the corners say how it lies on the map
        corners = [(middle[0] + a, middle[2] + b) for a, b in ((0, 0), (100, 0), (0, 100))]
        at = [[(m - o) / scale for m, o in zip(mercator(*scene.world_to_latlon(*c)), (ox, oz))] for c in corners]
        turn = np.array([np.subtract(at[1], at[0]) / 100, np.subtract(at[2], at[0]) / 100])

        def place(v):
            """(n, 3) of their world to meters north, over their land, east of the origin."""
            xz = (v[:, [0, 2]] - middle[[0, 2]]) @ turn + at[0]
            return np.column_stack([xz[:, 0], v[:, 1] - land, xz[:, 1]])

        cut = None
        if 'cut' in landmark:
            at_cut, to_cut = [(np.array(mercator(*landmark['cut'][k])) - (ox, oz)) / scale for k in ('at', 'to')]
            cut = np.concatenate([at_cut, (to_cut - at_cut) / np.linalg.norm(to_cut - at_cut)])
            shapes = [s for s in shapes if (place(s[3]).mean(axis=0)[[0, 2]] - cut[:2]) @ cut[2:] < 0]

        small, thin, ends = landmark.get('small', rules['small']), landmark.get('thin'), landmark['ground'].get('ends')
        groups = {}
        for kind, data, picture, v, uv in shapes:
            deck = decks_of.get(picture)
            ours = place(v).reshape(-1, 3, 3)
            # the map of the game counts the other way round: so that the front of a triangle stays its front
            if np.linalg.det(turn) < 0:
                ours = ours[:, [0, 2, 1]]
            if deck:
                normal = np.cross(ours[:, 1] - ours[:, 0], ours[:, 2] - ours[:, 0])
                flat = np.abs(normal[:, 1]) > 0.8 * np.linalg.norm(normal, axis=1)
                # which way of the middle of the box its plane runs: a thin one on a slope has corners below higher than some above
                top = flat & (((ours.mean(axis=(0, 1)) - ours[:, 0]) * normal).sum(axis=1) * normal[:, 1] < 0)
                # on the ground the map has that road already
                if ends is None and ours[top][:, :, 1].max() < LAND / 2:
                    continue
                c = np.unique(ours[top].reshape(-1, 3).round(4), axis=0)
                if len(c) != 4:
                    sys.exit(f'a deck of {picture} is no box')
                across = min(range(1, 4), key=lambda i: abs(np.linalg.norm(c[i] - c[0]) - data[7]))
                a = (c[0] + c[across]) / 2
                b = sum(c[i] for i in range(1, 4) if i != across) / 2
                segments.append((a, b, data[7] / 2, picture))
                if deck.get('sheet'):
                    counts[picture] = counts.get(picture, 0) + 1
                    continue
                # the game lays the road on it
                ours = ours[~top]
            counts[picture] = counts.get(picture, 0) + 1
            look = {'key': 'concrete'} if deck else look_of(picture)
            if look is None:
                unknown[picture or '(none)'] = unknown.get(picture or '(none)', 0) + 1
                look = {'color': PLAIN}
            color = look.get('color', '#ffffff')
            if 'swatches' in look:
                color = look['swatches'][swatch_of(look, uv)]
            sizes = sorted(data[7:10] if kind == 'building' else [data[7] * 2, data[7] * 2, data[8]] if kind == 'cylinder' else np.ptp(v, axis=0))
            if 'card' in look and kind == 'building' and min(data[7:9]) <= CARD:
                # from the box as it lies in itself to where it stands
                box = np.asarray(kinds[kind][1]((data[0], 0., 0., 0., 0., 0., 0., *data[7:])), dtype=float)[:, :3]
                # with no turn at all their parser may still turn it half round: both are the same card
                fit, *_ = np.linalg.lstsq(np.column_stack([box, np.ones(len(box))]), place(v), rcond=None)
                low, high = box.min(axis=0), box.max(axis=0)
                # thin from front to back, or from side to side
                along, flat_side = (0, 2) if data[8] <= CARD else (2, 0)
                points = np.ones((0, 4))
                for t in cut_out(look['card'], high[along] - low[along], data[9]):
                    corners = np.ones((3, 4))
                    corners[:, [along, 1]] = low[[along, 1]] + np.array(t) * (high - low)[[along, 1]]
                    corners[:, flat_side] = (low[flat_side] + high[flat_side]) / 2
                    points = np.concatenate([points, corners])
                ours = (points @ fit).reshape(-1, 3, 3)
                sizes = [sizes[0], *([0.1, 0.1] if 'bars' in look['card'] else sizes[1:])]
            is_small = sizes[1] < small
            groups.setdefault(look.get('key', ''), {}).setdefault((1 if is_small else 0, color), []).append(ours)
            if thin and is_small and kind == 'building' and sizes[2] >= thin['long']:
                wide = [max(size, thin['wide']) for size in data[7:10]]
                fat = place(np.asarray(vertices_of((*data[:7], *wide, *data[10:])), dtype=float)[:, :3]).reshape(-1, 3, 3)
                groups.setdefault('', {}).setdefault((-1, thin['color']), []).append(fat[:, [0, 2, 1]] if np.linalg.det(turn) < 0 else fat)

        # the decks: chains of boxes, one behind the other
        chains = []
        for a, b, half, picture in segments:
            varies = decks_of[picture].get('varies')
            a, b = np.append(a, half), np.append(b, half)
            for last in reversed(chains):
                if last['picture'] != picture or last['half'] != half and not varies:
                    continue
                points, apart = last['points'], lambda p, q: np.linalg.norm((p - q)[:3])
                if len(points) == 2 and min(apart(points[0], p) for p in (a, b)) < min(JOINT, *(apart(points[1], p) for p in (a, b))):
                    points.reverse()
                if apart(points[-1], b) < JOINT:
                    a, b = b, a
                if apart(points[-1], a) < JOINT:
                    points[-1] = (points[-1] + a) / 2
                    points.append(b)
                    break
            else:
                chains.append({'half': half, 'picture': picture, 'points': [a, b]})
        for spot in landmark.get('shorten', []):
            p = (np.array(mercator(*spot)) - (ox, oz)) / scale
            away, chain, i, t = closest(p, chains)
            points = chain['points']
            if away > chain['half']:
                sys.exit(f'no deck of {landmark["name"]} is at {spot}')
            end = points[i] + (points[i + 1] - points[i]) * t
            # the shorter piece goes: a deck is shortened near the end it has on the ground
            if points[0][1] < points[-1][1]:
                gone, chain['points'] = [*points[:i + 1], end], [end, *points[i + 1:]]
            else:
                gone, chain['points'] = [end, *points[i + 1:]], [*points[:i + 1], end]
            for look in groups.values():
                for key, parts in look.items():
                    look[key] = [part for part in parts if not is_part(part.reshape(-1, 3), gone)]
        if 'join' in landmark:
            for chain in chains:
                for end, before in ((0, 1), (-1, -2)):
                    p = chain['points'][end]
                    way = (p - chain['points'][before]) * (1, 1, 1, 0) / np.linalg.norm((p - chain['points'][before])[[0, 2]])
                    others = [c for c in chains if c is not chain]
                    reach = next((m for m in np.arange(0, landmark['join'], 0.25) if is_on(p + way * m, others)), 0)
                    if reach and p[1] > (ends or LAND):
                        chain['points'][end] = p + way * (reach + 0.25)
        if 'bends' in landmark:
            for chain in chains:
                chain['points'] = simpler(chain['points'], **landmark['bends'])
        # cars keep right: on the left of one way lies the other
        for chain in chains:
            if not decks_of[chain['picture']].get('keepsRight'):
                continue
            a, b = chain['points'][len(chain['points']) // 2 - 1:][:2]
            way, nearest = b - a, None
            for beside in chains:
                for c, d in zip(beside['points'], beside['points'][1:]) if beside is not chain and beside['picture'] == chain['picture'] else ():
                    # one that crosses, or lies above, is not the other way
                    if abs(way[[0, 2]] @ (d - c)[[0, 2]]) < 0.9 * np.linalg.norm(way[[0, 2]]) * np.linalg.norm((d - c)[[0, 2]]) or abs(c[1] - a[1]) > 4:
                        continue
                    t = min(1, max(0, ((a + b) / 2 - c)[[0, 2]] @ (d - c)[[0, 2]] / ((d - c)[[0, 2]] @ (d - c)[[0, 2]])))
                    off = (c + (d - c) * t - (a + b) / 2)[[0, 2]]
                    if nearest is None or np.linalg.norm(off) < np.linalg.norm(nearest):
                        nearest = off
            # x is north and z east: on the right is what is clockwise
            if nearest is not None and way[0] * nearest[1] - way[2] * nearest[0] > 0:
                chain['points'].reverse()
        if ends is not None:
            feet = np.array([p for chain in chains for p in (chain['points'][0], chain['points'][-1]) if p[1] < ends])

            def sink(points):
                """The land of the reference under (n, 3+) places, between the feet as `createLand` of the game has it"""
                weight = 1 / (((points[:, None, [0, 2]] - feet[None][:, :, [0, 2]]) ** 2).sum(axis=2) + 0.01)
                return (weight @ feet[:, 1]) / weight.sum(axis=1) - 0.02
            for chain in chains:
                chain['points'] = [p - (0, h, 0, 0) for p, h in zip(chain['points'], sink(np.array(chain['points'])))]
            for look in groups.values():
                for triangles in (t for listed_ in look.values() for t in listed_):
                    triangles[:, :, 1] -= sink(triangles.reshape(-1, 3)).reshape(-1, 3)
        # where a ramp leaves a road both lie at one height: the narrower one a little lower, or they would flicker
        for i, chain in enumerate(chains):
            for j, wider in enumerate(chains):
                if (-wider['half'], j) >= (-chain['half'], i):
                    continue
                for p in chain['points']:
                    for a, b in zip(wider['points'], wider['points'][1:]):
                        way, off = (b - a)[[0, 2]], (p - a)[[0, 2]]
                        t = min(1, max(0, off @ way / (way @ way)))
                        top = a[1] + (b[1] - a[1]) * t
                        # a sheet lies on its own girder, which the narrower road must not sink into
                        reach = LOWER if decks_of[chain['picture']].get('sheet') else LAYERED
                        if np.linalg.norm(off - way * t) < wider['half'] + chain['half'] and -reach < p[1] - top < reach:
                            p[1] = min(p[1], top - min(LOWER, reach / 2))
        anchors, decks, widths = [], [], {}
        for chain in chains:
            deck = decks_of[chain['picture']]
            widest = max(float(p[3]) for p in chain['points']) * 2
            lanes = deck['lanes'] if isinstance(deck['lanes'][0], int) else next(n for least, n in deck['lanes'] if widest >= least)
            walk = next((w for least, w in deck['walk'] if chain['half'] * 2 >= least), 0)
            decks.append([chain['half'], *lanes, walk, *(round(float(p), 2) for x, y, z, _ in chain['points'] for p in (x, z, y))])
            halves = [round(float(p[3]), 2) for p in chain['points']]
            if len(set(halves)) > 1:
                widths[len(decks) - 1] = halves
            anchors += [[round(float(x), 1), round(float(z), 1)] for x, y, z, _ in (chain['points'][0], chain['points'][-1]) if y < LAND]

        columns, groups_out = [], []
        for key in sorted(groups):
            runs, far, only = [], 0, 0
            for level, color in sorted(groups[key]):
                triangles = np.concatenate(groups[key][(level, color)])
                columns.append(triangles.reshape(-1, 3))
                runs.append([color, len(triangles) * 3])
                far += 0 if level > 0 else len(triangles) * 3
                only += len(triangles) * 3 if level < 0 else 0
            groups_out.append([key, far, runs, *([only] if only else [])])
        v = np.round(np.concatenate(columns) * 100).astype('<i4')
        header = json.dumps({'vertices': len(v), 'groups': groups_out}, separators=(',', ':')).encode()
        header += b' ' * (-len(header) % 4)
        body = b''.join(np.diff(v[:, k], prepend=0).astype('<i4').tobytes() for k in range(3))
        packed = gzip.compress(np.array([len(header)], dtype='<u4').tobytes() + header + body, 9, mtime=0)
        with open(os.path.join(out, f"{landmark['name']}.bin.gz"), 'wb') as f:
            f.write(packed)
        flat = v[:, [0, 2]] / 100
        entry = {
            'name': landmark['name'], 'lat': round(lat0, 8), 'lon': round(lon0, 8), 'reach': math.ceil(float(np.hypot(flat[:, 0], flat[:, 1]).max())),
            'within': landmark['within'], 'near': landmark['near'],
        }
        if landmark.get('solid'):
            entry['solid'] = True
        if 'clear' in landmark:
            entry['outline'] = outline_of(np.concatenate([part for group in groups.values() for listed_parts in group.values() for part in listed_parts])[:, :, [0, 2]], landmark['clear'])
        if 'smooth' in landmark:
            entry['smooth'] = landmark['smooth']
        if decks:
            entry.update(ways=landmark['ways'], anchors=anchors, decks=[pack(deck) for deck in decks])
        if widths:
            entry['widths'] = widths
        entry.update({k: landmark[k] for k in ('trim', 'apart') if k in landmark})
        if 'stands' in landmark:
            entry['stands'] = [[*(round(float(v), 1) for v in (np.array(mercator(lat, lon)) - (ox, oz)) / scale), r] for lat, lon, r in landmark['stands']]
        listed.append(entry)
        report[landmark['name']] = {'objects': counts, 'vertices': len(v), 'from afar': sum(g[1] for g in groups_out), 'bytes': len(packed),
                                    'decks': len(decks), 'anchors': len(anchors), 'low': round(float(v[:, 1].min()) / 100, 2), 'high': round(float(v[:, 1].max()) / 100, 2)}

    index = {
        'source': {'repo': pinned['repo'], 'commit': head, 'licence': 'MIT, Copyright (c) 2025-2026 彭大海', 'map': '© OpenStreetMap contributors (ODbL)'},
        'materials': rules['materials'], 'landmarks': listed,
    }
    with open(os.path.join(out, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(index, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print(json.dumps(report, ensure_ascii=False, indent=1))
    print('index.json', os.path.getsize(os.path.join(out, 'index.json')), 'bytes. Pictures not in landmarks.json:', unknown or 'none', '. Other kinds of shapes, left out:', other or 'none')


if __name__ == '__main__':
    words = [w for w in sys.argv[1:] if w != '--any']
    if len(words) not in (1, 2):
        sys.exit(__doc__)
    main(words[0], words[1] if len(words) == 2 else os.path.join(HERE, '../../src/resources/landmarks'), '--any' in sys.argv)
