#!/usr/bin/env python3
"""Headless Blender 5.0 -> mobile-optimized GLB exporter for Anime City Open World."""

import argparse
import math
import os
import sys
import tempfile

import bpy
from mathutils import Vector


WIDGET_KEYWORDS = (
    "wgt-",
    "wgt_",
    "cs_",
    "widget",
    "boneshape",
    "customshape",
    "rig_ui",
    "righelper",
    "cutter",
    "bool_",
    "cage_",
)


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Export .blend/.fbx/.obj to optimized .glb")
    parser.add_argument("--input", required=True, help="Source .blend, .fbx, or .obj file")
    parser.add_argument("--out", required=True, help="Destination .glb file path")
    parser.add_argument(
        "--kind",
        default="prop",
        choices=("hero", "vehicle", "weapon", "city", "prop", "foliage"),
        help="Asset category controlling normalization and cleanup",
    )
    parser.add_argument("--max-tris", type=int, default=14000, help="Target triangle cap")
    parser.add_argument("--max-tex", type=int, default=512, help="Max texture width/height px")
    parser.add_argument("--tex-dir", default="", help="Extra folder to resolve missing textures")
    return parser.parse_args(argv)


def is_widget_name(name):
    low = (name or "").lower()
    return any(k in low for k in WIDGET_KEYWORDS)


def remove_object_safely(obj):
    if obj and obj.name in bpy.data.objects:
        bpy.data.objects.remove(obj, do_unlink=True)


def strip_world_hdri():
    for world in list(bpy.data.worlds):
        if world.use_nodes and world.node_tree:
            for node in list(world.node_tree.nodes):
                if node.type in ("TEX_ENVIRONMENT", "TEX_IMAGE"):
                    world.node_tree.nodes.remove(node)


def collect_armature_widget_objects():
    widgets = set()
    for obj in bpy.data.objects:
        if obj.type == "ARMATURE" and obj.pose:
            for pbone in obj.pose.bones:
                if getattr(pbone, "custom_shape", None):
                    widgets.add(pbone.custom_shape.name)
    return widgets


def ensure_view_layer_collections(layer_col):
    if is_widget_name(layer_col.name):
        layer_col.exclude = True
        return
    for child in layer_col.children:
        ensure_view_layer_collections(child)


def resolve_missing_textures(search_dirs):
    for d in search_dirs:
        if d and os.path.isdir(d):
            try:
                bpy.ops.file.find_missing_files(directory=d)
            except Exception as exc:
                print(f"[warn] find_missing_files({d}): {exc}")


def convert_and_clean_scene(kind):
    ensure_view_layer_collections(bpy.context.view_layer.layer_collection)
    widgets = collect_armature_widget_objects()

    for obj in list(bpy.data.objects):
        if obj.type in ("CAMERA", "LIGHT", "SPEAKER", "LIGHT_PROBE"):
            remove_object_safely(obj)
        elif obj.name in widgets or is_widget_name(obj.name):
            remove_object_safely(obj)

    visible_meshes = [
        o for o in bpy.data.objects if o.type == "MESH" and o.visible_get()
    ]
    if not visible_meshes:
        for obj in bpy.data.objects:
            if obj.type == "MESH" and not is_widget_name(obj.name):
                obj.hide_viewport = False
                obj.hide_render = False

    # Cap subdivision levels before baking modifiers to keep export crisp & fast
    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or not obj.visible_get():
            continue
        for mod in obj.modifiers:
            if mod.type == "SUBSURF":
                mod.levels = min(mod.levels, 1)
                mod.render_levels = min(mod.render_levels, 1)

    convertible = [
        o
        for o in bpy.data.objects
        if o.visible_get() and o.type in ("MESH", "CURVE", "SURFACE", "META", "FONT")
    ]
    for obj in convertible:
        if obj.name not in bpy.data.objects:
            continue
        try:
            if obj.data and obj.data.users > 1:
                obj.data = obj.data.copy()
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.convert(target="MESH")
        except Exception as exc:
            print(f"[warn] convert failed on {obj.name}: {exc}")

    bpy.ops.object.select_all(action="DESELECT")
    meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.visible_get()]
    for obj in meshes:
        obj.select_set(True)
    if meshes:
        bpy.context.view_layer.objects.active = meshes[0]
        try:
            bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
        except Exception as exc:
            print(f"[warn] parent_clear: {exc}")

    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or not obj.visible_get():
            remove_object_safely(obj)

    for obj in list(bpy.data.objects):
        if obj.type == "MESH" and len(obj.data.vertices) == 0:
            remove_object_safely(obj)

    fallback_palette = {
        "hero": (0.28, 0.34, 0.48, 1.0),
        "vehicle": (0.14, 0.28, 0.65, 1.0),
        "weapon": (0.18, 0.2, 0.22, 1.0),
        "foliage": (0.14, 0.34, 0.16, 1.0),
        "city": (0.45, 0.48, 0.52, 1.0),
        "prop": (0.35, 0.38, 0.42, 1.0),
    }
    for obj in bpy.data.objects:
        if obj.type == "MESH" and len(obj.data.materials) == 0:
            mat = bpy.data.materials.new(name=f"AutoMat_{kind}")
            mat.use_nodes = True
            bsdf = mat.node_tree.nodes.get("Principled BSDF")
            if bsdf:
                bsdf.inputs["Base Color"].default_value = fallback_palette.get(
                    kind, (0.5, 0.5, 0.5, 1.0)
                )
                bsdf.inputs["Roughness"].default_value = 0.4 if kind == "vehicle" else 0.6
                bsdf.inputs["Metallic"].default_value = (
                    0.55 if kind in ("vehicle", "weapon") else 0.05
                )
            obj.data.materials.append(mat)


def decimate_scene(max_tris):
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    total_tris = 0
    for obj in meshes:
        obj.data.calc_loop_triangles()
        total_tris += len(obj.data.loop_triangles)
    print(f"[info] Pre-decimate triangles: {total_tris} (budget {max_tris})")
    if total_tris <= max_tris or total_tris == 0:
        return total_tris

    ratio = max(0.05, min(0.95, float(max_tris) / float(total_tris)))
    for obj in meshes:
        poly_count = len(obj.data.polygons)
        if poly_count < 48:
            continue
        try:
            mod = obj.modifiers.new(name="MobileDecimate", type="DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = ratio
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception as exc:
            print(f"[warn] decimate failed on {obj.name}: {exc}")

    after_tris = 0
    for obj in [o for o in bpy.data.objects if o.type == "MESH"]:
        obj.data.calc_loop_triangles()
        after_tris += len(obj.data.loop_triangles)
    print(f"[info] Post-decimate triangles: {after_tris}")
    return after_tris


def compute_bounds(meshes):
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    for obj in meshes:
        mw = obj.matrix_world
        for corner in obj.bound_box:
            wc = mw @ Vector(corner)
            min_v.x = min(min_v.x, wc.x)
            min_v.y = min(min_v.y, wc.y)
            min_v.z = min(min_v.z, wc.z)
            max_v.x = max(max_v.x, wc.x)
            max_v.y = max(max_v.y, wc.y)
            max_v.z = max(max_v.z, wc.z)
    return min_v, max_v, max_v - min_v


def normalize_world_bounds(kind, in_path):
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if not meshes:
        return
    min_v, max_v, size = compute_bounds(meshes)

    # Align length of vehicles/weapons along Blender Y axis (maps to +Z forward in Three.js)
    if kind in ("vehicle", "weapon") and size.x > size.y * 1.15:
        pivot_center = Vector(
            ((min_v.x + max_v.x) * 0.5, (min_v.y + max_v.y) * 0.5, min_v.z)
        )
        bpy.ops.object.select_all(action="DESELECT")
        for obj in meshes:
            offset = obj.location - pivot_center
            obj.location = Vector((-offset.y, offset.x, offset.z)) + pivot_center
            obj.rotation_euler.z += math.pi * 0.5
            obj.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        min_v, max_v, size = compute_bounds(meshes)

    center_xy = Vector(((min_v.x + max_v.x) * 0.5, (min_v.y + max_v.y) * 0.5, min_v.z))
    if kind == "weapon":
        center_xy.z = (min_v.z + max_v.z) * 0.5

    scale_factor = 1.0
    if kind == "hero" and size.z > 1e-4:
        scale_factor = 1.75 / size.z
    elif kind == "vehicle":
        horiz_max = max(size.x, size.y, 1e-4)
        scale_factor = 4.6 / horiz_max
    elif kind == "weapon":
        dim_max = max(size.x, size.y, size.z, 1e-4)
        scale_factor = 0.85 / dim_max
    elif kind == "foliage":
        if "gras" in os.path.basename(in_path).lower():
            scale_factor = 0.55 / max(size.z, 1e-4)
        else:
            scale_factor = 7.8 / max(size.z, 1e-4)
    elif kind == "city":
        horiz_max = max(size.x, size.y, 1e-4)
        scale_factor = 155.0 / horiz_max
    elif kind == "prop":
        dim_max = max(size.x, size.y, size.z, 1e-4)
        if dim_max > 2.0 or dim_max < 0.08:
            scale_factor = 0.8 / dim_max

    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        obj.location = (obj.location - center_xy) * scale_factor
        obj.scale = obj.scale * scale_factor
        obj.select_set(True)
    if meshes:
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    _, _, final_sz = compute_bounds(meshes)
    print(
        f"[info] Normalized bounds (m): X={final_sz.x:.2f} Y={final_sz.y:.2f} Z={final_sz.z:.2f}, meshes={len(meshes)}"
    )


def image_needs_alpha(img):
    try:
        if img.channels < 4:
            return False
        px = img.pixels
        n = len(px)
        if n == 0:
            return False
        # Sample evenly across channels
        step = max(4, (n // (4 * 4096)) * 4)
        for i in range(3, n, step):
            if px[i] < 0.96:
                return True
        return False
    except Exception:
        return True


def optimize_images(max_tex):
    try:
        bpy.ops.outliner.orphans_purge(do_recursive=True)
    except Exception:
        pass

    tmp_dir = tempfile.mkdtemp(prefix="glbt_")
    for idx, img in enumerate(list(bpy.data.images)):
        if img.name in ("Render Result", "Viewer Node") or img.source == "GENERATED":
            continue
        ext_low = (img.filepath or "").lower()
        if ext_low.endswith((".exr", ".hdr")):
            bpy.data.images.remove(img, do_unlink=True)
            continue
        try:
            w, h = img.size[0], img.size[1]
            if w <= 0 or h <= 0:
                continue
            needs_alpha = image_needs_alpha(img)
            if max(w, h) > max_tex:
                ratio = float(max_tex) / float(max(w, h))
                nw = max(16, int(round(w * ratio)))
                nh = max(16, int(round(h * ratio)))
                img.scale(nw, nh)

            safe_base = "".join(c if c.isalnum() else "_" for c in img.name)[:36] or "tex"
            if needs_alpha:
                out_img = os.path.join(tmp_dir, f"{idx}_{safe_base}.png")
                img.filepath_raw = out_img
                img.file_format = "PNG"
            else:
                out_img = os.path.join(tmp_dir, f"{idx}_{safe_base}.jpg")
                img.filepath_raw = out_img
                img.file_format = "JPEG"

            img.save()
            if img.packed_file:
                img.unpack(method="REMOVE")
            img.filepath = out_img
            img.reload()
            img.pack()
        except Exception as exc:
            print(f"[warn] image optimize {img.name}: {exc}")


def main():
    args = parse_args()
    in_path = os.path.abspath(args.input)
    out_path = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)

    ext = os.path.splitext(in_path)[1].lower()
    if ext == ".blend":
        bpy.ops.wm.open_mainfile(filepath=in_path)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        if ext == ".fbx":
            bpy.ops.import_scene.fbx(filepath=in_path, automatic_bone_orientation=True)
        elif ext == ".obj":
            bpy.ops.wm.obj_import(filepath=in_path)
        else:
            raise ValueError(f"Unsupported input format: {ext}")

    strip_world_hdri()
    search_dirs = [os.path.dirname(in_path)]
    if args.tex_dir:
        search_dirs.insert(0, os.path.abspath(args.tex_dir))
    resolve_missing_textures(search_dirs)

    convert_and_clean_scene(args.kind)
    decimate_scene(args.max_tris)
    normalize_world_bounds(args.kind, in_path)
    optimize_images(args.max_tex)

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_visible=True,
        export_cameras=False,
        export_lights=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_jpeg_quality=76,
        export_apply=True,
        export_draco_mesh_compression_enable=False,
    )
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"[done] Exported {out_path} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
