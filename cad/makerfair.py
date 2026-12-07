"""Generate a local solid assembly from the SophiAtom STEP and its exposed dimensions."""

import argparse
import json
import math
import sys

import cadquery as cq

DEFAULTS = {
    "width_base_1": 60, "length_base_1": 94, "height_base_1": 14,
    "outer_diameter": 33, "thickness_wheel": 14, "inner_diameter": 23,
    "wheel_patttern_circle": 10, "circle_row": 3, "corcle_collumn": 5,
}
LIMITS = {
    "width_base_1": (58, 200), "length_base_1": (92, 200),
    "height_base_1": (13, 22), "outer_diameter": (28, 48),
    "thickness_wheel": (14, 28), "inner_diameter": (17, 37),
    "wheel_patttern_circle": (4, 24), "circle_row": (0, 5), "corcle_collumn": (1, 7),
}
COUNTS = {"wheel_patttern_circle", "circle_row", "corcle_collumn"}
CHASSIS = {"Base_level_1", "middle_base", "top_plate"}
WHEELS = {"front_wheel", "rear_wheel"}
WHEEL_KEYS = {"outer_diameter", "thickness_wheel", "inner_diameter", "wheel_patttern_circle"}
REAR_PARTS = {"Mini_servo", "servo_ear", "rear_wheel"}
FRONT_PARTS = {"front_wheel_bearing_1", "front_wheel_bearing_2", "front_wheel"}
AXES = ((1, 0, 0), (0, 1, 0), (0, 0, 1))
EDGE = 350
TOL = 1e-6
STUD_RADIUS = 2.4
STUD_HEIGHT = 1.8
TOP_Y = -21.512655575311
DECK_SURFACE = 37


class CadGeometryError(ValueError):
    pass


def load_source(filename):
    return cq.Assembly.load(str(filename))


def validate(values):
    if not isinstance(values, dict) or values.keys() != DEFAULTS.keys():
        raise CadGeometryError("CAD_PARAMETERS")
    for key, value in values.items():
        lo, hi = LIMITS[key]
        if type(value) not in (int, float) or not math.isfinite(value) or not lo <= value <= hi:
            raise CadGeometryError("CAD_PARAMETERS")
        if key in COUNTS and value != int(value):
            raise CadGeometryError("CAD_PARAMETERS")
    if values["outer_diameter"] - values["inner_diameter"] < 4:
        raise CadGeometryError("CAD_WHEEL_WALL")
    # The existing 8 mm grid requires enough room for the selected number of rows and columns.
    if 2 * (8 * values["circle_row"] + STUD_RADIUS) > values["width_base_1"]:
        raise CadGeometryError("CAD_STUD_SPACE")
    if 2 * (3.75 + 8 * values["corcle_collumn"] + STUD_RADIUS) > values["length_base_1"]:
        raise CadGeometryError("CAD_STUD_SPACE")
    hole_radius = max(4.2, values["inner_diameter"] / 2 - 2.375)
    if 2 * hole_radius * math.sin(math.pi / values["wheel_patttern_circle"]) < 4.0:
        raise CadGeometryError("CAD_WHEEL_PATTERN")


def region(axis, low, high):
    start = [-EDGE] * 3
    dimensions = [2 * EDGE] * 3
    start[axis] = low
    dimensions[axis] = high - low
    return cq.Solid.makeBox(*dimensions, tuple(start))


def stretch(shape, axis, at, delta, keep_high=False):
    """Insert or remove a straight section while translating features beyond the cut."""
    if abs(delta) < TOL:
        return shape
    direction = cq.Vector(*AXES[axis])
    low = at + min(delta, 0) if keep_high else at
    high = at if keep_high else at - min(delta, 0)
    left = shape.intersect(region(axis, -EDGE, low))
    right = shape.intersect(region(axis, high, EDGE))
    branches = [left.translate(direction * -delta) if keep_high else left,
                right if keep_high else right.translate(direction * delta)]
    if delta > 0:
        plane = cq.Face.makePlane(EDGE, EDGE, direction * at, direction)
        cross_section = shape.intersect(plane)
        for face in cross_section.Faces():
            branches.append(cq.Solid.extrudeLinear(
                face.outerWire(), face.innerWires(), direction * (-delta if keep_high else delta)
            ))
    return branches[0].fuse(*branches[1:], tol=TOL).clean()


def cylinder(radius, height, z, point=(0, 0)):
    return cq.Solid.makeCylinder(radius, height, cq.Vector(*point, z))


def upper_plate(plate, values, length_delta, flat_top):
    center_y = TOP_Y - length_delta / 2
    rows = int(values["circle_row"])
    columns = int(values["corcle_collumn"])
    y_offsets = [-(3.75 + 8 * i) for i in range(columns + 1)]
    y_offsets.extend(3.75 + 8 * i for i in range(columns - 1))
    studs = []
    for row in range(-rows, rows + 1):
        x = row * 8
        for dy in y_offsets:
            y = center_y + dy
            # Keep the pattern clear of the original mounting holes and curved outer edge.
            probes = [(x, y)] + [(x + 2.55 * math.cos(i * math.pi / 4),
                                  y + 2.55 * math.sin(i * math.pi / 4)) for i in range(8)]
            if not all(plate.isInside((px, py, flat_top - .05), TOL) for px, py in probes):
                continue
            studs.append(cylinder(STUD_RADIUS, STUD_HEIGHT + .03, flat_top - .03, (x, y)))
    if not studs:
        raise CadGeometryError("CAD_STUD_SPACE")
    return plate.fuse(*studs, tol=TOL).clean()


def chassis_part(node, kind, values, dx, dl, dz):
    shape = node.obj.moved(node.loc)
    geometry = bool(dx or dl)
    change_pattern = kind == "top_plate" and (geometry or any(values[key] != DEFAULTS[key] for key in ("circle_row","corcle_collumn")))
    if change_pattern:
        shape = shape.intersect(region(2, -EDGE, DECK_SURFACE))
    if geometry:
        shape = stretch(shape, 0, 25.15, dx)
        shape = stretch(shape, 0, -25.15, dx, keep_high=True)
        shape = stretch(shape, 1, -27, dl, keep_high=True)
    if kind == "Base_level_1" and dz:
        shape = stretch(shape, 2, 12.25, dz)
    if change_pattern:
        shape = upper_plate(shape, values, dl, DECK_SURFACE)
    if kind != "Base_level_1" and dz:
        shape = shape.translate((0, 0, dz))
    return shape


def at_polar(rad, theta):
    return rad * math.cos(theta), rad * math.sin(theta)


def wheel_part(stock, kind, values):
    outside = values["outer_diameter"] / 2
    inside = values["inner_diameter"] / 2
    height = values["thickness_wheel"]
    count = int(values["wheel_patttern_circle"])
    shoulder = 1.5
    cavity_floor = 2
    rim_start = height - 4
    front = kind == "front_wheel"

    tire = (cq.Workplane("XY").circle(outside).extrude(height)
            .edges("%Circle").fillet(shoulder).val())
    bowl = cq.Solid.makeCone(6.75, inside, rim_start - cavity_floor, (0, 0, cavity_floor))
    recess = cylinder(inside, 4.1, rim_start)
    tire = tire.cut(bowl, recess, tol=TOL)
    if front:
        mount = stock.intersect(cylinder(6.2, 6, 0))
    else:
        # Keep the distinctive servo horn socket and the entire inboard flange from the STEP.
        mount = stock.intersect(cylinder(6.2, 6, 0)).fuse(stock.intersect(region(2, -4, 0)), tol=TOL)
    tire = tire.cut(cylinder(6.18, 6.01, -.01), tol=TOL).fuse(mount, tol=TOL)

    pattern_radius = inside - 2.375
    cutouts = [
        cylinder(1.975, height, -.02 if front else 2, at_polar(pattern_radius, (i + .5) * math.tau / count))
        for i in range(count)
    ]
    # The imported rim has a repeating pair of rounded tread grooves for each sector.
    groove_depth = min(1.0, outside * .06)
    phase = math.pi if front else math.pi / 2
    for i in range(count):
        theta = phase + i * math.tau / count
        groove_spacing = min(math.tau / count * .21, 1.59 / outside)
        for sign in (-1, 1):
            center = at_polar(outside + 2.0 - groove_depth, theta + sign * groove_spacing)
            cutouts.append(cylinder(2, height - 2 * shoulder, shoulder, center))
    return tire.cut(*cutouts, tol=TOL).clean()


def solid(shape, name):
    bodies = shape.Solids()
    if len(bodies) != 1 or not bodies[0].isValid():
        raise CadGeometryError("CAD_SHAPE_INVALID", name)
    return bodies[0]


def generate(source, destination, values):
    validate(values)
    car = load_source(source)
    dx = (values["width_base_1"] - 60) / 2
    dl = values["length_base_1"] - 94
    dz = values["height_base_1"] - 14
    adjusted_wheels = any(values[key] != DEFAULTS[key] for key in WHEEL_KEYS)
    redesigned = {}
    for node in car.children:
        kind = node.name.split(":")[0]
        if kind in CHASSIS:
            node.obj = solid(chassis_part(node, kind, values, dx, dl, dz), node.name)
            node.loc = cq.Location()
        elif kind == "MOSAICO" and dz:
            node.loc = cq.Location(cq.Vector(0, 0, dz)) * node.loc
        elif kind == "Front_axis" and dx:
            axle = stretch(node.obj, 0, 12, dx)
            node.obj = solid(stretch(axle, 0, -12, dx, keep_high=True), node.name)
        elif kind in FRONT_PARTS or kind in REAR_PARTS:
            side = node.obj.moved(node.loc).BoundingBox().center.x
            # Follow the widened side mounts and keep the two rear servos clear on narrower bases.
            width_shift = dx if kind in FRONT_PARTS else max(0, dx)
            shift = cq.Vector(width_shift * (1 if side > 0 else -1),
                              -dl if kind in REAR_PARTS else 0, 0)
            if shift.Length > TOL:
                node.loc = cq.Location(shift) * node.loc
            if kind in WHEELS and adjusted_wheels:
                # The two mirrored occurrences share the same wheel design.
                if kind not in redesigned:
                    redesigned[kind] = solid(wheel_part(node.obj, kind, values), node.name)
                node.obj = redesigned[kind]
    if not car.export(str(destination), exportType="STEP"):
        raise CadGeometryError("CAD_EXPORT_FAILED")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("source")
    parser.add_argument("step")
    args = parser.parse_args()
    try:
        generate(args.source, args.step, json.load(sys.stdin))
    except CadGeometryError as error:
        print(json.dumps({"error": error.args[0], "detail": " ".join(error.args[1:])}), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())


