/**
 * MorphLab — Photo -> Seamless Tileable PBR Material Extractor
 * Takes any uploaded real-world photo, removes tiling seams via offset-blended
 * toroidal synthesis, and extracts seamless Albedo RGB + Heightfield buffers.
 */
(function (global) {
  'use strict';

  /**
   * Convert an HTMLImageElement into seamless tileable RGB (Uint8ClampedArray) + Height (Float32Array)
   * of size (grid x grid).
   */
  function extractSeamlessPhotoPBR(img, grid) {
    const tmp = document.createElement('canvas');
    tmp.width = grid;
    tmp.height = grid;
    const ctx = tmp.getContext('2d');

    // Center-crop square from photo so aspect ratio never distorts
    const side = Math.min(img.width, img.height);
    const sx = (img.width - side) * 0.5;
    const sy = (img.height - side) * 0.5;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, grid, grid);
    const raw = ctx.getImageData(0, 0, grid, grid).data;

    return makeSeamlessFromRGBA(raw, grid);
  }

  /**
   * Pure-array seamless seam-removal (also testable headlessly in Node!).
   * Uses diamond/cosine weight blending between original image and half-shifted toroidal copy
   * so all 4 edges wrap seamlessly with zero visible seam lines.
   */
  function makeSeamlessFromRGBA(rawRgba, grid) {
    const N = grid * grid;
    const rgb = new Uint8ClampedArray(N * 3);
    const height = new Float32Array(N);
    const half = Math.floor(grid / 2);

    // 1. Offset-blend seamless Albedo
    for (let y = 0; y < grid; y++) {
      // Smooth weight: 1.0 at center, 0.0 at edges
      const wy = Math.sin((y / grid) * Math.PI);
      const sy = (y + half) % grid;
      for (let x = 0; x < grid; x++) {
        const wx = Math.sin((x / grid) * Math.PI);
        const sx = (x + half) % grid;

        const wA = wx * wy;
        const wB = (1 - wx) * (1 - wy) + Math.sin(((x + half) % grid) / grid * Math.PI) * Math.sin(((y + half) % grid) / grid * Math.PI);
        const wa = wA * wA;
        const wb = wB * wB + 1e-5;
        const t = wa / (wa + wb);

        const iA = (y * grid + x) * 4;
        const iB = (sy * grid + sx) * 4;
        const o3 = (y * grid + x) * 3;

        const r = rawRgba[iA] * t + rawRgba[iB] * (1 - t);
        const g = rawRgba[iA + 1] * t + rawRgba[iB + 1] * (1 - t);
        const b = rawRgba[iA + 2] * t + rawRgba[iB + 2] * (1 - t);

        rgb[o3] = r | 0;
        rgb[o3 + 1] = g | 0;
        rgb[o3 + 2] = b | 0;

        // Perceptual luminance as initial height estimate
        height[y * grid + x] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      }
    }

    // 2. Auto-normalize height contrast to full [0.05..0.95] range for crisp normals
    let minH = 1, maxH = 0;
    for (let i = 0; i < N; i++) {
      if (height[i] < minH) minH = height[i];
      if (height[i] > maxH) maxH = height[i];
    }
    const span = Math.max(0.05, maxH - minH);
    for (let i = 0; i < N; i++) {
      height[i] = 0.05 + ((height[i] - minH) / span) * 0.90;
    }

    return { rgb, height };
  }

  /**
   * Extract a balanced 3-stop color ramp (dark/shadow, midtone, highlight) from any uploaded photo.
   */
  function extractPaletteFromImage(img) {
    const size = 48;
    const tmp = document.createElement('canvas');
    tmp.width = size; tmp.height = size;
    const ctx = tmp.getContext('2d');
    ctx.drawImage(img, 0, 0, size, size);
    const px = ctx.getImageData(0, 0, size, size).data;

    const samples = [];
    for (let i = 0; i < size * size; i++) {
      if (px[i * 4 + 3] < 128) continue;
      const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      samples.push({ r, g, b, lum });
    }
    if (!samples.length) return { dark: '#111827', mid: '#64748b', hi: '#f1f5f9' };
    samples.sort((a, b) => a.lum - b.lum);

    const avgSlice = (p0, p1) => {
      const i0 = Math.floor(samples.length * p0);
      const i1 = Math.max(i0 + 1, Math.floor(samples.length * p1));
      let r = 0, g = 0, b = 0;
      for (let i = i0; i < i1; i++) { r += samples[i].r; g += samples[i].g; b += samples[i].b; }
      const n = i1 - i0;
      const to2 = v => Math.max(0, Math.min(255, Math.round(v / n))).toString(16).padStart(2, '0');
      return '#' + to2(r) + to2(g) + to2(b);
    };

    return {
      dark: avgSlice(0.06, 0.22),
      mid:  avgSlice(0.42, 0.58),
      hi:   avgSlice(0.78, 0.94)
    };
  }

  global.MorphLabPhoto = {
    extractSeamlessPhotoPBR,
    makeSeamlessFromRGBA,
    extractPaletteFromImage
  };
})(window);
