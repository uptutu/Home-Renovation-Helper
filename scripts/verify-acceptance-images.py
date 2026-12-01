#!/usr/bin/env python3
import hashlib
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
PROMPTS = json.loads((ROOT / 'scripts' / 'acceptance-image-prompts.json').read_text(encoding='utf-8'))
if len(PROMPTS) != 43:
    raise SystemExit(f'expected 43 prompts, got {len(PROMPTS)}')
IMG_DIR = ROOT / 'public' / 'guides' / 'ai'
OUT = ROOT / 'output' / 'acceptance-contact-sheet.jpg'
OUT.parent.mkdir(parents=True, exist_ok=True)

items = []
report = []
for index, title in enumerate(PROMPTS, 1):
    slug = 'acceptance-' + hashlib.sha1(title.encode('utf-8')).hexdigest()[:12]
    file = IMG_DIR / (slug + '.jpg')
    if not file.exists():
        raise SystemExit(f'missing: {title} -> {file}')
    with Image.open(file) as im:
        im.load()
        if im.format != 'JPEG':
            raise SystemExit(f'not JPEG: {title} {im.format}')
        if im.width < 768 or im.height < 576:
            raise SystemExit(f'too small: {title} {im.size}')
        items.append((index, title, im.convert('RGB').copy()))
        report.append({'index': index, 'title': title, 'file': str(file.relative_to(ROOT)), 'width': im.width, 'height': im.height, 'bytes': file.stat().st_size})

cols = 4
thumb_w, thumb_h = 320, 240
label_h = 34
rows = (len(items) + cols - 1) // cols
sheet = Image.new('RGB', (cols * thumb_w, rows * (thumb_h + label_h)), '#f7f3ea')
draw = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 16)
except Exception:
    font = ImageFont.load_default()
for i, (index, title, im) in enumerate(items):
    x = (i % cols) * thumb_w
    y = (i // cols) * (thumb_h + label_h)
    im.thumbnail((thumb_w, thumb_h))
    sheet.paste(im, (x + (thumb_w - im.width) // 2, y + (thumb_h - im.height) // 2))
    draw.text((x + 8, y + thumb_h + 8), f'{index:02d}  {title}', fill='#292b26', font=font)

sheet.save(OUT, quality=88)

for part in range((len(items) + 14) // 15):
    chunk = items[part * 15:(part + 1) * 15]
    part_sheet = Image.new('RGB', (cols * 480, ((len(chunk) + cols - 1) // cols) * (360 + 40)), '#f7f3ea')
    part_draw = ImageDraw.Draw(part_sheet)
    for j, (index, title, im) in enumerate(chunk):
        x = (j % cols) * 480
        y = (j // cols) * (360 + 40)
        im.thumbnail((480, 360))
        part_sheet.paste(im, (x + (480 - im.width) // 2, y + (360 - im.height) // 2))
        part_draw.text((x + 10, y + 366), f'{index:02d}  {title}', fill='#292b26', font=font)
    part_file = OUT.with_name(f'acceptance-contact-sheet-{part + 1}.jpg')
    part_sheet.save(part_file, quality=90)

(OUT.parent / 'acceptance-image-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(f'verified {len(items)} images; contact sheet: {OUT}')
