"""Jeep y tanque (EE.UU. / Rusia) -> public/assets/models/{jeep,tank}_{us,ru}.glb

    blender -b -P tools/blender/vehicles.py [-- salida_dir]

Ejes del juego: Y arriba, frente = -Z, +X derecha (mismos pivotes que usaba el código con primitivas).
Nodos (nombres estables, los busca public/js/vehicles.js):
  jeep: body > {jeep_hull, wheel_0..3 (centro de rueda; giran en X), mg (pivote Y) > {mg_stand, mgP (pivote X) > {mg_gun, mgMuzzle}}, seatCam_0, seatCam_1}
  tank: body > {tank_hull, wheel_0..9, turret (pivote Y) > {tank_turret, gun (pivote X) > {tank_gun, muzzle}, mg > {mg_stand, mgP > {mg_gun, mgMuzzle}}}}
"""
import os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from world_lib import *

OUT = (argv_after_dashes() or [os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'assets', 'models')])[0]
os.makedirs(OUT, exist_ok=True)

TEAMS = {
    'us': dict(hull=0x59653f, hull2=0x4a5535, dark=0x25282a, metal=0x40454a, stripe=0x2f6fd0, star=0xf2f2f2, glass=0x86a9bf, canvas=0x6d7050, light=0xffe9a8),
    'ru': dict(hull=0x76705a, hull2=0x5f6350, dark=0x232628, metal=0x3f4448, stripe=0xd32f2f, star=0xd32f2f, glass=0x86a9bf, canvas=0x6e6858, light=0xffe9a8),
}
STAR = []
for i in range(10):
    a = math.pi / 2 + i * math.pi / 5
    r = 1.0 if i % 2 == 0 else 0.42
    STAR.append((math.cos(a) * r, -math.sin(a) * r))     # (x, z) visto desde arriba, punta hacia -z


def star_decal(mb, c, size, col, rot_y=0.0):
    pts = [(c[0] + (x * math.cos(rot_y) - z * math.sin(rot_y)) * size, c[2] + (x * math.sin(rot_y) + z * math.cos(rot_y)) * size) for x, z in STAR]
    mb.extrude(pts, 'y', c[1], c[1] + 0.025, col)


def build_jeep(team):
    P = TEAMS[team]
    reset_scene()
    root = empty('jeep')
    body = empty('body', parent=root)
    hull = MB()
    ol, ol2, dk, mt = hexc(P['hull']), hexc(P['hull2']), hexc(P['dark']), hexc(P['metal'])
    gl, st, lt = hexc(P['glass']), hexc(P['stripe']), hexc(P['light'])
    # chasis y bajos
    hull.box((0, 0.62, 0.05), (1.5, 0.28, 4.0), dk)
    hull.box((0, 0.5, -1.35), (0.18, 0.18, 0.18), mt)           # eje delantero (visual)
    hull.cyl((0, 0.45, -1.35), 0.09, 1.9, mt, axis='x', seg=6)
    hull.cyl((0, 0.45, 1.35), 0.09, 1.9, mt, axis='x', seg=6)
    # tina de la carrocería
    hull.box((0, 0.98, 0.45), (1.9, 0.62, 3.0), ol, bevel=0.07)
    hull.box((0, 1.28, 0.45), (1.72, 0.06, 2.7), ol2)            # reborde
    hull.box((0, 0.99, 0.25), (1.62, 0.5, 2.5), dk, rot=None)     # interior oscuro (asoma sobre el piso)
    hull.box((0, 1.31, 0.45), (1.5, 0.02, 2.4), dk)
    # capó con inclinación
    hull.box((0, 1.14, -1.4), (1.76, 0.36, 1.45), ol, bevel=0.06, taper=(0.94, 0.98))
    hull.box((0, 1.34, -1.4), (1.3, 0.05, 1.2), ol2)             # tapa del capó
    hull.box((0, 0.98, -2.1), (1.7, 0.55, 0.14), ol, bevel=0.05)  # frontal
    hull.box((0, 1.02, -2.2), (1.2, 0.34, 0.06), dk)              # parrilla
    for i in range(-2, 3):
        hull.box((i * 0.22, 1.02, -2.24), (0.05, 0.3, 0.03), mt)
    hull.box((0, 0.7, -2.25), (1.9, 0.12, 0.2), mt, bevel=0.03)   # parachoques
    hull.box((0, 0.72, 2.12), (1.9, 0.12, 0.16), mt, bevel=0.03)
    for sx in (-1, 1):
        hull.cyl((sx * 0.68, 1.2, -2.2), 0.16, 0.1, lt, axis='z', seg=8)       # faros
        hull.cyl((sx * 0.68, 1.2, -2.17), 0.2, 0.06, mt, axis='z', seg=8)
        hull.box((sx * 0.86, 0.9, 2.18), (0.2, 0.12, 0.05), hexc(0xb03030))   # pilotos
        # guardabarros delanteros y traseros (arcos)
        for zc, ln in ((-1.35, 1.1), (1.35, 1.1)):
            hull.box((sx * 1.04, 1.07, zc), (0.42, 0.1, ln), ol, bevel=0.03)
            hull.box((sx * 1.2, 0.86, zc), (0.1, 0.38, ln * 0.95), ol, bevel=0.03)
        hull.box((sx * 1.0, 0.46, 0.05), (0.14, 0.1, 3.2), mt)                 # estribo
        # espejo + faldón
        hull.box((sx * 0.98, 1.72, -0.55), (0.06, 0.2, 0.14), dk)
        # bidón en un lateral
    hull.box((0.93, 1.12, 1.55), (0.22, 0.46, 0.4), hexc(0x4b5a3a), bevel=0.03)
    hull.box((0.93, 1.38, 1.55), (0.12, 0.05, 0.14), mt)
    hull.box((-0.93, 1.12, 1.45), (0.2, 0.14, 1.0), dk)                          # pala / herramientas
    # franja y estrella del equipo
    hull.box((0, 1.38, -1.4), (0.34, 0.012, 1.1), st)
    hull.box((1.0, 1.11, 0.5), (0.02, 0.12, 2.9), st)
    hull.box((-1.0, 1.11, 0.5), (0.02, 0.12, 2.9), st)
    star_decal(hull, (0.0, 1.372, -1.0), 0.28, hexc(P['star']))
    star_decal(hull, (0.0, 1.31, 1.2), 0.0, hexc(P['star']))
    # asientos
    for sx in (-1, 1):
        hull.box((sx * 0.45, 1.36, 0.2), (0.62, 0.12, 0.6), hexc(0x3a3d34), bevel=0.03)
        hull.box((sx * 0.45, 1.72, 0.52), (0.62, 0.62, 0.12), hexc(0x3a3d34), bevel=0.04, rot=(-0.12, 0, 0))
    hull.box((0, 1.34, 1.35), (1.6, 0.1, 0.8), ol2)       # banco trasero
    # parabrisas (marco + cristal inclinado)
    for sx in (-1, 1):
        hull.box((sx * 0.9, 1.65, -0.55), (0.07, 0.62, 0.07), mt, rot=(-0.25, 0, 0))
    hull.box((0, 1.65, -0.55), (1.76, 0.5, 0.04), gl, rot=(-0.25, 0, 0))
    hull.box((0, 1.96, -0.62), (1.84, 0.07, 0.08), mt)
    hull.box((0, 1.36, -0.46), (1.84, 0.09, 0.1), mt)
    # volante y columna
    hull.cyl((-0.45, 1.62, -0.18), 0.2, 0.035, dk, axis='y', seg=10, rot=(-0.9, 0, 0))
    hull.cyl((-0.45, 1.52, -0.3), 0.025, 0.4, mt, axis='y', seg=5, rot=(-0.9, 0, 0))
    hull.box((0.45, 1.42, -0.15), (0.1, 0.1, 0.1), mt)
    # arco de seguridad y soportes de ametralladora
    for sx in (-1, 1):
        hull.box((sx * 0.9, 1.78, 1.0), (0.07, 1.0, 0.07), mt)
        hull.box((sx * 0.9, 1.92, 0.45), (0.06, 0.06, 1.2), mt)
    hull.box((0, 2.26, 1.0), (1.86, 0.07, 0.07), mt)
    hull.box((0, 1.96, 0.47), (0.08, 0.08, 1.0), mt)
    # rueda de repuesto en la parte trasera
    hull.cyl((0, 1.15, 2.28), 0.42, 0.22, hexc(0x181818), axis='z', seg=14)
    hull.cyl((0, 1.15, 2.4), 0.24, 0.05, ol2, axis='z', seg=10)
    hull.box((0, 0.85, 2.18), (0.5, 0.1, 0.16), mt)
    # antena
    hull.cyl((-0.92, 1.9, 1.75), 0.012, 1.6, dk, axis='y', seg=4, r2=0.006)
    hull.cyl((-0.92, 1.1, 1.75), 0.04, 0.2, dk, axis='y', seg=6)
    hull.darken_ground(0.3, 1.5, 0.55)
    hull.build('jeep_hull', body)

    # ruedas (pivote en el centro, giran en X)
    wi = 0
    for z in (-1.35, 1.35):
        for x in (-1.0, 1.0):
            w = MB(pivot=(x, 0.45, z))
            tire = hexc(0x1b1b1b)
            w.cyl((x, 0.45, z), 0.45, 0.36, tire, axis='x', seg=14)
            w.cyl((x, 0.45, z), 0.5, 0.2, tire, axis='x', seg=14)
            side = 1 if x > 0 else -1
            w.cyl((x + side * 0.19, 0.45, z), 0.27, 0.06, hexc(0x8a8d86), axis='x', seg=10)
            w.cyl((x + side * 0.22, 0.45, z), 0.1, 0.05, hexc(0x2c2f30), axis='x', seg=6)
            for k in range(8):
                a = 2 * math.pi * k / 8
                w.box((x, 0.45 + math.cos(a) * 0.46, z + math.sin(a) * 0.46), (0.4, 0.12, 0.14), tire, rot=(a, 0, 0))
            w.build('wheel_%d' % wi, body)
            wi += 1

    # ametralladora (pivote de giro Y 'mg', cabeceo X 'mgP')
    MG = (0, 1.85, 0.6)
    mg = empty('mg', MG, body)
    stand = MB(pivot=MG, parent_pivot=MG)
    stand.cyl((0, 1.55, 0.6), 0.05, 0.6, mt, axis='y', seg=6)
    stand.cyl((0, 1.86, 0.6), 0.12, 0.08, dk, axis='y', seg=8)
    stand.box((0, 1.7, 0.6), (0.34, 0.07, 0.34), mt)
    stand.build('mg_stand', mg)
    mgP = empty('mgP', MG, mg, MG)
    mgp = MB(pivot=MG, parent_pivot=MG)
    mgp.box((0, 1.9, 0.4), (0.15, 0.17, 0.75), dk, bevel=0.02)
    mgp.cyl((0, 1.91, -0.2), 0.035, 0.75, mt, axis='z', seg=6)
    mgp.cyl((0, 1.91, -0.42), 0.06, 0.28, mt, axis='z', seg=6)
    mgp.box((0, 2.1, 0.3), (0.54, 0.36, 0.035), mt)   # escudo
    mgp.box((0, 1.82, 0.62), (0.07, 0.22, 0.07), dk)
    mgp.box((0, 2.0, 0.55), (0.18, 0.1, 0.22), hexc(0x3b4a2a))   # caja de munición
    mgp.build('mg_gun', mgP)
    empty('mgMuzzle', (0, 1.91, -0.55), mgP, MG)
    empty('seatCam_0', (0, 2.6, 0), body)
    empty('seatCam_1', (0, 2.6, 0.6), body)
    return root


def track_points(cy, r, z0, z1, n=10):
    return stadium(z0, z1, cy, r, n)


def build_tank(team):
    P = TEAMS[team]
    reset_scene()
    root = empty('tank')
    body = empty('body', parent=root)
    hull = MB()
    ol, ol2, dk, mt = hexc(P['hull']), hexc(P['hull2']), hexc(P['dark']), hexc(P['metal'])
    st, lt = hexc(P['stripe']), hexc(P['light'])
    trk = hexc(0x24262a)
    # casco: perfil (z, y) extruido en X con glacis inclinado
    prof = [(3.1, 0.45), (3.1, 1.2), (2.7, 1.5), (-1.0, 1.52), (-2.4, 1.5), (-3.2, 0.92), (-3.25, 0.55), (-2.8, 0.42)]
    hull.extrude(prof, 'x', -1.42, 1.42, ol)
    # cubierta del motor (rejillas) y escotillas
    hull.box((0, 1.56, 2.0), (2.2, 0.06, 1.7), ol2)
    for k in range(6):
        hull.box((0, 1.6, 1.3 + k * 0.28), (1.9, 0.03, 0.1), dk)
    hull.box((0.55, 1.58, -1.9), (0.62, 0.1, 0.62), ol2, bevel=0.03)   # escotilla del conductor
    hull.box((0.55, 1.65, -1.9), (0.42, 0.06, 0.42), mt)
    # faros y herramientas
    for sx in (-1, 1):
        hull.box((sx * 1.15, 1.63, -2.55), (0.3, 0.2, 0.26), ol2, bevel=0.03)
        hull.cyl((sx * 1.15, 1.63, -2.7), 0.09, 0.05, lt, axis='z', seg=8)
        hull.cyl((sx * 1.15, 1.63, -2.68), 0.12, 0.04, mt, axis='z', seg=8)
        # guardabarros sobre las orugas
        hull.box((sx * 1.55, 1.3, 0.0), (0.92, 0.07, 5.6), ol, bevel=0.02, taper=None)
        hull.box((sx * 1.55, 1.3, -3.0), (0.92, 0.07, 0.7), ol, rot=(0.42, 0, 0))
        hull.box((sx * 1.55, 1.3, 3.05), (0.92, 0.07, 0.5), ol, rot=(-0.3, 0, 0))
        hull.box((sx * 1.96, 1.0, 0.0), (0.04, 0.54, 5.5), ol2)                       # faldón lateral
        # herramientas, pala, tronco, cables de remolque
        hull.box((sx * 1.55, 1.42, 1.2), (0.12, 0.1, 1.4), hexc(0x5a4a38))
        hull.cyl((sx * 1.55, 1.46, -0.7), 0.1, 1.3, mt, axis='z', seg=6)
        hull.box((sx * 1.7, 1.44, 2.5), (0.34, 0.1, 0.3), dk)
        # escape trasero
        hull.cyl((sx * 0.8, 1.0, 3.2), 0.11, 0.26, dk, axis='z', seg=8)
        # ruedas motriz y guía
        for zc in (-2.6, 2.6):
            hull.cyl((sx * 1.55, 0.6, zc), 0.5, 0.62, mt, axis='x', seg=10)
            hull.cyl((sx * 1.55, 0.6, zc), 0.22, 0.72, dk, axis='x', seg=6)
        # oruga: banda exterior/interior
        outer = track_points(0.58, 0.58, -2.6, 2.6, 8)
        inner = track_points(0.58, 0.5, -2.6, 2.6, 8)
        hull.band(outer, inner, 'x', sx * 1.55 - 0.35, sx * 1.55 + 0.35, trk)
        # eslabones sobre el contorno exterior
        n = len(outer)
        for i in range(0, n, 1):
            (z0_, y0_), (z1_, y1_) = outer[i], outer[(i + 1) % n]
            for t in (0.0, 0.5):
                zz, yy = z0_ + (z1_ - z0_) * t, y0_ + (y1_ - y0_) * t
                ang = math.atan2(y1_ - y0_, z1_ - z0_)
                hull.box((sx * 1.55, yy, zz), (0.74, 0.1, 0.21), hexc(0x16181a), rot=(ang, 0, 0))
        hull.box((sx * 1.55, 1.13, -0.0), (0.76, 0.06, 5.5), trk)            # tramo superior
    # franja del equipo en el casco trasero + estrella en el glacis
    hull.box((0, 1.575, 2.9), (2.84, 0.012, 0.42), st)
    star_decal(hull, (0.0, 1.0, -2.9), 0.0, hexc(P['star']))
    hull.darken_ground(0.2, 1.2, 0.5)
    hull.build('tank_hull', body)

    # ruedas de apoyo (nodos giratorios)
    wi = 0
    for i in range(5):
        for sx in (-1, 1):
            zc = -1.9 + i * 0.95
            w = MB(pivot=(sx * 1.55, 0.5, zc))
            w.cyl((sx * 1.55, 0.5, zc), 0.4, 0.64, hexc(0x2a2d2f), axis='x', seg=10)
            w.cyl((sx * 1.55 + sx * 0.33, 0.5, zc), 0.28, 0.05, hexc(0x6c7066), axis='x', seg=10)
            w.cyl((sx * 1.55 + sx * 0.36, 0.5, zc), 0.08, 0.05, dk, axis='x', seg=6)
            w.build('wheel_%d' % wi, body)
            wi += 1

    # torreta
    T = (0, 1.45, 0.3)
    turret = empty('turret', T, body)
    tm = MB(pivot=T, parent_pivot=T)
    plan = [(-0.9, -1.15), (-0.45, -1.62), (0.45, -1.62), (0.9, -1.15), (1.2, 0.0), (1.05, 1.15), (0.5, 1.5), (-0.5, 1.5), (-1.05, 1.15), (-1.2, 0.0)]
    def ring(s, y):
        return [(T[0] + x * s, T[1] + y, T[2] + z * s + (0.05 if s < 1 else 0)) for x, z in plan]
    tm.loft([ring(1.0, 0.0), ring(0.97, 0.3), ring(0.84, 0.62), ring(0.64, 0.78)], ol)
    # mantelete del cañón
    tm.box((0, 1.87, -1.48 + 0.3 - 0.0), (1.0, 0.62, 0.4), ol2, bevel=0.08)
    tm.cyl((0, 1.87, -1.7), 0.3, 0.2, mt, axis='z', seg=10)
    # cúpula del comandante + escotilla del cargador
    tm.cyl((0.55, 2.33, 0.45), 0.36, 0.2, ol2, axis='y', seg=10)
    tm.cyl((0.55, 2.46, 0.45), 0.3, 0.06, mt, axis='y', seg=10)
    tm.box((0.55, 2.52, 0.2), (0.06, 0.12, 0.06), dk)
    tm.box((-0.6, 2.28, 0.6), (0.55, 0.06, 0.55), ol2, bevel=0.02)
    # periscopios
    for k in (-0.2, 0.0, 0.2):
        tm.box((0.55 + k, 2.45, 0.45 - 0.25), (0.12, 0.07, 0.06), hexc(0x1d2a33))
    # caja de equipo trasera (cesto con carga)
    tm.box((0, 1.98, 1.95), (1.7, 0.5, 0.55), ol2, bevel=0.05)
    for k in range(4):
        tm.box((-0.6 + k * 0.4, 2.0, 2.24), (0.05, 0.42, 0.04), dk)
    tm.box((0, 2.3, 1.95), (1.4, 0.12, 0.4), hexc(0x5a5d4b), bevel=0.03)   # lona enrollada
    # lanzahumos y antena
    for sx in (-1, 1):
        for k in range(3):
            tm.cyl((sx * 1.18, 2.1, 0.0 + k * 0.1 - 0.5 + 0.3), 0.045, 0.3, dk, axis='x', seg=5, rot=None)
    tm.box((0.95, 2.1, 1.65), (0.12, 0.12, 0.12), dk)
    tm.cyl((0.95, 2.85, 1.65), 0.014, 1.4, dk, axis='y', seg=4, r2=0.006)
    # faja de color y estrella en el techo
    star_decal(tm, (-0.1, 2.24, -0.2), 0.34, hexc(P['star']))
    tm.box((1.22, 1.95, 0.0), (0.02, 0.1, 1.5), st)
    tm.box((-1.22, 1.95, 0.0), (0.02, 0.1, 1.5), st)
    tm.darken_ground(1.4, 2.0, 0.8)
    tm.build('tank_turret', turret)

    # cañón: pivote de cabeceo en X
    G = (0, 1.87, -1.3)
    gun = empty('gun', G, turret, T)
    gm = MB(pivot=G, parent_pivot=G)
    gm.cyl((0, 1.87, -1.3 - 1.8), 0.115, 3.6, mt, axis='z', seg=8)
    gm.cyl((0, 1.87, -1.3 - 0.3), 0.17, 0.6, dk, axis='z', seg=8)          # collar
    gm.cyl((0, 1.87, -1.3 - 2.35), 0.16, 0.55, hexc(0x4a4f52), axis='z', seg=8)  # extractor de humos
    gm.cyl((0, 1.87, -1.3 - 3.62), 0.17, 0.3, dk, axis='z', seg=8)          # freno de boca
    gm.box((0, 1.87, -1.3 - 3.62), (0.4, 0.07, 0.3), dk)
    gm.build('tank_gun', gun)
    empty('muzzle', (0, 1.87, -1.3 - 3.9), gun, G)

    # ametralladora
    MG = (-0.6, 2.45, 0.8)
    mg = empty('mg', MG, turret, T)
    ms = MB(pivot=MG, parent_pivot=MG)
    ms.cyl((-0.6, 2.35, 0.8), 0.05, 0.28, mt, axis='y', seg=6)
    ms.box((-0.6, 2.2, 0.8), (0.3, 0.1, 0.3), dk)
    ms.build('mg_stand', mg)
    mgP = empty('mgP', MG, mg, MG)
    mp = MB(pivot=MG, parent_pivot=MG)
    mp.box((-0.6, 2.5, 0.6), (0.12, 0.14, 0.6), dk, bevel=0.02)
    mp.cyl((-0.6, 2.51, 0.0), 0.03, 0.55, mt, axis='z', seg=6)
    mp.box((-0.6, 2.65, 0.55), (0.46, 0.3, 0.03), mt)
    mp.build('mg_gun', mgP)
    empty('mgMuzzle', (-0.6, 2.51, -0.2), mgP, MG)
    return root


def run():
    for team in ('us', 'ru'):
        for kind, fn in (('jeep', build_jeep), ('tank', build_tank)):
            root = fn(team)
            path = os.path.join(OUT, '%s_%s.glb' % (kind, team))
            size = export_glb(path, [root])
            print('VEHICLE', kind, team, 'tris=%d' % tri_count(root), 'bytes=%d' % size)


if __name__ == '__main__':
    run()
