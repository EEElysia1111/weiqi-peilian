# -*- coding: utf-8 -*-
"""生成围棋陪练 PWA 图标（深墨绿底 + 金环 + 弈）。"""
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', 'icons'))
os.makedirs(OUT, exist_ok=True)


def make(size, path, maskable=False):
    S = size * 4  # 超采样
    img = Image.new('RGB', (S, S), '#0e1110')
    px = img.load()
    # 径向微光
    cx = cy = S / 2
    for y in range(S):
        for x in range(S):
            dx = (x - cx) / cx
            dy = (y - cy) / cy
            d = min(1.0, (dx * dx + dy * dy) ** 0.5)
            r0, g0, b0 = 0x16, 0x20, 0x1c
            r1, g1, b1 = 0x08, 0x0a, 0x09
            t = d * d
            px[x, y] = (
                int(r0 + (r1 - r0) * t),
                int(g0 + (g1 - g0) * t),
                int(b0 + (b1 - b0) * t),
            )

    draw = ImageDraw.Draw(img, 'RGBA')
    ring_r = S * 0.36
    ring_w = max(2, int(S * 0.018))
    # 金色外环
    draw.ellipse([cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r],
                 outline=(216, 178, 106, 235), width=ring_w)
    # 内圈细环
    ring2 = ring_r * 0.86
    draw.ellipse([cx - ring2, cy - ring2, cx + ring2, cy + ring2],
                 outline=(216, 178, 106, 70), width=max(1, int(S * 0.006)))

    # 弈
    font_size = int(S * 0.44)
    font = None
    for fp in (r'C:\Windows\Fonts\msyhbd.ttc', r'C:\Windows\Fonts\simhei.ttf',
               r'C:\Windows\Fonts\msyh.ttc', r'C:\Windows\Fonts\simsun.ttc'):
        if os.path.exists(fp):
            try:
                font = ImageFont.truetype(fp, font_size)
                break
            except Exception:
                continue
    if font is None:
        font = ImageFont.load_default()
    text = '弈'
    box = draw.textbbox((0, 0), text, font=font)
    tw, th = box[2] - box[0], box[3] - box[1]
    tx = cx - tw / 2 - box[0]
    ty = cy - th / 2 - box[1] - S * 0.01
    # 阴影 + 字
    shadow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.text((tx + S * 0.008, ty + S * 0.012), text, font=font, fill=(0, 0, 0, 150))
    shadow = shadow.filter(ImageFilter.GaussianBlur(S * 0.012))
    img = Image.alpha_composite(img.convert('RGBA'), shadow).convert('RGB')
    draw = ImageDraw.Draw(img, 'RGBA')
    draw.text((tx, ty), text, font=font, fill=(228, 198, 138, 255))

    out = img.resize((size, size), Image.LANCZOS)
    out.save(path, 'PNG', optimize=True)
    print('wrote', path, size)


make(192, os.path.join(OUT, 'icon-192.png'))
make(512, os.path.join(OUT, 'icon-512.png'))
make(180, os.path.join(OUT, 'apple-touch-icon.png'))
make(64, os.path.join(OUT, 'favicon-64.png'))
