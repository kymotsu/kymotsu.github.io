/**
 * MorphLab — Preference Neural Network (10 -> 20 -> 12 -> 1, Adam)
 * Learns your visual/material aesthetic from 👍 / 👎 ratings and evolves new
 * Reaction-Diffusion chemistry & color genomes toward your taste.
 */
(function (global) {
  'use strict';

  // 15-dim Joint Genome:
  // [0..9] RD & Color params + [10] baseGen, [11] detailGen, [12] blendMode, [13] detailMix, [14] detailScale
  const DIM = 15;

  const PRESET_GENOMES = {
    coral:   [0.52, 0.56, 0.65, 0.55, 0.50, 0.52, 0.28, 0.72, 0.65, 0.60, 0.05, 0.45, 0.10, 0.25, 0.55],
    basalt:  [0.40, 0.50, 0.65, 0.55, 0.50, 0.60, 0.10, 0.18, 0.75, 0.85, 0.28, 0.48, 0.70, 0.42, 0.65],
    hull:    [0.35, 0.50, 0.70, 0.50, 0.50, 0.06, 0.50, 0.45, 0.72, 0.75, 0.92, 0.48, 0.15, 0.38, 0.70],
    bark:    [0.45, 0.52, 0.68, 0.52, 0.50, 0.08, 0.12, 0.42, 0.70, 0.82, 0.68, 0.28, 0.30, 0.45, 0.60],
    maze:    [0.24, 0.46, 0.72, 0.48, 0.50, 0.08, 0.40, 0.62, 0.70, 0.72, 0.05, 0.28, 0.88, 0.35, 0.50]
  };

  function randn() {
    let u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  class MorphTasteNN {
    constructor() {
      this.layers = [DIM, 24, 14, 1];
      this.ratings = [];
      this._init();
    }

    _init() {
      this.w = []; this.b = [];
      this.mW = []; this.vW = [];
      this.mB = []; this.vB = [];
      this.adamT = 0;
      for (let l = 0; l < this.layers.length - 1; l++) {
        const iN = this.layers[l], oN = this.layers[l + 1];
        const s = Math.sqrt(2 / iN);
        const w = new Float32Array(oN * iN);
        for (let i = 0; i < w.length; i++) w[i] = randn() * s;
        this.w.push(w);
        this.b.push(new Float32Array(oN));
        this.mW.push(new Float32Array(w.length));
        this.vW.push(new Float32Array(w.length));
        this.mB.push(new Float32Array(oN));
        this.vB.push(new Float32Array(oN));
      }
    }

    _forward(x) {
      const xC = new Float32Array(DIM);
      for (let i = 0; i < DIM; i++) xC[i] = x[i] * 2 - 1;
      const acts = [xC];
      for (let l = 0; l < this.w.length; l++) {
        const prev = acts[l], w = this.w[l], b = this.b[l];
        const inN = prev.length, outN = b.length;
        const out = new Float32Array(outN);
        const isLast = l === this.w.length - 1;
        for (let o = 0; o < outN; o++) {
          let sum = b[o];
          const row = o * inN;
          for (let i = 0; i < inN; i++) sum += w[row + i] * prev[i];
          out[o] = isLast ? 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, sum)))) : (sum > 0 ? sum : 0.05 * sum);
        }
        acts.push(out);
      }
      return acts;
    }

    predict(x) {
      if (!this.ratings.length) return 0.5;
      const acts = this._forward(x);
      return acts[acts.length - 1][0];
    }

    rate(genome, liked) {
      this.ratings.push({ x: Float32Array.from(genome), y: liked ? 1 : 0 });
      this._train(35);
    }

    _train(epochs = 35) {
      if (!this.ratings.length) return;
      const lr = 0.012;
      const gW = this.w.map(a => new Float32Array(a.length));
      const gB = this.b.map(a => new Float32Array(a.length));

      for (let ep = 0; ep < epochs; ep++) {
        for (let l = 0; l < gW.length; l++) { gW[l].fill(0); gB[l].fill(0); }
        for (const { x, y } of this.ratings) {
          const acts = this._forward(x);
          const p = acts[acts.length - 1][0];
          let delta = new Float32Array([p - y]);
          for (let l = this.w.length - 1; l >= 0; l--) {
            const prev = acts[l], w = this.w[l], gw = gW[l], gb = gB[l];
            const inN = prev.length, outN = delta.length;
            for (let o = 0; o < outN; o++) {
              const d = delta[o];
              gb[o] += d;
              const row = o * inN;
              for (let i = 0; i < inN; i++) gw[row + i] += d * prev[i];
            }
            if (l > 0) {
              const nextD = new Float32Array(inN);
              for (let i = 0; i < inN; i++) {
                let sum = 0;
                for (let o = 0; o < outN; o++) sum += w[o * inN + i] * delta[o];
                nextD[i] = prev[i] > 0 ? sum : 0.05 * sum;
              }
              delta = nextD;
            }
          }
        }
        this.adamT++;
        const b1 = 0.9, b2 = 0.999, eps = 1e-8;
        const bc1 = 1 - Math.pow(b1, this.adamT);
        const bc2 = 1 - Math.pow(b2, this.adamT);
        const invN = 1 / this.ratings.length;
        for (let l = 0; l < this.w.length; l++) {
          for (let i = 0; i < this.w[l].length; i++) {
            const g = gW[l][i] * invN + 0.003 * this.w[l][i];
            this.mW[l][i] = b1 * this.mW[l][i] + (1 - b1) * g;
            this.vW[l][i] = b2 * this.vW[l][i] + (1 - b2) * g * g;
            this.w[l][i] -= lr * (this.mW[l][i] / bc1) / (Math.sqrt(this.vW[l][i] / bc2) + eps);
          }
          for (let i = 0; i < this.b[l].length; i++) {
            const g = gB[l][i] * invN;
            this.mB[l][i] = b1 * this.mB[l][i] + (1 - b1) * g;
            this.vB[l][i] = b2 * this.vB[l][i] + (1 - b2) * g * g;
            this.b[l][i] -= lr * (this.mB[l][i] / bc1) / (Math.sqrt(this.vB[l][i] / bc2) + eps);
          }
        }
      }
    }

    proposeNext(currentGenome = null) {
      const liked = this.ratings.filter(r => r.y === 1);
      const presetVals = Object.values(PRESET_GENOMES);
      let best = null, bestScore = -Infinity;

      for (let c = 0; c < 80; c++) {
        const g = new Float32Array(DIM);
        if (liked.length > 0 && c < 45) {
          const base = liked[Math.floor(Math.random() * liked.length)].x;
          for (let i = 0; i < DIM; i++) g[i] = clamp01(base[i] + randn() * 0.16);
        } else if (c < 70) {
          const base = presetVals[Math.floor(Math.random() * presetVals.length)];
          for (let i = 0; i < DIM; i++) g[i] = clamp01(base[i] + randn() * 0.22);
        } else {
          for (let i = 0; i < DIM; i++) g[i] = Math.random();
        }

        let novelty = 0.2;
        if (currentGenome) {
          let d2 = 0;
          for (let i = 0; i < DIM; i++) d2 += (g[i] - currentGenome[i]) ** 2;
          novelty = Math.min(0.35, Math.sqrt(d2 / DIM));
        }
        const score = this.predict(g) + novelty * 0.3 + (Math.random() - 0.5) * 0.14;
        if (score > bestScore) { bestScore = score; best = g; }
      }
      return { genome: best, match: this.predict(best) };
    }

    /**
     * Generate 6 diverse candidate genomes for the visual 6-Tile Neural Breeding Grid.
     * If parentGenomes are selected, crossbreeds & mutates them; otherwise samples from NN.
     */
    proposeBreedingGrid(parentGenomes = [], count = 6) {
      const results = [];
      for (let k = 0; k < count; k++) {
        if (parentGenomes.length > 0) {
          const g = new Float32Array(DIM);
          const pA = parentGenomes[k % parentGenomes.length];
          const pB = parentGenomes[(k + 1) % parentGenomes.length];
          for (let i = 0; i < DIM; i++) {
            const base = Math.random() < 0.5 ? pA[i] : pB[i];
            const mut = (k === 0) ? 0.06 : (0.14 + k * 0.03);
            g[i] = clamp01(base + randn() * mut);
          }
          results.push({ genome: g, match: this.predict(g) });
        } else {
          results.push(this.proposeNext(results.length ? results[results.length - 1].genome : null));
        }
      }
      return results;
    }

    toJSON() {
      return {
        ratings: this.ratings.map(r => ({ x: Array.from(r.x), y: r.y }))
      };
    }

    loadJSON(data) {
      if (!data || !Array.isArray(data.ratings)) return;
      this.ratings = data.ratings
        .filter(r => Array.isArray(r.x) && r.x.length === DIM)
        .map(r => ({ x: Float32Array.from(r.x), y: r.y ? 1 : 0 }));
      this._init();
      if (this.ratings.length > 0) this._train(40);
    }

    reset() {
      this.ratings = [];
      this._init();
    }
  }

  global.MorphLabNN = { DIM, PRESET_GENOMES, MorphTasteNN };
})(window);
