#!/usr/bin/env python3
"""Renders every app icon size from assets/brand/app-icon.svg (the Figma master, 110x110 units).

Needs Google Chrome (for exact SVG filter rendering) and Pillow:  python3 scripts/render-app-icons.py
"""
import pathlib, re, subprocess, tempfile
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
IMG = ROOT / 'assets/images'
SVG = (ROOT / 'assets/brand/app-icon.svg').read_text()
PATH = re.search(r'<path d="([^"]+)"', SVG).group(1)
FLOWER = re.search(r'<g id="Flower".*?</g>', SVG, re.S).group(0)
DEFS = re.search(r'<defs>.*?</defs>', SVG, re.S).group(0)
# Flower bounds in master units; its centre is the centre of rotation in AnimatedSplash too.
X0, X1, Y0, Y1 = 17.0, 94.0, 18.0, 92.3
CX, CY = (X0 + X1) / 2, (Y0 + Y1) / 2


def svg(body, box):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box[0]} {box[1]} {box[2]} {box[2]}" fill="none">{body}{DEFS}</svg>'


def render(markup, size):
    with tempfile.TemporaryDirectory() as d:
        page, out = pathlib.Path(d, 'i.html'), pathlib.Path(d, 'o.png')
        page.write_text(f'<style>*{{margin:0}}svg{{display:block;width:{size}px;height:{size}px}}</style>{markup}')
        subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
                        '--default-background-color=00000000', f'--user-data-dir={d}/p', f'--window-size={size},{size}',
                        f'--screenshot={out}', page.as_uri()], check=True, capture_output=True, timeout=90)
        im = Image.open(out).convert('RGBA')
        assert im.size == (size, size), im.size
        return im


def save(im, *targets):
    for path, size, opaque in targets:
        o = im.resize((size, size), Image.LANCZOS) if im.width != size else im
        (o.convert('RGB') if opaque else o).save(ROOT / path, optimize=True)
        print(path, size)


def centred(width_share):
    """Square viewBox in which the flower is centred and takes `width_share` of the width."""
    s = (X1 - X0) / width_share
    return (CX - s / 2, CY - s / 2, s)


WHITE = f'<path d="{PATH}" fill="#fff"/>'
GRADIENT = '<rect x="-200" y="-200" width="600" height="600" fill="url(#paint0_linear_0_1)"/>'

full = render(svg(re.search(r'<g id="Frame 84">.*</g>(?=\s*<defs>)', SVG, re.S).group(0), (0, 0, 110)), 1024)
save(full, ('assets/images/icon.png', 1024, True), ('public/icons/apple-touch-icon.png', 180, True),
     ('public/icons/icon-192.png', 192, True), ('public/icons/icon-512.png', 512, True),
     ('assets/widgets/app-badge.png', 72, True))

# Browser tab: rounded tile.
mask = render('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 110 110"><rect width="110" height="110" rx="25"/></svg>', 1024)
rounded = full.copy(); rounded.putalpha(mask.getchannel('A'))
save(rounded, ('assets/images/favicon.png', 48, False))

# Android adaptive icon: the launcher shows the middle 72 of 108 dp, so the master's 110 units map to
# that window (viewBox 165 wide) and the gradient fills the rest.
ADAPTIVE = (-27.5, -27.5, 165)
save(render(svg(FLOWER, ADAPTIVE), 1024), ('assets/images/adaptive-icon.png', 1024, False))
adaptive_bg = render(svg(GRADIENT, ADAPTIVE), 1024)
save(adaptive_bg, ('assets/images/adaptive-icon-background.png', 1024, True))
save(render(svg(WHITE, ADAPTIVE), 1024), ('assets/images/adaptive-icon-monochrome.png', 1024, False))

# PWA maskable: safe zone is the middle 80 %.
mk = render(svg(GRADIENT + FLOWER, (-12, -12, 134)), 1024)
save(mk, ('public/icons/maskable-192.png', 192, True), ('public/icons/maskable-512.png', 512, True))

# Alternate icons (Chat-Einstellungen -> App-Symbol): the flower on a flat colour. Keep in sync with
# APP_ICONS (lib/chat-plus/catalog.ts) and APP_ICON_BACKGROUNDS (app.config.ts).
ALT_ICONS = {
    'nacht': ('#000000', '#FFFFFF'),
    'stein': ('#E7E5E4', '#1C1917'),
    'sand': ('#EDE4D3', '#1C1917'),
    'wald': ('#2F4A3A', '#FFFFFF'),
    'see': ('#1F3B57', '#FFFFFF'),
    'abend': ('#7A3E2B', '#FFFFFF'),
}
for name, (bg, fg) in ALT_ICONS.items():
    flower = f'<path d="{PATH}" fill="{fg}"/>'
    flat = f'<rect x="-200" y="-200" width="600" height="600" fill="{bg}"/>'
    save(render(svg(flat + flower, (0, 0, 110)), 1024), (f'assets/images/app-icons/{name}.png', 1024, True))
    save(render(svg(flower, ADAPTIVE), 1024), (f'assets/images/app-icons/{name}-fg.png', 1024, False))

# Status-bar icon (Android uses the alpha only) and the native splash mark. AnimatedSplash draws the
# same path at SPLASH_SHARE of 200 dp, so the hand-off is invisible.
save(render(svg(WHITE, centred(0.92)), 1024), ('assets/images/notification-icon.png', 256, False))
save(render(svg(WHITE, centred(0.6)), 1024), ('assets/images/splash-icon.png', 1024, False),
     ('assets/images/splash-icon-dark.png', 1024, False))
