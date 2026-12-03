"""Import newly listed Pokémon China TCG products into the local Collector POS."""

import json
import logging
import time
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from official_product import ARTICLE, OFFICIAL, compress_cover, parse_products


DATA = Path("/data")
SETTINGS = DATA / "catalog-settings.json"
SEEN = DATA / "catalog-seen.json"
KEY = DATA / "catalog-import.key"
LIST = OFFICIAL + "/category/tcg"
INTAKE = "http://pos:3000/api/internal/catalog/products"
CHECK_SECONDS = 900
LOG = logging.getLogger("collector-catalog")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class ProductLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.articles = {}

    def handle_starttag(self, tag, attrs):
        href = dict(attrs).get("href")
        if tag != "a" or not href:
            return
        url = urlsplit(urljoin(LIST, href))
        if url.scheme == "https" and url.netloc == "www.pokemon.cn" and ARTICLE.fullmatch(url.path):
            self.articles[url.path] = None


def fetch(url, limit, *, data=None, headers=None):
    request = Request(url, data=data, headers={"User-Agent": "Collector-POS-Catalog/1.0", **(headers or {})})
    with build_opener(NoRedirect()).open(request, timeout=15) as response:
        content = response.read(limit + 1)
    if len(content) > limit:
        raise ValueError("响应超过大小限制")
    return content


def load(path, fallback):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return fallback


def enabled():
    return KEY.is_file() and load(SETTINGS, {}).get("enabled") is True


def save_seen(articles):
    pending = SEEN.with_suffix(".tmp")
    pending.write_text(json.dumps(sorted(articles)), encoding="utf-8")
    pending.replace(SEEN)


def import_article(article):
    html = fetch(OFFICIAL + article, 2_000_000).decode("utf-8")
    try:
        products, errors = parse_products(article, html)
    except ValueError as error:
        LOG.warning("%s 已跳过：%s", article, error)
        return True
    for error in errors:
        LOG.warning("%s 规格：%s", article, error)
    for product in products:
        if not enabled():
            return False
        image = product.pop("image")
        raw = fetch(image, 8_000_000, headers={"Referer": OFFICIAL + article})
        try:
            product["cover"] = compress_cover(raw)
        except (ValueError, OSError) as error:
            LOG.warning("%s 封面已跳过：%s", article, error)
            continue
        result = json.loads(fetch(INTAKE, 20_000, data=json.dumps(product).encode("utf-8"),
                                  headers={"Authorization": "Bearer " + KEY.read_text(encoding="utf-8").strip(),
                                           "Content-Type": "application/json"}))
        if result.get("result") not in ("created", "skipped"):
            raise ValueError("商品建档尚未确认")
    return True


def scan():
    parser = ProductLinks()
    parser.feed(fetch(LIST, 2_000_000).decode("utf-8"))
    if not parser.articles:
        raise ValueError("官网商品列表暂不可识别")
    seen = load(SEEN, None)
    if seen is None:
        save_seen(parser.articles)
        LOG.info("已登记现有官网公告，后续仅导入新公告")
        return
    seen = set(seen)
    for article in reversed(parser.articles):
        if not enabled():
            return
        if article in seen:
            continue
        try:
            if not import_article(article):
                return
        except (OSError, ValueError) as error:
            LOG.warning("%s 暂未导入：%s", article, error)
            continue
        seen.add(article)
        save_seen(seen)


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    next_scan = 0
    while True:
        try:
            if not enabled():
                next_scan = 0
            elif time.monotonic() >= next_scan:
                next_scan = time.monotonic() + CHECK_SECONDS
                scan()
        except (OSError, ValueError) as error:
            LOG.warning("官网新品检查暂不可用：%s", error)
        time.sleep(20)


if __name__ == "__main__":
    main()
