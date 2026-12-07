"""Generate food dish images for the Recipes page (public/products/).

Simple, consistent illustration cards: warm gradient background, a large
emoji-style glyph is not available in Pillow fonts, so each dish gets a
distinctive color pair + shape motif rendered with Pillow primitives —
plates, bowls, cups, burger stacks, buckets. 800x800 PNG to match the
supplier logo format.

Run once: python scripts/gen-product-images.py
Idempotent: skips files that already exist.
"""
from __future__ import annotations

import os

from PIL import Image, ImageDraw

SIZE = 800
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "products")

# dish: (bg gradient top, bg bottom, motif color, shape)
DISHES = {
    # mamak breakfast — warm plates
    "Roti Canai": ("#FDE8C8", "#F8C471", "#8B4513", "plate"),
    "Roti Telur": ("#FDE8C8", "#F5B041", "#C0392B", "plate"),
    "Roti Tisu": ("#FDE8C8", "#F8C471", "#D35400", "plate"),
    "Thosai": ("#FDF2E9", "#F5CBA7", "#CA6F1E", "plate"),
    "Chapati": ("#FDEBD0", "#EB984E", "#935116", "plate"),
    "Murtabak": ("#FDE8C8", "#E59866", "#7E5109", "square"),
    # rice dishes — bowls
    "Nasi Lemak": ("#E8F8F5", "#A9DFBF", "#1E8449", "bowl"),
    "Nasi Kandar Plate": ("#FEF9E7", "#F7DC6F", "#A04000", "bowl"),
    "Nasi Goreng": ("#FDF2E9", "#F0B27A", "#922B21", "bowl"),
    "Nasi Goreng Kampung": ("#EAF7EA", "#ABEBC6", "#145A32", "bowl"),
    "Nasi Ayam Penyet": ("#FEF5E7", "#F8D79B", "#CB4335", "bowl"),
    "Ayam Goreng": ("#FEF5E7", "#FAE5D3", "#A04000", "drumstick"),
    # noodles
    "Mee Goreng Mamak": ("#FEF9E7", "#F9E79F", "#B7950B", "bowl"),
    "Maggi Goreng": ("#FEF9E7", "#F5DA6B", "#D68910", "bowl"),
    "Kuey Teow Goreng": ("#F4ECF7", "#D2B4DE", "#6C3483", "bowl"),
    "Bihun Goreng": ("#FEF9E7", "#F7E6B3", "#B03A2E", "bowl"),
    # fast food — burger/stack/bucket shapes
    "Chicken Burger": ("#FDEDEA", "#F1948A", "#C0392B", "burger"),
    "Double Cheese Burger": ("#FDEDEA", "#EC7063", "#922B21", "burger"),
    "Beef Burger": ("#FDEDEA", "#E74C3C", "#7B241C", "burger"),
    "Hotdog": ("#FEF5E7", "#F5CBA7", "#B03A2E", "hotdog"),
    "French Fries": ("#FEF9E7", "#F9E79F", "#E67E22", "fries"),
    "Fried Chicken Bucket (8pc)": ("#FDEBD0", "#F5B041", "#B03A2E", "bucket"),
    # western — plates
    "Fish and Chips": ("#EBF5FB", "#AED6F1", "#2874A6", "plate"),
    "Aglio Olio": ("#FEF9E7", "#F7DC6F", "#7E5109", "plate"),
    "Spaghetti Bolognese": ("#FDEDEC", "#F1948A", "#641E16", "plate"),
    # drinks — cups
    "Teh Tarik": ("#FEF5E7", "#EAB576", "#7E5109", "cup"),
    "Kopi O": ("#FEF5E7", "#D5B893", "#4E342E", "cup"),
    "Milo Ais": ("#F4ECF7", "#C39BD3", "#4A235A", "cup"),
    "Teh O Ais": ("#FDEBD0", "#F5CBA7", "#B9770E", "cup"),
    "Iced Lemon Tea": ("#EAF7EA", "#F9E79F", "#B7950B", "cup"),
    "Soda": ("#EBF5FB", "#AED6F1", "#2E86C1", "cup"),
    # dessert
    "Ice Cream Sundae": ("#FDEDEC", "#F5B7B1", "#A93226", "sundae"),
}

# fix the Chicken Chop entry (placeholder above)
DISHES["Chicken Chop"] = ("#FDEDEA", "#F1948A", "#78281F", "plate")


def gradient_bg(draw: ImageDraw.ImageDraw, top: str, bottom: str) -> None:
    for y in range(SIZE):
        t = y / SIZE
        r = int(int(top[1:3], 16) * (1 - t) + int(bottom[1:3], 16) * t)
        g = int(int(top[3:5], 16) * (1 - t) + int(bottom[5:7], 16) * t)
        b = int(int(top[5:7], 16) * (1 - t) + int(bottom[5:7], 16) * t)
        draw.line([(0, y), (SIZE, y)], fill=(r, g, b))


def ellipse(draw, box, fill, outline=None, width=8):
    draw.ellipse(box, fill=fill, outline=outline, width=width)


def motif_plate(draw, color):
    # big plate + rice mound
    ellipse(draw, [80, 220, 720, 760], "#FFFFFF", "#D5D8DC", 10)
    ellipse(draw, [180, 320, 620, 660], color)
    ellipse(draw, [260, 380, 540, 580], "#F9E79F")

def motif_bowl(draw, color):
    # bowl with steam
    draw.pieslice([100, 260, 700, 760], 0, 180, fill=color)
    draw.rectangle([100, 470, 700, 700], fill=color)
    ellipse(draw, [150, 430, 650, 520], "#F9E79F")
    for x in (280, 400, 520):
        draw.arc([x - 30, 130, x + 30, 250], 200, 340, fill="#B3B6B3", width=10)

def motif_burger(draw, color):
    # bun / patty / bun stack
    draw.rounded_rectangle([120, 180, 680, 360], 90, fill="#E59866")
    draw.rounded_rectangle([100, 340, 700, 460], 30, fill=color)
    draw.rounded_rectangle([120, 460, 680, 560], 20, fill="#7E5109")
    draw.rounded_rectangle([100, 550, 700, 660], 30, fill="#B03A2E")
    draw.rounded_rectangle([120, 650, 680, 790], 90, fill="#E59866")
    ellipse(draw, [160, 230, 260, 300], "#F5CBA7")
    ellipse(draw, [300, 230, 400, 300], "#F5CBA7")
    ellipse(draw, [440, 230, 540, 300], "#F5CBA7")

def motif_hotdog(draw, color):
    draw.rounded_rectangle([80, 360, 720, 640], 90, fill="#E59866")
    draw.rounded_rectangle([110, 300, 690, 560], 60, fill=color)

def motif_fries(draw, color):
    # red box + fries sticks
    draw.polygon([(140, 380), (660, 380), (620, 720), (180, 720)], fill="#C0392B")
    for x in range(200, 620, 60):
        draw.rounded_rectangle([x, 200, x + 40, 430], 20, fill=color)

def motif_bucket(draw, color):
    # bucket trapezoid + drumsticks
    draw.polygon([(160, 260), (640, 260), (560, 760), (240, 760)], fill="#F5CBA7", outline=color, width=12)
    draw.arc([160, 120, 640, 420], 180, 360, fill=color, width=16)
    for x, y in [(300, 420), (430, 420)]:
        draw.rounded_rectangle([x, y, x + 70, y + 220], 35, fill=color)
        ellipse(draw, [x + 5, y - 30, x + 95, y + 60], color)

def motif_cup(draw, color):
    # cup + straw
    draw.polygon([(220, 300), (580, 300), (540, 760), (260, 760)], fill="#D6DBDF", outline="#99A3A4", width=8)
    ellipse(draw, [200, 260, 600, 380], color)
    draw.line([(560, 260), (620, 100)], fill=color, width=22)

def motif_sundae(draw, color):
    # cone + scoops
    draw.polygon([(300, 520), (500, 520), (400, 780)], fill="#E59866")
    ellipse(draw, [280, 330, 520, 530], color)
    ellipse(draw, [240, 380, 400, 530], "#F5CBA7")
    ellipse(draw, [400, 380, 560, 530], "#F1948A")
    draw.rectangle([380, 200, 420, 300], fill="#7E5109")

def motif_drumstick(draw, color):
    ellipse(draw, [180, 220, 560, 560], color)
    draw.rounded_rectangle([460, 440, 660, 700], 40, fill="#E59866")
    ellipse(draw, [580, 660, 680, 740], "#D5B893")

def motif_square(draw, color):
    draw.rounded_rectangle([140, 220, 660, 700], 40, fill=color)
    draw.rounded_rectangle([200, 280, 600, 400], 25, fill="#F9E79F")

MOTIFS = {
    "plate": motif_plate,
    "bowl": motif_bowl,
    "burger": motif_burger,
    "hotdog": motif_hotdog,
    "fries": motif_fries,
    "bucket": motif_bucket,
    "cup": motif_cup,
    "sundae": motif_sundae,
    "drumstick": motif_drumstick,
    "square": motif_square,
}

def slug(name: str) -> str:
    s = name.lower()
    for ch in " ()(":
        s = s.replace(ch, "-")
    return s.replace("--", "-").strip("-") + ".png"

os.makedirs(OUT, exist_ok=True)
for name, (top, bottom, color, shape) in DISHES.items():
    path = os.path.join(OUT, slug(name))
    if os.path.exists(path):
        print("skip", name)
        continue
    img = Image.new("RGB", (SIZE, SIZE))
    draw = ImageDraw.Draw(img)
    gradient_bg(draw, top, bottom)
    MOTIFS[shape](draw, color)
    img.save(path)
    print("made", slug(name))
