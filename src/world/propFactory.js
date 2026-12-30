import * as THREE from 'three';
import { getPalette } from '../config/palettes.js';
import { getProceduralTextures } from '../engine/proceduralTextures.js';

const _sharedFlatMatCache = new Map();

const _nightWindowMat = new THREE.MeshStandardMaterial({
  color: 0x3b4958,
  emissive: 0xffba52,
  emissiveIntensity: 0.08,
  flatShading: true,
  roughness: 0.45,
});
_nightWindowMat.userData = { shared: true };

const _nightLanternMat = new THREE.MeshStandardMaterial({
  color: 0xffe4a6,
  emissive: 0xffaa3b,
  emissiveIntensity: 0.2,
  flatShading: true,
  roughness: 0.3,
});
_nightLanternMat.userData = { shared: true };

const _forgeEmberMat = new THREE.MeshStandardMaterial({
  color: 0xff7038,
  emissive: 0xff5a1f,
  emissiveIntensity: 0.9,
  flatShading: true,
  roughness: 0.4,
});
_forgeEmberMat.userData = { shared: true };

function flatMat(color, extra = {}) {
  const hasExtra = Object.keys(extra).length > 0;
  const tex = getProceduralTextures();
  const isWood = color === 0x5e4939 || color === 0x83664b || color === 0xa67e56 || color === 0x6f533b;
  const isStone = color === 0xa4acb2 || color === 0x7d858c || color === 0x596068;

  if (!hasExtra) {
    const key = `${color}:${isWood ? 'w' : isStone ? 's' : 'p'}`;
    if (_sharedFlatMatCache.has(key)) return _sharedFlatMatCache.get(key);
    const mat = new THREE.MeshStandardMaterial({
      color,
      flatShading: true,
      roughness: 0.86,
      metalness: 0.04,
      ...(isWood ? { map: tex.wood.map, bumpMap: tex.wood.bumpMap, bumpScale: 0.1 } : {}),
      ...(isStone ? { map: tex.stone.map, bumpMap: tex.stone.bumpMap, bumpScale: 0.12 } : {}),
    });
    mat.userData = { shared: true };
    _sharedFlatMatCache.set(key, mat);
    return mat;
  }
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: 0.86,
    metalness: 0.04,
    ...extra,
  });
}

function mergeGeometries(parts) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const tmpPos = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();

  for (let p = 0; p < parts.length; p++) {
    const { geom, matrix } = parts[p];
    const nonIdx = geom.index ? geom.toNonIndexed() : geom;
    const posAttr = nonIdx.attributes.position;
    const normAttr = nonIdx.attributes.normal;
    const uvAttr = nonIdx.attributes.uv;
    normalMat.getNormalMatrix(matrix);

    for (let i = 0; i < posAttr.count; i++) {
      tmpPos.fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
      positions.push(tmpPos.x, tmpPos.y, tmpPos.z);
      if (normAttr) {
        tmpNorm.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat).normalize();
        normals.push(tmpNorm.x, tmpNorm.y, tmpNorm.z);
      }
      if (uvAttr) uvs.push(uvAttr.getX(i), uvAttr.getY(i));
      else uvs.push(tmpPos.x * 0.25, tmpPos.y * 0.25);
    }
    if (nonIdx !== geom) nonIdx.dispose();
    geom.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (normals.length === positions.length) {
    merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  } else {
    merged.computeVertexNormals();
  }
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return merged;
}

/**
 * Low-Poly Village Hub, Cottage, Forge, Market Stall, Estate Pavilion, Bridge & Cozy Bed Factory.
 */
export class PropFactory {
  setNightGlow(nightFactor = 0) {
    const f = Math.max(0, Math.min(1, nightFactor));
    _nightWindowMat.emissiveIntensity = 0.06 + f * 1.45;
    _nightWindowMat.color.setHex(f > 0.35 ? 0xffe09c : 0x3f4e5e);
    _nightLanternMat.emissiveIntensity = 0.16 + f * 1.85;
    _forgeEmberMat.emissiveIntensity = 0.85 + f * 1.15;
  }

  buildBridge(bridge, paletteKey = 'pastoralValley') {
    const palette = getPalette(paletteKey);
    const g = new THREE.Group();
    g.position.set(bridge.x, 0, bridge.z);
    g.rotation.y = bridge.yaw || 0;

    const woodMid = flatMat(palette.woodMid);
    const woodDark = flatMat(palette.woodDark);
    const stoneMat = flatMat(palette.stoneMid);

    const len = bridge.length;
    const w = bridge.width;
    const deckBase = (bridge.deckY ?? 2.2) - 1.05;
    const segments = 12;
    const segLen = len / segments;

    const plankParts = [];
    const railParts = [];
    const pierParts = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < segments; i++) {
      const zMid = -len * 0.5 + (i + 0.5) * segLen;
      const u = Math.min(1, Math.abs(zMid) / (len * 0.5));
      const yDeck = deckBase + Math.cos(u * Math.PI * 0.5) * 1.25;
      const zNext = zMid + segLen * 0.5;
      const zPrev = zMid - segLen * 0.5;
      const yNext = deckBase + Math.cos(Math.min(1, Math.abs(zNext) / (len * 0.5)) * Math.PI * 0.5) * 1.25;
      const yPrev = deckBase + Math.cos(Math.min(1, Math.abs(zPrev) / (len * 0.5)) * Math.PI * 0.5) * 1.25;
      const pitch = -Math.atan2(yNext - yPrev, segLen);

      dummy.position.set(0, yDeck - 0.18, zMid);
      dummy.rotation.set(pitch, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      plankParts.push({ geom: new THREE.BoxGeometry(w, 0.34, segLen + 0.25), matrix: dummy.matrix.clone() });

      if (i % 2 === 0 || i === segments - 1) {
        for (const side of [-1, 1]) {
          dummy.position.set(side * (w * 0.5 - 0.22), yDeck + 0.58, zMid);
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          railParts.push({ geom: new THREE.BoxGeometry(0.24, 1.25, 0.24), matrix: dummy.matrix.clone() });
        }
      }
      for (const side of [-1, 1]) {
        dummy.position.set(side * (w * 0.5 - 0.22), yDeck + 1.08, zMid);
        dummy.rotation.set(pitch, 0, 0);
        dummy.updateMatrix();
        railParts.push({ geom: new THREE.BoxGeometry(0.16, 0.14, segLen + 0.2), matrix: dummy.matrix.clone() });
      }
    }

    for (const pierZ of [-len * 0.32, 0, len * 0.32]) {
      for (const side of [-1, 1]) {
        dummy.position.set(side * (w * 0.4), deckBase - 1.7, pierZ);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        pierParts.push({ geom: new THREE.CylinderGeometry(0.32, 0.42, 3.6, 6), matrix: dummy.matrix.clone() });
      }
    }

    const deckMesh = new THREE.Mesh(mergeGeometries(plankParts), woodMid);
    deckMesh.castShadow = true;
    deckMesh.receiveShadow = true;
    g.add(deckMesh);

    const railMesh = new THREE.Mesh(mergeGeometries(railParts), woodDark);
    railMesh.castShadow = true;
    g.add(railMesh);
    g.add(new THREE.Mesh(mergeGeometries(pierParts), stoneMat));

    return { mesh: g, colliders: [] };
  }

  buildLandmark(lm, y, paletteKey = 'pastoralValley') {
    const palette = getPalette(paletteKey);
    const s = lm.scale || 1;
    const yaw = lm.yaw || 0;

    if (lm.type === 'home_cottage') {
      const g = new THREE.Group();
      g.position.set(lm.x, y, lm.z);
      g.rotation.y = yaw;

      const plaster = flatMat(0xefe6d5);
      const roofMat = flatMat(0x9b4f3d);
      const woodDark = flatMat(palette.woodDark);
      const stoneMat = flatMat(palette.stoneMid);
      const dObj = new THREE.Object3D();

      // Main house body + stone foundation
      const base = new THREE.Mesh(new THREE.BoxGeometry(8.2 * s, 0.7 * s, 6.2 * s), stoneMat);
      base.position.y = 0.35 * s;
      base.receiveShadow = true;
      g.add(base);

      const wall = new THREE.Mesh(new THREE.BoxGeometry(7.8 * s, 4.0 * s, 5.8 * s), plaster);
      wall.position.y = 2.65 * s;
      wall.castShadow = true;
      wall.receiveShadow = true;
      g.add(wall);

      // Pitched Roof (2 sloped planes merged)
      const roofParts = [];
      dObj.position.set(0, 5.4 * s, -1.6 * s);
      dObj.rotation.set(-0.46, 0, 0);
      dObj.updateMatrix();
      roofParts.push({ geom: new THREE.BoxGeometry(9.0 * s, 0.34 * s, 4.4 * s), matrix: dObj.matrix.clone() });
      dObj.position.set(0, 5.4 * s, 1.6 * s);
      dObj.rotation.set(0.46, 0, 0);
      dObj.updateMatrix();
      roofParts.push({ geom: new THREE.BoxGeometry(9.0 * s, 0.34 * s, 4.4 * s), matrix: dObj.matrix.clone() });
      const roofMesh = new THREE.Mesh(mergeGeometries(roofParts), roofMat);
      roofMesh.castShadow = true;
      g.add(roofMesh);

      // Front porch canopy + posts + timber beams (covers the interactive bed!)
      const trimParts = [];
      const addTrim = (px, py, pz, bw, bh, bd, rx = 0) => {
        dObj.position.set(px * s, py * s, pz * s);
        dObj.rotation.set(rx, 0, 0);
        dObj.updateMatrix();
        trimParts.push({ geom: new THREE.BoxGeometry(bw * s, bh * s, bd * s), matrix: dObj.matrix.clone() });
      };
      addTrim(0, 3.25, 4.45, 7.6, 0.22, 3.2, 0.16); // porch roof
      addTrim(-3.4, 1.65, 5.7, 0.26, 3.3, 0.26);
      addTrim(3.4, 1.65, 5.7, 0.26, 3.3, 0.26);
      addTrim(0, 1.45, 2.95, 1.45, 2.4, 0.18); // front door
      g.add(new THREE.Mesh(mergeGeometries(trimParts), woodDark));

      // Night-reactive warm windows
      const winParts = [];
      for (const [wx, wy, wz] of [
        [-2.35, 2.1, 2.94],
        [2.35, 2.1, 2.94],
        [-3.94, 2.1, 0],
        [3.94, 2.1, 0],
      ]) {
        dObj.position.set(wx * s, wy * s, wz * s);
        dObj.rotation.set(0, Math.abs(wx) > 3.5 ? Math.PI / 2 : 0, 0);
        dObj.updateMatrix();
        winParts.push({ geom: new THREE.BoxGeometry(1.15 * s, 1.05 * s, 0.14 * s), matrix: dObj.matrix.clone() });
      }
      g.add(new THREE.Mesh(mergeGeometries(winParts), _nightWindowMat));

      const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.28 * s, 0), _nightLanternMat);
      lantern.position.set(2.1 * s, 2.85 * s, 4.8 * s);
      g.add(lantern);

      // Chimney
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(1.1 * s, 2.4 * s, 1.1 * s), stoneMat);
      chimney.position.set(-2.5 * s, 6.2 * s, -1.2 * s);
      g.add(chimney);

      return {
        mesh: g,
        colliders: [{ type: 'box', x: lm.x, z: lm.z, halfW: 4.1 * s, halfD: 3.1 * s, yaw }],
      };
    }

    if (lm.type === 'blacksmith') {
      const g = new THREE.Group();
      g.position.set(lm.x, y, lm.z);
      g.rotation.y = yaw;

      const stoneMat = flatMat(palette.stoneMid);
      const woodDark = flatMat(palette.woodDark);
      const roofMat = flatMat(0x524541);
      const ironMat = flatMat(0x4c545e, { metalness: 0.45, roughness: 0.45 });
      const dObj = new THREE.Object3D();

      const stoneParts = [];
      const addStone = (px, py, pz, bw, bh, bd) => {
        dObj.position.set(px * s, py * s, pz * s);
        dObj.rotation.set(0, 0, 0);
        dObj.updateMatrix();
        stoneParts.push({ geom: new THREE.BoxGeometry(bw * s, bh * s, bd * s), matrix: dObj.matrix.clone() });
      };
      addStone(0, 1.7, -1.5, 7.2, 3.6, 2.2);
      addStone(-1.8, 3.9, -1.5, 2.0, 5.0, 2.0);
      addStone(-1.8, 0.9, 0.2, 1.8, 1.8, 1.5);
      const stoneMesh = new THREE.Mesh(mergeGeometries(stoneParts), stoneMat);
      stoneMesh.castShadow = true;
      g.add(stoneMesh);

      const embers = new THREE.Mesh(new THREE.BoxGeometry(1.2 * s, 0.5 * s, 0.9 * s), _forgeEmberMat);
      embers.position.set(-1.8 * s, 1.85 * s, 0.3 * s);
      g.add(embers);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(8.0 * s, 0.32 * s, 6.0 * s), roofMat);
      roof.position.set(0, 3.95 * s, 0.6 * s);
      roof.rotation.x = 0.18;
      roof.castShadow = true;
      g.add(roof);

      for (const px of [-3.4, 3.4]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.3 * s, 3.6 * s, 0.3 * s), woodDark);
        post.position.set(px * s, 1.8 * s, 3.0 * s);
        g.add(post);
      }

      const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.4 * s, 0.46 * s, 0.7 * s, 6), woodDark);
      stump.position.set(1.4 * s, 0.35 * s, 1.4 * s);
      g.add(stump);
      const anvil = new THREE.Mesh(new THREE.BoxGeometry(0.95 * s, 0.4 * s, 0.46 * s), ironMat);
      anvil.position.set(1.4 * s, 0.88 * s, 1.4 * s);
      g.add(anvil);

      return {
        mesh: g,
        colliders: [{ type: 'box', x: lm.x, z: lm.z, halfW: 3.7 * s, halfD: 2.5 * s, yaw }],
      };
    }

    if (lm.type === 'market_stall') {
      const g = new THREE.Group();
      g.position.set(lm.x, y, lm.z);
      g.rotation.y = yaw;

      const woodMid = flatMat(palette.woodMid);
      const woodDark = flatMat(palette.woodDark);
      const awningMat = flatMat(0xd47d44);
      const creamMat = flatMat(0xf4ead3);

      const counter = new THREE.Mesh(new THREE.BoxGeometry(4.8 * s, 1.15 * s, 1.8 * s), woodMid);
      counter.position.set(0, 0.58 * s, 0);
      counter.castShadow = true;
      g.add(counter);

      for (const px of [-2.2, 2.2]) {
        for (const pz of [-0.8, 0.8]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.2 * s, 3.1 * s, 0.2 * s), woodDark);
          post.position.set(px * s, 1.55 * s, pz * s);
          g.add(post);
        }
      }

      const canopy = new THREE.Mesh(new THREE.BoxGeometry(5.4 * s, 0.22 * s, 2.9 * s), awningMat);
      canopy.position.set(0, 3.15 * s, 0.1 * s);
      canopy.rotation.x = 0.18;
      canopy.castShadow = true;
      g.add(canopy);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(5.42 * s, 0.24 * s, 0.9 * s), creamMat);
      stripe.position.set(0, 3.18 * s, 0.1 * s);
      stripe.rotation.x = 0.18;
      g.add(stripe);

      // Produce baskets on counter
      for (const [bx, col] of [
        [-1.3, 0xe8c34c],
        [0, 0xd85a4a],
        [1.3, 0x74b554],
      ]) {
        const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.42 * s, 0.34 * s, 0.38 * s, 7), woodDark);
        basket.position.set(bx * s, 1.32 * s, 0.1 * s);
        g.add(basket);
        const goods = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32 * s, 0), flatMat(col));
        goods.position.set(bx * s, 1.52 * s, 0.1 * s);
        g.add(goods);
      }

      return {
        mesh: g,
        colliders: [{ type: 'box', x: lm.x, z: lm.z, halfW: 2.5 * s, halfD: 1.0 * s, yaw }],
      };
    }

    if (lm.type === 'broker_pavilion') {
      const g = new THREE.Group();
      g.position.set(lm.x, y, lm.z);
      g.rotation.y = yaw;

      const stoneLight = flatMat(palette.stoneLight);
      const roofMat = flatMat(0x564873);
      const goldMat = flatMat(0xdcb45c, { metalness: 0.3, roughness: 0.4 });

      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.8 * s, 4.2 * s, 0.55 * s, 8), stoneLight);
      plinth.position.y = 0.27 * s;
      plinth.receiveShadow = true;
      g.add(plinth);

      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * s, 0.24 * s, 3.6 * s, 6), stoneLight);
        col.position.set(Math.cos(a) * 2.8 * s, 2.2 * s, Math.sin(a) * 2.8 * s);
        col.castShadow = true;
        g.add(col);
      }

      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.4 * s, 2.1 * s, 8), roofMat);
      roof.position.y = 4.9 * s;
      roof.castShadow = true;
      g.add(roof);

      const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.42 * s, 0), goldMat);
      finial.position.y = 6.2 * s;
      g.add(finial);

      return {
        mesh: g,
        colliders: [{ type: 'circle', x: lm.x, z: lm.z, radius: 1.4 * s }],
      };
    }

    return {};
  }

  buildProp(prop, y, paletteKey = 'pastoralValley') {
    const palette = getPalette(paletteKey);
    const s = prop.scale || 1;
    const yaw = prop.yaw || 0;

    if (prop.type === 'streetlamp') {
      const g = new THREE.Group();
      g.position.set(prop.x, y, prop.z);
      const iron = flatMat(0x3a4048);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1 * s, 0.14 * s, 3.6 * s, 6), iron);
      post.position.y = 1.8 * s;
      post.castShadow = true;
      g.add(post);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.9 * s, 0.12 * s, 0.12 * s), iron);
      arm.position.set(0.38 * s, 3.5 * s, 0);
      g.add(arm);
      const lamp = new THREE.Mesh(new THREE.OctahedronGeometry(0.28 * s, 0), _nightLanternMat);
      lamp.position.set(0.75 * s, 3.18 * s, 0);
      g.add(lamp);
      return { mesh: g, colliders: [{ type: 'circle', x: prop.x, z: prop.z, radius: 0.28 * s }] };
    }

    if (prop.type === 'wooden_sign') {
      const g = new THREE.Group();
      g.position.set(prop.x, y, prop.z);
      g.rotation.y = yaw;
      const wood = flatMat(palette.woodMid);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18 * s, 1.8 * s, 0.18 * s), wood);
      post.position.y = 0.9 * s;
      g.add(post);
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.4 * s, 0.72 * s, 0.12 * s), flatMat(palette.woodWarm));
      board.position.y = 1.55 * s;
      g.add(board);
      return { mesh: g, colliders: [{ type: 'circle', x: prop.x, z: prop.z, radius: 0.35 * s }] };
    }

    if (prop.type === 'crate_stack' || prop.type === 'barrel') {
      const g = new THREE.Group();
      g.position.set(prop.x, y, prop.z);
      g.rotation.y = yaw;
      const wood = flatMat(palette.woodMid);
      if (prop.type === 'barrel') {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.45 * s, 0.42 * s, 1.05 * s, 7), wood);
        b.position.y = 0.52 * s;
        g.add(b);
      } else {
        const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.0 * s, 1.0 * s, 1.0 * s), wood);
        c1.position.y = 0.5 * s;
        g.add(c1);
        const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.75 * s, 0.75 * s, 0.75 * s), flatMat(palette.woodWarm));
        c2.position.set(0.15 * s, 1.37 * s, -0.08 * s);
        c2.rotation.y = 0.35;
        g.add(c2);
      }
      return { mesh: g, colliders: [{ type: 'circle', x: prop.x, z: prop.z, radius: 0.65 * s }] };
    }

    if (prop.type === 'flower_bed') {
      const g = new THREE.Group();
      g.position.set(prop.x, y, prop.z);
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.2 * s, 0.36 * s, 0.9 * s), flatMat(palette.woodDark));
      box.position.y = 0.18 * s;
      g.add(box);
      const cols = [0xf2798f, 0xffd66b, 0x8ad6f5, 0xf7a168];
      for (let i = 0; i < 4; i++) {
        const fl = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24 * s, 0), flatMat(cols[i]));
        fl.position.set((-0.75 + i * 0.5) * s, 0.46 * s, 0);
        g.add(fl);
      }
      return { mesh: g, colliders: [] };
    }

    return {};
  }

  buildCozyBed(bedSpot, y) {
    const g = new THREE.Group();
    g.position.set(bedSpot.x, y, bedSpot.z);
    g.rotation.y = bedSpot.yaw || 0;

    const frameMat = flatMat(0x6e4e35);
    const sheetMat = flatMat(0xf4efe3);
    const blanketMat = flatMat(0xc95a4b);
    const pillowMat = flatMat(0xfffaf0);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.46, 2.35), frameMat);
    frame.position.y = 0.25;
    frame.castShadow = true;
    g.add(frame);

    const headBoard = new THREE.Mesh(new THREE.BoxGeometry(1.62, 1.08, 0.16), frameMat);
    headBoard.position.set(0, 0.56, -1.12);
    g.add(headBoard);

    const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.26, 2.15), sheetMat);
    mattress.position.y = 0.56;
    g.add(mattress);

    const blanket = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.28, 1.48), blanketMat);
    blanket.position.set(0, 0.58, 0.34);
    g.add(blanket);

    const pillow = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.22, 0.48), pillowMat);
    pillow.position.set(0, 0.72, -0.74);
    g.add(pillow);

    return g;
  }
}
