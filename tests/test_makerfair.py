import math
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import cadquery as cq
from OCP.BRepAdaptor import BRepAdaptor_Surface
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'cad'))
from makerfair import DEFAULTS, generate, load_source

SOURCE = Path(sys.argv.pop(1))
VALUES = dict(width_base_1=64, length_base_1=150, height_base_1=15,
              outer_diameter=35, thickness_wheel=19, inner_diameter=24,
              wheel_patttern_circle=12, circle_row=2, corcle_collumn=4)

def part(assembly, name):
    return next(child.obj for child in assembly.children if child.name == name)

def cylinder_faces(shape, radius):
    return [face for face in shape.Faces() if face.geomType() == 'CYLINDER'
            and math.isclose(BRepAdaptor_Surface(face.wrapped).Cylinder().Radius(), radius, abs_tol=1e-6)]

class ExportTest(unittest.TestCase):
    def test_regenerated_step_has_real_solids_and_dimensions(self):
        with TemporaryDirectory() as work:
            target = str(Path(work) / 'car.step')
            generate(SOURCE, target, VALUES)
            output = load_source(target)
            base = part(output, 'Base_level_1:1')
            axle = part(output, 'Front_axis:1')
            wheel = part(output, 'front_wheel:1')
            lid = part(output, 'top_plate:1')
            self.assertEqual(output.name, 'SophiAtom')
            self.assertEqual(len(output.children), 18)
            self.assertTrue(part(output, 'MOSAICO').isValid())
            self.assertFalse(any(child.name == 'Spoiler' for child in output.children))
            for obj in (base, axle, wheel, lid):
                self.assertTrue(obj.isValid())
                self.assertEqual(len(obj.Solids()), 1)
            for a,b in zip((base.BoundingBox().xlen, base.BoundingBox().ylen, base.BoundingBox().zlen), (64,150,15)):
                self.assertAlmostEqual(a,b,places=3)
            self.assertAlmostEqual(lid.BoundingBox().ylen, 150, places=3)
            # The IGES conversion can store the rounded corners as spline faces.
            # Probe both sides of the 4 mm profile to verify the exported geometry.
            bounds = base.BoundingBox()
            radius = 4
            for x, sx in ((bounds.xmin, -1), (bounds.xmax, 1)):
                for y, sy in ((bounds.ymin, -1), (bounds.ymax, 1)):
                    center_x = x - sx * radius
                    center_y = y - sy * radius
                    for angle in map(math.radians, (25, 45, 65)):
                        for edge, inside in ((radius - .025, True), (radius + .025, False)):
                            point = (center_x + sx * edge * math.cos(angle),
                                     center_y + sy * edge * math.sin(angle),
                                     bounds.zmin + .5)
                            self.assertEqual(base.isInside(point), inside, point)
            self.assertAlmostEqual(axle.BoundingBox().xlen, 78, places=3)
            self.assertAlmostEqual(wheel.BoundingBox().zlen, 19, places=3)
            self.assertTrue(cylinder_faces(wheel, 17.5))
            self.assertTrue(cylinder_faces(wheel, 12))
            self.assertEqual(len(cylinder_faces(wheel, 1.975)), 12)
            studs = cylinder_faces(lid, 2.4)
            self.assertGreater(len(studs), 0)
            self.assertLess(len(studs), 67)
            centers = [BRepAdaptor_Surface(face.wrapped).Cylinder().Location() for face in studs]
            center_row = sorted(p.Y() for p in centers if math.isclose(p.X(), 0, abs_tol=1e-6))
            self.assertGreaterEqual(len(center_row), 3)
            self.assertAlmostEqual(center_row[1] - center_row[0], 8, places=3)
            self.assertAlmostEqual(center_row[2] - center_row[1], 8, places=3)

    def test_largest_base_keeps_the_wheels_outside_the_chassis(self):
        values = dict(DEFAULTS, width_base_1=200, length_base_1=200)
        with TemporaryDirectory() as work:
            target = Path(work) / 'SophiAtom.step'
            generate(SOURCE, target, values)
            output = load_source(target)
            self.assertEqual(len(output.children), 18)
            base = part(output, 'Base_level_1:1')
            self.assertTrue(base.isValid())
            bounds = base.BoundingBox()
            self.assertAlmostEqual(bounds.xlen, 200, places=3)
            self.assertAlmostEqual(bounds.ylen, 200, places=3)
            self.assertAlmostEqual(part(output, 'Front_axis:1').BoundingBox().xlen, 214, places=3)
            for kind in ('front_wheel', 'rear_wheel'):
                wheels = [node.obj.moved(node.loc).BoundingBox() for node in output.children
                          if node.name.split(':')[0] == kind]
                self.assertEqual(len(wheels), 2)
                left, right = sorted(wheels, key=lambda wheel: wheel.center.x)
                self.assertLess(left.xmax, bounds.xmin + 2)
                self.assertGreater(right.xmin, bounds.xmax - 2)


if __name__ == '__main__':
    unittest.main()


