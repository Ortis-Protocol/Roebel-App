"""Fetch the open data a 3D town plate is built from, for one bounding box:
LoD2 buildings (LAiV M-V, CC BY 4.0, credit "© GeoBasis-DE/M-V <year>") and the
OpenStreetMap context (ODbL, credit "© OpenStreetMap contributors").

First save the tile index (2.4 MB) of the state's building feed:
  curl -o dataset.xml "https://www.geodaten-mv.de/dienste/gebaeude_atom?type=dataset&id=8397b554-5cb9-4274-8be8-c20490d9a6e8"
then:
  python3 fetch_town.py dataset.xml <outdir> <south> <west> <north> <east>
Röbel: 53.355 12.565 53.400 12.645. Next step: build_plate.py."""
import re, sys, os, html, json, urllib.request, urllib.parse, zipfile
feed, out, S, W, N, E = sys.argv[1], sys.argv[2], *map(float, sys.argv[3:7])
os.makedirs(out + "/lod2", exist_ok=True)
txt = open(feed, encoding="utf8").read()
links = re.findall(r'<link rel="section" href="([^"]+)"[^>]*bbox="([^"]+)"', txt)
def get(url, data=None):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": "town-model-fetch"})
    return urllib.request.urlopen(req, timeout=180).read()
n = 0
for href, bbox in links:
    s, w, n_, e = map(float, bbox.split())
    if n_ < S or s > N or e < W or w > E: continue
    url = html.unescape(href); name = url.split("file=")[1]
    p = f"{out}/lod2/{name}"
    if not os.path.exists(p): open(p, "wb").write(get(url))
    zipfile.ZipFile(p).extractall(out + "/lod2")
    n += 1; print("tile", name, os.path.getsize(p))
print(n, "tiles")
q = f"""[out:json][timeout:120];(
way["highway"]({S},{W},{N},{E});way["natural"]({S},{W},{N},{E});relation["natural"="water"]({S},{W},{N},{E});
way["landuse"]({S},{W},{N},{E});way["leisure"]({S},{W},{N},{E});way["waterway"]({S},{W},{N},{E});
way["railway"]({S},{W},{N},{E});way["man_made"]({S},{W},{N},{E});node["natural"="tree"]({S},{W},{N},{E});
node["amenity"]({S},{W},{N},{E});node["shop"]({S},{W},{N},{E});node["tourism"]({S},{W},{N},{E});
);out body geom;"""
raw = get("https://overpass-api.de/api/interpreter", urllib.parse.urlencode({"data": q}).encode())
open(out + "/osm.json", "wb").write(raw)
print("osm elements", len(json.loads(raw)["elements"]), len(raw), "bytes")
