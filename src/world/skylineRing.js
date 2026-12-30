import * as THREE from 'three';
import { hash2D } from '../engine/terrain.js';

/**
 * Sky-Distance 360-Degree Mountain Skyline Ring (1 merged draw call, fog-exempt).
 */
export function buildSkylineMountainRing(macro) {
  const seed = (macro.seed || 202604) + 9901;
  const positions = [];
  const colors = [];

  const cHaze = new THREE.Color(0xa6d4f4);
  const cNorthBase = new THREE.Color(0x63788b);
  const cNorthSnow = new THREE.Color(0xe6f1fa);
  const cWestBase = new THREE.Color(0x887969);
  const cWestTop = new THREE.Color(0xae9c88);
  const cCoastBase = new THREE.Color(0x668096);
  const cCoastTop = new THREE.Color(0x8aa8bd);
  const cTmp = new THREE.Color();

  function addPeak(cx, cz, baseRadius, height, sides, rotOffset, angleRad, hazeAmount) {
    const dirX = Math.sin(angleRad);
    const dirZ = Math.cos(angleRad);
    const northW = Math.max(0, -dirZ);
    const westW = Math.max(0, -dirX);

    const baseCol = new THREE.Color().copy(cCoastBase);
    const topCol = new THREE.Color().copy(cCoastTop);
    if (westW > 0.05) {
      baseCol.lerp(cWestBase, westW);
      topCol.lerp(cWestTop, westW);
    }
    if (northW > 0.05) {
      baseCol.lerp(cNorthBase, northW);
      topCol.lerp(cNorthSnow, northW);
    }

    baseCol.lerp(cHaze, hazeAmount + 0.16);
    const midCol = cTmp
      .copy(baseCol)
      .lerp(topCol, northW > 0.35 ? 0.35 : 0.55)
      .lerp(cHaze, hazeAmount * 0.55)
      .clone();
    topCol.lerp(cHaze, hazeAmount * 0.32);

    const baseY = -30;
    const midY = baseY + height * 0.58;
    const peakY = baseY + height;

    const apexOffX = (hash2D(Math.round(cx), Math.round(cz), seed + 5) - 0.5) * baseRadius * 0.28;
    const apexOffZ = (hash2D(Math.round(cx), Math.round(cz), seed + 11) - 0.5) * baseRadius * 0.28;
    const apex = [cx + apexOffX, peakY, cz + apexOffZ];

    const ringBase = [];
    const ringMid = [];
    for (let i = 0; i < sides; i++) {
      const a = rotOffset + (i / sides) * Math.PI * 2;
      const radialJitter = 0.78 + hash2D(i * 17, Math.round(cx + cz), seed + 29) * 0.42;
      const r0 = baseRadius * radialJitter;
      const r1 = r0 * 0.5;
      ringBase.push([cx + Math.cos(a) * r0, baseY, cz + Math.sin(a) * r0]);
      ringMid.push([
        cx + apexOffX * 0.45 + Math.cos(a) * r1,
        midY + (hash2D(i * 31, Math.round(cz), seed + 41) - 0.5) * height * 0.14,
        cz + apexOffZ * 0.45 + Math.sin(a) * r1,
      ]);
    }

    const pushTri = (p1, c1, p2, c2, p3, c3) => {
      positions.push(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
      colors.push(c1.r, c1.g, c1.b, c2.r, c2.g, c2.b, c3.r, c3.g, c3.b);
    };

    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      pushTri(ringBase[i], baseCol, ringMid[i], midCol, ringBase[j], baseCol);
      pushTri(ringBase[j], baseCol, ringMid[i], midCol, ringMid[j], midCol);
      pushTri(ringMid[i], midCol, apex, topCol, ringMid[j], midCol);
    }
  }

  const rings = [
    { count: 40, rMin: 470, rMax: 515, hBase: 62, hVar: 32, radBase: 74, haze: 0.34 },
    { count: 32, rMin: 520, rMax: 565, hBase: 86, hVar: 38, radBase: 98, haze: 0.48 },
  ];

  for (let rIdx = 0; rIdx < rings.length; rIdx++) {
    const ring = rings[rIdx];
    for (let i = 0; i < ring.count; i++) {
      const jitterA = (hash2D(i, rIdx, seed + 3) - 0.5) * ((Math.PI * 2) / ring.count) * 0.55;
      const angle = (i / ring.count) * Math.PI * 2 + rIdx * 0.14 + jitterA;
      const radius = ring.rMin + hash2D(i, rIdx, seed + 17) * (ring.rMax - ring.rMin);

      const northBoost = Math.max(0, -Math.cos(angle)) * 24;
      const westBoost = Math.max(0, -Math.sin(angle)) * 14;
      const height = ring.hBase + hash2D(i, rIdx, seed + 31) * ring.hVar + northBoost + westBoost;
      const baseRadius = ring.radBase * (0.82 + hash2D(i, rIdx, seed + 59) * 0.42);
      const sides = 6 + (i % 2);

      addPeak(Math.sin(angle) * radius, Math.cos(angle) * radius, baseRadius, height, sides, angle, angle, ring.haze);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.96,
    metalness: 0.0,
    fog: false,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'outer_skyline_mountain_ring';
  mesh.renderOrder = -10;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}
