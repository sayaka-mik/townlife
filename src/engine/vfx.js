import * as THREE from 'three';

/**
 * Lightweight Particle Burst VFX for Tilling, Harvesting, Mining & Building.
 */
export class VFXManager {
  constructor(worldRoot) {
    this.worldRoot = worldRoot;
    this.particles = [];
    this._sharedGeom = new THREE.DodecahedronGeometry(0.14, 0);
  }

  spawnBurst(x, y, z, colorHex = 0xd6b172, count = 8, speed = 4.2) {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 1 });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this._sharedGeom, mat);
      mesh.position.set(x, y + 0.2, z);
      const angle = (i / count) * Math.PI * 2 + (i % 2) * 0.4;
      const horiz = speed * (0.45 + ((i * 37) % 10) * 0.06);
      const vy = 2.6 + ((i * 53) % 10) * 0.28;
      this.worldRoot.add(mesh);
      this.particles.push({
        mesh,
        mat,
        vx: Math.cos(angle) * horiz,
        vy,
        vz: Math.sin(angle) * horiz,
        age: 0,
        life: 0.42 + (i % 3) * 0.08,
        sharedMat: i > 0,
      });
    }
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.worldRoot.remove(p.mesh);
        if (!p.sharedMat) p.mat.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 14 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += dt * 6;
      p.mesh.rotation.y += dt * 5;
      const t = 1 - p.age / p.life;
      p.mesh.scale.setScalar(Math.max(0.05, t));
      p.mat.opacity = t;
    }
  }
}
