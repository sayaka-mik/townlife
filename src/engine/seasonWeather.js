import * as THREE from 'three';

/**
 * Lightweight single-draw-call seasonal ambient particles following the camera:
 *  - Winter: crisp falling snow flurries
 *  - Spring: gentle drifting cherry blossom petals
 *  - Autumn: soft amber falling leaves
 *  - Summer: hidden (clean crisp sunny sky)
 */
const PARTICLE_COUNT = 260;
const BOX_W = 54;
const BOX_H = 26;

export class SeasonWeatherSystem {
  constructor(scene) {
    this.scene = scene;
    this.mode = 'none'; // 'none' | 'blossom' | 'leaves' | 'snow'

    this.positions = new Float32Array(PARTICLE_COUNT * 3);
    this.offsets = new Float32Array(PARTICLE_COUNT * 3); // x, y, z local to follow center
    this.phases = new Float32Array(PARTICLE_COUNT);
    this.speeds = new Float32Array(PARTICLE_COUNT);

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.offsets[i * 3] = (Math.random() - 0.5) * BOX_W;
      this.offsets[i * 3 + 1] = Math.random() * BOX_H;
      this.offsets[i * 3 + 2] = (Math.random() - 0.5) * BOX_W;
      this.phases[i] = Math.random() * Math.PI * 2;
      this.speeds[i] = 0.75 + Math.random() * 0.65;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));

    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.42,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      map: this._createSoftDiscTexture(),
    });

    this.points = new THREE.Points(geom, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.points.visible = false;
    this.scene.add(this.points);
  }

  _createSoftDiscTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(16, 16, 2, 16, 16, 15);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.65, 'rgba(255,255,255,0.85)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(canvas);
    return tex;
  }

  setMode(mode = 'none') {
    const safeMode = mode === 'snow' || mode === 'blossom' || mode === 'leaves' ? mode : 'none';
    if (safeMode === this.mode) return;
    this.mode = safeMode;

    if (safeMode === 'none') {
      this.points.visible = false;
      return;
    }
    this.points.visible = true;
    const mat = this.points.material;
    if (safeMode === 'snow') {
      mat.color.setHex(0xf4f9ff);
      mat.size = 0.46;
      mat.opacity = 0.88;
    } else if (safeMode === 'blossom') {
      mat.color.setHex(0xffc9dc);
      mat.size = 0.38;
      mat.opacity = 0.72;
    } else if (safeMode === 'leaves') {
      mat.color.setHex(0xf2a148);
      mat.size = 0.42;
      mat.opacity = 0.76;
    }
  }

  update(dt, elapsedTime, centerPos) {
    if (this.mode === 'none' || !this.points.visible || !centerPos) return;

    const fallSpeed =
      this.mode === 'snow' ? 3.2 : this.mode === 'leaves' ? 2.1 : 1.35;
    const driftX =
      this.mode === 'snow' ? 1.15 : this.mode === 'leaves' ? 1.9 : 1.45;
    const driftZ =
      this.mode === 'snow' ? 0.55 : this.mode === 'leaves' ? 0.85 : 0.6;
    const count = this.mode === 'snow' ? PARTICLE_COUNT : 96;

    const halfW = BOX_W * 0.5;
    const baseY = centerPos.y - 3;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      if (i >= count) {
        this.positions[i * 3 + 1] = -9999;
        continue;
      }
      const sp = this.speeds[i];
      const ph = this.phases[i];
      let lx = this.offsets[i * 3] + (driftX * sp + Math.sin(elapsedTime * 1.4 + ph) * 0.8) * dt;
      let ly = this.offsets[i * 3 + 1] - fallSpeed * sp * dt;
      let lz = this.offsets[i * 3 + 2] + (driftZ * sp + Math.cos(elapsedTime * 1.1 + ph) * 0.6) * dt;

      if (ly < 0) ly += BOX_H;
      if (lx > halfW) lx -= BOX_W;
      if (lx < -halfW) lx += BOX_W;
      if (lz > halfW) lz -= BOX_W;
      if (lz < -halfW) lz += BOX_W;

      this.offsets[i * 3] = lx;
      this.offsets[i * 3 + 1] = ly;
      this.offsets[i * 3 + 2] = lz;

      this.positions[i * 3] = centerPos.x + lx;
      this.positions[i * 3 + 1] = baseY + ly;
      this.positions[i * 3 + 2] = centerPos.z + lz;
    }

    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
