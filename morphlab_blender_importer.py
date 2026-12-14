bl_info = {
    "name": "MorphLab PBR .ZIP Importer",
    "author": "MorphLab Studio",
    "version": (1, 0, 0),
    "blender": (4, 0, 0),
    "location": "View3D > Sidebar (N) > MorphLab",
    "description": "One-click import of MorphLab PBR .zip packs directly onto the active object",
    "category": "Material",
}

import os
import zipfile
import tempfile
import bpy
from bpy_extras.io_utils import ImportHelper
from bpy.props import StringProperty, FloatProperty


class MORPHLAB_OT_import_zip(bpy.types.Operator, ImportHelper):
    bl_idname = "morphlab.import_zip"
    bl_label = "Import MorphLab .ZIP"
    bl_description = "Extract a MorphLab PBR .zip pack and wire all maps onto the selected object"
    bl_options = {"REGISTER", "UNDO"}

    filename_ext = ".zip"
    filter_glob: StringProperty(default="*.zip", options={"HIDDEN"})
    uv_scale: FloatProperty(name="UV Tiling Scale", default=2.0, min=0.1, max=32.0)

    def execute(self, context):
        zip_path = bpy.path.abspath(self.filepath)
        if not os.path.isfile(zip_path):
            self.report({"ERROR"}, f"ZIP file not found: {zip_path}")
            return {"CANCELLED"}

        pack_name = os.path.splitext(os.path.basename(zip_path))[0]
        # Extract beside the .blend file if saved, otherwise beside the .zip itself
        if bpy.data.filepath:
            base_dir = os.path.join(os.path.dirname(bpy.data.filepath), "morphlab_textures")
        else:
            base_dir = os.path.dirname(zip_path)
        extract_dir = os.path.join(base_dir, pack_name)
        os.makedirs(extract_dir, exist_ok=True)

        with zipfile.ZipFile(zip_path, "r") as zf:
            for member in zf.namelist():
                if member.lower().endswith(".png"):
                    target = os.path.join(extract_dir, os.path.basename(member))
                    with zf.open(member) as src, open(target, "wb") as dst:
                        dst.write(src.read())

        mat = bpy.data.materials.new(name=f"M_{pack_name}")
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()

        out = nt.nodes.new("ShaderNodeOutputMaterial")
        out.location = (560, 0)
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.location = (200, 0)
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        tex_coord.location = (-960, 0)
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.location = (-740, 0)
        mapping.inputs["Scale"].default_value = (self.uv_scale, self.uv_scale, self.uv_scale)
        nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

        def load_tex(filename, y, colorspace="Non-Color"):
            path = os.path.join(extract_dir, filename)
            if not os.path.isfile(path):
                return None
            node = nt.nodes.new("ShaderNodeTexImage")
            node.location = (-440, y)
            node.image = bpy.data.images.load(path, check_existing=True)
            node.image.colorspace_settings.name = colorspace
            nt.links.new(mapping.outputs["Vector"], node.inputs["Vector"])
            return node

        t_alb = load_tex("albedo.png", 460, "sRGB")
        t_ao = load_tex("ao.png", 200)
        t_met = load_tex("metallic.png", -60)
        t_rgh = load_tex("roughness.png", -320)
        t_nrm = load_tex("normal.png", -580)
        t_hgt = load_tex("height.png", -840)

        if t_alb and t_ao:
            mix_ao = nt.nodes.new("ShaderNodeMix")
            mix_ao.location = (-120, 320)
            mix_ao.data_type = "RGBA"
            mix_ao.blend_type = "MULTIPLY"
            mix_ao.inputs["Factor"].default_value = 0.65
            nt.links.new(t_alb.outputs["Color"], mix_ao.inputs["A"])
            nt.links.new(t_ao.outputs["Color"], mix_ao.inputs["B"])
            nt.links.new(mix_ao.outputs["Result"], bsdf.inputs["Base Color"])
        elif t_alb:
            nt.links.new(t_alb.outputs["Color"], bsdf.inputs["Base Color"])

        if t_met:
            nt.links.new(t_met.outputs["Color"], bsdf.inputs["Metallic"])
        if t_rgh:
            nt.links.new(t_rgh.outputs["Color"], bsdf.inputs["Roughness"])

        if t_nrm:
            nrm = nt.nodes.new("ShaderNodeNormalMap")
            nrm.location = (-120, -580)
            nt.links.new(t_nrm.outputs["Color"], nrm.inputs["Color"])
            nt.links.new(nrm.outputs["Normal"], bsdf.inputs["Normal"])

        if t_hgt:
            disp = nt.nodes.new("ShaderNodeDisplacement")
            disp.location = (200, -340)
            disp.inputs["Scale"].default_value = 0.08
            nt.links.new(t_hgt.outputs["Color"], disp.inputs["Height"])
            nt.links.new(disp.outputs["Displacement"], out.inputs["Displacement"])

        obj = context.active_object
        if obj and hasattr(obj.data, "materials"):
            if len(obj.data.materials) > 0:
                obj.data.materials[0] = mat
            else:
                obj.data.materials.append(mat)
            self.report({"INFO"}, f"Applied {mat.name} to {obj.name}!")
        else:
            self.report({"INFO"}, f"Created material {mat.name} (select an object to auto-assign).")

        return {"FINISHED"}


class MORPHLAB_PT_panel(bpy.types.Panel):
    bl_label = "MorphLab Studio"
    bl_idname = "MORPHLAB_PT_panel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "MorphLab"

    def draw(self, context):
        layout = self.layout
        layout.label(text="1-Click PBR Material Import")
        op = layout.operator("morphlab.import_zip", icon="IMPORT")


classes = (MORPHLAB_OT_import_zip, MORPHLAB_PT_panel)


def register():
    for cls in classes:
        bpy.utils.register_class(cls)


def unregister():
    for cls in reversed(classes):
        bpy.utils.unregister_class(cls)


if __name__ == "__main__":
    register()
