"""Soldados de infantería (EE.UU. y Rusia) -> public/assets/models/soldier_us.glb, soldier_ru.glb

    blender -b -P tools/blender/soldier.py                 # exporta ambos
    blender -b -P tools/blender/soldier.py -- --preview     # además renderiza /tmp/art/soldier_*.png

Jerarquía de nodos (nombres estables; ver tools/blender/README.md):

    soldier (raíz, en los pies)
    └─ pelvis            pivote en la cadera (y=0.92)
       ├─ legL / legR    pivote en la cadera; rotación X = zancada
       └─ upper          torso + mochila (pivote y=0.92)
          └─ aim         pivote en el cuello/hombros (y=1.42); rotación X = pitch
             ├─ head     pivote y=1.67
             ├─ gunMount fusil en pose de disparo (se oculta con el RPG)
             └─ rpg      lanzacohetes al hombro (oculto por defecto en el cliente)
"""
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from common_chars import (Node, Part, define_materials, export_glb, models_dir, reset_scene,
                          render_preview, tri_count, argv_after_dashes)

HIP_Y = 0.92
LOOKS = {
    'us': dict(
        uni=0x5b6748, camo_a=0x6f7f86, camo_b=0x3f4a37, pants=0x56603f, pants_dark=0x434b33,
        vest=0x3f566b, vest_dark=0x2c3d4f, helm=0x4a5640, helm_band=0x3a4331, pack=0x4a5a63, pack_dark=0x35434a,
        roll=0x6b7550, band=0x3b82f6, mask=None, boot=0x3a2f24, glove=0x2d2d2b, belt=0x2e2f2a,
    ),
    'ru': dict(
        uni=0x73684f, camo_a=0x8a8672, camo_b=0x50483a, pants=0x655d49, pants_dark=0x4d4738,
        vest=0x4b4a44, vest_dark=0x33322e, helm=0x6a6d64, helm_band=0x4f5249, pack=0x5a4a37, pack_dark=0x40352a,
        roll=0x6a6246, band=0xef4444, mask=0x232323, boot=0x1f1a16, glove=0x2a2420, belt=0x2a2824,
    ),
}


def palette(L):
    return {
        'uni': L['uni'], 'camo_a': L['camo_a'], 'camo_b': L['camo_b'],
        'pants': L['pants'], 'pants_dark': L['pants_dark'],
        'vest': L['vest'], 'vest_dark': L['vest_dark'], 'helm': L['helm'], 'helm_band': L['helm_band'],
        'pack': L['pack'], 'pack_dark': L['pack_dark'], 'roll': L['roll'], 'belt': L['belt'],
        'glow_band': (L['band'], 0.5), 'boot': L['boot'], 'sole': 0x151515, 'glove': L['glove'],
        'skin': 0xc99a76, 'skin_dark': 0xb08460, 'goggle': (0x16181a, 0.2), 'lens': (0x4a7a9a, 0.15),
        'metal': (0x6b6f73, 0.5), 'gun_dark': (0x23262a, 0.6), 'gun_metal': (0x3a3e43, 0.5), 'gun_wood': 0x6b4a2b,
        'mask': L['mask'] or 0x232323, 'rpg_body': 0x4b5320, 'rpg_head': 0x5a5f3a, 'rpg_dark': 0x2c2f22,
    }


def camo(part, L, rnd, boxes):
    """boxes: [(centro, tamaño)] superficies donde pegar manchas de camuflaje (grosor pequeño)."""
    for (c, s) in boxes:
        for _ in range(3):
            ox, oy = (rnd.random() - 0.5) * s[0] * 0.8, (rnd.random() - 0.5) * s[1] * 0.8
            w, h = 0.04 + rnd.random() * 0.05, 0.05 + rnd.random() * 0.07
            m = 'camo_a' if rnd.random() < 0.5 else 'camo_b'
            part.box((c[0] + ox, c[1] + oy, c[2]), (min(w, s[0]), min(h, s[1]), s[2]), m)


def build_leg(name, sx, L, rnd, parent):
    x0 = sx * 0.115
    p = Part(name, (x0, HIP_Y, 0), parent)
    p.off = Vector((x0, 0, 0))
    # muslo + pantorrilla
    p.beam((0, 0.91, 0), (0, 0.50, 0), 0.19, 0.23, 0.165, 0.19, 'pants', bevel=0.012)
    p.beam((0, 0.50, 0), (0, 0.17, 0), 0.165, 0.19, 0.125, 0.15, 'pants', bevel=0.01)
    p.box((0, 0.50, -0.105), (0.12, 0.11, 0.045), 'vest_dark', bevel=0.012)       # rodillera
    p.box((0, 0.20, 0.0), (0.145, 0.05, 0.16), 'pants_dark')                       # peto de bota
    # bolsillo cargo + solapa
    p.box((sx * 0.1, 0.68, 0.0), (0.04, 0.16, 0.14), 'pants_dark', bevel=0.008)
    p.box((sx * 0.1, 0.755, 0.0), (0.045, 0.03, 0.145), 'pants', bevel=0.005)
    # bota
    p.box((0, 0.13, 0.0), (0.135, 0.12, 0.165), 'boot', bevel=0.012)
    p.frustum((0, 0.05, -0.055), (0.13, 0.16), (0.145, 0.30), 0.10, 'boot', bevel=0.012)
    p.box((0, 0.012, -0.05), (0.155, 0.026, 0.315), 'sole', bevel=0.004)
    p.box((0, 0.012, 0.075), (0.15, 0.026, 0.05), 'sole')
    camo(p, L, rnd, [((sx * 0.0, 0.72, -0.112), (0.15, 0.3, 0.02)),
                      ((sx * 0.0, 0.34, -0.092), (0.12, 0.28, 0.02)),
                      ((sx * 0.0, 0.72, 0.112), (0.15, 0.3, 0.02))])
    return p


def build_soldier(team):
    L = LOOKS[team]
    rnd = random.Random(7 if team == 'us' else 11)
    reset_scene()
    define_materials(palette(L))
    Part.bevel_min = 0.05
    root = Part('soldier', (0, 0, 0))
    pelvis = Part('pelvis', (0, HIP_Y, 0), root)
    legL = build_leg('legL', -1, L, rnd, pelvis)
    legR = build_leg('legR', 1, L, rnd, pelvis)

    # ------------------------------------------------------------------ torso
    up = Part('upper', (0, HIP_Y, 0), pelvis)
    up.beam((0, 0.86, 0), (0, 1.0, 0), 0.34, 0.22, 0.36, 0.23, 'pants', bevel=0.01)
    up.box((0, 0.995, 0), (0.385, 0.065, 0.265), 'belt', bevel=0.01)
    up.box((0, 0.995, -0.136), (0.075, 0.055, 0.02), 'metal', bevel=0.005)
    for sx in (-1, 1):
        up.box((sx * 0.205, 0.975, -0.02), (0.05, 0.09, 0.11), 'vest_dark', bevel=0.008)
    up.box((0, 0.97, 0.15), (0.21, 0.07, 0.045), 'vest_dark', bevel=0.008)
    up.box((0.215, 0.85, 0.03), (0.04, 0.15, 0.075), 'gun_dark', bevel=0.008)          # funda
    rings = []
    for y, rx, rz in ((0.97, 0.165, 0.11), (1.18, 0.2, 0.125), (1.37, 0.24, 0.125), (1.43, 0.15, 0.10)):
        rings += up.ring_pts(y, rx, rz, 8)
    up.hull(rings, 'uni', bevel=0.01)
    up.box((0, 1.43, 0.0), (0.2, 0.04, 0.17), 'uni', bevel=0.008)                        # cuello de la camisa
    # chaleco táctico
    up.box((0, 1.21, -0.147), (0.35, 0.36, 0.07), 'vest', bevel=0.02)
    up.box((0, 1.21, 0.143), (0.35, 0.36, 0.07), 'vest', bevel=0.02)
    up.box((0, 1.03, 0), (0.42, 0.11, 0.285), 'vest', bevel=0.015)                       # faja
    for sx in (-1, 1):
        up.box((sx * 0.13, 1.40, 0), (0.075, 0.03, 0.28), 'vest', bevel=0.006)             # tirantes
        up.box((sx * 0.215, 1.22, 0.0), (0.045, 0.30, 0.2), 'vest', bevel=0.01)
        up.box((sx * 0.26, 1.395, 0), (0.1, 0.05, 0.11), 'uni', bevel=0.012)               # hombrera
    for i, x in enumerate((-0.105, 0.0, 0.105)):
        up.box((x, 1.12, -0.2), (0.09, 0.14, 0.05), 'vest_dark', bevel=0.01)             # cargadores
        up.box((x, 1.195, -0.2), (0.095, 0.03, 0.055), 'vest', bevel=0.005)
    up.box((0.0, 1.30, -0.19), (0.2, 0.08, 0.04), 'vest_dark', bevel=0.008)               # pouch de radio
    up.box((-0.17, 1.30, -0.185), (0.05, 0.07, 0.04), 'metal', bevel=0.006)
    up.sphere((0.2, 1.05, -0.17), 0.04, 'rpg_body', seg=6, rings=4)                          # granada
    # mochila
    up.box((0, 1.22, 0.255), (0.32, 0.38, 0.17), 'pack', bevel=0.03)
    up.box((0, 1.405, 0.255), (0.31, 0.05, 0.18), 'pack_dark', bevel=0.012)
    up.box((0, 1.07, 0.335), (0.25, 0.15, 0.07), 'pack_dark', bevel=0.012)
    for sx in (-1, 1):
        up.box((sx * 0.185, 1.18, 0.255), (0.06, 0.2, 0.11), 'pack_dark', bevel=0.012)
        up.box((sx * 0.1, 1.22, 0.343), (0.035, 0.3, 0.012), 'belt')
    up.cyl((0, 1.46, 0.27), 0.055, 0.34, 'x', 'roll', seg=8)                                   # colchoneta
    up.box((0, 1.46, 0.27), (0.02, 0.08, 0.2), 'belt')

    # ------------------------------------------------------------------ aim: cabeza, brazos, armas
    aim = Part('aim', (0, 1.42, 0), up)
    aim.cyl((0, 1.475, 0.0), 0.05, 0.1, 'y', 'skin', seg=8)                                # cuello
    S_R, E_R, H_R = Vector((0.235, 1.37, 0.0)), Vector((0.235, 1.13, -0.07)), Vector((0.15, 1.25, -0.255))
    S_L, E_L, H_L = Vector((-0.235, 1.37, 0.0)), Vector((-0.2, 1.17, -0.26)), Vector((0.12, 1.30, -0.5))
    for (S, E, H, sx) in ((S_R, E_R, H_R, 1), (S_L, E_L, H_L, -1)):
        aim.beam(S, E, 0.115, 0.115, 0.1, 0.1, 'uni', side=(1, 0, 0), bevel=0.01)
        aim.beam(E, H, 0.1, 0.1, 0.085, 0.085, 'uni', side=(0, 1, 0), bevel=0.008)
        aim.sphere(E, 0.055, 'vest_dark', seg=6, rings=4, scale=(1, 1, 1))                   # codera
        P = lambda t: S + (E - S) * t
        aim.beam(P(0.36), P(0.62), 0.128, 0.128, 0.126, 0.126, 'glow_band', side=(1, 0, 0))   # brazalete de equipo
        # camuflaje en mangas
        for t in (0.2, 0.8):
            c = P(t)
            aim.box((c.x + sx * 0.052, c.y, c.z), (0.015, 0.06, 0.07), 'camo_a' if t < 0.5 else 'camo_b')
        aim.box((H.x, H.y, H.z), (0.088, 0.08, 0.095), 'glove', bevel=0.012)                   # guante
        d = (H - E).normalized()
        aim.box((H.x + (-sx * 0.045 if sx > 0 else 0.0), H.y + 0.01, H.z + 0.01), (0.035, 0.035, 0.07), 'glove', bevel=0.006)
    # --- cabeza
    head = Part('head', (0, 1.67, 0), aim)
    head.off = Vector((0, -0.045, 0))
    head.box((0, 1.655, -0.008), (0.17, 0.215, 0.19), 'skin', bevel=0.022)
    head.box((0, 1.64, -0.112), (0.034, 0.05, 0.03), 'skin_dark', bevel=0.006)             # nariz
    for sx in (-1, 1):
        head.box((sx * 0.09, 1.65, 0.0), (0.02, 0.05, 0.04), 'skin_dark')                    # orejas
        head.box((sx * 0.121, 1.715, -0.005), (0.016, 0.03, 0.09), 'metal')                  # riel del casco
        head.box((sx * 0.095, 1.6, -0.02), (0.012, 0.075, 0.02), 'helm_band')                # barboquejo
    head.box((0, 1.60, -0.01), (0.11, 0.012, 0.19), 'helm_band')
    if L['mask']:
        head.box((0, 1.615, -0.012), (0.18, 0.09, 0.2), 'mask', bevel=0.012)                 # pasamontañas
        head.box((0, 1.69, -0.1), (0.18, 0.05, 0.03), 'goggle', bevel=0.008)
    else:
        head.box((0, 1.575, -0.065), (0.075, 0.025, 0.07), 'skin_dark', bevel=0.006)           # mentón/mentonera
        head.box((0, 1.69, -0.1), (0.18, 0.05, 0.035), 'goggle', bevel=0.008)                 # gafas
        for sx in (-1, 1):
            head.box((sx * 0.045, 1.69, -0.118), (0.06, 0.035, 0.012), 'lens')
    # casco
    pts = (head.ring_pts(1.71, 0.118, 0.125, 8, z0=-0.005) + head.ring_pts(1.775, 0.108, 0.115, 8, z0=0.0)
           + head.ring_pts(1.81, 0.07, 0.08, 6, z0=0.005) + head.ring_pts(1.635, 0.108, 0.07, 8, z0=0.075)
           + head.ring_pts(1.71, 0.125, 0.145, 8, z0=0.01))
    head.hull(pts, 'helm', bevel=0.01)
    head.box((0, 1.715, 0.0), (0.246, 0.025, 0.285), 'helm_band', bevel=0.006)          # funda/cinta del casco
    head.box((0, 1.765, -0.125), (0.05, 0.045, 0.025), 'metal', bevel=0.005)            # soporte NVG
    head.box((0, 1.81, 0.0), (0.12, 0.012, 0.15), 'helm_band')

    # --- fusil (3ª persona)
    gun = Part('gunMount', (0.15, 1.36, -0.2), aim)
    gun.off = Vector(gun.pivot)
    gun.box((0, 0, -0.02), (0.06, 0.1, 0.30), 'gun_dark', bevel=0.006)
    gun.box((0, -0.005, -0.28), (0.068, 0.075, 0.27), 'gun_wood' if team == 'ru' else 'gun_metal', bevel=0.006)
    gun.cyl((0, 0.015, -0.55), 0.012, 0.3, 'z', 'gun_metal', seg=6)
    gun.cyl((0, 0.015, -0.72), 0.018, 0.06, 'z', 'gun_dark', seg=6)
    gun.box((0, 0.07, -0.05), (0.03, 0.035, 0.22), 'gun_metal', bevel=0.004)
    gun.box((0, 0.045, -0.72), (0.012, 0.045, 0.012), 'gun_metal')
    gun.box((0, -0.125, -0.06), (0.04, 0.17, 0.06), 'gun_dark', bevel=0.005, rot=(14, 0, 0))
    gun.box((0, -0.105, 0.1), (0.04, 0.11, 0.05), 'gun_dark', bevel=0.005, rot=(-15, 0, 0))
    gun.box((0, -0.015, 0.205), (0.045, 0.085, 0.16), 'gun_wood' if team == 'ru' else 'gun_dark', bevel=0.006)
    gun.box((0, -0.015, 0.29), (0.05, 0.1, 0.02), 'gun_dark')
    # --- RPG (el cliente lo oculta salvo cuando se usa el lanzacohetes)
    rpg = Part('rpg', (0.2, 1.47, -0.28), aim)
    rpg.off = Vector(rpg.pivot)
    rpg.cyl((0, 0, -0.1), 0.062, 0.95, 'z', 'rpg_body', seg=12)
    rpg.cyl((0, 0, 0.42), 0.062, 0.12, 'z', 'rpg_dark', seg=12, r2=0.09)
    rpg.cyl((0, 0, -0.64), 0.04, 0.2, 'z', 'rpg_head', seg=10, r2=0.09)
    rpg.cyl((0, 0, -0.77), 0.0, 0.07, 'z', 'rpg_head', seg=10, r2=0.04)
    rpg.box((0, 0.085, -0.15), (0.03, 0.04, 0.12), 'rpg_dark', bevel=0.004)
    rpg.box((0, -0.095, 0.0), (0.035, 0.1, 0.045), 'gun_dark', bevel=0.005)
    rpg.box((0, -0.085, -0.3), (0.035, 0.09, 0.045), 'gun_dark', bevel=0.005)

    for nd in root.walk():
        pass
    return root


def build_and_export(team, preview):
    root = build_soldier(team)
    root.build()
    tris = tri_count(root)
    path = os.path.join(models_dir(), 'soldier_%s.glb' % team)
    if preview:
        bpy.data.objects['rpg'].hide_render = True
        os.makedirs('/tmp/art', exist_ok=True)
        render_preview('/tmp/art/soldier_%s_front.png' % team, (1.7, 1.55, -2.7), (0, 0.95, 0), size=(700, 900), lens=45)
        for o in [o for o in bpy.context.scene.objects if o.type in ('CAMERA', 'LIGHT')]:
            bpy.data.objects.remove(o)
        render_preview('/tmp/art/soldier_%s_back.png' % team, (-1.9, 1.5, 2.8), (0, 0.95, 0), size=(700, 900), lens=45)
    if preview:
        bpy.data.objects['rpg'].hide_render = False
    # (la preview crea cámara/luces: se retiran antes de exportar)
    for o in [o for o in bpy.context.scene.objects if o.type in ('CAMERA', 'LIGHT')]:
        bpy.data.objects.remove(o)
    size = export_glb(path)
    print('SOLDIER %s: %d tris, %d bytes -> %s' % (team, tris, size, path))
    return tris, size


if __name__ == '__main__':
    preview = '--preview' in argv_after_dashes()
    teams = [a for a in argv_after_dashes() if a in LOOKS] or list(LOOKS)
    for t in teams:
        build_and_export(t, preview)
