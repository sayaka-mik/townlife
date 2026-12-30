import * as THREE from 'three';

function createSeededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finalizeTexture(canvas, repeatX, repeatY, isColor = true) {
  const tex = new THREE.CanvasTexture(canvas);
  if (isColor && 'colorSpace' in tex && THREE.SRGBColorSpace) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  tex.userData = { shared: true };
  return tex;
}

let _cachedBundle = null;

/**
 * Shared procedural CanvasTextures generated once at startup (<1MB VRAM, zero external images).
 */
export function getProceduralTextures() {
  if (_cachedBundle) return _cachedBundle;

  // 1. Terrain Surface Grain + Bump
  const terrainPair = (() => {
    const size = 256;
    const diff = document.createElement('canvas');
    const bump = document.createElement('canvas');
    diff.width = diff.height = size;
    bump.width = bump.height = size;
    const ctx = diff.getContext('2d');
    const bctx = bump.getContext('2d');
    const rand = createSeededRng(11011);

    ctx.fillStyle = '#efefef';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 1050; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const w = 2 + rand() * 8;
      const h = 2 + rand() * 6;
      const bright = rand() > 0.48;
      ctx.fillStyle = bright ? 'rgba(255,252,240,0.16)' : 'rgba(62,68,52,0.11)';
      ctx.fillRect(x, y, w, h);
      bctx.fillStyle = bright ? '#9a9a9a' : '#656565';
      bctx.fillRect(x, y, w, h);
    }
    return {
      map: finalizeTexture(diff, 12, 12, true),
      bumpMap: finalizeTexture(bump, 12, 12, false),
    };
  })();

  // 2. Weathered Stone
  const stonePair = (() => {
    const size = 128;
    const diff = document.createElement('canvas');
    const bump = document.createElement('canvas');
    diff.width = diff.height = size;
    bump.width = bump.height = size;
    const ctx = diff.getContext('2d');
    const bctx = bump.getContext('2d');
    const rand = createSeededRng(22023);

    ctx.fillStyle = '#ececec';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 480; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const w = 2 + rand() * 9;
      const h = 2 + rand() * 7;
      const bright = rand() > 0.52;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.16)' : 'rgba(42,46,52,0.16)';
      ctx.fillRect(x, y, w, h);
      bctx.fillStyle = bright ? '#a4a4a4' : '#585858';
      bctx.fillRect(x, y, w, h);
    }
    return {
      map: finalizeTexture(diff, 2, 2, true),
      bumpMap: finalizeTexture(bump, 2, 2, false),
    };
  })();

  // 3. Timber / Wood Plank Grain
  const woodPair = (() => {
    const size = 128;
    const diff = document.createElement('canvas');
    const bump = document.createElement('canvas');
    diff.width = diff.height = size;
    bump.width = bump.height = size;
    const ctx = diff.getContext('2d');
    const bctx = bump.getContext('2d');
    const rand = createSeededRng(33037);

    ctx.fillStyle = '#efefef';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 48; i++) {
      const y = rand() * size;
      const h = 1 + rand() * 3.5;
      const dark = rand() > 0.45;
      ctx.fillStyle = dark ? 'rgba(52,36,22,0.15)' : 'rgba(255,244,224,0.12)';
      ctx.fillRect(0, y, size, h);
      bctx.fillStyle = dark ? '#626262' : '#969696';
      bctx.fillRect(0, y, size, h);
    }
    return {
      map: finalizeTexture(diff, 2, 2, true),
      bumpMap: finalizeTexture(bump, 2, 2, false),
    };
  })();

  // 4. Water Surface Ripple
  const waterPair = (() => {
    const size = 128;
    const diff = document.createElement('canvas');
    const bump = document.createElement('canvas');
    diff.width = diff.height = size;
    bump.width = bump.height = size;
    const ctx = diff.getContext('2d');
    const bctx = bump.getContext('2d');
    const rand = createSeededRng(44051);

    ctx.fillStyle = '#e8f5fa';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 180; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const w = 8 + rand() * 20;
      const h = 1.5 + rand() * 3;
      const bright = rand() > 0.45;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.22)' : 'rgba(24,62,84,0.16)';
      ctx.fillRect(x, y, w, h);
      bctx.fillStyle = bright ? '#aaaaaa' : '#585858';
      bctx.fillRect(x, y, w, h);
    }
    return {
      map: finalizeTexture(diff, 10, 10, true),
      bumpMap: finalizeTexture(bump, 10, 10, false),
    };
  })();

  // 5. Furrowed Tilled Soil Texture (for 2.5u farmland tiles)
  const soilPair = (() => {
    const size = 128;
    const diff = document.createElement('canvas');
    const bump = document.createElement('canvas');
    diff.width = diff.height = size;
    bump.width = bump.height = size;
    const ctx = diff.getContext('2d');
    const bctx = bump.getContext('2d');
    const rand = createSeededRng(55061);

    ctx.fillStyle = '#75533a';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    // 4 neat horizontal furrows per tile
    for (let row = 0; row < 4; row++) {
      const y = row * 32;
      ctx.fillStyle = '#583b27';
      ctx.fillRect(0, y, size, 10);
      ctx.fillStyle = '#8b6548';
      ctx.fillRect(0, y + 10, size, 16);
      bctx.fillStyle = '#424242';
      bctx.fillRect(0, y, size, 10);
      bctx.fillStyle = '#b4b4b4';
      bctx.fillRect(0, y + 10, size, 16);
    }
    for (let i = 0; i < 300; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,232,200,0.08)' : 'rgba(32,18,10,0.14)';
      ctx.fillRect(rand() * size, rand() * size, 3, 3);
    }
    return {
      map: finalizeTexture(diff, 1, 1, true),
      bumpMap: finalizeTexture(bump, 1, 1, false),
    };
  })();

  // 6. Cobblestone Path Texture (for 2.5u stone_path tiles)
  const cobblePair = (() => {
    const size = 128;
    const diff = document.createElement('canvas');
    const bump = document.createElement('canvas');
    diff.width = diff.height = size;
    bump.width = bump.height = size;
    const ctx = diff.getContext('2d');
    const bctx = bump.getContext('2d');
    const rand = createSeededRng(66073);

    ctx.fillStyle = '#797f79';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#4a4a4a';
    bctx.fillRect(0, 0, size, size);

    const stones = [
      [8, 8, 50, 34], [64, 8, 56, 34],
      [8, 48, 36, 32], [50, 48, 44, 32], [100, 48, 20, 32],
      [8, 86, 56, 34], [70, 86, 50, 34],
    ];
    for (const [x, y, w, h] of stones) {
      const shade = 188 + Math.floor(rand() * 34);
      ctx.fillStyle = `rgb(${shade}, ${shade - 2}, ${shade - 6})`;
      ctx.fillRect(x, y, w, h);
      bctx.fillStyle = '#b8b8b8';
      bctx.fillRect(x, y, w, h);
    }
    return {
      map: finalizeTexture(diff, 1, 1, true),
      bumpMap: finalizeTexture(bump, 1, 1, false),
    };
  })();

  _cachedBundle = {
    terrain: terrainPair,
    stone: stonePair,
    wood: woodPair,
    water: waterPair,
    soil: soilPair,
    cobble: cobblePair,
    updateWaterScroll(dt) {
      const dx = dt * 0.032;
      const dz = dt * 0.022;
      waterPair.map.offset.x = (waterPair.map.offset.x + dx) % 1;
      waterPair.map.offset.y = (waterPair.map.offset.y + dz) % 1;
      waterPair.bumpMap.offset.x = (waterPair.bumpMap.offset.x - dx * 0.65 + 1) % 1;
      waterPair.bumpMap.offset.y = (waterPair.bumpMap.offset.y + dz * 0.8) % 1;
    },
  };
  return _cachedBundle;
}
