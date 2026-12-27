"""Build the gallery from the photos in images/.

Put full-size photos straight into images/, named like:

    Road (Japan).jpg            -> title "Road", in the Japan tab
    Road (Tokyo, Japan).jpg     -> same tab, and the location reads "Tokyo, Japan"
    Road.jpg                    -> no tab; it only appears under "All"

The tab is whatever comes after the last comma in the brackets. For each photo
this makes web-sized WebP copies in images/gallery/ (with all hidden data, GPS
included, removed): a tiny black-and-white and a tiny colour one for the wall, and
two bigger ones for an opened photo. It also rewrites js/photos.js with the titles,
tabs, dates and camera settings. GitHub runs it on every push (see .github/workflows/site.yml);
the originals themselves are never published to the website.

Run it yourself with:  python tools/build_gallery.py   (needs: pip install pillow)
"""
import colorsys
import json
import math
import os
import re
import sys
import unicodedata
from datetime import datetime

from PIL import Image, ImageOps, ImageStat, ExifTags

try:  # iPhone .heic photos, if the extra package is installed
    from pillow_heif import register_heif_opener
    register_heif_opener()
except ImportError:
    pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, 'images')
OUT = os.path.join(SOURCE, 'gallery')
DATA = os.path.join(ROOT, 'js', 'photos.js')
WALL = 480  # the longest side of the wall's tiny copies
TYPES = ('.jpg', '.jpeg', '.png', '.heic', '.webp')
TAGS = {v: k for k, v in ExifTags.TAGS.items()}
MONTHS = 'January February March April May June July August September October November December'.split()


def slugify(text):
    # Accents become plain letters, so "café" gives "cafe" rather than "caf"
    text = unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', text.lower()).strip('-') or 'photo'


def parse_name(filename):
    stem = os.path.splitext(filename)[0].strip()
    match = re.match(r'^(.*?)\s*\(([^()]+)\)\s*$', stem)
    if not match:
        return stem, None, None
    title, where = match.group(1).strip(), match.group(2).strip()
    group = where.split(',')[-1].strip()
    place = where if ',' in where else None
    return title or stem, group, place


SCANNERS = ('NORITSU', 'EZ CONTROLLER', 'FRONTIER', 'FUJI FRONTIER', 'EPSON SCAN', 'SILVERFAST')


def is_film_scan(exif):
    text = ' '.join(str(exif.get(tag, '')) for tag in (271, 272, 305)).upper()
    return any(name in text for name in SCANNERS)


def details(image):
    exif = image.getexif()
    sub = exif.get_ifd(0x8769)
    if is_film_scan(exif):
        # A lab scan of film: the "camera" is the scanner and the date is the
        # scan date, so neither belongs in the details (set them in details.json)
        return {}, None
    get = lambda name: sub.get(TAGS[name]) or exif.get(TAGS[name])
    info, taken = {}, None
    stamp = get('DateTimeOriginal') or get('DateTime')
    if stamp:
        try:
            taken = datetime.strptime(str(stamp)[:19], '%Y:%m:%d %H:%M:%S')
            info['date'] = f'{MONTHS[taken.month - 1]} {taken.year}'
        except ValueError:
            pass
    if exif.get(272):
        info['camera'] = str(exif.get(272)).strip().strip('\x00')
    settings = []
    if get('FNumber'):
        settings.append(f"f/{float(get('FNumber')):g}")
    if get('ExposureTime'):
        t = float(get('ExposureTime'))
        settings.append(f'1/{round(1 / t)} s' if t < 1 else f'{t:g} s')
    if get('ISOSpeedRatings'):
        settings.append(f"ISO {get('ISOSpeedRatings')}")
    if settings:
        info['settings'] = ' · '.join(settings)
    if get('FocalLength'):
        info['focal'] = f"{float(get('FocalLength')):.1f} mm".replace('.0 mm', ' mm')
    return info, taken


def save(image, path, long_edge):
    copy = image.copy()
    copy.thumbnail((long_edge, long_edge), Image.LANCZOS)
    # WebP: much smaller than JPEG and supported by every current browser. No exif
    # is passed on, so the copy carries no hidden data (GPS included).
    copy.save(path, 'WEBP', quality=80, method=6)
    return copy.size


def save_jpeg(image, path, long_edge):
    copy = image.copy()
    copy.thumbnail((long_edge, long_edge), Image.LANCZOS)
    copy.save(path, 'JPEG', quality=82, optimize=True, progressive=True)


def site_url():
    try:
        with open(os.path.join(ROOT, 'CNAME')) as f:
            return 'https://' + f.read().strip()
    except OSError:
        return ''


def escape(text):
    return (str(text).replace('&', '&amp;').replace('<', '&lt;')
            .replace('>', '&gt;').replace('"', '&quot;'))


SHARE_PAGE = '''<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>{title} — at the mirage</title>
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="robots" content="noindex">
    <meta name="theme-color" content="#000000">
    <!-- The link to share for this photo: shows the photo as the preview, then
         opens it in the gallery -->
    <meta property="og:type" content="article">
    <meta property="og:site_name" content="at the mirage">
    <meta property="og:title" content="{title}">
    <meta property="og:description" content="{description}">
    <meta property="og:url" content="{url}/p/{id}">
    <meta property="og:image" content="{url}/images/gallery/{id}-share.jpg">
    <meta name="twitter:card" content="summary_large_image">
    <meta http-equiv="refresh" content="0; url=../gallery#photo-{id}">
    <script>location.replace('../gallery#photo-{id}');</script>
    <style>html {{ background: #000; }}</style>
</head>
<body></body>
</html>
'''


def write_share_pages(photos):
    folder = os.path.join(ROOT, 'p')
    os.makedirs(folder, exist_ok=True)
    url = site_url()
    keep = set()
    for p in photos:
        where = p.get('place') or p.get('group') or ''
        description = ' · '.join(x for x in [where, p.get('date', '')] if x) or 'at the mirage'
        page = SHARE_PAGE.format(title=escape(p['title']), description=escape(description), url=url, id=p['id'])
        with open(os.path.join(folder, p['id'] + '.html'), 'w', encoding='utf-8') as f:
            f.write(page)
        keep.add(p['id'] + '.html')
    for old in os.listdir(folder):
        if old not in keep:
            os.remove(os.path.join(folder, old))


def is_colour(image):
    small = image.copy()
    small.thumbnail((200, 200))
    return ImageStat.Stat(small.convert('HSV')).mean[1] > 12


DUSK = ((77, 66, 153), (148, 69, 140), (235, 115, 82), (204, 84, 69))  # as in js/mirage.js


def sky_of(image):
    """Four colours for the sky behind an opened photo: the photo's own hues, mixed
    with the site's dusk sky, so every photo has its own and all of them belong here."""
    small = image.convert('RGB').resize((64, 64), Image.BILINEAR).quantize(8, kmeans=4).convert('RGB')
    found = [(n, *colorsys.rgb_to_hsv(*(v / 255 for v in rgb))) for n, rgb in small.getcolors()]
    # What counts: how much of the photo it is, how colourful and how light
    found.sort(key=lambda c: c[0] ** 0.5 * (0.05 + c[2]) * (0.2 + c[3]), reverse=True)
    top = found[:4] * 4
    # The coolest colour goes at the top and the warmest below, as at sunset
    warmth = lambda c: math.cos((c[1] - 0.07) * 2 * math.pi) * c[2]
    picked = sorted(top[:4], key=warmth)
    out = []
    for (_, h, s, _), light, dusk in zip(picked, (0.58, 0.60, 0.88, 0.72), DUSK):
        own = colorsys.hsv_to_rgb(h, min(0.8, s * 1.3), light)
        rgb = [o * 0.55 + d / 255 * 0.45 for o, d in zip(own, dusk)]
        out.append('#' + ''.join(f'{round(v * 255):02x}' for v in rgb))
    return out


def spread(photos):
    """Order the photos so ones shot close together in the same place (like a set
    of portraits) never sit next to each other on the wall, which repeats them in
    a pattern where neighbours are 1, 6, 7 or 8 places apart."""
    n = len(photos)
    if n < 10:
        return photos
    gaps = {1, 6, 7, 8}

    def alike(a, b):
        if a.get('group') != b.get('group') or not a['_taken'] or not b['_taken']:
            return False
        return abs((a['_taken'] - b['_taken']).total_seconds()) < 6 * 3600

    order, left = [], list(photos)
    while left:
        i = len(order)
        near = [order[(i - g) % n] for g in gaps if i - g >= 0]
        near += [order[(i + g) % n] for g in gaps if (i + g) % n < len(order) and i + g >= n]
        pick = next((p for p in left if not any(alike(p, q) for q in near)), left[0])
        order.append(pick)
        left.remove(pick)
    return order


def load_overrides():
    """images/details.json: details to set by hand, by photo title, e.g.
    {"como stairs": {"camera": "Fujifilm film camera", "date": "June 2023"}}"""
    path = os.path.join(SOURCE, 'details.json')
    if not os.path.exists(path):
        return {}
    with open(path, encoding='utf-8') as f:
        data = json.load(f)
    return {k.lower(): v for k, v in data.items() if not k.startswith('_')}


def main():
    os.makedirs(OUT, exist_ok=True)
    overrides = load_overrides()
    files = sorted(f for f in os.listdir(SOURCE)
                   if f.lower().endswith(TYPES) and os.path.isfile(os.path.join(SOURCE, f)))
    photos, used, made = [], set(), set()
    for filename in files:
        title, group, place = parse_name(filename)
        slug = slugify(title)
        while slug in used:
            slug += '-2'
        used.add(slug)
        original = Image.open(os.path.join(SOURCE, filename))
        info, taken = details(original)
        image = ImageOps.exif_transpose(original).convert('RGB')
        width, height = save(image, os.path.join(OUT, f'{slug}-900.webp'), 1200)
        save(image, os.path.join(OUT, f'{slug}-1800.webp'), 2000)
        # Tiny copies for the wall, where a photo is at most 235 pixels tall (twice
        # that on a sharp screen): black and white, and colour for when it's hovered
        save(image.convert('L'), os.path.join(OUT, f'{slug}-wall.webp'), WALL)
        save(image, os.path.join(OUT, f'{slug}-small.webp'), WALL)
        # A JPEG for link previews (not every app shows WebP in previews)
        save_jpeg(image, os.path.join(OUT, f'{slug}-share.jpg'), 1200)
        made.update({f'{slug}-900.webp', f'{slug}-1800.webp', f'{slug}-share.jpg',
                     f'{slug}-wall.webp', f'{slug}-small.webp'})
        entry = {'id': slug, 'title': title}
        if group:
            entry['group'] = group
        if place:
            entry['place'] = place
        entry.update(info)
        for key, value in overrides.get(title.lower(), {}).items():
            if key in ('camera', 'date', 'settings', 'focal', 'place', 'credit'):
                if value:
                    entry[key] = value
                else:
                    entry.pop(key, None)
        entry.update({'wall': f'images/gallery/{slug}-wall.webp', 'small': f'images/gallery/{slug}-small.webp',
                      'src': f'images/gallery/{slug}-900.webp', 'large': f'images/gallery/{slug}-1800.webp',
                      'width': width, 'height': height})
        if is_colour(image):
            entry['colour'] = True
        entry['sky'] = sky_of(image)
        entry['_taken'] = taken
        photos.append(entry)
        print(f'  {filename}  ->  {title}' + (f'  [{group}]' if group else ''))

    photos.sort(key=lambda p: p['_taken'] or datetime.min, reverse=True)  # newest first
    photos = spread(photos)
    for p in photos:
        del p['_taken']

    # Remove web copies of photos that are no longer in images/
    for old in os.listdir(OUT):
        if old not in made:
            os.remove(os.path.join(OUT, old))

    write_share_pages(photos)

    with open(DATA, 'w', encoding='utf-8') as f:
        f.write('// Made by tools/build_gallery.py from the photos in images/ -- edits here are\n')
        f.write('// overwritten. To change a title or tab, rename the photo, e.g. "Road (Japan).jpg".\n')
        f.write('window.PHOTOS = ' + json.dumps(photos, indent=4, ensure_ascii=False) + ';\n')
    print(f'{len(photos)} photos in the gallery')


if __name__ == '__main__':
    sys.exit(main())
