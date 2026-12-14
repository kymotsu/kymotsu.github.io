/**
 * MorphLab — Full Dual-Layer Neural PBR Material Studio Controller
 * Connects Generators + ReactionDiffusionTank + 15-dim MorphTasteNN
 * + 3D Sphere/Torus + Snapshots + Single-File .ZIP PBR Pack Exporter (2K + Godot .tres + Blender .py).
 */
(function () {
  'use strict';

  const { GRID, ReactionDiffusionTank } = window.MorphLabRD;
  const { GENERATOR_TYPES, BLEND_MODES } = window.MorphLabGen;
  const { extractSeamlessPhotoPBR, extractPaletteFromImage } = window.MorphLabPhoto;
  const { MorphTasteNN } = window.MorphLabNN;
  const { strToUtf8, buildZipBlob, buildGodotTres, buildBlenderPy } = window.MorphLabZip;

  const SNAP_KEY = 'morphlab_snapshots_v2';
  const NN_KEY = 'morphlab_taste_nn_v2';
  const DETAIL_TYPES = ['none', 'fbm', 'voronoi', 'marble', 'panels', 'bricks', 'hex', 'rd'];

  const STUDIO_MATERIALS = {
    coral:    { genome: [0.52,0.56,0.65,0.55,0.50,0.52,0.28,0.72,0.65,0.60, 0.05,0.20,0.10,0.25,0.55], base:'rd',      detail:'fbm',     blend:'overlay',  mix:0.24, scale:0.55, colors:['#0c192c','#0ea5e9','#bae6fd'], metal:0.0,  rough:0.05, glow:0.0,  invert:false },
    basalt:   { genome: [0.40,0.50,0.65,0.55,0.50,0.60,0.10,0.18,0.75,0.85, 0.25,0.20,0.68,0.45,0.65], base:'voronoi', detail:'fbm',     blend:'carve',    mix:0.42, scale:0.62, colors:['#0e1116','#2d3748','#718096'], metal:0.0,  rough:0.14, glow:0.0,  invert:false },
    hull:     { genome: [0.35,0.50,0.70,0.50,0.50,0.06,0.50,0.45,0.72,0.75, 0.90,0.20,0.15,0.42,0.70], base:'panels',  detail:'fbm',     blend:'overlay',  mix:0.38, scale:0.70, colors:['#2a1810','#6b4226','#94a3b8'], metal:0.75, rough:-0.18,glow:0.0,  invert:false },
    bark:     { genome: [0.45,0.52,0.68,0.52,0.50,0.08,0.12,0.42,0.70,0.82, 0.68,0.40,0.30,0.48,0.60], base:'marble',  detail:'voronoi', blend:'multiply', mix:0.46, scale:0.58, colors:['#1c130d','#4a3222','#8d6b4f'], metal:0.0,  rough:0.20, glow:0.0,  invert:false },
    obsidian: { genome: [0.36,0.48,0.72,0.50,0.55,0.12,0.10,0.75,0.75,0.75, 0.05,0.40,0.85,0.35,0.50], base:'rd',      detail:'voronoi', blend:'warp',     mix:0.32, scale:0.48, colors:['#0a0b10','#2b2418','#f5c542'], metal:0.84, rough:-0.40,glow:0.14, invert:false },
    lava:     { genome: [0.62,0.50,0.70,0.58,0.65,0.04,0.12,0.90,0.80,0.78, 0.25,0.90,0.15,0.45,0.55], base:'voronoi', detail:'rd',      blend:'overlay',  mix:0.45, scale:0.52, colors:['#181214','#c2290a','#ffb703'], metal:0.0,  rough:0.16, glow:0.88, invert:true  },
    cyber:    { genome: [0.24,0.46,0.74,0.46,0.88,0.54,0.35,0.85,0.80,0.72, 0.65,0.92,0.48,0.40,0.55], base:'panels',  detail:'rd',      blend:'add',      mix:0.42, scale:0.55, colors:['#090d1a','#4f46e5','#22d3ee'], metal:0.65, rough:-0.32,glow:0.75, invert:false },
    chrome:   { genome: [0.40,0.42,0.76,0.42,0.22,0.58,0.10,0.15,0.65,0.58, 0.50,0.20,0.85,0.35,0.45], base:'marble',  detail:'fbm',     blend:'warp',     mix:0.35, scale:0.45, colors:['#1e293b','#64748b','#f1f5f9'], metal:0.95, rough:-0.48,glow:0.0,  invert:false },
    brick:    { genome: [0.40,0.50,0.65,0.55,0.50,0.04,0.10,0.65,0.75,0.82, 0.78,0.18,0.65,0.32,0.55], base:'bricks',  detail:'fbm',     blend:'carve',    mix:0.32, scale:0.55, colors:['#2a221f','#9a3412','#d97757'], metal:0.0,  rough:0.18, glow:0.0,  invert:false },
    hex:      { genome: [0.35,0.50,0.70,0.50,0.50,0.55,0.20,0.55,0.75,0.78, 0.92,0.18,0.15,0.25,0.50], base:'hex',     detail:'fbm',     blend:'overlay',  mix:0.25, scale:0.50, colors:['#090b10','#1e293b','#38bdf8'], metal:0.82, rough:-0.35,glow:0.35, invert:false }
  };

  const tank = new ReactionDiffusionTank();
  const nn = new MorphTasteNN();

  let currentGenome = Float32Array.from(STUDIO_MATERIALS.coral.genome);
  let viewMode = 'lit';
  let brushMode = 'paint'; // 'paint' | 'erase' | 'smooth' | 'text'
  let paintTarget = 'height'; // 'height' | 'albedo' | 'roughness' | 'metallic' | 'emission'
  let brushStrength = 0.65;
  let brushHardness = 0.50;
  let brushColorHex = '#f59e0b';
  let brushValue = 0.15;
  let stampShape = 'round'; // 'round' | 'rivet' | 'scratch' | 'splatter'
  let symmetryMode = 'none';
  let brushSize = 6;
  let simSpeed = 6;
  let paused = false;
  let painting = false;
  let erasing = false;
  let snapshots = [];
  const undoStack = []; // up to 15 sculpt/RD undo snapshots

  let lightX = 0.55;
  let lightY = -0.45;
  let spin3D = 0;

  const off = document.createElement('canvas');
  off.width = GRID; off.height = GRID;
  const offCtx = off.getContext('2d');
  const imgData = offCtx.createImageData(GRID, GRID);

  const RES_3D = 220;
  const off3D = document.createElement('canvas');
  off3D.width = RES_3D; off3D.height = RES_3D;
  const ctx3D = off3D.getContext('2d');
  const data3D = ctx3D.createImageData(RES_3D, RES_3D);

  // DOM
  const mainCanvas = document.getElementById('rd-canvas');
  const mainCtx = mainCanvas.getContext('2d');
  const elTile = document.getElementById('chk-tile');
  const elSpin = document.getElementById('chk-spin');
  const elLight = document.getElementById('sel-light');
  const elChannel = document.getElementById('sel-channel');
  const elWrapChannel = document.getElementById('wrap-channel');
  const elWrapLight = document.getElementById('wrap-light');
  const elWrapTile = document.getElementById('wrap-tile');
  const elWrapSpin = document.getElementById('wrap-spin');
  const elTextStampBar = document.getElementById('text-stamp-bar');
  const elPbrBrushBar = document.getElementById('pbr-brush-bar');
  const elWrapBrushColor = document.getElementById('wrap-brush-color');
  const elWrapBrushVal = document.getElementById('wrap-brush-val');
  const elColBrush = document.getElementById('col-brush');
  const elLblBrushVal = document.getElementById('lbl-brush-val');
  const slBrushVal = document.getElementById('sl-brush-val');
  const pBrushVal = document.getElementById('p-brush-val');
  const slBrushStr = document.getElementById('sl-brush-str');
  const pBrushStr = document.getElementById('p-brush-str');
  const slBrushHard = document.getElementById('sl-brush-hard');
  const pBrushHard = document.getElementById('p-brush-hard');
  const btnClearPaint = document.getElementById('btn-clear-paint');
  const elBrushCursor = document.getElementById('brush-cursor');
  const elStampText = document.getElementById('input-stamp-text');
  const elTextMode = document.getElementById('sel-text-mode');
  const elTextSize = document.getElementById('sl-text-size');
  const elSnapBlend = document.getElementById('sel-snap-blend');
  const slSnapMix = document.getElementById('sl-snap-mix');
  const pSnapMix = document.getElementById('p-snap-mix');
  const elInvert = document.getElementById('chk-invert');
  const elMatch = document.getElementById('match-badge');
  const elModeHint = document.getElementById('mode-hint');
  const elNNStatus = document.getElementById('nn-status');
  const elRes = document.getElementById('sel-res');
  const elEngine = document.getElementById('sel-engine');
  const elTile3D = document.getElementById('sel-tile3d');
  const elSnapStrip = document.getElementById('snap-strip');
  const elSnapCount = document.getElementById('snap-count');
  const elToast = document.getElementById('toast');
  const inputPhoto = document.getElementById('input-photo');
  const inputStencil = document.getElementById('input-stencil');
  const inputRecipe = document.getElementById('input-recipe');
  const breedModal = document.getElementById('breed-modal');
  const breedGridEl = document.getElementById('breed-grid');

  const selBase = document.getElementById('sel-base');
  const selDetail = document.getElementById('sel-detail');
  const selBlend = document.getElementById('sel-blend');
  const slMix = document.getElementById('sl-mix');
  const slScale = document.getElementById('sl-scale');
  const pMix = document.getElementById('p-mix');

  const colDark = document.getElementById('col-dark');
  const colMid = document.getElementById('col-mid');
  const colHi = document.getElementById('col-hi');
  const elRampPreview = document.getElementById('ramp-preview');

  const pFeed = document.getElementById('p-feed');
  const pKill = document.getElementById('p-kill');
  const pAniso = document.getElementById('p-aniso');
  const pBump = document.getElementById('p-bump');
  const pGrain = document.getElementById('p-grain');
  const pMetal = document.getElementById('p-metal');
  const pRough = document.getElementById('p-rough');
  const elPbrCheck = document.getElementById('pbr-check');
  const pGlow = document.getElementById('p-glow');
  const pWet = document.getElementById('p-wet');
  const pDirt = document.getElementById('p-dirt');
  const pWear = document.getElementById('p-wear');
  const pTerrace = document.getElementById('p-terrace');
  const pHContrast = document.getElementById('p-hcontrast');
  const pBlur = document.getElementById('p-blur');
  const pScale = document.getElementById('p-scale');
  const pSpeed = document.getElementById('p-speed');
  const pBrush = document.getElementById('p-brush');

  const slFeed = document.getElementById('sl-feed');
  const slKill = document.getElementById('sl-kill');
  const slAniso = document.getElementById('sl-aniso');
  const slBump = document.getElementById('sl-bump');
  const slGrain = document.getElementById('sl-grain');
  const slMetal = document.getElementById('sl-metal');
  const slRough = document.getElementById('sl-rough');
  const slGlow = document.getElementById('sl-glow');
  const slWet = document.getElementById('sl-wet');
  const slDirt = document.getElementById('sl-dirt');
  const slWear = document.getElementById('sl-wear');
  const slTerrace = document.getElementById('sl-terrace');
  const slHContrast = document.getElementById('sl-hcontrast');
  const slBlur = document.getElementById('sl-blur');
  const slSpeed = document.getElementById('sl-speed');
  const slBrush = document.getElementById('sl-brush');

  let toastTimer = null;
  function showToast(msg) {
    elToast.textContent = msg;
    elToast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elToast.classList.remove('show'), 2600);
  }

  function decodeLayersFromGenome(g) {
    const baseIdx = Math.min(GENERATOR_TYPES.length - 1, Math.floor(g[10] * GENERATOR_TYPES.length));
    const detIdx = Math.min(DETAIL_TYPES.length - 1, Math.floor(g[11] * DETAIL_TYPES.length));
    const blendIdx = Math.min(BLEND_MODES.length - 1, Math.floor(g[12] * BLEND_MODES.length));
    return {
      baseType: GENERATOR_TYPES[baseIdx],
      detailType: DETAIL_TYPES[detIdx],
      blendMode: BLEND_MODES[blendIdx],
      detailMix: g[13],
      detailScale: g[14],
      baseScale: 0.25 + g[14] * 0.65
    };
  }

  function syncUIFromState() {
    slFeed.value = Math.round(currentGenome[0] * 100);
    slKill.value = Math.round(currentGenome[1] * 100);
    slAniso.value = Math.round(currentGenome[4] * 100);
    slBump.value = Math.round(currentGenome[9] * 100);

    selBase.value = tank.baseType;
    selDetail.value = tank.detailType;
    selBlend.value = tank.blendMode;
    slMix.value = Math.round(tank.detailMix * 100);
    slScale.value = Math.round(tank.detailScale * 100);
    pMix.textContent = `${Math.round(tank.detailMix * 100)}%`;

    slMetal.value = Math.round(tank.metallic * 100);
    if (slGrain) slGrain.value = Math.round(tank.microGrain * 100);
    slRough.value = Math.round(tank.roughnessOffset * 100);
    slGlow.value = Math.round(tank.emission * 100);
    slWet.value = Math.round(tank.wetness * 100);
    slDirt.value = Math.round(tank.cavityDirt * 100);
    slWear.value = Math.round(tank.edgeWear * 100);
    slTerrace.value = tank.postTerrace;
    slHContrast.value = Math.round(tank.postContrast * 100);
    slBlur.value = tank.postBlur;
    elInvert.checked = tank.invertHeight;

    const p = tank.params;
    pFeed.textContent = p.feed.toFixed(4);
    pKill.textContent = p.kill.toFixed(4);
    pAniso.textContent = p.aniso.toFixed(2);
    pBump.textContent = p.bumpStrength.toFixed(1);
    if (pGrain) pGrain.textContent = `${Math.round(tank.microGrain * 100)}%`;
    pMetal.textContent = `${Math.round(tank.metallic * 100)}%`;
    pRough.textContent = `${tank.roughnessOffset >= 0 ? '+' : ''}${Math.round(tank.roughnessOffset * 100)}%`;
    if (elPbrCheck) {
      const st = tank.getRoughnessStats();
      elPbrCheck.textContent = `Finish: ${st.label} · Roughness ${st.min.toFixed(2)}–${st.max.toFixed(2)}`;
    }
    pGlow.textContent = `${Math.round(tank.emission * 100)}%`;
    pWet.textContent = `${Math.round(tank.wetness * 100)}%`;
    pDirt.textContent = `${Math.round(tank.cavityDirt * 100)}%`;
    pWear.textContent = `${Math.round(tank.edgeWear * 100)}%`;
    pTerrace.textContent = tank.postTerrace >= 2 ? `${tank.postTerrace} steps` : 'Off';
    pHContrast.textContent = tank.postContrast.toFixed(2);
    pBlur.textContent = `${tank.postBlur}`;
    if (pScale) pScale.textContent = `${Math.round(tank.detailScale * 100)}%`;
    pSpeed.textContent = `${simSpeed}x`;
    if (pBrush) pBrush.textContent = `${brushSize} px`;

    const hex = tank.getActiveHexColors();
    colDark.value = hex.dark;
    colMid.value = hex.mid;
    colHi.value = hex.hi;
    if (elRampPreview) {
      elRampPreview.style.background = `linear-gradient(90deg, ${hex.dark}, ${hex.mid}, ${hex.hi})`;
    }
  }

  function applyGenome(genome, reseed = true, clearCustomColors = true, applyLayersFromGenome = true) {
    currentGenome = Float32Array.from(genome);
    if (reseed) tank.clearSculpt();
    tank.setGenome(currentGenome, reseed, clearCustomColors);
    if (applyLayersFromGenome) {
      const lCfg = decodeLayersFromGenome(currentGenome);
      lCfg.procSeed = Math.floor(Math.random() * 9999);
      tank.setLayerConfig(lCfg);
    }
    if (reseed) tank.step(240);
    else tank.updateComposite();
    syncUIFromState();
    elMatch.textContent = nn.ratings.length
      ? `AI Match: ${Math.round(nn.predict(currentGenome) * 100)}%`
      : 'AI Match: Exploring';
  }

  function applyStudioMaterial(key) {
    const m = STUDIO_MATERIALS[key];
    if (!m) return;
    tank.metallic = m.metal;
    tank.roughnessOffset = m.rough;
    tank.emission = m.glow;
    tank.invertHeight = m.invert;
    tank.setCustomHexColors(m.colors[0], m.colors[1], m.colors[2]);
    tank.setLayerConfig({
      baseType: m.base,
      detailType: m.detail,
      blendMode: m.blend,
      detailMix: m.mix,
      detailScale: m.scale,
      baseScale: m.scale,
      procSeed: Math.floor(Math.random() * 9999)
    });
    applyGenome(m.genome, true, false, false);
  }

  function updateNNStats() {
    const likes = nn.ratings.filter(r => r.y === 1).length;
    const skips = nn.ratings.length - likes;
    elNNStatus.textContent = nn.ratings.length
      ? `Joint NN trained on ${nn.ratings.length} ratings (${likes} 👍 · ${skips} 👎) — learning generators, blends & colors.`
      : 'Click 👍 or 👎 to evolve new generator combos, blend modes, and palettes toward your taste.';
  }

  function persistNN() {
    try { localStorage.setItem(NN_KEY, JSON.stringify(nn.toJSON())); } catch (e) {}
  }

  function loadPersistedNN() {
    try {
      const raw = localStorage.getItem(NN_KEY);
      if (raw) nn.loadJSON(JSON.parse(raw));
    } catch (e) {}
    updateNNStats();
  }

  function pushUndo() {
    undoStack.push({
      sculpt: new Float32Array(tank.sculptOffset),
      u: new Float32Array(tank.u),
      v: new Float32Array(tank.v),
      paintRGBA: new Float32Array(tank.paintRGBA),
      paintRough: new Float32Array(tank.paintRough),
      paintRoughA: new Float32Array(tank.paintRoughA),
      paintMetal: new Float32Array(tank.paintMetal),
      paintMetalA: new Float32Array(tank.paintMetalA),
      paintEmit: new Float32Array(tank.paintEmit),
      hasPaint: tank.hasPaint
    });
    if (undoStack.length > 15) undoStack.shift();
  }

  function performUndo() {
    const prev = undoStack.pop();
    if (!prev) {
      showToast('Nothing to undo');
      return;
    }
    tank.sculptOffset.set(prev.sculpt);
    tank.u.set(prev.u);
    tank.v.set(prev.v);
    if (prev.paintRGBA) {
      tank.paintRGBA.set(prev.paintRGBA);
      tank.paintRough.set(prev.paintRough);
      tank.paintRoughA.set(prev.paintRoughA);
      tank.paintMetal.set(prev.paintMetal);
      tank.paintMetalA.set(prev.paintMetalA);
      tank.paintEmit.set(prev.paintEmit);
      tank.hasPaint = prev.hasPaint;
    }
    tank.updateComposite();
    showToast('↩ Undid last brush stroke');
  }

  async function renderMapPngBytes(mode, res) {
    // True native high-res procedural evaluation (up to 1024x1024 native, then crisp 2K if 2048 selected)
    const bakeSize = Math.min(1024, res);
    const bakeCanvas = document.createElement('canvas');
    bakeCanvas.width = bakeSize; bakeCanvas.height = bakeSize;
    const bakeCtx = bakeCanvas.getContext('2d');
    const hrData = bakeCtx.createImageData(bakeSize, bakeSize);
    tank.renderHighResMap(hrData, bakeSize, mode);
    bakeCtx.putImageData(hrData, 0, 0);

    let outCanvas = bakeCanvas;
    if (res > bakeSize) {
      outCanvas = document.createElement('canvas');
      outCanvas.width = res; outCanvas.height = res;
      const oCtx = outCanvas.getContext('2d');
      oCtx.imageSmoothingEnabled = true;
      oCtx.imageSmoothingQuality = 'high';
      oCtx.drawImage(bakeCanvas, 0, 0, res, res);
    }

    const blob = await new Promise(resolve => outCanvas.toBlob(resolve, 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  }

  function exportSinglePng(mode, filename) {
    const res = Number(elRes.value) || 1024;
    tank.renderToImageData(imgData, mode);
    offCtx.putImageData(imgData, 0, 0);
    const exp = document.createElement('canvas');
    exp.width = res; exp.height = res;
    const eCtx = exp.getContext('2d');
    eCtx.imageSmoothingEnabled = true;
    eCtx.imageSmoothingQuality = 'high';
    eCtx.drawImage(off, 0, 0, res, res);
    const a = document.createElement('a');
    a.href = exp.toDataURL('image/png');
    a.download = `morphlab-${filename}-${res}px.png`;
    a.click();
  }

  // Snapshot Gallery
  function loadSnapshots() {
    try {
      const raw = localStorage.getItem(SNAP_KEY);
      if (raw) snapshots = JSON.parse(raw);
    } catch (e) {}
    renderSnapshots();
  }

  function saveSnapshots() {
    try { localStorage.setItem(SNAP_KEY, JSON.stringify(snapshots)); } catch (e) {}
  }

  function renderSnapshots() {
    elSnapCount.textContent = `(${snapshots.length})`;
    if (elSnapBlend) {
      const prevVal = elSnapBlend.value;
      elSnapBlend.innerHTML = '<option value="">None (Off)</option>' +
        snapshots.map((s, idx) => `<option value="${idx}">Snapshot #${idx + 1} (${s.layers?.baseType || 'mat'})</option>`).join('');
      if (prevVal !== '' && Number(prevVal) < snapshots.length) {
        elSnapBlend.value = prevVal;
      } else {
        elSnapBlend.value = '';
        tank.setMaterialBlendOverlay(null);
      }
    }
    if (!snapshots.length) {
      elSnapStrip.innerHTML = '<span class="snap-empty">Click "📸 Save Snap" to bookmark materials (save 4 to bake a 2×2 Atlas!).</span>';
      return;
    }
    elSnapStrip.innerHTML = snapshots.map((s, idx) => `
      <div class="snap-thumb" data-snap="${idx}" title="Click to restore material">
        <img src="${s.thumb}" alt="Snapshot" />
        <button class="snap-del" data-del-snap="${idx}" title="Remove">✕</button>
      </div>
    `).join('');

    elSnapStrip.querySelectorAll('[data-snap]').forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.target.dataset.delSnap !== undefined) return;
        const s = snapshots[Number(el.dataset.snap)];
        if (!s) return;
        tank.metallic = s.metallic;
        tank.roughnessOffset = s.roughnessOffset;
        tank.emission = s.emission;
        tank.invertHeight = s.invertHeight;
        tank.setCustomHexColors(s.colors.dark, s.colors.mid, s.colors.hi);
        tank.setLayerConfig(s.layers);
        applyGenome(s.genome, true, false, false);
        showToast('Restored saved material snapshot!');
      });
    });

    elSnapStrip.querySelectorAll('[data-del-snap]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        snapshots.splice(Number(btn.dataset.delSnap), 1);
        saveSnapshots();
        renderSnapshots();
      });
    });
  }

  let lastPaintPt = null;
  let lastAnchorPt = null;

  function parseHexRgb(hex) {
    const h = hex.replace('#', '');
    return [
      parseInt(h.slice(0, 2), 16) || 0,
      parseInt(h.slice(2, 4), 16) || 0,
      parseInt(h.slice(4, 6), 16) || 0
    ];
  }

  function updateBrushCursor(e) {
    if (!elBrushCursor) return;
    const is3D = (viewMode === 'sphere' || viewMode === 'torus' || viewMode === 'cube');
    if (is3D || brushMode === 'text') {
      elBrushCursor.style.display = 'none';
      return;
    }
    const rect = mainCanvas.getBoundingClientRect();
    const tileDiv = (elTile.checked || viewMode === 'quad') ? 2 : 1;
    const diam = Math.max(8, (brushSize * 2 / GRID) * (rect.width / tileDiv));
    elBrushCursor.style.display = 'block';
    elBrushCursor.style.left = `${e.clientX}px`;
    elBrushCursor.style.top = `${e.clientY}px`;
    elBrushCursor.style.width = `${diam}px`;
    elBrushCursor.style.height = `${diam}px`;
    if (brushMode === 'erase') {
      elBrushCursor.style.borderColor = '#fb7185';
    } else if (paintTarget === 'albedo' || paintTarget === 'emission') {
      elBrushCursor.style.borderColor = brushColorHex;
    } else if (paintTarget === 'roughness') {
      elBrushCursor.style.borderColor = '#38bdf8';
    } else if (paintTarget === 'metallic') {
      elBrushCursor.style.borderColor = '#fbbf24';
    } else {
      elBrushCursor.style.borderColor = '#818cf8';
    }
  }

  mainCanvas.addEventListener('pointermove', updateBrushCursor);
  mainCanvas.addEventListener('pointerleave', () => {
    if (elBrushCursor) elBrushCursor.style.display = 'none';
  });

  // Pointer interaction: smooth interpolated brush strokes in 2D, studio light drag in 3D
  function handlePointer(e, isStart = false) {
    const rect = mainCanvas.getBoundingClientRect();
    let nx = (e.clientX - rect.left) / rect.width;
    let ny = (e.clientY - rect.top) / rect.height;

    if (viewMode === 'sphere' || viewMode === 'torus' || viewMode === 'cube') {
      lightX = (nx - 0.5) * 2.4;
      lightY = (ny - 0.5) * 2.4;
      return;
    }

    if (elTile.checked || viewMode === 'quad') {
      nx = (nx * 2) % 1;
      ny = (ny * 2) % 1;
    }

    if (brushMode === 'text') {
      if (!isStart) return;
      const txt = (elStampText ? elStampText.value.trim() : '') || 'MORPH';
      const fontSize = elTextSize ? Number(elTextSize.value) || 26 : 26;
      const isEngrave = elTextMode ? elTextMode.value === 'engrave' : true;
      const tc = document.createElement('canvas');
      tc.width = GRID; tc.height = GRID;
      const tCtx = tc.getContext('2d');
      tCtx.fillStyle = '#ffffff';
      tCtx.font = `900 ${fontSize}px system-ui, -apple-system, sans-serif`;
      tCtx.textAlign = 'center';
      tCtx.textBaseline = 'middle';
      const cx = nx * GRID;
      const cy = ny * GRID;
      // Draw with 3x3 toroidal wrap so text near edges stays 100% seamless
      for (let oy = -GRID; oy <= GRID; oy += GRID) {
        for (let ox = -GRID; ox <= GRID; ox += GRID) {
          tCtx.fillText(txt, cx + ox, cy + oy);
        }
      }
      const px = tCtx.getImageData(0, 0, GRID, GRID).data;
      const alphaMask = new Float32Array(GRID * GRID);
      for (let i = 0; i < GRID * GRID; i++) {
        alphaMask[i] = px[i * 4 + 3] / 255;
      }
      tank.stampTextMask(alphaMask, isEngrave, 0.65);
      showToast(`🔤 ${isEngrave ? 'Engraved' : 'Embossed'} "${txt}" (Ctrl+Z to undo)`);
      return;
    }

    const applyBrushAt = (bx, by) => {
      if (brushMode === 'smooth' && !erasing) {
        tank.smoothSculpt(bx, by, Math.max(4, brushSize + 2), symmetryMode);
      } else {
        tank.paintPBR(bx, by, {
          target: paintTarget,
          radius: brushSize,
          erase: erasing,
          symmetry: symmetryMode,
          stampShape,
          strength: brushStrength,
          hardness: brushHardness,
          color: parseHexRgb(brushColorHex),
          value: brushValue
        });
      }
    };

    const drawSegment = (x0, y0, x1, y1) => {
      const dist = Math.hypot(x1 - x0, y1 - y0) * GRID;
      const steps = Math.max(1, Math.min(80, Math.ceil(dist / 1.5)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        applyBrushAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
      }
    };

    if (isStart && e.shiftKey && lastAnchorPt) {
      // Shift+Click draws a crisp straight line from the previous stroke point!
      drawSegment(lastAnchorPt.x, lastAnchorPt.y, nx, ny);
    } else if (isStart || !lastPaintPt || stampShape === 'rivet') {
      // Rivet stamps crisp single bolts cleanly without smearing into a bar
      if (isStart || stampShape !== 'rivet') applyBrushAt(nx, ny);
    } else {
      drawSegment(lastPaintPt.x, lastPaintPt.y, nx, ny);
    }
    lastPaintPt = { x: nx, y: ny };
    lastAnchorPt = { x: nx, y: ny };
  }

  mainCanvas.addEventListener('contextmenu', e => e.preventDefault());
  mainCanvas.addEventListener('pointerdown', (e) => {
    painting = true;
    erasing = (e.button === 2) || (brushMode === 'erase');
    if (viewMode !== 'sphere' && viewMode !== 'torus' && viewMode !== 'cube') pushUndo();
    lastPaintPt = null;
    handlePointer(e, true);
  });
  window.addEventListener('pointermove', (e) => { if (painting) handlePointer(e, false); });
  window.addEventListener('pointerup', () => { painting = false; lastPaintPt = null; });

  // Dual-layer controls
  selBase.addEventListener('change', () => {
    tank.setLayerConfig({ baseType: selBase.value });
    currentGenome[10] = (GENERATOR_TYPES.indexOf(selBase.value) + 0.5) / GENERATOR_TYPES.length;
  });
  selDetail.addEventListener('change', () => {
    tank.setLayerConfig({ detailType: selDetail.value });
    currentGenome[11] = (DETAIL_TYPES.indexOf(selDetail.value) + 0.5) / DETAIL_TYPES.length;
  });
  selBlend.addEventListener('change', () => {
    tank.setLayerConfig({ blendMode: selBlend.value });
    currentGenome[12] = (BLEND_MODES.indexOf(selBlend.value) + 0.5) / BLEND_MODES.length;
  });
  slMix.addEventListener('input', () => {
    const v = Number(slMix.value) / 100;
    currentGenome[13] = v;
    tank.setLayerConfig({ detailMix: v });
    pMix.textContent = `${slMix.value}%`;
  });
  slScale.addEventListener('input', () => {
    const v = Number(slScale.value) / 100;
    currentGenome[14] = v;
    tank.setLayerConfig({ detailScale: v, baseScale: 0.25 + v * 0.65 });
    if (pScale) pScale.textContent = `${slScale.value}%`;
  });
  document.getElementById('btn-new-seed').addEventListener('click', () => {
    tank.setLayerConfig({ procSeed: Math.floor(Math.random() * 99999) });
    tank.seedPattern('organic');
    tank.step(40);
  });

  // View pills & Brush Mode & Symmetry & Presets
  function updateModeHint() {
    const is3D = (viewMode === 'sphere' || viewMode === 'torus' || viewMode === 'cube');
    if (elWrapChannel) elWrapChannel.classList.toggle('dimmed', is3D);
    if (elWrapTile) elWrapTile.classList.toggle('dimmed', is3D);
    if (elWrapLight) elWrapLight.classList.toggle('dimmed', !is3D);
    if (elWrapSpin) elWrapSpin.classList.toggle('dimmed', !is3D);
    if (elTextStampBar) elTextStampBar.classList.toggle('open', brushMode === 'text' && !is3D);
    if (elPbrBrushBar) elPbrBrushBar.classList.toggle('open', brushMode !== 'text' && !is3D);

    const targetNames = { height: 'Height', albedo: 'Color', roughness: 'Roughness', metallic: 'Metallic', emission: 'Glow' };
    const tName = targetNames[paintTarget] || 'Height';

    if (is3D) {
      elModeHint.textContent = '3D Mode: Drag across shape to move studio light';
    } else if (brushMode === 'text') {
      elModeHint.textContent = 'Text Stamp Mode: Click anywhere on canvas to Emboss / Engrave text';
    } else if (viewMode === 'quad') {
      elModeHint.textContent = `Quad Inspector · Painting ${tName} (Shift+Click = straight line · [ / ] = size)`;
    } else if (brushMode === 'erase') {
      elModeHint.textContent = `Erase ${tName}: Drag to erase/carve · Shift+Click straight line · [ / ] size`;
    } else if (brushMode === 'smooth') {
      elModeHint.textContent = 'Smooth Mode: Drag to soften sculpted ridges & edges';
    } else {
      elModeHint.textContent = `Paint ${tName}: Left-drag Paint · Right-drag Erase · Shift+Click Line · [ / ] Size`;
    }
  }

  function syncBrushBarUI() {
    if (elWrapBrushColor) elWrapBrushColor.classList.toggle('hidden', paintTarget !== 'albedo' && paintTarget !== 'emission');
    if (elWrapBrushVal) elWrapBrushVal.classList.toggle('hidden', paintTarget !== 'roughness' && paintTarget !== 'metallic');
    if (elLblBrushVal) elLblBrushVal.textContent = paintTarget === 'metallic' ? 'Metal' : 'Rough';
    if (slBrushVal) slBrushVal.value = Math.round(brushValue * 100);
    if (pBrushVal) pBrushVal.textContent = paintTarget === 'metallic' ? `${Math.round(brushValue * 100)}%` : brushValue.toFixed(2);
    if (pBrushStr) pBrushStr.textContent = `${Math.round(brushStrength * 100)}%`;
    if (pBrushHard) pBrushHard.textContent = `${Math.round(brushHardness * 100)}%`;
    updateModeHint();
  }

  document.querySelectorAll('#ptarget-pills .ptarget-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#ptarget-pills .ptarget-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      paintTarget = btn.dataset.ptarget;
      if (paintTarget === 'roughness') brushValue = 0.15;
      else if (paintTarget === 'metallic') brushValue = 0.95;
      syncBrushBarUI();
    });
  });

  if (elColBrush) elColBrush.addEventListener('input', () => { brushColorHex = elColBrush.value; });
  if (slBrushVal) slBrushVal.addEventListener('input', () => { brushValue = Number(slBrushVal.value) / 100; syncBrushBarUI(); });
  if (slBrushStr) slBrushStr.addEventListener('input', () => { brushStrength = Number(slBrushStr.value) / 100; syncBrushBarUI(); });
  if (slBrushHard) slBrushHard.addEventListener('input', () => { brushHardness = Number(slBrushHard.value) / 100; syncBrushBarUI(); });
  if (btnClearPaint) {
    btnClearPaint.addEventListener('click', () => {
      pushUndo();
      tank.clearPaintLayer();
      showToast('Cleared painted Color / Roughness / Metallic / Glow layer');
    });
  }

  // Height-Masked Snapshot Blender (fills valleys/cracks with a saved Snapshot)
  function applySnapshotBlend() {
    if (!elSnapBlend || !slSnapMix) return;
    const idxStr = elSnapBlend.value;
    const mix = Number(slSnapMix.value) / 100;
    if (pSnapMix) pSnapMix.textContent = `${Math.round(mix * 100)}%`;
    if (idxStr === '' || mix <= 0.01) {
      tank.setMaterialBlendOverlay(null);
      return;
    }
    const snap = snapshots[Number(idxStr)];
    if (!snap) {
      tank.setMaterialBlendOverlay(null);
      return;
    }
    const tmp = new ReactionDiffusionTank();
    tmp.metallic = snap.metallic;
    tmp.roughnessOffset = snap.roughnessOffset;
    tmp.emission = snap.emission;
    tmp.invertHeight = snap.invertHeight;
    tmp.setCustomHexColors(snap.colors.dark, snap.colors.mid, snap.colors.hi);
    tmp.setGenome(Float32Array.from(snap.genome), true, false);
    tmp.setLayerConfig(snap.layers);
    if (snap.layers.baseType === 'rd' || snap.layers.detailType === 'rd') tmp.step(55);
    tank.setMaterialBlendOverlay({
      height: Float32Array.from(tmp.composite),
      colors: tmp.getActiveColors(),
      mix
    });
  }
  if (elSnapBlend) elSnapBlend.addEventListener('change', applySnapshotBlend);
  if (slSnapMix) slSnapMix.addEventListener('input', applySnapshotBlend);

  document.getElementById('btn-undo').addEventListener('click', performUndo);
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      performUndo();
    } else if (e.key === '[') {
      brushSize = Math.max(2, brushSize - 2);
      syncUIFromState();
    } else if (e.key === ']') {
      brushSize = Math.min(28, brushSize + 2);
      syncUIFromState();
    }
  });

  elLight.addEventListener('change', () => {
    tank.lightEnv = elLight.value;
    if (viewMode !== 'sphere' && viewMode !== 'torus' && viewMode !== 'cube') {
      viewMode = 'sphere';
      document.querySelectorAll('#view-pills .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === 'sphere'));
      updateModeHint();
    }
  });

  // Save / Load .morphlab.json Material Recipe (incl. trained Taste NN!)
  document.getElementById('btn-save-recipe').addEventListener('click', () => {
    const recipe = {
      version: 2,
      genome: Array.from(currentGenome),
      colors: tank.getActiveHexColors(),
      metallic: tank.metallic,
      roughnessOffset: tank.roughnessOffset,
      emission: tank.emission,
      wetness: tank.wetness,
      cavityDirt: tank.cavityDirt,
      edgeWear: tank.edgeWear,
      invertHeight: tank.invertHeight,
      lightEnv: tank.lightEnv,
      layers: {
        baseType: tank.baseType === 'photo' ? 'rd' : tank.baseType,
        detailType: tank.detailType,
        blendMode: tank.blendMode,
        detailMix: tank.detailMix,
        detailScale: tank.detailScale,
        baseScale: tank.baseScale,
        procSeed: tank.procSeed
      },
      tasteNN: nn.toJSON()
    };
    const blob = new Blob([JSON.stringify(recipe, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `material-${Date.now()}.morphlab.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('💾 Saved .morphlab.json material recipe + AI taste!');
  });

  inputRecipe.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const r = JSON.parse(await file.text());
      if (r.tasteNN) { nn.loadJSON(r.tasteNN); persistNN(); updateNNStats(); }
      tank.metallic = r.metallic ?? 0.15;
      tank.roughnessOffset = r.roughnessOffset ?? 0;
      tank.emission = r.emission ?? 0;
      tank.wetness = r.wetness ?? 0;
      tank.cavityDirt = r.cavityDirt ?? 0;
      tank.edgeWear = r.edgeWear ?? 0;
      tank.invertHeight = !!r.invertHeight;
      if (r.lightEnv) { tank.lightEnv = r.lightEnv; elLight.value = r.lightEnv; }
      if (r.colors) tank.setCustomHexColors(r.colors.dark, r.colors.mid, r.colors.hi);
      if (r.layers) tank.setLayerConfig(r.layers);
      if (r.genome) applyGenome(r.genome, true, false, false);
      showToast(`📂 Loaded recipe "${file.name}"!`);
    } catch (err) {
      showToast('Invalid .morphlab.json recipe file');
    }
    inputRecipe.value = '';
  });

  document.querySelectorAll('[data-bmode]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-bmode]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      brushMode = btn.dataset.bmode;
      updateModeHint();
    });
  });

  document.querySelectorAll('#view-pills .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#view-pills .seg-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const m = btn.dataset.mode;
      viewMode = (m === 'lit') ? (elChannel ? elChannel.value : 'lit') : m;
      updateModeHint();
    });
  });

  if (elChannel) {
    elChannel.addEventListener('change', () => {
      viewMode = elChannel.value;
      document.querySelectorAll('#view-pills .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === 'lit'));
      updateModeHint();
    });
  }

  // Stamp Brush cycle button on left rail (Round -> Rivet -> Scratch -> Splatter)
  const stampOrder = ['round', 'rivet', 'scratch', 'splatter'];
  const stampMeta = {
    round:    { ico: '●',  lbl: 'Round' },
    rivet:    { ico: '🔩', lbl: 'Rivet' },
    scratch:  { ico: '⚡', lbl: 'Scratch' },
    splatter: { ico: '💨', lbl: 'Splatter' }
  };
  const btnStampCycle = document.getElementById('btn-stamp-cycle');
  const elStampIco = document.getElementById('stamp-ico');
  const elStampLbl = document.getElementById('stamp-lbl');
  if (btnStampCycle) {
    btnStampCycle.addEventListener('click', () => {
      const nextIdx = (stampOrder.indexOf(stampShape) + 1) % stampOrder.length;
      stampShape = stampOrder[nextIdx];
      elStampIco.textContent = stampMeta[stampShape].ico;
      elStampLbl.textContent = stampMeta[stampShape].lbl;
      btnStampCycle.classList.toggle('active', stampShape !== 'round');
      showToast(`Brush Stamp: ${stampMeta[stampShape].lbl}`);
    });
  }

  // Steal 3-Stop Color Palette from any Reference Photo
  const inputPalettePhoto = document.getElementById('input-palette-photo');
  if (inputPalettePhoto) {
    inputPalettePhoto.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const pal = extractPaletteFromImage(img);
        tank.setCustomHexColors(pal.dark, pal.mid, pal.hi);
        syncUIFromState();
        showToast(`🎨 Extracted color palette from "${file.name}"!`);
        URL.revokeObjectURL(url);
      };
      img.src = url;
      inputPalettePhoto.value = '';
    });
  }

  // Symmetry cycle button on left rail (Off -> Mirror -> Kaleido)
  const symOrder = ['none', 'mirror', 'kaleido'];
  const symNames = { none: 'Sym Off', mirror: 'Mirror', kaleido: 'Kaleido' };
  const btnSymCycle = document.getElementById('btn-sym-cycle');
  const elSymLabel = document.getElementById('sym-label');
  if (btnSymCycle) {
    btnSymCycle.addEventListener('click', () => {
      const nextIdx = (symOrder.indexOf(symmetryMode) + 1) % symOrder.length;
      symmetryMode = symOrder[nextIdx];
      elSymLabel.textContent = symNames[symmetryMode];
      btnSymCycle.classList.toggle('active', symmetryMode !== 'none');
      showToast(`Brush Symmetry: ${symNames[symmetryMode]}`);
    });
  }

  document.querySelectorAll('[data-mat]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-mat]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      applyStudioMaterial(btn.dataset.mat);
    });
  });

  // Inspector Tabs
  document.querySelectorAll('#inspector-tabs .tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#inspector-tabs .tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      const panel = document.getElementById(`tab-${btn.dataset.tab}`);
      if (panel) panel.classList.add('active');
    });
  });

  // Color pickers
  [colDark, colMid, colHi].forEach(inp => {
    inp.addEventListener('input', () => {
      tank.setCustomHexColors(colDark.value, colMid.value, colHi.value);
      if (elRampPreview) {
        elRampPreview.style.background = `linear-gradient(90deg, ${colDark.value}, ${colMid.value}, ${colHi.value})`;
      }
    });
  });
  document.getElementById('btn-rand-color').addEventListener('click', () => {
    currentGenome[5] = Math.random();
    currentGenome[6] = Math.random();
    currentGenome[7] = 0.35 + Math.random() * 0.6;
    tank.setGenome(currentGenome, false, true);
    syncUIFromState();
  });

  // Chemistry & PBR sliders
  const bindGenomeSlider = (el, gIdx) => {
    el.addEventListener('input', () => {
      currentGenome[gIdx] = Number(el.value) / 100;
      tank.setGenome(currentGenome, false, false);
      syncUIFromState();
    });
  };
  bindGenomeSlider(slFeed, 0);
  bindGenomeSlider(slKill, 1);
  bindGenomeSlider(slAniso, 4);
  bindGenomeSlider(slBump, 9);

  if (slGrain) slGrain.addEventListener('input', () => { tank.microGrain = Number(slGrain.value) / 100; syncUIFromState(); });
  slMetal.addEventListener('input', () => { tank.metallic = Number(slMetal.value) / 100; syncUIFromState(); });
  slRough.addEventListener('input', () => { tank.roughnessOffset = Number(slRough.value) / 100; syncUIFromState(); });
  slGlow.addEventListener('input', () => { tank.emission = Number(slGlow.value) / 100; syncUIFromState(); });
  slWet.addEventListener('input', () => { tank.wetness = Number(slWet.value) / 100; syncUIFromState(); });
  slDirt.addEventListener('input', () => { tank.cavityDirt = Number(slDirt.value) / 100; syncUIFromState(); });
  slWear.addEventListener('input', () => { tank.edgeWear = Number(slWear.value) / 100; syncUIFromState(); });
  slTerrace.addEventListener('input', () => { tank.postTerrace = Number(slTerrace.value); tank.updateComposite(); syncUIFromState(); });
  slHContrast.addEventListener('input', () => { tank.postContrast = Number(slHContrast.value) / 100; tank.updateComposite(); syncUIFromState(); });
  slBlur.addEventListener('input', () => { tank.postBlur = Number(slBlur.value); tank.updateComposite(); syncUIFromState(); });
  document.getElementById('btn-rotate90').addEventListener('click', () => {
    tank.postRotate = (tank.postRotate + 1) % 4;
    tank.updateComposite();
    showToast(`Rotated ${tank.postRotate * 90}°`);
  });

  // Record 4s Animated WebM Video Loop
  const btnRecWebm = document.getElementById('btn-rec-webm');
  let activeRecorder = null;
  btnRecWebm.addEventListener('click', () => {
    if (activeRecorder && activeRecorder.state === 'recording') return;
    if (!mainCanvas.captureStream || typeof MediaRecorder === 'undefined') {
      showToast('WebM recording not supported in this browser');
      return;
    }
    const stream = mainCanvas.captureStream(30);
    const chunks = [];
    activeRecorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    activeRecorder.ondataavailable = (ev) => { if (ev.data.size > 0) chunks.push(ev.data); };
    activeRecorder.onstop = () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `morphlab-loop-${Date.now()}.webm`;
      a.click();
      URL.revokeObjectURL(url);
      btnRecWebm.disabled = false;
      btnRecWebm.textContent = '🎥 Record .WebM';
      showToast('🎥 Downloaded 4s animated .WebM video!');
    };
    activeRecorder.start();
    btnRecWebm.disabled = true;
    btnRecWebm.textContent = '● Recording (4s)...';
    setTimeout(() => { if (activeRecorder && activeRecorder.state === 'recording') activeRecorder.stop(); }, 4000);
  });

  // 4x4 Animated Flipbook Sprite Sheet (1024x1024 PNG = 16 frames of 256x256)
  document.getElementById('btn-flipbook').addEventListener('click', () => {
    const sheet = document.createElement('canvas');
    sheet.width = 1024; sheet.height = 1024;
    const sCtx = sheet.getContext('2d');
    sCtx.imageSmoothingEnabled = true;
    const mode = (viewMode === 'sphere' || viewMode === 'torus' || viewMode === 'cube' || viewMode === 'quad') ? 'lit' : viewMode;
    for (let f = 0; f < 16; f++) {
      if (f > 0) tank.step(10);
      tank.renderToImageData(imgData, mode);
      offCtx.putImageData(imgData, 0, 0);
      const col = f % 4, row = Math.floor(f / 4);
      sCtx.drawImage(off, col * 256, row * 256, 256, 256);
    }
    const a = document.createElement('a');
    a.href = sheet.toDataURL('image/png');
    a.download = `morphlab-flipbook-4x4-${Date.now()}.png`;
    a.click();
    showToast('🎞 Exported 1024×1024 4×4 Flipbook Sprite Sheet PNG!');
  });
  elInvert.addEventListener('change', () => { tank.invertHeight = elInvert.checked; });
  slSpeed.addEventListener('input', () => { simSpeed = Number(slSpeed.value); syncUIFromState(); });
  slBrush.addEventListener('input', () => { brushSize = Number(slBrush.value); syncUIFromState(); });
  elTile3D.addEventListener('change', () => { tank.tileRepeat = Number(elTile3D.value); });
  elEngine.addEventListener('change', () => {
    tank.normalFormat = elEngine.value === 'unreal' ? 'directx' : 'opengl';
    showToast(elEngine.value === 'unreal' ? 'Engine: Unreal (DirectX Y- Normals + ORM)' : elEngine.value === 'unity' ? 'Engine: Unity (OpenGL Y+ + Metallic-Smoothness)' : 'Engine: Blender / Godot (OpenGL Y+)');
  });

  // Photo -> Seamless PBR Material Converter
  inputPhoto.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const { rgb, height } = extractSeamlessPhotoPBR(img, GRID);
      tank.setPhotoSource(rgb, height);
      tank.setLayerConfig({ baseType: 'photo', detailMix: 0.18 });
      syncUIFromState();
      showToast(`📷 Converted "${file.name}" into seamless PBR maps! Try 2×2 Tile or 3D Sphere!`);
      URL.revokeObjectURL(url);
    };
    img.src = url;
    inputPhoto.value = '';
  });

  // Image Stencil
  inputStencil.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const tmp = document.createElement('canvas');
      tmp.width = GRID; tmp.height = GRID;
      const tCtx = tmp.getContext('2d');
      const sc = Math.min((GRID * 0.78) / img.width, (GRID * 0.78) / img.height);
      const dw = img.width * sc, dh = img.height * sc;
      tCtx.drawImage(img, (GRID - dw) / 2, (GRID - dh) / 2, dw, dh);
      const px = tCtx.getImageData(0, 0, GRID, GRID).data;
      const mask = new Float32Array(GRID * GRID);
      for (let i = 0; i < GRID * GRID; i++) {
        const a = px[i * 4 + 3] / 255;
        const lum = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) / 255;
        mask[i] = a < 0.95 ? a : (1 - lum > 0.25 ? 1 - lum : lum);
      }
      tank.seedFromMask(mask);
      tank.step(30);
      showToast(`Seeded reaction from "${file.name}"!`);
      URL.revokeObjectURL(url);
    };
    img.src = url;
    inputStencil.value = '';
  });

  // Joint Neural Evolution (auto-persisted!)
  document.getElementById('btn-like').addEventListener('click', () => {
    nn.rate(currentGenome, true);
    persistNN();
    updateNNStats();
    applyGenome(nn.proposeNext(currentGenome).genome, true, true, true);
    showToast('👍 Joint NN learned & saved! Evolving next material...');
  });
  document.getElementById('btn-dislike').addEventListener('click', () => {
    nn.rate(currentGenome, false);
    persistNN();
    updateNNStats();
    applyGenome(nn.proposeNext(currentGenome).genome, true, true, true);
    showToast('👎 Steering away from that style');
  });
  document.getElementById('btn-mutate').addEventListener('click', () => {
    applyGenome(nn.proposeNext(currentGenome).genome, true, true, true);
  });
  document.getElementById('btn-reset-nn').addEventListener('click', () => {
    nn.reset();
    persistNN();
    updateNNStats();
    showToast('Reset neural taste profile');
  });

  // Transport & Snapshot
  document.getElementById('btn-step50').addEventListener('click', () => tank.step(50));
  document.getElementById('btn-reseed').addEventListener('click', () => { tank.clearSculpt(); tank.seedPattern('organic'); tank.step(200); });
  document.getElementById('btn-pause').addEventListener('click', () => {
    paused = !paused;
    const ico = document.getElementById('pause-ico');
    const lbl = document.getElementById('pause-lbl');
    if (ico) ico.textContent = paused ? '▶' : '⏸';
    if (lbl) lbl.textContent = paused ? 'Play' : 'Pause';
  });

  document.getElementById('btn-snapshot').addEventListener('click', () => {
    tank.renderToImageData(imgData, 'lit');
    offCtx.putImageData(imgData, 0, 0);
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = 64; thumbCanvas.height = 64;
    thumbCanvas.getContext('2d').drawImage(off, 0, 0, 64, 64);

    snapshots.unshift({
      thumb: thumbCanvas.toDataURL('image/jpeg', 0.75),
      genome: Array.from(currentGenome),
      colors: tank.getActiveHexColors(),
      metallic: tank.metallic,
      roughnessOffset: tank.roughnessOffset,
      emission: tank.emission,
      invertHeight: tank.invertHeight,
      layers: {
        baseType: tank.baseType,
        detailType: tank.detailType,
        blendMode: tank.blendMode,
        detailMix: tank.detailMix,
        detailScale: tank.detailScale,
        baseScale: tank.baseScale,
        procSeed: tank.procSeed
      }
    });
    if (snapshots.length > 16) snapshots.pop();
    saveSnapshots();
    renderSnapshots();
    showToast('📸 Saved material snapshot!');
  });

  // 6-Tile Neural Breeding Grid
  let breedCandidates = [];
  const breedSelected = new Set();

  function renderBreedingGrid(parents = []) {
    breedSelected.clear();
    breedCandidates = nn.proposeBreedingGrid(parents, 6);
    breedGridEl.innerHTML = '';

    const tempTank = new ReactionDiffusionTank();
    const tempImg = offCtx.createImageData(GRID, GRID);

    breedCandidates.forEach((cand, idx) => {
      const tile = document.createElement('div');
      tile.className = 'breed-tile';
      const c = document.createElement('canvas');
      c.width = GRID; c.height = GRID;
      const cCtx = c.getContext('2d');

      const lCfg = decodeLayersFromGenome(cand.genome);
      lCfg.procSeed = 100 + idx * 331;
      tempTank.setGenome(cand.genome, true, true);
      tempTank.setLayerConfig(lCfg);
      if (lCfg.baseType === 'rd' || lCfg.detailType === 'rd') tempTank.step(55);
      tempTank.renderToImageData(tempImg, 'lit');
      cCtx.putImageData(tempImg, 0, 0);

      const bar = document.createElement('div');
      bar.className = 'breed-tile-bar';
      bar.innerHTML = `<span>${lCfg.baseType}+${lCfg.detailType} · ${Math.round(cand.match * 100)}%</span><button class="btn btn-xs" data-use="${idx}">Load</button>`;

      tile.appendChild(c);
      tile.appendChild(bar);
      tile.addEventListener('click', (e) => {
        if (e.target.dataset.use !== undefined) {
          applyGenome(cand.genome, true, true, true);
          breedModal.classList.remove('open');
          showToast('Loaded bred material into studio!');
          return;
        }
        if (breedSelected.has(idx)) {
          breedSelected.delete(idx);
          tile.classList.remove('selected');
        } else {
          breedSelected.add(idx);
          tile.classList.add('selected');
        }
      });
      breedGridEl.appendChild(tile);
    });
  }

  document.getElementById('btn-open-breed').addEventListener('click', () => {
    breedModal.classList.add('open');
    renderBreedingGrid([]);
  });
  document.getElementById('btn-close-breed').addEventListener('click', () => breedModal.classList.remove('open'));
  document.getElementById('btn-breed-fresh').addEventListener('click', () => renderBreedingGrid([]));
  document.getElementById('btn-breed-next').addEventListener('click', () => {
    if (!breedSelected.size) {
      showToast('Click 1 or 2 tiles first to select favorites!');
      return;
    }
    const parents = [];
    breedCandidates.forEach((cand, idx) => {
      const liked = breedSelected.has(idx);
      nn.rate(cand.genome, liked);
      if (liked) parents.push(cand.genome);
    });
    persistNN();
    updateNNStats();
    renderBreedingGrid(parents);
    showToast(`🧬 Crossbred ${parents.length} favorite${parents.length > 1 ? 's' : ''} & trained Neural Net!`);
  });

  // 2x2 Trim-Sheet / Atlas Baker (.ZIP)
  document.getElementById('btn-bake-atlas').addEventListener('click', async () => {
    if (snapshots.length < 2) {
      showToast('Save at least 2 material snapshots first (up to 4 for a full 2×2 Atlas)!');
      return;
    }
    const btn = document.getElementById('btn-bake-atlas');
    btn.disabled = true;
    btn.textContent = 'Baking Atlas...';
    try {
      const res = Math.min(1024, Number(elRes.value) || 1024);
      const half = res / 2;
      const modes = ['albedo', 'normal', 'roughness', 'orm'];
      const atlasCanvases = {};
      modes.forEach(m => {
        const cv = document.createElement('canvas');
        cv.width = res; cv.height = res;
        atlasCanvases[m] = cv;
      });

      const tempTank = new ReactionDiffusionTank();
      tempTank.normalFormat = tank.normalFormat;
      const tempImg = offCtx.createImageData(GRID, GRID);
      const quadCoords = [[0, 0], [half, 0], [0, half], [half, half]];

      for (let q = 0; q < 4; q++) {
        const snap = snapshots[q % snapshots.length];
        tempTank.metallic = snap.metallic;
        tempTank.roughnessOffset = snap.roughnessOffset;
        tempTank.emission = snap.emission;
        tempTank.invertHeight = snap.invertHeight;
        tempTank.setCustomHexColors(snap.colors.dark, snap.colors.mid, snap.colors.hi);
        tempTank.setGenome(Float32Array.from(snap.genome), true, false);
        tempTank.setLayerConfig(snap.layers);
        if (snap.layers.baseType === 'rd' || snap.layers.detailType === 'rd') tempTank.step(60);

        const [qx, qy] = quadCoords[q];
        for (const m of modes) {
          tempTank.renderToImageData(tempImg, m);
          offCtx.putImageData(tempImg, 0, 0);
          const ctx = atlasCanvases[m].getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(off, qx, qy, half, half);
        }
      }

      const files = [];
      for (const m of modes) {
        const blob = await new Promise(r => atlasCanvases[m].toBlob(r, 'image/png'));
        files.push({ name: `atlas_${m}.png`, data: new Uint8Array(await blob.arrayBuffer()) });
      }
      const zipBlob = buildZipBlob(files);
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `morphlab-2x2-atlas-${res}px.zip`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`🧩 Baked 2×2 Material Atlas (${res}px .ZIP)!`);
    } finally {
      btn.disabled = false;
      btn.textContent = '🧩 Bake 2×2 Atlas .ZIP';
    }
  });

  // Single-File .ZIP PBR Pack Export (Engine-aware!)
  const btnZip = document.getElementById('btn-export-zip');
  btnZip.addEventListener('click', async () => {
    const res = Number(elRes.value) || 1024;
    const engine = elEngine.value;
    btnZip.disabled = true;
    btnZip.textContent = `Packing ${res}px ZIP...`;
    try {
      const maps = ['albedo', 'normal', 'roughness', 'metallic', 'height', 'ao', 'orm'];
      if (tank.emission > 0.01 || tank.hasPaint) maps.push('emission');
      const files = [];
      for (const m of maps) {
        files.push({ name: `${m}.png`, data: await renderMapPngBytes(m, res) });
      }
      if (engine === 'unity') {
        files.push({ name: 'metallic_smoothness_unity.png', data: await renderMapPngBytes('unity_ms', res) });
      }
      files.push({ name: 'material.tres', data: strToUtf8(buildGodotTres(tank.metallic, tank.emission, tank.tileRepeat)) });
      files.push({ name: 'setup_blender.py', data: strToUtf8(buildBlenderPy(tank.metallic, tank.emission, tank.tileRepeat)) });

      const zipBlob = buildZipBlob(files);
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `morphlab-${engine}-${res}px.zip`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`📦 Downloaded ${engine} PBR Pack (${res}px .ZIP)!`);
    } finally {
      btnZip.disabled = false;
      btnZip.textContent = '📦 Export PBR .ZIP';
    }
  });

  // Wire secondary Export ZIP button inside Export tab
  const btnZip2 = document.getElementById('btn-export-zip-2');
  if (btnZip2) btnZip2.addEventListener('click', () => btnZip.click());

  // Neural Batch Generator: 5 cohesive variations in 1 .ZIP (var_1/..var_5/)
  const btnBatch5 = document.getElementById('btn-batch-5');
  if (btnBatch5) {
    btnBatch5.addEventListener('click', async () => {
      btnBatch5.disabled = true;
      btnBatch5.textContent = '🧬 Baking 5 Variations...';
      try {
        const res = 512;
        const cands = nn.proposeBreedingGrid([currentGenome], 5);
        const tempTank = new ReactionDiffusionTank();
        tempTank.normalFormat = tank.normalFormat;
        tempTank.microGrain = tank.microGrain;
        tempTank.metallic = tank.metallic;
        tempTank.roughnessOffset = tank.roughnessOffset;
        tempTank.emission = tank.emission;
        tempTank.wetness = tank.wetness;
        tempTank.cavityDirt = tank.cavityDirt;
        tempTank.edgeWear = tank.edgeWear;

        const bakeCv = document.createElement('canvas');
        bakeCv.width = res; bakeCv.height = res;
        const bakeCtx = bakeCv.getContext('2d');
        const hrData = bakeCtx.createImageData(res, res);

        const maps = ['albedo', 'normal', 'roughness', 'metallic', 'orm'];
        const files = [];

        for (let i = 0; i < cands.length; i++) {
          const g = cands[i].genome;
          const lCfg = decodeLayersFromGenome(g);
          lCfg.procSeed = Math.floor(Math.random() * 99999);
          tempTank.setGenome(g, true, true);
          tempTank.setLayerConfig(lCfg);
          if (lCfg.baseType === 'rd' || lCfg.detailType === 'rd') tempTank.step(60);

          for (const m of maps) {
            tempTank.renderHighResMap(hrData, res, m);
            bakeCtx.putImageData(hrData, 0, 0);
            const blob = await new Promise(r => bakeCv.toBlob(r, 'image/png'));
            files.push({
              name: `var_${i + 1}/${m}.png`,
              data: new Uint8Array(await blob.arrayBuffer())
            });
          }
        }

        const zipBlob = buildZipBlob(files);
        const url = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `morphlab-batch-5-variations-${res}px.zip`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('🧬 Downloaded 5 Neural Material Variations (.ZIP)!');
      } finally {
        btnBatch5.disabled = false;
        btnBatch5.textContent = '🧬 Batch Generate 5 Variations (.ZIP)';
      }
    });
  }

  document.getElementById('btn-blender-py').addEventListener('click', () => {
    const py = buildBlenderPy(tank.metallic, tank.emission, tank.tileRepeat);
    navigator.clipboard?.writeText(py).then(
      () => showToast('⚡ Copied Blender Python script (with UV Mapping + Metallic + AO)!'),
      () => showToast('Could not access clipboard')
    );
  });

  function loop() {
    if (!paused && (tank.baseType === 'rd' || tank.detailType === 'rd')) {
      tank.step(simSpeed);
    }

    mainCtx.clearRect(0, 0, mainCanvas.width, mainCanvas.height);
    mainCtx.imageSmoothingEnabled = true;

    if (viewMode === 'sphere' || viewMode === 'torus' || viewMode === 'cube') {
      if (!paused && elSpin.checked) spin3D = (spin3D + 0.0018) % 1;
      tank.render3DPreview(data3D, RES_3D, viewMode, lightX, lightY, spin3D);
      ctx3D.putImageData(data3D, 0, 0);
      mainCtx.drawImage(off3D, 0, 0, mainCanvas.width, mainCanvas.height);
    } else if (viewMode === 'quad') {
      // 2x2 Quad PBR Channel Inspector: Albedo | Normal | Roughness | Height
      const half = mainCanvas.width / 2;
      const quads = [
        { mode: 'albedo',    x: 0,    y: 0,    label: 'ALBEDO' },
        { mode: 'normal',    x: half, y: 0,    label: 'NORMAL' },
        { mode: 'roughness', x: 0,    y: half, label: 'ROUGHNESS' },
        { mode: 'height',    x: half, y: half, label: 'HEIGHT' }
      ];
      for (const q of quads) {
        tank.renderToImageData(imgData, q.mode);
        offCtx.putImageData(imgData, 0, 0);
        mainCtx.drawImage(off, q.x, q.y, half, half);
      }
      // Crisp divider crosshair + subtle corner labels
      mainCtx.strokeStyle = 'rgba(255,255,255,0.22)';
      mainCtx.lineWidth = 1;
      mainCtx.beginPath();
      mainCtx.moveTo(half, 0); mainCtx.lineTo(half, mainCanvas.height);
      mainCtx.moveTo(0, half); mainCtx.lineTo(mainCanvas.width, half);
      mainCtx.stroke();

      mainCtx.font = '700 10px ui-monospace, monospace';
      for (const q of quads) {
        mainCtx.fillStyle = 'rgba(11,12,15,0.75)';
        mainCtx.fillRect(q.x + 6, q.y + 6, 70, 16);
        mainCtx.fillStyle = '#f59e0b';
        mainCtx.fillText(q.label, q.x + 11, q.y + 17);
      }
    } else {
      tank.renderToImageData(imgData, viewMode);
      offCtx.putImageData(imgData, 0, 0);
      if (elTile.checked) {
        const half = mainCanvas.width / 2;
        mainCtx.drawImage(off, 0, 0, half, half);
        mainCtx.drawImage(off, half, 0, half, half);
        mainCtx.drawImage(off, 0, half, half, half);
        mainCtx.drawImage(off, half, half, half, half);
      } else {
        mainCtx.drawImage(off, 0, 0, mainCanvas.width, mainCanvas.height);
      }
    }

    requestAnimationFrame(loop);
  }

  loadPersistedNN();
  loadSnapshots();
  applyStudioMaterial('coral');
  syncBrushBarUI();
  requestAnimationFrame(loop);
})();
