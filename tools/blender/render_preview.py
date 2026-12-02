"""Previsualiza GLB importados (turntable) con Cycles CPU.
   blender -b -P tools/blender/render_preview.py -- out_prefix  modelo.glb [modelo2.glb ...]  [--angles 4] [--dist 9] [--h 3] [--size 640]
"""
import bpy, sys, math, os
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
prefix = args[0]
files, opts = [], {'angles': 4, 'dist': 9.0, 'h': 3.0, 'size': 640, 'tz': 1.0}
i = 1
while i < len(args):
    if args[i].startswith('--'):
        opts[args[i][2:]] = float(args[i + 1]); i += 2
    else:
        files.append(args[i]); i += 1

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.samples = 24
sc.cycles.device = 'CPU'; sc.cycles.use_denoising = False
sc.render.resolution_x = sc.render.resolution_y = int(opts['size'])
sc.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.55, 0.65, 0.78, 1); bg.inputs[1].default_value = 1.0
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 4.0
so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so)
so.rotation_euler = (math.radians(50), 0, math.radians(35))
# suelo
bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, 0))
pl = bpy.context.object
m = bpy.data.materials.new('g'); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs[0].default_value = (0.25, 0.3, 0.16, 1)
pl.data.materials.append(m)
cam = bpy.data.cameras.new('c'); cam.lens = 40
co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
for f in files:
    for o in list(bpy.data.objects):
        if o.type not in ('LIGHT', 'CAMERA') and o != pl:
            bpy.data.objects.remove(o)
    bpy.ops.import_scene.gltf(filepath=f)
    for mt_ in bpy.data.materials:
        if mt_.use_nodes and mt_.name != 'g':
            nt = mt_.node_tree
            b = nt.nodes.get('Principled BSDF')
            if b and not b.inputs['Base Color'].is_linked:
                ca = nt.nodes.new('ShaderNodeVertexColor'); ca.layer_name = 'Color'
                nt.links.new(ca.outputs['Color'], b.inputs['Base Color'])
    name = os.path.splitext(os.path.basename(f))[0]
    for k in range(int(opts['angles'])):
        a = math.radians(30 + k * 360 / opts['angles'])
        d, h = opts['dist'], opts['h']
        co.location = (math.sin(a) * d, -math.cos(a) * d, h)
        tgt = Vector((0, 0, opts['tz']))
        dirv = tgt - co.location
        co.rotation_euler = dirv.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = '%s_%s_%d.png' % (prefix, name, k)
        bpy.ops.render.render(write_still=True)
