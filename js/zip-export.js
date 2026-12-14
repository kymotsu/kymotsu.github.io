/**
 * MorphLab — Zero-Dependency Standard ZIP Archive Builder (Store mode + IEEE CRC32)
 * Bundles all 6 seamless PBR PNGs + Godot 4 material.tres + Blender setup_blender.py
 * into a single clean downloadable .zip file.
 */
(function (global) {
  'use strict';

  // Precompute CRC32 lookup table
  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function strToUtf8(str) {
    return new TextEncoder().encode(str);
  }

  /**
   * @param {Array<{ name: string, data: Uint8Array }>} files
   * @returns {Blob}
   */
  function buildZipBlob(files) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const f of files) {
      const nameBytes = strToUtf8(f.name);
      const data = f.data;
      const crc = crc32(data);
      const len = data.length;

      // Local File Header (30 bytes + filename)
      const lh = new ArrayBuffer(30);
      const lv = new DataView(lh);
      lv.setUint32(0, 0x04034B50, true); // signature
      lv.setUint16(4, 20, true);         // version needed
      lv.setUint16(6, 0, true);          // flags
      lv.setUint16(8, 0, true);          // method 0 = Store
      lv.setUint16(10, 0, true);         // mod time
      lv.setUint16(12, 0, true);         // mod date
      lv.setUint32(14, crc, true);
      lv.setUint32(18, len, true);
      lv.setUint32(22, len, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);

      localParts.push(new Uint8Array(lh), nameBytes, data);

      // Central Directory Header (46 bytes + filename)
      const ch = new ArrayBuffer(46);
      const cv = new DataView(ch);
      cv.setUint32(0, 0x02014B50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, len, true);
      cv.setUint32(24, len, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);

      centralParts.push(new Uint8Array(ch), nameBytes);
      offset += 30 + nameBytes.length + len;
    }

    let cdSize = 0;
    for (const p of centralParts) cdSize += p.length;

    // End of Central Directory Record (22 bytes)
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054B50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], { type: 'application/zip' });
  }

  function buildGodotTres(metallic, emission, tileScale = 1) {
    return `[gd_resource type="StandardMaterial3D" load_steps=7 format=3]

[ext_resource type="Texture2D" path="res://albedo.png" id="1_alb"]
[ext_resource type="Texture2D" path="res://normal.png" id="2_nrm"]
[ext_resource type="Texture2D" path="res://roughness.png" id="3_rgh"]
[ext_resource type="Texture2D" path="res://ao.png" id="4_ao"]
[ext_resource type="Texture2D" path="res://height.png" id="5_hgt"]
[ext_resource type="Texture2D" path="res://metallic.png" id="6_met"]

[resource]
albedo_texture = ExtResource("1_alb")
metallic = 1.0
metallic_texture = ExtResource("6_met")
roughness_texture = ExtResource("3_rgh")
normal_enabled = true
normal_texture = ExtResource("2_nrm")
ao_enabled = true
ao_texture = ExtResource("4_ao")
heightmap_enabled = true
heightmap_scale = 2.5
heightmap_texture = ExtResource("5_hgt")
${emission > 0.05 ? `emission_enabled = true\nemission_energy_multiplier = ${(emission * 2.0).toFixed(2)}\nemission_texture = ExtResource("1_alb")\n` : ''}uv1_scale = Vector3(${tileScale}, ${tileScale}, ${tileScale})
uv1_triplanar = true
`;
  }

  function buildBlenderPy(metallic, emission, tileScale = 1) {
    return `# Run inside Blender Scripting tab (open directly from the unzipped folder with the PNGs)
import bpy, os

# Auto-detect the unzipped folder where this script lives!
_txt = getattr(getattr(bpy.context, "space_data", None), "text", None)
if _txt and _txt.filepath:
    TEX_DIR = os.path.dirname(bpy.path.abspath(_txt.filepath))
elif bpy.data.filepath:
    TEX_DIR = os.path.dirname(bpy.data.filepath)
else:
    TEX_DIR = os.getcwd()
print("MorphLab loading textures from:", TEX_DIR)

mat = bpy.data.materials.new("M_MorphLab_PBR")
mat.use_nodes = True
nt = mat.node_tree
nt.nodes.clear()

out = nt.nodes.new("ShaderNodeOutputMaterial"); out.location = (560, 0)
bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled"); bsdf.location = (200, 0)
nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

# Shared UV Coordinate -> Mapping node for 1-click tiling scale in Blender!
tex_coord = nt.nodes.new("ShaderNodeTexCoord"); tex_coord.location = (-960, 0)
mapping = nt.nodes.new("ShaderNodeMapping"); mapping.location = (-740, 0)
mapping.inputs["Scale"].default_value = (${tileScale}.0, ${tileScale}.0, ${tileScale}.0)
nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

def add_tex(name, y, colorspace="Non-Color"):
    n = nt.nodes.new("ShaderNodeTexImage"); n.location = (-440, y)
    nt.links.new(mapping.outputs["Vector"], n.inputs["Vector"])
    path = os.path.join(TEX_DIR, f"{name}.png")
    if os.path.exists(path):
        n.image = bpy.data.images.load(path, check_existing=True)
        n.image.colorspace_settings.name = colorspace
    else:
        print(f"WARNING: Could not find {path} — open setup_blender.py from inside the unzipped folder!")
    return n

t_alb = add_tex("albedo", 460, "sRGB")
t_ao  = add_tex("ao", 200)
t_met = add_tex("metallic", -60)
t_rgh = add_tex("roughness", -320)
t_nrm = add_tex("normal", -580)
t_hgt = add_tex("height", -840)

# Multiply AO into Albedo for deep crevices
mix_ao = nt.nodes.new("ShaderNodeMix"); mix_ao.location = (-120, 320)
mix_ao.data_type = "RGBA"; mix_ao.blend_type = "MULTIPLY"; mix_ao.inputs["Factor"].default_value = 0.65
nt.links.new(t_alb.outputs["Color"], mix_ao.inputs["A"])
nt.links.new(t_ao.outputs["Color"], mix_ao.inputs["B"])
nt.links.new(mix_ao.outputs["Result"], bsdf.inputs["Base Color"])

nt.links.new(t_met.outputs["Color"], bsdf.inputs["Metallic"])
nt.links.new(t_rgh.outputs["Color"], bsdf.inputs["Roughness"])

nrm = nt.nodes.new("ShaderNodeNormalMap"); nrm.location = (-120, -580)
nt.links.new(t_nrm.outputs["Color"], nrm.inputs["Color"])
nt.links.new(nrm.outputs["Normal"], bsdf.inputs["Normal"])

disp = nt.nodes.new("ShaderNodeDisplacement"); disp.location = (200, -340)
disp.inputs["Scale"].default_value = 0.08
nt.links.new(t_hgt.outputs["Color"], disp.inputs["Height"])
nt.links.new(disp.outputs["Displacement"], out.inputs["Displacement"])
${emission > 0.05 ? `
nt.links.new(t_alb.outputs["Color"], bsdf.inputs["Emission Color"])
bsdf.inputs["Emission Strength"].default_value = ${(emission * 2.5).toFixed(2)}
` : ''}
if bpy.context.active_object and bpy.context.active_object.data:
    mats = bpy.context.active_object.data.materials
    if len(mats) > 0:
        mats[0] = mat
    else:
        mats.append(mat)
print("Applied M_MorphLab_PBR (with Mapping + Metallic + AO) to active object!")
`;
  }

  global.MorphLabZip = {
    strToUtf8,
    buildZipBlob,
    buildGodotTres,
    buildBlenderPy
  };
})(window);
