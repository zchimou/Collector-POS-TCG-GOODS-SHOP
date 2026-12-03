"""Read the pricing table and product image from Pokémon China's product specifications."""

import base64
from decimal import Decimal
from hashlib import sha256
from html import unescape
from io import BytesIO
import re
import unicodedata
from urllib.parse import urlsplit


OFFICIAL = "https://www.pokemon.cn"
ARTICLE = re.compile(r"/tcg/product/(\d{1,12})\.html")
SPEC = re.compile(r"<strong\b[^>]*>\s*商品规格\s*</strong>", re.I)
NAME = re.compile(r"<strong\b[^>]*>\s*商品名(?:称)?\s*[:：]\s*([^<]+)</strong>", re.I)
TABLE = re.compile(r"<table\b[^>]*>(.*?)</table\s*>", re.I | re.S)
PRICE = re.compile(r"<th\b[^>]*>\s*建议零售价\s*</th>\s*<td\b[^>]*>(.*?)</td>", re.I | re.S)
IMAGE = re.compile(r'''<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']''', re.I)
AMOUNT = r"(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*元"
AMOUNT_UNIT = AMOUNT + r"(?:\s*/\s*[包盒套件本张枚个])?"
VARIANT = re.compile(r"(\d+\s*张装)\s*:\s*" + AMOUNT_UNIT)


def clean(value):
    plain = unescape(re.sub(r"<[^>]+>", " ", value))
    return " ".join(unicodedata.normalize("NFKC", plain).split())


def price_cents(whole, fraction):
    cents = int(Decimal(whole.replace(",", "") + "." + (fraction or "0")) * 100)
    if not 0 < cents <= 1_000_000_000:
        raise ValueError("官网价格超出 POS 支持范围")
    return cents


def prices(text):
    # Comments such as the number of foil cards are not part of the price.
    text = re.sub(r"\([^()]*\)", "", clean(text)).strip()
    variants = list(VARIANT.finditer(text))
    if variants and not re.sub(r"[\s/、;；,]+", "", VARIANT.sub("", text)):
        sizes = [re.sub(r"\s", "", match[1]) for match in variants]
        if len(set(sizes)) == len(sizes):
            return [(size, price_cents(match[2], match[3])) for size, match in zip(sizes, variants)]
    one = re.fullmatch(AMOUNT_UNIT, text)
    if one:
        return [("", price_cents(*one.groups()))]
    raise ValueError("官网售价无法与商品规格一一对应")


def parse_products(article_path, html):
    article = ARTICLE.fullmatch(article_path)
    if not article:
        raise ValueError("不是宝可梦官网商品公告路径")
    section = SPEC.search(html)
    if not section:
        raise ValueError("找不到商品规格栏")
    details = html[section.end():]
    blocks = list(NAME.finditer(details))
    if not blocks:
        raise ValueError("商品规格栏未列出商品名称")
    products, errors = [], []
    for index, match in enumerate(blocks):
        end = blocks[index + 1].start() if index + 1 < len(blocks) else len(details)
        block = details[match.end():end]
        original_name = clean(match[1])
        name = re.sub(r"^.*?朱&紫\s*", "", original_name).strip()
        try:
            table = TABLE.search(block)
            if not table:
                raise ValueError("缺少商品规格表")
            values = PRICE.findall(table[1])
            if len(values) != 1:
                raise ValueError("商品规格缺少唯一的建议零售价")
            urls = {unescape(image) for image in IMAGE.findall(block[:table.start()])}
            if len(urls) != 1:
                raise ValueError("商品规格栏缺少唯一的商品图")
            image = urls.pop()
            url = urlsplit(image)
            if url.scheme != "https" or url.netloc != "image.pokemon.com.cn" or not url.path.startswith("/wp-content/uploads/"):
                raise ValueError("商品图地址不在宝可梦官方图片站")
            category = next((label for keyword, label in (("礼盒", "礼盒套装"), ("补充包", "补充包"), ("卡组", "构筑卡组")) if keyword in name), "周边道具")
            for size, price in prices(values[0]):
                display = f"{name}（{size}）" if size else name
                variant = sha256(re.sub(r"\s", "", display).encode()).hexdigest()[:32]
                products.append({"source": f"pokemon-cn:{article[1]}:{variant}", "name": display,
                                 "price": price, "category": category, "image": image})
        except ValueError as error:
            errors.append(f"{name}：{error}")
    if len({product["source"] for product in products}) != len(products):
        raise ValueError("官网商品规格出现重复名称")
    return products, errors


def compress_cover(raw):
    from PIL import Image, ImageOps

    Image.MAX_IMAGE_PIXELS = 18_000_000
    with Image.open(BytesIO(raw)) as original:
        source = ImageOps.exif_transpose(original).convert("RGBA")
        if source.width * source.height > Image.MAX_IMAGE_PIXELS:
            raise ValueError("商品图尺寸过大")
        source.thumbnail((640, 640), Image.Resampling.LANCZOS)
        result = Image.new("RGB", source.size, "white")
        result.paste(source, mask=source.getchannel("A"))
    for _ in range(12):
        for quality in (82, 72, 62, 52):
            output = BytesIO()
            result.save(output, format="JPEG", quality=quality, optimize=True)
            if output.tell() <= 60 * 1024:
                return "data:image/jpeg;base64," + base64.b64encode(output.getvalue()).decode("ascii")
        result = result.resize(tuple(max(1, int(side * 0.8)) for side in result.size), Image.Resampling.LANCZOS)
    raise ValueError("封面无法压缩到 60 KiB")
