"""Собирает карты районов из данных Overture Maps / OpenStreetMap.
Запуск: python3 build_maps.py <папка с parquet> <папка для json>"""
import sys, json, math
import pyarrow.parquet as pq, shapely
from shapely import affinity
from shapely.geometry import box, LineString
from shapely.ops import unary_union, linemerge

SRC, OUT = sys.argv[1:3]
AREAS = {
    'center':     ('Центр',       (51.3590, 51.2105, 51.3815, 51.2255), False),
    'zachagansk': ('Зачаганск',   (51.2830, 51.1795, 51.3065, 51.1950), False),
    'new':        ('Новая часть', (51.4210, 51.2385, 51.4445, 51.2535), True),
}
HALF = {'trunk': 21, 'primary': 21, 'secondary': 20, 'tertiary': 18, 'residential': 15,
        'unclassified': 15, 'living_street': 13, 'pedestrian': 13}

def load(n):
    return [(r, shapely.from_wkb(r['geometry'])) for r in pq.read_table(f'{SRC}/{n}.parquet').to_pylist()]

def name(r):
    n = r['names']
    if not n: return None
    ru = dict(n.get('common') or []).get('ru') or n['primary']
    return ru[0].upper() + ru[1:]

def polys(g):
    if g.is_empty: return []
    if g.geom_type == 'Polygon': return [g]
    return [p for p in getattr(g, 'geoms', []) if p.geom_type == 'Polygon']

def lines(g):
    if g.is_empty: return []
    if g.geom_type == 'LineString': return [g]
    return [p for p in getattr(g, 'geoms', []) if p.geom_type == 'LineString']

flat = lambda cs: [round(v) for c in cs for v in c[:2]]
seg, bld, water, use, land = map(load, ('segment', 'building', 'water', 'land_use', 'land'))

for key, (title, (x0, y0, x1, y1), yards) in AREAS.items():
    kx = 111320 * math.cos(math.radians((y0 + y1) / 2)); ky = 111250
    W, H = round((x1 - x0) * kx), round((y1 - y0) * ky)
    to = lambda g: affinity.affine_transform(g, [kx, 0, 0, -ky, -x0 * kx, y1 * ky])
    clip = box(25, 25, W - 25, H - 25); view = box(-120, -120, W + 120, H + 120)
    near = [box(x0 - .003, y0 - .003, x1 + .003, y1 + .003)]
    roads = []
    for r, g in seg:
        if r['subtype'] != 'road' or not g.intersects(near[0]): continue
        hw = HALF.get(r['class'])
        if hw is None and yards and r['class'] == 'service': hw = 12
        if hw is None: continue
        for l in lines(to(g).intersection(clip)):
            roads.append([hw, l.simplify(1.5), name(r)])
    # только связная часть: чтобы змейку не занесло в отрезанный двор
    area = max(polys(unary_union([l.buffer(hw - 6) for hw, l, _ in roads])), key=lambda p: p.area)
    roads = [r for r in roads if r[1].intersects(area) and r[1].length > 3]
    street = unary_union([l.buffer(hw) for hw, l, _ in roads])
    B = []
    for r, g in bld:
        if not g.intersects(near[0]): continue
        g = to(g)
        if not g.intersects(view) or g.area < 45: continue
        for p in polys(g.difference(street.buffer(2))):
            if p.area < 45: continue
            p = p.simplify(1.2)
            fl = r.get('num_floors') or (round(r['height'] / 3) if r.get('height') else 0)
            B.append([min(int(fl) or (5 if g.area > 900 else 1), 16)] + flat(p.exterior.coords[:-1]))
    def area_layer(src, ok, m=300):
        out = []
        for r, g in src:
            if not ok(r) or not g.intersects(near[0]): continue
            for p in polys(shapely.make_valid(to(g)).intersection(view)):
                if p.area > m: out.append(flat(p.simplify(2).exterior.coords[:-1]))
        return out
    WAT = area_layer(water, lambda r: True)
    GRN = area_layer(use, lambda r: r['class'] in ('park', 'garden', 'grass', 'village_green', 'cemetery', 'recreation_ground', 'playground', 'pitch', 'stadium')) \
        + area_layer(land, lambda r: r['class'] in ('wood', 'forest', 'grass', 'scrub', 'grassland'))
    # подписи: вдоль самых длинных прямых кусков улиц, не чаще раза в 380 м
    L = []; by = {}
    for hw, l, n in roads:
        if n: by.setdefault(n, []).append(l)
    for n, ls in by.items():
        m = linemerge(ls) if len(ls) > 1 else ls[0]
        if sum(l.length for l in ls) < 150: continue
        for l in lines(m):
            if l.length < 90: continue
            k = max(1, round(l.length / 380))
            for i in range(k):
                d = l.length * (i + .5) / k
                a, b = l.interpolate(d - 20), l.interpolate(d + 20); c = l.interpolate(d)
                t = math.atan2(b.y - a.y, b.x - a.x)
                if t > math.pi / 2: t -= math.pi
                if t <= -math.pi / 2: t += math.pi
                if any(q[0] == n and math.hypot(q[1] - c.x, q[2] - c.y) < 200 for q in L): continue
                L.append([n, round(c.x), round(c.y), round(t, 2)])
    names = sorted({n for _, _, n in roads if n})
    d = dict(id=key, title=title, w=W, h=H, names=names, roads=[[hw, names.index(n) if n else -1] + flat(l.coords) for hw, l, n in roads],
             buildings=B, water=WAT, green=GRN, labels=L)
    s = json.dumps(d, ensure_ascii=False, separators=(',', ':'))
    open(f'{OUT}/{key}.json', 'w').write(s)
    print(key, W, H, 'roads', len(roads), 'bld', len(B), 'water', len(WAT), 'green', len(GRN), 'labels', len(L),
          'KB', len(s) // 1024, 'street%', round(100 * street.area / W / H), sorted({q[0] for q in L})[:40])
