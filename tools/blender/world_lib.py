"""Utilidades compartidas por vehicles.py y props.py (Blender 4.0, sin interfaz).

Se trabaja en COORDENADAS DEL JUEGO (Y arriba, frente = -Z, +X derecha, metros) y al crear el objeto se convierten
a Blender (x, -z, y). Así el exportador glTF (Y-up) devuelve exactamente los mismos ejes del juego.

Cada MB (mesh builder) acumula caras con color por vértice (atributo 'Col', lineal) y un índice de material:
  0 = 'fix'  (color fijo)      1 = 'tint' (el juego lo multiplica por un color por instancia)
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix, Euler


def lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexc(h, k=1.0):
    r, g, b = ((h >> 16) & 255) / 255.0, ((h >> 8) & 255) / 255.0, (h & 255) / 255.0
    return (min(1, lin(r) * k), min(1, lin(g) * k), min(1, lin(b) * k), 1.0)


def conv(v):
    return (v[0], -v[2], v[1])


def argv_after_dashes():
    return sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


_MATS = {}


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _MATS.clear()


def get_mat(name):
    if name in _MATS and _MATS[name].name in bpy.data.materials:
        return _MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        if n.type != 'OUTPUT_MATERIAL' and n.type != 'BSDF_PRINCIPLED':
            nt.nodes.remove(n)
    bsdf = nt.nodes.get('Principled BSDF')
    vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
    nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.85
    bsdf.inputs['Metallic'].default_value = 0.0
    _MATS[name] = m
    return m


class MB:
    def __init__(self, pivot=(0, 0, 0), parent_pivot=(0, 0, 0), local=False):
        """Se dibuja en coordenadas absolutas del modelo; pivot = origen del nodo (abs), parent_pivot = origen del padre (abs)."""
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.float_color.new('Col')
        self.origin = Vector(pivot)
        self.parent_pivot = Vector(parent_pivot)
        self.shift = Vector(pivot) if local else Vector((0, 0, 0))
        self.shade = None  # (y0, y1, k0): oscurece cerca del suelo

    # -- núcleo: copia un bmesh temporal al principal con color y material
    def _merge(self, p, col, mat, cb=None):
        bm = self.bm
        vmap = {}
        p.verts.index_update()
        for v in p.verts:
            vmap[v.index] = bm.verts.new(v.co + self.shift)
        for f in p.faces:
            try:
                nf = bm.faces.new([vmap[v.index] for v in f.verts])
            except ValueError:
                continue
            nf.material_index = mat
            for l in nf.loops:
                c = col
                if cb is not None:
                    c = cb(l.vert.co)
                l[self.col] = c
        p.free()

    def _xf(self, p, c, rot, extra=None):
        m = Matrix.Translation(Vector(c))
        if rot:
            m = m @ Euler(rot, 'XYZ').to_matrix().to_4x4()
        if extra is not None:
            m = m @ extra
        bmesh.ops.transform(p, matrix=m, verts=p.verts)

    def box(self, c, s, col, bevel=0.0, rot=None, mat=0, cb=None, taper=None):
        p = bmesh.new()
        bmesh.ops.create_cube(p, size=1.0, calc_uvs=False)
        for v in p.verts:
            v.co.x *= s[0]; v.co.y *= s[1]; v.co.z *= s[2]
        if taper:  # (kx_top, kz_top): escala de la cara superior
            for v in p.verts:
                if v.co.y > 0:
                    v.co.x *= taper[0]; v.co.z *= taper[1]
        if bevel > 0:
            bmesh.ops.bevel(p, geom=list(p.edges), offset=min(bevel, min(s) * 0.45), offset_type='OFFSET', segments=1, affect='EDGES')
        self._xf(p, c, rot)
        self._merge(p, col, mat, cb)

    def cyl(self, c, r, ln, col, axis='y', seg=8, r2=None, rot=None, mat=0, cap=True, cb=None, sx=1.0, sz=1.0):
        p = bmesh.new()
        bmesh.ops.create_cone(p, cap_ends=cap, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=ln, calc_uvs=False)
        if axis == 'y':
            a = Euler((-math.pi / 2, 0, 0), 'XYZ').to_matrix().to_4x4()
        elif axis == 'x':
            a = Euler((0, math.pi / 2, 0), 'XYZ').to_matrix().to_4x4()
        else:
            a = Matrix.Identity(4)
        if sx != 1.0 or sz != 1.0:
            bmesh.ops.transform(p, matrix=Matrix.Diagonal((sx, sz, 1, 1)), verts=p.verts)
        bmesh.ops.transform(p, matrix=a, verts=p.verts)
        self._xf(p, c, rot)
        self._merge(p, col, mat, cb)

    def sphere(self, c, r, col, seg=8, rings=5, scale=(1, 1, 1), mat=0, cb=None, rot=None, noise=0.0, seed=0):
        p = bmesh.new()
        bmesh.ops.create_uvsphere(p, u_segments=seg, v_segments=rings, radius=1.0, calc_uvs=False)
        import random
        rnd = random.Random(seed)
        for v in p.verts:
            k = 1.0 + (rnd.random() - 0.5) * 2 * noise
            v.co.x *= r * scale[0] * k; v.co.z *= r * scale[1] * k; v.co.y *= r * scale[2] * k
        # Blender: uvsphere polos en Z -> poner polos en Y (juego)
        bmesh.ops.transform(p, matrix=Euler((-math.pi / 2, 0, 0), 'XYZ').to_matrix().to_4x4(), verts=p.verts)
        self._xf(p, c, rot)
        bmesh.ops.recalc_face_normals(p, faces=p.faces)
        self._merge(p, col, mat, cb)

    def ico(self, c, r, col, subdiv=1, scale=(1, 1, 1), noise=0.0, seed=0, rot=None, mat=0, cb=None, flat_bottom=None):
        import random
        rnd = random.Random(seed)
        p = bmesh.new()
        bmesh.ops.create_icosphere(p, subdivisions=subdiv, radius=1.0, calc_uvs=False)
        for v in p.verts:
            k = 1.0 + (rnd.random() - 0.5) * 2 * noise
            v.co.x *= r * scale[0] * k; v.co.y *= r * scale[2] * k; v.co.z *= r * scale[1] * k
        # Blender Z-up en el icosfera -> el juego Y-up
        bmesh.ops.transform(p, matrix=Euler((-math.pi / 2, 0, 0), 'XYZ').to_matrix().to_4x4(), verts=p.verts)
        if flat_bottom is not None:
            for v in p.verts:
                if v.co.y < flat_bottom:
                    v.co.y = flat_bottom
        self._xf(p, c, rot)
        bmesh.ops.recalc_face_normals(p, faces=p.faces)
        self._merge(p, col, mat, cb)

    def loft(self, rings, col, mat=0, caps=True, cb=None, rot=None, c=(0, 0, 0)):
        p = bmesh.new()
        vr = [[p.verts.new(Vector(q)) for q in ring] for ring in rings]
        n = len(rings[0])
        for i in range(len(vr) - 1):
            for j in range(n):
                try:
                    p.faces.new([vr[i][j], vr[i][(j + 1) % n], vr[i + 1][(j + 1) % n], vr[i + 1][j]])
                except ValueError:
                    pass
        if caps:
            try:
                p.faces.new(vr[0])
            except ValueError:
                pass
            try:
                p.faces.new(vr[-1])
            except ValueError:
                pass
        bmesh.ops.recalc_face_normals(p, faces=p.faces)
        self._xf(p, c, rot)
        self._merge(p, col, mat, cb)

    def extrude(self, poly, axis, a0, a1, col, mat=0, cb=None, rot=None, c=(0, 0, 0)):
        def pt(u, v, a):
            if axis == 'x': return (a, v, u)
            if axis == 'z': return (u, v, a)
            return (u, a, v)
        self.loft([[pt(u, v, a0) for u, v in poly], [pt(u, v, a1) for u, v in poly]], col, mat, True, cb, rot, c)

    def band(self, outer, inner, axis, a0, a1, col, mat=0, cb=None):
        """Anillo extruido (p. ej. oruga): contornos exterior/interior con el mismo nº de puntos."""
        def pt(u, v, a):
            if axis == 'x': return (a, v, u)
            if axis == 'z': return (u, v, a)
            return (u, a, v)
        p = bmesh.new()
        n = len(outer)
        O0 = [p.verts.new(Vector(pt(u, v, a0))) for u, v in outer]
        O1 = [p.verts.new(Vector(pt(u, v, a1))) for u, v in outer]
        I0 = [p.verts.new(Vector(pt(u, v, a0))) for u, v in inner]
        I1 = [p.verts.new(Vector(pt(u, v, a1))) for u, v in inner]
        for j in range(n):
            k = (j + 1) % n
            for quad in ([O0[j], O0[k], O1[k], O1[j]], [I1[j], I1[k], I0[k], I0[j]],
                         [O0[j], I0[j], I0[k], O0[k]], [O1[j], O1[k], I1[k], I1[j]]):
                try: p.faces.new(quad)
                except ValueError: pass
        bmesh.ops.recalc_face_normals(p, faces=p.faces)
        self._merge(p, col, mat, cb)

    def poly(self, pts, col, mat=0, cb=None):
        p = bmesh.new()
        vs = [p.verts.new(Vector(q)) for q in pts]
        try: p.faces.new(vs)
        except ValueError: pass
        self._merge(p, col, mat, cb)

    # -- salida
    def darken_ground(self, y0, y1, k0):
        self.shade = (y0, y1, k0)

    def build(self, name, parent=None):
        me = bpy.data.meshes.new(name)
        bm = self.bm
        o3 = self.origin
        if self.shade:
            y0, y1, k0 = self.shade
            for f in bm.faces:
                for l in f.loops:
                    t = max(0.0, min(1.0, (l.vert.co.y - y0) / max(1e-6, y1 - y0)))
                    k = k0 + (1 - k0) * t
                    c = l[self.col]
                    l[self.col] = (c[0] * k, c[1] * k, c[2] * k, 1.0)
        for v in bm.verts:
            v.co = Vector(conv(v.co - o3))
        bm.to_mesh(me)
        bm.free()
        if 'Col' in me.color_attributes:
            me.color_attributes.active_color = me.color_attributes['Col']
            me.color_attributes.render_color_index = me.color_attributes.find('Col')
        me.materials.append(get_mat('fix'))
        me.materials.append(get_mat('tint'))
        for pl in me.polygons:
            pl.use_smooth = False
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.location = Vector(conv(o3 - self.parent_pivot))
        if parent is not None:
            ob.parent = parent
        return ob


def empty(name, loc=(0, 0, 0), parent=None, parent_abs=(0, 0, 0)):
    """loc y parent_abs en coordenadas absolutas del modelo; se guarda relativo al padre."""
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = 'PLAIN_AXES'
    e.empty_display_size = 0.2
    bpy.context.scene.collection.objects.link(e)
    e.location = Vector(conv(Vector(loc) - Vector(parent_abs)))
    if parent is not None:
        e.parent = parent
    return e


def tri_count(root):
    n = 0
    objs = [root] + list(root.children_recursive)
    for o in objs:
        if o.type == 'MESH':
            n += sum(len(p.vertices) - 2 for p in o.data.polygons)
    return n


def export_glb(path, roots):
    bpy.ops.object.select_all(action='DESELECT')
    for r in roots:
        r.select_set(True)
        for ch in r.children_recursive:
            ch.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
        export_texcoords=False, export_normals=True, export_colors=True, export_attributes=False,
        export_materials='EXPORT', export_cameras=False, export_lights=False, export_animations=False,
        export_extras=False, export_skins=False, export_morph=False)
    return os.path.getsize(path)


def ring_poly(poly, y, sx=1.0, sz=1.0, cx=0.0, cz=0.0):
    """Polígono en planta (x,z) -> anillo 3D a altura y, escalado."""
    return [(cx + x * sx, y, cz + z * sz) for x, z in poly]


def stadium(cz0, cz1, cy, r, n=10):
    """Contorno (z,y) tipo oruga: dos semicírculos unidos. Sentido antihorario visto desde +X."""
    pts = []
    for i in range(n + 1):  # extremo +z (trasero), de abajo hacia arriba
        a = -math.pi / 2 + math.pi * i / n
        pts.append((cz1 + math.cos(a) * r, cy + math.sin(a) * r))
    for i in range(n + 1):  # extremo -z (delantero), de arriba hacia abajo
        a = math.pi / 2 + math.pi * i / n
        pts.append((cz0 + math.cos(a) * r, cy + math.sin(a) * r))
    return pts
