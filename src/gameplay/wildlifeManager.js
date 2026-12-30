import * as THREE from 'three';
import { SCARECROW_PROTECT_RADIUS, WORLD_CONFIG } from '../config/constants.js';

const TILE_SIZE = WORLD_CONFIG.TILE_SIZE;
const MAX_ACTIVE_CRITTERS = 2;
const MAX_RAIDS_PER_NIGHT = 2;
const SCARE_PLAYER_RADIUS = 5.5;

const SPECIES_DEFS = {
  rabbit: {
    id: 'rabbit',
    name: '산토끼',
    bodyColor: 0xf4eee6,
    accentColor: 0xffd0d6,
    tailColor: 0xffffff,
    speed: 3.1,
    fleeSpeed: 6.4,
    hopAmp: 0.34,
    hopFreq: 8.5,
  },
  raccoon: {
    id: 'raccoon',
    name: '너구리',
    bodyColor: 0x7b7f86,
    accentColor: 0x2c2f36,
    tailColor: 0xc2c6cc,
    speed: 2.55,
    fleeSpeed: 5.4,
    hopAmp: 0.18,
    hopFreq: 7.2,
  },
  fox: {
    id: 'fox',
    name: '여우',
    bodyColor: 0xd97336,
    accentColor: 0xfaf2e8,
    tailColor: 0x2b2420,
    speed: 3.25,
    fleeSpeed: 6.6,
    hopAmp: 0.24,
    hopFreq: 8.0,
  },
};

const SPECIES_ORDER = ['rabbit', 'raccoon', 'fox'];

/**
 * Non-Combat Dusk/Night Wildlife System (산토끼 · 너구리 · 여우).
 * Zero combat, zero HP, zero player damage.
 * Cute low-poly critters approach farm crops at dusk/night:
 *  - Blocked 100% by `fence` tiles/enclosures or `scarecrow` (radius 5 tiles).
 *  - Scared away immediately if the player walks within 5.5u.
 *  - Can only gently nibble at most 1-2 UNPROTECTED crop tiles per night.
 */
export class WildlifeManager {
  constructor(worldRoot, terrain, tileGrid, parcelSystem, callbacks = {}) {
    this.worldRoot = worldRoot;
    this.terrain = terrain;
    this.tileGrid = tileGrid;
    this.parcelSystem = parcelSystem;
    this.callbacks = callbacks || {};

    this.group = new THREE.Group();
    this.group.name = 'wildlife_critters';
    this.worldRoot.add(this.group);

    this.critters = [];
    this._spawnCooldown = 6.0;
    this._speciesCursor = 0;
    this._lastSpawnAngle = null;
    this._activePhase = 'day';

    // Per-night tracking (reset on morning/new day)
    this.nightRaidCount = 0;
    this.nightBlockedByFence = 0;
    this.nightBlockedByScarecrow = 0;
    this.nightRaidedItems = [];
    this._lastNoticeAt = 0;
  }

  resetNightCounters() {
    this.nightRaidCount = 0;
    this.nightBlockedByFence = 0;
    this.nightBlockedByScarecrow = 0;
    this.nightRaidedItems = [];
  }

  _buildCritterMesh(speciesId) {
    const spec = SPECIES_DEFS[speciesId] || SPECIES_DEFS.rabbit;
    const root = new THREE.Group();
    const matBody = new THREE.MeshStandardMaterial({
      color: spec.bodyColor,
      flatShading: true,
      roughness: 0.85,
    });
    const matAccent = new THREE.MeshStandardMaterial({
      color: spec.accentColor,
      flatShading: true,
      roughness: 0.82,
    });
    const matTail = new THREE.MeshStandardMaterial({
      color: spec.tailColor,
      flatShading: true,
      roughness: 0.88,
    });
    const matEye = new THREE.MeshBasicMaterial({ color: 0x1b1f26 });

    if (speciesId === 'rabbit') {
      const body = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), matBody);
      body.scale.set(0.88, 0.78, 1.18);
      body.position.set(0, 0.28, 0);
      body.castShadow = true;
      root.add(body);

      const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), matBody);
      head.position.set(0, 0.52, 0.34);
      head.castShadow = true;
      root.add(head);

      for (const sx of [-0.09, 0.09]) {
        const ear = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.38, 0.1), matBody);
        ear.position.set(sx, 0.82, 0.3);
        ear.rotation.x = -0.18;
        ear.rotation.z = sx < 0 ? 0.14 : -0.14;
        root.add(ear);

        const inner = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.26, 0.03), matAccent);
        inner.position.set(sx, 0.81, 0.35);
        inner.rotation.x = -0.18;
        root.add(inner);

        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 5), matEye);
        eye.position.set(sx * 1.35, 0.55, 0.54);
        root.add(eye);
      }

      const tail = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 5), matTail);
      tail.position.set(0, 0.28, -0.4);
      root.add(tail);
    } else if (speciesId === 'raccoon') {
      const body = new THREE.Mesh(new THREE.DodecahedronGeometry(0.38, 0), matBody);
      body.scale.set(1.0, 0.8, 1.24);
      body.position.set(0, 0.34, 0);
      body.castShadow = true;
      root.add(body);

      const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), matBody);
      head.scale.set(1.08, 0.88, 0.96);
      head.position.set(0, 0.52, 0.42);
      head.castShadow = true;
      root.add(head);

      // Cute bandit mask
      const mask = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.16), matAccent);
      mask.position.set(0, 0.54, 0.59);
      root.add(mask);

      const snout = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.22, 5), matTail);
      snout.rotation.x = Math.PI / 2;
      snout.position.set(0, 0.47, 0.68);
      root.add(snout);

      for (const sx of [-0.16, 0.16]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.16, 4), matAccent);
        ear.position.set(sx, 0.78, 0.38);
        root.add(ear);

        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 5), matEye);
        eye.position.set(sx * 0.75, 0.55, 0.68);
        root.add(eye);
      }

      // Striped bushy tail
      const tail1 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.32, 6), matAccent);
      tail1.rotation.x = -Math.PI * 0.38;
      tail1.position.set(0, 0.36, -0.52);
      root.add(tail1);
      const tail2 = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.28, 6), matTail);
      tail2.rotation.x = -Math.PI * 0.38;
      tail2.position.set(0, 0.46, -0.74);
      root.add(tail2);
    } else {
      // Fox
      const body = new THREE.Mesh(new THREE.DodecahedronGeometry(0.35, 0), matBody);
      body.scale.set(0.84, 0.78, 1.32);
      body.position.set(0, 0.38, 0);
      body.castShadow = true;
      root.add(body);

      const chest = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), matAccent);
      chest.position.set(0, 0.36, 0.32);
      root.add(chest);

      const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), matBody);
      head.position.set(0, 0.58, 0.46);
      head.castShadow = true;
      root.add(head);

      const snout = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.28, 5), matAccent);
      snout.rotation.x = Math.PI / 2;
      snout.position.set(0, 0.52, 0.74);
      root.add(snout);

      for (const sx of [-0.14, 0.14]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.24, 4), matBody);
        ear.position.set(sx, 0.86, 0.42);
        root.add(ear);

        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 5), matEye);
        eye.position.set(sx * 0.85, 0.62, 0.69);
        root.add(eye);
      }

      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.62, 6), matBody);
      tail.rotation.x = -Math.PI * 0.42;
      tail.position.set(0, 0.42, -0.62);
      root.add(tail);

      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 5), matAccent);
      tip.position.set(0, 0.52, -0.9);
      root.add(tip);
    }

    return root;
  }

  _pickSpawnSpotAround(targetX, targetZ, playerPos) {
    // Pick a truly randomized 360-deg starting direction (and rotate away from the previous spawn
    // direction by 110~250 deg so critters approach naturally from all compass directions!)
    const startAngle =
      this._lastSpawnAngle === null
        ? Math.random() * Math.PI * 2
        : this._lastSpawnAngle + (Math.PI * 0.62 + Math.random() * Math.PI * 0.76);

    // Shuffle 16 sector offsets around startAngle (sector 0 tested first for anti-repeat variety)
    const offsets = [0];
    const rest = [];
    for (let i = 1; i < 16; i++) rest.push(i);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    offsets.push(...rest);

    for (const sector of offsets) {
      const angle = startAngle + (Math.PI * 2 * sector) / 16 + (Math.random() - 0.5) * 0.28;
      const dist = 18 + Math.random() * 12;
      const x = targetX + Math.cos(angle) * dist;
      const z = targetZ + Math.sin(angle) * dist;
      if (Math.hypot(x - playerPos.x, z - playerPos.z) < 10.5) continue;
      const wInfo = this.terrain.getWaterInfo(x, z);
      if (wInfo.submerged || wInfo.groundY < -0.15) continue;
      if (this.terrain.getSlopeDeg(x, z) > 22) continue;
      if (this.tileGrid.isFenceAtWorld(x, z)) continue;
      // Never spawn INSIDE a closed fenced farm enclosure!
      const tx = Math.floor(x / TILE_SIZE);
      const tz = Math.floor(z / TILE_SIZE);
      if (this.tileGrid._isInsideClosedFenceEnclosure?.(tx, tz)) continue;
      this._lastSpawnAngle = angle;
      return { x, z, angle };
    }
    return null;
  }

  spawnCritterNearTarget(targetCrop, playerPos, forcedSpecies = null, forcedPos = null) {
    if (this.critters.length >= MAX_ACTIVE_CRITTERS) return null;
    if (!targetCrop) return null;
    const speciesId = forcedSpecies || SPECIES_ORDER[this._speciesCursor++ % SPECIES_ORDER.length];
    const spec = SPECIES_DEFS[speciesId] || SPECIES_DEFS.rabbit;
    const pos = forcedPos || this._pickSpawnSpotAround(targetCrop.wx, targetCrop.wz, playerPos);
    if (!pos) return null;

    const mesh = this._buildCritterMesh(speciesId);
    const y = this.terrain.getGroundHeight(pos.x, pos.z);
    mesh.position.set(pos.x, y, pos.z);
    this.group.add(mesh);

    const critter = {
      id: `${speciesId}_${Math.floor(performance.now())}_${Math.random().toString(36).slice(2, 6)}`,
      speciesId,
      name: spec.name,
      spec,
      mesh,
      x: pos.x,
      z: pos.z,
      yaw: Math.atan2(targetCrop.wx - pos.x, targetCrop.wz - pos.z),
      target: targetCrop,
      state: 'approach', // 'approach' | 'detour' | 'sniff_blocked' | 'nibble' | 'flee'
      detourTarget: null,
      detourAttempts: 0,
      detourTimer: 0,
      stateTimer: 0,
      animPhase: Math.random() * Math.PI * 2,
      fleeDirX: 0,
      fleeDirZ: 1,
      blockedReason: null,
      notified: false,
      life: 0,
    };
    this.critters.push(critter);
    return critter;
  }

  _startFlee(c, awayFromX, awayFromZ, reason = '') {
    if (c.state === 'flee') return;
    const dx = c.x - awayFromX;
    const dz = c.z - awayFromZ;
    const len = Math.hypot(dx, dz) || 1;
    c.fleeDirX = dx / len;
    c.fleeDirZ = dz / len;
    c.state = 'flee';
    c.stateTimer = 0;
    if (reason === 'player' && !c.notified) {
      c.notified = true;
      const y = this.terrain.getGroundHeight(c.x, c.z);
      this.callbacks.onPlayerScare?.(c, y);
    }
  }

  _emitBlockedNotice(c, label) {
    if (c.notified) return;
    c.notified = true;
    const now = performance.now();
    const y = this.terrain.getGroundHeight(c.x, c.z);
    if (now - this._lastNoticeAt > 1800) {
      this._lastNoticeAt = now;
      this.callbacks.onBlocked?.(c, label, y);
    }
  }

  /**
   * Scans perpendicular to the hit fence within +-4 tiles for an open non-fence gap
   * so critters naturally try to go around incomplete fences instead of instantly giving up.
   */
  _findFenceDetourWaypoint(c, fenceHit, tgt) {
    if (!fenceHit || !tgt) return null;
    const dx = tgt.wx - c.x;
    const dz = tgt.wz - c.z;
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len;
    const fz = dz / len;
    // Perpendicular unit vector
    const px = -fz;
    const pz = fx;
    const maxScanTiles = 4;

    let best = null;
    let bestScore = Infinity;

    for (let offset = 1; offset <= maxScanTiles; offset++) {
      for (const side of [-1, 1]) {
        const gapX = fenceHit.wx + px * (offset * TILE_SIZE * side);
        const gapZ = fenceHit.wz + pz * (offset * TILE_SIZE * side);
        const [gx, gz] = [Math.floor(gapX / TILE_SIZE), Math.floor(gapZ / TILE_SIZE)];
        if (this.tileGrid.isFenceTile(gx, gz)) continue;
        // Skip water tiles
        if (this.terrain?.getWaterInfo?.(gapX, gapZ)?.submerged) continue;
        // Waypoint just past the fence plane through the gap
        const pastX = gapX + fx * (TILE_SIZE * 0.9);
        const pastZ = gapZ + fz * (TILE_SIZE * 0.9);
        if (this.tileGrid.isFenceAtWorld(pastX, pastZ)) continue;
        if (this.terrain?.getWaterInfo?.(pastX, pastZ)?.submerged) continue;
        // Ensure path from critter -> gap doesn't immediately hit another fence
        if (this.tileGrid.findFenceOnSegment(c.x, c.z, gapX, gapZ)) continue;
        const score = Math.hypot(gapX - c.x, gapZ - c.z) + Math.hypot(tgt.wx - pastX, tgt.wz - pastZ) * 0.5;
        if (score < bestScore) {
          bestScore = score;
          best = { x: pastX, z: pastZ, gapX, gapZ };
        }
      }
      if (best) break;
    }
    return best;
  }

  _disposeCritter(c) {
    this.group.remove(c.mesh);
    c.mesh.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
  }

  clearAll() {
    for (const c of this.critters) this._disposeCritter(c);
    this.critters = [];
  }

  update(dt, elapsedTime, phaseInfo, playerPos, paused = false) {
    if (paused || dt <= 0) return;
    const phase = phaseInfo?.phase || 'day';
    const isWildlifeTime = phase === 'dusk' || phase === 'night';

    // When daytime arrives, gently send any lingering critters home
    if (!isWildlifeTime && this._activePhase !== phase) {
      for (const c of this.critters) {
        this._startFlee(c, c.target?.wx ?? playerPos.x, c.target?.wz ?? playerPos.z, 'morning');
      }
    }
    this._activePhase = phase;

    // Periodic dusk/night spawn if crops exist and under cap
    if (isWildlifeTime && this.critters.length < MAX_ACTIVE_CRITTERS) {
      this._spawnCooldown -= dt;
      if (this._spawnCooldown <= 0) {
        this._spawnCooldown = 18 + Math.random() * 10;
        const candidates = this.tileGrid.getWildlifeCandidateCrops(true);
        if (candidates.length > 0) {
          // Prefer crops near the player (within 52u) so encounters feel alive & fair
          const nearby = candidates.filter((c) => Math.hypot(c.wx - playerPos.x, c.wz - playerPos.z) <= 52);
          const pool = nearby.length > 0 ? nearby : candidates;
          const pick = pool[Math.floor(Math.random() * pool.length)];
          this.spawnCritterNearTarget(pick, playerPos);
        }
      }
    }

    // Step critters
    const keep = [];
    for (const c of this.critters) {
      c.life += dt;
      c.stateTimer += dt;
      const spec = c.spec;
      let movingSpeed = 0;

      if (c.state !== 'flee') {
        // Player proximity startles wildlife immediately (non-combat!)
        const distPlayer = Math.hypot(c.x - playerPos.x, c.z - playerPos.z);
        if (distPlayer < SCARE_PLAYER_RADIUS) {
          this._startFlee(c, playerPos.x, playerPos.z, 'player');
        }
      }

      if (c.state === 'approach') {
        const tgt = c.target;
        if (!tgt) {
          this._startFlee(c, playerPos.x, playerPos.z, 'none');
        } else {
          // Re-check live protection (e.g. if player just placed a scarecrow or fence!)
          const prot = this.tileGrid.isCropProtectedFromWildlife(tgt.tx, tgt.tz);
          const dx = tgt.wx - c.x;
          const dz = tgt.wz - c.z;
          const dist = Math.hypot(dx, dz);

          // Scarecrow check: stops & turns back at radius boundary!
          if (prot.protected && prot.reason === 'scarecrow' && prot.defender) {
            const scDist = Math.hypot(c.x - prot.defender.wx, c.z - prot.defender.wz);
            if (scDist <= SCARECROW_PROTECT_RADIUS * TILE_SIZE + 0.6) {
              c.state = 'sniff_blocked';
              c.stateTimer = 0;
              c.blockedReason = '허수아비';
              this.nightBlockedByScarecrow++;
              this._emitBlockedNotice(c, '허수아비');
            }
          }

          if (c.state === 'approach') {
            const dirX = dist > 0.01 ? dx / dist : 0;
            const dirZ = dist > 0.01 ? dz / dist : 1;
            const step = spec.speed * dt;
            const nextX = c.x + dirX * step;
            const nextZ = c.z + dirZ * step;

            // Hard fence barrier check — wildlife NEVER crosses fence tiles,
            // but tries to detour around gaps within +-4 tiles if the field is NOT fully enclosed!
            const fenceHit = this.tileGrid.findFenceOnSegment(c.x, c.z, nextX + dirX * 1.1, nextZ + dirZ * 1.1);
            if (fenceHit) {
              const detour =
                !prot.protected && c.detourAttempts < 2
                  ? this._findFenceDetourWaypoint(c, fenceHit, tgt)
                  : null;
              if (detour) {
                c.state = 'detour';
                c.detourTarget = detour;
                c.detourAttempts += 1;
                c.detourTimer = 0;
                c.stateTimer = 0;
              } else {
                c.state = 'sniff_blocked';
                c.stateTimer = 0;
                c.blockedReason = '울타리';
                this.nightBlockedByFence++;
                this._emitBlockedNotice(c, '울타리');
              }
            } else if (prot.protected && dist <= 3.6) {
              const label = prot.label || '울타리';
              c.state = 'sniff_blocked';
              c.stateTimer = 0;
              c.blockedReason = label;
              if (label === '허수아비') this.nightBlockedByScarecrow++;
              else this.nightBlockedByFence++;
              this._emitBlockedNotice(c, label);
            } else if (dist <= 1.35) {
              c.state = 'nibble';
              c.stateTimer = 0;
            } else {
              c.x = nextX;
              c.z = nextZ;
              c.yaw = Math.atan2(dirX, dirZ);
              movingSpeed = spec.speed;
            }
          }
        }
      } else if (c.state === 'detour') {
        c.detourTimer += dt;
        const wp = c.detourTarget;
        if (!wp || c.detourTimer > 4.2) {
          c.detourTarget = null;
          c.state = 'sniff_blocked';
          c.stateTimer = 0;
          c.blockedReason = '울타리';
          this.nightBlockedByFence++;
          this._emitBlockedNotice(c, '울타리');
        } else {
          const ddx = wp.x - c.x;
          const ddz = wp.z - c.z;
          const ddist = Math.hypot(ddx, ddz);
          if (ddist <= 0.9) {
            c.detourTarget = null;
            c.state = 'approach';
            c.stateTimer = 0;
          } else {
            const dirX = ddx / ddist;
            const dirZ = ddz / ddist;
            const step = spec.speed * dt;
            const nx = c.x + dirX * step;
            const nz = c.z + dirZ * step;
            if (
              this.tileGrid.findFenceOnSegment(c.x, c.z, nx + dirX * 0.8, nz + dirZ * 0.8) ||
              this.terrain?.getWaterInfo?.(nx, nz)?.submerged
            ) {
              c.detourTarget = null;
              c.state = 'sniff_blocked';
              c.stateTimer = 0;
              c.blockedReason = '울타리';
              this.nightBlockedByFence++;
              this._emitBlockedNotice(c, '울타리');
            } else {
              c.x = nx;
              c.z = nz;
              c.yaw = Math.atan2(dirX, dirZ);
              movingSpeed = spec.speed;
            }
          }
        }
      } else if (c.state === 'sniff_blocked') {
        if (c.stateTimer >= 1.9) {
          this._startFlee(c, c.target?.wx ?? c.x, c.target?.wz ?? c.z, 'blocked');
        }
      } else if (c.state === 'nibble') {
        if (c.stateTimer >= 1.45) {
          if (this.nightRaidCount < MAX_RAIDS_PER_NIGHT && c.target) {
            const raid = this.tileGrid.applyWildlifeRaidToTile(c.target.tx, c.target.tz);
            if (raid.ok) {
              this.nightRaidCount++;
              this.nightRaidedItems.push(raid.label);
              const wy = this.terrain.getGroundHeight(c.x, c.z);
              this.callbacks.onRaid?.(c, raid, wy);
            } else if (raid.reason === 'protected') {
              const label = raid.protection?.label || '울타리';
              if (label === '허수아비') this.nightBlockedByScarecrow++;
              else this.nightBlockedByFence++;
              this._emitBlockedNotice(c, label);
            }
          }
          this._startFlee(c, c.target?.wx ?? c.x, c.target?.wz ?? c.z, 'done');
        }
      } else if (c.state === 'flee') {
        const step = spec.fleeSpeed * dt;
        c.x += c.fleeDirX * step;
        c.z += c.fleeDirZ * step;
        c.yaw = Math.atan2(c.fleeDirX, c.fleeDirZ);
        movingSpeed = spec.fleeSpeed;
        const farFromPlayer = Math.hypot(c.x - playerPos.x, c.z - playerPos.z) > 44;
        if (farFromPlayer || c.stateTimer > 8.5) {
          this._disposeCritter(c);
          continue;
        }
      }

      // Ground seat & lively low-poly hop animation
      const gy = this.terrain.getGroundHeight(c.x, c.z);
      let hopY = 0;
      let pitch = 0;
      if (movingSpeed > 0.1) {
        hopY = Math.abs(Math.sin(elapsedTime * spec.hopFreq + c.animPhase)) * spec.hopAmp;
        pitch = Math.sin(elapsedTime * spec.hopFreq + c.animPhase) * 0.12;
      } else if (c.state === 'sniff_blocked' || c.state === 'nibble') {
        pitch = 0.22 + Math.sin(elapsedTime * 11.0 + c.animPhase) * 0.1;
      }
      c.mesh.position.set(c.x, gy + hopY, c.z);
      c.mesh.rotation.set(pitch, c.yaw, 0);
      keep.push(c);
    }

    this.critters = keep;
  }

  /**
   * Resolves light overnight wildlife activity when sleeping to the next morning.
   * Protected crops (fence enclosure/line or scarecrow radius 5) are 100% safe!
   * Unprotected crops risk losing at most 1-2 tiles total per night (including live dusk/night raids).
   */
  resolveOvernightRaid(day = 1, options = {}) {
    const candidates = this.tileGrid.getWildlifeCandidateCrops(true);
    const protectedCrops = candidates.filter((c) => c.protection.protected);
    const unprotectedCrops = candidates.filter((c) => !c.protection.protected);

    const hasFenceProt =
      this.nightBlockedByFence > 0 ||
      protectedCrops.some((c) => c.protection.reason === 'fence_enclosure' || c.protection.reason === 'fence_line');
    const hasScarecrowProt =
      this.nightBlockedByScarecrow > 0 ||
      protectedCrops.some((c) => c.protection.reason === 'scarecrow');

    const blockedBy =
      hasFenceProt && hasScarecrowProt
        ? 'both'
        : hasScarecrowProt
          ? 'scarecrow'
          : hasFenceProt
            ? 'fence'
            : null;
    const blockedByLabel =
      blockedBy === 'both'
        ? '울타리/허수아비'
        : blockedBy === 'scarecrow'
          ? '허수아비'
          : blockedBy === 'fence'
            ? '울타리'
            : null;

    let raidedCount = this.nightRaidCount;
    const raidedItems = [...this.nightRaidedItems];
    const remainingBudget = Math.max(0, MAX_RAIDS_PER_NIGHT - raidedCount);

    // Deterministic gentle chance when unprotected ripe crops exist
    const chance = Number.isFinite(options.forceChance) ? options.forceChance : 0.55;
    const roll = ((Math.abs(day * 97 + candidates.length * 31) % 100) / 100);

    if (remainingBudget > 0 && unprotectedCrops.length > 0 && roll < chance) {
      // Prefer ripe unprotected crops first
      const ripeUnprot = unprotectedCrops.filter((c) => c.ripe);
      const pool = ripeUnprot.length > 0 ? ripeUnprot : unprotectedCrops;
      const raidTargetCount = Math.min(remainingBudget, pool.length >= 6 ? 2 : 1, pool.length);

      for (let i = 0; i < raidTargetCount; i++) {
        const pick = pool[i];
        const res = this.tileGrid.applyWildlifeRaidToTile(pick.tx, pick.tz);
        if (res.ok) {
          raidedCount++;
          raidedItems.push(res.label);
        }
      }
    }

    const liveBlockedCount = this.nightBlockedByFence + this.nightBlockedByScarecrow;
    let status = 'none';
    let summaryText = '';
    if (raidedCount > 0) {
      status = 'raided';
      summaryText = `밤사이 들짐승 서리 ${raidedCount}칸 (울타리/허수아비로 예방)`;
    } else if (protectedCrops.length > 0 || liveBlockedCount > 0) {
      status = 'defended';
      summaryText = `${blockedByLabel || '울타리/허수아비'} 방어 성공 (보호 작물 ${protectedCrops.length}칸 무사)`;
    } else if (candidates.length > 0) {
      status = 'peaceful';
      summaryText = '간밤 들짐승 출현 없음 (미보호 밭에 울타리·허수아비 권장)';
    }

    // Clear active critters & reset counters for the new morning
    this.clearAll();
    this.resetNightCounters();

    return {
      status,
      raidedCount,
      raidedItems,
      protectedCount: protectedCrops.length,
      unprotectedCount: unprotectedCrops.length,
      blockedBy,
      blockedByLabel,
      liveBlockedCount,
      summaryText,
    };
  }
}
