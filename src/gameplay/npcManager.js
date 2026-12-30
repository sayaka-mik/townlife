import * as THREE from 'three';
import { HUB_NPC_DEFS } from '../config/npcAssets.js';
import { PLAYER_CONFIG } from '../config/constants.js';

function flatMat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: 0.82,
    metalness: 0.05,
    ...extra,
  });
}

function createNameplateTexture(name, role, accent) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 80);
    ctx.fillStyle = 'rgba(16, 22, 30, 0.84)';
    ctx.beginPath();
    ctx.roundRect(10, 10, 236, 60, 14);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = accent || '#e8b86d';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 22px "Pretendard", "Noto Sans KR", sans-serif';
    ctx.fillText(name, 128, 36);

    ctx.fillStyle = accent || '#e8b86d';
    ctx.font = '600 15px "Pretendard", "Noto Sans KR", sans-serif';
    ctx.fillText(role, 128, 58);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Spawns the 3 Hub NPCs (Hana, Nina, Sera) in the starter riverside village with stylized
 * low-poly models matching their 2D standing illustrations & crisp floating nameplates.
 */
export class NpcManager {
  constructor(worldRoot, terrain, camera) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.camera = camera;
    this.npcs = [];
    this._buildAll();
  }

  _buildAll() {
    for (const def of HUB_NPC_DEFS) {
      const x = def.localPos.x;
      const z = def.localPos.z;
      const y = this.terrain.getGroundHeight(x, z);

      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = def.yaw || 0;

      const c = def.colors;
      const skinMat = flatMat(0xf5d6bd);
      const hairMat = flatMat(c.hair);
      const tunicMat = flatMat(c.tunic);
      const cloakMat = flatMat(c.cloak);
      const skirtMat = flatMat(c.skirt);
      const bootMat = flatMat(0x47352c);

      // Boots + A-line skirt
      const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.45, 6), bootMat);
      legs.position.y = 0.22;
      g.add(legs);

      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.36, 0.48, 8), skirtMat);
      skirt.position.y = 0.64;
      skirt.castShadow = true;
      g.add(skirt);

      const bodyPivot = new THREE.Group();
      g.add(bodyPivot);

      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.16, 0.42, 8), tunicMat);
      torso.position.y = 1.08;
      torso.castShadow = true;
      bodyPivot.add(torso);

      const jacket = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.24), cloakMat);
      jacket.position.set(0, 1.08, -0.05);
      jacket.castShadow = true;
      bodyPivot.add(jacket);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), skinMat);
      head.position.y = 1.54;
      head.castShadow = true;
      bodyPivot.add(head);

      const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.265, 10, 8), hairMat);
      hairCap.position.set(0, 1.56, -0.04);
      bodyPivot.add(hairCap);

      const hairBack = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.34, 8), hairMat);
      hairBack.position.set(0, 1.38, -0.09);
      bodyPivot.add(hairBack);

      // Floating nameplate billboard
      const labelMat = new THREE.MeshBasicMaterial({
        map: createNameplateTexture(def.name, def.role, def.accentColor),
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const label = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.66), labelMat);
      label.position.y = 2.38;
      g.add(label);

      this.worldRoot.add(g);
      this.npcs.push({
        def,
        group: g,
        bodyPivot,
        label,
        position: new THREE.Vector3(x, y, z),
      });
    }
  }

  getColliders() {
    return this.npcs.map((n) => ({
      type: 'circle',
      x: n.position.x,
      z: n.position.z,
      radius: 0.65,
    }));
  }

  getNearestNpc(playerPos, maxDist = PLAYER_CONFIG.INTERACT_RANGE) {
    let best = null;
    let bestDist = maxDist;
    for (const n of this.npcs) {
      const d = Math.hypot(playerPos.x - n.position.x, playerPos.z - n.position.z);
      if (d <= bestDist) {
        bestDist = d;
        best = n;
      }
    }
    return best;
  }

  update(time) {
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      n.bodyPivot.position.y = Math.sin(time * 2.1 + i * 1.7) * 0.025;
      if (n.label && this.camera) {
        n.label.quaternion.copy(this.camera.quaternion);
      }
    }
  }
}
