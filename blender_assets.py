"""Alpine Rush art. Run in Blender 4.5, for example

blender -b --python blender_assets.py -- --samples 1024 --device CUDA --out renders

Only write to --out. Resize and compress the masters before installing them in game/assets.
Coordinates are X across the wings, Y forward, Z up. No external resources.
"""

import argparse
from math import cos, pi, radians, sin, tau
from pathlib import Path
from random import Random
import sys

import bpy
from mathutils import Quaternion, Vector


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--samples", type=int, default=1024)
    parser.add_argument("--device", choices=("CUDA", "CPU"), default="CUDA")
    parser.add_argument("--out", type=Path, default=Path("renders"))
    parser.add_argument("--resolution-scale", type=float, default=1.0, help="Multiplier for all three masters")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    if not 0 < args.resolution_scale <= 16:
        parser.error("--resolution-scale must be positive and at most 16")
    if args.samples < 1:
        parser.error("--samples must be positive")
    args.out = args.out.expanduser().resolve()
    args.out.mkdir(parents=True, exist_ok=True)
    return args


def configure(scene, args):
    scene.render.engine = 'CYCLES'
    scene.render.resolution_percentage = 100
    scene.render.image_settings.color_depth = '8'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    cycles = scene.cycles
    cycles.samples = args.samples
    cycles.use_adaptive_sampling = True
    cycles.adaptive_threshold = .012
    cycles.adaptive_min_samples = min(args.samples, 16)
    cycles.volume_bounces = 0
    cycles.caustics_reflective = False
    cycles.caustics_refractive = False
    cycles.use_denoising = True
    cycles.denoiser = 'OPENIMAGEDENOISE'
    cycles.max_bounces = 4
    cycles.diffuse_bounces = 2
    cycles.glossy_bounces = 2
    cycles.device = 'CPU'
    if args.device == "CUDA":
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.compute_device_type = 'CUDA'
            prefs.refresh_devices()
            for device in prefs.devices:
                device.use = device.type == 'CUDA'
            names = [d.name for d in prefs.devices if d.type == 'CUDA' and d.use]
            if names:
                cycles.device = 'GPU'
                print("CUDA devices:", ", ".join(names), flush=True)
            else:
                print("CUDA unavailable, using CPU", flush=True)
        except (KeyError, AttributeError, TypeError, ValueError, RuntimeError) as error:
            print(f"CUDA unavailable ({error}), using CPU", flush=True)


def grade(scene):
    # Blender 4.5 compositor. Preserve clean premultiplied edges on the sprites
    # by applying the bloom only to the opaque valley plate.
    scene.use_nodes = True
    graph = scene.node_tree
    graph.nodes.clear()
    layers = graph.nodes.new("CompositorNodeRLayers")
    glow = graph.nodes.new("CompositorNodeGlare")
    glow.glare_type = 'FOG_GLOW'
    glow.quality = 'HIGH'
    glow.inputs["Threshold"].default_value = 1.6
    glow.inputs["Strength"].default_value = .34
    glow.inputs["Size"].default_value = .55
    glow.inputs["Tint"].default_value = (1, .79, .53, 1)
    balance = graph.nodes.new("CompositorNodeColorBalance")
    balance.lift = (.991, .998, 1.009)
    balance.gamma = (1.02, 1.0, .98)
    balance.gain = (1.045, 1.01, .99)
    output = graph.nodes.new("CompositorNodeComposite")
    graph.links.new(layers.outputs["Image"], glow.inputs["Image"])
    graph.links.new(glow.outputs["Image"], balance.inputs["Image"])
    graph.links.new(balance.outputs["Image"], output.inputs["Image"])


def render(scene, args, filename):
    sprite = filename.endswith(".png")
    settings = scene.render
    size = (1536, 1536) if sprite else (2560, 1440)
    settings.resolution_x, settings.resolution_y = (max(4, round(n*args.resolution_scale)) for n in size)
    if not sprite:
        grade(scene)
    settings.film_transparent = sprite
    settings.image_settings.file_format = 'PNG' if sprite else 'JPEG'
    settings.image_settings.color_mode = 'RGBA' if sprite else 'RGB'
    settings.image_settings.quality = 95
    path = args.out / filename
    settings.filepath = str(path)
    while True:
        device = "CUDA" if scene.cycles.device == 'GPU' else "CPU"
        print(f"{filename} | Cycles device={device} samples={scene.cycles.samples}", flush=True)
        try:
            if 'FINISHED' not in bpy.ops.render.render(write_still=True):
                raise RuntimeError("Cycles cancelled the render")
            break
        except RuntimeError as error:
            if device == "CPU":
                raise
            print(f"CUDA render failed ({error}), retrying on CPU", flush=True)
            scene.cycles.device = 'CPU'
    return path


def rgb(code):
    def linear(byte):
        c = byte / 255
        return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    return tuple(linear((code >> shift) & 255) for shift in (16, 8, 0))


def paint(name, code, rough=.7, metal=0, glow=0, haze=0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF").inputs
    color = rgb(code)
    shader["Base Color"].default_value = (*(v * (1 - haze) for v in color), 1)
    shader["Roughness"].default_value = rough
    shader["Metallic"].default_value = metal
    if haze or glow:
        shader["Emission Color"].default_value = (rgb(0xA7D9FC) if haze else color) + (1,)
        shader["Emission Strength"].default_value = haze or glow
    return material


def link(name, data, location=(0, 0, 0)):
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = location
    return obj


class Mesh:
    """Batch the small flat-shaded details into a handful of Cycles meshes."""
    def __init__(self):
        self.vertices = {}
        self.faces = []
        self.slots = {}
        self.indices = []

    def face(self, material, *points):
        self.indices.append(self.slots.setdefault(material, len(self.slots)))
        self.faces.append([self.vertices.setdefault(p, len(self.vertices)) for p in points])

    def box(self, material, x, y, z, width, depth, height):
        ring = [(x + a * width / 2, y + b * depth / 2, z)
                for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        top = [(a, b, z + height) for a, b, _ in ring]
        self.face(material, *reversed(ring))
        self.face(material, *top)
        for i in range(4):
            self.face(material, ring[i-1], ring[i], top[i], top[i-1])

    def finish(self, name, smooth=False):
        data = bpy.data.meshes.new(name)
        data.from_pydata(list(self.vertices), [], self.faces)
        for mat in self.slots:
            data.materials.append(mat)
        for poly, index in zip(data.polygons, self.indices):
            poly.material_index = index
            poly.use_smooth = smooth
        data.update()
        return link(name, data)


def camera(scene, eye, target, lens, roll=0):
    data = bpy.data.cameras.new("Chase camera")
    data.lens = lens
    data.clip_end = 5000
    obj = link("Chase camera", data, eye)
    obj.rotation_mode = 'QUATERNION'
    rotation = (Vector(target) - Vector(eye)).to_track_quat('-Z', 'Y')
    obj.rotation_quaternion = rotation @ Quaternion((0, 0, 1), radians(roll))
    scene.camera = obj
    return obj


def lighting(scene, studio):
    for obj in list(scene.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    scene.world = bpy.data.worlds.new("Skylight")
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes.get("Background").inputs
    background["Color"].default_value = (.61, .78, 1, 1)
    background["Strength"].default_value = .64

    def lamp(name, kind, location, energy, color):
        data = bpy.data.lights.new(name, kind)
        data.energy, data.color = energy, color
        source = link(name, data, location)
        source.rotation_euler = (-Vector(location)).to_track_quat('-Z', 'Y').to_euler()
        return data

    sun = lamp("Low sun", 'SUN', (3.4, 10, 3.1), 5.6, (1, .66, .35))
    if studio:
        sun.energy = 2.9
        sun.color = (1, .80, .59)
    sun.angle = radians(4 if studio else 1.8)
    if studio:
        key = lamp("Softbox", 'AREA', (-5, -5, 9), 1080, (1, .92, .83))
        key.shape, key.size, key.size_y = 'RECTANGLE', 8, 3
        lamp("Rim", 'AREA', (2, 7, 5), 1100, (.67, .88, 1)).size = 5


# The default sprite is the swept Interceptor. Runtime variants in aircraft.js
# add the Agility extended wing and canards or STOL flaps and winglets.
def plane(scene):
    lighting(scene, True)
    skin = paint("Fog grey", 0x97A8B8, .41, .37)
    light = paint("Leading edge", 0xC8D1DA, .32, .44)
    flap = paint("Control surfaces", 0x708195, .45, .32)
    dark = paint("Graphite", 0x34475C, .4, .41)
    seam = paint("Panel recess", 0x233247, .58, .22)
    duct = paint("Intake", 0x080F1C)
    steel = paint("Titanium", 0x59616E, .26, .8)
    glass = paint("Sky glass", 0x164469, .126, .58)
    glass.node_tree.nodes.get("Principled BSDF").inputs["Coat Weight"].default_value = .72
    reflection = paint("Canopy glint", 0x7BCCED, .17, .52)
    hot = paint("Hot core", 0xFFCB69, glow=8)
    flame = paint("Reheat", 0xFF5511, glow=3)
    amber = paint("Safety tabs", 0xFFB239, .35, .24)
    m = Mesh()

    # Stations along the thrust axis, with elliptical cross sections.
    def loft(x, stations, count=32):
        last = None
        for y, w, h, z, mat in stations:
            ring = [(x+w*sin(tau*i/count), y, z+h*cos(tau*i/count)) for i in range(count)]
            if last:
                for i in range(count):
                    material = mat[i % len(mat)] if isinstance(mat, tuple) else mat
                    m.face(material, last[i-1], last[i], ring[i], ring[i-1])
            else:
                m.face(mat, *reversed(ring))
            last = ring
        m.face(mat, *ring)

    loft(0, [(-4.58, .32, .21, 0, dark), (-3.4, 1.16, .52, .07, flap),
             (-1.6, 1.36, .68, .09, skin), (.5, 1.24, .73, .09, skin),
             (2.4, .78, .71, .08, skin), (3.78, .68, .62, .03, skin),
             (4.53, .57, .52, 0, skin), (4.59, .56, .51, 0, seam),
             (5.75, .35, .34, -.04, flap), (6.92, .012, .012, -.12, dark)])
    band = (glass,)*3 + (reflection,) + (glass,)*28
    loft(0, [(0, .27, .21, .72, dark), (.9, .53, .62, .74, dark),
             (1, .56, .67, .74, light), (1.7, .59, .78, .74, band),
             (2.61, .56, .74, .74, band), (2.68, .56, .73, .74, dark),
             (3.19, .5, .6, .71, band), (3.96, .19, .16, .59, glass),
             (4.04, .08, .07, .55, dark)])
    for s in (-1, 1):
        # Chord fractions split the top surface into flaps, seams and leading edge.
        def foil(ribs, vertical=False):
            contour = [(0, 0), (.21, .54), (.225, .56), (.55, 1), (.91, .5), (1, 0), (.5, -.77)]
            last = None
            for x, back, front, h, z, base in ribs:
                rib = [(s*(x+(v*h if vertical else 0)), back+(front-back)*u,
                        z+(0 if vertical else v*h)) for u, v in contour]
                if last:
                    for i, material in enumerate([flap, seam, base, base, light, flap, flap]):
                        if base in (dark, amber, seam):
                            material = base
                        j = (i+1) % len(rib)
                        m.face(material, last[i], last[j], rib[j], rib[i])
                last = rib
            m.face(dark, *rib)

        foil([(.62, -2.18, 3.76, .23, .03, skin), (1.65, -2.32, 1.71, .19, .06, skin),
              (3.86, -2.6, -.02, .13, .08, skin), (3.9, -2.605, -.05, .13, .08, seam),
              (5.94, -2.86, -1.69, .08, .1, skin), (6.28, -2.9, -1.96, .07, .1, dark),
              (6.39, -2.92, -2.05, .055, .1, amber)])
        foil([(.96, -4.58, -2, .14, -.12, skin), (3.12, -5.48, -3.91, .083, -.22, skin),
              (3.51, -5.42, -4.29, .06, -.24, dark)])
        foil([(1.1, -4.14, -.72, .13, .25, skin), (2.07, -4.85, -3.28, .069, 2.21, skin),
              (2.12, -4.89, -3.41, .065, 2.31, amber),
              (2.26, -4.97, -3.85, .045, 2.63, dark)], True)
        loft(s*.85, [(-5, .52, .52, -.05, duct), (-4.96, .61, .61, -.05, light),
                     (-4.43, .69, .69, -.05, (dark, steel)), (-4.35, .7, .7, -.05, seam),
                     (-4.04, .72, .72, -.05, steel), (-3.9, .73, .73, -.05, dark),
                     (-3, .77, .74, -.05, flap), (-2.95, .77, .74, -.05, seam),
                     (-1, .83, .8, -.05, skin), (1, .84, .63, -.13, skin),
                     (2.1, .68, .5, -.21, flap), (2.14, .59, .41, -.21, light),
                     (2.15, .56, .39, -.21, duct)])
        loft(s*.85, [(-7.16, .012, .012, -.05, flame), (-5.63, .3, .3, -.05, flame),
                     (-5.23, .4, .4, -.05, hot), (-5.02, .46, .46, -.05, flame)])
        lamp = paint("Port" if s < 0 else "Starboard", 0xFF2011 if s < 0 else 0x00FF96, glow=12)
        m.box(lamp, s*6.38, -2.56, .06, .11, .42, .12)
        for i in range(6):
            m.box(seam, s*1.08, -.96+i*.146, .699, .37, .054, .023)
    m.finish("Alpine twin jet")
    cam = camera(scene, (13, -17, 9), (0, -.45, .22), 54, 6)
    # Fit the banking silhouette with a safe border, independent of its pivot.
    inverse = cam.rotation_quaternion.inverted()
    coords = [inverse @ (v.co - cam.location) for obj in scene.objects
              if obj.type == 'MESH' for v in obj.data.vertices]
    xs, ys = ([-v[i]/v.z for v in coords] for i in (0, 1))
    fit = .90 / (max(xs)-min(xs))
    cam.data.lens = cam.data.sensor_width * fit
    cam.data.shift_x = (max(xs)+min(xs)) * fit / 2
    cam.data.shift_y = (max(ys)+min(ys)) * fit / 2


def luminous(name, code, strength):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree
    tree.nodes.clear()
    output = tree.nodes.new("ShaderNodeOutputMaterial")
    light = tree.nodes.new("ShaderNodeEmission")
    light.inputs["Color"].default_value = rgb(code) + (1,)
    light.inputs["Strength"].default_value = strength
    tree.links.new(light.outputs[0], output.inputs[0])
    return mat, light, output


def halo(center, radius, band, width, color):
    # A camera-visible emission falloff gives the glow its own alpha, including
    # outside the silhouette on transparent film. No black matte or post pass.
    mat, light, output = luminous("Aureole", color, 2.4)
    nodes, wire = mat.node_tree.nodes, mat.node_tree.links.new
    coord = nodes.new("ShaderNodeTexCoord")
    length = nodes.new("ShaderNodeVectorMath")
    length.operation = 'LENGTH'
    wire(coord.outputs["Object"], length.inputs[0])
    value = length.outputs["Value"]
    # Opacity = .72 * max(0, 1 - abs(distance - band) / width) ** 3.
    for op, constant in [('SUBTRACT', band), ('ABSOLUTE', 0), ('MULTIPLY', -1/width),
                         ('ADD', 1), ('POWER', 3), ('MULTIPLY', .72)]:
        math = nodes.new("ShaderNodeMath")
        math.operation = op
        math.inputs[1].default_value = constant
        wire(value, math.inputs[0])
        math.use_clamp = op == 'ADD'
        value = math.outputs[0]
    mix = nodes.new("ShaderNodeMixShader")
    wire(value, mix.inputs[0])
    wire(nodes.new("ShaderNodeBsdfTransparent").outputs[0], mix.inputs[1])
    wire(light.outputs[0], mix.inputs[2])
    wire(mix.outputs[0], output.inputs[0])
    mesh = Mesh()
    s = band + width
    mesh.face(mat, (-s, 0, -s), (s, 0, -s), (s, 0, s), (-s, 0, s))
    obj = mesh.finish("Radial glow")
    obj.scale = (radius,)*3
    obj.location = center
    obj.visible_shadow = obj.visible_diffuse = obj.visible_glossy = False


def gate(center, radius):
    amber = paint("Anodized gold", 0xFF8805, .26, .65, glow=1.1)
    gold = paint("Golden light", 0xFFB208, .26, .28, glow=2.4)
    core = paint("Hot filament", 0xFFE45A, glow=4.5)
    white = paint("Cardinal beacons", 0xFFFADE, glow=7)
    mesh = Mesh()
    steps = 192

    def point(i, r, y):
        angle = tau*(i % steps)/steps
        return (r*cos(angle), y, r*sin(angle))

    for i in range(steps):
        flash = (i+5) % 48 < 10
        # From outer lip across the luminous face and around the back.
        profile = [(1.064, 0, amber), (1.048, -.034, gold), (1.022, -.050, core),
                   (.978, -.050, gold), (.952, -.034, amber), (.936, 0, amber),
                   (.958, .045, amber), (1.042, .045, amber)]
        for j, (r, y, mat) in enumerate(profile):
            u, v, _ = profile[(j+1) % len(profile)]
            mesh.face(white if flash and 1 <= j <= 3 else mat,
                      point(i, r, y), point(i+1, r, y), point(i+1, u, v), point(i, u, v))
        for inner, outer, dashed in ((.905, .918, False), (1.094, 1.112, True)):
            if not dashed or (i+5) % 16 < 10:
                mesh.face(core, point(i, outer, 0), point(i+1, outer, 0),
                          point(i+1, inner, 0), point(i, inner, 0))
    obj = mesh.finish("Solar slalom gate")
    obj.scale = (radius,)*3
    obj.location = center
    obj.visible_shadow = False
    x, y, z = center
    halo((x, y+.06*radius, z), radius, 1, .33, 0xFF9206)
    for dx, dz in ((1, 0), (0, 1), (-1, 0), (0, -1)):
        halo((x+dx*radius, y-.055*radius, z+dz*radius), radius, 0, .28, 0xFFED64)


def ring_sprite(scene):
    lighting(scene, True)
    gate((0, 0, 0), 2)
    cam = camera(scene, (0, -10, 0), (0, 0, 0), 50)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 5.4


def mist(name, density, color, anisotropy):
    # Homogeneous media use analytic transmittance, avoiding a noise volume
    # marched across the entire valley. The sun supplies direct scattering.
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree
    tree.nodes.clear()
    output = tree.nodes.new("ShaderNodeOutputMaterial")
    volume = tree.nodes.new("ShaderNodeVolumeScatter")
    volume.inputs["Color"].default_value = rgb(color)+(1,)
    volume.inputs["Density"].default_value = density
    volume.inputs["Anisotropy"].default_value = anisotropy
    tree.links.new(volume.outputs[0], output.inputs["Volume"])
    return mat


def sky():
    mat, light, _ = luminous("High altitude sky", 0xFFFFFF, 1.3)
    nodes, wire = mat.node_tree.nodes, mat.node_tree.links.new
    split = nodes.new("ShaderNodeSeparateXYZ")
    wire(nodes.new("ShaderNodeTexCoord").outputs["Generated"], split.inputs[0])
    ramp = nodes.new("ShaderNodeValToRGB")
    wire(split.outputs["Z"], ramp.inputs[0])
    wire(ramp.outputs[0], light.inputs[0])
    stops = ramp.color_ramp.elements
    stops[0].color = rgb(0xFFB269)+(1,)
    stops[1].color = rgb(0x1755A8)+(1,)
    stops.new(.23).color = rgb(0xEFB596)+(1,)
    stops.new(.69).color = rgb(0x357BCB)+(1,)
    dome = Mesh()
    dome.face(mat, (-2400, 2400, 0), (2400, 2400, 0),
              (2400, 2400, 900), (-2400, 2400, 900))
    disc, _, _ = luminous("Sun disk", 0xFFF0BA, 8)
    dome.face(disc, *((753+53*cos(tau*i/64), 2200, 378+53*sin(tau*i/64))
                      for i in range(64)))
    obj = dome.finish("Sky and sun")
    obj.visible_shadow = obj.visible_diffuse = False
    halo((753, 2199, 378), 1, 0, 440, 0xFFCB69)
    cloud = mist("Sunlit cumulus", .018, 0xFFF7EE, .32)
    air = Mesh()
    air.box(mist("Valley haze", .00047, 0xCADCFF, .27), 0, 773, -12, 1950, 1060, 125)
    air.finish("Aerial perspective")
    rng = Random(306)
    for x, y, z in [(-910, 1620, 305), (-470, 1750, 265),
                    (300, 1810, 234), (1080, 1700, 322)]:
        for i in range(-3, 4):
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, location=(x+i*64, y, z+rng.uniform(-9, 9)))
            puff = bpy.context.object
            puff.scale = (rng.uniform(91, 145), 62, rng.uniform(43, 66)-abs(i)*10)
            puff.data.materials.append(cloud)
            puff.visible_shadow = False


def airfield():
    asphalt = paint("Tarmac", 0x303849)
    line = paint("Runway paint", 0xFFFDED)
    lamp = paint("Edge lights", 0xFFCF6B, glow=4)
    metal = paint("Hangar roofs", 0x829BAE, .42, .35)
    apron = paint("Hardstand", 0x959394)
    field = Mesh()
    x = -32
    field.box(asphalt, x, 256, .05, 19, 302, .17)
    field.box(apron, -12, 236, .04, 22, 96, .11)
    for side in (-1, 1):
        field.box(line, x+9*side, 256, .22, .24, 300, .035)
        for y in range(106, 407, 12):
            field.box(lamp, x+9.6*side, y, 0, .28, .28, .52)
        for i in range(5):
            field.box(line, x+side*(2+1.5*i), 112, .22, .83, 9, .04)
        for y in (148, 166, 344, 362):
            field.box(line, x+side*5.6, y, .22, 1.65, 9, .04)
    for y in range(139, 399, 15):
        field.box(line, x, y, .22, .44, 8, .04)
    for offset, digits in [(-3.0, ("111", "001", "111", "001", "111")),
                           (3.0, ("111", "100", "111", "101", "111"))]:
        for j, row in enumerate(digits):
            for i, bit in enumerate(row):
                if bit == "1":
                    field.box(line, x+offset+(i-1)*1.3, 129-2*j, .22, 1.3, 2, .035)
    for y in (207, 231, 255):
        field.box(line, -6, y, 0, 11, 16, 4)
        field.box(asphalt, -11.55, y, .18, .12, 13, 3.35)
        field.box(metal, -6, y, 4, 11.7, 16.7, .48)
    field.box(line, -5, 187, 0, 4, 4, 9)
    field.box(asphalt, -5, 187, 9, 6, 6, 2.6)
    field.box(metal, -5, 187, 11.6, 6.5, 6.5, .5)
    field.box(line, -5, 187, 12, .2, .2, 3.4)
    field.box(lamp, -5, 187, 15.4, .44, .44, .45)
    for i in range(4):
        field.box(line, -7.8+i*1.85, 184, 9, .17, .2, 2.6)
    field.finish("Runway 36 and control tower")


def peaks(rng):
    # Successive broken ridgelines leave a saddle in the middle of the valley.
    mesh = Mesh()
    for k, (y, haze) in enumerate(((880, .24), (1230, .45), (1640, .68))):
        rock = [paint("Distant granite", c, haze=haze) for c in (0x61759B, 0x455572, 0x849ABD)]
        ice = [paint("Glacier", c, haze=haze) for c in (0xD9EFFB, 0xFFFAF2)]
        for i in range(-6, 7):
            x = y*(i/8 + rng.uniform(-.05, .05))
            h = y*(.04+.027*k+min(.075, abs(x/y)*.20)+rng.uniform(-.03, .03))
            apex = (x, y+rng.uniform(0, 100), h)
            def skirt(j):
                a = tau*(j % 13)/13
                radius = y*rng.uniform(.14, .26)
                base = (x+radius*cos(a), y+radius*sin(a), -12)
                f = rng.uniform(.24, .48)
                snow = tuple(p+(q-p)*f for p, q in zip(apex, base))
                return base, snow
            ribs = [skirt(j) for j in range(13)]
            for j, (a, b) in enumerate(ribs):
                c, d = ribs[j-1]
                mesh.face(rng.choice(ice if h/y > .095 else rock), d, b, apex)
                mesh.face(rng.choice(rock), c, a, b, d)
    mesh.finish("Glaciated ranges")


def village(rng):
    stucco = [paint("Stucco", c) for c in (0xFFF2D1, 0xFFE4B2, 0xF7F4EB)]
    tiles = [paint("Roof", c) for c in (0xBA4125, 0xE46735, 0x3D4661, 0x92291A)]
    window = paint("Shutters", 0x273348)
    light = paint("Lamplit windows", 0xFFAB48, glow=1.35)
    trim = paint("Cedar trim", 0x5A3429)
    gravel = paint("Country lane", 0xD6BA86)
    mesh = Mesh()
    for x, y0, count in [(34, 131, 6), (59, 180, 8), (84, 203, 5), (12, 295, 6)]:
        mesh.box(gravel, x, y0+count*6-6, .025, 3.2, count*12, .04)
        for j in range(count):
            for side in (-1, 1):
                if rng.random() < .22:
                    continue
                u, y = x+side*rng.uniform(6, 8), y0+12*j+rng.uniform(-1, 1)
                w, d, h = rng.uniform(2.4, 3.6), rng.uniform(3, 4), rng.uniform(3, 5)
                wall, roof = rng.choice(stucco), rng.choice(tiles)
                mesh.box(wall, u, y, 0, 2*w, 2*d, h)
                for s in (-1, 1):
                    v = y+s*d
                    mesh.face(wall, (u+s*w, v, h), (u-s*w, v, h), (u, v, h+2))
                    e = u+s*(w+.35)
                    mesh.face(roof, (u, y-s*(d+.42), h+2.08), (e, y-s*(d+.42), h-.12),
                              (e, y+s*(d+.42), h-.12), (u, y+s*(d+.42), h+2.08))
                    mesh.box(window, u+s*w*.58, y-d-.04, h*.46, 1, .1, 1.3)
                    mesh.box(light, u+s*w*.58, y-d-.10, h*.46+.13, .74, .04, 1.04)
                    mesh.box(trim, u+s*w*.58, y-d-.13, h*.46, .075, .06, 1.3)
                    mesh.box(trim, e, y, h-.18, .16, 2*d+.89, .19)
                    for dy in (-1.7, 1.7):
                        mesh.box(window, u+s*w, y+dy, h*.46, .16, 1.1, 1.3)
                        mesh.box(light, u+s*(w+.09), y+dy, h*.46+.1, .03, .81, 1.09)
                mesh.box(trim, u, y, h+2.03, .19, 2*d+1, .16)
                mesh.box(trim, u, y, .07, 2*w+.2, 2*d+.2, .48)
                mesh.box(window, u, y-d-.05, 0, 1.1, .13, 2.3)
                mesh.box(wall, u+1.4, y+1, h, .65, .74, 2.3)
    mesh.finish("Riverside chalets")


def terrain(rng):
    land = Mesh()
    grass = [paint("Meadow", c) for c in (0x8ABD51, 0x9DCF5B, 0x86B84B, 0xAAC853)]
    slope = [paint("Hillside", c) for c in (0x538649, 0x71A148, 0x61864B, 0x4F854F)]
    rocks = [paint("Slate", c, haze=.09) for c in (0x6D7890, 0x778299, 0x545F79, 0x8998AC)]
    snow = paint("Snowfield", 0xE3F3FF)
    gravel = paint("Beach", 0xE2D3A6)
    stream = paint("Glacial water", 0x05799A, .115, .31, glow=.08)
    tree = stream.node_tree
    bsdf = tree.nodes.get("Principled BSDF")
    bsdf.inputs["Coat Weight"].default_value = .61
    bsdf.inputs["Coat Roughness"].default_value = .075
    coord = tree.nodes.new("ShaderNodeTexCoord")
    stretch = tree.nodes.new("ShaderNodeVectorMath")
    stretch.operation = 'MULTIPLY'
    stretch.inputs[1].default_value = (.46, 3.5, 1)
    noise = tree.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Detail"].default_value = 2
    noise.inputs["Scale"].default_value = .85
    bump = tree.nodes.new("ShaderNodeBump")
    bump.inputs["Distance"].default_value = .085
    bump.inputs["Strength"].default_value = .42
    tree.links.new(coord.outputs["Object"], stretch.inputs[0])
    tree.links.new(stretch.outputs[0], noise.inputs["Vector"])
    tree.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    tree.links.new(bump.outputs[0], bsdf.inputs["Normal"])
    tree.links.new(bump.outputs[0], bsdf.inputs["Coat Normal"])
    ripple = paint("Ripples", 0x86F6FF, .24, glow=.25)
    pines = [paint("Fir needles", c) for c in (0x175042, 0x134131, 0x236050, 0x295444)]
    bark = paint("Tree trunks", 0x513928)

    # Thousands of linked objects reuse four needle and trunk meshes in Cycles.
    prototypes = []
    for mat in pines:
        fir = Mesh()
        fir.box(bark, 0, 0, -.22, .046, .046, .69)
        for level in range(4):
            radius, base = .218-.037*level, .11+.18*level
            ring = []
            for i in range(12):
                angle = tau*i/12+level*.51
                r = radius*(1 if i % 2 else .67)
                ring.append((r*cos(angle), r*sin(angle), base+.048*(i % 2)))
            for i in range(12):
                fir.face(mat, ring[i-1], ring[i], (0, 0, base+.47-.04*level))
                fir.face(mat, ring[i], ring[i-1], (0, 0, base+.06))
        obj = fir.finish("Fir prototype")
        prototypes.append(obj.data)
        bpy.data.objects.remove(obj, do_unlink=True)

    def pine(x, y, z):
        h = rng.uniform(3, 9.5)
        obj = link("Mountain fir", rng.choice(prototypes), (x, y, z))
        obj.scale = (h, h, h)
        obj.rotation_euler.z = x+y

    def patch(a, b, c, material):
        land.face(material, a, b, c)
        if material not in grass+slope:
            return
        # Uniform barycentric placement keeps trunks planted on the facets.
        area = abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2
        for _ in range(int(area/27+rng.random())):
            u, v = rng.random(), rng.random()
            if u+v > 1:
                u, v = 1-u, 1-v
            x, y, z = (p+(q-p)*u+(r-p)*v for p, q, r in zip(a, b, c))
            if abs(x) > .87*y+10 or z > 76 or y > 720:
                continue
            if -44 < x < 2 and 98 < y < 418:
                continue
            if 1 < x < 97 and 118 < y < 371:
                continue
            if rng.random() < .48+.24*sin(x*.091+y*.04)+.22*cos(y*.15):
                pine(x, y, z)

    for index, y in enumerate(range(36, 921, 16)):
        river = -89+17*sin(y/46)+8*sin(y/79)
        width = 11+2.2*sin(y/24)
        row = []
        def flank(s, j):
            x = 142+19*j+rng.uniform(-6, 6)
            rise = max(0, (x-126)/(155+.09*y))
            ridge = 164+47*sin(y*.027+s)+32*cos(y*.068+2*s)+rng.uniform(-22, 22)
            z = 2+min(1.36, rise**1.55)*ridge*.69
            return s*x, y+rng.uniform(-5, 5), z

        row.extend(flank(-1, j) for j in reversed(range(18)))
        row.extend([(-132, y, .45), (river-width-2, y, 0), (river-width, y, -.58),
                    (river+width, y, -.58), (river+width+2, y, 0)])
        row.extend((x, y, 0) for x in (-44, -21, 0, 22, 46, 70, 94, 111))
        row.extend(flank(1, j) for j in range(18))
        if index:
            for i in range(1, len(row)):
                a, b, c, d = previous[i-1], previous[i], row[i], row[i-1]
                z = (a[2]+b[2]+c[2])*.25
                if i == 21:
                    mat = stream
                    for _ in range(9):
                        t = rng.random()
                        xx = a[0]+(d[0]-a[0])*t+rng.uniform(2, 16)
                        yy = y-16+16*t
                        land.face(ripple, (xx-1, yy, -.55), (xx+rng.uniform(1, 3), yy, -.55),
                                  (xx, yy+.14, -.55))
                elif i in (20, 22):
                    mat = gravel
                elif z > 122+rng.uniform(-12, 12):
                    mat = snow
                else:
                    mat = rng.choice(rocks if z > 60 else slope if z > 3 else grass)
                if rng.random() < .5:
                    patch(a, b, c, mat)
                    patch(a, c, d, mat)
                else:
                    patch(a, b, d, mat)
                    patch(b, c, d, mat)
        previous = row
    land.finish("Alpine valley and winding river")



def valley(scene):
    lighting(scene, False)
    camera(scene, (0, 0, 56), (0, 290, 0), 22.68)
    rng = Random(711)
    sky()
    peaks(rng)
    terrain(rng)
    village(rng)
    airfield()
    gate((-38, 177, 30), 17.5)


def main():
    args = arguments()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    configure(scene, args)
    for build, name in [(plane, "plane_sprite.png"), (ring_sprite, "ring_sprite.png"),
                        (valley, "valley_backdrop.jpg")]:
        build(scene)
        render(scene, args, name)


if __name__ == "__main__":
    main()
