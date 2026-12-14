/**
 * MorphLab — Studio-Grade Toroidal 2D Gray-Scott Reaction-Diffusion Engine
 * + Full 6-Map PBR Generator (Albedo, Normal, Roughness, Height, AO, ORM-Packed)
 * + Software-Raycasted 3D Sphere & 3D Torus Material Preview with Metallic & Emission!
 */
(function (global) {
  'use strict';

  const GRID = 160;
  const N = GRID * GRID;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function hexToRgb(hex) {
    const h = (hex || '#ffffff').replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHex(r, g, b) {
    const to2 = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return '#' + to2(r) + to2(g) + to2(b);
  }

  function hslToRgb(h, s, l) {
    h = ((h % 1) + 1) % 1;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs((h * 6) % 2 - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    const sector = Math.floor(h * 6);
    if (sector === 0) { r = c; g = x; }
    else if (sector === 1) { r = x; g = c; }
    else if (sector === 2) { g = c; b = x; }
    else if (sector === 3) { g = x; b = c; }
    else if (sector === 4) { r = x; b = c; }
    else { r = c; b = x; }
    return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
  }

  function decodeGenome(genome) {
    // True Gray-Scott reaction-diffusion regime (Du ~ 1.0, Dv ~ 0.45) for fast, crisp coral/maze/spot growth!
    const feed = 0.022 + genome[0] * 0.042;
    const killCenter = 0.052 + genome[0] * 0.012;
    const kill = clamp(killCenter + (genome[1] - 0.5) * 0.008, 0.048, 0.065);
    const diffU = 0.88 + genome[2] * 0.22;
    const diffV = 0.38 + genome[3] * 0.16;
    const aniso = 0.70 + genome[4] * 0.60;
    const hueA = genome[5];
    const hueB = (genome[5] + 0.12 + genome[6] * 0.45) % 1;
    const sat = 0.25 + genome[7] * 0.65;
    const contrast = 0.55 + genome[8] * 0.95;
    const bumpStrength = 1.5 + genome[9] * 4.5;

    const cDark = hslToRgb(hueA, sat * 0.85, 0.11);
    const cMid  = hslToRgb((hueA + hueB) * 0.5, sat, 0.42);
    const cHi   = hslToRgb(hueB, sat * 0.9, 0.78);

    return {
      feed, kill, diffU, diffV, aniso, hueA, hueB, sat, contrast, bumpStrength,
      cDark, cMid, cHi
    };
  }

  class ReactionDiffusionTank {
    constructor() {
      this.size = GRID;
      this.u = new Float32Array(N);
      this.v = new Float32Array(N);
      this.uNext = new Float32Array(N);
      this.vNext = new Float32Array(N);

      // Dual-layer procedural & photo composition buffers
      this.baseType = 'rd';       // 'rd' | 'voronoi' | 'fbm' | 'marble' | 'panels' | 'photo'
      this.detailType = 'fbm';    // 'none' | 'rd' | 'voronoi' | 'fbm' | 'marble' | 'panels'
      this.blendMode = 'overlay'; // 'overlay' | 'multiply' | 'add' | 'carve' | 'warp'
      this.detailMix = 0.28;
      this.detailScale = 0.55;
      this.baseScale = 0.45;
      this.procSeed = 101;
      this.baseCache = null;
      this.detailCache = null;
      this.photoRgb = null;       // Uint8ClampedArray(N * 3) from uploaded seamless photo
      this.photoHeight = null;    // Float32Array(N)
      this.sculptOffset = new Float32Array(N); // Persistent manual paint/carve/text layer
      this.paintRGBA = new Float32Array(N * 4);   // Direct Albedo paint overlay (r,g,b,a)
      this.paintRough = new Float32Array(N);      // Direct Roughness override (0..1)
      this.paintRoughA = new Float32Array(N);     // Direct Roughness mask alpha (0..1)
      this.paintMetal = new Float32Array(N);      // Direct Metallic override (0..1)
      this.paintMetalA = new Float32Array(N);     // Direct Metallic mask alpha (0..1)
      this.paintEmit = new Float32Array(N * 4);   // Direct Emission glow paint (r,g,b,a)
      this.hasPaint = false;
      this.blendOverlay = null;   // Optional second snapshot { height: Float32Array, colors, mix: 0..1 }
      this.composite = new Float32Array(N);

      this.params = decodeGenome(new Float32Array([0.52, 0.56, 0.65, 0.55, 0.5, 0.52, 0.28, 0.72, 0.65, 0.6]));

      // Material look-dev & weathering overrides
      this.customColors = null;
      this.invertHeight = false;
      this.metallic = 0.15;
      this.roughnessOffset = 0.0;
      this.emission = 0.0;
      this.wetness = 0.0;         // 0..1 glossy water puddles in low valleys
      this.cavityDirt = 0.0;      // 0..1 moss/grime packed into AO crevices
      this.edgeWear = 0.0;        // 0..1 bright exposed metallic scratches on sharp ridges
      this.microGrain = 0.12;     // 0..1 fine high-frequency surface pore/grain detail
      this.normalFormat = 'opengl'; // 'opengl' (Y+ Blender/Godot/Unity) | 'directx' (Y- Unreal)
      this.lightEnv = 'studio';     // 'studio' | 'sunset' | 'neon' | 'cold' | 'dramatic'
      this.tileRepeat = 2;

      // Height Post-Processing Stack
      this.postTerrace = 0;         // 0 = off, 2..12 = topographic height steps
      this.postContrast = 1.0;      // 0.4..2.2
      this.postBlur = 0;            // 0..3 toroidal smoothing passes
      this.postRotate = 0;          // 0, 1, 2, 3 (x 90 degrees)

      this.seedPattern('organic');
      this.rebuildProceduralCaches();
      this.updateComposite();
    }

    setLayerConfig(cfg = {}) {
      if (cfg.baseType !== undefined) this.baseType = cfg.baseType;
      if (cfg.detailType !== undefined) this.detailType = cfg.detailType;
      if (cfg.blendMode !== undefined) this.blendMode = cfg.blendMode;
      if (cfg.detailMix !== undefined) this.detailMix = cfg.detailMix;
      if (cfg.detailScale !== undefined) this.detailScale = cfg.detailScale;
      if (cfg.baseScale !== undefined) this.baseScale = cfg.baseScale;
      if (cfg.procSeed !== undefined) this.procSeed = cfg.procSeed;
      this.rebuildProceduralCaches();
      this.updateComposite();
    }

    setPhotoSource(rgb, height) {
      this.photoRgb = rgb;
      this.photoHeight = height;
      this.baseType = 'photo';
      this.rebuildProceduralCaches();
      this.updateComposite();
    }

    rebuildProceduralCaches() {
      const gen = global.MorphLabGen;
      if (!gen) return;
      if (this.baseType === 'photo' && this.photoHeight) {
        this.baseCache = this.photoHeight;
      } else {
        this.baseCache = this.baseType === 'rd'
          ? null
          : gen.buildProceduralField(this.baseType, GRID, this.baseScale, this.procSeed);
      }
      this.detailCache = (this.detailType === 'none' || this.detailType === 'rd')
        ? null
        : gen.buildProceduralField(this.detailType, GRID, this.detailScale, this.procSeed + 777);
    }

    _applyHeightPostFX(buf, size) {
      const len = size * size;
      // 1. Optional toroidal blur passes
      if (this.postBlur > 0) {
        const tmp = new Float32Array(len);
        for (let p = 0; p < this.postBlur; p++) {
          for (let y = 0; y < size; y++) {
            const ym = (y === 0 ? size - 1 : y - 1) * size;
            const y0 = y * size;
            const yp = (y === size - 1 ? 0 : y + 1) * size;
            for (let x = 0; x < size; x++) {
              const xm = x === 0 ? size - 1 : x - 1;
              const xp = x === size - 1 ? 0 : x + 1;
              tmp[y0 + x] = (
                buf[y0 + x] * 4 + buf[y0 + xm] + buf[y0 + xp] + buf[ym + x] + buf[yp + x]
              ) * 0.125;
            }
          }
          buf.set(tmp);
        }
      }

      // 2. Contrast & Terrace / Posterize steps
      const c = this.postContrast;
      const steps = this.postTerrace;
      if (Math.abs(c - 1.0) > 0.01 || steps >= 2) {
        for (let i = 0; i < len; i++) {
          let v = clamp((buf[i] - 0.5) * c + 0.5, 0, 1);
          if (steps >= 2) {
            const s = v * steps;
            const fl = Math.floor(s);
            const fr = s - fl;
            // Smoothstepped terrace ledge so normals catch crisp bevels
            const ledge = fr * fr * (3 - 2 * fr);
            v = clamp((fl + ledge * 0.25) / steps, 0, 1);
          }
          buf[i] = v;
        }
      }

      // 3. 90-degree rotation
      const rot = ((this.postRotate % 4) + 4) % 4;
      if (rot !== 0) {
        const tmp = new Float32Array(len);
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            let sx = x, sy = y;
            if (rot === 1) { sx = y; sy = size - 1 - x; }
            else if (rot === 2) { sx = size - 1 - x; sy = size - 1 - y; }
            else if (rot === 3) { sx = size - 1 - y; sy = x; }
            tmp[y * size + x] = buf[sy * size + sx];
          }
        }
        buf.set(tmp);
      }
    }

    updateComposite() {
      const { contrast } = this.params;
      const v = this.v;
      const out = this.composite;
      const baseF = this.baseCache;
      const detF = this.detailCache;
      const mix = this.detailType === 'none' ? 0 : this.detailMix;
      const mode = this.blendMode;

      const getBase = (idx) => baseF ? baseF[idx] : clamp(v[idx] * 2.4 * contrast, 0, 1);
      const getDet  = (idx) => detF  ? detF[idx]  : clamp(v[idx] * 2.4 * contrast, 0, 1);

      for (let y = 0; y < GRID; y++) {
        const y0 = y * GRID;
        for (let x = 0; x < GRID; x++) {
          const idx = y0 + x;
          let b = getBase(idx);

          if (mix > 0.001) {
            if (mode === 'warp') {
              // Domain Warp: use detail field to physically bend the base layer UVs!
              const dVal = getDet(idx);
              const dValY = getDet(((y + 13) % GRID) * GRID + ((x + 29) % GRID));
              const shift = mix * 22;
              const wx = ((Math.round(x + (dVal - 0.5) * shift) % GRID) + GRID) % GRID;
              const wy = ((Math.round(y + (dValY - 0.5) * shift) % GRID) + GRID) % GRID;
              b = getBase(wy * GRID + wx);
            } else {
              const det = getDet(idx);
              let blended = b;
              if (mode === 'multiply') {
                blended = b * (0.25 + det * 0.95);
              } else if (mode === 'add') {
                blended = b + det * 0.65;
              } else if (mode === 'carve') {
                blended = b - (1 - det) * 0.72;
              } else {
                // overlay
                blended = b < 0.5 ? 2 * b * det : 1 - 2 * (1 - b) * (1 - det);
              }
              b = b * (1 - mix) + blended * mix;
            }
          }

          out[idx] = clamp(b + this.sculptOffset[idx], 0, 1);
        }
      }
      this._applyHeightPostFX(out, GRID);
    }

    setGenome(genome, reseed = false, clearCustomColors = true) {
      this.params = decodeGenome(genome);
      if (clearCustomColors) this.customColors = null;
      if (reseed) this.seedPattern('organic');
    }

    setCustomHexColors(darkHex, midHex, hiHex) {
      this.customColors = {
        dark: hexToRgb(darkHex),
        mid:  hexToRgb(midHex),
        hi:   hexToRgb(hiHex)
      };
    }

    getActiveColors() {
      if (this.customColors) return this.customColors;
      return { dark: this.params.cDark, mid: this.params.cMid, hi: this.params.cHi };
    }

    getActiveHexColors() {
      const c = this.getActiveColors();
      return {
        dark: rgbToHex(...c.dark),
        mid:  rgbToHex(...c.mid),
        hi:   rgbToHex(...c.hi)
      };
    }

    seedPattern(mode = 'organic') {
      this.u.fill(1.0);
      this.v.fill(0.0);

      const drop = (cx, cy, rad) => {
        const r2 = rad * rad;
        for (let dy = -rad; dy <= rad; dy++) {
          for (let dx = -rad; dx <= rad; dx++) {
            if (dx * dx + dy * dy > r2) continue;
            const x = ((cx + dx) % GRID + GRID) % GRID;
            const y = ((cy + dy) % GRID + GRID) % GRID;
            const idx = y * GRID + x;
            this.u[idx] = 0.5 + (Math.random() - 0.5) * 0.08;
            this.v[idx] = 0.25 + (Math.random() - 0.5) * 0.08;
          }
        }
      };

      if (mode === 'center') {
        drop(Math.floor(GRID / 2), Math.floor(GRID / 2), 14);
      } else {
        for (let i = 0; i < 14; i++) {
          drop(Math.floor(Math.random() * GRID), Math.floor(Math.random() * GRID), 5 + Math.floor(Math.random() * 6));
        }
      }
    }

    seedFromMask(mask) {
      this.u.fill(1.0);
      this.v.fill(0.0);
      for (let i = 0; i < N; i++) {
        if (mask[i] > 0.35) {
          this.u[i] = 0.48 + (Math.random() - 0.5) * 0.06;
          this.v[i] = 0.28 + mask[i] * 0.10;
        }
      }
    }

    clearPaintLayer() {
      this.paintRGBA.fill(0);
      this.paintRough.fill(0);
      this.paintRoughA.fill(0);
      this.paintMetal.fill(0);
      this.paintMetalA.fill(0);
      this.paintEmit.fill(0);
      this.hasPaint = false;
    }

    clearSculpt() {
      this.sculptOffset.fill(0);
      this.clearPaintLayer();
      this.updateComposite();
    }

    /**
     * Emboss (engrave=false) or Engrave (engrave=true) crisp text directly into sculptOffset!
     */
    stampTextMask(alphaMask, engrave = false, strength = 0.65) {
      const sign = engrave ? -1 : 1;
      for (let i = 0; i < N; i++) {
        const a = alphaMask[i];
        if (a > 0.05) {
          this.sculptOffset[i] = clamp(this.sculptOffset[i] + sign * a * strength, -1, 1);
        }
      }
      this.updateComposite();
    }

    /**
     * Set or clear a second material height/color overlay for Height-Masked Blending
     * (lets Material B naturally creep into the low valleys/cracks of Material A!).
     */
    setMaterialBlendOverlay(overlay) {
      this.blendOverlay = overlay; // null or { height: Float32Array(N), colors: {dark,mid,hi}, mix: 0..1 }
      this.updateComposite();
    }

    smoothSculpt(nx, ny, radius = 8, symmetry = 'none') {
      const blurStamp = (sx, sy) => {
        const cx = Math.floor(((sx % 1) + 1) % 1 * GRID);
        const cy = Math.floor(((sy % 1) + 1) % 1 * GRID);
        const r2 = radius * radius;
        const copy = new Float32Array(this.sculptOffset);
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dx = -radius; dx <= radius; dx++) {
            const d2 = dx * dx + dy * dy;
            if (d2 > r2) continue;
            const x = ((cx + dx) % GRID + GRID) % GRID;
            const y = ((cy + dy) % GRID + GRID) % GRID;
            const xm = x === 0 ? GRID - 1 : x - 1;
            const xp = x === GRID - 1 ? 0 : x + 1;
            const ym = (y === 0 ? GRID - 1 : y - 1) * GRID;
            const y0 = y * GRID;
            const yp = (y === GRID - 1 ? 0 : y + 1) * GRID;
            const avg = (
              copy[y0 + x] * 2 + copy[y0 + xm] + copy[y0 + xp] + copy[ym + x] + copy[yp + x]
            ) / 6;
            const falloff = 1 - Math.sqrt(d2) / (radius + 0.5);
            this.sculptOffset[y0 + x] = copy[y0 + x] * (1 - falloff * 0.65) + avg * (falloff * 0.65);
          }
        }
      };
      blurStamp(nx, ny);
      if (symmetry === 'mirror') {
        blurStamp(1 - nx, ny); blurStamp(nx, 1 - ny); blurStamp(1 - nx, 1 - ny);
      } else if (symmetry === 'kaleido') {
        blurStamp(1 - nx, ny); blurStamp(nx, 1 - ny); blurStamp(1 - nx, 1 - ny);
        blurStamp(ny, nx); blurStamp(1 - ny, nx); blurStamp(ny, 1 - nx); blurStamp(1 - ny, 1 - nx);
      }
      this.updateComposite();
    }

    paintPBR(nx, ny, opts = {}) {
      const target = opts.target || 'height';
      const radius = opts.radius ?? 6;
      const erase = !!opts.erase;
      const symmetry = opts.symmetry || 'none';
      const stampShape = opts.stampShape || 'round';
      const strength = clamp(opts.strength ?? 0.65, 0.05, 1.0);
      const hardness = clamp(opts.hardness ?? 0.5, 0.05, 0.98);
      const color = opts.color || [245, 158, 11];
      const value = clamp(opts.value ?? 0.15, 0, 1);

      const effRad = (erase && target === 'height') ? Math.round(radius * 1.45) : Math.max(1, Math.round(radius));
      const isRDActive = this.baseType === 'rd' || this.detailType === 'rd';
      const scratchAng = Math.random() * Math.PI;
      const cosA = Math.cos(scratchAng), sinA = Math.sin(scratchAng);

      const stamp = (sx, sy) => {
        const cx = Math.floor(((sx % 1) + 1) % 1 * GRID);
        const cy = Math.floor(((sy % 1) + 1) % 1 * GRID);
        const r2 = effRad * effRad;
        for (let dy = -effRad; dy <= effRad; dy++) {
          for (let dx = -effRad; dx <= effRad; dx++) {
            const d2 = dx * dx + dy * dy;
            if (d2 > r2) continue;
            const normD = Math.sqrt(d2) / (effRad + 0.5);
            let weight = normD <= hardness
              ? 1.0
              : clamp(1 - (normD - hardness) / Math.max(0.02, 1 - hardness), 0, 1);
            weight = weight * weight * (3 - 2 * weight); // smoothstep falloff

            if (stampShape === 'rivet') {
              if (normD < 0.58) weight = 0.95;
              else if (normD < 0.85) weight = target === 'height' ? -0.75 : 0.0;
              else weight = 0;
            } else if (stampShape === 'scratch') {
              const along = Math.abs(dx * cosA + dy * sinA);
              const across = Math.abs(-dx * sinA + dy * cosA);
              weight = across < 1.35 ? (1 - along / (effRad + 0.5)) * 1.2 : 0;
            } else if (stampShape === 'splatter') {
              weight = Math.random() < (1 - normD) * 0.45 ? (0.4 + Math.random() * 0.6) : 0;
            }

            if (weight === 0) continue;
            const x = ((cx + dx) % GRID + GRID) % GRID;
            const y = ((cy + dy) % GRID + GRID) % GRID;
            const idx = y * GRID + x;

            if (target === 'height') {
              if (isRDActive && stampShape === 'round') {
                if (erase) {
                  this.u[idx] = 1.0;
                  this.v[idx] = 0.0;
                  this.sculptOffset[idx] = clamp(this.sculptOffset[idx] - weight * 0.28 * strength, -1, 1);
                } else {
                  this.u[idx] = 0.45;
                  this.v[idx] = 0.34;
                  this.sculptOffset[idx] = clamp(this.sculptOffset[idx] + weight * 0.12 * strength, -1, 1);
                }
              } else {
                const dir = erase ? -1 : 1;
                const amp = (stampShape === 'rivet' ? 0.52 : (stampShape === 'scratch' ? 0.42 : 0.32)) * strength;
                this.sculptOffset[idx] = clamp(this.sculptOffset[idx] + dir * weight * amp, -1, 1);
              }
            } else if (target === 'albedo') {
              const o4 = idx * 4;
              const w = clamp(weight * strength * 0.85, 0, 1);
              if (erase) {
                this.paintRGBA[o4 + 3] = Math.max(0, this.paintRGBA[o4 + 3] - w);
              } else {
                const prevA = this.paintRGBA[o4 + 3];
                const newA = Math.min(1, prevA + w * (1 - prevA * 0.65));
                const blend = prevA < 0.01 ? 1.0 : clamp(w / Math.max(0.01, newA), 0, 1);
                this.paintRGBA[o4]     = this.paintRGBA[o4]     * (1 - blend) + color[0] * blend;
                this.paintRGBA[o4 + 1] = this.paintRGBA[o4 + 1] * (1 - blend) + color[1] * blend;
                this.paintRGBA[o4 + 2] = this.paintRGBA[o4 + 2] * (1 - blend) + color[2] * blend;
                this.paintRGBA[o4 + 3] = newA;
                this.hasPaint = true;
              }
            } else if (target === 'roughness') {
              const w = clamp(weight * strength * 0.85, 0, 1);
              if (erase) {
                this.paintRoughA[idx] = Math.max(0, this.paintRoughA[idx] - w);
              } else {
                const prevA = this.paintRoughA[idx];
                const newA = Math.min(1, prevA + w * (1 - prevA * 0.6));
                const blend = prevA < 0.01 ? 1.0 : clamp(w / Math.max(0.01, newA), 0, 1);
                this.paintRough[idx] = this.paintRough[idx] * (1 - blend) + value * blend;
                this.paintRoughA[idx] = newA;
                this.hasPaint = true;
              }
            } else if (target === 'metallic') {
              const w = clamp(weight * strength * 0.85, 0, 1);
              if (erase) {
                this.paintMetalA[idx] = Math.max(0, this.paintMetalA[idx] - w);
              } else {
                const prevA = this.paintMetalA[idx];
                const newA = Math.min(1, prevA + w * (1 - prevA * 0.6));
                const blend = prevA < 0.01 ? 1.0 : clamp(w / Math.max(0.01, newA), 0, 1);
                this.paintMetal[idx] = this.paintMetal[idx] * (1 - blend) + value * blend;
                this.paintMetalA[idx] = newA;
                this.hasPaint = true;
              }
            } else if (target === 'emission') {
              const o4 = idx * 4;
              const w = clamp(weight * strength * 0.85, 0, 1);
              if (erase) {
                this.paintEmit[o4 + 3] = Math.max(0, this.paintEmit[o4 + 3] - w);
              } else {
                const prevA = this.paintEmit[o4 + 3];
                const newA = Math.min(1, prevA + w * (1 - prevA * 0.6));
                const blend = prevA < 0.01 ? 1.0 : clamp(w / Math.max(0.01, newA), 0, 1);
                this.paintEmit[o4]     = this.paintEmit[o4]     * (1 - blend) + color[0] * blend;
                this.paintEmit[o4 + 1] = this.paintEmit[o4 + 1] * (1 - blend) + color[1] * blend;
                this.paintEmit[o4 + 2] = this.paintEmit[o4 + 2] * (1 - blend) + color[2] * blend;
                this.paintEmit[o4 + 3] = newA;
                this.hasPaint = true;
              }
            }
          }
        }
      };

      stamp(nx, ny);
      if (symmetry === 'mirror') {
        stamp(1 - nx, ny);
        stamp(nx, 1 - ny);
        stamp(1 - nx, 1 - ny);
      } else if (symmetry === 'kaleido') {
        stamp(1 - nx, ny);
        stamp(nx, 1 - ny);
        stamp(1 - nx, 1 - ny);
        stamp(ny, nx);
        stamp(1 - ny, nx);
        stamp(ny, 1 - nx);
        stamp(1 - ny, 1 - nx);
      }
      if (target === 'height') this.updateComposite();
    }

    paintChemical(nx, ny, radius = 6, erase = false, symmetry = 'none', stampShape = 'round') {
      this.paintPBR(nx, ny, { target: 'height', radius, erase, symmetry, stampShape });
    }

    step(steps = 8) {
      const { feed, kill, diffU, diffV, aniso } = this.params;
      const wx = 0.2 * aniso;
      const wy = 0.2 * (2.0 - aniso);
      const wc = 0.05;

      for (let s = 0; s < steps; s++) {
        const u = this.u, v = this.v;
        const uN = this.uNext, vN = this.vNext;

        for (let y = 0; y < GRID; y++) {
          const ym = (y === 0 ? GRID - 1 : y - 1) * GRID;
          const y0 = y * GRID;
          const yp = (y === GRID - 1 ? 0 : y + 1) * GRID;

          for (let x = 0; x < GRID; x++) {
            const xm = x === 0 ? GRID - 1 : x - 1;
            const xp = x === GRID - 1 ? 0 : x + 1;
            const idx = y0 + x;

            const uc = u[idx];
            const vc = v[idx];

            const lapU =
              wx * (u[y0 + xm] + u[y0 + xp]) +
              wy * (u[ym + x]  + u[yp + x]) +
              wc * (u[ym + xm] + u[ym + xp] + u[yp + xm] + u[yp + xp]) -
              uc;

            const lapV =
              wx * (v[y0 + xm] + v[y0 + xp]) +
              wy * (v[ym + x]  + v[yp + x]) +
              wc * (v[ym + xm] + v[ym + xp] + v[yp + xm] + v[yp + xp]) -
              vc;

            const uvv = uc * vc * vc;
            uN[idx] = clamp(uc + (diffU * lapU - uvv + feed * (1.0 - uc)), 0, 1);
            vN[idx] = clamp(vc + (diffV * lapV + uvv - (feed + kill) * vc), 0, 1);
          }
        }

        this.u = uN; this.uNext = u;
        this.v = vN; this.vNext = v;
      }
      this.updateComposite();
    }

    _microHash(x, y) {
      let h = (x * 374761393 + y * 668265263) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return (((h ^ (h >>> 16)) >>> 0) / 4294967296) - 0.5;
    }

    _sampleMaterial(tx, ty, colors) {
      const { bumpStrength } = this.params;
      const f = this.composite;
      const txm = tx === 0 ? GRID - 1 : tx - 1;
      const txp = tx === GRID - 1 ? 0 : tx + 1;
      const tym = (ty === 0 ? GRID - 1 : ty - 1) * GRID;
      const ty0 = ty * GRID;
      const typ = (ty === GRID - 1 ? 0 : ty + 1) * GRID;

      const raw = f[ty0 + tx];
      const sign = this.invertHeight ? -1 : 1;
      const hVal = this.invertHeight ? (1 - raw) : raw;

      const grain = this.microGrain > 0.005 ? this.microGrain * 0.28 : 0;
      const gxGrain = grain ? (this._microHash(txp, ty) - this._microHash(txm, ty)) * grain * bumpStrength : 0;
      const gyGrain = grain ? (this._microHash(tx, (ty + 1) % GRID) - this._microHash(tx, (ty + GRID - 1) % GRID)) * grain * bumpStrength : 0;

      let gx = (f[ty0 + txp] - f[ty0 + txm]) * bumpStrength * 0.55 * sign + gxGrain;
      let gy = (f[typ + tx]  - f[tym + tx])  * bumpStrength * 0.55 * sign + gyGrain;

      const avgNb = (f[tym + tx] + f[typ + tx] + f[ty0 + txm] + f[ty0 + txp]) * 0.25;
      const convex = Math.max(0, (raw - avgNb) * sign * 5.0);
      const ao = clamp(0.90 - Math.max(0, (avgNb - raw) * sign) * 2.4 - (1 - hVal) * 0.34, 0.12, 1.0);
      // Physically realistic base roughness: 0.60 (ridges) .. 0.88 (valleys) so matte surfaces aren't plasticky!
      let rough = clamp(0.88 - hVal * 0.28 + this.roughnessOffset + (grain ? this._microHash(tx, ty) * grain * 0.45 : 0), 0.08, 0.98);
      let metal = clamp(this.metallic * (0.35 + hVal * 0.65), 0, 1);

      let ar, ag, ab;
      if (this.baseType === 'photo' && this.photoRgb) {
        const o3 = (ty0 + tx) * 3;
        ar = this.photoRgb[o3];
        ag = this.photoRgb[o3 + 1];
        ab = this.photoRgb[o3 + 2];
      } else if (hVal < 0.5) {
        const t = hVal * 2;
        ar = colors.dark[0] + (colors.mid[0] - colors.dark[0]) * t;
        ag = colors.dark[1] + (colors.mid[1] - colors.dark[1]) * t;
        ab = colors.dark[2] + (colors.mid[2] - colors.dark[2]) * t;
      } else {
        const t = (hVal - 0.5) * 2;
        ar = colors.mid[0] + (colors.hi[0] - colors.mid[0]) * t;
        ag = colors.mid[1] + (colors.hi[1] - colors.mid[1]) * t;
        ab = colors.mid[2] + (colors.hi[2] - colors.mid[2]) * t;
      }

      // Height-Masked Snapshot Overlay (Material B fills valleys/cracks of Material A!)
      if (this.blendOverlay && this.blendOverlay.mix > 0.01) {
        const ov = this.blendOverlay;
        const ovH = ov.height[ty0 + tx];
        // Mask: strongest in low valleys of Material A, smoothly controlled by mix slider
        const mask = clamp((ov.mix * 1.45 - hVal) * 2.6 + (ovH - 0.5) * 0.45, 0, 1);
        if (mask > 0.01) {
          let br, bg, bb;
          if (ovH < 0.5) {
            const t = ovH * 2;
            br = ov.colors.dark[0] + (ov.colors.mid[0] - ov.colors.dark[0]) * t;
            bg = ov.colors.dark[1] + (ov.colors.mid[1] - ov.colors.dark[1]) * t;
            bb = ov.colors.dark[2] + (ov.colors.mid[2] - ov.colors.dark[2]) * t;
          } else {
            const t = (ovH - 0.5) * 2;
            br = ov.colors.mid[0] + (ov.colors.hi[0] - ov.colors.mid[0]) * t;
            bg = ov.colors.mid[1] + (ov.colors.hi[1] - ov.colors.mid[1]) * t;
            bb = ov.colors.mid[2] + (ov.colors.hi[2] - ov.colors.mid[2]) * t;
          }
          ar = ar * (1 - mask) + br * mask;
          ag = ag * (1 - mask) + bg * mask;
          ab = ab * (1 - mask) + bb * mask;
        }
      }

      // 1. Cavity Dirt / Moss weathering in crevices
      if (this.cavityDirt > 0.01) {
        const dirtMask = clamp((0.76 - ao) * 2.4, 0, 1) * this.cavityDirt;
        ar = ar * (1 - dirtMask) + 52 * dirtMask;
        ag = ag * (1 - dirtMask) + 74 * dirtMask;
        ab = ab * (1 - dirtMask) + 38 * dirtMask;
        rough = clamp(rough + dirtMask * 0.35, 0.06, 0.98);
        metal *= (1 - dirtMask * 0.85);
      }

      // 2. Edge Wear: bright scratched metallic ridges
      if (this.edgeWear > 0.01) {
        const wearMask = clamp(convex * 1.4, 0, 1) * this.edgeWear;
        ar = ar * (1 - wearMask) + 218 * wearMask;
        ag = ag * (1 - wearMask) + 224 * wearMask;
        ab = ab * (1 - wearMask) + 232 * wearMask;
        metal = clamp(metal + wearMask * 0.85, 0, 1);
        rough = clamp(rough - wearMask * 0.45, 0.08, 0.98);
      }

      // 3. Wetness / Puddles: glossy flat water fills low valleys!
      if (this.wetness > 0.01) {
        const waterLevel = this.wetness * 0.62;
        const wetMargin = waterLevel + 0.14;
        if (hVal < wetMargin) {
          // Damp border darkens porous surfaces
          const damp = clamp((wetMargin - hVal) / 0.14, 0, 1);
          ar *= (1 - damp * 0.32);
          ag *= (1 - damp * 0.30);
          ab *= (1 - damp * 0.25);
          rough = clamp(rough * (1 - damp * 0.55), 0.05, 0.98);
        }
        if (hVal < waterLevel) {
          // Standing water puddle: flat normal + mirror-low roughness
          const sub = clamp((waterLevel - hVal) / 0.08, 0, 1);
          gx *= (1 - sub);
          gy *= (1 - sub);
          rough = rough * (1 - sub) + 0.05 * sub;
          metal = metal * (1 - sub * 0.6);
        }
      }

      let emR = 0, emG = 0, emB = 0, emA = 0;
      if (this.hasPaint) {
        const idx = ty0 + tx;
        const o4 = idx * 4;
        const pa = this.paintRGBA[o4 + 3];
        if (pa > 0.005) {
          ar = ar * (1 - pa) + this.paintRGBA[o4]     * pa;
          ag = ag * (1 - pa) + this.paintRGBA[o4 + 1] * pa;
          ab = ab * (1 - pa) + this.paintRGBA[o4 + 2] * pa;
        }
        const ra = this.paintRoughA[idx];
        if (ra > 0.005) rough = rough * (1 - ra) + this.paintRough[idx] * ra;
        const ma = this.paintMetalA[idx];
        if (ma > 0.005) metal = metal * (1 - ma) + this.paintMetal[idx] * ma;
        emA = this.paintEmit[o4 + 3];
        if (emA > 0.005) {
          emR = this.paintEmit[o4];
          emG = this.paintEmit[o4 + 1];
          emB = this.paintEmit[o4 + 2];
        }
      }

      return { hVal, gx, gy, ao, rough, metal, ar, ag, ab, emR, emG, emB, emA };
    }

    /**
     * Render live 2D PBR map: 'lit' | 'albedo' | 'normal' | 'roughness' | 'height' | 'ao' | 'orm'
     * ORM = R: AO, G: Roughness, B: Metallic (Godot / glTF / Unreal standard)
     */
    renderToImageData(imgData, mode = 'lit') {
      const d = imgData.data;
      const colors = this.getActiveColors();

      for (let y = 0; y < GRID; y++) {
        for (let x = 0; x < GRID; x++) {
          const pOff = (y * GRID + x) * 4;
          const m = this._sampleMaterial(x, y, colors);

          const invLen = 1 / Math.sqrt(m.gx * m.gx + m.gy * m.gy + 1);
          const nx = -m.gx * invLen;
          const ny = -m.gy * invLen;
          const nz = invLen;

          if (mode === 'normal') {
            const nyOut = this.normalFormat === 'directx' ? -ny : ny;
            d[pOff]     = Math.round((nx * 0.5 + 0.5) * 255);
            d[pOff + 1] = Math.round((nyOut * 0.5 + 0.5) * 255);
            d[pOff + 2] = Math.round((nz * 0.5 + 0.5) * 255);
            d[pOff + 3] = 255;
          } else if (mode === 'unity_ms') {
            // Unity Standard Metallic-Smoothness: RGB = Metallic, Alpha = 1 - Roughness
            const mv = Math.round(m.metal * 255);
            const sm = Math.round((1 - m.rough) * 255);
            d[pOff] = d[pOff + 1] = d[pOff + 2] = mv;
            d[pOff + 3] = sm;
          } else if (mode === 'metallic') {
            const mv = Math.round(m.metal * 255);
            d[pOff] = d[pOff + 1] = d[pOff + 2] = mv;
            d[pOff + 3] = 255;
          } else if (mode === 'roughness') {
            const rv = Math.round(m.rough * 255);
            d[pOff] = d[pOff + 1] = d[pOff + 2] = rv;
            d[pOff + 3] = 255;
          } else if (mode === 'height') {
            const hv = Math.round(m.hVal * 255);
            d[pOff] = d[pOff + 1] = d[pOff + 2] = hv;
            d[pOff + 3] = 255;
          } else if (mode === 'ao') {
            const av = Math.round(m.ao * 255);
            d[pOff] = d[pOff + 1] = d[pOff + 2] = av;
            d[pOff + 3] = 255;
          } else if (mode === 'orm') {
            d[pOff]     = Math.round(m.ao * 255);
            d[pOff + 1] = Math.round(m.rough * 255);
            d[pOff + 2] = Math.round(m.metal * 255);
            d[pOff + 3] = 255;
          } else if (mode === 'albedo') {
            d[pOff] = m.ar | 0;
            d[pOff + 1] = m.ag | 0;
            d[pOff + 2] = m.ab | 0;
            d[pOff + 3] = 255;
          } else if (mode === 'emission') {
            const emBase = this.emission * Math.pow(m.hVal, 2.2);
            d[pOff]     = clamp(m.ar * emBase + m.emR * m.emA, 0, 255) | 0;
            d[pOff + 1] = clamp(m.ag * emBase + m.emG * m.emA, 0, 255) | 0;
            d[pOff + 2] = clamp(m.ab * emBase + m.emB * m.emA, 0, 255) | 0;
            d[pOff + 3] = 255;
          } else {
            // Lit 2D studio preview with metallic tint + emission glow
            const ndotl = Math.max(0.24, nx * 0.48 - ny * 0.52 + nz * 0.72);
            const specPow = 6 + Math.pow(1 - m.rough, 2) * 48;
            const spec = Math.pow(Math.max(0, nx * 0.35 - ny * 0.4 + nz * 0.85), specPow) * (1.15 - m.rough);
            const diffScale = (1 - m.metal * 0.55) * ndotl * m.ao;
            const sr = (255 * (1 - m.metal) + m.ar * m.metal) * spec * 0.55;
            const sg = (255 * (1 - m.metal) + m.ag * m.metal) * spec * 0.55;
            const sb = (255 * (1 - m.metal) + m.ab * m.metal) * spec * 0.55;
            const em = this.emission * Math.pow(m.hVal, 2.2) * 1.1;

            d[pOff]     = clamp(m.ar * diffScale + sr + m.ar * em + m.emR * m.emA * 1.15, 0, 255) | 0;
            d[pOff + 1] = clamp(m.ag * diffScale + sg + m.ag * em + m.emG * m.emA * 1.15, 0, 255) | 0;
            d[pOff + 2] = clamp(m.ab * diffScale + sb + m.ab * em + m.emB * m.emA * 1.15, 0, 255) | 0;
            d[pOff + 3] = 255;
          }
        }
      }
    }

    /**
     * Native High-Resolution Bake (evaluates Voronoi / fBm / Marble / Panels natively at `size x size`
     * and bilinearly upsamples RD + Sculpt layers) so exported 1K/2K PBR PNGs are razor-sharp!
     */
    renderHighResMap(imgData, size, mode) {
      const gen = global.MorphLabGen;
      const d = imgData.data;
      const colors = this.getActiveColors();
      const { contrast, bumpStrength } = this.params;

      // Bilinear sample from 160x160 grid
      const sampleBilinear = (arr, u, v) => {
        const fx = ((u % 1) + 1) % 1 * GRID;
        const fy = ((v % 1) + 1) % 1 * GRID;
        const x0 = Math.floor(fx) % GRID, x1 = (x0 + 1) % GRID;
        const y0 = Math.floor(fy) % GRID, y1 = (y0 + 1) % GRID;
        const tx = fx - Math.floor(fx), ty = fy - Math.floor(fy);
        const a = arr[y0 * GRID + x0], b = arr[y0 * GRID + x1];
        const c = arr[y1 * GRID + x0], e = arr[y1 * GRID + x1];
        return (a + (b - a) * tx) * (1 - ty) + (c + (e - c) * tx) * ty;
      };

      const baseHR = (this.baseType !== 'rd' && this.baseType !== 'photo' && gen)
        ? gen.buildProceduralField(this.baseType, size, this.baseScale, this.procSeed)
        : null;
      const detHR = (this.detailType !== 'none' && this.detailType !== 'rd' && gen)
        ? gen.buildProceduralField(this.detailType, size, this.detailScale, this.procSeed + 777)
        : null;

      // Build native high-res composite heightfield
      const comp = new Float32Array(size * size);
      const mix = this.detailType === 'none' ? 0 : this.detailMix;
      const bMode = this.blendMode;
      const getB = (x, y) => {
        if (baseHR) return baseHR[y * size + x];
        if (this.baseType === 'photo' && this.photoHeight) return sampleBilinear(this.photoHeight, x / size, y / size);
        return clamp(sampleBilinear(this.v, x / size, y / size) * 2.4 * contrast, 0, 1);
      };
      const getD = (x, y) => {
        if (detHR) return detHR[y * size + x];
        return clamp(sampleBilinear(this.v, x / size, y / size) * 2.4 * contrast, 0, 1);
      };

      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          let b = getB(x, y);
          if (mix > 0.001) {
            if (bMode === 'warp') {
              const dv = getD(x, y);
              const dvY = getD((x + Math.floor(size * 0.18)) % size, (y + Math.floor(size * 0.08)) % size);
              const shift = mix * (size * 0.14);
              const wx = ((Math.round(x + (dv - 0.5) * shift) % size) + size) % size;
              const wy = ((Math.round(y + (dvY - 0.5) * shift) % size) + size) % size;
              b = getB(wx, wy);
            } else {
              const det = getD(x, y);
              let bl = b;
              if (bMode === 'multiply') bl = b * (0.25 + det * 0.95);
              else if (bMode === 'add') bl = b + det * 0.65;
              else if (bMode === 'carve') bl = b - (1 - det) * 0.72;
              else bl = b < 0.5 ? 2 * b * det : 1 - 2 * (1 - b) * (1 - det);
              b = b * (1 - mix) + bl * mix;
            }
          }
          const sc = sampleBilinear(this.sculptOffset, x / size, y / size);
          comp[y * size + x] = clamp(b + sc, 0, 1);
        }
      }
      this._applyHeightPostFX(comp, size);

      const sign = this.invertHeight ? -1 : 1;
      const gradScale = bumpStrength * 0.55 * (size / GRID) * 0.75 * sign;
      const grainAmp = this.microGrain > 0.005 ? this.microGrain * 0.065 : 0;
      if (grainAmp > 0) {
        // Inject true pixel-native high-frequency surface micro-grain before computing normals!
        for (let y = 0; y < size; y++) {
          const y0 = y * size;
          for (let x = 0; x < size; x++) {
            comp[y0 + x] = clamp(comp[y0 + x] + this._microHash(x, y) * grainAmp, 0, 1);
          }
        }
      }

      for (let y = 0; y < size; y++) {
        const ym = (y === 0 ? size - 1 : y - 1) * size;
        const y0 = y * size;
        const yp = (y === size - 1 ? 0 : y + 1) * size;

        for (let x = 0; x < size; x++) {
          const xm = x === 0 ? size - 1 : x - 1;
          const xp = x === size - 1 ? 0 : x + 1;
          const idx = y0 + x;
          const pOff = idx * 4;

          const raw = comp[idx];
          const hVal = this.invertHeight ? (1 - raw) : raw;
          let gx = (comp[y0 + xp] - comp[y0 + xm]) * gradScale;
          let gy = (comp[yp + x]  - comp[ym + x])  * gradScale;

          const avgNb = (comp[ym + x] + comp[yp + x] + comp[y0 + xm] + comp[y0 + xp]) * 0.25;
          const convex = Math.max(0, (raw - avgNb) * sign * 6.0);
          const ao = clamp(0.90 - Math.max(0, (avgNb - raw) * sign) * 2.8 - (1 - hVal) * 0.34, 0.12, 1.0);
          let rough = clamp(0.88 - hVal * 0.28 + this.roughnessOffset, 0.08, 0.98);
          let metal = clamp(this.metallic * (0.35 + hVal * 0.65), 0, 1);

          let ar, ag, ab;
          if (this.baseType === 'photo' && this.photoRgb) {
            const px = Math.floor((x / size) * GRID) % GRID;
            const py = Math.floor((y / size) * GRID) % GRID;
            const o3 = (py * GRID + px) * 3;
            ar = this.photoRgb[o3]; ag = this.photoRgb[o3 + 1]; ab = this.photoRgb[o3 + 2];
          } else if (hVal < 0.5) {
            const t = hVal * 2;
            ar = colors.dark[0] + (colors.mid[0] - colors.dark[0]) * t;
            ag = colors.dark[1] + (colors.mid[1] - colors.dark[1]) * t;
            ab = colors.dark[2] + (colors.mid[2] - colors.dark[2]) * t;
          } else {
            const t = (hVal - 0.5) * 2;
            ar = colors.mid[0] + (colors.hi[0] - colors.mid[0]) * t;
            ag = colors.mid[1] + (colors.hi[1] - colors.mid[1]) * t;
            ab = colors.mid[2] + (colors.hi[2] - colors.mid[2]) * t;
          }

          if (this.blendOverlay && this.blendOverlay.mix > 0.01) {
            const ov = this.blendOverlay;
            const ovH = sampleBilinear(ov.height, x / size, y / size);
            const mask = clamp((ov.mix * 1.45 - hVal) * 2.6 + (ovH - 0.5) * 0.45, 0, 1);
            if (mask > 0.01) {
              let br, bg, bb;
              if (ovH < 0.5) {
                const t = ovH * 2;
                br = ov.colors.dark[0] + (ov.colors.mid[0] - ov.colors.dark[0]) * t;
                bg = ov.colors.dark[1] + (ov.colors.mid[1] - ov.colors.dark[1]) * t;
                bb = ov.colors.dark[2] + (ov.colors.mid[2] - ov.colors.dark[2]) * t;
              } else {
                const t = (ovH - 0.5) * 2;
                br = ov.colors.mid[0] + (ov.colors.hi[0] - ov.colors.mid[0]) * t;
                bg = ov.colors.mid[1] + (ov.colors.hi[1] - ov.colors.mid[1]) * t;
                bb = ov.colors.mid[2] + (ov.colors.hi[2] - ov.colors.mid[2]) * t;
              }
              ar = ar * (1 - mask) + br * mask;
              ag = ag * (1 - mask) + bg * mask;
              ab = ab * (1 - mask) + bb * mask;
            }
          }

          if (this.cavityDirt > 0.01) {
            const dm = clamp((0.76 - ao) * 2.4, 0, 1) * this.cavityDirt;
            ar = ar * (1 - dm) + 52 * dm; ag = ag * (1 - dm) + 74 * dm; ab = ab * (1 - dm) + 38 * dm;
            rough = clamp(rough + dm * 0.35, 0.06, 0.98);
            metal *= (1 - dm * 0.85);
          }
          if (this.edgeWear > 0.01) {
            const wm = clamp(convex * 1.4, 0, 1) * this.edgeWear;
            ar = ar * (1 - wm) + 218 * wm; ag = ag * (1 - wm) + 224 * wm; ab = ab * (1 - wm) + 232 * wm;
            metal = clamp(metal + wm * 0.85, 0, 1);
            rough = clamp(rough - wm * 0.45, 0.08, 0.98);
          }
          if (this.wetness > 0.01) {
            const wl = this.wetness * 0.62, wm = wl + 0.14;
            if (hVal < wm) {
              const damp = clamp((wm - hVal) / 0.14, 0, 1);
              ar *= (1 - damp * 0.32); ag *= (1 - damp * 0.30); ab *= (1 - damp * 0.25);
              rough = clamp(rough * (1 - damp * 0.55), 0.05, 0.98);
            }
            if (hVal < wl) {
              const sub = clamp((wl - hVal) / 0.08, 0, 1);
              gx *= (1 - sub); gy *= (1 - sub);
              rough = rough * (1 - sub) + 0.05 * sub;
              metal *= (1 - sub * 0.6);
            }
          }

          let emR = 0, emG = 0, emB = 0, emA = 0;
          if (this.hasPaint) {
            const uN = x / size, vN = y / size;
            const fx = uN * GRID, fy = vN * GRID;
            const x0 = Math.floor(fx) % GRID, x1 = (x0 + 1) % GRID;
            const y0 = Math.floor(fy) % GRID, y1 = (y0 + 1) % GRID;
            const tx = fx - Math.floor(fx), ty = fy - Math.floor(fy);
            const i00 = y0 * GRID + x0, i10 = y0 * GRID + x1;
            const i01 = y1 * GRID + x0, i11 = y1 * GRID + x1;
            const sample4 = (arr, ch) => {
              const a = arr[i00 * 4 + ch], b = arr[i10 * 4 + ch];
              const c = arr[i01 * 4 + ch], e = arr[i11 * 4 + ch];
              return (a + (b - a) * tx) * (1 - ty) + (c + (e - c) * tx) * ty;
            };
            const pa = sample4(this.paintRGBA, 3);
            if (pa > 0.005) {
              ar = ar * (1 - pa) + sample4(this.paintRGBA, 0) * pa;
              ag = ag * (1 - pa) + sample4(this.paintRGBA, 1) * pa;
              ab = ab * (1 - pa) + sample4(this.paintRGBA, 2) * pa;
            }
            const ra = sampleBilinear(this.paintRoughA, uN, vN);
            if (ra > 0.005) rough = rough * (1 - ra) + sampleBilinear(this.paintRough, uN, vN) * ra;
            const ma = sampleBilinear(this.paintMetalA, uN, vN);
            if (ma > 0.005) metal = metal * (1 - ma) + sampleBilinear(this.paintMetal, uN, vN) * ma;
            emA = sample4(this.paintEmit, 3);
            if (emA > 0.005) {
              emR = sample4(this.paintEmit, 0);
              emG = sample4(this.paintEmit, 1);
              emB = sample4(this.paintEmit, 2);
            }
          }

          const invLen = 1 / Math.sqrt(gx * gx + gy * gy + 1);
          const nx = -gx * invLen, ny = -gy * invLen, nz = invLen;

          if (mode === 'normal') {
            const nyOut = this.normalFormat === 'directx' ? -ny : ny;
            d[pOff] = Math.round((nx * 0.5 + 0.5) * 255);
            d[pOff + 1] = Math.round((nyOut * 0.5 + 0.5) * 255);
            d[pOff + 2] = Math.round((nz * 0.5 + 0.5) * 255);
            d[pOff + 3] = 255;
          } else if (mode === 'metallic') {
            const mv = Math.round(metal * 255);
            d[pOff] = d[pOff + 1] = d[pOff + 2] = mv; d[pOff + 3] = 255;
          } else if (mode === 'roughness') {
            const rv = Math.round(rough * 255);
            d[pOff] = d[pOff + 1] = d[pOff + 2] = rv; d[pOff + 3] = 255;
          } else if (mode === 'height') {
            const hv = Math.round(hVal * 255);
            d[pOff] = d[pOff + 1] = d[pOff + 2] = hv; d[pOff + 3] = 255;
          } else if (mode === 'ao') {
            const av = Math.round(ao * 255);
            d[pOff] = d[pOff + 1] = d[pOff + 2] = av; d[pOff + 3] = 255;
          } else if (mode === 'orm') {
            d[pOff] = Math.round(ao * 255);
            d[pOff + 1] = Math.round(rough * 255);
            d[pOff + 2] = Math.round(metal * 255);
            d[pOff + 3] = 255;
          } else if (mode === 'unity_ms') {
            const mv = Math.round(metal * 255);
            d[pOff] = d[pOff + 1] = d[pOff + 2] = mv;
            d[pOff + 3] = Math.round((1 - rough) * 255);
          } else if (mode === 'emission') {
            const emBase = this.emission * Math.pow(hVal, 2.2);
            d[pOff]     = clamp(ar * emBase + emR * emA, 0, 255) | 0;
            d[pOff + 1] = clamp(ag * emBase + emG * emA, 0, 255) | 0;
            d[pOff + 2] = clamp(ab * emBase + emB * emA, 0, 255) | 0;
            d[pOff + 3] = 255;
          } else {
            d[pOff] = ar | 0; d[pOff + 1] = ag | 0; d[pOff + 2] = ab | 0; d[pOff + 3] = 255;
          }
        }
      }
    }

    /**
     * Compute live PBR Roughness min/max/avg summary for the Surface sanity readout.
     */
    getRoughnessStats() {
      const colors = this.getActiveColors();
      let minR = 1, maxR = 0, sumR = 0, count = 0;
      for (let y = 0; y < GRID; y += 4) {
        for (let x = 0; x < GRID; x += 4) {
          const r = this._sampleMaterial(x, y, colors).rough;
          if (r < minR) minR = r;
          if (r > maxR) maxR = r;
          sumR += r;
          count++;
        }
      }
      const avg = sumR / Math.max(1, count);
      const label = avg > 0.70 ? 'Matte' : avg > 0.42 ? 'Satin' : 'Glossy';
      return { min: minR, max: maxR, avg, label };
    }

    _getLightingRig() {
      const rigs = {
        studio:   { key: [1.00, 0.98, 0.96], rim: [0.45, 0.72, 1.00], amb: 0.20, rimBoost: 1.0 },
        sunset:   { key: [1.15, 0.74, 0.42], rim: [0.55, 0.42, 0.98], amb: 0.16, rimBoost: 1.3 },
        neon:     { key: [0.25, 0.92, 1.12], rim: [1.05, 0.22, 0.78], amb: 0.14, rimBoost: 1.65 },
        cold:     { key: [0.82, 0.96, 1.15], rim: [0.35, 0.55, 0.85], amb: 0.22, rimBoost: 0.9 },
        dramatic: { key: [1.15, 1.05, 0.95], rim: [0.85, 0.92, 1.05], amb: 0.06, rimBoost: 1.8 }
      };
      return rigs[this.lightEnv] || rigs.studio;
    }

    _shade3DPoint(sx, sy, sz, uCoord, vCoord, colors, lx, ly, lzn, hxn, hyn, hzn) {
      const rep = this.tileRepeat;
      const tx = Math.floor(((uCoord * rep) % 1 + 1) % 1 * GRID) % GRID;
      const ty = Math.floor(((vCoord * rep) % 1 + 1) % 1 * GRID) % GRID;
      const m = this._sampleMaterial(tx, ty, colors);
      const rig = this._getLightingRig();

      let nx = sx - m.gx * 0.65;
      let ny = sy - m.gy * 0.65;
      let nz = sz;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen; ny /= nLen; nz /= nLen;

      const shininess = 4 + Math.pow(1 - m.rough, 2) * 60;
      const ndotl = Math.max(0, nx * lx + ny * ly + nz * lzn);
      const ndoth = Math.max(0, nx * hxn + ny * hyn + nz * hzn);
      const spec = Math.pow(ndoth, shininess) * (1.2 - m.rough) * (0.65 + m.metal * 0.85);
      const rim = Math.pow(1 - Math.max(0, sz), 3.0) * (36 + m.metal * 58) * rig.rimBoost;

      const diffBase = (1 - m.metal * 0.52) * m.ao;
      const sr = (255 * (1 - m.metal) + m.ar * m.metal) * spec * 0.85 * rig.key[0];
      const sg = (255 * (1 - m.metal) + m.ag * m.metal) * spec * 0.85 * rig.key[1];
      const sb = (255 * (1 - m.metal) + m.ab * m.metal) * spec * 0.85 * rig.key[2];
      const em = this.emission * Math.pow(m.hVal, 2.0) * 1.15;

      return [
        clamp(m.ar * (rig.amb + ndotl * 0.92 * rig.key[0]) * diffBase + sr + m.ar * em + m.emR * m.emA * 1.15 + rim * rig.rim[0], 0, 255) | 0,
        clamp(m.ag * (rig.amb + ndotl * 0.92 * rig.key[1]) * diffBase + sg + m.ag * em + m.emG * m.emA * 1.15 + rim * rig.rim[1], 0, 255) | 0,
        clamp(m.ab * (rig.amb + ndotl * 0.92 * rig.key[2]) * diffBase + sb + m.ab * em + m.emB * m.emA * 1.15 + rim * rig.rim[2], 0, 255) | 0
      ];
    }

    /**
     * Render real-time 3D PBR Sphere or 3D Torus preview.
     */
    render3DPreview(imgData, size, shape = 'sphere', lightX = 0.5, lightY = -0.45, spin = 0) {
      const d = imgData.data;
      const colors = this.getActiveColors();

      const lz = 0.85;
      const lLen = Math.hypot(lightX, lightY, lz) || 1;
      const lx = lightX / lLen, ly = lightY / lLen, lzn = lz / lLen;
      const hx = lx, hy = ly, hz = lzn + 1;
      const hLen = Math.hypot(hx, hy, hz) || 1;
      const hxn = hx / hLen, hyn = hy / hLen, hzn = hz / hLen;

      const half = size * 0.5;
      const rad = size * 0.44;
      const cosT = Math.cos(0.55), sinT = Math.sin(0.55); // nice 3D tilt for torus

      for (let py = 0; py < size; py++) {
        const sy = (py - half) / rad;
        for (let px = 0; px < size; px++) {
          const sx = (px - half) / rad;
          const pOff = (py * size + px) * 4;

          if (shape === 'sphere') {
            const r2 = sx * sx + sy * sy;
            if (r2 > 1.0) {
              const vig = Math.max(0, 1 - r2 * 0.35);
              d[pOff] = (8 + vig * 10) | 0;
              d[pOff + 1] = (12 + vig * 14) | 0;
              d[pOff + 2] = (22 + vig * 22) | 0;
              d[pOff + 3] = 255;
              continue;
            }
            const sz = Math.sqrt(1 - r2);
            const u = Math.atan2(sx, sz) / (Math.PI * 2) + 0.5 + spin;
            const v = Math.acos(clamp(-sy, -1, 1)) / Math.PI;
            const [r, g, b] = this._shade3DPoint(sx, sy, sz, u, v, colors, lx, ly, lzn, hxn, hyn, hzn);
            d[pOff] = r; d[pOff + 1] = g; d[pOff + 2] = b; d[pOff + 3] = 255;
          } else if (shape === 'cube') {
            // Raymarched Rotating 3D Beveled Cube (sdRoundBox) with face-projected UVs
            const yaw = spin * Math.PI * 2 + 0.55;
            const pitch = 0.42;
            const cy = Math.cos(yaw), syaw = Math.sin(yaw);
            const cp = Math.cos(pitch), sp = Math.sin(pitch);

            const rx = sx * 1.25, ry = sy * 1.25;
            let t = 0.2, hit = false;
            let bx = 0, by = 0, bz = 0;
            const halfB = 0.56, bevel = 0.08;

            for (let step = 0; step < 26; step++) {
              const zCam = 2.1 - t;
              // Pitch around X, then Yaw around Y
              const y1 = ry * cp - zCam * sp;
              const z1 = ry * sp + zCam * cp;
              bx = rx * cy + z1 * syaw;
              by = y1;
              bz = -rx * syaw + z1 * cy;

              const qx = Math.abs(bx) - halfB;
              const qy = Math.abs(by) - halfB;
              const qz = Math.abs(bz) - halfB;
              const dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0))
                         + Math.min(Math.max(qx, qy, qz), 0) - bevel;
              if (dist < 0.006) { hit = true; break; }
              t += dist;
              if (t > 3.8) break;
            }

            if (!hit) {
              const r2 = sx * sx + sy * sy;
              const vig = Math.max(0, 1 - r2 * 0.35);
              d[pOff] = (8 + vig * 10) | 0;
              d[pOff + 1] = (12 + vig * 14) | 0;
              d[pOff + 2] = (22 + vig * 22) | 0;
              d[pOff + 3] = 255;
              continue;
            }

            // Analytical rounded-box surface normal in object space
            const ax = Math.max(0, Math.abs(bx) - halfB) * Math.sign(bx);
            const ay = Math.max(0, Math.abs(by) - halfB) * Math.sign(by);
            const az = Math.max(0, Math.abs(bz) - halfB) * Math.sign(bz);
            let onx = ax, ony = ay, onz = az;
            const onLen = Math.hypot(onx, ony, onz);
            if (onLen > 1e-5) { onx /= onLen; ony /= onLen; onz /= onLen; }
            else {
              const m = Math.max(Math.abs(bx), Math.abs(by), Math.abs(bz));
              onx = Math.abs(bx) === m ? Math.sign(bx) : 0;
              ony = Math.abs(by) === m ? Math.sign(by) : 0;
              onz = Math.abs(bz) === m ? Math.sign(bz) : 0;
            }

            // Triplanar-style dominant-face UV mapping (zero stretching on 90° corners!)
            let u = 0, v = 0;
            if (Math.abs(onx) >= Math.abs(ony) && Math.abs(onx) >= Math.abs(onz)) {
              u = bz * 0.78 + 0.5; v = by * 0.78 + 0.5;
            } else if (Math.abs(ony) >= Math.abs(onx) && Math.abs(ony) >= Math.abs(onz)) {
              u = bx * 0.78 + 0.5; v = bz * 0.78 + 0.5;
            } else {
              u = bx * 0.78 + 0.5; v = by * 0.78 + 0.5;
            }

            // Rotate object normal back to camera view space
            const vx1 = onx * cy - onz * syaw;
            const vz1 = onx * syaw + onz * cy;
            const nvx = vx1;
            const nvy = ony * cp + vz1 * sp;
            const nvz = -ony * sp + vz1 * cp;

            const [r, g, b] = this._shade3DPoint(nvx, nvy, nvz, u, v, colors, lx, ly, lzn, hxn, hyn, hzn);
            d[pOff] = r; d[pOff + 1] = g; d[pOff + 2] = b; d[pOff + 3] = 255;
          } else {
            // Fast raymarched 3D Torus (R = 0.62, r = 0.28) tilted toward camera
            const rx = sx * 1.15, ry = sy * 1.15;
            let t = 0.4, hit = false;
            let px3 = 0, py3 = 0, pz3 = 0;
            const R = 0.62, rMinor = 0.28;

            for (let step = 0; step < 26; step++) {
              const zCam = 1.9 - t;
              // Rotate ray point by tilt around X-axis
              px3 = rx;
              py3 = ry * cosT - zCam * sinT;
              pz3 = ry * sinT + zCam * cosT;
              const qx = Math.hypot(px3, pz3) - R;
              const dist = Math.hypot(qx, py3) - rMinor;
              if (dist < 0.008) { hit = true; break; }
              t += dist;
              if (t > 3.6) break;
            }

            if (!hit) {
              const r2 = sx * sx + sy * sy;
              const vig = Math.max(0, 1 - r2 * 0.35);
              d[pOff] = (8 + vig * 10) | 0;
              d[pOff + 1] = (12 + vig * 14) | 0;
              d[pOff + 2] = (22 + vig * 22) | 0;
              d[pOff + 3] = 255;
              continue;
            }

            // Analytical torus normal & UV
            const phi = Math.atan2(pz3, px3);
            const cx = Math.cos(phi) * R, cz = Math.sin(phi) * R;
            let nx3 = px3 - cx, ny3 = py3, nz3 = pz3 - cz;
            const nl = Math.hypot(nx3, ny3, nz3) || 1;
            nx3 /= nl; ny3 /= nl; nz3 /= nl;
            // Rotate normal back into view space
            const nvx = nx3;
            const nvy = ny3 * cosT + nz3 * sinT;
            const nvz = -ny3 * sinT + nz3 * cosT;

            const theta = Math.atan2(py3, Math.hypot(px3, pz3) - R);
            const u = phi / (Math.PI * 2) + 0.5 + spin;
            const v = theta / (Math.PI * 2) + 0.5;
            const [r, g, b] = this._shade3DPoint(nvx, nvy, nvz, u, v, colors, lx, ly, lzn, hxn, hyn, hzn);
            d[pOff] = r; d[pOff + 1] = g; d[pOff + 2] = b; d[pOff + 3] = 255;
          }
        }
      }
    }
  }

  global.MorphLabRD = {
    GRID,
    decodeGenome,
    ReactionDiffusionTank
  };
})(window);
