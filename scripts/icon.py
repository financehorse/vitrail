"""Draws build/icon.ico: a pointed window with leaded panes in the piece colours."""
from PIL import Image, ImageDraw, ImageFilter
import math
S = 1024
C = {'I': (92, 222, 240), 'O': (255, 198, 60), 'T': (176, 92, 240), 'S': (62, 202, 116), 'Z': (244, 58, 82), 'J': (64, 124, 250), 'L': (255, 138, 46)}
x0, x1, base, spring = 232, 792, 960, 400
cx, w = 512, 280
def arch(grow):
    h = 340 + grow; ww = w + grow; r = (ww * ww + h * h) / (2 * ww); pts = []
    for i in range(41):
        y = h * i / 40; pts.append((cx - ww + (r - math.sqrt(max(0, r * r - y * y))), spring - y))
    return [(cx - ww, base + grow * .55)] + pts + [(2 * cx - x, y) for x, y in reversed(pts)] + [(cx + ww, base + grow * .55)]
im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
d.polygon(arch(74), fill=(98, 88, 92, 255)); d.polygon(arch(48), fill=(142, 128, 130, 255)); d.polygon(arch(18), fill=(16, 14, 20, 255))
mask = Image.new('L', (S, S), 0); ImageDraw.Draw(mask).polygon(arch(0), fill=255)
g = Image.new('RGBA', (S, S), (16, 14, 20, 255)); p = ImageDraw.Draw(g)
sun = (cx, spring - 40)
sky = [(236, 128, 116), (240, 156, 128), (214, 120, 150), (150, 116, 178), (106, 116, 190), (128, 118, 186), (188, 118, 160), (240, 140, 124)]
for i in range(8):
    a0, a1 = math.pi + math.pi * i / 8, math.pi + math.pi * (i + 1) / 8
    p.polygon([sun, (sun[0] + 700 * math.cos(a0), sun[1] + 700 * math.sin(a0)), (sun[0] + 700 * math.cos(a1), sun[1] + 700 * math.sin(a1))], fill=sky[i])
for i in range(9):
    a = math.pi + math.pi * i / 8
    p.line([sun, (sun[0] + 700 * math.cos(a), sun[1] + 700 * math.sin(a))], fill=(16, 14, 20), width=20)
p.ellipse([sun[0] - 118, sun[1] - 118, sun[0] + 118, sun[1] + 118], fill=(16, 14, 20)); p.ellipse([sun[0] - 98, sun[1] - 98, sun[0] + 98, sun[1] + 98], fill=(255, 226, 170))
p.rectangle([0, spring - 10, S, S], fill=(16, 14, 20))
grid = ['TTTI', '.TOO'.replace('.', 'S'), 'SSOO', 'SZZJ'][0:4]
cell = 140
for r, row in enumerate(grid):
    for c, k in enumerate(row):
        x, y = x0 + c * cell, spring + r * cell; same = lambda rr, cc: 0 <= rr < 4 and 0 <= cc < 4 and grid[rr][cc] == k
        l, t, rr_, b = x + (0 if same(r, c - 1) else 10), y + (0 if same(r - 1, c) else 10), x + cell - (0 if same(r, c + 1) else 10), y + cell - (0 if same(r + 1, c) else 10)
        p.rectangle([l, t, rr_, b], fill=C[k])
light = Image.new('RGBA', (S, S), (0, 0, 0, 0)); ImageDraw.Draw(light).ellipse([300, 120, 724, 700], fill=(255, 240, 210, 70))
g = Image.alpha_composite(g, light.filter(ImageFilter.GaussianBlur(120)))
im.paste(g, (0, 0), mask)
big = im.resize((256, 256), Image.LANCZOS); big.save('build/icon.png')
im.save('build/icon.ico', sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
