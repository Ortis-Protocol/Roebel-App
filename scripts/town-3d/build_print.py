"""Blender: a 3D-printable square town model (STL + 3MF), same data as build_plate.py.

blender -b -P build_print.py -- <datadir> <lat> <lon> <outdir> [size_m plate_mm building_exaggeration]
Röbel old town (St. Nicolai to St. Marien + harbour): 53.3790 12.6095, 1100 m on 200 mm (about 1:5,500).
<datadir> is what fetch_town.py wrote (lod2/*.gml + osm.json); it must cover the square.

Two bodies, both in millimetres on the same origin (plate corner at 0,0,0):
  *-basis.stl     plate: water sunk to Z_WATER, land at Z_LAND, streets grooved GROOVE deep
  *-gebaeude.stl  LoD2 buildings, clipped at the plate edge, sunk 0.4 mm into the land
  *.3mf           both as one object with two parts (assign a filament per part on a multi-colour printer)
Colours on a single-nozzle printer, by filament change at layer height (0.2 mm layers):
  blue up to Z_WATER + 0.2, land colour up to Z_LAND + 0.2, then white (buildings only rise above that).
Credit required on the product (label on the back): "© GeoBasis-DE/M-V <year>, © OpenStreetMap contributors"."""
import bpy, bmesh, sys, glob, json, math, os, zipfile, time
import numpy as np
import xml.etree.ElementTree as ET

a = sys.argv[sys.argv.index("--") + 1:]
D, LAT, LON, OUT = a[0], float(a[1]), float(a[2]), a[3]
SIZE_M = float(a[4]) if len(a) > 4 else 1100.0
PLATE = float(a[5]) if len(a) > 5 else 200.0
VEX = float(a[6]) if len(a) > 6 else 1.5
Z_WATER, Z_LAND, GROOVE, SINK = 2.0, 3.0, 0.3, 0.4
MIN_FOOTPRINT = 20.0          # m², smaller buildings (sheds, garages) are dropped
S = PLATE / SIZE_M            # mm per metre
HM = SIZE_M / 2
NAME = os.path.basename(os.path.normpath(OUT))
os.makedirs(OUT, exist_ok=True)
t0 = time.time()
def log(*x): print(f"[{time.time() - t0:6.1f}s]", *x, flush=True)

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

# ---- plate height field (metres in the plan, millimetres in height) ------------------
n = 1024; RES = PLATE / n; g = np.linspace(-HM, HM, n + 1)  # power of two for the quadtree
def fill(rings):
    """Even-odd fill of closed rings (metres) onto the vertex grid."""
    E = []
    for r in rings:
        p = np.array(r[:-1] if r[0] == r[-1] else r, dtype=float)
        if len(p) > 2: E.append(np.hstack([p, np.roll(p, -1, axis=0)]))
    M = np.zeros((n + 1, n + 1), bool)
    if not E: return M
    E = np.vstack(E); x1, y1, x2, y2 = E.T
    for j, y in enumerate(g):
        s = (y1 > y) != (y2 > y)
        if not s.any(): continue
        xc = np.sort(x1[s] + (y - y1[s]) * (x2[s] - x1[s]) / (y2[s] - y1[s]))
        M[j] = np.searchsorted(xc, g) % 2 == 1
    return M
def stroke(M, pts, half):
    d = g[1] - g[0]
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        i0, i1 = np.clip([int((min(x1, x2) - half + HM) / d), int((max(x1, x2) + half + HM) / d) + 2], 0, n + 1)
        j0, j1 = np.clip([int((min(y1, y2) - half + HM) / d), int((max(y1, y2) + half + HM) / d) + 2], 0, n + 1)
        if i0 >= i1 or j0 >= j1: continue
        X, Y = np.meshgrid(g[i0:i1], g[j0:j1]); vx, vy = x2 - x1, y2 - y1; L2 = vx * vx + vy * vy
        t = np.clip(((X - x1) * vx + (Y - y1) * vy) / L2, 0, 1) if L2 > 0 else 0
        M[j0:j1, i0:i1] |= np.hypot(X - x1 - t * vx, Y - y1 - t * vy) <= half
def rings(ways):
    segs = [w for w in ways if len(w) > 1]; out = []
    while segs:
        r = segs.pop(0)
        while r[0] != r[-1]:
            for i, s in enumerate(segs):
                if s[0] == r[-1]: r += s[1:]; segs.pop(i); break
                if s[-1] == r[-1]: r += s[-2::-1]; segs.pop(i); break
                if s[-1] == r[0]: r = s[:-1] + r; segs.pop(i); break
                if s[0] == r[0]: r = s[::-1][:-1] + r; segs.pop(i); break
            else: break
        if r[0] == r[-1]: out.append(r)
        else: log("open ring dropped,", len(r), "points")
    return out

els = json.load(open(D + "/osm.json"))["elements"]
def geom(e): return [loc(p["lat"], p["lon"]) for p in e.get("geometry", []) if p]
water = np.zeros((n + 1, n + 1), bool); roads = water.copy(); piers = water.copy()
ROAD_W = {"motorway": 9, "trunk": 8, "primary": 8, "secondary": 7.5, "tertiary": 7, "residential": 6, "unclassified": 6,
          "living_street": 5.5, "pedestrian": 6, "service": 3.6}
for e in els:
    t = e.get("tags", {})
    if e["type"] == "relation" and t.get("natural") == "water":
        water |= fill(rings([geom(m) for m in e["members"] if m.get("geometry")])); continue
    if e["type"] != "way": continue
    p = geom(e)
    if len(p) < 2: continue
    closed = len(p) > 3 and p[0] == p[-1]
    if t.get("natural") == "water" and closed: water |= fill([p])
    elif t.get("waterway") in ("river", "canal", "stream") and not closed: stroke(water, p, 2.5)
    elif t.get("man_made") in ("pier", "breakwater", "groyne", "quay"):
        if closed and t.get("area") != "no": piers |= fill([p])
        else: stroke(piers, p, 1.6)
    elif t.get("highway") in ROAD_W and t.get("area") != "yes" and t.get("tunnel") != "yes":
        stroke(roads, p, max(ROAD_W[t["highway"]], 4.0) / 2)
Hh = np.full((n + 1, n + 1), Z_LAND); Hh[water] = Z_WATER; Hh[piers] = Z_LAND; Hh[roads] = Z_LAND - GROOVE
log(f"plate grid {n + 1}² water {water.mean():.1%} streets {roads.mean():.1%} piers {piers.sum()} cells")

bpy.ops.wm.read_factory_settings(use_empty=True); SC = bpy.context.scene
def mesh_obj(name, verts, faces):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.validate(); me.update()
    ob = bpy.data.objects.new(name, me); SC.collection.objects.link(ob); return ob

# grid surface + walls + bottom = one closed solid. Flat areas are merged by a quadtree; every merged
# square is fanned around its centre over ALL used vertices on its edges, so there are no T-junctions.
def plate_mesh(Hh):
    f0 = (Hh[:-1, :-1] == Hh[1:, :-1]) & (Hh[:-1, :-1] == Hh[:-1, 1:]) & (Hh[:-1, :-1] == Hh[1:, 1:])
    flat, val = [f0], [np.where(f0, Hh[:-1, :-1], np.nan)]
    while flat[-1].shape[0] > 1:
        f, v = flat[-1], val[-1]; q = [v[0::2, 0::2], v[1::2, 0::2], v[0::2, 1::2], v[1::2, 1::2]]
        F = f[0::2, 0::2] & f[1::2, 0::2] & f[0::2, 1::2] & f[1::2, 1::2] & (q[0] == q[1]) & (q[0] == q[2]) & (q[0] == q[3])
        flat.append(F); val.append(np.where(F, q[0], np.nan))
    leaves = []
    for k in range(len(flat)):
        L = flat[k] & ~np.repeat(np.repeat(flat[k + 1], 2, 0), 2, 1) if k + 1 < len(flat) else flat[k]
        leaves.append(np.argwhere(L))
    rough = np.argwhere(~f0)
    mark = np.zeros((n + 1, n + 1), bool)
    for k, ids in enumerate(leaves + [rough]):
        sz = 1 << k if k < len(leaves) else 1; j, i = ids[:, 0] * sz, ids[:, 1] * sz
        for dj in (0, sz):
            for di in (0, sz): mark[j + dj, i + di] = True
    vid = np.full((n + 1, n + 1), -1, np.int64); J_, I_ = np.nonzero(mark); vid[J_, I_] = np.arange(len(J_))
    V = [np.stack([I_ * RES, J_ * RES, Hh[J_, I_]], 1)]; T = []; nv = len(J_)
    j, i = rough[:, 0], rough[:, 1]
    a_, b_, c_, d_ = vid[j, i], vid[j, i + 1], vid[j + 1, i + 1], vid[j + 1, i]
    T += [np.stack([a_, b_, c_], 1), np.stack([a_, c_, d_], 1)]
    ids = leaves[0]; j, i = ids[:, 0], ids[:, 1]
    a_, b_, c_, d_ = vid[j, i], vid[j, i + 1], vid[j + 1, i + 1], vid[j + 1, i]
    T += [np.stack([a_, b_, c_], 1), np.stack([a_, c_, d_], 1)]
    cen, fan = [], []
    for k in range(1, len(leaves)):
        sz = 1 << k
        for jj, ii in leaves[k]:
            j, i = jj * sz, ii * sz
            ring = np.concatenate([vid[j, i:i + sz][mark[j, i:i + sz]], vid[j:j + sz, i + sz][mark[j:j + sz, i + sz]],
                                   vid[j + sz, i + 1:i + sz + 1][mark[j + sz, i + 1:i + sz + 1]][::-1], vid[j + 1:j + sz + 1, i][mark[j + 1:j + sz + 1, i]][::-1]])
            c = nv + len(cen); cen.append(((i + sz / 2) * RES, (j + sz / 2) * RES, Hh[j, i]))
            fan.append(np.stack([np.full(len(ring), c), ring, np.roll(ring, -1)], 1))
    if cen: V.append(np.array(cen)); T += fan
    nv += len(cen)
    loop = [(i, 0) for i in range(n + 1)] + [(n, j) for j in range(1, n + 1)] + [(i, n) for i in range(n - 1, -1, -1)] + [(0, j) for j in range(n - 1, 0, -1)]
    top = np.array([vid[j, i] for i, j in loop if mark[j, i]]); m = len(top)
    bot = V[0][top].copy(); bot[:, 2] = 0
    B_ = nv + np.arange(m); cb = nv + m
    k2 = np.roll(np.arange(m), -1)
    T += [np.stack([top, B_, B_[k2]], 1), np.stack([top, B_[k2], top[k2]], 1), np.stack([np.full(m, cb), B_[k2], B_], 1)]
    V += [bot, np.array([[PLATE / 2, PLATE / 2, 0.0]])]
    return np.concatenate(V), np.concatenate(T)
pv, pt = plate_mesh(Hh)
base = mesh_obj("Basis", pv.tolist(), pt.tolist())
log("plate triangles", len(pt))

# ---- buildings -----------------------------------------------------------------------
NB, NG = "http://www.opengis.net/citygml/building/1.0", "http://www.opengis.net/gml"
KINDS = ("WallSurface", "RoofSurface", "GroundSurface", "ClosureSurface", "OuterCeilingSurface", "OuterFloorSurface")
V, F = [], []; kept = small = 0; tallest = (0, "")
def area(r): return 0.5 * abs(sum(x1 * y2 - x2 * y1 for (x1, y1, *_), (x2, y2, *_) in zip(r, r[1:] + r[:1])))
for f in glob.glob(D + "/lod2/*.gml"):
    for bl in ET.parse(f).getroot().iter("{%s}Building" % NB):
        polys, ground = [], []
        for kind in KINDS:
            for s in bl.iter("{%s}%s" % (NB, kind)):
                for ring in s.iterfind(".//{%s}exterior//{%s}posList" % (NG, NG)):
                    c = list(map(float, ring.text.split())); pts = [(c[i] - OX, c[i + 1] - OY, c[i + 2]) for i in range(0, len(c) - 2, 3)]
                    if pts and pts[0] == pts[-1]: pts = pts[:-1]
                    if len(pts) >= 3: polys.append(pts); (ground.append(pts) if kind == "GroundSurface" else None)
        if not polys: continue
        P = [p for r in polys for p in r]
        if not any(abs(x) < HM and abs(y) < HM for x, y, _ in P): continue
        fa = sum(map(area, ground)) if ground else (max(p[0] for p in P) - min(p[0] for p in P)) * (max(p[1] for p in P) - min(p[1] for p in P))
        if fa < MIN_FOOTPRINT: small += 1; continue
        z0 = min(p[2] for p in P); kept += 1
        if max(p[2] for p in P) - z0 > tallest[0]: tallest = (max(p[2] for p in P) - z0, bl.get("{%s}id" % NG, ""))
        seen = {}
        def vid(p):
            z = Z_LAND - SINK if p[2] < z0 + 0.5 else Z_LAND + (p[2] - z0) * S * VEX
            k = (round(p[0], 2), round(p[1], 2), round(z, 3))
            if k not in seen: seen[k] = len(V); V.append(((p[0] + HM) * S, (p[1] + HM) * S, z))
            return seen[k]
        for r in polys:
            ids = [vid(p) for p in r]; ids = [v for i, v in enumerate(ids) if v != ids[i - 1]]
            if len(set(ids)) >= 3: F.append(ids)
log(f"buildings kept {kept}, dropped small {small}, tallest {tallest[0]:.1f} m -> {tallest[0] * S * VEX:.1f} mm")
bld = mesh_obj("Gebaeude", V, F)
bm = bmesh.new(); bm.from_mesh(bld.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.003)
for co, no in (((0, 0, 0), (-1, 0, 0)), ((PLATE, 0, 0), (1, 0, 0)), ((0, 0, 0), (0, -1, 0)), ((0, PLATE, 0), (0, 1, 0))):
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True)
bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(bld.data); bm.free(); bld.data.update()

# ---- export ----------------------------------------------------------------------------
def tris(ob):
    me = ob.data; me.calc_loop_triangles()
    v = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", v)
    t = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get("vertices", t)
    return v.reshape(-1, 3), t.reshape(-1, 3)
def stl(path, parts):
    T = np.concatenate([v[t] for v, t in parts]); nrm = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
    rec = np.zeros(len(T), dtype=[("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")]); rec["n"], rec["v"] = nrm, T
    with open(path, "wb") as fh: fh.write(b"town model".ljust(80, b" ")); fh.write(np.uint32(len(T)).tobytes()); fh.write(rec.tobytes())
    return len(T)
def threemf(path, parts):
    objs, comps = [], []
    for k, (name, (v, t), color) in enumerate(parts, start=1):
        vs = "".join(f'<vertex x="{x:.4f}" y="{y:.4f}" z="{z:.4f}"/>' for x, y, z in v)
        ts = "".join(f'<triangle v1="{p}" v2="{q}" v3="{r}"/>' for p, q, r in t)
        objs.append(f'<object id="{k + 1}" name="{name}" type="model" pid="1" pindex="{k - 1}"><mesh><vertices>{vs}</vertices><triangles>{ts}</triangles></mesh></object>')
        comps.append(f'<component objectid="{k + 1}"/>')
    mats = "".join(f'<base name="{n_}" displaycolor="{c}"/>' for n_, _, c in parts)
    model = ('<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="de" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">'
             f'<metadata name="Title">{NAME}</metadata><metadata name="Copyright">© GeoBasis-DE/M-V, © OpenStreetMap contributors</metadata>'
             f'<resources><basematerials id="1">{mats}</basematerials>{"".join(objs)}'
             f'<object id="{len(parts) + 2}" name="{NAME}" type="model"><components>{"".join(comps)}</components></object></resources>'
             f'<build><item objectid="{len(parts) + 2}"/></build></model>')
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>')
        z.writestr("_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')
        z.writestr("3D/3dmodel.model", model)
B, G = tris(base), tris(bld)
def open_edges(ob):
    bm = bmesh.new(); bm.from_mesh(ob.data); k = sum(1 for e in bm.edges if not e.is_manifold); bm.free(); return k
log("triangles plate", len(B[1]), "buildings", len(G[1]), "| non-manifold edges plate", open_edges(base), "buildings", open_edges(bld))
stl(f"{OUT}/{NAME}-basis.stl", [B]); stl(f"{OUT}/{NAME}-gebaeude.stl", [G]); stl(f"{OUT}/{NAME}-komplett.stl", [B, G])
threemf(f"{OUT}/{NAME}.3mf", [("Basis (Wasser blau bis %.1f mm, darueber Land)" % (Z_WATER + 0.2), B, "#7FB3D9"), ("Gebaeude (weiss)", G, "#F5F5F2")])
log("written", sorted(os.listdir(OUT)))

# ---- preview renders --------------------------------------------------------------------
def material(name, rgb):
    m = bpy.data.materials.new(name); m.use_nodes = True; m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*rgb, 1)
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.8; return m
mb = bpy.data.materials.new("BasisMat"); mb.use_nodes = True; nt = mb.node_tree
geo = nt.nodes.new("ShaderNodeNewGeometry"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); ramp = nt.nodes.new("ShaderNodeValToRGB")
above = nt.nodes.new("ShaderNodeMath"); above.operation = "GREATER_THAN"; above.inputs[1].default_value = Z_WATER + 0.2
nt.links.new(geo.outputs["Position"], sep.inputs[0]); nt.links.new(sep.outputs["Z"], above.inputs[0]); nt.links.new(above.outputs[0], ramp.inputs["Fac"])
ramp.color_ramp.interpolation = "CONSTANT"; e0, e1 = ramp.color_ramp.elements
e0.position, e0.color = 0.0, (0.30, 0.55, 0.78, 1); e1.position, e1.color = 0.5, (0.72, 0.78, 0.64, 1)
nt.links.new(ramp.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"]); nt.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.8
base.data.materials.append(mb); bld.data.materials.append(material("Weiss", (0.95, 0.95, 0.93)))
w = bpy.data.worlds.new("W"); SC.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.96, 0.96, 0.95, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.35
sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN")); sun.data.energy = 2.2; sun.data.angle = math.radians(3)
sun.rotation_euler = (math.radians(48), 0, math.radians(-35)); SC.collection.objects.link(sun)
SC.render.engine = "CYCLES"; SC.cycles.samples = 48; SC.cycles.use_denoising = True; SC.view_settings.view_transform = "AgX"
try:
    pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "METAL"; pr.get_devices()
    for d_ in pr.devices: d_.use = True
    SC.cycles.device = "GPU"
except Exception as ex: log("gpu off", ex)
from mathutils import Vector
cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); SC.collection.objects.link(cam); SC.camera = cam; cam.data.clip_end = 5000
for tag, loc_, lens, res in (("schraeg", (-95, -150, 210), 46, (1600, 1200)), ("oben", (PLATE / 2, PLATE / 2, 520), 0, (1400, 1400))):
    cam.location = loc_
    if lens: cam.data.type = "PERSP"; cam.data.lens = lens; cam.rotation_euler = (Vector((PLATE / 2, PLATE * 0.47, 0)) - Vector(loc_)).to_track_quat("-Z", "Y").to_euler()
    else: cam.data.type = "ORTHO"; cam.data.ortho_scale = PLATE * 1.04; cam.rotation_euler = (0, 0, 0)
    SC.render.resolution_x, SC.render.resolution_y = res; SC.render.filepath = f"{OUT}/{NAME}-vorschau-{tag}.png"
    bpy.ops.render.render(write_still=True); log("rendered", tag)
log("done")
