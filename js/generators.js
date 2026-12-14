/**
 * MorphLab — Seamless Toroidal Procedural Heightfield Generators
 * Every generator produces a 100% tileable Float32Array(GRID * GRID) in [0, 1]:
 * - voronoi: Cellular cracks / cobblestone (F2 - F1 edge distance)
 * - fbm: Multi-octave tileable Perlin/Value noise (dirt, rock grain, moss, rust)
 * - marble: Domain-warped organic veins / bark / sedimentary layers
 * - panels: Beveled sci-fi tech plating & geometric circuit seams
 */
(function (global) {
  'use strict';

  function hash2(ix, iy, seed) {
    let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function smoothstep(t) { return t * t * (3 - 2 * t); }

  // Seamless periodic 2D value noise with integer period `period`
  function tileNoise(u, v, period, seed) {
    const x = u * period;
    const y = v * period;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = smoothstep(x - x0);
    const fy = smoothstep(y - y0);

    const xi0 = ((x0 % period) + period) % period;
    const yi0 = ((y0 % period) + period) % period;
    const xi1 = (xi0 + 1) % period;
    const yi1 = (yi0 + 1) % period;

    const a = hash2(xi0, yi0, seed);
    const b = hash2(xi1, yi0, seed);
    const c = hash2(xi0, yi1, seed);
    const d = hash2(xi1, yi1, seed);

    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  }

  function tileFbm(u, v, baseFreq, octaves, seed) {
    let val = 0, amp = 0.5, norm = 0;
    let freq = Math.max(2, Math.round(baseFreq));
    for (let o = 0; o < octaves; o++) {
      val += tileNoise(u, v, freq, seed + o * 97) * amp;
      norm += amp;
      freq *= 2;
      amp *= 0.5;
    }
    return val / (norm || 1);
  }

  function generateFbmField(size, scale = 1.0, seed = 101) {
    const out = new Float32Array(size * size);
    const baseFreq = Math.max(3, Math.round(4 + scale * 8));
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        out[y * size + x] = tileFbm(x / size, v, baseFreq, 4, seed);
      }
    }
    return out;
  }

  function generateVoronoiField(size, scale = 1.0, seed = 202) {
    const out = new Float32Array(size * size);
    const cells = Math.max(3, Math.round(4 + scale * 7)); // integer cells = 100% seamless!

    // Precompute jittered feature points per cell
    const px = new Float32Array(cells * cells);
    const py = new Float32Array(cells * cells);
    for (let cy = 0; cy < cells; cy++) {
      for (let cx = 0; cx < cells; cx++) {
        const idx = cy * cells + cx;
        px[idx] = cx + 0.12 + hash2(cx, cy, seed) * 0.76;
        py[idx] = cy + 0.12 + hash2(cx, cy, seed + 53) * 0.76;
      }
    }

    for (let y = 0; y < size; y++) {
      const gy = (y / size) * cells;
      const icy = Math.floor(gy);
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * cells;
        const icx = Math.floor(gx);

        let d1 = 99, d2 = 99;
        for (let oy = -1; oy <= 1; oy++) {
          const ny = ((icy + oy) % cells + cells) % cells;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = ((icx + ox) % cells + cells) % cells;
            const idx = ny * cells + nx;
            const dx = (px[idx] - nx + (icx + ox)) - gx;
            const dy = (py[idx] - ny + (icy + oy)) - gy;
            const dist = Math.hypot(dx, dy);
            if (dist < d1) { d2 = d1; d1 = dist; }
            else if (dist < d2) { d2 = dist; }
          }
        }
        // F2 - F1 produces crisp crack valleys (0 at crack, 1 inside stone cell)
        const edge = Math.min(1, Math.max(0, (d2 - d1) * 1.85));
        out[y * size + x] = smoothstep(edge);
      }
    }
    return out;
  }

  function generateMarbleField(size, scale = 1.0, seed = 303) {
    const out = new Float32Array(size * size);
    const bands = Math.max(2, Math.round(2 + scale * 5));
    const warpFreq = Math.max(3, Math.round(3 + scale * 4));
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const w1 = tileFbm(u, v, warpFreq, 4, seed);
        const w2 = tileFbm(u + 0.37, v + 0.61, warpFreq, 3, seed + 19);
        const phase = (u * bands + v * Math.floor(bands * 0.5) + w1 * 2.4 + w2 * 0.8) * Math.PI * 2;
        const vein = 0.5 + 0.5 * Math.sin(phase);
        out[y * size + x] = Math.pow(vein, 0.75);
      }
    }
    return out;
  }

  function generatePanelsField(size, scale = 1.0, seed = 404) {
    const out = new Float32Array(size * size);
    const cells = Math.max(2, Math.round(2 + scale * 4));
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * cells;
      const iy = Math.floor(gy);
      const fy = gy - iy;
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * cells;
        // Brick/staggered offset every other row for sci-fi hull plating
        const offset = (iy % 2 === 1) ? 0.5 : 0.0;
        const gxOff = gx + offset;
        const ix = ((Math.floor(gxOff) % cells) + cells) % cells;
        const fx = gxOff - Math.floor(gxOff);

        // Panel bevel distance from border
        const bx = Math.min(fx, 1 - fx);
        const by = Math.min(fy, 1 - fy);
        const border = Math.min(bx, by);
        const groove = Math.min(1, Math.max(0, (border - 0.035) / 0.055));

        // Per-panel subtle height variation + corner rivet/detail
        const panelH = 0.72 + hash2(ix, iy, seed) * 0.25;
        const rivetDist = Math.min(
          Math.hypot(fx - 0.14, fy - 0.14),
          Math.hypot(fx - 0.86, fy - 0.14),
          Math.hypot(fx - 0.14, fy - 0.86),
          Math.hypot(fx - 0.86, fy - 0.86)
        );
        const rivet = rivetDist < 0.055 ? -0.22 : 0;

        out[y * size + x] = Math.max(0, Math.min(1, smoothstep(groove) * panelH + rivet));
      }
    }
    return out;
  }

  function generateBricksField(size, scale = 1.0, seed = 505) {
    const out = new Float32Array(size * size);
    const rows = Math.max(4, Math.round(4 + scale * 8));
    // Ensure even row count so running-bond 0.5 offset wraps seamlessly top-to-bottom!
    const evenRows = rows % 2 === 0 ? rows : rows + 1;
    const cols = Math.max(2, Math.round(evenRows * 0.5));
    const mortar = 0.065;

    for (let y = 0; y < size; y++) {
      const gy = (y / size) * evenRows;
      const ry = Math.floor(gy);
      const fy = gy - ry;
      const offset = (ry % 2 === 1) ? 0.5 : 0.0;

      for (let x = 0; x < size; x++) {
        const gx = (x / size) * cols + offset;
        const rx = ((Math.floor(gx) % cols) + cols) % cols;
        const fx = gx - Math.floor(gx);

        const bx = Math.min(fx, 1 - fx) * 2.0; // scale X mortar proportionally to aspect ratio
        const by = Math.min(fy, 1 - fy);
        const edge = Math.min(bx, by);
        const bevel = smoothstep(Math.min(1, Math.max(0, (edge - mortar) / 0.07)));

        const brickVar = 0.72 + hash2(rx, ry, seed) * 0.25;
        const micro = tileNoise(x / size, y / size, evenRows * 2, seed + 17) * 0.10;
        out[y * size + x] = Math.max(0, Math.min(1, bevel * (brickVar - micro)));
      }
    }
    return out;
  }

  function generateHexField(size, scale = 1.0, seed = 606) {
    const out = new Float32Array(size * size);
    // Seamless rectangular-tiled hexagonal grid (period cols x rows in hex space)
    const cols = Math.max(3, Math.round(3 + scale * 6));
    const rows = cols;
    const sqrt3 = 1.7320508;

    for (let y = 0; y < size; y++) {
      const py = (y / size) * rows * sqrt3;
      for (let x = 0; x < size; x++) {
        const px = (x / size) * cols * 1.5;

        // Evaluate nearest hex center among 4 local candidates on staggered lattice
        const gx = px / 1.5;
        const gy = py / sqrt3;
        const ix = Math.floor(gx);
        const iy = Math.floor(gy);

        let d1 = 99, d2 = 99, bestId = 0;
        for (let oy = -1; oy <= 2; oy++) {
          for (let ox = -1; ox <= 2; ox++) {
            const cx = ix + ox;
            const cy = iy + oy;
            const hcx = cx * 1.5;
            const hcy = (cy + ((cx & 1) ? 0.5 : 0.0)) * sqrt3;
            const dist = Math.hypot(px - hcx, py - hcy);
            if (dist < d1) {
              d2 = d1; d1 = dist;
              const wx = ((cx % cols) + cols) % cols;
              const wy = ((cy % rows) + rows) % rows;
              bestId = hash2(wx, wy, seed);
            } else if (dist < d2) {
              d2 = dist;
            }
          }
        }
        const border = Math.min(1, Math.max(0, (d2 - d1 - 0.06) / 0.14));
        out[y * size + x] = smoothstep(border) * (0.74 + bestId * 0.24);
      }
    }
    return out;
  }

  function buildProceduralField(type, size, scale = 0.5, seed = 101) {
    if (type === 'voronoi') return generateVoronoiField(size, scale, seed);
    if (type === 'fbm')     return generateFbmField(size, scale, seed);
    if (type === 'marble')  return generateMarbleField(size, scale, seed);
    if (type === 'panels')  return generatePanelsField(size, scale, seed);
    if (type === 'bricks')  return generateBricksField(size, scale, seed);
    if (type === 'hex')     return generateHexField(size, scale, seed);
    return null; // 'rd' uses live Reaction-Diffusion V field
  }

  global.MorphLabGen = {
    GENERATOR_TYPES: ['rd', 'voronoi', 'fbm', 'marble', 'panels', 'bricks', 'hex'],
    BLEND_MODES: ['overlay', 'multiply', 'add', 'carve', 'warp'],
    buildProceduralField
  };
})(window);
