"""Hoja de contacto de props: blender -b -P tools/blender/render_sheet.py -- out.png cols spacing cam_dist cam_h  a.glb b.glb ...
El material 'tint' se multiplica por un color de ejemplo para ver el aspecto en juego."""
import bpy, sys, math, os
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
out, cols, sp, cd, ch = a[0], int(a[1]), float(a[2]), float(a[3]), float(a[4])
files = a[5:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.samples = 16; sc.cycles.device = 'CPU'; sc.cycles.use_denoising = False
sc.render.resolution_x = 1400; sc.render.resolution_y = 900
sc.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.55, 0.65, 0.78, 1)
sun = bpy.data.lights.new('s', 'SUN'); sun.energy = 4
so = bpy.data.objects.new('s', sun); sc.collection.objects.link(so); so.rotation_euler = (math.radians(50), 0, math.radians(35))
rows = (len(files) + cols - 1) // cols
bpy.ops.mesh.primitive_plane_add(size=max(cols, rows) * sp * 3, location=(0, 0, -0.01))
g = bpy.context.object
gm = bpy.data.materials.new('g'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs[0].default_value = (0.3, 0.33, 0.2, 1); g.data.materials.append(gm)
TINT = (0.78, 0.7, 0.58, 1)
for i, f in enumerate(files):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f)
    new = [o for o in bpy.data.objects if o not in before]
    roots = [o for o in new if o.parent is None]
    x = ((i % cols) - (cols - 1) / 2) * sp
    y = ((i // cols) - (rows - 1) / 2) * sp
    for r in roots: r.location = (x, -y, 0)
done = set()
for m in bpy.data.materials:
    if m.name == 'g' or not m.use_nodes: continue
    nt = m.node_tree; b = nt.nodes.get('Principled BSDF')
    if not b: continue
    ca = [n for n in nt.nodes if n.type == 'VERTEX_COLOR'][0]
    src = ca.outputs['Color']
    if m.name.startswith('tint'):
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1
        nt.links.new(src, mx.inputs[6]); mx.inputs[7].default_value = TINT; src = mx.outputs[2]
    nt.links.new(src, b.inputs['Base Color'])
cam = bpy.data.cameras.new('c'); cam.lens = 32
co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
co.location = (0, -cd, ch)
co.rotation_euler = (Vector((0, 0, 3)) - co.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
