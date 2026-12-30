import * as THREE from 'three';

/**
 * 3D-to-2D Projected Floating Gain Text (+2 밀, +120 G, +2 철광석).
 * Zero WebGL draw calls.
 */
export class FloatingTextManager {
  constructor(containerId = 'floating-text-layer') {
    this.container = document.getElementById(containerId);
    this.items = [];
    this.seq = 0;
    this._projTmp = new THREE.Vector3();
  }

  spawn(wx, wy, wz, text, kind = 'gain') {
    if (!this.container) return;
    if (this.items.length >= 24) {
      const oldest = this.items.shift();
      oldest.el.remove();
    }

    const el = document.createElement('div');
    el.className = `float-num float-${kind}`;
    el.textContent = String(text);
    this.container.appendChild(el);

    const idx = this.seq++;
    const spread = [-18, 18, -8, 10, 0];
    this.items.push({
      el,
      wx,
      wy,
      wz,
      offsetX: spread[idx % spread.length],
      offsetY: -((idx % 3) * 10),
      age: 0,
      duration: kind === 'gold' ? 1.15 : 0.92,
      risePx: 54,
    });
  }

  update(dt, camera, renderOrigin) {
    if (this.items.length === 0) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const ox = renderOrigin ? renderOrigin.x : 0;
    const oz = renderOrigin ? renderOrigin.z : 0;

    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      if (it.age >= it.duration) {
        it.el.remove();
        this.items.splice(i, 1);
        continue;
      }

      const p = it.age / it.duration;
      this._projTmp.set(it.wx - ox, it.wy, it.wz - oz);
      this._projTmp.project(camera);

      if (this._projTmp.z > 1 || this._projTmp.z < -1) {
        it.el.style.opacity = '0';
        continue;
      }

      const sx = (this._projTmp.x * 0.5 + 0.5) * w + it.offsetX;
      const easeOut = 1 - (1 - p) * (1 - p);
      const sy = (-this._projTmp.y * 0.5 + 0.5) * h + it.offsetY - easeOut * it.risePx;
      const scale = p < 0.16 ? 0.72 + (p / 0.16) * 0.36 : 1.0;
      const opacity = p > 0.65 ? Math.max(0, 1 - (p - 0.65) / 0.35) : 1;

      it.el.style.opacity = opacity.toFixed(2);
      it.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(2)})`;
    }
  }
}
