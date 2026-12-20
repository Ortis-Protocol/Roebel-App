"""Blender: whole town as a square diorama plate, flat colours, exported as GLB for the app.
blender -b -P build_plate.py -- <datadir> <lat> <lon> <out.glb> <preview.png|-> [half_size window_radius]
Writes <out.glb> (town) and <out>-detail.glb (windows and doors, which the app shows only close up).
Model origin = (lat, lon) at ground level; x east, y north (Blender), metres.
Input: the folder fetch_town.py wrote. Röbel: lat 53.3765, lon 12.6075.
The app loads the result through the `map_3d_town` app setting (apps/expo/lib/map/town3d.ts)."""
import bpy, bmesh, sys, glob, json, math, random
import numpy as np
import xml.etree.ElementTree as ET
from mathutils import Vector, Matrix
a = sys.argv[sys.argv.index("--") + 1:]
D, LAT, LON, OUT, PNG = a[0], float(a[1]), float(a[2]), a[3], a[4]
H = float(a[5]) if len(a) > 5 else 1100.0; WIN_R = float(a[6]) if len(a) > 6 else 700.0
random.seed(11); ZS, FH = 1.25, 3.5
# The map's depth buffer cannot tell surfaces apart that lie less than about a metre from
# each other at overview distance, they flicker. So the ground (land, water, green, roads)
# is painted into ONE picture on one flat face, and windows and doors go into a second
# model that is only shown close up. The Z_ values below only order the ground painting.
Z_LAND, Z_WATER, Z_GREEN, Z_WOOD, Z_PATH, Z_ROAD, Z_COBBLE, DEPTH = -4.0, -3.2, -2.6, -2.0, -1.3, -0.7, -0.2, 70.0
GROUND = ("Land", "Water", "Green", "Wood", "Path", "Asphalt", "Cobble"); DETAIL = ("Frame", "Pane", "Door"); TEX = 4096

def utm33(lat, lon):
    A, F, k0, lon0 = 6378137.0, 1 / 298.257222101, 0.9996, math.radians(15)
    e2 = F * (2 - F); ep2 = e2 / (1 - e2); p = math.radians(lat); l = math.radians(lon)
    N = A / math.sqrt(1 - e2 * math.sin(p) ** 2); T = math.tan(p) ** 2; C = ep2 * math.cos(p) ** 2; AA = (l - lon0) * math.cos(p)
    M = A * ((1 - e2 / 4 - 3 * e2**2 / 64 - 5 * e2**3 / 256) * p - (3 * e2 / 8 + 3 * e2**2 / 32 + 45 * e2**3 / 1024) * math.sin(2 * p)
             + (15 * e2**2 / 256 + 45 * e2**3 / 1024) * math.sin(4 * p) - (35 * e2**3 / 3072) * math.sin(6 * p))
    return (k0 * N * (AA + (1 - T + C) * AA**3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * AA**5 / 120) + 500000,
            k0 * (M + N * math.tan(p) * (AA**2 / 2 + (5 - T + 9 * C + 4 * C * C) * AA**4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * AA**6 / 720)))
OX, OY = utm33(LAT, LON)
def loc(lat, lon): x, y = utm33(lat, lon); return (x - OX, y - OY)
def on(x, y, m=0.0): return abs(x) < H - m and abs(y) < H - m
def inside(x, y, p):
    c = False
    for (x1, y1), (x2, y2) in zip(p, p[1:] + p[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1): c = not c
    return c
def clip(p, B=None):
    B = B or H
    for ax, sg in ((0, 1), (0, -1), (1, 1), (1, -1)):
        out = []; ins = lambda q: sg * q[ax] <= B
        for p1, p2 in zip(p, p[1:] + p[:1]):
            if ins(p1) != ins(p2):
                t = (sg * B - p1[ax]) / (p2[ax] - p1[ax]); x = (p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1]))
                out += [p1, x] if ins(p1) else [x]
            elif ins(p1): out.append(p1)
        p = out
        if not p: return []
    return [q for i, q in enumerate(p) if q != p[i - 1]]
def clipseg(x1, y1, x2, y2):  # Liang-Barsky against the plate square
    t0, t1 = 0.0, 1.0
    for p, q in ((-(x2 - x1), x1 + H), (x2 - x1, H - x1), (-(y2 - y1), y1 + H), (y2 - y1, H - y1)):
        if p == 0:
            if q < 0: return None
        else:
            t = q / p
            if p < 0: t0 = max(t0, t)
            else: t1 = min(t1, t)
    if t0 >= t1: return None
    return x1 + (x2 - x1) * t0, y1 + (y2 - y1) * t0, x1 + (x2 - x1) * t1, y1 + (y2 - y1) * t1

bpy.ops.wm.read_factory_settings(use_empty=True)
SC = bpy.context.scene
MATS, BUCKET = {}, {}
def mat(name, rgb, rough=0.9, metal=0.0):
    if name not in MATS:
        m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal; m.diffuse_color = (*rgb, 1); MATS[name] = m
    return name
def face(name, pts):
    v, f = BUCKET.setdefault(name, ([], [])); n = len(v); v.extend(pts); f.append(list(range(n, n + len(pts))))
def quad(name, cx, cy, cz, hw, hh, dx, dy, nx, ny, off):
    ox, oy = nx * off, ny * off
    face(name, [(cx - dx * hw + ox, cy - dy * hw + oy, cz - hh), (cx + dx * hw + ox, cy + dy * hw + oy, cz - hh), (cx + dx * hw + ox, cy + dy * hw + oy, cz + hh), (cx - dx * hw + ox, cy - dy * hw + oy, cz + hh)])
def box(name, cx, cy, z0, z1, hx, hy=None, ang=0.0, top=True):
    hy = hy or hx; c, s = math.cos(ang), math.sin(ang)
    P = [(cx + (sx * hx) * c - (sy * hy) * s, cy + (sx * hx) * s + (sy * hy) * c, z) for z in (z0, z1) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    for f in ([0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]) + (([4, 5, 6, 7],) if top else ()): face(name, [P[i] for i in f])

WALLS = [(0.93, 0.87, 0.74), (0.96, 0.80, 0.50), (0.93, 0.70, 0.60), (0.74, 0.84, 0.86), (0.96, 0.94, 0.88), (0.87, 0.62, 0.42), (0.74, 0.84, 0.66), (0.80, 0.45, 0.36)]
ROOFS = [(0.74, 0.28, 0.17), (0.66, 0.24, 0.16), (0.80, 0.35, 0.20), (0.58, 0.22, 0.16), (0.27, 0.29, 0.34), (0.72, 0.30, 0.20)]
for i, c in enumerate(WALLS): mat(f"Wall{i}", c)
for i, c in enumerate(ROOFS): mat(f"Roof{i}", c, 0.75)
mat("Frame", (0.95, 0.95, 0.92), 0.6); mat("Glass", (0.10, 0.16, 0.22), 0.15, 0.4); mat("Pane", (0.10, 0.16, 0.22), 0.15, 0.4); mat("Door", (0.30, 0.17, 0.10), 0.7); mat("Brick", (0.50, 0.22, 0.15))
mat("Church", (0.86, 0.82, 0.76)); mat("Slate", (0.25, 0.27, 0.31), 0.7)

# ---- buildings + facades ----------------------------------------------------------
NS = {"b": "http://www.opengis.net/citygml/building/1.0", "g": "http://www.opengis.net/gml"}
OCC, COARSE = set(), set(); nb = nw = 0
def rings_of(bl, kind):
    out = []
    for s in bl.iter("{%s}%s" % (NS["b"], kind)):
        for ring in s.iterfind(".//g:exterior//g:posList", NS):
            c = list(map(float, ring.text.split())); pts = [c[i:i + 3] for i in range(0, len(c) - 3, 3)]
            if len(pts) >= 3: out.append(pts)
    return out
for f in glob.glob(D + "/lod2/*.gml"):
    for bl in ET.parse(f).getroot().iter("{%s}Building" % NS["b"]):
        walls, roofs = rings_of(bl, "WallSurface"), rings_of(bl, "RoofSurface")
        if not walls and not roofs: continue
        allp = [p for r in walls + roofs for p in r]; z0 = min(p[2] for p in allp)
        xs, ys = [p[0] - OX for p in allp], [p[1] - OY for p in allp]; mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
        if not (max(map(abs, xs)) < H - 2 and max(map(abs, ys)) < H - 2): continue
        Lc = lambda p: (p[0] - OX, p[1] - OY, (p[2] - z0) * ZS); nb += 1
        fn = bl.findtext("b:function", "", NS); tall = max(p[2] for p in allp) - z0 > 15 or fn.endswith(("_3041", "_3040", "_3044"))
        wm, rm = ("Church", "Slate") if tall else (f"Wall{random.randrange(len(WALLS))}", f"Roof{random.randrange(len(ROOFS))}")
        W, Rf = [[Lc(p) for p in r] for r in walls], [[Lc(p) for p in r] for r in roofs]
        for q in W: face(wm, q)
        for q in Rf: face(rm, q)
        for i in range(int((min(xs) - 1) // 2), int((max(xs) + 1) // 2) + 1):
            for j in range(int((min(ys) - 1) // 2), int((max(ys) + 1) // 2) + 1): OCC.add((i, j))
        COARSE.add((int(mx // 30), int(my // 30)))
        if tall or math.hypot(mx, my) > WIN_R: continue
        foot = [[(p[0] - OX, p[1] - OY) for p in r] for r in rings_of(bl, "GroundSurface")]; cand = []
        for q in W:
            if len(q) < 4: continue
            nx = ny = 0.0
            for (x1, y1, z1), (x2, y2, z2) in zip(q, q[1:] + q[:1]): nx += (y1 - y2) * (z1 + z2); ny += (z1 - z2) * (x1 + x2)
            ln = math.hypot(nx, ny)
            if ln < 1e-6: continue
            nx /= ln; ny /= ln; dx, dy = -ny, nx
            us = [x * dx + y * dy for x, y, z in q]; u0 = min(us); w = max(us) - u0; zs = [p[2] for p in q]; zb = max(min(zs), 0.0); up = [z for z in zs if z > zb + 1.0]
            if not up or w < 2.8: continue
            qx, qy = sum(p[0] for p in q) / len(q), sum(p[1] for p in q) / len(q)
            if any(inside(qx + nx * 0.5, qy + ny * 0.5, r) for r in foot): nx, ny = -nx, -ny
            nf, nc = int((min(up) - zb - 0.3) / FH), int((w - 0.5) / 2.8)
            if nf < 1 or nc < 1: continue
            bx, by, _ = q[us.index(u0)]; cand.append((w if zb < 0.6 else 0, bx, by, dx, dy, nx, ny, zb, w, nf, nc))
        door = max(cand, default=None)
        for c in cand:
            _, bx, by, dx, dy, nx, ny, zb, w, nf, nc = c
            for fl in range(nf):
                for k in range(nc):
                    cx, cy = bx + dx * (k + 0.5) * w / nc, by + dy * (k + 0.5) * w / nc
                    if c is door and fl == 0 and k == nc // 2 and c[0] > 0:
                        quad("Door", cx, cy, zb + 1.3, 0.65, 1.3, dx, dy, nx, ny, 0.45); continue
                    cz = zb + fl * FH + FH * 0.54; nw += 1
                    quad("Frame", cx, cy, cz, 0.68, 0.95, dx, dy, nx, ny, 0.35); quad("Pane", cx, cy, cz, 0.50, 0.77, dx, dy, nx, ny, 0.7)
        rz = [p[2] for q in Rf for p in q]
        if Rf and max(rz) - min(rz) > 1.5:
            q = max(Rf, key=len); cx, cy, cz = (sum(p[i] for p in q) / len(q) for i in range(3)); box("Brick", cx, cy, cz - 0.3, min(max(rz) + 1.0, cz + 2.8), 0.45)
print("buildings", nb, "windows", nw, flush=True)

# ---- ground: plate, water, green, roads ---------------------------------------------
els = json.load(open(D + "/osm.json"))["elements"]
def geom(e): return [loc(p["lat"], p["lon"]) for p in e.get("geometry", [])]
def rings(ways):
    segs = [w for w in ways if len(w) > 1]; out = []
    while segs:
        r = segs.pop(0)
        while r[0] != r[-1]:
            for i, s in enumerate(segs):
                if s[0] == r[-1]: r += s[1:]; segs.pop(i); break
                if s[-1] == r[-1]: r += s[-2::-1]; segs.pop(i); break
            else: break
        if r[0] == r[-1]: out.append(r)
    return out
water, green, wood, park = [], [], [], []
for e in els:
    t = e.get("tags", {})
    if e["type"] == "relation" and t.get("natural") == "water":
        water += rings([geom(m) for m in e["members"] if m.get("role") != "inner" and m.get("geometry")]); continue
    if e["type"] != "way": continue
    g = geom(e)
    if len(g) < 4 or g[0] != g[-1]: continue
    if t.get("natural") == "water": water.append(g)
    elif t.get("natural") == "wood" or t.get("landuse") == "forest": wood.append(g)
    elif t.get("leisure") in ("park", "garden", "playground", "pitch") or t.get("landuse") in ("grass", "meadow", "village_green", "cemetery", "allotments"):
        green.append(g)
        if t.get("leisure") in ("park", "garden") or t.get("landuse") in ("cemetery", "allotments", "village_green"): park.append(list(g))
def cl(polys): return [c for c in (clip(p[:-1] if p[0] == p[-1] else p) for p in polys) if len(c) > 2]
water, green, wood, park = cl(water), cl(green), cl(wood), cl(park)
for name, polys, rgb, z, rough in (("Water", water, (0.20, 0.55, 0.78), Z_WATER, 0.15), ("Green", green, (0.50, 0.74, 0.34), Z_GREEN, 0.95), ("Wood", wood, (0.33, 0.60, 0.28), Z_WOOD, 0.95)):
    mat(name, rgb, rough)
    for p in polys: face(name, [(x, y, z) for x, y in p])
mat("Land", (0.62, 0.80, 0.42), 0.95); face("Land", [(-H, -H, Z_LAND), (H, -H, Z_LAND), (H, H, Z_LAND), (-H, H, Z_LAND)])
mat("Plate", (0.45, 0.33, 0.24), 0.9); box("Plate", 0, 0, -DEPTH, 0, H, top=False)
mat("Rim", (0.93, 0.90, 0.84), 0.8)
for sx, sy, hx, hy in ((0, 1, H + 12, 6), (0, -1, H + 12, 6), (1, 0, 6, H), (-1, 0, 6, H)): box("Rim", sx * (H + 6), sy * (H + 6), -DEPTH, 2.5, hx, hy)
WIDTH = {"primary": 8, "secondary": 7.5, "tertiary": 7, "residential": 6, "unclassified": 6, "living_street": 5.5, "service": 3.5, "pedestrian": 6, "footway": 2.2, "path": 2.0, "cycleway": 2.4, "track": 3.0}
mat("Asphalt", (0.80, 0.78, 0.74), 0.9); mat("Path", (0.90, 0.83, 0.66), 0.95); mat("Cobble", (0.72, 0.68, 0.62), 0.9)
carspots = []
for e in els:
    hw = e.get("tags", {}).get("highway") if e["type"] == "way" else None
    if hw not in WIDTH: continue
    g, h = geom(e), WIDTH[hw] / 2
    name, z = ("Path", Z_PATH) if hw in ("footway", "path", "track", "cycleway") else ("Cobble", Z_COBBLE) if hw in ("pedestrian", "living_street") else ("Asphalt", Z_ROAD)
    for (x1, y1), (x2, y2) in zip(g, g[1:]):
        s = clipseg(x1, y1, x2, y2)
        if not s: continue
        cut = (s[2], s[3]) != (x2, y2) or (s[0], s[1]) != (x1, y1); x1, y1, x2, y2 = s; d = math.hypot(x2 - x1, y2 - y1)
        if d < 1e-6: continue
        ux, uy = (x2 - x1) / d, (y2 - y1) / d; nx, ny = -uy * h, ux * h; ex, ey = (0, 0) if cut else (ux * h * 0.6, uy * h * 0.6)
        P = [clip([(x1 - ex + nx, y1 - ey + ny), (x1 - ex - nx, y1 - ey - ny), (x2 + ex - nx, y2 + ey - ny), (x2 + ex + nx, y2 + ey + ny)])]
        if len(P[0]) > 2: face(name, [(x, y, z) for x, y in P[0]])
        for t in range(0, int(d) + 1):
            px, py = x1 + ux * t, y1 + uy * t; r = int(h // 2) + 1
            for i in range(-r, r + 1):
                for j in range(-r, r + 1): OCC.add((int(px // 2) + i, int(py // 2) + j))
        if name == "Asphalt" and d > 9 and random.random() < 0.10:
            t = random.uniform(3, d - 3); sgn = random.choice((-1, 1)); carspots.append((x1 + ux * t + sgn * -uy * (h - 1.1), y1 + uy * t + sgn * ux * (h - 1.1), math.atan2(uy, ux)))
PAINT = [(0.90, 0.90, 0.90), (0.75, 0.12, 0.10), (0.10, 0.25, 0.50), (0.30, 0.32, 0.35), (0.92, 0.72, 0.15)]
for i, c in enumerate(PAINT): mat(f"Paint{i}", c, 0.35, 0.2)
mat("Tyre", (0.06, 0.06, 0.07))
random.shuffle(carspots)
for x, y, ang in [c for c in carspots if on(c[0], c[1], 8)][:120]:
    p = f"Paint{random.randrange(len(PAINT))}"; c, s = math.cos(ang), math.sin(ang)
    box("Tyre", x, y, 0, 0.45, 1.9, 0.9, ang, top=False); box(p, x, y, 0.4, 1.1, 2.2, 0.9, ang); box("Glass", x - 0.2 * c, y - 0.2 * s, 1.1, 1.7, 1.15, 0.8, ang)
MAXV = 60000  # Mapbox loads 16-bit indices only: no mesh part may exceed 65,535 vertices
def build(names):
  for name, (v, f) in ((n, BUCKET[n]) for n in names if n in BUCKET):
      parts, cur, n = [], [], 0
      for fc in f:
          if n + len(fc) > MAXV and cur: parts.append(cur); cur, n = [], 0
          cur.append(fc); n += len(fc)
      parts.append(cur)
      for k, fs in enumerate(parts):
          base = fs[0][0]; vv = v[base:fs[-1][-1] + 1]; pn = name if len(parts) == 1 else f"{name}.{k}"
          me = bpy.data.meshes.new(pn); me.from_pydata(vv, [], [[i - base for i in fc] for fc in fs]); me.materials.append(MATS[name]); me.update(); SC.collection.objects.link(bpy.data.objects.new(pn, me))

# Ground: paint the flat layers from straight above into one picture, then replace them by one face.
build(GROUND)
import os, tempfile
cam = bpy.data.objects.new("Bake", bpy.data.cameras.new("Bake")); cam.data.type = "ORTHO"; cam.data.ortho_scale = 2 * H; cam.data.clip_end = 500; cam.location = (0, 0, 200); SC.collection.objects.link(cam); SC.camera = cam
SC.render.engine = "BLENDER_WORKBENCH"; SC.display.shading.light = "FLAT"; SC.display.shading.color_type = "MATERIAL"; SC.display.render_aa = "16"
SC.view_settings.view_transform = "Standard"; SC.render.resolution_x = SC.render.resolution_y = TEX; SC.render.resolution_percentage = 100
SC.render.image_settings.file_format = "JPEG"; SC.render.image_settings.quality = 88; SC.render.filepath = os.path.join(tempfile.mkdtemp(), "ground.jpg")
bpy.ops.render.render(write_still=True)
for o in list(SC.objects): bpy.data.objects.remove(o, do_unlink=True)
img = bpy.data.images.load(SC.render.filepath); img.pack()
gm = bpy.data.materials.new("Ground"); gm.use_nodes = True; gb = gm.node_tree.nodes["Principled BSDF"]; gb.inputs["Roughness"].default_value = 0.95
tx = gm.node_tree.nodes.new("ShaderNodeTexImage"); tx.image = img; gm.node_tree.links.new(tx.outputs["Color"], gb.inputs["Base Color"])
me = bpy.data.meshes.new("Ground"); me.from_pydata([(-H, -H, 0), (H, -H, 0), (H, H, 0), (-H, H, 0)], [], [[0, 1, 2, 3]]); uv = me.uv_layers.new(name="UVMap")
for k, c in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))): uv.data[k].uv = c
me.materials.append(gm); me.update(); SC.collection.objects.link(bpy.data.objects.new("Ground", me))
build([n for n in BUCKET if n not in GROUND])


# ---- plants: a few low-poly models stamped many times ---------------------------------
def free(x, y): return on(x, y, 6) and (int(x // 2), int(y // 2)) not in OCC and not any(inside(x, y, p) for p in water)
trees = [p for p in (loc(e["lat"], e["lon"]) for e in els if e["type"] == "node" and e.get("tags", {}).get("natural") == "tree") if on(*p, 6)]
bushes = []
for polys, per in ((wood, 210), (park, 500)):
    for p in polys:
        xs, ys = [q[0] for q in p], [q[1] for q in p]
        for _ in range(int((max(xs) - min(xs)) * (max(ys) - min(ys)) / per)):
            x, y = random.uniform(min(xs), max(xs)), random.uniform(min(ys), max(ys))
            if inside(x, y, p) and free(x, y): trees.append((x, y))
for _ in range(26000):
    x, y = random.uniform(-H, H), random.uniform(-H, H); cx, cy = int(x // 30), int(y // 30)
    if free(x, y) and any((cx + i, cy + j) in COARSE for i in (-1, 0, 1) for j in (-1, 0, 1)): (trees if random.random() < 0.3 else bushes).append((x, y))
def jitter(vs, k):
    for v in vs: v.co += Vector((random.uniform(-k, k), random.uniform(-k, k), random.uniform(-k, k)))
def tag(vs, mi):
    for f in {f for v in vs for f in v.link_faces}: f.material_index = mi
def template(kind):
    bm = bmesh.new()
    if kind == "conifer":
        tag(bmesh.ops.create_cone(bm, cap_ends=False, segments=4, radius1=0.03, radius2=0.02, depth=0.3, matrix=Matrix.Translation((0, 0, 0.15)))["verts"], 2)
        for k in range(3):
            t = k / 3; r = (1 - t) * 0.20 + 0.07
            vs = bmesh.ops.create_cone(bm, cap_ends=False, segments=7, radius1=r, radius2=0.0, depth=0.42, matrix=Matrix.Translation((0, 0, 0.36 + t * 0.62)) @ Matrix.Rotation(k * 0.7, 4, "Z"))["verts"]; jitter(vs, r * 0.08); tag(vs, 1)
    elif kind == "broadleaf":
        tag(bmesh.ops.create_cone(bm, cap_ends=False, segments=4, radius1=0.035, radius2=0.025, depth=0.5, matrix=Matrix.Translation((0, 0, 0.25)))["verts"], 2)
        for k in range(3):
            ox, oy, oz = (random.uniform(-0.16, 0.16), random.uniform(-0.16, 0.16), random.uniform(-0.05, 0.12)) if k else (0, 0, 0.05)
            r = random.uniform(0.17, 0.26)
            vs = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r, matrix=Matrix.Translation((ox, oy, 0.66 + oz)))["verts"]; jitter(vs, r * 0.14); tag(vs, 0)
    else:
        vs = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.6, matrix=Matrix.Translation((0, 0, 0.3)) @ Matrix.Diagonal((1.2, 1.2, 0.8, 1)))["verts"]; jitter(vs, 0.1); tag(vs, 0)
    bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.verts.ensure_lookup_table()
    r = (np.array([v.co[:] for v in bm.verts], dtype=np.float32), np.array([[v.index for v in f.verts] for f in bm.faces], dtype=np.int32), np.array([f.material_index for f in bm.faces], dtype=np.int32)); bm.free(); return r
TPL = {k: [template(k) for _ in range(5)] for k in ("conifer", "broadleaf", "bush")}
CO, TRI, MATI, off = [], [], [], 0
def stamp(kind, x, y, s):
    global off
    co, tri, mi = random.choice(TPL[kind]); an = random.uniform(0, 6.28); c, sn = math.cos(an), math.sin(an)
    q = np.empty_like(co); q[:, 0] = (co[:, 0] * c - co[:, 1] * sn) * s + x; q[:, 1] = (co[:, 0] * sn + co[:, 1] * c) * s + y; q[:, 2] = co[:, 2] * s + Z_LAND
    CO.append(q); TRI.append(tri + off); MATI.append(mi); off += len(co)
PLANT_MATS = (mat("Leaf", (0.30, 0.62, 0.26)), mat("Needle", (0.14, 0.40, 0.22)), mat("Bark", (0.42, 0.29, 0.20))); nplants = 0
def flush():
    global CO, TRI, MATI, off, nplants
    if not CO: return
    co, tri, mi = np.concatenate(CO), np.concatenate(TRI), np.concatenate(MATI)
    me = bpy.data.meshes.new(f"Plants.{nplants}"); me.vertices.add(len(co)); me.vertices.foreach_set("co", co.ravel())
    me.loops.add(tri.size); me.loops.foreach_set("vertex_index", tri.ravel()); me.polygons.add(len(tri)); me.polygons.foreach_set("loop_start", np.arange(0, tri.size, 3, dtype=np.int32))
    me.polygons.foreach_set("material_index", mi); me.polygons.foreach_set("use_smooth", np.ones(len(tri), dtype=bool)); me.update(); me.validate()
    for n in PLANT_MATS: me.materials.append(MATS[n])
    SC.collection.objects.link(bpy.data.objects.new(me.name, me)); CO, TRI, MATI, off = [], [], [], 0; nplants += 1
for kind, x, y, s in [("conifer" if random.random() < 0.28 else "broadleaf", x, y, random.uniform(9, 16)) for x, y in trees] + [("bush", x, y, random.uniform(1.4, 2.8)) for x, y in bushes]:
    stamp(kind, x, y, s)
    if off > 20000: flush()  # smooth plants gain vertices at material seams on export
flush()
tris = sum(len(p.vertices) - 2 for o in SC.objects for p in o.data.polygons)
print("trees", len(trees), "bushes", len(bushes), "objects", len(SC.objects), "triangles", tris, flush=True)

def export(path, pick):
    for o in SC.objects: o.select_set(pick(o))
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_cameras=False, export_lights=False, export_texcoords=True, export_image_format="JPEG", export_yup=True)
is_detail = lambda o: o.name.split(".")[0] in DETAIL
export(OUT, lambda o: not is_detail(o)); export(OUT[:-4] + "-detail.glb", is_detail)
if PNG != "-":
    w = bpy.data.worlds.new("W"); SC.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.92, 0.95, 0.98, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.55
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN")); sun.data.energy = 2.2; sun.data.angle = math.radians(4); sun.rotation_euler = (math.radians(50), 0, math.radians(-50)); SC.collection.objects.link(sun)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); cam.data.lens = 70; cam.data.clip_end = 20000
    cam.location = (2600, -3600, 3100); cam.rotation_euler = (Vector((0, 0, -60)) - cam.location).to_track_quat("-Z", "Y").to_euler(); SC.collection.objects.link(cam); SC.camera = cam
    SC.render.engine = "CYCLES"; SC.cycles.samples = 64; SC.cycles.use_denoising = True
    try:
        pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "METAL"; pr.get_devices()
        for d in pr.devices: d.use = True
        SC.cycles.device = "GPU"
    except Exception as ex: print("gpu off", ex)
    SC.render.image_settings.file_format = "PNG"; SC.render.resolution_x, SC.render.resolution_y = 1600, 1200; SC.view_settings.view_transform = "Standard"; SC.render.filepath = PNG
    bpy.ops.render.render(write_still=True)
print("done")
