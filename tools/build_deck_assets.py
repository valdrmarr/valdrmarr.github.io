"""Build the playing-card illustrations for Iron Joker from their credited editions."""
from hashlib import md5
from io import BytesIO
from pathlib import Path
import sys
import time
from urllib.parse import quote

import cairosvg
import requests
from PIL import Image, ImageOps

OUT = Path("trick-table/art/decks")
OUT.mkdir(parents=True, exist_ok=True)
WORK = Path(".deck-source-cache")
WORK.mkdir(exist_ok=True)
SIZE = (250, 365)
SUITS = ("spades", "hearts", "clubs", "diamonds")
RANKS = ("6", "7", "8", "9", "10", "jack", "queen", "king", "ace")
UPSTREAM = "https://raw.githubusercontent.com/AustinGabriel/Public-Domain-and-CC0-Playing-Cards/3765067c32fcef42a30e87022332db729658e7cd/"
session = requests.Session()
session.headers["User-Agent"] = "IronJokerDeckBuilder/1.0 (https://github.com/valdrmarr/valdrmarr.github.io)"

def download(url):
    path = WORK / md5(url.encode()).hexdigest()
    if not path.exists():
        for attempt in range(5):
            response = session.get(url, timeout=40)
            if response.status_code not in (429, 500, 502, 503, 504):
                break
            time.sleep(min(35, max(3 ** attempt, int(response.headers.get("Retry-After", "0")))))
        response.raise_for_status()
        path.write_bytes(response.content)
        time.sleep(0.35)
    return path.read_bytes()

def commons(title):
    filename = title.replace(" ", "_")
    digest = md5(filename.encode()).hexdigest()
    return download(f"https://upload.wikimedia.org/wikipedia/commons/{digest[0]}/{digest[:2]}/{quote(filename)}")

def plate(content, svg=False):
    if svg:
        content = cairosvg.svg2png(bytestring=content, output_width=SIZE[0]*2, output_height=SIZE[1]*2)
    image = Image.open(BytesIO(content)).convert("RGBA")
    if image.width < 100 or image.height < 130:
        raise ValueError(f"Unexpected original size {image.size}")
    # Discard only transparent exterior canvas. Preserve the printed indices.
    box = image.getchannel("A").getbbox()
    if box:
        image = image.crop(box)
    flat = Image.new("RGB", image.size, "#faf8f1")
    flat.paste(image, mask=image.getchannel("A"))
    return flat.resize(SIZE, Image.Resampling.LANCZOS)

def save(image, key):
    destination = OUT / (key + ".webp")
    image.save(destination, quality=87, method=6)
    print(destination, destination.stat().st_size, flush=True)

def build(deck):
    first_rank = 5 if deck == "russian" else 0
    for suit in SUITS:
        sheet = Image.new("RGB", (SIZE[0], SIZE[1]*(len(RANKS)-first_rank)))
        for row, rank in enumerate(RANKS[first_rank:]):
            if deck == "atlas":
                image = plate(commons(f"Atlas deck {rank} of {suit}.svg"), svg=True)
            elif deck == "english":
                image = plate(download(UPSTREAM + quote(f"png cards/card fronts/{suit}/{rank} of {suit}.png")))
            else:
                image = plate(commons(f"Russian style {rank} of {suit}.jpg"))
            sheet.paste(image, (0, row*SIZE[1]))
        save(sheet, f"{deck}-{suit}")
    if deck == "russian":
        save(plate(commons("Russian style card back.jpg")), "russian-back")
    elif deck == "atlas":
        for variant in ["red", "black"]:
            save(plate(commons(f"Atlas deck joker {variant}.svg"), svg=True), f"atlas-joker-{variant}")
    elif deck == "english":
        for variant in ["red", "black"]:
            url = UPSTREAM + quote(f"png cards/card fronts/bonuses/jokers/{variant} joker 1.png")
            save(plate(download(url)), f"english-joker-{variant}")

if __name__ == "__main__":
    build(sys.argv[1])
