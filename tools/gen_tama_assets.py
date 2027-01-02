#!/usr/bin/env python3
"""gen_tama_assets.py — AI 原创生成拓麻像素工坊全套像素素材。

输出：
  assets/tama-sprites.json   全部素材（索引色 0=透明，墙纸为 16 不透明色）
  assets/preview/*.png              便于审阅与宣传的预览拼图

所有图形由算法 + 手绘参数原创绘制，不使用任何官方芯片或第三方素材。
"""
import json
import math
import os
import random
import sys
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tama_pixel_lib import (
    PALETTE, WALL_PALETTE, Canvas,
    INK, NIGHT, BLUE, JADE, MINT, PINE, MOON, SILK, OCHRE,
    CINNABAR, ORANGE, GOLD, PEACH, PLUM, SLATE,
)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'assets')
PREVIEW = os.path.join(ASSETS, 'preview')
os.makedirs(PREVIEW, exist_ok=True)


def to_rgb(canvas, palette):
    img = Image.new('RGB', (canvas.w, canvas.h))
    data = []
    for v in canvas.px:
        hx = palette[v]
        if not hx:
            data.append((255, 255, 255))
        else:
            data.append(tuple(int(hx[i:i + 2], 16) for i in (1, 3, 5)))
    img.putdata(data)
    return img


def asset(canvas, name, opaque=False):
    return {
        'name': name,
        'w': canvas.w,
        'h': canvas.h,
        'palette': (WALL_PALETTE if opaque else PALETTE)[:],
        'opaque': opaque,
        'pixels': canvas.px[:],
    }


def save_preview(canvas, fname, palette, scale=4):
    img = to_rgb(canvas, palette)
    img = img.resize((canvas.w * scale, canvas.h * scale), Image.NEAREST)
    img.save(os.path.join(PREVIEW, fname))


# ---------------------------------------------------------------------------
# 壁纸 128×72：房间壁纸（云海、层峦、日月同辉、朱砂神树、飞鹤）
# ---------------------------------------------------------------------------
def draw_wallpaper():
    c = Canvas(128, 72, 1)
    # 夜空三段渐层 + 抖动过渡（索引 1..15 全不透明，兼容经典画布 0=透明约定）
    c.rect(0, 24, 128, 20, 2)
    c.rect(0, 42, 128, 12, 3)
    for y in range(20, 30):
        for x in range(128):
            if (x + y) % 2 == 0:
                c.set(x, y, 2)
    for y in range(38, 48):
        for x in range(128):
            if (x + y) % 3 == 0:
                c.set(x, y, 3)
    # 星点
    rng = random.Random(20260101)
    for _ in range(46):
        x, y = rng.randint(2, 125), rng.randint(2, 34)
        c.set(x, y, 6 if rng.random() < 0.3 else 5)
    # 月轮与月晕
    c.ellipse(98, 15, 11, 11, 7)
    c.ellipse(98, 15, 8, 8, 6)
    c.ellipse(95, 12, 2, 1, 7)
    for k in range(1, 4):
        for a in range(0, 360, 18):
            r = 11 + k * 2
            x = int(98 + math.cos(math.radians(a)) * r)
            y = int(15 + math.sin(math.radians(a)) * r)
            if (a // 18) % 2 == 0:
                c.set(x, y, 7 if k == 1 else 5)
    # 远山（层峦）
    c.poly([(0, 48), (14, 30), (26, 42), (42, 24), (58, 44),
            (74, 28), (90, 44), (108, 32), (128, 46), (128, 72), (0, 72)], 3)
    c.poly([(0, 56), (18, 42), (34, 52), (52, 36), (68, 54),
            (84, 40), (102, 54), (120, 44), (128, 52), (128, 72), (0, 72)], 8)
    # 山脊受光
    for (x, y) in [(14, 30), (42, 24), (74, 28), (108, 32), (52, 36), (84, 40)]:
        c.line(x, y, x - 4, y + 6, 9)
        c.line(x, y, x + 4, y + 5, 9)
    # 云海
    for (cx, cy, r) in [(10, 52, 8), (30, 56, 10), (58, 53, 9),
                        (82, 58, 11), (110, 54, 9), (124, 60, 7)]:
        c.ellipse(cx, cy, r, 3, 5)
        c.ellipse(cx - 3, cy - 2, r - 3, 3, 4)
    for (cx, cy, r) in [(20, 60, 7), (48, 61, 8), (74, 60, 7), (100, 61, 8)]:
        c.ellipse(cx, cy, r, 2, 5)
    # 近景山崖
    c.poly([(0, 64), (22, 58), (46, 65), (76, 59), (104, 66),
            (128, 60), (128, 72), (0, 72)], 11)
    c.poly([(0, 68), (30, 64), (64, 69), (98, 64), (128, 68),
            (128, 72), (0, 72)], 10)
    # 朱砂色神树立于右中景
    tx, ty = 24, 60
    c.line(tx, ty, tx, ty - 24, 9)
    c.line(tx, ty - 14, tx - 8, ty - 20, 9)
    c.line(tx, ty - 16, tx + 8, ty - 22, 9)
    for (bx, by, r) in [(tx, ty - 26, 7), (tx - 9, ty - 21, 5),
                        (tx + 9, ty - 23, 5), (tx - 4, ty - 30, 4), (tx + 5, ty - 31, 4)]:
        c.ellipse(bx, by, r, r - 2, 12)
        c.ellipse(bx - 2, by - 2, max(1, r - 3), max(1, r - 4), 13)
        for k in range(2):
            c.set(bx + (k * 5 - 2), by + 3, 7)
    # 松林剪影
    for (px, py) in [(92, 60), (100, 62), (116, 59), (122, 62), (8, 60)]:
        c.line(px, py, px, py - 7, 15)
        c.poly([(px, py - 11), (px - 4, py - 4), (px + 4, py - 4)], 10)
        c.poly([(px, py - 14), (px - 3, py - 8), (px + 3, py - 8)], 11)
    # 飞鹤（两只）
    for (bx, by) in [(64, 18), (76, 24)]:
        c.line(bx - 4, by + 1, bx, by - 2, 15)
        c.line(bx, by - 2, bx + 4, by + 1, 15)
        c.set(bx, by - 2, 6)
    c.outline(15)
    return asset(c, '房间壁纸 · Room Wallpaper', opaque=True)


# ---------------------------------------------------------------------------
# 食物 24×24 ×3：食物（3 帧灵气微动）
# ---------------------------------------------------------------------------
def draw_peach(frame):
    c = Canvas(24, 24)
    # 桃身
    c.ellipse(12, 14, 8, 7, PEACH)
    c.ellipse(12, 11, 6, 5, PEACH)
    c.poly([(11, 6), (13, 6), (14, 9), (10, 9)], CINNABAR)
    c.ellipse(9, 11, 3, 4, CINNABAR)
    c.ellipse(9, 10, 2, 2, ORANGE)
    c.ellipse(15, 12, 2, 2, MOON)
    # 叶
    c.poly([(13, 6), (18, 3), (20, 6), (15, 8)], PINE)
    c.line(14, 6, 19, 5, MINT)
    c.line(13, 6, 12, 9, OCHRE)
    # 灵气光点
    stars = [[(4, 5), (20, 14), (6, 19)], [(5, 4), (21, 12), (5, 20)],
             [(3, 6), (20, 16), (7, 18)]][frame % 3]
    for i, (x, y) in enumerate(stars):
        c.set(x, y, GOLD)
        if i == 0:
            c.set(x + 1, y, MOON)
            c.set(x, y - 1, MOON)
    c.outline(INK)
    return asset(c, '食物 · Food')


# ---------------------------------------------------------------------------
# 零食 24×24 ×3：点心（月白糕体 + 朱砂云纹 + 桂花）
# ---------------------------------------------------------------------------
def draw_cake(frame):
    c = Canvas(24, 24)
    # 糕体（圆饼 3/4 视角）
    c.ellipse(12, 14, 9, 6, SILK)
    c.rect(3, 14, 18, 3, OCHRE)
    c.ellipse(12, 11, 9, 5, MOON)
    c.ellipse(12, 11, 7, 3, SILK)
    # 云纹印
    c.ellipse(12, 11, 4, 2, CINNABAR)
    c.set(10, 11, GOLD)
    c.set(12, 10, GOLD)
    c.set(14, 11, GOLD)
    # 桂花点（逐帧微亮）
    pts = [(7, 9), (16, 9), (11, 7), (17, 12), (6, 12)]
    for i, (x, y) in enumerate(pts):
        c.set(x, y, GOLD if (i + frame) % 3 else ORANGE)
    # 托盘
    c.rect(4, 18, 16, 2, PLUM)
    c.line(7, 20, 17, 20, INK)
    # 光晕
    if frame == 1:
        c.set(20, 5, GOLD)
        c.set(3, 6, GOLD)
    c.outline(INK)
    return asset(c, '点心 · Snack')


# ---------------------------------------------------------------------------
# 饰品：饰品（30×20 ×3 + 44×30 展示块）
# ---------------------------------------------------------------------------
def draw_hairpin(w, h, variant):
    c = Canvas(w, h)
    cx, cy = w // 2, h // 2
    if variant == 3:
        # 44×30 展示块：凤羽金簪 + 狐尾流苏
        c.line(6, 22, 34, 7, GOLD)
        c.line(7, 22, 35, 7, OCHRE)
        c.ellipse(35, 7, 3, 3, CINNABAR)
        c.set(35, 6, MOON)
        # 凤羽
        c.poly([(17, 15), (11, 5), (19, 8), (22, 3), (25, 12)], JADE)
        c.poly([(19, 14), (23, 4), (28, 9), (31, 6), (30, 15)], CINNABAR)
        c.line(20, 13, 24, 6, GOLD)
        # 层叠流苏
        for k in range(-2, 3):
            c.line(14, 17, 14 + k * 3, 25 + abs(k), PEACH if k % 2 else CINNABAR)
            c.set(14 + k * 3, 25 + abs(k), GOLD)
    else:
        dx = (-2, 0, 2)[variant % 3]
        c.line(3, 16, 26 + dx, 5, GOLD)
        c.line(4, 16, 27 + dx, 5, OCHRE)
        c.ellipse(26 + dx, 5, 3, 2, CINNABAR)
        c.set(26 + dx, 4, MOON)
        c.poly([(14, 11), (10, 3), (17, 7), (20, 2), (22, 11)],
               JADE if variant == 0 else CINNABAR)
        for k in (-1, 0, 1):
            c.line(12, 14, 12 + k * 3, 18, PEACH if k else GOLD)
    c.outline(INK)
    return asset(c, '饰品 · Accessory')


# ---------------------------------------------------------------------------
# 衣服 4 套 × 28 块：服装
# ---------------------------------------------------------------------------
CLOTH_PALETTES = [
    (CINNABAR, GOLD, MOON, PEACH),   # 朱砂霓裳
    (JADE, MOON, GOLD, MINT),        # 青玉云袍
    (PLUM, GOLD, PEACH, SLATE),      # 紫檀仙衣
    (PINE, SILK, ORANGE, GOLD),      # 苍松隐服
]

CLOTH_LAYOUT = [
    (30, 12), (30, 12), (30, 12), (30, 12), (30, 12), (44, 16), (44, 16),
    (30, 16), (30, 18), (30, 16), (30, 18), (30, 16), (44, 24), (44, 24),
    (30, 16), (30, 16), (30, 16), (30, 16), (30, 16), (44, 24), (44, 24),
    (30, 12), (30, 12), (30, 12), (30, 12), (30, 12), (44, 16), (44, 16),
]


def draw_cloth_piece(set_idx, piece_idx):
    w, h = CLOTH_LAYOUT[piece_idx]
    main, trim, hi, accent = CLOTH_PALETTES[set_idx % 4]
    c = Canvas(w, h)
    # 主体衣片（中间收腰，下摆外张）
    c.poly([(w * 0.28, 0), (w * 0.72, 0), (w * 0.82, h - 1),
            (w * 0.18, h - 1)], main)
    c.rect(int(w * 0.28), 0, max(2, int(w * 0.44)), 2, trim)
    # 领口 / 腰带
    belt_y = int(h * 0.45)
    c.rect(int(w * 0.2), belt_y, int(w * 0.6), 2, trim)
    c.set(w // 2, belt_y, hi)
    # 云纹刺绣
    for k in range(-1, 2):
        cy = belt_y + 4 + k * 3
        if 2 < cy < h - 2:
            c.line(w // 2 - 4, cy, w // 2, cy - 1, hi)
            c.line(w // 2, cy - 1, w // 2 + 4, cy, hi)
            c.set(w // 2, cy - 2, accent)
    # 下摆流苏
    for x in range(int(w * 0.2), int(w * 0.82), 3):
        c.set(x, h - 1, trim)
    c.outline(INK)
    return asset(c, '服装 · Clothes')


# ---------------------------------------------------------------------------
# VDP 导航栏 128×28 ×2 与 10 个按钮图标 24×28
# ---------------------------------------------------------------------------
def draw_nav(variant):
    c = Canvas(128, 28)
    base = NIGHT if variant == 0 else PLUM
    c.rect(0, 0, 128, 28, base)
    c.rect(0, 0, 128, 2, GOLD)
    c.rect(0, 26, 128, 2, GOLD)
    c.rect(2, 4, 124, 20, PINE if variant == 0 else SLATE)
    # 云纹带
    for x in range(4, 124, 16):
        c.line(x, 14, x + 5, 11, JADE)
        c.line(x + 5, 11, x + 10, 14, JADE)
        c.line(x + 10, 14, x + 15, 11, JADE)
        c.set(x + 5, 8, GOLD)
    # 中央朱砂印章
    c.rect(58, 7, 12, 14, CINNABAR)
    c.rect(60, 9, 8, 10, MOON)
    c.line(62, 12, 66, 12, CINNABAR)
    c.line(64, 10, 64, 17, CINNABAR)
    c.outline(INK)
    return asset(c, '导航栏 · Nav Bar')


def draw_icon(idx):
    c = Canvas(24, 28)
    c.rect(2, 2, 20, 24, NIGHT)
    c.rect(3, 3, 18, 22, PINE)
    c.rect(3, 3, 18, 2, GOLD)
    cx, cy = 12, 14
    kind = idx % 10
    if kind == 0:      # 日
        c.ellipse(cx, cy, 5, 5, GOLD)
        c.ellipse(cx, cy, 3, 3, ORANGE)
    elif kind == 1:    # 月
        c.ellipse(cx, cy, 5, 5, MOON)
        c.ellipse(cx + 2, cy - 1, 4, 4, PINE)
    elif kind == 2:    # 山
        c.poly([(5, 20), (10, 8), (13, 14), (16, 10), (20, 20)], JADE)
        c.line(10, 8, 8, 12, MOON)
    elif kind == 3:    # 水
        for k in range(3):
            c.line(5, 10 + k * 4, 12, 8 + k * 4, JADE)
            c.line(12, 8 + k * 4, 19, 10 + k * 4, BLUE)
    elif kind == 4:    # 云
        c.ellipse(9, 13, 4, 3, MOON)
        c.ellipse(15, 13, 4, 3, MOON)
        c.rect(7, 13, 10, 3, MOON)
    elif kind == 5:    # 兽（狐面）
        c.ellipse(cx, cy + 2, 5, 4, CINNABAR)
        c.poly([(8, 12), (7, 6), (11, 10)], CINNABAR)
        c.poly([(16, 12), (17, 6), (13, 10)], CINNABAR)
        c.set(10, 13, INK)
        c.set(14, 13, INK)
    elif kind == 6:    # 鸟
        c.ellipse(cx, cy + 2, 4, 3, JADE)
        c.poly([(8, 14), (4, 9), (11, 12)], MOON)
        c.poly([(16, 14), (20, 9), (13, 12)], MOON)
        c.set(16, 11, GOLD)
    elif kind == 7:    # 神树
        c.rect(11, 11, 2, 9, OCHRE)
        c.ellipse(cx, 9, 5, 4, PINE)
        c.set(10, 8, CINNABAR)
        c.set(14, 8, CINNABAR)
    elif kind == 8:    # 鼎
        c.rect(7, 12, 10, 7, PLUM)
        c.rect(6, 11, 12, 2, GOLD)
        c.line(8, 19, 7, 22, GOLD)
        c.line(16, 19, 17, 22, GOLD)
    else:              # 卷轴/印章
        c.rect(7, 9, 10, 11, MOON)
        c.rect(9, 11, 6, 7, CINNABAR)
        c.set(12, 14, GOLD)
    c.outline(INK)
    return asset(c, '按钮图标 · Icon %d' % idx)


def main():
    out = {
        'title': '拓麻像素工坊 · Tama Pixel Studio',
        'palette': PALETTE,
        'wallPalette': WALL_PALETTE,
        'classic': {},
    }

    # 经典画布 5 类
    wall = draw_wallpaper()
    out['classic']['wallpaper'] = [wall]
    save_preview(Canvas(1, 1), '_unused.png', PALETTE) if False else None
    save_preview_from_asset(wall, 'wallpaper.png', 4)
    to_rgb(Canvas(1, 1), WALL_PALETTE) if False else None
    wc = Canvas(wall['w'], wall['h']); wc.px = wall['pixels']
    to_rgb(wc, WALL_PALETTE).save(os.path.join(ASSETS, 'partA.jpg'), 'JPEG', quality=92, optimize=True)
    out['classic']['food'] = [draw_peach(i) for i in range(3)]
    out['classic']['snack'] = [draw_cake(i) for i in range(3)]
    out['classic']['accessory'] = [draw_hairpin(30, 20, i) for i in range(3)] + [draw_hairpin(44, 30, 3)]
    out['classic']['clothes'] = [draw_cloth_piece(s, p)
                                for s in range(4) for p in range(len(CLOTH_LAYOUT))]

    # 预览拼图：食物/零食/饰品
    strip = Canvas(3 * 28, 3 * 28)
    for i in range(3):
        strip.blit(Canvas(1, 1), 0, 0) if False else None
        f = Canvas(24, 24); f.px = out['classic']['food'][i]['pixels']
        s = Canvas(24, 24); s.px = out['classic']['snack'][i]['pixels']
        strip.blit(f, 2 + i * 28, 2)
        strip.blit(s, 2 + i * 28, 30)
    for i in range(3):
        a = Canvas(30, 20); a.px = out['classic']['accessory'][i]['pixels']
        strip.blit(a, 2 + i * 28, 58)
    save_preview(strip, 'items.png', PALETTE, 4)

    target = os.path.join(ASSETS, 'tama-sprites.json')
    with open(target, 'w', encoding='utf-8') as fp:
        json.dump(out, fp, ensure_ascii=False, separators=(',', ':'))
    print('Wrote %s (%.1f KB)' % (target, os.path.getsize(target) / 1024))
    print('classic templates: %s' % {k: len(v) for k, v in out['classic'].items()})


def save_preview_from_asset(a, fname, scale):
    c = Canvas(a['w'], a['h'])
    c.px = a['pixels']
    save_preview(c, fname, a['palette'], scale)


if __name__ == '__main__':
    main()
