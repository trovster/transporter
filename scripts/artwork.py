"""Second half of `npm run artwork` (scripts/artwork.mjs captures the raw PNGs into node_modules/.cache/artwork/).
Encodes logo.webp / logo-blank.webp, positions the splash's loading bar in index.html, and writes og-image.jpg.
Needs Pillow."""
import json
import re
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'node_modules/.cache/artwork'
UI = ROOT / 'public/assets/ui'
TILT = -3  # degrees: the slope of the lettering in brand/logo.svg

for name in ('logo', 'logo-blank'):
    Image.open(RAW / f'{name}.png').convert('RGBA').save(UI / f'{name}.webp', quality=90, alpha_quality=100, method=6)

# Splash loading bar: across the middle of the space the tagline leaves (see #splash in index.html).
g = json.loads((RAW / 'logo.json').read_text())
pct = lambda v: f'{v * 100:.2f}%'
bar_h = 20
vars_ = ';'.join([
    f'--ar:{g["W"]:g}/{g["H"]:g}', f'--tilt:{TILT}deg',
    f'--bl:{pct(g["x"] / g["W"])}', f'--bt:{pct((g["y"] + (g["height"] - bar_h) / 2) / g["H"])}',
    f'--bw:{pct(g["width"] / g["W"])}', f'--bh:{pct(bar_h / g["H"])}',
])
index = ROOT / 'index.html'
html = index.read_text()
patched = re.sub(r'/\*bar\*/.*?/\*bar\*/', lambda _: f'/*bar*/{vars_};/*bar*/', html, flags=re.S)
if patched != html:
    index.write_text(patched)
    print('index.html: logo bar position updated')

out = ROOT / 'public/assets/img/og-image.jpg'
Image.open(RAW / 'og.png').convert('RGB').resize((1200, 630), Image.LANCZOS).save(out, quality=86, optimize=True, progressive=True)
print(f'{out.relative_to(ROOT)} {out.stat().st_size // 1024} KB')
