#!/usr/bin/env python3
"""Headless Blender 5.0 -> mobile-optimized GLB exporter for Anime City Open World."""

import argparse
import math
import os
import sys
import tempfile

import bmesh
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

HERO_THEMES = {
    "boy2": {
        "outfit": (0.12, 0.24, 0.58),
        "pants": (0.09, 0.14, 0.26),
        "boots": (0.07, 0.08, 0.10),
        "accent": (0.22, 0.74, 0.97),
        "hair": (0.11, 0.14, 0.20),
        "skin": (0.95, 0.78, 0.66),
        "metallic": 0.12,
        "roughness": 0.52,
    },
    "fantasy": {
        "outfit": (0.05, 0.45, 0.34),
        "pants": (0.14, 0.11, 0.18),
        "boots": (0.22, 0.12, 0.06),
        "accent": (0.92, 0.72, 0.16),
        "hair": (0.76, 0.70, 0.96),
        "skin": (0.97, 0.82, 0.72),
        "metallic": 0.22,
        "roughness": 0.44,
    },
    "futuristic": {
        "outfit": (0.08, 0.12, 0.20),
        "pants": (0.06, 0.09, 0.15),
        "boots": (0.10, 0.14, 0.22),
        "accent": (0.04, 0.76, 0.92),
        "hair": (0.38, 0.84, 0.98),
        "skin": (0.96, 0.80, 0.70),
        "metallic": 0.45,
        "roughness": 0.30,
    },
    "golden": {
        "outfit": (0.82, 0.64, 0.18),
        "pants": (0.68, 0.50, 0.14),
        "boots": (0.45, 0.32, 0.09),
        "accent": (0.99, 0.92, 0.52),
        "hair": (0.94, 0.73, 0.22),
        "skin": (0.97, 0.82, 0.72),
        "metallic": 0.58,
        "roughness": 0.26,
    },
    "gothic": {
        "outfit": (0.28, 0.04, 0.12),
        "pants": (0.08, 0.06, 0.10),
        "boots": (0.05, 0.05, 0.06),
        "accent": (0.68, 0.14, 0.36),
        "hair": (0.15, 0.06, 0.12),
        "skin": (0.96, 0.84, 0.78),
        "metallic": 0.16,
        "roughness": 0.48,
    },
    "redtech": {
        "outfit": (0.72, 0.11, 0.13),
        "pants": (0.10, 0.10, 0.12),
        "boots": (0.08, 0.08, 0.09),
        "accent": (0.92, 0.94, 0.96),
        "hair": (0.14, 0.14, 0.17),
        "skin": (0.95, 0.79, 0.68),
        "metallic": 0.25,
        "roughness": 0.40,
    },
    "wedding": {
        "outfit": (0.94, 0.95, 0.98),
        "pants": (0.86, 0.88, 0.94),
        "boots": (0.82, 0.84, 0.90),
        "accent": (0.84, 0.72, 0.32),
        "hair": (0.96, 0.88, 0.68),
        "skin": (0.98, 0.83, 0.74),
        "metallic": 0.18,
        "roughness": 0.32,
    },
}


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Export .blend/.fbx/.obj/.glb to optimized .glb")
    parser.add_argument("--input", required=True, help="Source .blend, .fbx, .obj, or .glb file")
    parser.add_argument("--out", required=True, help="Destination .glb file path")
    parser.add_argument(
        "--kind",
        default="prop",
        choices=("hero", "vehicle", "weapon", "city", "prop", "foliage", "lightpack"),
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


def select_lightpack_cluster():
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if len(meshes) <= 5:
        return
    # Pick the tallest upright pole/curve/cylinder fixture cluster so we export one crisp streetlamp
    best_obj = None
    best_h = -1.0
    for o in meshes:
        _, _, sz = compute_bounds([o])
        score = sz.z - max(sz.x, sz.y) * 0.2
        if score > best_h:
            best_h = score
            best_obj = o
    if not best_obj:
        return
    bmin, bmax, bsz = compute_bounds([best_obj])
    cx = (bmin.x + bmax.x) * 0.5
    cy = (bmin.y + bmax.y) * 0.5
    rad = max(1.6, max(bsz.x, bsz.y) * 1.45)
    keep = set()
    for o in meshes:
        omin, omax, _ = compute_bounds([o])
        ocx = (omin.x + omax.x) * 0.5
        ocy = (omin.y + omax.y) * 0.5
        if math.hypot(ocx - cx, ocy - cy) <= rad:
            keep.add(o.name)
    for o in list(meshes):
        if o.name not in keep:
            remove_object_safely(o)
    print(f"[info] LightPack isolated upright cluster near {best_obj.name}: kept {len(keep)} meshes")


def convert_and_clean_scene(kind, in_path):
    ensure_view_layer_collections(bpy.context.view_layer.layer_collection)
    widgets = collect_armature_widget_objects()

    for obj in list(bpy.data.objects):
        if obj.type in ("CAMERA", "LIGHT", "SPEAKER", "LIGHT_PROBE"):
            remove_object_safely(obj)
        elif obj.name in widgets or is_widget_name(obj.name):
            remove_object_safely(obj)

    visible_meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.visible_get()]
    if not visible_meshes:
        for obj in bpy.data.objects:
            if obj.type == "MESH" and not is_widget_name(obj.name):
                obj.hide_viewport = False
                obj.hide_render = False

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
        if obj.type != "MESH" or not obj.visible_get() or len(obj.data.vertices) == 0:
            remove_object_safely(obj)

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    # Remove flat studio backdrop Plane meshes in hero/prop scenes (including vertical backdrops)
    if kind in ("hero", "prop") and len(meshes) >= 2:
        for obj in list(meshes):
            _, _, sz = compute_bounds([obj])
            low = obj.name.lower()
            thin_dim = min(sz.x, sz.y, sz.z)
            wide_dim = max(sz.x, sz.y, sz.z, 1e-4)
            is_plane_like = (low == "plane" or "backdrop" in low or "studio" in low) and thin_dim < wide_dim * 0.12
            is_huge_floor = max(sz.x, sz.y) > 3.5 and sz.z < max(sz.x, sz.y) * 0.15
            if is_plane_like or is_huge_floor:
                print(f"[info] Dropped studio floor/backdrop mesh: {obj.name} ({sz.x:.2f}x{sz.y:.2f}x{sz.z:.2f})")
                remove_object_safely(obj)

    if kind == "city":
        for obj in list(bpy.data.objects):
            if obj.type == "MESH" and obj.name.lower() in ("watter", "water", "ocean"):
                print(f"[info] Dropped city water slab: {obj.name}")
                remove_object_safely(obj)

    if kind == "lightpack":
        select_lightpack_cluster()

    # Weld split vertices on city/foliage before decimate; strip unused UVs on city so walls merge cleanly
    if kind in ("city", "foliage"):
        city_meshes = [o for o in bpy.data.objects if o.type == "MESH"]
        _, _, csz = compute_bounds(city_meshes) if city_meshes else (None, None, Vector((1, 1, 1)))
        weld_dist = max(csz.x, csz.y, 1.0) * 0.0018 if kind == "city" else 0.002
        for obj in city_meshes:
            try:
                if kind == "city":
                    while len(obj.data.uv_layers) > 0:
                        obj.data.uv_layers.remove(obj.data.uv_layers[0])
                bm = bmesh.new()
                bm.from_mesh(obj.data)
                bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld_dist)
                bm.to_mesh(obj.data)
                bm.free()
                obj.data.update()
            except Exception as exc:
                print(f"[warn] weld {obj.name}: {exc}")

    # Assign clean base PBR materials where absent
    for obj in [o for o in bpy.data.objects if o.type == "MESH"]:
        if len(obj.data.materials) == 0:
            mat = bpy.data.materials.new(name=f"AutoMat_{kind}")
            mat.use_nodes = True
            obj.data.materials.append(mat)


def count_total_tris():
    total = 0
    for obj in [o for o in bpy.data.objects if o.type == "MESH"]:
        obj.data.calc_loop_triangles()
        total += len(obj.data.loop_triangles)
    return total


def decimate_scene(max_tris, kind):
    total_tris = count_total_tris()
    print(f"[info] Pre-decimate triangles: {total_tris} (budget {max_tris})")
    if total_tris <= max_tris or total_tris == 0:
        return total_tris

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    # For city buildings, planar dissolve removes flat subdivided quad walls cleanly first
    if kind == "city":
        for obj in meshes:
            if len(obj.data.polygons) < 40:
                continue
            try:
                mod = obj.modifiers.new(name="PlanarDissolve", type="DECIMATE")
                mod.decimate_type = "DISSOLVE"
                mod.angle_limit = math.radians(10.0)
                mod.use_dissolve_boundaries = True
                bpy.ops.object.select_all(action="DESELECT")
                obj.select_set(True)
                bpy.context.view_layer.objects.active = obj
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except Exception as exc:
                print(f"[warn] planar dissolve {obj.name}: {exc}")
        total_tris = count_total_tris()
        print(f"[info] Post-planar triangles: {total_tris}")
        if total_tris <= max_tris:
            return total_tris

    # Two-pass collapse accounting cleanly for low-poly un-decimated trims
    for pass_idx in range(2):
        total_tris = count_total_tris()
        if total_tris <= max_tris * 1.05:
            break
        fixed_tris = 0
        decim_tris = 0
        for obj in meshes:
            if len(obj.data.polygons) < 40:
                fixed_tris += len(obj.data.loop_triangles)
            else:
                decim_tris += len(obj.data.loop_triangles)
        if decim_tris <= 0:
            break
        avail = max(400, max_tris - fixed_tris)
        ratio = max(0.002, min(0.95, float(avail) / float(decim_tris)))
        for obj in meshes:
            if len(obj.data.polygons) < 40:
                continue
            try:
                mod = obj.modifiers.new(name=f"MobileDecim{pass_idx}", type="DECIMATE")
                mod.decimate_type = "COLLAPSE"
                mod.ratio = ratio
                bpy.ops.object.select_all(action="DESELECT")
                obj.select_set(True)
                bpy.context.view_layer.objects.active = obj
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except Exception as exc:
                print(f"[warn] decimate failed on {obj.name}: {exc}")

    after_tris = count_total_tris()
    print(f"[info] Post-decimate triangles: {after_tris}")
    return after_tris


def normalize_world_bounds(kind, in_path):
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if not meshes:
        return
    min_v, max_v, size = compute_bounds(meshes)

    if kind in ("vehicle", "weapon") and size.x > size.y * 1.15:
        pivot_center = Vector(((min_v.x + max_v.x) * 0.5, (min_v.y + max_v.y) * 0.5, min_v.z))
        bpy.ops.object.select_all(action="DESELECT")
        for obj in meshes:
            offset = obj.location - pivot_center
            obj.location = Vector((-offset.y, offset.x, offset.z)) + pivot_center
            obj.rotation_euler.z += math.pi * 0.5
            obj.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        min_v, max_v, size = compute_bounds(meshes)

    if kind == "hero" and size.y > size.x * 1.35:
        # Rotate hero so left-right arms span X and front toes face -Y (glTF +Z forward)
        pivot_center = Vector(((min_v.x + max_v.x) * 0.5, (min_v.y + max_v.y) * 0.5, min_v.z))
        bpy.ops.object.select_all(action="DESELECT")
        for obj in meshes:
            offset = obj.location - pivot_center
            obj.location = Vector((offset.y, -offset.x, offset.z)) + pivot_center
            obj.rotation_euler.z -= math.pi * 0.5
            obj.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        min_v, max_v, size = compute_bounds(meshes)
        # Verify toes point toward -Y (glTF +Z); flip 180° around Z if backwards
        foot_ys = []
        foot_cut = min_v.z + 0.12 * size.z
        for obj in meshes:
            mw = obj.matrix_world
            for v in obj.data.vertices:
                wc = mw @ v.co
                if wc.z <= foot_cut:
                    foot_ys.append(wc.y - (min_v.y + max_v.y) * 0.5)
        if foot_ys and (sum(foot_ys) / len(foot_ys)) > 0.008:
            bpy.ops.object.select_all(action="DESELECT")
            for obj in meshes:
                offset = obj.location - pivot_center
                obj.location = Vector((-offset.x, -offset.y, offset.z)) + pivot_center
                obj.rotation_euler.z += math.pi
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
        target_len = 5.2 if "fbx" in os.path.basename(in_path).lower() else 4.6
        scale_factor = target_len / horiz_max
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
    elif kind == "lightpack":
        scale_factor = 4.6 / max(size.z, 1e-4)
    elif kind == "prop":
        dim_max = max(size.x, size.y, size.z, 1e-4)
        if dim_max > 1.8 or dim_max < 0.08:
            scale_factor = 0.72 / dim_max

    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        obj.location = (obj.location - center_xy) * scale_factor
        obj.scale = obj.scale * scale_factor
        obj.select_set(True)
    if meshes:
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    _, _, final_sz = compute_bounds(meshes)
    print(
        f"[info] Normalized bounds (m): X={final_sz.x:.2f} Y={final_sz.y:.2f} Z={final_sz.z:.2f}, meshes={len(meshes)}"
    )


def has_valid_image_texture(mat):
    if not mat.use_nodes or not mat.node_tree:
        return False
    for node in mat.node_tree.nodes:
        if node.type == "TEX_IMAGE" and node.image is not None:
            try:
                if node.image.size[0] > 0 and node.image.size[1] > 0:
                    return True
            except Exception:
                pass
    return False


def get_hero_theme(in_path):
    low = os.path.basename(in_path).lower()
    for key, theme in HERO_THEMES.items():
        if key in low:
            return theme
    return HERO_THEMES["fantasy"]


def paint_hero_vertex_colors(theme):
    # Apply crisp multi-zone anime outfit + skin + hair vertex colors on normalized Z (0..1.75m)
    for obj in [o for o in bpy.data.objects if o.type == "MESH"]:
        mesh = obj.data
        mesh.calc_normals() if hasattr(mesh, "calc_normals") else None
        if "Col" in mesh.color_attributes:
            vcol = mesh.color_attributes["Col"]
        else:
            vcol = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
        mesh.color_attributes.active_color = vcol

        verts = mesh.vertices
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                vi = mesh.loops[li].vertex_index
                co = verts[vi].co
                no = verts[vi].normal
                z = co.z
                r_xy = math.hypot(co.x, co.y)

                if z < 0.22:
                    base = theme["boots"]
                elif z < 0.62:
                    base = theme["pants"] if r_xy < 0.22 else theme["outfit"]
                elif z < 1.37:
                    # Add accent belt / collar highlights around waist & shoulders
                    if 0.88 <= z <= 0.96 or (1.26 <= z <= 1.37 and r_xy < 0.14):
                        base = theme["accent"]
                    elif r_xy > 0.20 and z > 0.95:
                        base = theme["skin"] if z < 1.15 and abs(co.x) > 0.24 else theme["outfit"]
                    else:
                        base = theme["outfit"]
                elif z < 1.56:
                    # Face/neck vs back/side hair
                    if abs(co.x) < 0.11 and co.y < 0.06 and z > 1.38:
                        base = theme["skin"]
                    else:
                        base = theme["hair"]
                else:
                    base = theme["hair"]

                shade = max(0.74, min(1.06, 0.88 + 0.16 * no.z - 0.06 * no.y))
                vcol.data[li].color = (
                    min(1.0, base[0] * shade),
                    min(1.0, base[1] * shade),
                    min(1.0, base[2] * shade),
                    1.0,
                )


def style_materials(kind, in_path):
    in_low = os.path.basename(in_path).lower()

    if kind == "hero":
        theme = get_hero_theme(in_path)
        paint_hero_vertex_colors(theme)
        for mat in bpy.data.materials:
            if has_valid_image_texture(mat):
                continue
            mat.use_nodes = True
            nt = mat.node_tree
            nt.nodes.clear()
            out_node = nt.nodes.new("ShaderNodeOutputMaterial")
            bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
            vcol = nt.nodes.new("ShaderNodeVertexColor")
            vcol.layer_name = "Col"
            bsdf.inputs["Metallic"].default_value = theme["metallic"]
            bsdf.inputs["Roughness"].default_value = theme["roughness"]
            nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
            nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])
        return

    city_palette = [
        (0.11, 0.22, 0.36),
        (0.20, 0.26, 0.33),
        (0.28, 0.33, 0.40),
        (0.24, 0.24, 0.28),
        (0.39, 0.45, 0.52),
        (0.34, 0.32, 0.30),
        (0.08, 0.14, 0.22),
    ]

    for idx, mat in enumerate(bpy.data.materials):
        if has_valid_image_texture(mat):
            continue
        mname = (mat.name or "").lower()
        mat.use_nodes = True
        nt = mat.node_tree

        # Preserve existing Principled BSDF base color if set & not linked to broken image
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        out_node = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
        existing_col = None
        if bsdf and not bsdf.inputs["Base Color"].is_linked:
            c = bsdf.inputs["Base Color"].default_value
            # Only trust existing non-default-grey color on simple Principled materials
            if not (abs(c[0] - 0.8) < 0.02 and abs(c[1] - 0.8) < 0.02 and abs(c[2] - 0.8) < 0.02):
                existing_col = (c[0], c[1], c[2])

        nt.nodes.clear()
        out_node = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

        col = existing_col or (0.45, 0.48, 0.52)
        met = 0.2
        rough = 0.55
        emit_col = None

        if kind == "vehicle":
            if "cascavel" in mname or "fbx" in in_low:
                if "tire" in mname or "wheel" in mname or "rubber" in mname:
                    col, met, rough = (0.06, 0.07, 0.08), 0.05, 0.88
                elif "element" in mname or "gun" in mname or "hatch" in mname:
                    col, met, rough = (0.16, 0.18, 0.15), 0.65, 0.38
                else:
                    col, met, rough = (0.24, 0.30, 0.14), 0.35, 0.52
            elif "r8" in in_low:
                if "tire" in mname or "wheel" in mname or "black" in mname:
                    col, met, rough = (0.06, 0.07, 0.09), 0.1, 0.82
                elif "glass" in mname or "window" in mname:
                    col, met, rough = (0.05, 0.08, 0.14), 0.88, 0.06
                elif "chrome" in mname or "rim" in mname:
                    col, met, rough = (0.85, 0.88, 0.92), 0.95, 0.10
                else:
                    col, met, rough = (0.76, 0.08, 0.10), 0.78, 0.18
            else:
                if "paint_main" in mname or "body" in mname:
                    col, met, rough = (0.08, 0.28, 0.82), 0.80, 0.16
                elif "paint_black" in mname or "carbon" in mname or "grille" in mname:
                    col, met, rough = (0.07, 0.08, 0.10), 0.35, 0.26
                elif "glass" in mname or "windshield" in mname:
                    col, met, rough = (0.05, 0.08, 0.12), 0.85, 0.06
                elif "chrome" in mname or "metal" in mname:
                    col, met, rough = (0.86, 0.89, 0.94), 0.95, 0.08
                elif "brake" in mname or "tail" in mname:
                    col, met, rough = (0.82, 0.08, 0.08), 0.25, 0.25
                elif "rubber" in mname or "tire" in mname:
                    col, met, rough = (0.04, 0.04, 0.05), 0.05, 0.85
                elif existing_col:
                    col = existing_col
                else:
                    col, met, rough = (0.14, 0.24, 0.56), 0.65, 0.28
        elif kind == "weapon":
            if "wood" in mname:
                col, met, rough = (0.48, 0.18, 0.07), 0.05, 0.48
            elif "glass" in mname:
                col, met, rough = (0.04, 0.45, 0.72), 0.85, 0.10
            else:
                col, met, rough = (0.14, 0.16, 0.18), 0.82, 0.34
        elif kind == "city":
            col = city_palette[idx % len(city_palette)]
            met, rough = 0.36, 0.38
        elif kind == "foliage":
            col, met, rough = (0.12, 0.32, 0.14), 0.0, 0.80
        elif kind == "lightpack":
            if existing_col and (existing_col[0] > 0.65 or existing_col[1] > 0.55):
                col = existing_col
                emit_col = (1.0, 0.88, 0.45, 1.0)
                met, rough = 0.1, 0.25
            else:
                col = existing_col or (0.15, 0.18, 0.22)
                met, rough = 0.65, 0.35

        bsdf.inputs["Base Color"].default_value = (col[0], col[1], col[2], 1.0)
        bsdf.inputs["Metallic"].default_value = met
        bsdf.inputs["Roughness"].default_value = rough
        if emit_col and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emit_col
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = 2.2
        nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])


def image_needs_alpha(img):
    try:
        if img.channels < 4:
            return False
        px = img.pixels
        n = len(px)
        if n == 0:
            return False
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
                bpy.data.images.remove(img, do_unlink=True)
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


def export_glb_safe(out_path):
    props = {p.identifier for p in bpy.ops.export_scene.gltf.get_rna_type().properties}
    kw = {
        "filepath": out_path,
        "export_format": "GLB",
        "use_visible": True,
        "export_cameras": False,
        "export_lights": False,
        "export_texcoords": True,
        "export_normals": True,
        "export_materials": "EXPORT",
        "export_image_format": "AUTO",
        "export_jpeg_quality": 76,
        "export_apply": True,
        "export_draco_mesh_compression_enable": False,
    }
    if "export_attributes" in props:
        kw["export_attributes"] = True
    if "export_vertex_color" in props:
        kw["export_vertex_color"] = "ACTIVE"
    if "export_all_vertex_colors" in props:
        kw["export_all_vertex_colors"] = False
    bpy.ops.export_scene.gltf(**kw)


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
        elif ext in (".glb", ".gltf"):
            bpy.ops.import_scene.gltf(filepath=in_path)
        else:
            raise ValueError(f"Unsupported input format: {ext}")

    strip_world_hdri()
    search_dirs = [os.path.dirname(in_path)]
    if args.tex_dir:
        search_dirs.insert(0, os.path.abspath(args.tex_dir))
    resolve_missing_textures(search_dirs)

    convert_and_clean_scene(args.kind, in_path)
    decimate_scene(args.max_tris, args.kind)
    normalize_world_bounds(args.kind, in_path)
    style_materials(args.kind, in_path)
    optimize_images(args.max_tex)
    export_glb_safe(out_path)

    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"[done] Exported {out_path} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
