"""Walks a website from its home page and collects the real pictures and videos it publishes.

Usage: crawler.py crawl <home-url> <out-dir> [--max-pages N] [--seen FILE] [--cookies FILE]

Prints {"pages": n, "items": [...]} where each item is one of
  {"kind": "image" | "video", "url", "page", "title", "tags", "file", "width", "height"}  (saved in out-dir)
  {"kind": "video_page", "url", "page", "title", "tags"}  (a player or stream the video downloader handles)

Tags come from the page's own content: meta keywords, article:tag, JSON-LD keywords, genre and
section, rel=tag links and category links, breadcrumbs, hashtags, the media's alt text or
caption, and the strongest keywords of its title, description and headings.
and {"error": ...} with exit status 1 when the home page can't be read.

What it skips, on purpose: GIFs and other animations, SVG/ICO, ad and tracker hosts, logos,
icons, avatars, sprites, banners, thumbnails too small to be content, and muted autoplay loops
(the modern GIF). URLs listed in the --seen file are never fetched again.
"""

import hashlib
import html.parser
import ipaddress
import json
import os
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import deque

USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
MAX_PAGE_BYTES = 4 * 1024 * 1024
MAX_IMAGE_BYTES = 40 * 1024 * 1024
MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024
MIN_IMAGE_SIDE = 360
MIN_IMAGE_AREA = 200_000
MAX_ASPECT = 3.5
MIN_IMAGE_BYTES = 15_000
MIN_VIDEO_BYTES = 300_000
MIN_VIDEO_SECONDS = 3.0
MAX_ITEMS = 200
# A check returns what it has before the next hourly run starts, instead of being killed mid-way.
CRAWL_BUDGET = 40 * 60
IMAGE_DEADLINE = 120
VIDEO_DEADLINE = 15 * 60
PAGE_DELAY = 0.4

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".avif", ".heic"}
VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov", ".m4v", ".mkv"}
STREAM_EXTENSIONS = {".m3u8", ".mpd"}
SKIPPED_EXTENSIONS = {".gif", ".gifv", ".svg", ".ico", ".bmp", ".apng"}
PAGE_SKIP_EXTENSIONS = {
    ".pdf", ".zip", ".rar", ".7z", ".exe", ".dmg", ".css", ".js", ".json", ".xml", ".rss",
    ".mp3", ".wav", ".woff", ".woff2", ".ttf",
} | IMAGE_EXTENSIONS | VIDEO_EXTENSIONS | SKIPPED_EXTENSIONS | STREAM_EXTENSIONS

AD_HOSTS = (
    "doubleclick.net", "googlesyndication.com", "googleadservices.com", "google-analytics.com",
    "googletagmanager.com", "adservice.google.", "adnxs.com", "taboola.com", "outbrain.com",
    "criteo.com", "criteo.net", "amazon-adsystem.com", "scorecardresearch.com", "pubmatic.com",
    "rubiconproject.com", "openx.net", "adsrvr.org", "moatads.com", "quantserve.com", "zedo.com",
    "exoclick.com", "juicyads.com", "trafficjunky.", "popads.net", "propellerads.com", "adform.net",
    "smartadserver.com", "yieldmo.com", "media.net", "revcontent.com", "mgid.com", "adroll.com",
    "facebook.com/tr", "connect.facebook.net", "pixel.", "tracking.", "analytics.", "stats.",
)
AD_PATH = re.compile(
    r"(^|[/_\-.])(ads?|adv|advert\w*|banners?|sponsor\w*|promo|affiliate|tracking|tracker|pixel|beacon|"
    r"logo\w*|icons?|favicon\w*|sprites?|avatars?|emoji\w*|badge\w*|buttons?|placeholder|spinner|loader|"
    r"blank|spacer|1x1|share|social|widget)([/_\-.]|$)",
    re.IGNORECASE,
)
EMBED_HOSTS = ("youtube.com/embed", "youtube-nocookie.com/embed", "player.vimeo.com", "dailymotion.com/embed",
               "streamable.com", "player.twitch.tv", "facebook.com/plugins/video", "tiktok.com/embed")


def fail(message):
    print(json.dumps({"error": str(message)}))
    sys.exit(1)


def is_public(url):
    """Refuses private, loopback and link-local hosts, so a site can't point the crawler inward."""
    if os.environ.get("VAULT_ALLOW_PRIVATE_HOSTS") == "1":
        return True
    host = urllib.parse.urlsplit(url).hostname
    if not host:
        return False
    try:
        for info in socket.getaddrinfo(host, None):
            address = ipaddress.ip_address(info[4][0])
            if address.is_private or address.is_loopback or address.is_link_local or address.is_reserved:
                return False
    except (socket.gaierror, ValueError):
        return False
    return True


def site_of(url):
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    parts = host.split(".")
    if host.startswith("www."):
        host = host[4:]
    # Good enough for "same site": the last two labels (or three for e.g. co.uk)...
    if len(parts) >= 3 and len(parts[-1]) == 2 and parts[-2] in ("co", "com", "org", "net", "ac", "gov"):
        return ".".join(parts[-3:])
    return ".".join(parts[-2:])


def extension_of(url):
    return os.path.splitext(urllib.parse.urlsplit(url).path)[1].lower()


def is_ad(url):
    lowered = url.lower()
    if any(host in lowered for host in AD_HOSTS):
        return True
    path = urllib.parse.urlsplit(url).path
    return bool(AD_PATH.search(path))


def clean(url, base):
    if not url:
        return None
    url = url.strip()
    if url.startswith(("data:", "javascript:", "mailto:", "tel:", "blob:", "#")):
        return None
    absolute = urllib.parse.urljoin(base, url)
    parts = urllib.parse.urlsplit(absolute)
    if parts.scheme not in ("http", "https"):
        return None
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, parts.path, parts.query, ""))


def request(url, referer=None, cookies=None):
    headers = {"User-Agent": USER_AGENT, "Accept-Language": "en-US,en;q=0.8"}
    if referer:
        headers["Referer"] = referer
    if cookies:
        headers["Cookie"] = cookies
    return urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=30)


STOPWORDS = set("""
a about above after again against all also am an and any are as at be because been before being below between both
but by can could did do does doing down during each few for from further had has have having he her here hers him his
how i if in into is it its itself just me more most my no nor not now of off on once only or other our out over own
same she should so some such than that the their theirs them then there these they this those through to too under
until up very was we were what when where which while who whom why will with you your yours new news home page site
online free best top official video videos photo photos image images watch view read more click here login sign
latest all de la le les des et en un une du el los las y que com www http https html
uncategorized uncategorised untagged general misc default none null undefined post posts
""".split())
# CMS class names and colour codes leak into tag links ("b9b9bb", "f0f", "a1b2c3d4").
NOISE_TAG = re.compile(r"^(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8,})$|^\d+(?:px|em|rem|%)$")

TAG_LINK = re.compile(r"/(tags?|topics?|categor(y|ies)|genres?|hashtags?|keywords?|labels?|channels?)/([^/?#]+)", re.IGNORECASE)
HASHTAG = re.compile(r"(?:^|\s)#([A-Za-z][\w-]{1,30})")
WORD = re.compile(r"[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'-]{2,}")


def tag_name(value):
    value = urllib.parse.unquote(str(value)).replace("_", " ").replace("-", " ").replace("+", " ")
    value = re.sub(r"\s+", " ", value).strip(" #,.;:|/").lower()
    looks_like_code = NOISE_TAG.match(value) and (re.search(r"\d", value) or len(set(value)) <= 2 or value.endswith(("px", "em", "%")))
    if not 2 <= len(value) <= 40 or value.isdigit() or looks_like_code:
        return None
    return value


def unique(values, limit):
    seen, result = set(), []
    for value in values:
        name = tag_name(value) if value else None
        if name and name not in seen and name not in STOPWORDS:
            seen.add(name)
            result.append(name)
        if len(result) >= limit:
            break
    return result


def keywords(texts, limit):
    """The most frequent meaningful words of short, descriptive texts (title, description, headings)."""
    counts = {}
    for weight, text in texts:
        for word in WORD.findall(text or ""):
            word = word.lower().strip("'-")
            if word not in STOPWORDS and len(word) > 2:
                counts[word] = counts.get(word, 0) + weight
    ranked = sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    return [word for word, score in ranked if score >= 2][:limit]


class Page(html.parser.HTMLParser):
    """Collects links, images, videos, embeds and the title of one HTML page."""

    def __init__(self, base):
        super().__init__(convert_charrefs=True)
        self.base = base
        self.title = ""
        self.links, self.images, self.videos, self.streams, self.embeds = [], [], [], [], []
        self.meta_tags, self.link_tags, self.headings, self.text = [], [], [], []
        self.description = ""
        self.captions = {}
        self._in_title = False
        self._in_heading = False
        self._in_script = None
        self._script = ""
        self._last_image = None
        self._in_caption = False
        self._video = None
        self._skip_depth = 0

    def handle_starttag(self, tag, attrs):
        attrs = {key: (value or "") for key, value in attrs}
        if tag == "base" and attrs.get("href"):
            self.base = urllib.parse.urljoin(self.base, attrs["href"])
        if tag == "title":
            self._in_title = True
        # Anything inside an element that announces itself as an ad is skipped...
        marker = " ".join([attrs.get("class", ""), attrs.get("id", ""), attrs.get("data-ad", "")]).lower()
        if tag in ("div", "aside", "section", "ins", "iframe") and re.search(r"\b(ad|ads|advert\w*|sponsor\w*|banner|promo)\b", marker):
            self._skip_depth += 1 if tag != "iframe" else 0
            if tag == "ins" or tag == "iframe":
                return
        if self._skip_depth:
            return

        if tag in ("h1", "h2"):
            self._in_heading = True
        if tag == "script" and "ld+json" in attrs.get("type", ""):
            self._in_script, self._script = "ld", ""
        if tag == "figcaption":
            self._in_caption = True
        if tag == "a":
            href = clean(attrs.get("href"), self.base)
            rel = attrs.get("rel", "").lower()
            match = TAG_LINK.search(urllib.parse.urlsplit(href).path) if href else None
            if "tag" in rel.split() or match:
                self.link_tags.append(match.group(3) if match else attrs.get("title") or "")
            if href:
                extension = extension_of(href)
                if extension in IMAGE_EXTENSIONS:
                    self.images.append(href)
                elif extension in VIDEO_EXTENSIONS:
                    self.videos.append(href)
                elif extension in STREAM_EXTENSIONS:
                    self.streams.append(href)
                else:
                    self.links.append(href)
        elif tag == "img":
            candidates = [attrs.get(name) for name in ("data-src", "data-original", "data-lazy-src", "src")]
            best = largest_from_srcset(attrs.get("srcset") or attrs.get("data-srcset"), self.base)
            for candidate in [best] + candidates:
                url = clean(candidate, self.base)
                if url:
                    self.images.append(url)
                    self._last_image = url
                    alt = (attrs.get("alt") or attrs.get("title") or "").strip()
                    if alt:
                        self.captions[url] = alt
                    break
        elif tag == "source" and self._video is not None:
            url = clean(attrs.get("src"), self.base)
            if url:
                self._video["sources"].append(url)
        elif tag == "video":
            self._video = {
                "sources": [clean(attrs.get("src"), self.base)] if attrs.get("src") else [],
                # autoplay + muted + loop without controls is how sites show GIFs now...
                "gif_like": "loop" in attrs and "muted" in attrs and "autoplay" in attrs and "controls" not in attrs,
            }
        elif tag == "iframe":
            src = clean(attrs.get("src") or attrs.get("data-src"), self.base)
            if src and any(host in src for host in EMBED_HOSTS):
                self.embeds.append(src)
        elif tag == "meta":
            name = (attrs.get("property") or attrs.get("name") or "").lower()
            content = attrs.get("content") or ""
            if name in ("keywords", "news_keywords"):
                self.meta_tags.extend(content.split(","))
            elif name in ("article:tag", "video:tag", "og:video:tag", "article:section", "parsely-tags"):
                self.meta_tags.extend(content.split(","))
            elif name in ("description", "og:description") and not self.description:
                self.description = content
            url = clean(content, self.base)
            if not url:
                return
            if name in ("og:image", "og:image:url", "og:image:secure_url", "twitter:image"):
                self.images.append(url)
            elif name in ("og:video", "og:video:url", "og:video:secure_url", "twitter:player:stream"):
                extension = extension_of(url)
                (self.streams if extension in STREAM_EXTENSIONS else self.videos).append(url)

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        if tag in ("h1", "h2"):
            self._in_heading = False
        if tag == "figcaption":
            self._in_caption = False
        if tag == "script" and self._in_script == "ld":
            self._in_script = None
            self.read_json_ld(self._script)
        if tag in ("div", "aside", "section") and self._skip_depth:
            self._skip_depth -= 1
        if tag == "video" and self._video is not None:
            if not self._video["gif_like"]:
                for url in filter(None, self._video["sources"]):
                    extension = extension_of(url)
                    (self.streams if extension in STREAM_EXTENSIONS else self.videos).append(url)
            self._video = None

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        if self._in_script == "ld":
            self._script += data
            return
        if self._in_heading:
            self.headings.append(data)
        if self._in_caption and self._last_image:
            self.captions[self._last_image] = (self.captions.get(self._last_image, "") + " " + data).strip()
        if len(self.text) < 400:
            self.text.append(data)

    def read_json_ld(self, raw):
        try:
            data = json.loads(raw)
        except ValueError:
            return
        stack = [data]
        while stack:
            node = stack.pop()
            if isinstance(node, list):
                stack.extend(node)
            elif isinstance(node, dict):
                for key in ("keywords", "genre", "articleSection", "about", "category"):
                    value = node.get(key)
                    if isinstance(value, str):
                        self.meta_tags.extend(value.split(","))
                    elif isinstance(value, list):
                        self.meta_tags.extend(v if isinstance(v, str) else (v or {}).get("name", "") for v in value)
                    elif isinstance(value, dict):
                        self.meta_tags.append(value.get("name", ""))
                if node.get("@type") == "BreadcrumbList":
                    for element in node.get("itemListElement") or []:
                        name = (element or {}).get("name") or ((element or {}).get("item") or {}).get("name")
                        if name and isinstance(name, str):
                            self.meta_tags.append(name)
                stack.extend(value for value in node.values() if isinstance(value, (list, dict)))

    def tags_for(self, media_url=None):
        """The page's tags, with the media's own caption words first when it has one."""
        caption = self.captions.get(media_url, "") if media_url else ""
        hashtags = HASHTAG.findall(" ".join(self.text) + " " + caption + " " + self.description)
        page = unique(self.meta_tags + self.link_tags + hashtags, 12)
        words = keywords(
            [(3, caption), (2, self.title), (2, self.description), (1, " ".join(self.headings))], 6
        )
        return unique(page + words, 12)


def largest_from_srcset(srcset, base):
    if not srcset:
        return None
    best, best_width = None, -1
    for part in srcset.split(","):
        bits = part.strip().split()
        if not bits:
            continue
        width = 0
        if len(bits) > 1:
            match = re.match(r"(\d+(?:\.\d+)?)([wx])", bits[1])
            if match:
                width = float(match.group(1)) * (1000 if match.group(2) == "x" else 1)
        if width > best_width:
            best, best_width = bits[0], width
    return clean(best, base) if best else None


def fetch_page(url, cookies):
    with request(url, cookies=cookies) as response:
        if "html" not in (response.headers.get("Content-Type") or ""):
            return None, url
        body = response.read(MAX_PAGE_BYTES)
        charset = response.headers.get_content_charset() or "utf-8"
        return body.decode(charset, errors="replace"), response.geturl()


def save(url, page, out_dir, limit, cookies, deadline):
    """Downloads a candidate file to out-dir, or returns None if it's not worth keeping."""
    with request(url, referer=page, cookies=cookies) as response:
        content_type = (response.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if "gif" in content_type or "svg" in content_type:
            return None, content_type
        length = int(response.headers.get("Content-Length") or 0)
        if length and length > limit:
            return None, content_type
        extension = extension_of(response.geturl()) or {
            "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/avif": ".avif",
            "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov",
        }.get(content_type, "")
        path = os.path.join(out_dir, hashlib.sha256(url.encode()).hexdigest()[:24] + extension)
        written = 0
        with open(path, "wb") as handle:
            while True:
                chunk = response.read(1024 * 256)
                if not chunk:
                    break
                written += len(chunk)
                if written > limit or time.monotonic() > deadline:
                    handle.close()
                    os.remove(path)
                    return None, content_type
                handle.write(chunk)
        return path, content_type


def keep_image(path):
    """Real photos only: large enough, not banner-shaped, not animated."""
    from PIL import Image

    if os.path.getsize(path) < MIN_IMAGE_BYTES:
        return None
    try:
        with Image.open(path) as image:
            if getattr(image, "is_animated", False) or image.format in ("GIF", "ICO", "BMP"):
                return None
            width, height = image.size
    except Exception:
        return None
    if min(width, height) < MIN_IMAGE_SIDE or width * height < MIN_IMAGE_AREA:
        return None
    if max(width, height) / max(1, min(width, height)) > MAX_ASPECT:
        return None
    return width, height


def keep_video(path):
    """Real videos only: long enough and actually containing a video stream."""
    if os.path.getsize(path) < MIN_VIDEO_BYTES:
        return None
    try:
        output = subprocess.run(
            [os.environ.get("ANALYZER_FFPROBE", "ffprobe"), "-v", "error", "-show_entries",
             "stream=codec_type,width,height:format=duration", "-of", "json", path],
            capture_output=True, text=True, timeout=60,
        ).stdout
        info = json.loads(output or "{}")
    except Exception:
        return None
    video = next((s for s in info.get("streams", []) if s.get("codec_type") == "video"), None)
    duration = float((info.get("format") or {}).get("duration") or 0)
    if not video or duration < MIN_VIDEO_SECONDS:
        return None
    return video.get("width"), video.get("height")


def crawl(home, out_dir, max_pages, seen, cookies, budget=CRAWL_BUDGET):
    os.makedirs(out_dir, exist_ok=True)
    site = site_of(home)
    queue = deque([(home, 0)])
    visited, considered = set(), set(seen)
    items, pages = [], 0
    stop_at = time.monotonic() + budget

    while queue and pages < max_pages and len(items) < MAX_ITEMS and time.monotonic() < stop_at:
        url, depth = queue.popleft()
        if url in visited or not is_public(url):
            continue
        visited.add(url)
        try:
            body, final = fetch_page(url, cookies)
        except (urllib.error.URLError, OSError, ValueError) as error:
            if pages == 0 and url == home:
                fail("Couldn't open %s: %s" % (home, error))
            continue
        if body is None:
            continue
        pages += 1
        page = Page(final)
        try:
            page.feed(body)
        except Exception:
            pass
        title = re.sub(r"\s+", " ", page.title).strip()[:300]

        for embed in dict.fromkeys(page.embeds):
            if embed not in considered:
                considered.add(embed)
                items.append({"kind": "video_page", "url": embed, "page": final, "title": title, "tags": page.tags_for()})
        for stream in dict.fromkeys(page.streams):
            if stream not in considered and not is_ad(stream):
                considered.add(stream)
                # The page's own URL lets the downloader pick the stream with the right headers...
                items.append({"kind": "video_page", "url": final, "page": final, "title": title, "tags": page.tags_for()})

        for kind, candidates in (("video", page.videos), ("image", page.images)):
            for candidate in dict.fromkeys(candidates):
                if candidate in considered or len(items) >= MAX_ITEMS or time.monotonic() >= stop_at:
                    continue
                considered.add(candidate)
                if extension_of(candidate) in SKIPPED_EXTENSIONS or is_ad(candidate) or not is_public(candidate):
                    continue
                limit, allowed = (MAX_VIDEO_BYTES, VIDEO_DEADLINE) if kind == "video" else (MAX_IMAGE_BYTES, IMAGE_DEADLINE)
                try:
                    path, content_type = save(candidate, final, out_dir, limit, cookies,
                                              min(stop_at, time.monotonic() + allowed))
                except (urllib.error.URLError, OSError, ValueError):
                    continue
                if not path:
                    continue
                is_video = kind == "video" or content_type.startswith("video/")
                size = keep_video(path) if is_video else keep_image(path)
                if not size:
                    os.remove(path)
                    continue
                items.append({
                    "kind": "video" if is_video else "image", "url": candidate, "page": final,
                    "title": (page.captions.get(candidate) or title)[:300], "tags": page.tags_for(candidate),
                    "file": path, "width": size[0], "height": size[1],
                })

        if depth < 2:
            for link in dict.fromkeys(page.links):
                if link not in visited and site_of(link) == site and extension_of(link) not in PAGE_SKIP_EXTENSIONS and not is_ad(link):
                    queue.append((link, depth + 1))
        time.sleep(PAGE_DELAY)

    return {"pages": pages, "items": items}


def main():
    args = sys.argv[1:]
    if len(args) < 3 or args[0] != "crawl":
        fail("Usage: crawler.py crawl <home-url> <out-dir> [--max-pages N] [--seen FILE] [--cookies FILE] [--budget SECONDS]")
    home, out_dir = args[1], args[2]
    options = dict(zip(args[3::2], args[4::2]))
    seen = []
    if options.get("--seen") and os.path.exists(options["--seen"]):
        with open(options["--seen"]) as handle:
            seen = [line.strip() for line in handle if line.strip()]
    cookies = None
    if options.get("--cookies") and os.path.exists(options["--cookies"]):
        with open(options["--cookies"]) as handle:
            cookies = handle.read().strip()
    if not home.startswith(("http://", "https://")):
        fail("Paste a full web address, starting with https://")
    try:
        print(json.dumps(crawl(home, out_dir, int(options.get("--max-pages", 25)), seen, cookies,
                                int(options.get("--budget", CRAWL_BUDGET)))))
    except SystemExit:
        raise
    except Exception as error:
        fail(error)


if __name__ == "__main__":
    main()
