import * as THREE from 'three';

const MAX_ACTIVE_DROPS = 64;

function paintGeometry(geom, colorHex) {
  const nonIdx = geom.index ? geom.toNonIndexed() : geom;
  const count = nonIdx.attributes.position.count;
  const c = new THREE.Color(colorHex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  nonIdx.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (nonIdx !== geom) geom.dispose();
  return nonIdx;
}

function mergeColoredParts(parts) {
  const positions = [];
  const normals = [];
  const colors = [];
  for (const g of parts) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const col = g.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
      colors.push(col.getX(i), col.getY(i), col.getZ(i));
    }
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return merged;
}

function buildDropGeometries() {
  // 1. Wheat sheaf bundle (tied golden grain ears + twine)
  const wheatParts = [];
  for (const [ox, rz] of [
    [-0.08, 0.22],
    [0.08, -0.22],
    [0, 0.04],
  ]) {
    const stalk = new THREE.BoxGeometry(0.05, 0.42, 0.05);
    stalk.rotateZ(rz);
    stalk.translate(ox, 0, 0);
    wheatParts.push(paintGeometry(stalk, 0xd4ad3d));

    const ear = new THREE.DodecahedronGeometry(0.095, 0);
    ear.scale(0.85, 1.85, 0.85);
    ear.rotateZ(rz * 1.15);
    ear.translate(ox * 1.55, 0.22, 0);
    wheatParts.push(paintGeometry(ear, 0xf8d45c));
  }
  const band = new THREE.CylinderGeometry(0.14, 0.14, 0.06, 6);
  band.translate(0, -0.02, 0);
  wheatParts.push(paintGeometry(band, 0x7d4f2a));
  const wheat = mergeColoredParts(wheatParts);

  // 2. Mini ribbed pumpkin + green stem
  const pkParts = [];
  const pkBody = new THREE.DodecahedronGeometry(0.24, 0);
  pkBody.scale(1.18, 0.86, 1.12);
  pkParts.push(paintGeometry(pkBody, 0xf27d1c));
  const pkRib = new THREE.DodecahedronGeometry(0.22, 0);
  pkRib.scale(1.24, 0.82, 0.88);
  pkRib.rotateY(Math.PI / 4);
  pkParts.push(paintGeometry(pkRib, 0xe86c14));
  const pkStem = new THREE.CylinderGeometry(0.035, 0.055, 0.15, 5);
  pkStem.rotateZ(0.2);
  pkStem.translate(0.02, 0.21, 0);
  pkParts.push(paintGeometry(pkStem, 0x4b752c));
  const pumpkin = mergeColoredParts(pkParts);

  // 3. Glossy red apple + stem + tiny leaf
  const apParts = [];
  const apBody = new THREE.IcosahedronGeometry(0.2, 0);
  apBody.scale(1.04, 0.96, 1.04);
  apParts.push(paintGeometry(apBody, 0xe83b3b));
  const apStem = new THREE.CylinderGeometry(0.022, 0.028, 0.12, 4);
  apStem.translate(0, 0.2, 0);
  apParts.push(paintGeometry(apStem, 0x6b4728));
  const apLeaf = new THREE.BoxGeometry(0.11, 0.025, 0.06);
  apLeaf.rotateZ(0.42);
  apLeaf.translate(0.06, 0.21, 0);
  apParts.push(paintGeometry(apLeaf, 0x5ec24f));
  const apple = mergeColoredParts(apParts);

  // 4. Faceted stone chunk
  const stBody = new THREE.DodecahedronGeometry(0.21, 0);
  stBody.scale(1.12, 0.85, 0.96);
  const stone = mergeColoredParts([paintGeometry(stBody, 0x9aa4ad)]);

  // 5. Iron ore chunk (dark rock + warm bronze/copper facet)
  const irParts = [];
  const irRock = new THREE.DodecahedronGeometry(0.2, 0);
  irRock.scale(1.08, 0.88, 1.0);
  irParts.push(paintGeometry(irRock, 0x635b57));
  const irNugget = new THREE.OctahedronGeometry(0.14, 0);
  irNugget.translate(0.11, 0.08, 0.08);
  irParts.push(paintGeometry(irNugget, 0xd89359));
  const irNugget2 = new THREE.OctahedronGeometry(0.1, 0);
  irNugget2.translate(-0.1, -0.04, 0.1);
  irParts.push(paintGeometry(irNugget2, 0xc77d42));
  const iron_ore = mergeColoredParts(irParts);

  // 6. Glowing crystal shard cluster
  const crParts = [];
  const crMain = new THREE.OctahedronGeometry(0.18, 0);
  crMain.scale(0.68, 1.55, 0.68);
  crParts.push(paintGeometry(crMain, 0x6cf0ff));
  const crSide = new THREE.OctahedronGeometry(0.12, 0);
  crSide.scale(0.65, 1.35, 0.65);
  crSide.rotateZ(-0.48);
  crSide.translate(0.12, -0.04, 0.02);
  crParts.push(paintGeometry(crSide, 0xa8f8ff));
  const crystal = mergeColoredParts(crParts);

  // 7. River fish (blue-silver body + forked tail)
  const buildFish = (bodyHex, finHex) => {
    const parts = [];
    const body = new THREE.OctahedronGeometry(0.2, 0);
    body.scale(0.55, 0.82, 1.65);
    parts.push(paintGeometry(body, bodyHex));
    const tail = new THREE.BoxGeometry(0.06, 0.24, 0.2);
    tail.rotateX(Math.PI * 0.25);
    tail.translate(0, 0, -0.32);
    parts.push(paintGeometry(tail, finHex));
    const dorsal = new THREE.BoxGeometry(0.05, 0.12, 0.18);
    dorsal.rotateX(-0.35);
    dorsal.translate(0, 0.15, -0.04);
    parts.push(paintGeometry(dorsal, finHex));
    return mergeColoredParts(parts);
  };
  const river_fish = buildFish(0x5da9d6, 0xbfe7ff);
  const silver_trout = buildFish(0xe0f2ff, 0xffd966);

  // 8. Cut timber wood log (bark body + cream end rings)
  const woodParts = [];
  const logBody = new THREE.CylinderGeometry(0.14, 0.15, 0.56, 7);
  logBody.rotateZ(Math.PI / 2);
  woodParts.push(paintGeometry(logBody, 0x825532));
  const endL = new THREE.CylinderGeometry(0.125, 0.125, 0.04, 7);
  endL.rotateZ(Math.PI / 2);
  endL.translate(-0.275, 0, 0);
  woodParts.push(paintGeometry(endL, 0xe8c799));
  const endR = new THREE.CylinderGeometry(0.132, 0.132, 0.04, 7);
  endR.rotateZ(Math.PI / 2);
  endR.translate(0.275, 0, 0);
  woodParts.push(paintGeometry(endR, 0xe8c799));
  const wood = mergeColoredParts(woodParts);

  // 9. Default gold nugget
  const defaultGeom = mergeColoredParts([paintGeometry(new THREE.OctahedronGeometry(0.19, 0), 0xffd54f)]);

  return {
    wheat,
    pumpkin,
    apple,
    stone,
    iron_ore,
    crystal,
    river_fish,
    silver_trout,
    wood,
    default: defaultGeom,
  };
}

/**
 * 3D Low-Poly Harvest Drop & Magnetic Absorption VFX.
 * Spawns tactile item chunks that arc out and smoothly magnet into `targetPos`
 * (player by default, or any companion entity such as helper Miyo via `targetGetter`).
 */
export class HarvestDropManager {
  constructor(worldRoot, terrain, audio, opts = {}) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.audio = audio;
    this.defaultTargetGetter = opts.targetGetter || null;
    this.drops = [];
    this._geoms = buildDropGeometries();

    this._baseMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.45,
      metalness: 0.1,
    });
    this._crystalMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      emissive: 0x229ec4,
      emissiveIntensity: 0.55,
      flatShading: true,
      roughness: 0.2,
    });
    this._troutMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      emissive: 0x5c4a12,
      emissiveIntensity: 0.28,
      flatShading: true,
      roughness: 0.3,
      metalness: 0.35,
    });

    this._lastSfxTime = 0;
    this._sfxCombo = 0;
    this._targetTmp = new THREE.Vector3();
    this._dirTmp = new THREE.Vector3();
  }

  setDefaultTargetGetter(fn) {
    this.defaultTargetGetter = fn;
  }

  get activeCount() {
    return this.drops.length;
  }

  _getMaterial(itemId) {
    if (itemId === 'crystal') return this._crystalMat;
    if (itemId === 'silver_trout') return this._troutMat;
    return this._baseMat;
  }

  /**
   * Spawns 3D pickup chunks at `(wx, wy, wz)`.
   * `options.targetGetter` optionally overrides the magnet target (e.g., companion helper Miyo).
   */
  spawnDrop(wx, wy, wz, itemId, count = 1, options = {}) {
    const pieceCount = Math.max(1, Math.min(8, Math.round(count)));
    const geom = this._geoms[itemId] || this._geoms.default;
    const mat = this._getMaterial(itemId);
    const spread = options.spread ?? 3.0;
    const baseVy = options.initialVy ?? 5.8;
    const baseDelay = options.delay ?? 0;

    for (let i = 0; i < pieceCount; i++) {
      if (this.drops.length >= MAX_ACTIVE_DROPS) {
        const oldest = this.drops.shift();
        this.worldRoot.remove(oldest.mesh);
      }

      const mesh = new THREE.Mesh(geom, mat);
      const scale = itemId === 'pumpkin' ? 1.08 : itemId === 'wheat' ? 1.15 : 1.0;
      mesh.scale.setScalar(scale * 0.65);
      mesh.position.set(wx, wy + 0.35, wz);
      mesh.castShadow = false;
      this.worldRoot.add(mesh);

      const angle =
        (i / pieceCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.75 + (wx * 0.31 + wz * 0.17);
      const hSpeed = spread * (0.45 + Math.random() * 0.55);
      const vy = baseVy * (0.85 + Math.random() * 0.35);

      this.drops.push({
        mesh,
        itemId,
        baseScale: scale,
        age: -baseDelay - i * 0.035,
        popDuration: 0.24 + i * 0.045 + Math.random() * 0.04,
        vx: Math.cos(angle) * hSpeed,
        vy,
        vz: Math.sin(angle) * hSpeed,
        spinX: (Math.random() - 0.5) * 9,
        spinY: 4.5 + Math.random() * 5,
        spinZ: (Math.random() - 0.5) * 7,
        magnetSpeed: 7.5,
        targetGetter: options.targetGetter || null,
        onPickup: i === 0 && typeof options.onPickup === 'function' ? options.onPickup : null,
      });
    }
  }

  update(dt, fallbackTargetPos = null) {
    if (this.drops.length === 0) return;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this._lastSfxTime > 580) {
      this._sfxCombo = 0;
    }

    for (let i = this.drops.length - 1; i >= 0; i--) {
      const p = this.drops[i];
      p.age += dt;
      if (p.age < 0) {
        p.mesh.visible = false;
        continue;
      }
      p.mesh.visible = true;

      // Resolve magnet target (per-drop override -> default getter -> fallback pos)
      let tPos = null;
      if (p.targetGetter) tPos = p.targetGetter();
      if (!tPos && this.defaultTargetGetter) tPos = this.defaultTargetGetter();
      if (!tPos) tPos = fallbackTargetPos;

      if (p.age < p.popDuration) {
        // Phase 1: Energetic upward pop & subtle spin
        const popT = Math.min(1, p.age / Math.max(0.05, p.popDuration));
        const sc = p.baseScale * (0.65 + Math.sin(popT * Math.PI * 0.5) * 0.45);
        p.mesh.scale.setScalar(sc);

        p.vy -= 18 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.vx *= Math.pow(0.28, dt);
        p.vz *= Math.pow(0.28, dt);

        if (this.terrain) {
          const gy = Math.max(this.terrain.getGroundHeight(p.mesh.position.x, p.mesh.position.z), -0.82);
          if (p.mesh.position.y < gy + 0.22) {
            p.mesh.position.y = gy + 0.22;
            if (p.vy < 0) p.vy = -p.vy * 0.36;
          }
        }

        p.mesh.rotation.x += p.spinX * dt;
        p.mesh.rotation.y += p.spinY * dt;
        p.mesh.rotation.z += p.spinZ * dt;
        continue;
      }

      // Phase 2: Smooth curved magnetic homing into target body (chest height +1.08u)
      if (!tPos || p.age > 2.2) {
        this.worldRoot.remove(p.mesh);
        this.drops.splice(i, 1);
        continue;
      }

      this._targetTmp.set(tPos.x, (tPos.y ?? 0) + 1.08, tPos.z);
      this._dirTmp.subVectors(this._targetTmp, p.mesh.position);
      const dist = this._dirTmp.length();

      if (dist <= 0.52) {
        this.worldRoot.remove(p.mesh);
        this.drops.splice(i, 1);
        if (this.audio?.playPickup && nowMs - this._lastSfxTime >= 62) {
          this.audio.playPickup(this._sfxCombo++);
          this._lastSfxTime = nowMs;
        }
        if (p.onPickup) p.onPickup();
        continue;
      }

      p.magnetSpeed = Math.min(28, p.magnetSpeed + dt * 44);
      this._dirTmp.multiplyScalar(1 / dist);

      // Gentle upward arc fade during early magnet pull
      const magAge = p.age - p.popDuration;
      const lift = magAge < 0.22 ? (0.22 - magAge) * 14 * dt : 0;

      const step = Math.min(dist, p.magnetSpeed * dt);
      p.mesh.position.addScaledVector(this._dirTmp, step);
      p.mesh.position.y += lift;

      p.mesh.rotation.y += 10.5 * dt;
      p.mesh.rotation.x += 4.2 * dt;

      const shrink = dist < 1.35 ? Math.max(0.18, dist / 1.35) : 1.05;
      p.mesh.scale.setScalar(p.baseScale * shrink);
    }
  }
}
