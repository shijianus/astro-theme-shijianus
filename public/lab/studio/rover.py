"""勘月七号 · 在 Blender 5.x 中离线重建六轮月球车与摄影棚封面。

在下载目录执行：
    blender --background --factory-startup --python rover.py
指定输出目录，或只导出模型：
    blender -b --factory-startup -P rover.py -- --output ./build
    blender -b --factory-startup -P rover.py -- --model-only

默认将 rover.glb 和 rover.webp 写入当前工作目录。所有几何与材质都在本脚本
中定义。摄影棚在模型导出后加入；六个车轮共用同一份网格。
"""

import argparse
from math import cos, pi, radians, sin, tau
from pathlib import Path
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector


def linear_color(code):
    channels = [int(code[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in channels)


def material(name, hex_color, metal=0, rough=.4, emission=0):
    color = (*linear_color(hex_color), 1)
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = color
    mat.use_nodes = True
    shader = mat.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = color
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    if emission:
        shader.inputs['Emission Color'].default_value = color
        shader.inputs['Emission Strength'].default_value = emission
    return mat


def make_materials():
    return {key: material(key, *values) for key, values in {
        'Saffron enamel': ('e99b37', .29, .34),
        'Burnt orange': ('c46a27', .30, .39),
        'Porcelain': ('eae6d5', .19, .29),
        'Linen': ('c7c9bf', .31, .36),
        'Carbon': ('20292f', .28, .40),
        'Chassis': ('37434a', .65, .35),
        'Titanium': ('8d9ba0', .75, .29),
        'Alloy': ('c8cfd0', .80, .24),
        'Anodized brass': ('bf8b4b', .76, .29),
        'Sidewall': ('253038', .13, .54),
        'Tread': ('354148', .18, .47),
        'Rim rubber': ('19252b', .12, .52),
        'Blue cells': ('24375c', .47, .24),
        'Ultramarine cells': ('304674', .50, .25),
        'Cell bus': ('8999ba', .67, .30),
        'Lens coating': ('206578', .47, .14),
        'Optical glass': ('133c4e', .55, .105),
        'Rangefinder': ('8bcdcf', .35, .17, .20),
        'Amber lamp': ('ffc482', .20, .20, .38),
    }.items()}


def clipped_rect(x, y, length, width, clip):
    a, b = length / 2, width / 2
    if not clip:
        return [(x-a,y-b), (x+a,y-b), (x+a,y+b), (x-a,y+b)]
    c = min(clip, a * .75, b * .75)
    return [(x-a+c,y-b), (x+a-c,y-b), (x+a,y-b+c), (x+a,y+b-c),
            (x+a-c,y+b), (x-a+c,y+b), (x-a,y+b-c), (x-a,y-b+c)]


def xy_ring(x, y, z, length, width, clip):
    return [(u, v, z) for u, v in clipped_rect(x, y, length, width, clip)]


def basis(axis):
    axis = Vector(axis).normalized()
    guide = Vector((0, 0, 1)) if abs(axis.z) < .9 else Vector((0, 1, 0))
    u = guide.cross(axis).normalized()
    return axis, u, axis.cross(u)


class MeshBuilder:
    """Build one named assembly from small indexed lofts; material seams stay explicit."""

    def __init__(self):
        self.vertices = []
        self.faces = []
        self.surfaces = []
        self.shading = []

    def face(self, indices, surface, smooth=False):
        self.faces.append(indices)
        self.surfaces.append(surface)
        self.shading.append(smooth)

    def sheet(self, polygon, surface):
        start = len(self.vertices)
        self.vertices.extend(polygon)
        self.face(tuple(range(start, start+len(polygon))), surface)

    def loft(self, rings, surface, bottom=None, top=None, smooth=False, closed=False):
        start, n = len(self.vertices), len(rings[0])
        for ring in rings:
            self.vertices.extend(ring)
        for i in range(len(rings) if closed else len(rings)-1):
            a, b = start+i*n, start+((i+1) % len(rings))*n
            color = surface if isinstance(surface, str) else surface[i]
            shading = smooth if isinstance(smooth, bool) else smooth[i]
            for j in range(n):
                k = (j+1) % n
                self.face((a+j, a+k, b+k, b+j), color, shading)
        if bottom:
            self.face(tuple(reversed(range(start, start+n))), bottom)
        if top:
            end = start+len(rings)*n
            self.face(tuple(range(end-n, end)), top)

    def prism(self, polygon, offset, surface):
        points = [Vector(p) for p in polygon]
        delta = Vector(offset)
        normal = sum(((p-points[0]).cross(q-points[0]) for p, q in zip(points, points[1:])), Vector())
        if normal.dot(delta) < 0:
            points.reverse()
        self.loft([points, [p+delta for p in points]], surface, surface, surface)

    def block(self, x, y, z, length, width, height, surface, cut=0, bevel=0):
        """A clipped rectangular plate. z measures the lower face."""
        bevel = min(bevel, height*.42, width*.18, length*.18)
        lower = xy_ring(x, y, z, length-2*bevel, width-2*bevel, cut)
        upper = xy_ring(x, y, z+height, length-2*bevel, width-2*bevel, cut)
        rings = [lower, upper]
        if bevel:
            rings = [lower, xy_ring(x,y,z+bevel,length,width,cut),
                     xy_ring(x,y,z+height-bevel,length,width,cut), upper]
        self.loft(rings, surface, surface, surface)

    def spin(self, origin, axis, profile, surfaces, sides=24, smooth=False, closed=False, bottom=None, top=None):
        """Turn (axial distance, radius) samples around an arbitrary spindle."""
        direction, u, v = basis(axis)
        radial = [cos(tau*i/sides)*u + sin(tau*i/sides)*v for i in range(sides)]
        origin = Vector(origin)
        rings = [[origin+along*direction+r*t for t in radial] for along,r in profile]
        self.loft(rings, surfaces, bottom, top, smooth=smooth, closed=closed)

    def rod(self, a, b, radius, surface, sides=8, smooth=False):
        a, b = Vector(a), Vector(b)
        self.spin(a,b-a,[(0,radius),((b-a).length,radius)],surface,sides,smooth,bottom=surface,top=surface)

    def hose(self, points, radius, surface, guide=(0,1,0), sides=8):
        points = [Vector(p) for p in points]
        rings = []
        for i, p in enumerate(points):
            tang = (points[min(i+1,len(points)-1)]-points[max(0,i-1)]).normalized()
            u = tang.cross(Vector(guide)).normalized()
            v = tang.cross(u)
            rings.append([p+radius*(cos(tau*k/sides)*u+sin(tau*k/sides)*v) for k in range(sides)])
        self.loft(rings, surface, surface, surface, smooth=True)

    def build(self, name, palette):
        data = bpy.data.meshes.new(name)
        data.from_pydata(self.vertices, [], self.faces)
        slots = {color: i for i, color in enumerate(dict.fromkeys(self.surfaces))}
        for color in slots:
            data.materials.append(palette[color])
        data.polygons.foreach_set('material_index', [slots[c] for c in self.surfaces])
        data.polygons.foreach_set('use_smooth', self.shading)
        data.update()
        obj = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(obj)
        return obj


GOLD, ORANGE, WHITE, LINEN = 'Saffron enamel', 'Burnt orange', 'Porcelain', 'Linen'
BLACK, STEEL, TI, AL, BRASS = 'Carbon', 'Chassis', 'Titanium', 'Alloy', 'Anodized brass'
RUBBER, TREAD, DARK_RUBBER = 'Sidewall', 'Tread', 'Rim rubber'
WHEEL_X = (-1.62, .05, 1.64)
WHEEL_Y, AXLE_Z = 1.205, .578


def wheel(palette):
    b = MeshBuilder()
    axle = (0, 1, 0)
    def lathe(profile, surfaces, **kwargs):
        b.spin((0,0,0),axle,profile,surfaces,**kwargs)

    profile = [(-.159,.313),(-.207,.331),(-.217,.394),(-.211,.457),(-.194,.502),
               (-.165,.535),(-.122,.545),(.122,.545),(.165,.535),(.194,.502),
               (.211,.457),(.217,.394),(.207,.331),(.159,.313)]
    lathe(profile, RUBBER, sides=40, smooth=True, closed=True)
    for sign in (-1,1):
        for r,a in [(.453,.214),(.382,.219)]:
            lathe([(sign*(a-.004),r-.007),(sign*a,r-.005),(sign*a,r+.003),
                   (sign*(a-.004),r+.006)], DARK_RUBBER, sides=40, smooth=True, closed=True)

    # Full-width chevron grousers have bevelled crests and wrap around both shoulders.
    for i in range(22):
        rings = []
        for y, phase, inside, outside, half in [(-.208,-.066,.487,.515,.042),
                (-.172,-.059,.526,.559,.055),(0,.077,.542,.578,.059),
                (.172,-.059,.526,.559,.055),(.208,-.066,.487,.515,.042)]:
            start = tau*i/22 + phase
            cross = [(-half,inside),(-half,outside-.013),(-half+.013,outside),
                     (half-.013,outside),(half,outside-.013),(half,inside)]
            rings.append([(sin(start+d)*r,y,cos(start+d)*r) for d,r in cross])
        b.loft(rings, TREAD, TREAD, TREAD)

    lathe([(-.190,.190),(-.190,.303),(-.168,.326),(.169,.326),(.186,.307),(.184,.251)],
          [STEEL,TI,STEEL,TI,STEEL],sides=32,bottom=STEEL,top=STEEL)
    lathe([(.171,.282),(.202,.288),(.216,.312),(.210,.328),(.192,.335),(.174,.330)],
          [STEEL,AL,TI,TI,STEEL,STEEL],sides=32,smooth=True,closed=True)
    lathe([(.184,.103),(.190,.252),(.193,.272)],BLACK,sides=32,top=BLACK)
    for i in range(8):
        angle = tau*i/8
        def polar(r, angle_offset):
            return (r*sin(angle+angle_offset),.192,r*cos(angle+angle_offset))
        spoke = [polar(.113,-.22),polar(.277,-.14),polar(.294,.035),polar(.269,.18),polar(.122,.24)]
        b.prism(spoke,(0,.017,0),TI)
        phi = angle + pi/8
        x, z = .247*sin(phi), .247*cos(phi)
        b.spin((x,.190,z),axle,[(.001,.013),(.009,.011)],BRASS,sides=8,top=BRASS)
    lathe([(.179,.124),(.207,.152),(.225,.155),(.234,.141),(.239,.117)],
          [STEEL,BRASS,BRASS,GOLD],sides=16,top=GOLD)
    lathe([(.237,.089),(.251,.086),(.263,.066)], [STEEL,TI],sides=12,top=STEEL)
    lathe([(.261,.045),(.268,.039)], BRASS, sides=6, top=BRASS)
    for i in range(6):
        a = tau*i/6
        b.spin((.111*sin(a),.234,.111*cos(a)),axle,[(0,.012),(.009,.012)],AL,sides=6,top=AL)
    return b.build('Traction wheel · port forward',palette)


def place_wheels(palette):
    prototype = wheel(palette)
    for sign in (-1,1):
        for index,x in enumerate(WHEEL_X):
            obj = prototype if (sign,index)==(-1,0) else bpy.data.objects.new('Wheel instance', prototype.data)
            if obj != prototype:
                bpy.context.collection.objects.link(obj)
            station = ('forward','center','aft')[index]
            obj.name = f'Traction wheel · {"port" if sign<0 else "starboard"} {station}'
            obj.location = (x,sign*WHEEL_Y,AXLE_Z)
            obj.rotation_euler.z = pi if sign < 0 else 0


def side_panel(b, silhouette, y, depth, surface):
    b.prism([(x,y,z) for x,z in silhouette],(0,depth,0),surface)


def side_link(b, p, q, y, width, depth, surface):
    a,c = Vector(p),Vector(q)
    d = (c-a).normalized()
    n = Vector((-d.y,d.x))
    w = width/2
    pts = [a-w*.56*d-w*.74*n, a-w*.86*d, a-w*.52*d+w*.69*n,
           c+w*.46*d+w*n, c+w*.83*d, c+w*.48*d-w*n]
    side_panel(b,pts,y,depth,surface)


def suspension(palette):
    b = MeshBuilder()
    b.block(.02,0,.78,3.23,1.14,.34,STEEL,.21,.045)
    for x in WHEEL_X:
        b.rod((x,-1.23,AXLE_Z),(x,1.23,AXLE_Z),.094,STEEL,12)
    for s in (-1,1):
        loc = lambda p,y:(p[0],s*y,p[1])
        front,center,rear = [(x,AXLE_Z) for x in WHEEL_X]
        elbow,main,bogie = (-1.32,1.045),(-.39,1.215),(.83,1.005)
        for a,c,w in [(front,elbow,.15),(elbow,main,.18),(main,bogie,.20),
                      (center,bogie,.165),(bogie,rear,.18)]:
            side_link(b,a,c,s*1.008,w,s*.078,TI)
            side_link(b,a,c,s*1.089,w*.39,s*.008,STEEL)
        for p,r in [(elbow,.096),(main,.165),(bogie,.132)]:
            b.spin(loc(p,.975),(0,s,0),[(0,r*.91),(.106,r),(.142,r),(.153,r*.80)],
                   [STEEL,STEEL,TI],sides=16,top=STEEL)
            b.spin(loc(p,1.123),(0,s,0),[(0,r*.62),(.021,r*.54)],BRASS,sides=12,top=GOLD)
            b.rod(loc(p,1.141),loc(p,1.154),r*.22,BLACK,6)
        for a,c in [((-1.53,.73),(-.62,1.23)),((.15,.78),(1.46,1.08))]:
            start,end = Vector(loc(a,.925)),Vector(loc(c,.925))
            b.rod(start,end,.032,AL,10,True)
            b.rod(start.lerp(end,.46),end,.064,BLACK,12)
            b.rod(start.lerp(end,.43),start.lerp(end,.54),.070,BRASS,12)
        b.hose([(-1.62,s*1.006,.70),(-1.52,s*1.008,.90),(-1.31,s*1.011,1.10),
                (-1.10,s*1.013,1.16),(-.62,s*.981,1.26),(-.43,s*.925,1.29)],.024,BLACK)
        for x in (-1.24,1.08):
            b.block(x,s*.83,1.02,.37,.34,.22,STEEL,.044,.022)
    return b.build('Rocker bogies · differential and dampers',palette)


def side_serial(b, x, y, z, s):
    # A geometric 07 stencil recessed against the forward access door.
    glyphs = [ [(0,0),(.105,0),(.128,.025),(.128,.16),(.105,.183),(.021,.183),(0,.16)],
               [(.157,.154),(.230,.154),(.172,0),(.212,0),(.275,.158),(.275,.183),(.157,.183)] ]
    for glyph in glyphs:
        side_panel(b,[(x+u,z+v) for u,v in glyph],y,.002*s,BLACK)
    side_panel(b,[(x+.032,z+.033),(x+.090,z+.033),(x+.095,z+.040),
                  (x+.095,z+.148),(x+.035,z+.148),(x+.032,z+.144)],y+.0024*s,.001*s,GOLD)


def chassis(palette):
    b = MeshBuilder()
    b.loft([xy_ring(.02,0,.88,3.12,1.22,.25),xy_ring(.01,0,1.02,3.52,1.56,.25),
            xy_ring(0,0,1.19,3.73,1.67,.24),xy_ring(0,0,1.25,3.76,1.67,.22)],
           [STEEL,BLACK,TI],BLACK,STEEL)
    b.loft([xy_ring(0,0,1.215,3.72,1.64,.22),xy_ring(-.01,0,1.285,3.85,1.77,.24),
            xy_ring(.015,0,1.620,3.83,1.77,.23),xy_ring(.04,0,1.753,3.64,1.68,.19)],
           [ORANGE,GOLD,GOLD],ORANGE,GOLD)
    b.block(.04,0,1.721,3.68,1.70,.076,BLACK,.19,.018)
    b.loft([xy_ring(.04,0,1.778,3.68,1.705,.19),xy_ring(.04,0,1.815,3.68,1.705,.19),
            xy_ring(.075,0,1.894,3.50,1.58,.16)], [LINEN,WHITE],LINEN,WHITE)
    # Three separately gasketed access doors on each flank.
    for s in (-1,1):
        for x0,x1,color in [(-1.59,-.68,GOLD),(-.637,.33,GOLD),(.385,1.62,LINEN)]:
            points=[(x0+.065,1.317),(x1-.045,1.317),(x1,1.357),(x1,1.615),
                    (x1-.058,1.674),(x0+.032,1.674),(x0,1.63),(x0,1.383)]
            side_panel(b,points,s*.876,s*.024,BLACK)
            midx=(x0+x1)/2
            inner=[(midx+(x-midx)*.975,1.498+(z-1.498)*.918) for x,z in points]
            side_panel(b,inner,s*.9003,s*.012,color)
            for x in (x0+.062,x1-.060):
                for z in (1.369,1.617):
                    b.rod((x,s*.9125,z),(x,s*.919,z),.014,STEEL,6)
        side_serial(b,-1.42,s*.9128,1.403,s)
        # Equipment rack with eight individually recessed cooling louvres.
        side_panel(b,[(.54,1.379),(1.40,1.379),(1.47,1.433),(1.47,1.612),(.54,1.612)],s*.914,s*.012,STEEL)
        for i in range(8):
            u=.575+i*.108
            side_panel(b,[(u,1.409),(u+.049,1.409),(u+.100,1.577),(u+.058,1.577)],s*.928,s*.010,BLACK)
            side_panel(b,[(u+.046,1.416),(u+.052,1.416),(u+.099,1.571),(u+.092,1.571)],s*.9382,s*.004,TI)
        side_panel(b,[(-.494,1.395),(.134,1.395),(.134,1.445),(-.494,1.445)],s*.9128,s*.004,ORANGE)
        for x in (-.51,-.08):
            b.block(x,s*.895,1.65,.115,.065,.067,STEEL,.013,.008)
        for x in (-1.36, .06,1.54):
            b.block(x,s*.755,1.887,.107,.094,.029,TI,.016,.006)
        # Grab rail with stand-offs; inset position keeps it above the wheels.
        b.hose([(-1.57,s*.682,1.894),(-1.54,s*.685,2.002),(-1.48,s*.685,2.044),
                (-.72,s*.685,2.044),(-.67,s*.685,2.001),(-.64,s*.682,1.892)],.026,TI)
    # Forward instrument bay, two grid lamps and a removable crash bar.
    yz=[(-.586,1.307),(.586,1.307),(.646,1.373),(.646,1.567),(.60,1.618),(-.60,1.618),(-.646,1.567),(-.646,1.373)]
    b.prism([(-1.926,y,z) for y,z in yz],(-.040,0,0),STEEL)
    for s in (-1,1):
        for j in range(3):
            cy=s*.494 + (j-1)*.055
            b.block(-1.975,cy,1.442,.029,.046,.104,'Rangefinder',.005,.004)
        b.block(-1.973,s*.326,1.466,.030,.035,.049,'Amber lamp',.003,.003)
        for z in (1.347,1.585):
            b.rod((-1.971,s*.566,z),(-1.983,s*.566,z),.018,AL,8)
        b.rod((-1.72,s*.49,1.06),(-1.996,s*.50,1.155),.048,STEEL,8)
    for i in range(5):
        b.block(-1.971,(i-2)*.063,1.387,.027,.027,.143,BLACK,.004,.004)
    b.hose([(-1.81,-.74,1.21),(-1.96,-.64,1.203),(-2.01,-.47,1.205),
            (-2.01,.47,1.205),(-1.96,.64,1.203),(-1.81,.74,1.21)],.037,TI,guide=(0,0,1))
    for i in range(7):
        b.block(1.921,(i-3)*.126,1.335,.032,.057,.227,STEEL,.006,.006)
    # A stepped, off-center avionics hatch on the porcelain deck.
    b.block(-.14,-.255,1.894,.89,.49,.034,BLACK,.076,.008)
    b.block(-.14,-.255,1.927,.869,.475,.10,LINEN,.068,.018)
    b.block(-.13,-.255,2.022,.75,.357,.028,WHITE,.043,.008)
    for j in range(5):
        b.block(-.34+j*.103,-.26,2.049,.037,.192,.009,TI,.009,.002)
    b.block(-1.39,0,1.893,.35,.62,.022,LINEN,.065,.006)
    for y in (-.24,.24):
        b.block(-1.41,y,1.915,.22,.042,.014,BRASS,.005,.003)
    return b.build('Pressure hull · exterior equipment',palette)


def mast(palette):
    b = MeshBuilder()
    x,y=-1.02,.135
    b.block(x,y,1.892,.52,.48,.077,STEEL,.074,.017)
    b.block(x,y,1.964,.45,.416,.046,WHITE,.060,.012)
    b.spin((x,y,2.008),(0,0,1),[(0,.177),(.036,.190),(.085,.188),(.111,.140)],
           [BLACK,TI,STEEL],16,top=STEEL)
    b.spin((x,y,2.108),(0,0,1),[(0,.136),(.087,.135),(.116,.110),(.432,.092),(.480,.089)],
           [GOLD,ORANGE,TI,STEEL],12,top=STEEL)
    for dz in (.172,.369):
        b.spin((x,y,2.105+dz),(0,0,1),[(0,.119),(.029,.119)],BLACK,12,top=BLACK)
    for s in (-1,1):
        b.rod((x+.073,y+s*.10,2.19),(x+.073,y+s*.10,2.594),.021,BRASS,10)
    b.hose([(x+.128,y-.045,2.013),(x+.202,y-.046,2.104),(x+.207,y-.051,2.254),
            (x+.136,y-.052,2.360),(x+.128,y-.055,2.516),(x+.182,y-.047,2.621),
            (x+.173,y-.041,2.704)],.021,BLACK)
    b.block(x,y,2.566,.30,.31,.085,STEEL,.047,.015)
    b.spin((x,y,2.647),(0,0,1),[(0,.150),(.026,.162),(.081,.162),(.10,.132)],
           [TI,BLACK,STEEL],20,top=STEEL)
    b.build('Telescopic optical mast',palette)
    # The binocular head is yawed toward the two front wheels.
    h=MeshBuilder()
    h.block(.015,0,.031,.355,.55,.128,STEEL,.042,.015)
    for s in (-1,1):
        h.block(.056,s*.263,.045,.180,.071,.23,TI,.026,.018)
        h.spin((.046,s*.279,.211),(0,s,0),[(0,.091),(.052,.093),(.064,.073)],
               [STEEL,TI],sides=16,top=BRASS)
    h.loft([xy_ring(0,0,.157,.42,.742,.078),xy_ring(-.004,0,.205,.501,.843,.095),
            xy_ring(.003,0,.441,.500,.842,.087),xy_ring(.017,0,.484,.457,.782,.067)],
           [LINEN,WHITE,WHITE],LINEN,WHITE)
    h.block(.005,0,.462,.506,.865,.050,BLACK,.084,.011)
    h.block(.003,0,.500,.523,.882,.055,GOLD,.090,.015)
    h.block(.07,0,.553,.25,.55,.012,ORANGE,.042,.002)
    shield=[(-.322,.221),(.329,.221),(.370,.259),(.370,.402),(.332,.447),
            (-.316,.447),(-.363,.404),(-.363,.264)]
    h.prism([(-.253,v,z) for v,z in shield],(-.020,0,0),BLACK)
    for cy,r in [(-.181,.127),(.158,.094)]:
        start=(-.270,cy,.333)
        axis=(-1,0,0)
        h.spin(start,axis,[(0,r*.92),(.016,r),(.052,r),(.058,r*.90),(.061,r*.79)],
               [STEEL,TI,AL,BLACK],sides=24,top=BLACK)
        h.spin(start,axis,[(.060,r*.73),(.067,r*.76),(.075,r*.58),(.079,r*.31)],
               ['Lens coating','Lens coating','Optical glass'],sides=24,smooth=True,top='Optical glass')
    h.spin((-.272,.310,.335),(-1,0,0),[(0,.024),(.012,.021)],TI,sides=12,top='Amber lamp')
    for s in (-1,1):
        h.block(.062,s*.422,.283,.173,.014,.073,STEEL,.010,.003)
        for i in range(3):
            h.block(.010+i*.049,s*.430,.294,.016,.007,.045,BLACK,.002,.001)
    head=h.build('Binocular head · survey optics',palette)
    head.location=(x,y,2.724)
    head.rotation_euler.z=radians(23)


def solar_array(palette):
    b=MeshBuilder()
    def on(x,y,z=0):
        return (x,y,2.052+.185*(x-.35)+.048*y+z)

    for s in (-1,1):
        for x in (.54,1.56):
            foot=(x-.06,s*.55,1.892)
            hinge=on(x,s*.66,-.045)
            b.rod(foot,hinge,.047,STEEL,8)
            b.rod((x+.15,s*.34,1.894),hinge,.029,AL,8)
        y=s*.604
        frame=clipped_rect(1.124,y,1.592,1.15,.048)
        b.prism([on(x,v,-.047) for x,v in frame],(0,0,.066),TI)
        deck=clipped_rect(1.124,y,1.549,1.105,.032)
        b.prism([on(x,v,.019) for x,v in deck],(0,0,.013),BLACK)
        for col in range(5):
            cx=.518+col*.302
            for row in range(3):
                cy=y+(row-1)*.352
                points=clipped_rect(cx,cy,.289,.337,.029)
                cell='Blue cells' if (col+row+(s>0))%4 else 'Ultramarine cells'
                b.sheet([on(x,v,.034) for x,v in points],cell)
                for dy in (-.08,.08):
                    b.sheet([on(x,v,.035) for x,v in clipped_rect(cx,cy+dy,.272,.0045,0)],'Cell bus')
        for cx in (.52,1.66):
            for cy in (y-.55,y+.55):
                b.sheet([on(x,v,.033) for x,v in clipped_rect(cx,cy,.090,.016,.002)],BRASS)
    for x in (.48,1.17,1.77):
        b.rod(on(x-.067,0,.008),on(x+.067,0,.008),.035,BRASS,10)
    b.build('Paired photovoltaic wings · thirty silicon cells',palette)


def antenna(palette):
    b=MeshBuilder()
    x,y=1.68,.593
    b.spin((x,y,1.893),(0,0,1),[(0,.137),(.052,.134),(.10,.089)],
           [STEEL,TI],12,top=STEEL)
    b.rod((x,y,1.97),(x+.225,y+.172,2.225),.041,BRASS,10)
    base=(x+.225,y+.172,2.225)
    b.spin(base,(0,0,1),[(0,.056),(.105,.054),(.135,.027),(.466,.011)],
           [STEEL,BRASS,TI],10,top=TI)
    b.spin((base[0],base[1],2.685),(0,0,1),[(0,.022),(.051,.020),(.064,.013)],BLACK,10,top=BLACK)
    b.build('Telemetry whip',palette)


def build_rover():
    palette=make_materials()
    place_wheels(palette)
    suspension(palette)
    chassis(palette)
    mast(palette)
    solar_array(palette)
    antenna(palette)
    root=bpy.data.objects.new('Selene 07 · six-wheel survey rover',None)
    bpy.context.collection.objects.link(root)
    for obj in bpy.context.scene.objects:
        if obj.type=='MESH':
            obj.parent=root
    bpy.context.view_layer.update()
    return [obj for obj in bpy.context.scene.objects if obj.type=='MESH']


def export_rover(destination):
    bpy.ops.export_scene.gltf(filepath=str(destination/'rover.glb'),export_format='GLB',
        export_texcoords=False,export_normals=True,export_animations=False,export_tangents=False,
        export_yup=True,export_cameras=False,export_lights=False,export_extras=False)


def softbox(name, position, aim, power, color, width, height):
    data=bpy.data.lights.new(name,'AREA')
    data.shape='RECTANGLE'
    data.size, data.size_y=width,height
    data.energy, data.color=power,color
    lamp=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(lamp)
    lamp.location=position
    lamp.rotation_euler=(Vector(aim)-lamp.location).to_track_quat('-Z','Y').to_euler()


def camera_for_cover(scene, parts):
    camera=bpy.data.cameras.new('Product camera')
    obj=bpy.data.objects.new(camera.name,camera)
    bpy.context.collection.objects.link(obj)
    obj.location=(-6.65,-9.45,5.72)
    aim=Vector((0,0,1.42))
    obj.rotation_euler=(aim-obj.location).to_track_quat('-Z','Y').to_euler()
    scene.camera=obj
    camera.lens=60
    bpy.context.view_layer.update()
    points=[part.matrix_world @ v.co for part in parts for v in part.data.vertices]
    def bounds():
        projected=[world_to_camera_view(scene,obj,p) for p in points]
        xx,yy=[p.x for p in projected],[p.y for p in projected]
        return min(xx),max(xx),min(yy),max(yy)
    left,right,bottom,top=bounds()
    camera.lens*=min(.81/(right-left),.84/(top-bottom))
    left,right,bottom,top=bounds()
    camera.shift_x=(left+right)/2-.569
    camera.shift_y=((bottom+top)/2-.502)*scene.render.resolution_y/scene.render.resolution_x


def studio_render(destination, parts):
    scene=bpy.context.scene
    scene.render.engine='CYCLES'
    # OptiX is optional. A standard CPU installation makes the same cover.
    try:
        prefs=bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type='OPTIX'
        prefs.refresh_devices()
        if any(d.type=='OPTIX' for d in prefs.devices):
            for d in prefs.devices:
                d.use=d.type=='OPTIX'
            scene.cycles.device='GPU'
    except (ValueError,RuntimeError):
        pass
    scene.cycles.samples=64
    scene.cycles.use_denoising=True
    scene.cycles.seed=7
    scene.render.resolution_x,scene.render.resolution_y=1120,640
    scene.render.resolution_percentage=100
    scene.view_settings.view_transform='AgX'
    scene.view_settings.look='AgX - Medium High Contrast'
    camera_for_cover(scene,parts)
    bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.003))
    bpy.context.object.name='Ink-blue cyclorama'
    bpy.context.object.data.materials.append(material('Ink blue','202d41',.13,.65))
    world=bpy.data.worlds.new('Dark studio ambient')
    world.use_nodes=True
    world.node_tree.nodes['Background'].inputs['Color'].default_value=(.60,.69,.85,1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value=.21
    scene.world=world
    softbox('Ivory key',(-3.6,-4.7,7.2),(0,0,1.4),1000,(1,.91,.76),5.0,3.7)
    softbox('Cool edge strip',(2.2,3.4,5.5),(.1,0,1.1),980,(.53,.73,1),2.6,4.3)
    softbox('Warm back edge',(-4,2.5,4),(-.7,0,1.6),520,(1,.73,.49),2.5,3.8)
    softbox('Side fill',(3.4,-3.6,4.1),(.1,0,1.23),410,(.63,.80,1),3.4,2.3)
    softbox('Wheel reflection card',(-2.7,-4.4,1.78),(-.65,-.4,.78),100,(.84,.92,1),2.7,.66)
    scene.render.image_settings.file_format='WEBP'
    scene.render.image_settings.color_mode='RGB'
    scene.render.image_settings.quality=94
    scene.render.filepath=str(destination/'rover.webp')
    bpy.ops.render.render(write_still=True)


def main():
    parser=argparse.ArgumentParser(description='用 Blender 生成勘月七号模型与封面')
    parser.add_argument('--output',type=Path,default=Path.cwd(),help='输出目录')
    parser.add_argument('--model-only',action='store_true',help='仅导出 GLB')
    args=parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    destination=args.output.expanduser().resolve()
    destination.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    parts=build_rover()
    export_rover(destination)
    if not args.model_only:
        studio_render(destination,parts)


if __name__=='__main__':
    main()
