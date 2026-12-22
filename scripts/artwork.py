"""Second half of `npm run artwork` (scripts/artwork.mjs captures the raw PNGs into node_modules/.cache/artwork/).
Crops the logo to its ink, writes logo.webp / logo-blank.webp, positions the splash's loading bar in index.html, and writes og-image.jpg.
Needs Pillow."""
import json
import re
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'node_modules/.cache/artwork'
UI = ROOT / 'public/assets/ui'
PAD = 14

# Logo: one crop box (taken from the full lockup) for both variants, so the bar position is the same in each.
full = Image.open(RAW / 'logo.png').convert('RGBA')
l, t, r, b = full.getchannel('A').point(lambda a: 255 if a > 6 else 0).getbbox()
box = (max(0, l - PAD), max(0, t - PAD), min(full.width, r + PAD), min(full.height, b + PAD))
for name in ('logo', 'logo-blank'):
    img = Image.open(RAW / f'{name}.png').convert('RGBA').crop(box)
    img.save(UI / f'{name}.webp', quality=92, alpha_quality=100, method=6)
W, H = box[2] - box[0], box[3] - box[1]
print(f'logo.webp {W}x{H}')

# Splash loading bar: a parallelogram where the tagline sat, in the lockup's own skewed and tilted frame (see #splash in index.html).
g = json.loads((RAW / 'logo.json').read_text())
bar_h = g['f'] * 0.1
pct = lambda v: f'{v * 100:.3f}%'
vars_ = ';'.join([
    f'--ox:{pct((g["ox"] - box[0]) / W)}',
    f'--oy:{pct((H - (g["oy"] - box[1])) / H)}',
    f'--w:{pct(g["w"] / W)}',
    f'--r:{g["w"]:.0f}/{g["h"]:.0f}',
    f'--bl:{pct(g["tl"] / g["w"])}',
    f'--bt:{pct((g["tt"] + (g["th"] - bar_h) / 2) / g["h"])}',
    f'--bw:50%',
    f'--bh:{pct(bar_h / g["h"])}',
    f'--ar:{W}/{H}',
])
index = ROOT / 'index.html'
html = index.read_text()
patched = re.sub(r'/\*bar\*/.*?/\*bar\*/', lambda _: f'/*bar*/{vars_};/*bar*/', html, flags=re.S)
if patched != html:
    index.write_text(patched)
    print('index.html: logo bar positions updated')

# Social card: supersampled capture of the real start screen (no controls), shrunk to 1200x630.
bg = Image.open(RAW / 'og-background.png').convert('RGB').resize((1200, 630), Image.LANCZOS)
out = ROOT / 'public/assets/img/og-image.jpg'
bg.save(out, quality=88, optimize=True, progressive=True)
print(f'{out.relative_to(ROOT)} {out.stat().st_size // 1024} KB')
