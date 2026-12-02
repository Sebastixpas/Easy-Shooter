"""Armas en primera persona -> public/assets/models/weapon_<modelo>.glb

    blender -b -P tools/blender/weapons.py                  # exporta todas
    blender -b -P tools/blender/weapons.py -- ar sniper     # solo algunas
    blender -b -P tools/blender/weapons.py -- --preview     # + renders /tmp/art/weapon_*.png

Orientación: cañón hacia -Z, arriba +Y, origen donde se agarra (mismo marco que makeGun procedural).
Nodos (nombres estables):
    weapon_<id>          raíz
      body               receptor, cañón, guardamanos, cargador, empuñadura...
      stock              culata (el cliente la oculta al apuntar, como antes)
      armR  armL         manga + guante
      ironSights         miras metálicas (se ocultan si se monta otra mira)
      muzzle             empty: boca del cañón (y=0.02)
      sightMount         empty: (y = altura de línea de mira "sightY", z = railZ)
      barrelMount        empty: donde acoplar silenciador/compensador
      gripMount          empty: donde acoplar empuñaduras
      mag                empty: centro del cargador
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from common_chars import (Node, Part, define_materials, export_glb, models_dir, reset_scene,
                          render_preview, tri_count, argv_after_dashes)

PAL = {
    'dark': (0x26282b, 0.55), 'metal': (0x3d4146, 0.45), 'steel': (0x5d6268, 0.4), 'poly': (0x33363a, 0.7),
    'black': (0x141517, 0.6), 'wood': (0x6b4a2b, 0.7), 'wood_dark': (0x4a3220, 0.7), 'tan': (0x8a7a5c, 0.7),
    'tan_dark': (0x6b5e45, 0.7), 'olive': (0x4b5320, 0.7), 'olive_dark': (0x353b17, 0.7), 'brass': (0xb08d3a, 0.35),
    'sleeve': 0x4d5641, 'sleeve_dark': 0x3a4232, 'glove': (0x2b2620, 0.8), 'glove_pad': (0x1b1815, 0.8),
    'rubber': (0x1d1d1d, 0.9), 'chrome': (0x8a8f94, 0.3), 'warhead': 0x5a5f3a, 'red': 0x9a2b22, 'glass': (0x15262e, 0.1),
}
SIGHT_Y = {'ar': .08, 'carbine': .08, 'dmr': .08, 'smg': .08, 'lmg': .095, 'shotgun': .08, 'sniper': .08,
           'pistol': .055, 'revolver': .055, 'rpg': .13}


class W:
    """Contexto de construcción de un arma."""

    def __init__(self, name):
        self.root = Part('weapon_' + name, (0, 0, 0))
        self.body = Part('body', (0, 0, 0), self.root)
        self.stock = Part('stock', (0, 0, 0), self.root)
        self.armR = Part('armR', (0, 0, 0), self.root)
        self.armL = Part('armL', (0, 0, 0), self.root)
        self.iron = Part('ironSights', (0, 0, 0), self.root)

    def empties(self, muzzle_z, sight_y, rail_z, grip=(0, -0.05, -0.35), mag=(0, -0.13, -0.1), muzzle_y=0.02):
        Node('muzzle', (0, muzzle_y, muzzle_z), self.root)
        Node('sightMount', (0, sight_y, rail_z), self.root)
        Node('barrelMount', (0, muzzle_y, muzzle_z), self.root)
        Node('gripMount', grip, self.root)
        Node('mag', mag, self.root)


def hands(w, rh=(0.012, -0.11, 0.075), lh=(-0.03, -0.075, -0.3), lh_open=True, pistol=False, elbowL=None):
    """Manga + guante derecho (empuñadura) e izquierdo (guardamanos)."""
    R, L = Vector(rh), Vector(lh)
    # --- derecha
    a = w.armR
    a.beam(R + Vector((0.07, -0.1, 0.43)), R + Vector((0.005, -0.012, 0.045)), 0.082, 0.082, 0.07, 0.07, 'sleeve', side=(1, 0, 0), bevel=0.006)
    a.beam(R + Vector((0.07, -0.1, 0.43)), R + Vector((0.065, -0.095, 0.37)), 0.088, 0.088, 0.088, 0.088, 'sleeve_dark', side=(1, 0, 0))
    a.box(R + Vector((0, 0.0, 0.0)), (0.064, 0.072, 0.095), 'glove', bevel=0.008)
    a.box(R + Vector((0.0, 0.0, -0.058)), (0.054, 0.062, 0.03), 'glove_pad', bevel=0.005)          # nudillos/dedos
    a.box(R + Vector((-0.036, 0.018, -0.03)), (0.02, 0.03, 0.05), 'glove', bevel=0.004)             # pulgar
    # --- izquierda
    b = w.armL
    if pistol:
        src = L + Vector((-0.035, -0.12, 0.30))
    else:
        src = elbowL or (L + Vector((-0.2, -0.13, 0.38)))
    b.beam(src, L + Vector((-0.012, -0.012, 0.035)), 0.078, 0.078, 0.068, 0.068, 'sleeve', side=(0, 1, 0) if not pistol else (1, 0, 0), bevel=0.006)
    b.beam(src, src + (L - src).normalized() * 0.06, 0.086, 0.086, 0.086, 0.086, 'sleeve_dark', side=(0, 1, 0) if not pistol else (1, 0, 0))
    b.box(L, (0.074, 0.062, 0.085), 'glove', bevel=0.008)
    b.box(L + Vector((0.0, 0.0, -0.056)), (0.066, 0.052, 0.03), 'glove_pad', bevel=0.005)
    b.box(L + Vector((0.02, 0.03, -0.01)), (0.026, 0.018, 0.06), 'glove', bevel=0.004)


def tilted_mag(p, top, bot, w, t0, t1, mat='dark', ribs=0, rib_mat='black'):
    top, bot = Vector(top), Vector(bot)
    p.beam(top, bot, w, t0, w, t1, mat, side=(1, 0, 0), bevel=0.004)
    p.beam(bot - Vector((0, 0.008, 0)), bot + Vector((0, 0.006, 0)), w + 0.008, t1 + 0.008, w + 0.008, t1 + 0.008, rib_mat, side=(1, 0, 0))


def rail(p, x0, z0, z1, y, h=0.014, w=0.026, notch=0.014, mat='steel'):
    """Riel Picatinny: base + dientes."""
    p.box((x0, y, (z0 + z1) / 2), (w, h * 0.55, abs(z1 - z0)), 'metal')
    z = min(z0, z1) + notch / 2
    top = max(z0, z1)
    while z < top - notch / 2:
        p.box((x0, y + h * 0.3, z), (w, h * 0.4, notch * 0.55), mat)
        z += notch


def trigger_guard(p, z=0.0, y=-0.055, c='dark'):
    p.box((0, y - 0.02, z - 0.003), (0.012, 0.012, 0.075), c)
    p.box((0, y - 0.01, z + 0.036), (0.012, 0.03, 0.012), c)
    p.box((0, y - 0.008, z - 0.04), (0.012, 0.02, 0.012), c)
    p.box((0, y + 0.001, z + 0.012), (0.008, 0.026, 0.008), 'steel')   # gatillo


# ============================================================================== modelos
def build_ar(name, wood):
    w = W(name)
    p, s = w.body, w.stock
    sy = SIGHT_Y['ar']
    body_m = 'dark'
    hg = 'wood' if wood else 'poly'
    # receptor
    p.box((0, 0.015, -0.085), (0.066, 0.08, 0.37), body_m, bevel=0.006)
    p.box((0, -0.036, -0.03), (0.064, 0.05, 0.25), body_m, bevel=0.006)
    p.box((0, 0.028, 0.055), (0.056, 0.04, 0.1), body_m, bevel=0.005)
    p.box((0.034, 0.02, -0.06), (0.006, 0.026, 0.09), 'black')                       # puerto de eyección
    p.box((0.036, 0.034, -0.015), (0.008, 0.014, 0.035), 'steel')                    # palanca de carga
    p.box((0.034, -0.025, 0.04), (0.006, 0.02, 0.02), 'steel')                       # selector
    # riel superior
    rail(p, 0, -0.55 if not wood else -0.2, 0.07, 0.0635, h=0.017, w=0.026, notch=0.016)
    # guardamanos
    if wood:
        p.box((0, 0.0, -0.405), (0.076, 0.07, 0.25), hg, bevel=0.008)
        p.box((0, 0.043, -0.42), (0.06, 0.02, 0.22), 'wood_dark', bevel=0.005)
        p.cyl((0, 0.052, -0.46), 0.011, 0.3, 'z', 'metal', seg=6)                    # tubo de gas
        for z in (-0.33, -0.48):
            p.box((0, -0.03, z), (0.082, 0.012, 0.012), 'metal')
        p.box((0, -0.002, -0.285), (0.074, 0.074, 0.012), 'metal')
    else:
        p.box((0, 0.012, -0.405), (0.07, 0.068, 0.27), hg, bevel=0.008)
        for z in (-0.3, -0.35, -0.4, -0.45, -0.5):
            p.box((0, -0.026, z), (0.052, 0.012, 0.016), 'black')
            p.box((0.037, 0.012, z), (0.006, 0.03, 0.02), 'black')
            p.box((-0.037, 0.012, z), (0.006, 0.03, 0.02), 'black')
        p.box((0, 0.012, -0.27), (0.074, 0.074, 0.015), 'metal')
    # cañón
    p.cyl((0, 0.02, -0.64), 0.0125, 0.24, 'z', 'steel', seg=8)
    p.cyl((0, 0.02, -0.738), 0.017, 0.07, 'z', 'dark' if not wood else 'metal', seg=8, bevel=0.0)
    for dz in (-0.725, -0.745):
        p.box((0, 0.02, dz), (0.02, 0.02, 0.006), 'black')
    if wood:
        p.box((0, 0.047, -0.69), (0.016, 0.016, 0.04), 'metal')
    # cargador
    if wood:
        tilted_mag(p, (0, -0.04, -0.1), (0, -0.195, -0.175), 0.045, 0.058, 0.062, 'olive_dark', rib_mat='metal')
        for i in range(4):
            p.box((0, -0.075 - i * 0.03, -0.112 - i * 0.018), (0.047, 0.006, 0.062), 'metal')
    else:
        tilted_mag(p, (0, -0.045, -0.095), (0, -0.19, -0.105), 0.04, 0.05, 0.052, 'black', rib_mat='dark')
        for i in range(3):
            p.box((0, -0.085 - i * 0.035, -0.099), (0.042, 0.005, 0.054), 'dark')
        p.box((0, -0.058, -0.095), (0.05, 0.026, 0.08), 'dark', bevel=0.004)         # pozo del cargador
    # empuñadura + guarda
    p.beam((0, -0.05, 0.065), (0, -0.15, 0.105), 0.036, 0.05, 0.034, 0.05, 'wood_dark' if wood else 'poly', side=(1, 0, 0), bevel=0.005)
    trigger_guard(p, z=0.0, y=-0.052)
    # culata
    if wood:
        s.beam((0, 0.012, 0.115), (0, -0.045, 0.37), 0.05, 0.075, 0.055, 0.115, 'wood', side=(1, 0, 0), bevel=0.008)
        s.box((0, -0.045, 0.38), (0.057, 0.125, 0.02), 'rubber', bevel=0.004)
        s.box((0, -0.002, 0.14), (0.05, 0.045, 0.08), 'wood', bevel=0.005)
    else:
        s.cyl((0, 0.012, 0.215), 0.019, 0.2, 'z', 'dark', seg=8)
        s.beam((0, 0.02, 0.2), (0, -0.04, 0.37), 0.052, 0.078, 0.056, 0.115, 'poly', side=(1, 0, 0), bevel=0.007)
        s.box((0, -0.04, 0.38), (0.058, 0.12, 0.02), 'rubber', bevel=0.004)
        s.box((0, -0.036, 0.205), (0.04, 0.03, 0.06), 'metal')
    # miras metálicas
    i = w.iron
    i.box((0, 0.088, -0.52), (0.012, 0.04, 0.02), 'steel')
    i.box((0.02, 0.083, -0.52), (0.008, 0.03, 0.02), 'metal')
    i.box((-0.02, 0.083, -0.52), (0.008, 0.03, 0.02), 'metal')
    i.box((0, 0.076, -0.52), (0.052, 0.008, 0.026), 'metal')
    for sx in (-1, 1):
        i.box((sx * 0.017, 0.086, 0.05), (0.008, 0.03, 0.02), 'steel')
    i.box((0, 0.076, 0.05), (0.046, 0.008, 0.026), 'metal')
    w.empties(-0.75, sy, -0.05, grip=(0, -0.05, -0.37), mag=(0, -0.12, -0.12))
    hands(w, lh=(-0.03, -0.075, -0.33))
    return w


def build_carbine():
    w = W('carbine')
    p, s = w.body, w.stock
    sy = SIGHT_Y['carbine']
    p.box((0, 0.015, -0.08), (0.066, 0.08, 0.34), 'dark', bevel=0.006)
    p.box((0, -0.036, -0.03), (0.064, 0.05, 0.22), 'dark', bevel=0.006)
    p.box((0.034, 0.02, -0.06), (0.006, 0.026, 0.08), 'black')
    rail(p, 0, -0.47, 0.06, 0.0635, h=0.017, w=0.026, notch=0.016)
    p.box((0, 0.012, -0.355), (0.07, 0.068, 0.22), 'poly', bevel=0.008)
    for z in (-0.27, -0.31, -0.35, -0.39, -0.43):
        p.box((0, -0.026, z), (0.05, 0.012, 0.014), 'black')
        p.box((0.037, 0.012, z), (0.006, 0.03, 0.018), 'black')
        p.box((-0.037, 0.012, z), (0.006, 0.03, 0.018), 'black')
    p.cyl((0, 0.02, -0.55), 0.0125, 0.2, 'z', 'steel', seg=8)
    p.cyl((0, 0.02, -0.612), 0.016, 0.05, 'z', 'dark', seg=8)
    tilted_mag(p, (0, -0.045, -0.095), (0, -0.18, -0.105), 0.04, 0.05, 0.052, 'black', rib_mat='dark')
    p.beam((0, -0.05, 0.065), (0, -0.15, 0.105), 0.036, 0.05, 0.034, 0.05, 'poly', side=(1, 0, 0), bevel=0.005)
    trigger_guard(p, y=-0.052)
    p.box((0, -0.03, -0.16), (0.045, 0.024, 0.07), 'dark', bevel=0.004)
    s.beam((0, 0.012, 0.115), (0, 0.012, 0.2), 0.03, 0.04, 0.03, 0.04, 'dark', side=(1, 0, 0))
    s.cyl((0, 0.012, 0.2), 0.017, 0.12, 'z', 'dark', seg=8)
    s.beam((0, 0.02, 0.2), (0, -0.04, 0.345), 0.05, 0.07, 0.054, 0.105, 'poly', side=(1, 0, 0), bevel=0.007)
    s.box((0, -0.04, 0.355), (0.056, 0.11, 0.018), 'rubber', bevel=0.004)
    i = w.iron
    i.box((0, 0.088, -0.44), (0.012, 0.04, 0.02), 'steel')
    i.box((0, 0.076, -0.44), (0.05, 0.008, 0.024), 'metal')
    for sx in (-1, 1):
        i.box((sx * 0.017, 0.086, 0.045), (0.008, 0.03, 0.02), 'steel')
    i.box((0, 0.076, 0.045), (0.044, 0.008, 0.024), 'metal')
    w.empties(-0.6375, sy, -0.05, grip=(0, -0.05, -0.33), mag=(0, -0.12, -0.12))
    hands(w, lh=(-0.03, -0.075, -0.3))
    return w


def build_dmr():
    w = W('dmr')
    p, s = w.body, w.stock
    sy = SIGHT_Y['dmr']
    p.box((0, 0.015, -0.1), (0.066, 0.08, 0.4), 'dark', bevel=0.006)
    p.box((0, -0.036, -0.03), (0.064, 0.05, 0.26), 'dark', bevel=0.006)
    p.box((0.034, 0.02, -0.06), (0.006, 0.026, 0.09), 'black')
    rail(p, 0, -0.66, 0.08, 0.0635, h=0.017, w=0.026, notch=0.016)
    p.box((0, 0.0, -0.46), (0.07, 0.07, 0.38), 'wood', bevel=0.008)
    p.box((0, 0.042, -0.48), (0.056, 0.02, 0.3), 'wood_dark', bevel=0.005)
    p.box((0, -0.02, -0.46), (0.074, 0.02, 0.38), 'metal')
    for z in (-0.28, -0.4, -0.52, -0.64):
        p.box((0, -0.002, z), (0.076, 0.072, 0.01), 'metal')
    p.cyl((0, 0.02, -0.78), 0.0135, 0.17, 'z', 'steel', seg=8)
    p.cyl((0, 0.02, -0.835), 0.019, 0.06, 'z', 'dark', seg=8)
    for dz in (-0.82, -0.845):
        p.box((0, 0.02, dz), (0.024, 0.024, 0.006), 'black')
    tilted_mag(p, (0, -0.045, -0.1), (0, -0.17, -0.12), 0.04, 0.056, 0.058, 'black', rib_mat='dark')
    p.beam((0, -0.05, 0.065), (0, -0.15, 0.105), 0.036, 0.05, 0.034, 0.05, 'wood_dark', side=(1, 0, 0), bevel=0.005)
    trigger_guard(p, y=-0.052)
    # bípode plegado
    p.beam((0.025, -0.03, -0.62), (0.025, -0.02, -0.55), 0.008, 0.008, 0.008, 0.008, 'metal', side=(1, 0, 0))
    p.beam((-0.025, -0.03, -0.62), (-0.025, -0.02, -0.55), 0.008, 0.008, 0.008, 0.008, 'metal', side=(1, 0, 0))
    s.beam((0, 0.015, 0.12), (0, -0.04, 0.38), 0.05, 0.08, 0.056, 0.118, 'wood', side=(1, 0, 0), bevel=0.008)
    s.box((0, 0.045, 0.3), (0.05, 0.03, 0.14), 'wood', bevel=0.006)                  # carrillera
    s.box((0, -0.04, 0.39), (0.058, 0.125, 0.02), 'rubber', bevel=0.004)
    i = w.iron
    i.box((0, 0.088, -0.74), (0.012, 0.04, 0.02), 'steel')
    i.box((0, 0.076, -0.74), (0.05, 0.008, 0.024), 'metal')
    for sx in (-1, 1):
        i.box((sx * 0.017, 0.086, 0.06), (0.008, 0.03, 0.02), 'steel')
    i.box((0, 0.076, 0.06), (0.044, 0.008, 0.024), 'metal')
    w.empties(-0.8625, sy, -0.05, grip=(0, -0.05, -0.42), mag=(0, -0.12, -0.11))
    hands(w, lh=(-0.03, -0.075, -0.4))
    return w


def build_smg():
    w = W('smg')
    p, s = w.body, w.stock
    sy = SIGHT_Y['smg']
    p.box((0, 0.012, -0.08), (0.072, 0.09, 0.36), 'dark', bevel=0.007)
    p.box((0, -0.045, -0.12), (0.066, 0.045, 0.24), 'poly', bevel=0.006)
    rail(p, 0, -0.26, 0.08, 0.0635, h=0.017, w=0.026, notch=0.016)
    p.box((0, 0.0, -0.28), (0.07, 0.07, 0.1), 'poly', bevel=0.006)
    for z in (-0.25, -0.28, -0.31):
        p.box((0, 0.0, z), (0.074, 0.05, 0.01), 'black')
    p.cyl((0, 0.02, -0.38), 0.013, 0.1, 'z', 'steel', seg=8)
    p.cyl((0, 0.02, -0.4), 0.017, 0.05, 'z', 'dark', seg=8)
    p.box((0.038, 0.024, -0.06), (0.006, 0.026, 0.07), 'black')
    p.box((0.04, 0.036, 0.0), (0.008, 0.012, 0.03), 'steel')
    tilted_mag(p, (0, -0.07, -0.13), (0, -0.25, -0.13), 0.034, 0.05, 0.05, 'black', rib_mat='dark')
    for i in range(4):
        p.box((0, -0.11 - i * 0.03, -0.13), (0.036, 0.005, 0.052), 'dark')
    p.beam((0, -0.05, 0.05), (0, -0.15, 0.09), 0.036, 0.048, 0.034, 0.05, 'poly', side=(1, 0, 0), bevel=0.005)
    trigger_guard(p, z=-0.015, y=-0.052)
    # culata plegable de alambre
    for sx in (-1, 1):
        s.beam((sx * 0.026, 0.0, 0.1), (sx * 0.026, -0.01, 0.31), 0.008, 0.008, 0.008, 0.008, 'steel', side=(0, 1, 0))
    s.beam((-0.026, -0.01, 0.31), (0.026, -0.01, 0.31), 0.008, 0.008, 0.008, 0.008, 'steel', side=(0, 1, 0))
    s.box((0, -0.02, 0.325), (0.07, 0.07, 0.016), 'rubber', bevel=0.003)
    s.box((0, 0.0, 0.1), (0.07, 0.05, 0.03), 'dark', bevel=0.004)
    i = w.iron
    i.box((0, 0.082, -0.33), (0.012, 0.036, 0.018), 'steel')
    i.box((0, 0.074, -0.33), (0.046, 0.008, 0.022), 'metal')
    for sx in (-1, 1):
        i.box((sx * 0.016, 0.085, 0.04), (0.008, 0.03, 0.018), 'steel')
    i.box((0, 0.076, 0.04), (0.04, 0.008, 0.024), 'metal')
    w.empties(-0.42, sy, -0.05, grip=(0, -0.05, -0.24), mag=(0, -0.15, -0.13))
    hands(w, lh=(-0.03, -0.08, -0.22), elbowL=Vector((-0.2, -0.22, 0.22)))
    return w


def build_lmg():
    w = W('lmg')
    p, s = w.body, w.stock
    sy = SIGHT_Y['lmg']
    p.box((0, 0.0, -0.1), (0.1, 0.13, 0.5), 'dark', bevel=0.008)
    p.box((0, 0.075, -0.1), (0.07, 0.03, 0.46), 'metal', bevel=0.005)                # tapa
    p.box((0, 0.062, -0.12), (0.04, 0.012, 0.1), 'steel')                            # bisagra de tapa
    p.box((0.052, 0.01, -0.03), (0.01, 0.05, 0.14), 'black')                         # ventana de eyección
    rail(p, 0, -0.35, 0.1, 0.092, h=0.017, w=0.03, notch=0.016)
    p.box((0, 0.0, -0.46), (0.1, 0.09, 0.28), 'metal', bevel=0.007)                  # guardamanos
    for z in (-0.37, -0.42, -0.47, -0.52):
        p.box((0, 0.0, z), (0.104, 0.05, 0.012), 'black')
        p.box((0, 0.047, z), (0.07, 0.01, 0.012), 'black')
    p.box((0, -0.054, -0.46), (0.08, 0.02, 0.26), 'dark', bevel=0.004)
    p.cyl((0, 0.02, -0.7), 0.017, 0.35, 'z', 'steel', seg=8)
    p.cyl((0, 0.02, -0.855), 0.022, 0.065, 'z', 'dark', seg=8)
    for dz in (-0.842, -0.862):
        p.box((0, 0.02, dz), (0.03, 0.03, 0.006), 'black')
    p.box((0, 0.04, -0.62), (0.03, 0.02, 0.1), 'metal')                              # bloque de gas
    p.cyl((0, 0.05, -0.65), 0.008, 0.12, 'z', 'steel', seg=6)
    # caja de munición y cinta
    p.box((0, -0.155, -0.1), (0.13, 0.15, 0.15), 'olive', bevel=0.01)
    p.box((0, -0.155, -0.1), (0.134, 0.03, 0.155), 'olive_dark')
    p.box((0.067, -0.15, -0.1), (0.006, 0.08, 0.1), 'olive_dark')
    # cinta de munición colgando hacia la ranura de alimentación
    p.beam((0.055, -0.085, -0.12), (0.045, -0.02, -0.07), 0.012, 0.075, 0.012, 0.06, 'brass', side=(0, 0, 1), bevel=0.002)
    for k in range(5):
        t = k / 4
        p.box((0.058 - 0.01 * t, -0.075 + 0.05 * t, -0.115 + 0.04 * t), (0.012, 0.014, 0.065), 'steel')
    p.box((0, 0.02, -0.04), (0.11, 0.025, 0.1), 'metal', bevel=0.004)                # bandeja
    p.beam((0, -0.06, 0.085), (0, -0.16, 0.12), 0.038, 0.052, 0.036, 0.052, 'poly', side=(1, 0, 0), bevel=0.005)
    trigger_guard(p, z=0.02, y=-0.065)
    p.box((0.036, 0.03, 0.1), (0.016, 0.014, 0.03), 'steel')                         # palanca de carga
    # bípode (plegado hacia delante)
    for sx in (-1, 1):
        p.beam((sx * 0.04, -0.045, -0.62), (sx * 0.045, -0.06, -0.78), 0.012, 0.012, 0.01, 0.01, 'metal', side=(1, 0, 0))
        p.box((sx * 0.045, -0.06, -0.785), (0.016, 0.014, 0.03), 'rubber')
    p.box((0, -0.04, -0.62), (0.1, 0.02, 0.025), 'metal')
    # culata
    s.beam((0, 0.0, 0.15), (0, -0.015, 0.38), 0.075, 0.1, 0.06, 0.12, 'poly', side=(1, 0, 0), bevel=0.008)
    s.box((0, -0.015, 0.395), (0.065, 0.13, 0.022), 'rubber', bevel=0.004)
    s.box((0, 0.0, 0.15), (0.09, 0.11, 0.03), 'dark', bevel=0.005)
    i = w.iron
    i.box((0, 0.1, -0.67), (0.014, 0.046, 0.02), 'steel')
    i.box((0, 0.088, -0.67), (0.06, 0.008, 0.03), 'metal')
    for sx in (-1, 1):
        i.box((sx * 0.02, 0.105, 0.07), (0.01, 0.03, 0.02), 'steel')
    i.box((0, 0.094, 0.07), (0.054, 0.008, 0.026), 'metal')
    w.empties(-0.88, sy, -0.05, grip=(0, -0.07, -0.5), mag=(0, -0.155, -0.1))
    hands(w, rh=(0.012, -0.13, 0.095), lh=(-0.03, -0.095, -0.4), elbowL=Vector((-0.22, -0.28, 0.2)))
    return w


def build_shotgun():
    w = W('shotgun')
    p, s = w.body, w.stock
    sy = SIGHT_Y['shotgun']
    p.box((0, 0.0, -0.05), (0.072, 0.1, 0.34), 'dark', bevel=0.007)
    p.box((0.0, 0.055, -0.02), (0.05, 0.016, 0.22), 'metal')
    p.box((0.038, 0.01, -0.0), (0.006, 0.025, 0.1), 'black')                          # puerto
    p.box((0, -0.045, 0.01), (0.062, 0.03, 0.18), 'dark')
    p.cyl((0, 0.03, -0.5), 0.0225, 0.62, 'z', 'steel', seg=10)                          # cañón
    p.cyl((0, -0.025, -0.44), 0.02, 0.5, 'z', 'metal', seg=10)                          # tubo del cargador
    p.cyl((0, -0.025, -0.725), 0.026, 0.02, 'z', 'dark', seg=10)                        # tapón
    p.box((0, 0.062, -0.5), (0.012, 0.01, 0.58), 'dark')                                # cinta de mira
    p.box((0, -0.02, -0.4), (0.082, 0.07, 0.19), 'wood', bevel=0.009)                   # bomba corredera
    for i in range(6):
        p.box((0, -0.058 - 0.0, -0.485 + i * 0.03), (0.084, 0.012, 0.012), 'wood_dark')
    p.box((0, -0.02, -0.48), (0.07, 0.065, 0.015), 'metal')
    p.box((0, -0.02, -0.31), (0.07, 0.065, 0.015), 'metal')
    p.beam((0, -0.04, 0.04), (0, -0.14, 0.1), 0.034, 0.05, 0.034, 0.05, 'wood', side=(1, 0, 0), bevel=0.006)
    trigger_guard(p, z=0.0, y=-0.055)
    for k in range(3):
        p.cyl((0.047, -0.01 + k * 0.0, 0.0 - 0.025 * k), 0.008, 0.02, 'x', 'red', seg=6)   # cartuchos laterales
    s.beam((0, 0.01, 0.12), (0, -0.045, 0.38), 0.056, 0.095, 0.058, 0.13, 'wood', side=(1, 0, 0), bevel=0.009)
    s.box((0, -0.045, 0.39), (0.06, 0.13, 0.02), 'rubber', bevel=0.004)
    i = w.iron
    i.box((0, 0.073, -0.78), (0.012, 0.03, 0.012), 'brass')
    i.box((0, 0.068, -0.78), (0.02, 0.006, 0.02), 'steel')
    i.box((0, 0.068, 0.03), (0.024, 0.01, 0.06), 'steel')
    i.box((0, 0.082, 0.05), (0.01, 0.018, 0.02), 'steel')
    w.empties(-0.82, sy, -0.05, grip=(0, -0.05, -0.45), mag=(0, -0.0, -0.05))
    hands(w, lh=(-0.03, -0.065, -0.4))
    return w


def build_sniper():
    w = W('sniper')
    p, s = w.body, w.stock
    sy = SIGHT_Y['sniper']
    # chasis tipo AW: culata con agujero para el pulgar
    p.box((0, 0.0, -0.12), (0.07, 0.095, 0.55), 'tan', bevel=0.007)
    p.box((0, 0.06, -0.12), (0.034, 0.02, 0.55), 'tan_dark', bevel=0.004)
    rail(p, 0, -0.38, 0.13, 0.0635, h=0.017, w=0.026, notch=0.016)
    p.box((0.038, 0.012, -0.03), (0.006, 0.026, 0.1), 'black')
    p.cyl((0, 0.02, -0.7), 0.0155, 0.5, 'z', 'steel', seg=10)                            # cañón pesado
    p.cyl((0, 0.02, -0.46), 0.024, 0.26, 'z', 'tan_dark', seg=10)                        # camisa del cañón
    for k in range(5):
        p.box((0.0, 0.02, -0.36 - 0.045 * k), (0.052, 0.012, 0.012), 'black')
    p.cyl((0, 0.02, -0.93), 0.021, 0.12, 'z', 'dark', seg=10)                            # freno de boca
    for dz in (-0.9, -0.93, -0.96):
        p.box((0, 0.02, dz), (0.048, 0.01, 0.01), 'black')
        p.box((0, 0.02, dz), (0.01, 0.048, 0.01), 'black')
    tilted_mag(p, (0, -0.045, -0.1), (0, -0.115, -0.1), 0.034, 0.055, 0.055, 'dark')
    p.beam((0, -0.05, 0.07), (0, -0.15, 0.1), 0.036, 0.05, 0.034, 0.05, 'tan_dark', side=(1, 0, 0), bevel=0.005)
    trigger_guard(p, z=0.0, y=-0.055)
    p.cyl((0.062, 0.03, 0.04), 0.011, 0.07, 'x', 'steel', seg=8)                          # cerrojo
    p.box((0.098, 0.03, 0.04), (0.02, 0.02, 0.02), 'steel', bevel=0.003)
    # bípode
    for sx in (-1, 1):
        p.beam((sx * 0.03, -0.045, -0.5), (sx * 0.05, -0.06, -0.58), 0.01, 0.01, 0.01, 0.01, 'metal', side=(1, 0, 0))
    p.box((0, -0.045, -0.5), (0.07, 0.018, 0.025), 'metal')
    # culata
    s.beam((0, 0.02, 0.12), (0, 0.02, 0.38), 0.054, 0.1, 0.06, 0.1, 'tan', side=(1, 0, 0), bevel=0.007)
    s.box((0, 0.065, 0.3), (0.05, 0.03, 0.14), 'tan_dark', bevel=0.006)                  # carrillera
    s.box((0, -0.055, 0.25), (0.05, 0.03, 0.2), 'tan', bevel=0.006)
    s.box((0, -0.01, 0.395), (0.058, 0.13, 0.025), 'rubber', bevel=0.004)
    i = w.iron
    i.box((0, 0.082, -0.85), (0.01, 0.03, 0.012), 'steel')
    i.box((0, 0.082, 0.1), (0.02, 0.026, 0.02), 'steel')
    w.empties(-0.95, sy, -0.05, grip=(0, -0.05, -0.4), mag=(0, -0.085, -0.1))
    hands(w, lh=(-0.03, -0.075, -0.32), elbowL=Vector((-0.2, -0.2, 0.26)))
    return w


def build_pistol():
    w = W('pistol')
    p, s = w.body, w.stock
    sy = SIGHT_Y['pistol']
    p.box((0, 0.012, -0.095), (0.036, 0.05, 0.27), 'dark', bevel=0.005)                  # corredera
    for k in range(5):
        p.box((0, 0.012, 0.02 - k * 0.0), (0.0, 0, 0), 'dark') if False else None
    for k in range(5):
        p.box((0.0, 0.012, 0.012 + 0.0 + k * 0.011), (0.039, 0.045, 0.005), 'black')       # estrías de agarre
    p.box((0.0, 0.0405, -0.085), (0.024, 0.008, 0.2), 'metal')
    p.box((0.0, -0.03, -0.08), (0.04, 0.026, 0.2), 'poly', bevel=0.004)                  # armazón + riel
    p.box((0, -0.012, -0.17), (0.034, 0.018, 0.1), 'poly')
    p.cyl((0, 0.012, -0.226), 0.011, 0.02, 'z', 'steel', seg=8)                          # boca
    p.beam((0, -0.04, 0.0), (0, -0.155, 0.03), 0.04, 0.062, 0.042, 0.07, 'poly', side=(1, 0, 0), bevel=0.006)
    p.box((0, -0.16, 0.032), (0.045, 0.012, 0.075), 'dark', bevel=0.003)
    p.box((0.0, -0.075, 0.015), (0.044, 0.02, 0.008), 'rubber')
    trigger_guard(p, z=-0.07, y=-0.05)
    p.box((0, -0.025, -0.075), (0.044, 0.006, 0.07), 'metal')
    i = w.iron
    i.box((0, 0.052, -0.215), (0.01, 0.014, 0.012), 'steel')
    i.box((0.0, 0.052, 0.02), (0.02, 0.014, 0.012), 'steel')
    i.box((0.0, 0.0405, 0.02), (0.03, 0.006, 0.02), 'metal')
    w.empties(-0.22, sy, -0.08, grip=(0, -0.05, -0.1), mag=(0, -0.11, 0.015), muzzle_y=0.012)
    hands(w, rh=(0.012, -0.1, 0.04), lh=(-0.02, -0.1, 0.04), pistol=True)
    # la mano izquierda envuelve la derecha
    return w


def build_revolver():
    w = W('revolver')
    p, s = w.body, w.stock
    sy = SIGHT_Y['revolver']
    p.box((0, 0.0, -0.05), (0.044, 0.085, 0.2), 'steel', bevel=0.005)                    # marco
    p.cyl((0, 0.0, -0.045), 0.046, 0.12, 'z', 'chrome', seg=10)                          # tambor
    for k in range(6):
        import math
        a = k * math.pi / 3
        p.cyl((0.027 * math.cos(a), 0.0 + 0.027 * math.sin(a), -0.045), 0.0095, 0.124, 'z', 'black', seg=6)
    p.box((0, 0.025, -0.2), (0.032, 0.05, 0.2), 'steel', bevel=0.004)                    # cañón
    p.box((0, -0.012, -0.22), (0.028, 0.03, 0.16), 'steel', bevel=0.004)                 # barra de extractor
    p.cyl((0, 0.025, -0.31), 0.014, 0.02, 'z', 'dark', seg=8)
    p.box((0, 0.05, -0.2), (0.016, 0.012, 0.19), 'dark')                                 # cinta
    p.beam((0, -0.035, 0.03), (0, -0.16, 0.075), 0.044, 0.062, 0.044, 0.07, 'wood_dark', side=(1, 0, 0), bevel=0.007)
    p.box((0, -0.162, 0.077), (0.048, 0.012, 0.074), 'steel')
    trigger_guard(p, z=-0.03, y=-0.058)
    p.box((0, 0.05, 0.05), (0.012, 0.03, 0.03), 'steel', rot=(25, 0, 0))                # martillo
    i = w.iron
    i.box((0, 0.062, -0.3), (0.01, 0.02, 0.016), 'brass')
    i.box((0, 0.047, 0.015), (0.03, 0.012, 0.03), 'dark')
    w.empties(-0.32, sy, -0.08, grip=(0, -0.05, -0.1), mag=(0, 0, -0.045), muzzle_y=0.025)
    hands(w, rh=(0.012, -0.11, 0.055), lh=(-0.02, -0.105, 0.05), pistol=True)
    return w


def build_rpg():
    w = W('rpg')
    p, s = w.body, w.stock
    sy = SIGHT_Y['rpg']
    p.cyl((0, 0, -0.15), 0.075, 1.15, 'z', 'olive', seg=14)                              # tubo
    p.cyl((0, 0, 0.45), 0.075, 0.05, 'z', 'olive_dark', seg=14, r2=0.1)                  # tobera
    p.cyl((0, 0, 0.505), 0.1, 0.04, 'z', 'olive_dark', seg=14, r2=0.1)
    for z in (-0.42, 0.18):
        p.cyl((0, 0, z), 0.081, 0.04, 'z', 'olive_dark', seg=14)                         # abrazaderas
    p.cyl((0, 0, -0.75), 0.075, 0.1, 'z', 'olive_dark', seg=14, r2=0.1)
    # ojiva
    p.cyl((0, 0, -0.84), 0.09, 0.18, 'z', 'warhead', seg=12, r2=0.1)
    p.cyl((0, 0, -0.96), 0.0, 0.1, 'z', 'warhead', seg=12, r2=0.09)
    p.cyl((0, 0, -1.0), 0.0, 0.01, 'z', 'dark', seg=6, r2=0.01)
    p.box((0, 0.0, -0.8), (0.19, 0.012, 0.018), 'olive_dark')
    # empuñaduras
    p.beam((0, -0.06, -0.01), (0, -0.16, 0.03), 0.036, 0.05, 0.034, 0.05, 'dark', side=(1, 0, 0), bevel=0.005)
    p.beam((0, -0.075, -0.3), (0, -0.16, -0.285), 0.034, 0.05, 0.034, 0.05, 'dark', side=(1, 0, 0), bevel=0.005)
    trigger_guard(p, z=0.0, y=-0.065)
    p.box((0, -0.072, -0.02), (0.05, 0.02, 0.1), 'dark', bevel=0.004)
    # montura de mira + mira
    p.box((0, 0.088, -0.2), (0.032, 0.03, 0.14), 'dark', bevel=0.005)
    p.box((0, 0.1, -0.2), (0.05, 0.012, 0.1), 'metal', bevel=0.003)
    p.box((0.0, 0.09, 0.0), (0.02, 0.02, 0.02), 'metal')
    p.box((0, 0.1, 0.035), (0.04, 0.01, 0.04), 'dark')
    # protector térmico
    p.box((0, -0.075, 0.18), (0.14, 0.01, 0.36), 'olive_dark') if False else None
    # hombro
    s.box((0, 0.0, 0.28), (0.1, 0.115, 0.08), 'olive_dark', bevel=0.008)
    s.box((0, 0.0, 0.34), (0.11, 0.13, 0.025), 'rubber', bevel=0.005)
    i = w.iron
    i.box((0, 0.118, -0.2), (0.012, 0.02, 0.012), 'steel')
    i.box((0, 0.118, 0.035), (0.02, 0.02, 0.012), 'steel')
    w.empties(-1.0, sy, -0.15, grip=(0, -0.06, -0.3), mag=(0, 0, 0), muzzle_y=0.0)
    hands(w, rh=(0.012, -0.12, 0.04), lh=(-0.015, -0.12, -0.285), elbowL=Vector((-0.2, -0.24, 0.1)))
    return w


MODELS = {
    'ar': lambda: build_ar('ar', False),
    'ar74': lambda: build_ar('ar74', True),
    'carbine': build_carbine, 'smg': build_smg, 'lmg': build_lmg, 'shotgun': build_shotgun,
    'dmr': build_dmr, 'sniper': build_sniper, 'pistol': build_pistol, 'revolver': build_revolver, 'rpg': build_rpg,
}


def export_one(key, preview):
    reset_scene()
    define_materials(PAL)
    Part.bevel_min = 0.008
    w = MODELS[key]()
    w.root.build()
    tris = tri_count(w.root)
    if preview:
        os.makedirs('/tmp/art', exist_ok=True)
        render_preview('/tmp/art/weapon_%s.png' % key, (-1.0, 0.45, -1.15) if key != 'rpg' else (-1.7, 0.7, -1.7), (0, -0.02, -0.25 if key != 'rpg' else -0.2),
                       size=(1000, 560), lens=50)
        for o in [o for o in bpy.context.scene.objects if o.type in ('CAMERA', 'LIGHT')]:
            bpy.data.objects.remove(o)
    path = os.path.join(models_dir(), 'weapon_%s.glb' % key)
    size = export_glb(path)
    print('WEAPON %s: %d tris, %d bytes' % (key, tris, size))


if __name__ == '__main__':
    args = argv_after_dashes()
    keys = [a for a in args if a in MODELS] or list(MODELS)
    for k in keys:
        export_one(k, '--preview' in args)
