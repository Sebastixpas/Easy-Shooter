"""Utilidades compartidas para modelar personajes y armas de EASY-SHOOTER con bmesh.

Se usa SOLO dentro de Blender (`blender -b -P tools/blender/soldier.py`).

Convención: toda la geometría se escribe en coordenadas de three.js
(x derecha, y arriba, -z hacia delante) y en ESPACIO DEL MODELO (absolutas).
Al construir, cada `Part` resta su pivote y convierte a Z-up de Blender
(x, y, z)_three -> (x, -z, y)_blender (rotación propia, no invierte caras); el
exportador glTF (Y-up) lo devuelve a las coordenadas de three.js.

Materiales: Principled BSDF con color base plano (sin texturas). Los nombres que
empiezan por `glow_` se renderizan sin iluminación (MeshBasicMaterial) en el cliente.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

# --------------------------------------------------------------------------- materiales
_MATS = {}


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(h):
    r, g, b = ((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), 1.0)


def define_materials(palette):
    """palette: {nombre: 0xRRGGBB | (0xRRGGBB, rugosidad)}"""
    for name, spec in palette.items():
        hx, rough = (spec if isinstance(spec, tuple) else (spec, 0.75))
        m = _MATS.get(name) or bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = hex_rgba(hx)
        b.inputs['Roughness'].default_value = rough
        b.inputs['Metallic'].default_value = 0.0
        m.diffuse_color = hex_rgba(hx)
        m.use_backface_culling = True
        _MATS[name] = m


# --------------------------------------------------------------------------- conversión
def to_bl(v):
    return Vector((v[0], -v[2], v[1]))


def V(*a):
    return Vector(a if len(a) == 3 else a[0])


def _frame(u, side=None):
    """Base ortonormal (side, t, u) con u = eje del miembro."""
    u = Vector(u).normalized()
    if side is None:
        side = u.cross(Vector((0, 1, 0)))
        if side.length < 1e-4:
            side = Vector((1, 0, 0))
    side = Vector(side)
    side = (side - u * side.dot(u)).normalized()
    t = u.cross(side).normalized()
    return side, t, u


# --------------------------------------------------------------------------- nodos
class Node:
    """Nodo vacío (Empty). `pivot` en espacio del modelo."""

    def __init__(self, name, pivot=(0, 0, 0), parent=None):
        self.name = name
        self.pivot = Vector(pivot)
        self.parent = parent
        self.children = []
        self.obj = None
        if parent is not None:
            parent.children.append(self)

    def make_object(self):
        self.obj = bpy.data.objects.new(self.name, None)
        self.obj.empty_display_type = 'PLAIN_AXES'
        self.obj.empty_display_size = 0.03
        bpy.context.scene.collection.objects.link(self.obj)
        return self.obj

    def build(self):
        self.make_object()
        if self.parent is not None:
            self.obj.parent = self.parent.obj
            self.obj.location = to_bl(self.pivot - self.parent.pivot)
        else:
            self.obj.location = to_bl(self.pivot)
        for c in self.children:
            c.build()

    def walk(self):
        yield self
        for c in self.children:
            yield from c.walk()


class Part(Node):
    """Nodo con malla. Los métodos primitivos añaden geometría (coords de modelo)."""

    def __init__(self, name, pivot=(0, 0, 0), parent=None):
        super().__init__(name, pivot, parent)
        self.bm = bmesh.new()
        self.slots = []
        self.off = Vector((0, 0, 0))   # desplazamiento global opcional de todo lo que se añada

    # -- infraestructura
    def _mi(self, mat):
        if mat not in self.slots:
            self.slots.append(mat)
        return self.slots.index(mat)

    def _emit(self, t, mat, mirror=False):
        mi = self._mi(mat)
        for flip in ((False, True) if mirror else (False,)):
            vm = {}
            for v in t.verts:
                co = v.co.copy() + self.off
                if flip:
                    co.x = -co.x
                vm[v] = self.bm.verts.new(co)
            for f in t.faces:
                vs = [vm[v] for v in f.verts]
                if flip:
                    vs.reverse()
                try:
                    nf = self.bm.faces.new(vs)
                except ValueError:
                    continue
                nf.material_index = mi
                nf.smooth = False
        t.free()

    bevel_min = 0.0   # no biselar piezas cuya dimensión mínima sea menor (ahorra triángulos)

    def _bevel(self, t, w, dims=None):
        if w <= 0:
            return
        if dims:
            md = min(d for d in dims if d > 1e-6)
            if md < self.bevel_min:
                return
            w = min(w, 0.4 * md)
        bmesh.ops.bevel(t, geom=list(t.edges), offset=w, segments=1, affect='EDGES', profile=0.5)

    @staticmethod
    def _xf(t, rot, c):
        m = Matrix.Translation(c)
        if rot:
            m = m @ Euler([math.radians(a) for a in rot], 'XYZ').to_matrix().to_4x4()
        bmesh.ops.transform(t, matrix=m, verts=t.verts)

    # -- primitivas
    def box(self, c, s, mat, bevel=0.0, rot=None, mirror=False):
        t = bmesh.new()
        bmesh.ops.create_cube(t, size=1.0)
        bmesh.ops.scale(t, vec=Vector(s), verts=t.verts)
        self._bevel(t, bevel, s)
        self._xf(t, rot, Vector(c))
        self._emit(t, mat, mirror)

    def frustum(self, c, top, bot, h, mat, bevel=0.0, rot=None, dz_top=0.0, dy_top=0.0, mirror=False):
        """Caja con distinta sección arriba (top=(w,d)) y abajo (bot=(w,d)); altura h."""
        t = bmesh.new()
        bmesh.ops.create_cube(t, size=1.0)
        for v in t.verts:
            if v.co.y > 0:
                v.co = Vector((v.co.x * top[0], h / 2 + dy_top, v.co.z * top[1] + dz_top))
            else:
                v.co = Vector((v.co.x * bot[0], -h / 2, v.co.z * bot[1]))
        self._bevel(t, bevel, (min(top[0], bot[0]), h, min(top[1], bot[1])))
        self._xf(t, rot, Vector(c))
        self._emit(t, mat, mirror)

    def cyl(self, c, r, length, axis, mat, seg=10, r2=None, bevel=0.0, rot=None, scale=(1, 1), mirror=False):
        """Cilindro/cono. r en el extremo -eje, r2 en el +eje. axis: 'x'|'y'|'z'. scale=(a,b) estira la sección."""
        r2 = r if r2 is None else r2
        t = bmesh.new()
        bmesh.ops.create_cone(t, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r2, depth=length)
        for v in t.verts:
            v.co.x *= scale[0]
            v.co.y *= scale[1]
        if axis == 'x':
            bmesh.ops.rotate(t, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, 'Y'), verts=t.verts)
        elif axis == 'y':
            bmesh.ops.rotate(t, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-90), 3, 'X'), verts=t.verts)
        self._bevel(t, bevel, (min(r, r2) * 2, length))
        self._xf(t, rot, Vector(c))
        self._emit(t, mat, mirror)

    def sphere(self, c, r, mat, seg=8, rings=6, scale=(1, 1, 1), mirror=False):
        t = bmesh.new()
        bmesh.ops.create_uvsphere(t, u_segments=seg, v_segments=rings, radius=r)
        for v in t.verts:
            v.co = Vector((v.co.x * scale[0], v.co.z * scale[1], v.co.y * scale[2]))
        self._xf(t, None, Vector(c))
        self._emit(t, mat, mirror)

    def hull(self, pts, mat, bevel=0.0, mirror=False, dissolve=True):
        t = bmesh.new()
        for p in pts:
            t.verts.new(Vector(p))
        res = bmesh.ops.convex_hull(t, input=list(t.verts))
        dead = list({id(g): g for g in res['geom_interior'] + res['geom_unused']}.values())
        dead = [g for g in dead if isinstance(g, bmesh.types.BMVert)]
        if dead:
            bmesh.ops.delete(t, geom=dead, context='VERTS')
        if dissolve:
            bmesh.ops.dissolve_limit(t, angle_limit=math.radians(1.5), verts=list(t.verts), edges=list(t.edges))
        bmesh.ops.recalc_face_normals(t, faces=list(t.faces))
        if bevel > 0:
            ds = [max(v.co[i] for v in t.verts) - min(v.co[i] for v in t.verts) for i in range(3)]
            self._bevel(t, bevel, ds)
        self._emit(t, mat, mirror)

    def beam(self, a, b, w0, t0, w1=None, t1=None, mat='dark', side=None, bevel=0.0, mirror=False):
        """Prisma rectangular entre los puntos a y b. (w,t) = ancho (eje side) y grosor en cada extremo."""
        w1 = w0 if w1 is None else w1
        t1 = t0 if t1 is None else t1
        a, b = Vector(a), Vector(b)
        sd, tt, _ = _frame(b - a, side)
        pts = []
        for p, w, th in ((a, w0, t0), (b, w1, t1)):
            for sx in (-1, 1):
                for st in (-1, 1):
                    pts.append(p + sd * (sx * w / 2) + tt * (st * th / 2))
        self.hull(pts, mat, bevel=bevel, mirror=mirror)

    def ring_pts(self, y, rx, rz, n=8, z0=0.0, x0=0.0):
        return [Vector((x0 + math.cos(2 * math.pi * i / n + math.pi / n) * rx, y,
                        z0 + math.sin(2 * math.pi * i / n + math.pi / n) * rz)) for i in range(n)]

    # -- construcción
    def build(self):
        bm = self.bm
        if bm.faces:
            bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
            bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
            for v in bm.verts:
                v.co = to_bl(v.co - self.pivot)
            me = bpy.data.meshes.new(self.name)
            bm.to_mesh(me)
            for m in self.slots:
                me.materials.append(_MATS[m])
            for p in me.polygons:
                p.use_smooth = False
            self.obj = bpy.data.objects.new(self.name, me)
            bpy.context.scene.collection.objects.link(self.obj)
            if self.parent is not None:
                self.obj.parent = self.parent.obj
                self.obj.location = to_bl(self.pivot - self.parent.pivot)
            else:
                self.obj.location = to_bl(self.pivot)
            for c in self.children:
                c.build()
        else:
            Node.build(self)
        bm.free()


# --------------------------------------------------------------------------- escena / exportación
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _MATS.clear()


def tri_count(root):
    n = 0
    for nd in root.walk():
        if nd.obj is not None and nd.obj.type == 'MESH':
            me = nd.obj.data
            me.calc_loop_triangles()
            n += len(me.loop_triangles)
    return n


def export_glb(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', export_yup=True, export_apply=True,
        export_normals=False, export_texcoords=False, export_colors=False,
        export_cameras=False, export_lights=False, export_animations=False,
        export_skins=False, export_extras=False, export_materials='EXPORT',
    )
    return os.path.getsize(path)


def repo_root():
    here = os.path.dirname(os.path.abspath(__file__))
    return os.path.dirname(os.path.dirname(here))


def models_dir():
    return os.path.join(repo_root(), 'public', 'assets', 'models')


def argv_after_dashes():
    return sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


# --------------------------------------------------------------------------- previsualización
def render_preview(path, loc, target, size=(900, 700), lens=50, sun=(0.9, -0.6, 1.1), ortho=None, bg=0.18):
    """Render EEVEE de la escena actual. loc/target en coords three.js."""
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.film_transparent = False
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (bg, bg * 1.05, bg * 1.2, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
    sc.world = w
    cd = bpy.data.cameras.new('cam')
    cd.lens = lens
    if ortho:
        cd.type = 'ORTHO'
        cd.ortho_scale = ortho
    cam = bpy.data.objects.new('cam', cd)
    sc.collection.objects.link(cam)
    cam.location = to_bl(loc)
    d = to_bl(target) - cam.location
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam
    for i, (e, col, rot) in enumerate(((3.2, (1, .95, .88), (50, 0, 35)), (1.4, (.7, .8, 1), (60, 0, -120)))):
        ld = bpy.data.lights.new('sun%d' % i, 'SUN')
        ld.energy = e
        ld.color = col
        lo = bpy.data.objects.new('sun%d' % i, ld)
        lo.rotation_euler = [math.radians(a) for a in rot]
        sc.collection.objects.link(lo)
    sc.view_settings.view_transform = 'Standard'
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
