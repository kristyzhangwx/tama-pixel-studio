#!/usr/bin/env python3
"""tama_pixel_lib.py — 拓麻像素工坊：原创 16 色像素绘制原语与角色图鉴参数库。

所有素材由本文件与 gen_tama_assets.py 程序化原创生成，不引用任何
第三方 ROM、官方芯片资源或既有像素图。调色板为「拓麻经典」16 色体系，
索引 0 固定透明，其余 15 色可用于所有可编辑素材。
"""
import math
import random

# ---------------------------------------------------------------------------
# 拓麻经典 16 色（0 = 透明）
# ---------------------------------------------------------------------------
PALETTE = [
    None,
    '#1A1C2C',  # 1  玄墨  描边
    '#2B3A55',  # 2  靛夜  深底
    '#3E6B9E',  # 3  沧溟  深蓝
    '#6BB3C4',  # 4  青玉  亮青
    '#7FC8A9',  # 5  碧藓  浅青绿
    '#457A5E',  # 6  苍松  深绿
    '#F6F1E3',  # 7  月白  高光
    '#D8C9A8',  # 8  素绢  米白
    '#A47146',  # 9  赭石  木棕
    '#D94F3D',  # 10 朱砂  主红
    '#F28C4B',  # 11 丹橘  亮橙
    '#F5C85B',  # 12 鎏金  金
    '#C74B7A',  # 13 桃夭  粉
    '#8E6396',  # 14 紫檀  紫
    '#566273',  # 15 烟灰  石板灰
]

INK, NIGHT, BLUE, JADE, MINT, PINE, MOON, SILK, OCHRE, CINNABAR, ORANGE, GOLD, PEACH, PLUM, SLATE = range(1, 16)

# 墙纸专用 16 不透明色（索引 0 为底色，非透明）
WALL_PALETTE = [
    '#1E2A44',  # 0  夜空底
    '#2B3E63',  # 1  夜空中
    '#3D5880',  # 2  夜空亮
    '#5B7FA3',  # 3  远山雾
    '#7BA5B8',  # 4  云海亮
    '#B8D8D4',  # 5  云海白
    '#F3E9CE',  # 6  月轮
    '#F7D08A',  # 7  月晕/金
    '#D98B5F',  # 8  山岩受光
    '#9C5A48',  # 9  山岩暗
    '#4E6E52',  # 10 松林
    '#2F4A3B',  # 11 松林暗
    '#C94C3C',  # 12 朱砂神树
    '#E27A4E',  # 13 神树叶
    '#8E6396',  # 14 紫气
    '#1A1C2C',  # 15 墨线
]


class Canvas:
    """16 色索引像素画布，0 表示透明。"""

    def __init__(self, w, h, fill=0):
        self.w, self.h = w, h
        self.px = [fill] * (w * h)

    def set(self, x, y, c):
        x, y, c = int(x), int(y), int(c)
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[y * self.w + x] = c

    def get(self, x, y):
        if 0 <= x < self.w and 0 <= y < self.h:
            return self.px[y * self.w + x]
        return 0

    def rect(self, x, y, w, h, c):
        for yy in range(int(y), int(y + h)):
            for xx in range(int(x), int(x + w)):
                self.set(xx, yy, c)

    def ellipse(self, cx, cy, rx, ry, c):
        for yy in range(int(cy - ry), int(cy + ry) + 1):
            for xx in range(int(cx - rx), int(cx + rx) + 1):
                dx = (xx - cx) / max(rx, 0.5)
                dy = (yy - cy) / max(ry, 0.5)
                if dx * dx + dy * dy <= 1.0:
                    self.set(xx, yy, c)

    def line(self, x0, y0, x1, y1, c):
        x0, y0, x1, y1 = map(int, (x0, y0, x1, y1))
        dx, dy = abs(x1 - x0), abs(y1 - y0)
        sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
        err = dx - dy
        while True:
            self.set(x0, y0, c)
            if x0 == x1 and y0 == y1:
                break
            e2 = 2 * err
            if e2 > -dy:
                err -= dy
                x0 += sx
            if e2 < dx:
                err += dx
                y0 += sy

    def poly(self, pts, c):
        """扫描线填充多边形。"""
        if len(pts) < 3:
            return
        ys = [p[1] for p in pts]
        for y in range(int(min(ys)), int(max(ys)) + 1):
            xs = []
            for i in range(len(pts)):
                x0, y0 = pts[i]
                x1, y1 = pts[(i + 1) % len(pts)]
                if (y0 <= y < y1) or (y1 <= y < y0):
                    xs.append(x0 + (y - y0) * (x1 - x0) / (y1 - y0))
            xs.sort()
            for i in range(0, len(xs) - 1, 2):
                for x in range(int(math.ceil(xs[i])), int(math.floor(xs[i + 1])) + 1):
                    self.set(x, y, c)

    def outline(self, c=INK):
        """给所有不透明像素外缘加 1px 描边。"""
        add = []
        for y in range(self.h):
            for x in range(self.w):
                if self.get(x, y) != 0:
                    continue
                if (self.get(x - 1, y) or self.get(x + 1, y) or
                        self.get(x, y - 1) or self.get(x, y + 1)):
                    add.append((x, y))
        for x, y in add:
            self.set(x, y, c)

    def blit(self, other, dx, dy, transparent=0):
        for y in range(other.h):
            for x in range(other.w):
                v = other.get(x, y)
                if v != transparent:
                    self.set(x + dx, y + dy, v)

    def dither(self, x, y, w, h, c, pattern=((0, 0), (1, 1))):
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                if ((xx - x) + (yy - y)) % 2 == (1 if len(pattern) == 2 else 0):
                    self.set(xx, yy, c)

    def shift(self, dx, dy):
        out = Canvas(self.w, self.h)
        out.blit(self, dx, dy)
        return out
