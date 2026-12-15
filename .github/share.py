"""Baut fuer jeden Post eine eigene kleine Seite mit Vorschau fuer Messenger.

WhatsApp, iMessage und andere lesen von einer verlinkten Seite nur ein paar Angaben im
Seitenkopf (Open Graph): Titel, Beschreibung, Bild. Sie fuehren kein JavaScript aus.
Deshalb bekommt jeder Post aus feed/posts.json eine feste Seite

    feed/p/<id>/index.html     Angaben im Kopf, darunter derselbe Post wie im Feed
    feed/p/<id>/preview.jpg    das Vorschaubild, 1200 x 630, klein genug fuer WhatsApp

Ein Post mit Titel ("title") ist ein Artikel. Er bekommt dazu seine eigene Seite

    writing/<slug>/index.html  Angaben im Kopf (auch JSON-LD), darunter der Artikel als festes HTML,
                               das js/feed.js durch die richtige Darstellung ersetzt
    writing/<slug>/preview.jpg das Vorschaubild wie oben
    writing/index.html         die Liste aller Artikel, ganz ohne JavaScript
    writing/feed.xml           dieselben Artikel als Atom-Feed, mit ganzem Text

und seine Seite unter feed/p/<id>/ bleibt nur fuer alte Links stehen und schickt dorthin weiter.
Seiten von geloeschten Posts und von Entwuerfen fallen weg. Laeuft in .github/workflows/video.yml nach
jeder Aenderung an posts.json, post/version.txt oder diesem Skript; lokal zum Ansehen:
python3 .github/share.py --local
"""
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys
import time
import unicodedata
from datetime import datetime, timezone

from PIL import Image, ImageDraw, ImageFont

SITE = 'https://gianlucasavino.com'
NAME = 'Gian-Luca Savino'
FEED = 'feed'
POSTS = os.path.join(FEED, 'posts.json')
PAGES = os.path.join(FEED, 'p')
WRITING = 'writing'
SLUG = re.compile(r'^[a-z0-9]+(?:-[a-z0-9]+)*$')   # nur so etwas wird ein Ordner unter writing/
TEMPLATE = '8'                       # hochzaehlen, wenn sich Seite oder Vorschaubild aendern
SIZE = (1200, 630)
PAPER, INK, QUIET = (251, 250, 247), (27, 27, 29), (138, 137, 133)
FONTS = [
    'fonts/IBMPlexMono-Regular.ttf',     # die Schrift der Website (IBM Plex Mono), liegt im Repository
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf',
    '/System/Library/Fonts/Supplemental/Courier New.ttf',
]


def run(*args, check=True):
    result = subprocess.run(args, capture_output=True, text=True)
    if check and result.returncode != 0:
        raise RuntimeError('%s\n%s' % (' '.join(args), result.stderr.strip()))
    return result


def plain(text, drop=False):
    """Der Text ohne die Zeichen fuer die Form (siehe js/feed.js). drop: Durchgestrichenes faellt
    ganz weg (fuer Titel, Adresse, Beschreibung und Anriss)."""
    text = text or ''
    if drop:
        text = re.sub(r'~~[^~\n]+~~', '', text)
    text = re.sub(r'\[([^\]\n]+)\]\((?:https?://|mailto:)[^\s)]+\)', r'\1', text)
    text = re.sub(r'~~([^~\n]+)~~', r'\1', text)
    text = re.sub(r'\*\*([^*\n]+)\*\*', r'\1', text)
    text = re.sub(r'\*([^*\s][^*\n]*)\*', r'\1', text)
    text = re.sub(r'`([^`\n]+)`', r'\1', text)
    text = re.sub(r'(?m)^(>\s?|- )', '', text)
    return text.strip()


def plain_title(title):
    return ' '.join(plain(title, drop=True).split())


def text_title(post):
    """Der Titel fuer Stellen ohne Form (<title>, Open Graph, JSON-LD, Atom, Textkarte): "titlePlain",
    wenn der Post einen hat, sonst plain_title. Die Adresse rechnet immer mit plain_title."""
    own = post.get('titlePlain')
    if isinstance(own, str) and own.strip():
        return ' '.join(own.split())
    return plain_title(post.get('title', ''))


INLINE = re.compile(r'(~~[^~\n]+?~~|\*\*[^*\n]+?\*\*|\*[^*\s][^*\n]*?\*|`[^`\n]+?`'
                    r'|\[[^\]\n]+?\]\((?:https?://|mailto:)[^\s)]+\)|https?://[^\s<]+)')


def inline_html(text, links=True):
    """Die Zeichen fuer die Form als Elemente, wie fillInline in js/feed.js: ~~ <s>, ** <strong>,
    * <em>, ` <code>, [Wort](Adresse) und blanke Adressen als Link (links=False: nur das Wort).
    Alles andere wird escaped."""
    out = []
    for index, part in enumerate(INLINE.split(text or '')):
        if not part:
            continue
        if index % 2 == 0:
            out.append(html.escape(part))
        elif part.startswith('~~'):
            out.append('<s>%s</s>' % inline_html(part[2:-2], links))
        elif part.startswith('**'):
            out.append('<strong>%s</strong>' % inline_html(part[2:-2], links))
        elif part.startswith('*'):
            out.append('<em>%s</em>' % inline_html(part[1:-1], links))
        elif part.startswith('`'):
            out.append('<code>%s</code>' % html.escape(part[1:-1]))
        elif part.startswith('['):
            match = re.match(r'^\[([^\]]+)\]\(([^)]+)\)$', part)
            label = inline_html(match.group(1), False)
            out.append('<a href="%s">%s</a>' % (html.escape(match.group(2), quote=True), label) if links else label)
        else:
            url, tail = part, ''
            # Satzzeichen am Ende gehoeren nicht zur Adresse (wie in js/feed.js)
            while re.search(r'[.,;:!?]$', url) or (url.endswith(')') and url.count(')') > url.count('(')):
                tail, url = url[-1] + tail, url[:-1]
            label = html.escape(re.sub(r'/$', '', re.sub(r'^https?://', '', url)))
            out.append(('<a href="%s">%s</a>' % (html.escape(url, quote=True), label) if links else label)
                       + html.escape(tail))
    return ''.join(out)


# Zeilen, die es nur in Artikeln gibt (wie HEADING und FIGURE in js/feed.js): "## Ueberschrift" und
# "![Unterschrift](3 4 wide)", die Anhaenge Nr. 3 und 4 an dieser Stelle.
HEADING = re.compile(r'^(#{2,3}) +(\S.*)$')
FIGURE = re.compile(r'^!\[(.*)\]\( *(\d+(?:[ ,]+\d+)*)((?: +(?:wide|loop))*) *\)\s*$')


def prose(text):
    """Der Text eines Artikels ohne diese Zeilen, fuer Beschreibung, Anriss und Lesezeit."""
    return '\n'.join(line for line in (text or '').replace('\r', '').split('\n')
                     if not HEADING.match(line) and not FIGURE.match(line))


def figure_html(match, media, base):
    """Anhaenge mitten im Text, wie buildFigure in js/feed.js: Bilder und Videos, von einer App ihr
    Vorschaubild. base: Adresse des Ordners feed/."""
    def x(value):
        return html.escape(str(value), quote=True)
    items = [media[int(n) - 1] for n in re.split(r'[ ,]+', match.group(2)) if 0 < int(n) <= len(media)]
    parts = []

    def ratio(item):
        return item['width'] / item['height'] if item.get('width') and item.get('height') else 1
    most = max([ratio(item) for item in items], default=1)
    for item in items:
        kind = item.get('type')
        classes = 'post__media' + (' pixel' if item.get('pixel') else '')
        size = (' width="%d" height="%d"' % (item['width'], item['height'])
                if item.get('width') and item.get('height') and kind != 'app' else '')
        grow = (' style="flex-grow: %.4f; --part: %.4f"' % (ratio(item), ratio(item) / most)
                if len(items) > 1 else '')
        if kind == 'video':
            poster = ' poster="%s"' % x(base + item['poster']) if item.get('poster') else ''
            parts.append('<video class="%s" src="%s"%s%s%s controls muted loop playsinline preload="none"></video>'
                         % (classes, x(base + item['src']), poster, size, grow))
        elif kind == 'image' or (kind == 'app' and item.get('poster')):
            src = item['poster'] if kind == 'app' else item.get('small') if (item.get('width') or 0) > 1080 and item.get('small') else item['src']
            parts.append('<img class="%s" src="%s"%s%s alt="%s" loading="lazy">' % (classes, x(base + src), size, grow, x(item.get('alt', ''))))
        elif kind == 'audio':
            parts.append('<audio class="post__media" src="%s" controls preload="none"></audio>' % x(base + item['src']))
        elif kind != 'app':
            parts.append('<a class="post__file" href="%s">%s</a>' % (x(base + item['src']), html.escape(item.get('name') or item['src'].split('/')[-1])))
    if not parts:
        return ''
    inner = ''.join(parts)
    if len(items) > 1:
        inner = '<div class="article__row%s">%s</div>' % (' article__row--swipe' if len(items) > 2 else '', inner)
    if match.group(1):
        inner += '<figcaption class="article__caption">%s</figcaption>' % inline_html(match.group(1))
    return '<figure class="article__inline%s">%s</figure>' % (' article__inline--wide' if 'wide' in match.group(3) else '', inner)


def body_html(text, media=(), base=''):
    """Der Text eines Artikels als Bloecke, wie buildArticle in js/feed.js: jede Zeile ein <p>,
    Zeilen mit "- " eine Liste, Zeilen mit "> " ein Zitat, dazu Ueberschriften und Anhaenge im Text."""
    blocks, kind, group = [], '', []

    def flush():
        if not group:
            return
        if kind == 'list':
            blocks.append('<ul>%s</ul>' % ''.join('<li>%s</li>' % inline_html(line) for line in group))
        elif kind == 'quote':
            blocks.append('<blockquote><p>%s</p></blockquote>' % '<br>'.join(inline_html(line) for line in group))
        else:
            blocks.extend('<p>%s</p>' % inline_html(line) for line in group)
        group.clear()

    for line in (text or '').replace('\r', '').split('\n'):
        if not line.strip():
            flush()
            kind = ''
            continue
        heading, figure = HEADING.match(line), FIGURE.match(line)
        if heading or figure:
            flush()
            kind = ''
            if heading:
                level = len(heading.group(1))
                blocks.append('<h%d>%s</h%d>' % (level, inline_html(heading.group(2)), level))
            else:
                blocks.extend(filter(None, [figure_html(figure, media, base)]))
            continue
        now = 'quote' if re.match(r'^>\s?', line) else ('list' if line.startswith('- ') else 'text')
        if now != kind:
            flush()
            kind = now
        group.append(re.sub(r'^>\s?', '', line) if now == 'quote' else (line[2:] if now == 'list' else line))
    flush()
    return blocks


def cover_of(post):
    """Der Ausschnitt des ersten Bildes ("cover", Anteile x, y, w, h), wie coverOf in js/feed.js:
    nur mit stimmigen Zahlen und wenn das erste Bild oder Video ein Bild mit Breite und Hoehe ist."""
    c = post.get('cover')
    first = next((m for m in post.get('media', []) if m.get('type') in ('image', 'video')), None)
    if not isinstance(c, dict) or not first or first.get('type') != 'image':
        return None
    values = [c.get(k) for k in 'xywh']
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v <= 1 for v in values):
        return None
    x, y, w, h = values
    if w <= 0.05 or h <= 0.05 or x + w > 1.0001 or y + h > 1.0001:
        return None
    if not (first.get('width') and first.get('height')):
        return None
    return {'x': x, 'y': y, 'w': w, 'h': h}


def number(value):
    return ('%.4f' % value).rstrip('0').rstrip('.')


def crop_style(c, width, height, ratio=None):
    """Wie cropped in js/feed.js: style-Angaben fuer den Rahmen (.post__crop) und das Bild darin, so
    dass nur der Ausschnitt c zu sehen ist, mittig. ratio: Format des Rahmens; ohne: das des
    Ausschnitts (dann nimmt max-height oben und unten gleich viel weg)."""
    own = (c['w'] * width) / (c['h'] * height)
    box = '' if ratio else 'aspect-ratio: %s / %s' % (number(c['w'] * width), number(c['h'] * height))
    if ratio and own > ratio:
        img = ('height: %s%%; width: auto; top: %s%%; left: 50%%; transform: translateX(%s%%)'
               % (number(100 / c['h']), number(-100 * c['y'] / c['h']), number(-100 * (c['x'] + c['w'] / 2))))
    else:
        img = ('width: %s%%; left: %s%%; top: 50%%; transform: translateY(%s%%)'
               % (number(100 / c['w']), number(-100 * c['x'] / c['w']), number(-100 * (c['y'] + c['h'] / 2))))
    return box, img


def is_article(post):
    return isinstance(post.get('title'), str) and bool(post['title'].strip())


def slug_of(title, taken, ident):
    """Die Adresse aus dem Titel, wie slugOf in js/feed.js: kleine lateinische Buchstaben und
    Ziffern, Woerter mit Bindestrichen, hoechstens 80 Zeichen, eindeutig (sonst -2, -3 ...)."""
    base = unicodedata.normalize('NFKD', plain_title(title).lower())
    base = ''.join(c for c in base if not unicodedata.combining(c)).replace('\u00df', 'ss')
    base = re.sub(r"['\u2018\u2019`]", '', base)
    base = re.sub(r'[^a-z0-9]+', '-', base).strip('-')
    if len(base) > 80:
        base = re.sub(r'-[^-]*$', '', base[:81]).rstrip('-') or base[:80]
    if not base:
        base = re.sub(r'[^a-z0-9]+', '-', str(ident).lower()).strip('-') or 'article'
    slug, n = base, 2
    while slug in taken:
        slug, n = '%s-%d' % (base, n), n + 1
    return slug


def day(iso):
    """Das Datum wie im Feed, ohne Uhrzeit: 15 dec 2026."""
    match = re.match(r'^(\d{4})-(\d{2})-(\d{2})', iso or '')
    if not match:
        return iso or ''
    months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split()
    return '%d %s %s' % (int(match.group(3)), months[int(match.group(2)) - 1], match.group(1))


def cut(text, limit):
    text = ' '.join(text.split())
    if len(text) <= limit:
        return text
    return text[:limit - 1].rsplit(' ', 1)[0].rstrip('.,;:') + '…'


def font(size):
    for path in FONTS:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def share_of(item):
    """Das eigens fuers Teilen gemachte Bild neben dem Standbild eines Videos oder einer App, falls es eines gibt."""
    if item.get('type') not in ('video', 'app') or not item.get('poster'):
        return None
    path = os.path.join(FEED, os.path.splitext(item['poster'])[0] + '-share.jpg')
    return path if os.path.exists(path) else None


def picture_of(post):
    """Die Datei, aus der das Vorschaubild wird: das erste Bild, sonst das Standbild eines Videos oder einer App.
    Liegt neben dem Standbild name.jpg ein name-share.jpg (1200 x 630), dann dieses."""
    for item in post.get('media', []):
        if share_of(item):
            return share_of(item)
        if item.get('type') == 'image' and not item['src'].lower().endswith('.svg'):
            return os.path.join(FEED, item['src'])
        if item.get('type') in ('video', 'app') and item.get('poster'):
            return os.path.join(FEED, item['poster'])
    return None


def preview(post, target):
    canvas = Image.new('RGB', SIZE, PAPER)
    source = picture_of(post)
    drawn = False
    if source and os.path.exists(source):
        try:
            image = Image.open(source)
            image.seek(0)
            image = image.convert('RGB')
            # das ganze Bild, auf Papier gesetzt: nichts wird abgeschnitten
            image.thumbnail(SIZE, Image.LANCZOS)
            canvas.paste(image, ((SIZE[0] - image.size[0]) // 2, (SIZE[1] - image.size[1]) // 2))
            drawn = True
        except Exception as error:  # noqa: BLE001
            print('%s: Bild nicht lesbar (%s), es gibt eine Textkarte' % (post['id'], error))
    if not drawn:
        text_card(canvas, text_title(post) if is_article(post) else plain(post.get('text', '')))
    canvas.save(target, 'JPEG', quality=82, optimize=True)


def text_card(canvas, text):
    """Ein Post ohne Bild: sein Text als Karte, in der Schrift der Website."""
    draw = ImageDraw.Draw(canvas)
    big, small = font(40), font(26)
    margin, line_height, max_lines = 90, 58, 7
    width = int((SIZE[0] - 2 * margin) / draw.textlength('m', font=big))
    lines = []
    for paragraph in (text or NAME).split('\n'):
        words, line = paragraph.split(), ''
        if not words and lines and lines[-1] != '':
            lines.append('')
        for word in words:
            if len(line) + len(word) + 1 > width and line:
                lines.append(line)
                line = word
            else:
                line = (line + ' ' + word).strip()
        if line:
            lines.append(line)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        lines[-1] = lines[-1][:width - 2].rstrip() + ' …'
    top = (SIZE[1] - 60 - len(lines) * line_height) // 2
    for index, line in enumerate(lines):
        draw.text((margin, top + index * line_height), line, font=big, fill=INK)
    draw.text((margin, SIZE[1] - 80), NAME, font=small, fill=QUIET)


PAGE = '''<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{title}</title>
  <meta name="description" content="{description}">
  <!-- Erzeugt von .github/share.py aus feed/posts.json. Nicht von Hand aendern. -->
  <meta name="post-stamp" content="{stamp}">
  <link rel="canonical" href="{url}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="{name}">
  <meta property="og:title" content="{title}">
  <meta property="og:description" content="{description}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{image}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="article:published_time" content="{date}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{title}">
  <meta name="twitter:description" content="{description}">
  <meta name="twitter:image" content="{image}">
  <link rel="icon" href="/favicon.png" sizes="64x64" type="image/png">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preload" href="/fonts/plex-mono-regular.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="../../../css/style.css?v={version}">
</head>
<body>

  <header class="site-header site-header--narrow">
    <a href="../../../" class="site-header__home">{name}</a>
    <span class="site-header__nav"><a href="../../">feed</a></span>
  </header>

  <main class="posts" id="posts" data-feed="../../" data-post="{id}">
    <noscript><p class="post__text">{noscript}</p></noscript>
  </main>

  <script src="../../../js/feed.js?v={version}"></script>
</body>
</html>
'''


def page(post, version, slug=None):
    """Die Seite unter feed/p/<id>/. Bei einem Artikel (slug) nur noch fuer alte Links: sie behaelt
    ihre Vorschau, nennt aber die Seite unter writing/ als die eigentliche und schickt dorthin."""
    # Ein Post ohne Text heisst nach dem, was er zeigt: der Beschreibung (alt) des ersten Anhangs.
    text = plain(post.get('text', '')) or next((m['alt'] for m in post.get('media', []) if m.get('alt')), '')
    first = next((line for line in text.split('\n') if line.strip()), '')
    title = cut(first, 70) or 'Post'
    if slug:
        title = cut(text_title(post), 70)
        text = plain(prose(post.get('text', '')), drop=True)
    values = {
        'id': post['id'],
        'name': NAME,
        'title': html.escape('%s – %s' % (title, NAME), quote=True),
        'description': html.escape(cut(text, 200) or NAME, quote=True),
        'url': '%s/feed/p/%s/' % (SITE, post['id']),
        'image': '%s/feed/p/%s/preview.jpg?s=%s' % (SITE, post['id'], stamp(post)[:8]),
        'date': html.escape(post.get('date', ''), quote=True),
        'noscript': html.escape(text).replace('\n', '<br>'),
        'stamp': stamp(post, version),
        'version': version,
    }
    if slug:
        values['canonical'] = '%s/%s/%s/' % (SITE, WRITING, slug)
        values['target'] = '../../../%s/%s/' % (WRITING, slug)
        values['plain'] = html.escape(title)
        return MOVED.format(**values)
    return PAGE.format(**values)


MOVED = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{title}</title>
  <meta name="description" content="{description}">
  <!-- Erzeugt von .github/share.py aus feed/posts.json. Nicht von Hand aendern. -->
  <meta name="post-stamp" content="{stamp}">
  <!-- Ein Artikel: seine Seite liegt unter writing/. Diese bleibt fuer alte Links und ihre Vorschau. -->
  <link rel="canonical" href="{canonical}">
  <meta http-equiv="refresh" content="0; url={target}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="{name}">
  <meta property="og:title" content="{title}">
  <meta property="og:description" content="{description}">
  <meta property="og:url" content="{canonical}">
  <meta property="og:image" content="{image}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="article:published_time" content="{date}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{title}">
  <meta name="twitter:description" content="{description}">
  <meta name="twitter:image" content="{image}">
  <link rel="icon" href="/favicon.png" sizes="64x64" type="image/png">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preload" href="/fonts/plex-mono-regular.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="../../../css/style.css?v={version}">
  <script>window.location.replace('{target}');</script>
</head>
<body>

  <header class="site-header site-header--narrow">
    <a href="../../../" class="site-header__home">{name}</a>
    <span class="site-header__nav"><a href="../../">feed</a><a href="../../../{writing}/">writing</a></span>
  </header>

  <main class="posts">
    <p class="posts__note"><a href="{target}">{plain}</a></p>
  </main>

</body>
</html>
""".replace('{writing}', WRITING)


ARTICLE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{title} – {name}</title>
  <meta name="description" content="{description}">
  <!-- Erzeugt von .github/share.py aus feed/posts.json. Nicht von Hand aendern. -->
  <meta name="post-stamp" content="{stamp}">
  <link rel="canonical" href="{url}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="{name}">
  <meta property="og:title" content="{title}">
  <meta property="og:description" content="{description}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{image}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="article:published_time" content="{date}">{modified}
  <meta property="article:author" content="{site}/">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{title}">
  <meta name="twitter:description" content="{description}">
  <meta name="twitter:image" content="{image}">
  <link rel="icon" href="/favicon.png" sizes="64x64" type="image/png">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preload" href="/fonts/plex-mono-regular.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/fonts/plex-serif-regular.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="../../css/style.css?v={version}">
  <link rel="alternate" type="application/atom+xml" title="{name}, writing" href="/writing/feed.xml">
  <script type="application/ld+json">{jsonld}</script>
</head>
<body class="article-page">

  <header class="site-header">
    <a href="../../" class="site-header__home">{name}</a>
    <span class="site-header__nav"><a href="../../feed/">feed</a><span>writing</span></span>
  </header>

  <!-- Der Artikel steht hier als festes HTML, fuer Leser ohne JavaScript und fuer Suchmaschinen.
       js/feed.js ersetzt ihn durch dieselbe Darstellung wie im Feed (buildArticle). -->
  <main class="posts posts--article" id="posts" data-feed="../../feed/" data-post="{id}">
    <article class="article" id="{id}">
{figure}      <div class="article__meta"><span class="article__when">article · {minutes} min read · <time datetime="{date}">{day}</time></span></div>
      <h1 class="article__title">{heading}</h1>
      <div class="article__body">
{body}
      </div>
      <div class="article__end"><a class="article__quiet" href="{url}">share</a><a class="article__quiet" href="../">all writing</a><a class="article__quiet" href="../../feed/">feed</a></div>
{more}      <p class="article__author"><a class="article__quiet" href="../../">{name}</a></p>
    </article>
  </main>

  <script src="../../js/feed.js?v={version}"></script>
</body>
</html>
"""


def minutes(text):
    """Lesezeit wie in js/feed.js: Woerter durch 230, aufgerundet, mindestens 1."""
    return max(1, -(-len(prose(text).split()) // 230))


def json_ld(data):
    """JSON fuer ein <script>: < > & als Unicode-Escape, damit nichts den Block beenden kann."""
    text = json.dumps(data, ensure_ascii=False, indent=2)
    return text.replace('<', '\\u003c').replace('>', '\\u003e').replace('&', '\\u0026')


def more_html(more):
    """Die Liste "more writing" unter einem Artikel (bis zu drei andere, neueste zuerst), wie
    buildMore in js/feed.js. more: Paare (Post, Adresse)."""
    if not more:
        return ''
    rows = ['      <section class="article__more" aria-label="more writing">',
            '        <p class="article__label">more writing</p>',
            '        <ul class="writing__list">']
    for other, slug in more[:3]:
        rows.append('          <li class="writing__item"><a class="writing__title" href="../%s/">%s</a>'
                    '<span class="writing__date">%s</span></li>'
                    % (slug, inline_html(other['title'], False), day(other.get('date', ''))))
    rows += ['        </ul>', '      </section>']
    return '\n'.join(rows) + '\n'


def more_key(more):
    """Was von den anderen Artikeln auf einer Seite steht: aendert es sich, wird sie neu gebaut."""
    return json.dumps([[slug, other.get('title'), other.get('date')] for other, slug in more[:3]], ensure_ascii=False)


def article_page(post, slug, version, more=()):
    title = text_title(post)
    text = post.get('text', '')
    description = cut(plain(prose(text), drop=True), 200) or title
    url = '%s/%s/%s/' % (SITE, WRITING, slug)
    image = '%s/%s/%s/preview.jpg?s=%s' % (SITE, WRITING, slug, stamp(post)[:8])
    data = {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': title,
        'description': description,
        'datePublished': post.get('date', ''),
        'author': {'@type': 'Person', 'name': NAME, 'url': SITE + '/'},
        'image': image,
        'url': url,
        'mainEntityOfPage': {'@type': 'WebPage', '@id': url},
    }
    if post.get('edited'):
        data['dateModified'] = post['edited']
    figure = ''
    cover = next((m for m in post.get('media', []) if m.get('type') == 'image'), None)
    crop = cover_of(post)
    if cover:
        src = '../../feed/' + cover['src']
        attrs = ['class="post__media article__image%s"' % (' pixel' if cover.get('pixel') else ''), 'src="%s"' % html.escape(src, quote=True)]
        # mit Ausschnitt steht das Bild um diesen Faktor breiter als sein Rahmen (wie cropScale in js/feed.js)
        scale = 1 / crop['w'] if crop else 1
        if cover.get('small') and (cover.get('width') or 0) > 1080:
            attrs.append('srcset="%s 1080w, %s %dw"' % (html.escape('../../feed/' + cover['small'], quote=True),
                                                          html.escape(src, quote=True), cover['width']))
            attrs.append('sizes="(max-width: 780px) calc((100vw - 2.5rem) * %s), calc(728px * %s)"'
                         % (number(scale), number(scale)) if crop else
                         'sizes="(max-width: 780px) calc(100vw - 2.5rem), 728px"')
        if cover.get('width') and cover.get('height'):
            attrs.append('width="%d" height="%d"' % (cover['width'], cover['height']))
        attrs.append('alt="%s"' % html.escape(cover.get('alt', ''), quote=True))
        if crop:
            box, style = crop_style(crop, cover['width'], cover['height'], 1.5)
            attrs.append('style="%s"' % style)
            figure = ('      <figure class="article__figure"><span class="post__crop"><img %s></span></figure>\n'
                      % ' '.join(attrs))
        else:
            figure = '      <figure class="article__figure"><img %s></figure>\n' % ' '.join(attrs)
    # wie in js/feed.js (paragraphs): im Artikel ist jede Zeile ein Absatz
    body = '\n'.join('        ' + block for block in body_html(text, post.get('media', []), '../../feed/'))
    values = {
        'id': post['id'],
        'name': NAME,
        'site': SITE,
        'title': html.escape(title, quote=True),
        'heading': inline_html(post['title']),
        'description': html.escape(description, quote=True),
        'url': url,
        'image': image,
        'date': html.escape(post.get('date', ''), quote=True),
        'modified': ('\n  <meta property="article:modified_time" content="%s">' % html.escape(post['edited'], quote=True)
                     if post.get('edited') else ''),
        'jsonld': json_ld(data),
        'more': more_html(list(more)),
        'stamp': stamp(post, version + more_key(list(more))),
        'version': version,
        'figure': figure,
        'minutes': minutes(text),
        'day': day(post.get('date', '')),
        'body': body,
    }
    return ARTICLE.format(**values)


LIST = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{name}, writing</title>
  <meta name="description" content="Articles by {name}.">
  <!-- Erzeugt von .github/share.py aus feed/posts.json. Nicht von Hand aendern. -->
  <link rel="canonical" href="{site}/{writing}/">
  <link rel="icon" href="/favicon.png" sizes="64x64" type="image/png">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preload" href="/fonts/plex-mono-regular.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="../css/style.css?v={version}">
  <link rel="alternate" type="application/atom+xml" title="{name}, writing" href="/writing/feed.xml">
</head>
<body>

  <header class="site-header site-header--narrow">
    <a href="../" class="site-header__home">{name}</a>
    <span class="site-header__nav"><a href="../feed/">feed</a><span>writing</span></span>
  </header>

  <main class="posts">
{items}
    <p class="writing__foot"><a href="feed.xml">rss</a></p>
  </main>

</body>
</html>
"""


THUMB = 4 / 3      # das kleine Bild einer Zeile: 96 x 72, ab 521 px 128 x 96


def thumb_html(post, eager):
    """Das kleine Bild rechts in einer Zeile der Liste: das erste Bild (seine kleine Fassung, wenn es
    eine hat) oder das Standbild eines Videos, beschnitten; mit "cover" nur dieser Ausschnitt."""
    first = next((m for m in post.get('media', []) if m.get('type') in ('image', 'video')), None)
    if not first:
        return ''
    if first['type'] == 'video':
        if not first.get('poster'):
            return ''
        src = first['poster']
    else:
        src = first.get('small') if first.get('small') and (first.get('width') or 0) > 1080 else first['src']
    attrs = ['src="../%s/%s"' % (FEED, html.escape(src, quote=True))]
    if first.get('width') and first.get('height'):
        attrs.append('width="%d" height="%d"' % (first['width'], first['height']))
    if not eager:
        attrs.append('loading="lazy"')
    attrs.append('alt=""')       # die Zeile heisst nach ihrem Titel
    crop = cover_of(post)
    if crop:
        box, style = crop_style(crop, first['width'], first['height'], THUMB)
        return '<span class="writing__thumb post__crop"><img %s style="%s"></span>' % (' '.join(attrs), style)
    return '<img class="writing__thumb" %s>' % ' '.join(attrs)


def list_page(articles, version):
    """writing/index.html: alle Artikel, neueste zuerst, je eine Zeile, die ganz ein Link ist: links der
    Titel fett (mit seiner Form), der Anfang des Textes und leise Datum und Lesezeit, rechts ein
    kleines Bild. Gehen die Artikel ueber mehr als ein Jahr, steht jedes Jahr auf einer eigenen
    leisen Zeile und die Daten darunter ohne Jahr."""
    years = sorted({post.get('date', '')[:4] for post, slug in articles}, reverse=True)
    if articles:
        rows, count = [], 0
        for year in years if len(years) > 1 else [None]:
            if year is not None:
                rows.append('    <p class="writing__year">%s</p>' % html.escape(year))
            rows.append('    <div class="writing__rows">')
            for post, slug in articles:
                if year is not None and post.get('date', '')[:4] != year:
                    continue
                shown = day(post.get('date', ''))
                if year is not None:
                    shown = shown.rsplit(' ', 1)[0]
                thumb = thumb_html(post, count < 2)
                count += 1
                excerpt = cut(plain(prose(post.get('text', '')), drop=True), 240)
                rows.append('      <a class="writing__row%s" href="%s/"><span class="writing__text">'
                            '<span class="writing__headline">%s</span>%s'
                            '<span class="writing__meta"><time datetime="%s">%s</time> · %d min</span></span>%s</a>'
                            % ('' if thumb else ' writing__row--plain', slug, inline_html(post['title'], False),
                               '<span class="writing__excerpt">%s</span>' % html.escape(excerpt) if excerpt else '',
                               html.escape(post.get('date', ''), quote=True), shown, minutes(post.get('text', '')), thumb))
            rows.append('    </div>')
    else:
        rows = ['    <p class="posts__note">Nothing here yet.</p>']
    return LIST.format(name=NAME, site=SITE, writing=WRITING, version=version, items='\n'.join(rows))


def rfc3339(value):
    """Ein Datum aus posts.json als RFC 3339 (mit Zeitzone; ohne Angabe gilt UTC), sonst None."""
    try:
        moment = datetime.fromisoformat(value or '')
    except (TypeError, ValueError):
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.isoformat().replace('+00:00', 'Z')


def atom(articles):
    """writing/feed.xml: alle veroeffentlichten Artikel als Atom 1.0, neueste zuerst, mit ganzem Text
    (als escaptes HTML, das erste Bild vorne)."""
    def x(text):
        return html.escape(text or '', quote=True)
    entries, newest = [], []
    for post, slug in articles:
        url = '%s/%s/%s/' % (SITE, WRITING, slug)
        published = rfc3339(post.get('date')) or '1970-01-01T00:00:00Z'
        updated = rfc3339(post.get('edited')) or published
        newest.append(updated)
        content = []
        cover = next((m for m in post.get('media', []) if m.get('type') == 'image'), None)
        if cover:
            content.append('<p><img src="%s/%s/%s" alt="%s"></p>' % (SITE, FEED, x(cover['src']), x(cover.get('alt', ''))))
        content += body_html(post.get('text', ''), post.get('media', []), '%s/%s/' % (SITE, FEED))
        entries.append('\n'.join([
            '  <entry>',
            '    <title type="text">%s</title>' % x(text_title(post)),
            '    <link rel="alternate" type="text/html" href="%s"/>' % url,
            '    <id>%s</id>' % url,
            '    <published>%s</published>' % published,
            '    <updated>%s</updated>' % updated,
            '    <summary type="text">%s</summary>' % x(cut(plain(prose(post.get('text', '')), drop=True), 200)),
            '    <content type="html">%s</content>' % x('\n'.join(content)),
            '  </entry>']))
    # ohne Artikel ein festes Datum: sonst aenderte sich die Datei bei jedem Lauf
    updated = max(newest, key=lambda value: datetime.fromisoformat(value.replace('Z', '+00:00'))) if newest else '1970-01-01T00:00:00Z'
    return '\n'.join([
        '<?xml version="1.0" encoding="utf-8"?>',
        '<!-- Erzeugt von .github/share.py aus feed/posts.json. Nicht von Hand aendern. -->',
        '<feed xmlns="http://www.w3.org/2005/Atom">',
        '  <title>%s, writing</title>' % x(NAME),
        '  <link rel="alternate" type="text/html" href="%s/%s/"/>' % (SITE, WRITING),
        '  <link rel="self" type="application/atom+xml" href="%s/%s/feed.xml"/>' % (SITE, WRITING),
        '  <id>%s/%s/</id>' % (SITE, WRITING),
        '  <updated>%s</updated>' % updated,
        '  <author>',
        '    <name>%s</name>' % x(NAME),
        '    <uri>%s/</uri>' % SITE,
        '  </author>',
    ] + entries + ['</feed>', ''])


def newest_first(post):
    """Zum Sortieren nach Datum, auch bei verschiedenen Zeitzonen."""
    try:
        return datetime.fromisoformat(post.get('date', '')).timestamp()
    except ValueError:
        return 0


def stamp(post, version=''):
    """Aendert sich, sobald sich der Post oder die Vorlage aendert, mit version auch mit der
    Fassung der Website. Das Vorschaubild bekommt den Stempel ohne Fassung: Messenger laden
    es nur neu, wenn es sich wirklich geaendert haben kann."""
    raw = json.dumps(post, sort_keys=True, ensure_ascii=False) + TEMPLATE + version
    for item in post.get('media', []):
        if share_of(item):
            with open(share_of(item), 'rb') as file:
                raw += hashlib.sha1(file.read()).hexdigest()
    return hashlib.sha1(raw.encode('utf-8')).hexdigest()


def fresh(folder, post, version):
    """Steht die Seite in folder schon so da, wie sie sein soll (Stempel und Vorschaubild)?"""
    index = os.path.join(folder, 'index.html')
    if not (os.path.exists(index) and os.path.exists(os.path.join(folder, 'preview.jpg'))):
        return False
    with open(index, encoding='utf-8') as f:
        return 'content="%s"' % stamp(post, version) in f.read()


def write(folder, post, html_text):
    os.makedirs(folder, exist_ok=True)
    preview(post, os.path.join(folder, 'preview.jpg'))
    with open(os.path.join(folder, 'index.html'), 'w', encoding='utf-8') as f:
        f.write(html_text)


def slugs(posts):
    """Die Adresse jedes veroeffentlichten Artikels. Fehlt einem Post mit Titel "slug", wird er
    gerechnet wie im Editor. Was nicht zum Muster passt oder doppelt ist, bekommt keine Seite:
    so kann nichts ausserhalb von writing/ geschrieben werden."""
    taken = {p['slug'] for p in posts if isinstance(p.get('slug'), str)}
    found, used = {}, set()
    for post in posts:
        if post.get('draft') or not is_article(post):
            continue
        slug = post.get('slug')
        if not slug:
            slug = slug_of(post['title'], taken | used, post.get('id', ''))
        if not isinstance(slug, str) or len(slug) > 100 or not SLUG.match(slug):
            print('%s: Adresse %r taugt nicht, keine Seite unter %s/' % (post.get('id'), slug, WRITING))
            continue
        if slug in used:
            print('%s: Adresse %s gibt es schon, keine Seite unter %s/' % (post.get('id'), slug, WRITING))
            continue
        used.add(slug)
        found[post.get('id')] = slug
    return found


def build():
    """Erzeugt alle Seiten neu, die fehlen oder veraltet sind, und raeumt alte weg."""
    with open(POSTS, encoding='utf-8') as f:
        posts = json.load(f).get('posts', [])
    with open(os.path.join('post', 'version.txt'), encoding='utf-8') as f:
        version = f.read().strip()
    os.makedirs(PAGES, exist_ok=True)
    os.makedirs(WRITING, exist_ok=True)
    found = slugs(posts)
    wanted, articles = set(), []
    for post in posts:
        if not re.match(r'^[\w-]+$', post.get('id', '')) or post.get('draft'):
            continue
        slug = found.get(post['id'])
        if slug and post.get('slug') != slug:
            post = dict(post, slug=slug)   # gerechnet, nicht gespeichert: zaehlt fuer den Stempel mit
        wanted.add(post['id'])
        folder = os.path.join(PAGES, post['id'])
        if not fresh(folder, post, version):
            write(folder, post, page(post, version, slug))
            print('%s: Seite und Vorschaubild' % post['id'])
        if slug:
            articles.append((post, slug))
    articles.sort(key=lambda pair: newest_first(pair[0]), reverse=True)
    # Unter jedem Artikel stehen bis zu drei andere ("more writing"): seine Seite haengt auch von ihnen ab.
    for post, slug in articles:
        more = [pair for pair in articles if pair[1] != slug][:3]
        folder = os.path.join(WRITING, slug)
        if not fresh(folder, post, version + more_key(more)):
            write(folder, post, article_page(post, slug, version, more))
            print('%s: Artikel unter %s/%s/' % (post['id'], WRITING, slug))
    for name in os.listdir(PAGES):
        if name not in wanted:
            shutil.rmtree(os.path.join(PAGES, name))
            print('%s: Seite entfernt' % name)
    keep = {slug for post, slug in articles}
    for name in os.listdir(WRITING):
        if os.path.isdir(os.path.join(WRITING, name)) and name not in keep:
            shutil.rmtree(os.path.join(WRITING, name))
            print('%s/%s: Artikel entfernt' % (WRITING, name))
    for name, text in (('index.html', list_page(articles, version)), ('feed.xml', atom(articles))):
        target = os.path.join(WRITING, name)
        old = open(target, encoding='utf-8').read() if os.path.exists(target) else ''
        if old != text:
            with open(target, 'w', encoding='utf-8') as f:
                f.write(text)
            print('%s/%s: %s' % (WRITING, name, 'Liste der Artikel' if name == 'index.html' else 'Atom-Feed'))


def main():
    if '--local' in sys.argv:
        build()
        return
    for attempt in range(6):
        run('git', 'fetch', '--quiet', 'origin', 'main')
        run('git', 'reset', '--quiet', '--hard', 'origin/main')
        build()
        run('git', 'add', '-A', PAGES, WRITING)
        if run('git', 'diff', '--cached', '--quiet', check=False).returncode == 0:
            print('Alle Seiten sind aktuell.')
            return
        run('git', 'commit', '--quiet', '-m', 'Feed: update post pages')
        if run('git', 'push', '--quiet', 'origin', 'HEAD:main', check=False).returncode == 0:
            return
        time.sleep(3 + attempt * 2)
    raise RuntimeError('Der Push auf main ist sechsmal gescheitert.')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:  # noqa: BLE001
        print(error)
        sys.exit(1)
