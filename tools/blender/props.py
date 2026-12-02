"""Props de entorno y edificios -> public/assets/models/*.glb

    blender -b -P tools/blender/props.py [-- salida_dir [nombre ...]]

Convención (el cliente, public/js/assets_world.js, depende de ella):
 - Ejes del juego: Y arriba. Centro del modelo en XZ=(0,0), base en y=0. Se escalan a la caja de colisión.
 - Dos materiales: 'tint' (el cliente lo multiplica por el color de la caja / hoja) y 'fix' (color fijo).
 - Longitud a lo largo de X para contenedor, coche, sandbag, barrier, muro, viga de grúa. La puerta / fachada principal
   de los edificios mira a -Z. Alturas de referencia (se estiran, deben coincidir con REF en assets_world.js):
   ver el diccionario REF al final.
"""
import os, sys, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from world_lib import *

_args = argv_after_dashes()
OUT = _args[0] if _args else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'assets', 'models')
ONLY = set(_args[1:])
os.makedirs(OUT, exist_ok=True)

T = 1   # material 'tint'
F = 0   # material 'fix'


def W(k=1.0):  # blanco (para tint)
    return hexc(0xffffff, k)


def quad(mb, a, b, c, d, col, mat=F):
    mb.poly([a, b, c, d], col, mat)


def face_quad(mb, ax, sgn, u, y, w, h, off, col, mat=F):
    """Quad vertical sobre una cara: ax='z' (normal ±z, u a lo largo de x) o 'x' (normal ±x, u a lo largo de z)."""
    if ax == 'z':
        p = [(u - w / 2, y - h / 2, off), (u + w / 2, y - h / 2, off), (u + w / 2, y + h / 2, off), (u - w / 2, y + h / 2, off)]
        if sgn < 0: p.reverse()
    else:
        p = [(off, y - h / 2, u + w / 2), (off, y - h / 2, u - w / 2), (off, y + h / 2, u - w / 2), (off, y + h / 2, u + w / 2)]
        if sgn < 0: p.reverse()
    mb.poly(p, col, mat)


def win(mb, ax, sgn, u, y, w, h, face, glass, frame=None, sill=True):
    off = face + sgn * 0.025
    face_quad(mb, ax, sgn, u, y, w, h, off, glass)
    if sill:
        if ax == 'z':
            mb.box((u, y - h / 2 - 0.05, face + sgn * 0.07), (w + 0.2, 0.08, 0.16), frame or hexc(0x6b6358))
        else:
            mb.box((face + sgn * 0.07, y - h / 2 - 0.05, u), (0.16, 0.08, w + 0.2), frame or hexc(0x6b6358))


def facade(mb, Wd, D, y0, floors, fh, ww, wh, glass_fn, frame=None, nx=None, nz=None, skip=None, sill=True):
    """Ventanas en las 4 caras. nx = ventanas en caras ±z (a lo largo de X), nz = en caras ±x."""
    nx = nx or max(1, int(Wd // 3.0)); nz = nz or max(1, int(D // 3.0))
    for fl in range(floors):
        y = y0 + fl * fh + fh * 0.55
        for sgn in (-1, 1):
            for i in range(nx):
                u = -Wd / 2 + (i + 0.5) * Wd / nx
                if skip and skip('z', sgn, i, fl): continue
                win(mb, 'z', sgn, u, y, ww, wh, sgn * D / 2, glass_fn('z', sgn, i, fl), frame, sill)
            for i in range(nz):
                u = -D / 2 + (i + 0.5) * D / nz
                if skip and skip('x', sgn, i, fl): continue
                win(mb, 'x', sgn, u, y, ww, wh, sgn * Wd / 2, glass_fn('x', sgn, i, fl), frame, sill)


def gable(mb, Wd, D, ye, rise, over, col, along='x', thick=0.18, mat=F, ridge_col=None):
    """Tejado a dos aguas. along='x': cumbrera paralela a X (pendientes hacia ±z)."""
    if along == 'x':
        d = D / 2 + over
        poly = [(-d, ye - thick), (d, ye - thick), (d, ye), (0, ye + rise), (-d, ye)]
        mb.extrude(poly, 'x', -Wd / 2 - over, Wd / 2 + over, col, mat)
    else:
        d = Wd / 2 + over
        poly = [(-d, ye - thick), (d, ye - thick), (d, ye), (0, ye + rise), (-d, ye)]
        mb.extrude(poly, 'z', -D / 2 - over, D / 2 + over, col, mat)


def door(mb, face_z, x, h, w, col, frame, sgn=-1):
    mb.box((x, 0.6 + h / 2, face_z + sgn * 0.04), (w, h, 0.1), col)
    mb.box((x - w / 2 - 0.07, 0.6 + h / 2, face_z + sgn * 0.06), (0.14, h + 0.1, 0.14), frame)
    mb.box((x + w / 2 + 0.07, 0.6 + h / 2, face_z + sgn * 0.06), (0.14, h + 0.1, 0.14), frame)
    mb.box((x, 0.6 + h + 0.07, face_z + sgn * 0.06), (w + 0.4, 0.14, 0.14), frame)
    mb.box((x, 0.4, face_z + sgn * 0.45), (w + 0.5, 0.2, 0.7), hexc(0x77746c))   # peldaño


REFS = {}


def finish(mb, name, root_name=None, ref=None, kind=None):
    """ref = (ancho_x, alto_y, fondo_z) del CUERPO que el cliente ajusta a la caja de colisión."""
    root = empty(root_name or name)
    mb.build(name + '_mesh', root)
    REFS[root_name or name] = {'ref': ref, 'kind': kind}
    return root


# ===================================================================== EDIFICIOS
def glass_dark(ax, sgn, i, fl):
    return hexc(0x2a3946 if (i + fl * 3) % 3 else 0x3c5262)


def glass_city(ax, sgn, i, fl):
    h = (i * 7 + fl * 13 + (1 if sgn > 0 else 0) * 5) % 9
    return hexc(0x37495a) if h < 4 else hexc(0x26323d) if h < 7 else hexc(0x5a7487) if h < 8 else hexc(0xd9c27a)


def b_house_stone(variant=0):
    Wd, D, H = (9.0, 8.0, 4.5) if variant == 0 else (10.0, 7.0, 5.5)
    mb = MB()
    ye = H - (1.25 if variant == 0 else 1.5)
    mb.box((0, 0.35, 0), (Wd + 0.2, 0.7, D + 0.2), W(0.7), mat=T)                         # zócalo
    mb.box((0, (ye + 0.7) / 2, 0), (Wd, ye - 0.7 + 0.0, D), W(1.0), mat=T, cb=lambda c: W(0.88 + 0.12 * ((c.y) / ye)))
    for k in (1.6, 2.6, 3.6)[:2 if variant == 0 else 3]:
        mb.box((0, k, 0), (Wd + 0.05, 0.07, D + 0.05), W(0.82), mat=T)
    for sx in (-1, 1):
        for sz in (-1, 1):
            for k in range(0, int(ye / 0.7)):
                mb.box((sx * Wd / 2, 0.35 + k * 0.7 + 0.35, sz * D / 2), (0.34 if k % 2 else 0.5, 0.36, 0.34 if k % 2 else 0.5), W(1.0 if k % 2 else 0.9), mat=T)
    rc = 0x7a4a3a if variant == 0 else 0x4f5358
    gable(mb, Wd, D, ye, H - ye, 0.45, hexc(rc), 'x' if variant == 0 else 'z')
    # cumbrera
    if variant == 0: mb.box((0, H + 0.02, 0), (Wd + 0.9, 0.12, 0.2), hexc(rc, 0.7))
    else: mb.box((0, H + 0.02, 0), (0.2, 0.12, D + 0.9), hexc(rc, 0.7))
    # chimenea
    cx = Wd * 0.28 if variant == 0 else -Wd * 0.3
    mb.box((cx, H + 0.2, 0.2), (0.7, 1.6, 0.7), W(0.55), mat=T)
    mb.box((cx, H + 1.05, 0.2), (0.9, 0.15, 0.9), hexc(0x55524c))
    facade(mb, Wd, D, 0.6, 1 if variant == 0 else 2, 2.0 if variant == 0 else 2.2, 0.8, 1.05, glass_dark, hexc(0x5a4636),
           nx=2 if variant == 0 else 3, nz=1 if variant == 0 else 2, skip=lambda ax, s, i, f: (ax == 'z' and s < 0 and f == 0 and i == (0 if variant else 99)) or False)
    door(mb, -D / 2, 0.8 if variant == 0 else 0.0, 2.1, 1.1, hexc(0x4a3524), hexc(0x6b6358))
    if variant == 1:   # porche con dos postes
        mb.box((0, 2.9, -D / 2 - 0.9), (2.6, 0.14, 1.8), hexc(rc))
        for sx in (-1, 1): mb.box((sx * 1.2, 1.6, -D / 2 - 1.7), (0.16, 2.2, 0.16), hexc(0x5a4636))
    mb.darken_ground(0.0, 1.2, 0.7)
    return finish(mb, 'house_stone' if variant == 0 else 'house_stone2', 'building_house_stone' if variant == 0 else 'building_house_stone2', (Wd, H, D), 'bld')


def b_mid_stone():
    Wd, D, H = 9.5, 9.0, 8.5
    mb = MB()
    ye = H - 1.7
    mb.box((0, 0.4, 0), (Wd + 0.3, 0.8, D + 0.3), W(0.68), mat=T)
    mb.box((0, (ye + 0.8) / 2, 0), (Wd, ye - 0.8, D), W(1.0), mat=T, cb=lambda c: W(0.86 + 0.14 * (c.y / ye)))
    for k in (3.2, 5.8):
        mb.box((0, k, 0), (Wd + 0.16, 0.18, D + 0.16), W(0.8), mat=T)
    for sx in (-1, 1):
        for sz in (-1, 1):
            for k in range(0, int(ye / 0.8)):
                mb.box((sx * Wd / 2, 0.4 + k * 0.8 + 0.4, sz * D / 2), (0.46 if k % 2 else 0.66, 0.4, 0.46 if k % 2 else 0.66), W(1.0 if k % 2 else 0.88), mat=T)
    gable(mb, Wd, D, ye, 1.7, 0.5, hexc(0x874b3b), 'z')
    mb.box((0, H + 0.02, 0), (0.22, 0.14, D + 1.0), hexc(0x874b3b, 0.7))
    for sx in (-1, 1): mb.box((sx * 2.6, H - 0.2, 0.3), (0.65, 1.6, 0.65), W(0.55), mat=T)
    facade(mb, Wd, D, 0.8, 2, 3.0, 0.9, 1.3, glass_dark, hexc(0x5a4636), nx=3, nz=3,
           skip=lambda ax, s, i, f: ax == 'z' and s < 0 and f == 0 and i == 1)
    door(mb, -D / 2, 0.0, 2.4, 1.4, hexc(0x4a3524), hexc(0x6b6358))
    mb.box((0, 3.1, -D / 2 - 0.9), (3.2, 0.14, 1.8), hexc(0x4f3a2c))
    for sx in (-1, 1): mb.box((sx * 1.4, 1.7, -D / 2 - 1.7), (0.18, 2.4, 0.18), hexc(0x5a4636))
    mb.darken_ground(0.0, 1.4, 0.7)
    return finish(mb, 'mid_stone', 'building_mid_stone', (Wd, H, D), 'bld')


def b_adobe(variant=0):
    Wd, D, H = (8.0, 8.0, 4.0) if variant == 0 else (9.0, 8.0, 8.0)
    mb = MB()
    mud = lambda c: W(0.9 + 0.1 * math.sin(c.x * 1.7 + c.z * 1.3))
    mb.box((0, H / 2, 0), (Wd, H, D), W(1.0), mat=T, bevel=0.22, cb=mud)
    mb.box((0, H - 0.05, 0), (Wd + 0.3, 0.25, D + 0.3), W(0.85), mat=T, bevel=0.08)       # cornisa
    mb.box((0, H + 0.12, 0), (Wd - 0.8, 0.2, D - 0.8), W(0.78), mat=T)                     # azotea hundida
    # vigas (maderos que asoman)
    wood = hexc(0x5e3f26)
    for i in range(6):
        u = -Wd / 2 + (i + 0.5) * Wd / 6
        mb.cyl((u, H - 0.5, -D / 2 - 0.2), 0.07, 0.45, wood, axis='z', seg=5)
        mb.cyl((u, H - 0.5, D / 2 + 0.2), 0.07, 0.45, wood, axis='z', seg=5)
    for i in range(5):
        u = -D / 2 + (i + 0.5) * D / 5
        mb.cyl((-Wd / 2 - 0.2, H - 0.5, u), 0.07, 0.45, wood, axis='x', seg=5)
        mb.cyl((Wd / 2 + 0.2, H - 0.5, u), 0.07, 0.45, wood, axis='x', seg=5)
    # puerta arqueada
    mb.box((0.0, 0.6 + 0.95, -D / 2 - 0.03), (1.3, 1.9, 0.08), hexc(0x3d2a1b))
    mb.cyl((0.0, 0.6 + 1.9, -D / 2 - 0.03), 0.65, 0.08, hexc(0x3d2a1b), axis='z', seg=8)
    mb.box((-0.77, 0.6 + 1.0, -D / 2 - 0.06), (0.14, 2.0, 0.1), W(0.7), mat=T)
    mb.box((0.77, 0.6 + 1.0, -D / 2 - 0.06), (0.14, 2.0, 0.1), W(0.7), mat=T)
    # ventanas pequeñas con marco
    fl = 1 if variant == 0 else 2
    for f in range(fl):
        y = 0.6 + 1.7 + f * 3.2
        for sgn in (-1, 1):
            for u in (-Wd * 0.3, Wd * 0.3):
                if sgn < 0 and f == 0 and abs(u) < 0.1: continue
                win(mb, 'z', sgn, u, y, 0.6, 0.8, sgn * D / 2, hexc(0x1a1612), wood)
            win(mb, 'x', sgn, 0.0, y, 0.6, 0.8, sgn * Wd / 2, hexc(0x1a1612), wood)
    # toldo de tela a rayas sobre la puerta
    for k in range(6):
        mb.box((-1.25 + k * 0.5, 2.85, -D / 2 - 0.65), (0.5, 0.06, 1.3), hexc(0xb8442e if k % 2 else 0xe6d7ae), rot=(0.25, 0, 0))
    for sx in (-1, 1): mb.cyl((sx * 1.45, 1.8, -D / 2 - 1.2), 0.05, 2.4, wood, axis='y', seg=5)
    if variant == 0:
        mb.box((-Wd * 0.25, H + 0.6, D * 0.2), (1.6, 1.0, 1.6), W(0.95), mat=T, bevel=0.1)   # caseta de la azotea
        mb.sphere((Wd * 0.25, H + 0.2, -D * 0.2), 0.9, hexc(0xd8c8a4), seg=8, rings=4, scale=(1, 0.8, 1))
    else:
        # torreta en una esquina con cúpula
        mb.cyl((Wd / 2 - 1.4, (H + 1.6) / 2, D / 2 - 1.4), 1.2, H + 1.6, W(0.97), axis='y', seg=8, mat=T, cb=mud)
        mb.sphere((Wd / 2 - 1.4, H + 1.6, D / 2 - 1.4), 1.3, hexc(0x4f8f8c), seg=8, rings=4, scale=(1, 1.0, 1))
        mb.cyl((Wd / 2 - 1.4, H + 3.1, D / 2 - 1.4), 0.04, 0.8, hexc(0x2e2e2e), axis='y', seg=4)
        mb.box((-Wd * 0.2, H + 0.6, -D * 0.15), (2.2, 1.0, 1.8), W(0.95), mat=T, bevel=0.1)
        mb.box((0, 3.6, -D / 2 - 0.5), (Wd * 0.8, 0.14, 1.0), W(0.85), mat=T)                 # balcón corrido
        for i in range(8): mb.box((-Wd * 0.4 + i * (Wd * 0.8 / 7), 3.95, -D / 2 - 0.95), (0.08, 0.7, 0.08), wood)
    mb.darken_ground(0.0, 1.5, 0.72)
    return finish(mb, 'adobe_%s' % 'ab'[variant], 'building_adobe_%s' % 'ab'[variant], (Wd, H, D), 'bld')


def snow_roof(mb, Wd, D, ye, rise, over, along):
    """Capa de nieve sobre un tejado a dos aguas (ligeramente mayor)."""
    gable(mb, Wd - 0.1, D - 0.1, ye + 0.16, rise - 0.02, over + 0.12, hexc(0xf4f8fb), along, thick=0.3)


def b_cabin(variant=0):
    Wd, D, H = (8.0, 7.0, 4.5) if variant == 0 else (11.0, 8.0, 7.5)
    mb = MB()
    ye = H - (1.5 if variant == 0 else 2.4)
    wood = hexc(0x6a4a30)
    mb.box((0, 0.4, 0), (Wd + 0.3, 0.8, D + 0.3), hexc(0x5d5a55))                            # zócalo de piedra
    mb.box((0, (ye + 0.8) / 2, 0), (Wd, ye - 0.8, D), W(1.0), mat=T, cb=lambda c: W(0.82 + 0.18 * (c.y / ye)))
    n = int((ye - 0.8) / 0.38)
    for k in range(n):                                                                         # troncos horizontales
        y = 0.95 + k * 0.38
        sh = W(0.9 if k % 2 else 0.78)
        mb.box((0, y, -D / 2 - 0.02), (Wd + 0.5, 0.2, 0.18), sh, mat=T, bevel=0.04)
        mb.box((0, y, D / 2 + 0.02), (Wd + 0.5, 0.2, 0.18), sh, mat=T, bevel=0.04)
        mb.box((-Wd / 2 - 0.02, y + 0.19, 0), (0.18, 0.2, D + 0.5), sh, mat=T, bevel=0.04)
        mb.box((Wd / 2 + 0.02, y + 0.19, 0), (0.18, 0.2, D + 0.5), sh, mat=T, bevel=0.04)
    along = 'x' if variant == 0 else 'z'
    gable(mb, Wd, D, ye, H - ye, 0.6, hexc(0x3d2f25), along)
    snow_roof(mb, Wd, D, ye, H - ye, 0.6, along)
    # chimenea de piedra con capucha de nieve
    cx = Wd * 0.3 if variant == 0 else -Wd * 0.32
    mb.box((cx, H - 0.3, 0.1), (0.9, 2.4, 0.9), hexc(0x77736c))
    mb.box((cx, H + 0.95, 0.1), (1.1, 0.25, 1.1), hexc(0xf4f8fb))
    # ventanas con luz cálida
    glow = lambda ax, s, i, f: hexc(0xf0c46a) if (i + f + (1 if s > 0 else 0)) % 2 == 0 else hexc(0x2a3a48)
    facade(mb, Wd, D, 0.8, 1 if variant == 0 else 2, 2.1, 0.9, 1.0, glow, hexc(0x3d2f25), nx=2 if variant == 0 else 3, nz=1 if variant == 0 else 2,
           skip=lambda ax, s, i, f: ax == 'z' and s < 0 and f == 0 and i == (99 if variant == 0 else 1))
    door(mb, -D / 2, 0.0 if variant else 0.3, 2.1, 1.1, hexc(0x3a2a1c), hexc(0x3d2f25))
    # porche con tejadillo nevado + leña apilada
    mb.box((0, 3.0, -D / 2 - 1.0), (3.0, 0.16, 2.0), hexc(0x3d2f25), rot=(0.12, 0, 0))
    mb.box((0, 3.15, -D / 2 - 1.0), (3.1, 0.12, 2.1), hexc(0xf4f8fb), rot=(0.12, 0, 0))
    for sx in (-1, 1): mb.box((sx * 1.3, 1.7, -D / 2 - 1.8), (0.18, 2.2, 0.18), wood)
    for r in range(3):
        for c in range(4 - r):
            mb.cyl((Wd / 2 + 0.35 - 0.0, 0.9 + r * 0.26, -D * 0.25 + c * 0.3 + r * 0.15), 0.13, 1.0, hexc(0x8a6240 if (r + c) % 2 else 0x6e4d30), axis='x', seg=5)
    if variant == 1:
        mb.box((0, ye + 0.9, -D / 2 + 0.05), (2.4, 1.6, 0.6), W(0.95), mat=T)               # buhardilla
        gable(mb, 2.4, 1.6, ye + 1.7, 0.8, 0.25, hexc(0x3d2f25), 'z', thick=0.15)
        win(mb, 'z', -1, 0, ye + 0.9, 0.8, 0.9, -D / 2 - 0.25, hexc(0xf0c46a), hexc(0x3d2f25))
        mb.box((0, 3.4, D / 2 + 0.7), (Wd * 0.7, 0.14, 1.4), wood)                           # balcón trasero
    mb.darken_ground(0.0, 1.3, 0.75)
    return finish(mb, 'cabin_%s' % 'ab'[variant], 'building_cabin_%s' % 'ab'[variant], (Wd, H, D), 'bld')


def b_bunker():
    Wd, D, H = 10.0, 6.0, 3.8
    mb = MB()
    mb.box((0, H / 2, 0), (Wd, H, D), W(1.0), mat=T, bevel=0.12, cb=lambda c: W(0.86 + 0.14 * (c.y / H)))
    mb.box((0, H + 0.05, 0), (Wd + 0.3, 0.3, D + 0.3), W(0.72), mat=T)
    mb.box((0, 0.3, 0), (Wd + 0.3, 0.6, D + 0.3), W(0.6), mat=T)
    hz = [hexc(0xe0b020), hexc(0x222222)]
    for k in range(10):
        mb.box((-Wd / 2 + 0.5 + k, 0.31, -D / 2 - 0.18), (0.5, 0.6, 0.05), hz[k % 2])
    # puerta blindada
    mb.box((0, 0.6 + 1.1, -D / 2 - 0.05), (1.5, 2.2, 0.1), hexc(0x4a5560))
    mb.box((0, 0.6 + 2.35, -D / 2 - 0.05), (2.0, 0.3, 0.14), hexc(0x30363c))
    for sx in (-1, 1): mb.box((sx * 0.95, 1.8, -D / 2 - 0.05), (0.2, 2.5, 0.14), hexc(0x30363c))
    # ventanas estrechas (troneras)
    for u in (-3.3, -2.0, 2.0, 3.3):
        face_quad(mb, 'z', -1, u, 2.4, 0.9, 0.45, -D / 2 - 0.03, hexc(0x14181c))
    for u in (-3.3, 3.3): face_quad(mb, 'z', 1, u, 2.4, 0.9, 0.45, D / 2 + 0.03, hexc(0x14181c))
    # azotea: antena, generador y parapeto
    mb.cyl((Wd / 2 - 1.0, H + 2.0, 0.0), 0.04, 3.4, hexc(0x2c2f33), axis='y', seg=4)
    mb.box((-Wd / 2 + 1.5, H + 0.7, 0), (1.6, 0.8, 1.2), hexc(0x4f5a43))
    mb.cyl((0.5, H + 0.5, 1.0), 0.35, 0.8, hexc(0x6a4f3a), axis='y', seg=8)
    mb.darken_ground(0.0, 1.2, 0.75)
    return finish(mb, 'bunker', 'building_bunker', (Wd, H, D), 'bld')


def b_apt(kind):
    # kind: 'low' (H7), 'mid' (H12.5), 'tower_a' (H27), 'tower_b' (H27)
    Wd, D = 10.0, 10.0
    H = {'low': 7.0, 'mid': 12.5, 'tower_a': 27.0, 'tower_b': 27.0}[kind]
    mb = MB()
    fh = 3.1
    floors = int((H - 1.2) // fh)
    top = H
    mb.box((0, top / 2, 0), (Wd, top, D), W(1.0), mat=T, cb=lambda c: W(0.84 + 0.16 * min(1, c.y / top)))
    mb.box((0, 0.35, 0), (Wd + 0.2, 0.7, D + 0.2), W(0.55), mat=T)
    mb.box((0, top + 0.18, 0), (Wd + 0.35, 0.36, D + 0.35), W(0.7), mat=T)             # cornisa/parapeto
    # pilastras en las esquinas
    for sx in (-1, 1):
        for sz in (-1, 1):
            mb.box((sx * (Wd / 2 + 0.05), top / 2, sz * (D / 2 + 0.05)), (0.45, top, 0.45), W(0.78), mat=T)
    ww, wh = (1.0, 1.5) if kind != 'tower_b' else (1.5, 1.7)
    nx = 3 if kind != 'tower_b' else 4
    # tiendas de planta baja
    awn = [0xb8442e, 0x2f6aa5, 0xd4a82b, 0x3e8a5a]
    for i in range(3):
        u = -Wd / 2 + (i + 0.5) * Wd / 3
        if i == 1:
            door(mb, -D / 2, u, 2.3, 1.4, hexc(0x2a3138), hexc(0x4a4f55))
        else:
            face_quad(mb, 'z', -1, u, 2.0, 2.4, 1.8, -D / 2 - 0.03, hexc(0x3c5a70))
            for k in range(4):
                mb.box((u - 1.05 + k * 0.7, 3.05, -D / 2 - 0.5), (0.7, 0.06, 1.0), hexc(awn[(i * 2 + k % 2) % 4] if k % 2 == 0 else 0xe9e3d3), rot=(0.35, 0, 0))
    fcol = hexc(0x6a6f75)
    if kind == 'tower_a':
        # bandas de cristal continuas
        for fl in range(floors):
            y = 1.2 + fl * fh + fh * 0.55
            for sgn in (-1, 1):
                for i in range(nx):
                    u = -Wd / 2 + (i + 0.5) * Wd / nx
                    if fl == 0 and sgn < 0: continue
                    face_quad(mb, 'z', sgn, u, y, ww * 1.5, wh, sgn * (D / 2 + 0.03), glass_city('z', sgn, i, fl))
                    face_quad(mb, 'x', sgn, u, y, ww * 1.5, wh, sgn * (Wd / 2 + 0.03), glass_city('x', sgn, i, fl))
    else:
        skip = lambda ax, s, i, f: (f == 0 and ax == 'z' and s < 0)
        facade(mb, Wd, D, 1.2 if kind != 'low' else 3.6, floors if kind != 'low' else 1, fh, ww, wh, glass_city, fcol, nx=nx, nz=nx, skip=skip)
        if kind == 'low':
            pass
        for fl in range(1 if kind == 'low' else 1, floors):                                  # balcones
            if kind == 'mid' and fl % 2 == 1:
                y = 1.2 + fl * fh
                mb.box((0, y, -D / 2 - 0.5), (Wd * 0.6, 0.12, 1.0), W(0.75), mat=T)
                mb.box((0, y + 0.5, -D / 2 - 1.0), (Wd * 0.6, 0.9, 0.05), hexc(0x4a4f55))
    # remate de la azotea
    if kind == 'low':
        mb.box((-2.0, top + 0.8, 1.0), (2.2, 1.0, 1.6), hexc(0x777a7d))
        mb.box((2.5, top + 0.6, -2.0), (1.5, 0.8, 1.5), hexc(0x62686d))
        mb.cyl((2.5, top + 1.25, -2.0), 0.5, 0.2, hexc(0x2a2d30), axis='y', seg=8)
    elif kind == 'mid':
        mb.box((-2.5, top + 0.9, 2.0), (2.6, 1.3, 2.6), W(0.8), mat=T)
        mb.cyl((2.5, top + 1.6, -2.5), 1.0, 1.6, hexc(0x7a5a3e), axis='y', seg=8)
        mb.cyl((2.5, top + 2.55, -2.5), 1.1, 0.14, hexc(0x4a3828), axis='y', seg=8)
        mb.box((3.0, top + 0.6, 2.5), (1.8, 0.7, 1.4), hexc(0x777a7d))
    elif kind == 'tower_a':
        mb.box((0, top + 0.8, 0), (Wd * 0.5, 1.2, D * 0.5), W(0.75), mat=T)
        mb.cyl((0, top + 3.6, 0), 0.08, 5.6, hexc(0xcfd3d6), axis='y', seg=5, r2=0.03)
        for k in range(3): mb.cyl((0, top + 1.8 + k * 1.3, 0), 0.4, 0.08, hexc(0xc0392b if k == 2 else 0xcfd3d6), axis='y', seg=6)
        mb.box((3.0, top + 0.7, -3), (2.0, 0.9, 1.8), hexc(0x777a7d))
    else:  # tower_b: aletas verticales y helipuerto
        for sgn in (-1, 1):
            for i in range(5):
                u = -Wd / 2 + (i + 0.5) * Wd / 5
                mb.box((u, top / 2 + 0.6, sgn * (D / 2 + 0.12)), (0.14, top - 1.2, 0.3), W(0.72), mat=T)
                mb.box((sgn * (Wd / 2 + 0.12), top / 2 + 0.6, u), (0.3, top - 1.2, 0.14), W(0.72), mat=T)
        mb.cyl((0, top + 0.5, 0), 3.6, 0.3, hexc(0x5a5f63), axis='y', seg=14)
        mb.cyl((0, top + 0.68, 0), 2.7, 0.06, hexc(0xe8e8e8), axis='y', seg=14)
        mb.box((0, top + 0.72, 0), (0.3, 0.05, 2.2), hexc(0xd8d8d8)); mb.box((-0.9, top + 0.72, 0), (0.3, 0.05, 2.0), hexc(0xd8d8d8)); mb.box((0.9, top + 0.72, 0), (0.3, 0.05, 2.0), hexc(0xd8d8d8))
        mb.cyl((Wd / 2 - 0.8, top + 2.5, D / 2 - 0.8), 0.07, 4.5, hexc(0xcfd3d6), axis='y', seg=4, r2=0.03)
    mb.darken_ground(0.0, 2.0, 0.7)
    nm = {'low': 'apt_low', 'mid': 'apt_mid', 'tower_a': 'tower_a', 'tower_b': 'tower_b'}[kind]
    return finish(mb, nm, 'building_' + nm, (Wd, H, D), 'bld')


def b_hangar(variant=0, Wd=16.0, D=12.0, H=8.6, tag='hangar'):
    mb = MB()
    seg = 0.5
    wallH = 6.4 if variant == 0 else H - 0.5
    tint_body = lambda c: W(0.9 + 0.1 * (c.y / H))
    if variant == 0:   # paredes + techo abovedado (largo a lo largo de X)
        mb.box((0, wallH / 2, 0), (Wd, wallH, D), W(1.0), mat=T, cb=tint_body)
        n = 8
        rings = []
        for k in range(n + 1):
            a = math.pi * k / n
            rings.append(None)
        prof = []
        for k in range(0, 9):
            a = math.pi * k / 8
            prof.append((D / 2 + 0.5 - (D + 1.0) * k / 8, wallH + 0.0 + math.sin(a) * (H - wallH)))
        under = [(p[0], p[1] - 0.2) for p in prof]
        mb.band(prof + [prof[-1]] * 0, under, 'x', -Wd / 2 - 0.4, Wd / 2 + 0.4, W(0.8), mat=T)
        mb.box((0, wallH + 0.0, 0), (Wd, 0.05, D), W(0.8), mat=T)
    else:
        mb.box((0, wallH / 2, 0), (Wd, wallH, D), W(1.0), mat=T, cb=tint_body)
        mb.box((0, H - 0.2, 0), (Wd + 0.6, 0.4, D + 0.6), W(0.78), mat=T)
        for i in range(5): mb.box((-Wd / 2 + 1.5 + i * 3.2, H + 0.25, 0), (0.7, 0.5, 0.7), hexc(0x6a6f72))     # ventilaciones
    # nervios (costillas verticales)
    nr = 7
    for i in range(nr + 1):
        u = -Wd / 2 + i * Wd / nr
        for sgn in (-1, 1):
            mb.box((u, wallH / 2 + 0.1, sgn * (D / 2 + 0.05)), (0.22, wallH - 0.2, 0.2), W(0.74), mat=T)
    for i in range(5):
        u = -D / 2 + (i + 0.5) * D / 5
        for sgn in (-1, 1): mb.box((sgn * (Wd / 2 + 0.05), wallH / 2 + 0.1, u), (0.2, wallH - 0.2, 0.22), W(0.74), mat=T)
    mb.box((0, 0.3, 0), (Wd + 0.3, 0.6, D + 0.3), W(0.58), mat=T)
    mb.box((0, wallH - 0.05, 0), (Wd + 0.2, 0.16, D + 0.2), W(0.72), mat=T)
    # puerta grande (cara -Z)
    dw, dh = 7.5, 5.0
    mb.box((0, 0.6 + dh / 2, -D / 2 - 0.05), (dw, dh, 0.14), hexc(0x4a5156))
    for i in range(8): mb.box((-dw / 2 + (i + 0.5) * dw / 8, 0.6 + dh / 2, -D / 2 - 0.14), (0.06, dh, 0.06), hexc(0x30363a))
    mb.box((0, 0.6 + dh + 0.12, -D / 2 - 0.08), (dw + 0.6, 0.25, 0.22), hexc(0x30363a))
    for sx in (-1, 1): mb.box((sx * (dw / 2 + 0.15), 0.6 + dh / 2, -D / 2 - 0.08), (0.3, dh + 0.1, 0.22), hexc(0x30363a))
    hz = [hexc(0xe0b020), hexc(0x222222)]
    for k in range(10): mb.box((-dw / 2 - 0.9 + k * (dw + 1.8) / 9, 0.45, -D / 2 - 0.17), (0.5, 0.35, 0.04), hz[k % 2])
    # puerta pequeña + ventanas altas
    door(mb, -D / 2, Wd / 2 - 1.8, 2.1, 1.1, hexc(0x3a3f44), hexc(0x30363a))
    for i in range(6):
        u = -Wd / 2 + (i + 0.5) * Wd / 6
        for sgn in (-1, 1):
            if variant == 0 and True: face_quad(mb, 'z', sgn, u, wallH - 1.3, 1.5, 0.7, sgn * (D / 2 + 0.03), hexc(0x3a4e5e))
    for sgn in (-1, 1):
        for i in range(3):
            face_quad(mb, 'x', sgn, -D / 2 + (i + 0.5) * D / 3, wallH - 1.3, 1.5, 0.7, sgn * (Wd / 2 + 0.03), hexc(0x3a4e5e))
    mb.darken_ground(0.0, 1.6, 0.72)
    return finish(mb, '%s_%s' % (tag, 'ab'[variant]), 'building_%s_%s' % (tag, 'ab'[variant]), (Wd, H, D), 'bld')


# ===================================================================== NATURALEZA
def foliage_layers(mb, seg, layers, h0, h1, r0, r1, wob, seed, snow=False):
    rnd = random.Random(seed)
    n = layers
    for i in range(n):
        t = i / max(1, n - 1)
        y0 = h0 + (h1 - h0) * t * 0.82
        rad = r0 + (r1 - r0) * t
        hh = (h1 - h0) * (0.4 if i < n - 1 else 0.5)
        rot_y = rnd.random() * 1.0
        rr = rad * (1.0 + (rnd.random() - 0.5) * wob)
        shade = 0.82 + 0.18 * t + (rnd.random() - 0.5) * 0.08
        # cono de follaje (tint) con base ligeramente caída
        mb.cyl((0, y0 + hh / 2, 0), rr, hh, W(shade), axis='y', seg=seg, r2=0.02, mat=T, rot=(0, rot_y, 0))
        mb.cyl((0, y0 + 0.02, 0), rr * 0.97, 0.05, W(shade * 0.62), axis='y', seg=seg, mat=T, rot=(0, rot_y, 0), cap=True) if False else None
        if snow:
            mb.cyl((0, y0 + hh * 0.5 + 0.05, 0), rr * 0.62 * 1.02, hh * 0.52, hexc(0xf6fafc), axis='y', seg=seg, r2=0.015, rot=(0, rot_y, 0))
            mb.cyl((0, y0 + hh * 0.2, 0), rr * 0.9, hh * 0.18, hexc(0xe9f0f4), axis='y', seg=seg, r2=rr * 0.7, rot=(0, rot_y, 0))


def t_pine(variant=0, snow=False):
    mb = MB()
    H = 10.0
    mb.cyl((0, 1.1, 0), 0.22, 2.2, hexc(0x5a4330), axis='y', seg=6, r2=0.16)
    mb.cyl((0, 0.1, 0), 0.34, 0.3, hexc(0x4d3a2a), axis='y', seg=6, r2=0.22)
    if variant == 0:
        foliage_layers(mb, 8, 5, 2.0, 9.3, 2.5, 0.9, 0.25, 11, snow)
    else:
        foliage_layers(mb, 7, 4, 1.6, 8.6, 3.0, 1.1, 0.3, 23, snow)
    mb.cyl((0, 9.9, 0), 0.05, 0.4, hexc(0x5a4330), axis='y', seg=4, r2=0.01) if variant == 0 else None
    nm = 'tree_pine' if not snow else 'tree_pine_snow'
    nm += '' if variant == 0 else '_b'
    return finish(mb, nm, nm, None, 'tree')


def t_oak(variant=0):
    mb = MB()
    mb.cyl((0, 1.6, 0), 0.3, 3.2, hexc(0x5a4330), axis='y', seg=6, r2=0.2)
    mb.cyl((0.3, 3.0, 0.1), 0.1, 1.6, hexc(0x5a4330), axis='y', seg=5, r2=0.07, rot=(0, 0, -0.7))
    mb.cyl((-0.3, 3.2, -0.1), 0.1, 1.4, hexc(0x5a4330), axis='y', seg=5, r2=0.07, rot=(0, 0, 0.7))
    rnd = random.Random(7 + variant)
    blobs = [(0, 5.6, 0, 2.6), (1.5, 4.6, 0.6, 1.8), (-1.5, 4.8, -0.5, 1.9), (0.3, 4.4, -1.5, 1.7), (-0.4, 7.0, 0.3, 1.6)]
    for i, (x, y, z, r) in enumerate(blobs):
        mb.ico((x, y, z), r, W(0.78 + 0.22 * (y / 7.0) + (rnd.random() - 0.5) * 0.06), subdiv=1, scale=(1, 1, 0.85), noise=0.12, seed=i + variant * 5, mat=T)
    return finish(mb, 'tree_oak' if variant == 0 else 'tree_oak_b', 'tree_oak' if variant == 0 else 'tree_oak_b', None, 'tree')


def t_scrub():
    mb = MB()
    mb.cyl((0, 0.7, 0), 0.12, 1.4, hexc(0x6b5233), axis='y', seg=5, r2=0.08)
    mb.cyl((0.35, 1.0, 0), 0.07, 1.3, hexc(0x6b5233), axis='y', seg=4, r2=0.05, rot=(0, 0, -0.7))
    mb.cyl((-0.35, 0.9, 0.1), 0.07, 1.2, hexc(0x6b5233), axis='y', seg=4, r2=0.05, rot=(0, 0, 0.7))
    blobs = [(0, 1.55, 0, 0.9), (0.85, 1.25, 0.2, 0.6), (-0.8, 1.2, -0.2, 0.62), (0.1, 1.2, 0.85, 0.55), (0.2, 1.8, -0.5, 0.5)]
    for i, (x, y, z, r) in enumerate(blobs):
        mb.ico((x, y, z), r, W(0.75 + 0.25 * (y / 1.9)), subdiv=1, scale=(1.1, 0.85, 1.0), noise=0.18, seed=i + 3, mat=T)
    return finish(mb, 'tree_scrub', 'tree_scrub', None, 'tree')


def t_palm():
    mb = MB()
    pts = [(0, 0), (0.06, 1.0), (0.2, 2.0), (0.35, 3.0), (0.42, 4.0)]
    for i in range(len(pts) - 1):
        (x0, y0), (x1, y1) = pts[i], pts[i + 1]
        r0 = 0.22 - i * 0.025
        mb.cyl(((x0 + x1) / 2, (y0 + y1) / 2, 0), r0, 1.08, hexc(0x8a6a44 if i % 2 else 0x7c5f3c), axis='y', seg=6, r2=r0 - 0.025, rot=(0, 0, -math.atan2(x1 - x0, y1 - y0)))
    top = (0.45, 4.1, 0)
    for k in range(8):
        a = k * math.pi / 4 + 0.2
        d = (math.cos(a), math.sin(a))
        L = 2.4
        droop = 0.9
        # fronda: dos segmentos aplanados
        for s in range(2):
            t0, t1 = s * 0.5, (s + 1) * 0.5
            p0 = (top[0] + d[0] * L * t0, top[1] + 0.5 * math.sin(math.pi * t0 * 0.9) - droop * t0 * t0 * 1.3, d[1] * L * t0)
            p1 = (top[0] + d[0] * L * t1, top[1] + 0.5 * math.sin(math.pi * t1 * 0.9) - droop * t1 * t1 * 1.3, d[1] * L * t1)
            hw = 0.28 * (1.0 - t0 * 0.7), 0.28 * (1.0 - t1 * 0.7)
            px = (-d[1], d[0])
            quad(mb, (p0[0] + px[0] * hw[0], p0[1], p0[2] + px[1] * hw[0]), (p1[0] + px[0] * hw[1], p1[1], p1[2] + px[1] * hw[1]),
                 (p1[0] - px[0] * hw[1], p1[1], p1[2] - px[1] * hw[1]), (p0[0] - px[0] * hw[0], p0[1], p0[2] - px[1] * hw[0]), W(0.8 + 0.2 * (k % 2)), T)
            quad(mb, (p0[0] - px[0] * hw[0], p0[1] - 0.01, p0[2] - px[1] * hw[0]), (p1[0] - px[0] * hw[1], p1[1] - 0.01, p1[2] - px[1] * hw[1]),
                 (p1[0] + px[0] * hw[1], p1[1] - 0.01, p1[2] + px[1] * hw[1]), (p0[0] + px[0] * hw[0], p0[1] - 0.01, p0[2] + px[1] * hw[0]), W(0.6), T)
    for i in range(3):
        mb.sphere((0.45 + (i - 1) * 0.12, 3.95, (i % 2) * 0.1 - 0.05), 0.12, hexc(0x5a3e22), seg=5, rings=3)
    return finish(mb, 'tree_palm', 'tree_palm', None, 'tree')


def rock(name, seed, sc, sub=1, noise=0.28, ref=(1, 1, 1)):
    mb = MB()
    mb.ico((0, 0.5, 0), 0.5, W(0.9), subdiv=sub, scale=sc, noise=noise, seed=seed, mat=T, cb=lambda c: W(0.62 + 0.45 * max(0.0, min(1.0, c.y))), flat_bottom=0.0)
    if name != 'rock_c':
        mb.ico((0.38, 0.22, 0.22), 0.28, W(0.8), subdiv=1, scale=(1, 1, 0.8), noise=0.3, seed=seed + 9, mat=T, flat_bottom=0.0)
    return finish(mb, name, name, None, 'rock')


# ===================================================================== PROPS ACERO / URBANOS
def p_container():
    L, Wd, H = 12.0, 2.6, 2.6
    mb = MB()
    n = 14
    amp = 0.055
    pts = []
    # contorno en planta (x, z): lado -z, extremo +x, lado +z, extremo -x
    for i in range(n * 2 + 1):
        x = -L / 2 + 0.2 + (L - 0.4) * i / (n * 2)
        pts.append((x, -Wd / 2 + (amp if i % 2 else 0.0)))
    pts.append((L / 2, -Wd / 2 + 0.05))
    pts.append((L / 2, Wd / 2 - 0.05))
    for i in range(n * 2, -1, -1):
        x = -L / 2 + 0.2 + (L - 0.4) * i / (n * 2)
        pts.append((x, Wd / 2 - (amp if i % 2 else 0.0)))
    pts.append((-L / 2, Wd / 2 - 0.05))
    pts.append((-L / 2, -Wd / 2 + 0.05))
    # el contorno debe ir en sentido antihorario visto desde +Y; recalc_face_normals corrige
    mb.extrude(pts, 'y', 0.18, H - 0.1, W(1.0), T, cb=lambda c: W(0.78 + 0.22 * (c.y / H)))
    dk = W(0.55)
    for sx in (-1, 1):
        for sz in (-1, 1):
            mb.box((sx * (L / 2 - 0.06), H / 2, sz * (Wd / 2 - 0.06)), (0.16, H, 0.16), dk, mat=T)
    for sz in (-1, 1):
        mb.box((0, 0.1, sz * (Wd / 2 - 0.1)), (L, 0.2, 0.2), dk, mat=T)
        mb.box((0, H - 0.05, sz * (Wd / 2 - 0.08)), (L, 0.14, 0.18), dk, mat=T)
    for sx in (-1, 1):
        mb.box((sx * (L / 2 - 0.07), H - 0.05, 0), (0.18, 0.14, Wd), dk, mat=T)
        mb.box((sx * (L / 2 - 0.07), 0.1, 0), (0.18, 0.2, Wd), dk, mat=T)
    mb.box((0, 0.1, 0), (L - 0.3, 0.2, Wd - 0.3), W(0.45), mat=T)
    # techo con nervios
    mb.box((0, H - 0.06, 0), (L - 0.4, 0.1, Wd - 0.3), W(0.92), mat=T)
    for i in range(7): mb.box((-L / 2 + 1.0 + i * 1.65, H, 0), (0.12, 0.06, Wd - 0.3), W(0.7), mat=T)
    # extremo con puertas (+x): barras de cierre + bisagras
    ex = L / 2 + 0.03
    mb.box((ex, H / 2, 0), (0.06, H - 0.4, 0.04), hexc(0x20242a))
    for sz in (-0.7, -0.3, 0.3, 0.7):
        mb.cyl((ex + 0.04, H / 2, sz), 0.028, H - 0.3, hexc(0x8d9399), axis='y', seg=5)
        mb.box((ex + 0.07, H * 0.5 + 0.1, sz), (0.06, 0.2, 0.09), hexc(0x2a2d31))
        mb.box((ex + 0.07, 0.3, sz), (0.06, 0.12, 0.08), hexc(0x8d9399))
    for sy in (0.3, H - 0.3):
        mb.box((ex + 0.03, sy, 0), (0.04, 0.08, Wd - 0.5), hexc(0x20242a))
    # placa de datos
    mb.box((-L / 2 + 1.2, H * 0.7, -Wd / 2 - 0.02), (0.6, 0.35, 0.02), hexc(0xe8e8e0))
    mb.box((-L / 2 + 1.2, H * 0.7, Wd / 2 + 0.02), (0.6, 0.35, 0.02), hexc(0xe8e8e0))
    mb.darken_ground(0.0, 0.8, 0.7)
    return finish(mb, 'container', 'container', (L, H, Wd), 'container')


def p_crate():
    mb = MB()
    mb.box((0, 0.5, 0), (1.0, 1.0, 1.0), W(1.0), mat=T, cb=lambda c: W(0.8 + 0.2 * c.y))
    fr = W(0.66)
    for sx in (-1, 1):
        for sz in (-1, 1):
            mb.box((sx * 0.46, 0.5, sz * 0.46), (0.1, 1.04, 0.1), fr, mat=T)
    for y in (0.06, 0.94):
        for sg in (-1, 1):
            mb.box((0, y, sg * 0.5), (1.02, 0.1, 0.06), fr, mat=T)
            mb.box((sg * 0.5, y, 0), (0.06, 0.1, 1.02), fr, mat=T)
    # tablones y diagonales en las cuatro caras
    for sg in (-1, 1):
        for k in (-0.22, 0.0, 0.22):
            mb.box((k, 0.5, sg * 0.512), (0.015, 0.8, 0.012), W(0.7), mat=T)
            mb.box((sg * 0.512, 0.5, k), (0.012, 0.8, 0.015), W(0.7), mat=T)
        mb.box((0, 0.5, sg * 0.515), (1.1, 0.08, 0.02), fr, mat=T, rot=(0, 0, 0.78))
        mb.box((sg * 0.515, 0.5, 0), (0.02, 0.08, 1.1), fr, mat=T, rot=(0.78, 0, 0))
    mb.box((0, 1.0, 0), (0.9, 0.02, 0.9), W(0.74), mat=T)
    return finish(mb, 'crate', 'crate', (1, 1, 1), 'crate')


def p_sandbag():
    L, H, D = 5.0, 1.15, 1.0
    mb = MB()
    rnd = random.Random(5)
    rows = [(0.0, 0.42, 5, D), (0.42, 0.40, 5, D * 0.92), (0.82, 0.33, 4, D * 0.8)]
    for ri, (y, h, nb, d) in enumerate(rows):
        off = 0.0 if ri % 2 == 0 else 0.5
        step = L / nb
        for i in range(nb + (1 if off else 0)):
            x = -L / 2 + step * (i + 0.5) + off * step - (0.0)
            if off and (i == nb): continue
            if x > L / 2 - step * 0.45: continue
            k = 0.82 + rnd.random() * 0.2
            mb.box((x, y + h / 2, (rnd.random() - 0.5) * 0.06), (step * 0.95, h, d * 0.97), W(k), mat=T, taper=(0.82, 0.8), rot=(0, (rnd.random() - 0.5) * 0.05, 0))
            mb.box((x, y + h * 0.98, 0), (step * 0.2, 0.03, d * 0.7), W(k * 0.7), mat=T)     # pliegue
    mb.darken_ground(0.0, 0.6, 0.78)
    return finish(mb, 'sandbag', 'sandbag', (L, 1.15, D), 'sand')


def p_barrier():
    mb = MB()
    prof = [(-0.3, 0.0), (0.3, 0.0), (0.22, 0.4), (0.12, 1.1), (-0.12, 1.1), (-0.22, 0.4)]
    mb.extrude(prof, 'x', -1.5, 1.5, W(1.0), T, cb=lambda c: W(0.84 + 0.16 * (c.y / 1.1)))
    mb.box((0, 0.55, -0.236), (3.0, 0.12, 0.02), hexc(0xd8b020)) if False else None
    for k in range(3):
        mb.box((-1.0 + k, 0.6, -0.2), (0.4, 0.2, 0.03), hexc(0xd8b020 if k % 2 == 0 else 0xe8e8e8), rot=(0.0, 0, 0))
    mb.box((-1.5, 0.4, 0), (0.06, 0.8, 0.5), W(0.7), mat=T)
    mb.box((1.5, 0.4, 0), (0.06, 0.8, 0.5), W(0.7), mat=T)
    mb.darken_ground(0.0, 0.5, 0.75)
    return finish(mb, 'barrier', 'barrier', (3.0, 1.1, 0.6), 'wall')


def p_wall(variant=0):
    L, H, T_ = 8.0, 2.5, 0.7
    mb = MB()
    rnd = random.Random(31 + variant)
    # perfil superior irregular (derrumbado)
    prof = [(-L / 2, 0.0), (L / 2, 0.0)]
    xs = [L / 2 - i * (L / 8) for i in range(0, 9)]
    for i, x in enumerate(xs):
        h = H * (0.78 + rnd.random() * 0.22) if 1 < i < 7 else H * (0.55 + rnd.random() * 0.2)
        if i == 0: h = H * 0.6
        if i == 8: h = H * 0.9
        prof.append((x, h))
        if i not in (0, 8) and i % 2 == 0: prof.append((x - L / 16, h * (0.8 + rnd.random() * 0.15)))
    mb.extrude(prof, 'z', -T_ / 2, T_ / 2, W(1.0), T, cb=lambda c: W(0.8 + 0.2 * rnd.random() * 0.4 + 0.1 * (c.y / H)))
    # pilastras y cimientos, enlucido y huecos
    for i in range(4):
        x = -L / 2 + 0.4 + i * (L - 0.8) / 3
        mb.box((x, H * 0.4, 0), (0.55, H * 0.8, T_ + 0.18), W(0.74), mat=T)
        mb.box((x, H * 0.4 + 0.1, 0), (0.6, 0.12, T_ + 0.22), W(0.62), mat=T)
    mb.box((0, 0.2, 0), (L + 0.2, 0.4, T_ + 0.25), W(0.62), mat=T)
    for k in range(6):
        mb.box((-L / 2 + 0.8 + k * 1.3, 0.1 + (k % 2) * 0.06, T_ / 2 + 0.3 + (k % 3) * 0.1), (0.3, 0.18, 0.2), W(0.7), mat=T, rot=(0, k, 0))
    mb.darken_ground(0.0, 0.8, 0.72)
    return finish(mb, 'wall_ruin_%s' % 'ab'[variant], 'wall_ruin_%s' % 'ab'[variant], (L, H, T_), 'wall')


def p_car(variant=0):
    L, H, Wd = 4.4, 1.5, 2.0
    mb = MB()
    tire, rim, glass = hexc(0x161616), hexc(0x9a9d9f), hexc(0x1d2a35)
    mb.box((0, 0.62, 0), (L, 0.5, Wd - 0.1), W(1.0), mat=T, bevel=0.1, cb=lambda c: W(0.8 + 0.2 * c.y))
    if variant == 0:      # berlina
        mb.box((-0.15, 1.12, 0), (L * 0.52, 0.5, Wd - 0.2), W(0.95), mat=T, bevel=0.1, taper=(0.82, 0.92))
        mb.box((-0.15, 1.12, 0), (L * 0.46, 0.34, Wd - 0.16), glass, bevel=0.03, taper=(0.8, 0.94))
        mb.box((-L / 2 + 0.55, 0.96, 0), (1.0, 0.1, Wd - 0.2), W(1.0), mat=T)         # capó
        mb.box((L / 2 - 0.5, 0.96, 0), (0.9, 0.1, Wd - 0.2), W(1.0), mat=T)           # maletero
    else:                  # furgoneta / pickup
        mb.box((-L / 2 + 1.0, 1.15, 0), (1.5, 0.55, Wd - 0.15), W(0.95), mat=T, bevel=0.08, taper=(0.86, 0.94))
        mb.box((-L / 2 + 1.0, 1.15, 0), (1.45, 0.38, Wd - 0.12), glass, bevel=0.03, taper=(0.84, 0.95))
        mb.box((L / 2 - 1.15, 1.0, 0), (2.3, 0.44, Wd - 0.1), W(0.88), mat=T, bevel=0.04)    # caja
        mb.box((L / 2 - 1.15, 1.26, 0), (2.1, 0.06, Wd - 0.35), W(0.5), mat=T)
        for sz in (-1, 1): mb.box((L / 2 - 1.15, 1.38, sz * (Wd / 2 - 0.1)), (2.3, 0.3, 0.06), W(0.85), mat=T)
    mb.box((-L / 2 - 0.03, 0.47, 0), (0.12, 0.2, Wd), hexc(0x2a2d30), bevel=0.03)
    mb.box((L / 2 + 0.03, 0.47, 0), (0.12, 0.2, Wd), hexc(0x2a2d30), bevel=0.03)
    for sz in (-1, 1):
        mb.box((-L / 2 - 0.01, 0.72, sz * 0.7), (0.06, 0.14, 0.34), hexc(0xf2e2a8))
        mb.box((L / 2 + 0.01, 0.72, sz * 0.7), (0.06, 0.14, 0.3), hexc(0xaa2a2a))
        for sx in (-1, 1):
            c = (sx * L * 0.31, 0.42, sz * (Wd / 2 - 0.02))
            mb.cyl(c, 0.38, 0.26, tire, axis='z', seg=10)
            mb.cyl((c[0], c[1], c[2] + sz * 0.14), 0.22, 0.03, rim, axis='z', seg=8)
            mb.box((c[0], c[1] + 0.4, c[2] + sz * -0.0), (0.9, 0.06, 0.12), hexc(0x14161a)) if False else None
    mb.box((0, 0.28, 0), (L - 0.4, 0.22, Wd - 0.4), hexc(0x1c1d20))
    mb.darken_ground(0.0, 0.7, 0.8)
    nm = 'car_a' if variant == 0 else 'car_b'
    return finish(mb, nm, nm, (L, H, Wd), 'car')


def p_crane_leg():
    Wd, H = 1.8, 24.0
    mb = MB()
    st = W(1.0)
    for sx in (-1, 1):
        for sz in (-1, 1):
            mb.box((sx * (Wd / 2 - 0.12), H / 2, sz * (Wd / 2 - 0.12)), (0.24, H, 0.24), st, mat=T)
    n = 8
    for i in range(n):
        y0, y1 = i * H / n, (i + 1) * H / n
        for sg in (-1, 1):
            for ax in ('x', 'z'):
                ln = math.hypot(Wd - 0.24, y1 - y0)
                ang = math.atan2(y1 - y0, Wd - 0.24)
                if ax == 'x':
                    mb.box((0, (y0 + y1) / 2, sg * (Wd / 2 - 0.12)), (0.1, ln, 0.1), W(0.78), mat=T, rot=(0, 0, 0)) if False else None
                    mb.box((0, (y0 + y1) / 2, sg * (Wd / 2 - 0.12)), (ln, 0.1, 0.1), W(0.78), mat=T, rot=(0, 0, ang * (1 if i % 2 else -1)))
                else:
                    mb.box((sg * (Wd / 2 - 0.12), (y0 + y1) / 2, 0), (0.1, 0.1, ln), W(0.78), mat=T, rot=(ang * (1 if i % 2 else -1), 0, 0))
        mb.box((0, y0, 0), (Wd, 0.14, Wd), W(0.86), mat=T)
    mb.box((0, 0.5, 0), (Wd + 0.9, 1.0, Wd + 0.9), W(0.6), mat=T)
    mb.box((0, 0.2, 0), (Wd + 1.2, 0.4, Wd + 1.2), hexc(0x4a4d50))
    # ruedas del carro
    for sx in (-1, 1):
        for sz in (-1, 1): mb.cyl((sx * (Wd / 2 + 0.55), 0.35, sz * (Wd / 2 + 0.55)), 0.3, 0.3, hexc(0x1c1d20), axis='z', seg=8)
    mb.box((0, H - 0.2, 0), (Wd + 0.5, 0.5, Wd + 0.5), W(0.7), mat=T)
    mb.box((0, 0.7, -Wd / 2 - 0.5), (0.7, 0.1, 0.02), hexc(0xe8c030)) if False else None
    mb.darken_ground(0.0, 3.0, 0.75)
    return finish(mb, 'crane_leg', 'crane_leg', (Wd, H, Wd), 'crane')


def p_crane_beam():
    L, H, D = 22.0, 3.0, 2.4
    mb = MB()
    st = W(1.0)
    for sy in (0.15, H - 0.15):
        for sz in (-1, 1):
            mb.box((0, sy, sz * (D / 2 - 0.15)), (L, 0.3, 0.3), st, mat=T)
    n = 22
    for i in range(n):
        x0, x1 = -L / 2 + i * L / n, -L / 2 + (i + 1) * L / n
        for sz in (-1, 1):
            ln = math.hypot(L / n, H - 0.3)
            ang = math.atan2(H - 0.3, L / n) * (1 if i % 2 else -1)
            mb.box(((x0 + x1) / 2, H / 2, sz * (D / 2 - 0.15)), (ln, 0.12, 0.12), W(0.8), mat=T, rot=(0, 0, ang))
        mb.box((x0, H / 2, 0), (0.1, 0.1, D - 0.2), W(0.72), mat=T) if i % 2 == 0 else None
    for sx in (-1, 1): mb.box((sx * (L / 2 - 0.1), H / 2, 0), (0.3, H, D), W(0.7), mat=T)
    # carro con cabina y spreader colgando
    mb.box((3.0, H + 0.35, 0), (3.2, 0.7, D + 0.6), hexc(0x30343a))
    mb.box((6.0, H + 0.8, 0.6), (1.5, 1.2, 1.2), W(0.85), mat=T)
    mb.box((6.0, H + 1.0, -0.02), (1.3, 0.5, 0.04), hexc(0x9fb7c8))
    for sx in (-1, 1):
        mb.cyl((3.0 + sx * 1.0, -0.8, 0), 0.03, 3.4 + H - 0.0, hexc(0x20242a), axis='y', seg=4) if False else None
    for sx in (-1.2, 1.2):
        for sz in (-0.8, 0.8):
            mb.cyl((3.0 + sx, -0.5, sz), 0.025, 2.0, hexc(0x1a1d20), axis='y', seg=4)
    mb.box((3.0, -1.55, 0), (3.6, 0.3, 1.9), hexc(0x3c4046))
    for sx in (-1.7, 1.7): mb.box((3.0 + sx, -1.8, 0), (0.12, 0.3, 1.9), hexc(0xd9a021))
    mb.darken_ground(0.0, 0.0, 1.0)
    return finish(mb, 'crane_beam', 'crane_beam', (L, H, D), 'crane')


def p_lamp():
    mb = MB()
    mb.cyl((0, 0.15, 0), 0.22, 0.3, hexc(0x3c4045), axis='y', seg=6, r2=0.14)
    mb.cyl((0, 2.9, 0), 0.07, 5.6, hexc(0x3c4045), axis='y', seg=6, r2=0.05)
    mb.box((0.0, 5.6, 0.0), (0.18, 0.18, 0.18), hexc(0x3c4045))
    mb.box((0.6, 5.7, 0), (1.3, 0.1, 0.1), hexc(0x3c4045), rot=(0, 0, 0.1))
    mb.box((1.2, 5.62, 0), (0.55, 0.12, 0.3), hexc(0x4e5359), bevel=0.03)
    mb.box((1.2, 5.55, 0), (0.45, 0.04, 0.22), hexc(0xffe9b0))
    return finish(mb, 'lamp', 'lamp', (1.6, 5.9, 0.4), 'deco')


def p_flag_pole():
    mb = MB()
    mb.cyl((0, 0.18, 0), 1.0, 0.36, hexc(0x77746c), axis='y', seg=8, r2=0.9)
    mb.cyl((0, 0.45, 0), 0.7, 0.18, hexc(0x8e8a80), axis='y', seg=8)
    mb.cyl((0, 5.2, 0), 0.1, 9.6, hexc(0xd0d4d8), axis='y', seg=8, r2=0.065)
    for i in range(3):
        mb.cyl((0, 1.5 + i * 3.3, 0), 0.14, 0.12, hexc(0xa8adb2), axis='y', seg=8)
    mb.sphere((0, 10.1, 0), 0.24, hexc(0xe8b830), seg=8, rings=5)
    mb.cyl((0, 9.8, 0), 0.12, 0.2, hexc(0xe8b830), axis='y', seg=8)
    return finish(mb, 'flag_pole', 'flag_pole', (2.0, 10.3, 2.0), 'deco')


BUILDERS = [
    ('building_house_stone', lambda: b_house_stone(0)), ('building_house_stone2', lambda: b_house_stone(1)), ('building_mid_stone', b_mid_stone),
    ('building_adobe_a', lambda: b_adobe(0)), ('building_adobe_b', lambda: b_adobe(1)),
    ('building_cabin_a', lambda: b_cabin(0)), ('building_cabin_b', lambda: b_cabin(1)),
    ('building_bunker', b_bunker),
    ('building_apt_low', lambda: b_apt('low')), ('building_apt_mid', lambda: b_apt('mid')),
    ('building_tower_a', lambda: b_apt('tower_a')), ('building_tower_b', lambda: b_apt('tower_b')),
    ('building_hangar_a', lambda: b_hangar(0)), ('building_hangar_b', lambda: b_hangar(1)),
    ('building_warehouse_b', lambda: b_hangar(1, 30.0, 16.0, 9.5, 'warehouse')),
    ('tree_pine', lambda: t_pine(0)), ('tree_pine_b', lambda: t_pine(1)),
    ('tree_pine_snow', lambda: t_pine(0, True)), ('tree_pine_snow_b', lambda: t_pine(1, True)),
    ('tree_oak', lambda: t_oak(0)), ('tree_oak_b', lambda: t_oak(1)), ('tree_scrub', t_scrub), ('tree_palm', t_palm),
    ('rock_a', lambda: rock('rock_a', 1, (1.0, 0.9, 0.85))), ('rock_b', lambda: rock('rock_b', 2, (0.9, 1.15, 0.8), 1, 0.3)),
    ('rock_c', lambda: rock('rock_c', 3, (1.1, 0.6, 1.0), 1, 0.22)),
    ('container', p_container), ('crate', p_crate), ('sandbag', p_sandbag), ('barrier', p_barrier),
    ('wall_ruin_a', lambda: p_wall(0)), ('wall_ruin_b', lambda: p_wall(1)),
    ('car_a', lambda: p_car(0)), ('car_b', lambda: p_car(1)),
    ('crane_leg', p_crane_leg), ('crane_beam', p_crane_beam),
    ('lamp', p_lamp), ('flag_pole', p_flag_pole),
]


def run():
    import json
    meta = {}
    total = 0
    for name, fn in BUILDERS:
        if ONLY and name not in ONLY: continue
        reset_scene()
        root = fn()
        path = os.path.join(OUT, name + '.glb')
        size = export_glb(path, [root])
        tris = tri_count(root)
        total += size
        meta[name] = {'ref': REFS[name]['ref'], 'tris': tris, 'bytes': size}
        print('PROP %-24s tris=%5d bytes=%7d' % (name, tris, size))
    if not ONLY:
        with open(os.path.join(OUT, 'world_index.json'), 'w') as fh:
            json.dump(meta, fh, indent=1)
    print('PROPS_TOTAL_BYTES', total)


if __name__ == '__main__':
    run()
