import * as THREE from 'three';
import { PLAYER_CONFIG, WORLD_CONFIG } from '../config/constants.js';

function flatMat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: 0.78,
    metalness: 0.08,
    ...extra,
  });
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Low-Poly Female Pioneer Character (Cleanly forked from legacy rig: zero combat/HP/stamina).
 * Features:
 *  - Smooth movement + jump + 35° uphill slowdown + exact 5.0u slope grounding
 *  - +35% speed boost while walking on player-placed stone_path tiles
 *  - Swappable 3D low-poly Hoe, Scythe, Pickaxe & Place tool models with swing animations
 */
export class Player {
  constructor(scene, terrain, collision, cameraController, tileGrid, audio = null) {
    this.scene = scene;
    this.terrain = terrain;
    this.collision = collision;
    this.cameraController = cameraController;
    this.tileGrid = tileGrid;
    this.audio = audio;

    this.position = new THREE.Vector3(-16, 2.2, -2.5);
    this.yaw = 0;
    this.vy = 0;
    this.isGrounded = true;
    this.onStonePath = false;

    this.activeToolId = 'hoe';
    this.isFishingPose = false;
    this.isFishingBite = false;
    this.isSwinging = false;
    this.swingTimer = 0;
    this.swingDuration = PLAYER_CONFIG.TOOL_SWING_DURATION;
    this.swingKind = 'hoe';

    this.runCycle = 0;
    this.ponytailTime = 0;
    this.ponytailAngleX = 0.12;
    this.ponytailAngleZ = 0;

    this._moveDirTmp = new THREE.Vector3();
    this._fwdTmp = new THREE.Vector3();
    this._rightTmp = new THREE.Vector3();

    this._buildRig();
    this.setEquippedTool('hoe');
  }

  _buildRig() {
    this.root = new THREE.Group();
    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    const ivoryMat = flatMat(0xf4efe4);
    const navyMat = flatMat(0x2d4e73);
    const tightsMat = flatMat(0x2b3140);
    const bootMat = flatMat(0x523b2e);
    const skinMat = flatMat(0xf6d8bf);
    const hairMat = flatMat(0xf0cf74, { roughness: 0.72 });
    const hairShadeMat = flatMat(0xe0bc5c, { roughness: 0.74 });
    const ribbonMat = flatMat(0x3a648f);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1b263b });
    const goldMat = flatMat(0xdfb85b, { metalness: 0.3, roughness: 0.4 });
    const woodMat = flatMat(0x7d5a3b);
    const ironMat = flatMat(0x9aa6b2, { metalness: 0.45, roughness: 0.38 });

    // Legs & Boots
    const buildLeg = (side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.1, 0.56, 0);
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.34, 6), tightsMat);
      thigh.position.y = -0.17;
      pivot.add(thigh);
      const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.068, 0.24, 6), bootMat);
      boot.position.y = -0.44;
      boot.castShadow = true;
      pivot.add(boot);
      const bootTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.067, 0.065, 0.036, 6), goldMat);
      bootTrim.position.y = -0.325;
      pivot.add(bootTrim);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.14), bootMat);
      shoe.position.set(0, -0.52, 0.032);
      pivot.add(shoe);
      this.bodyGroup.add(pivot);
      return pivot;
    };
    this.leftLeg = buildLeg(-1);
    this.rightLeg = buildLeg(1);

    // Skirt, Belt & Tunic
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.365, 0.42, 8), navyMat);
    skirt.position.y = 0.65;
    skirt.castShadow = true;
    this.bodyGroup.add(skirt);

    const skirtHem = new THREE.Mesh(new THREE.CylinderGeometry(0.352, 0.376, 0.048, 8), goldMat);
    skirtHem.position.y = 0.46;
    this.bodyGroup.add(skirtHem);

    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.165, 0.075, 8), bootMat);
    belt.position.y = 0.87;
    this.bodyGroup.add(belt);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.075, 0.04), goldMat);
    buckle.position.set(0, 0.87, 0.16);
    this.bodyGroup.add(buckle);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.15, 0.34, 8), ivoryMat);
    torso.scale.set(1.06, 1, 0.78);
    torso.position.y = 1.06;
    torso.castShadow = true;
    this.bodyGroup.add(torso);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.23, 0.09, 8), navyMat);
    collar.scale.set(1.05, 1, 0.84);
    collar.position.y = 1.21;
    this.bodyGroup.add(collar);

    const brooch = new THREE.Mesh(new THREE.OctahedronGeometry(0.052, 0), goldMat);
    brooch.position.set(0, 1.19, 0.185);
    this.bodyGroup.add(brooch);

    this.cloak = new THREE.Group();
    this.cloak.position.set(0, 1.22, -0.13);
    this.cloak.rotation.x = 0.16;
    const capeBody = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.045), navyMat);
    capeBody.position.set(0, -0.18, -0.02);
    capeBody.castShadow = true;
    this.cloak.add(capeBody);
    const capeTrim = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.036, 0.05), goldMat);
    capeTrim.position.set(0, -0.35, -0.02);
    this.cloak.add(capeTrim);
    this.bodyGroup.add(this.cloak);

    // Head & Hair
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.078, 0.12, 6), skinMat);
    neck.position.y = 1.28;
    this.bodyGroup.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), skinMat);
    head.position.y = 1.5;
    head.castShadow = true;
    this.bodyGroup.add(head);

    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.066, 0.028), eyeMat);
    eyeL.position.set(-0.082, 1.49, 0.222);
    this.bodyGroup.add(eyeL);
    const eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.066, 0.028), eyeMat);
    eyeR.position.set(0.082, 1.49, 0.222);
    this.bodyGroup.add(eyeR);

    const hairTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.264, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairMat
    );
    hairTop.position.set(0, 1.525, -0.01);
    this.bodyGroup.add(hairTop);

    const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.254, 10, 8), hairMat);
    hairBack.position.set(0, 1.495, -0.048);
    this.bodyGroup.add(hairBack);

    const bangMid = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.095, 0.07), hairMat);
    bangMid.position.set(0, 1.645, 0.218);
    bangMid.rotation.x = 0.24;
    this.bodyGroup.add(bangMid);

    const bangL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.115, 0.07), hairShadeMat);
    bangL.position.set(-0.132, 1.622, 0.2);
    bangL.rotation.set(0.2, -0.32, 0.14);
    this.bodyGroup.add(bangL);

    const bangR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.115, 0.07), hairShadeMat);
    bangR.position.set(0.132, 1.622, 0.2);
    bangR.rotation.set(0.2, 0.32, -0.14);
    this.bodyGroup.add(bangR);

    const lockGeom = new THREE.CylinderGeometry(0.046, 0.022, 0.28, 5);
    const lockL = new THREE.Mesh(lockGeom, hairShadeMat);
    lockL.position.set(-0.215, 1.39, 0.095);
    lockL.rotation.set(0.1, 0, 0.12);
    this.bodyGroup.add(lockL);
    const lockR = new THREE.Mesh(lockGeom, hairShadeMat);
    lockR.position.set(0.215, 1.39, 0.095);
    lockR.rotation.set(0.1, 0, -0.12);
    this.bodyGroup.add(lockR);

    // Ribbon & Ponytail
    const ribbonGroup = new THREE.Group();
    ribbonGroup.position.set(0, 1.5, -0.285);
    const bowWingGeom = new THREE.ConeGeometry(0.068, 0.16, 4);
    const bowL = new THREE.Mesh(bowWingGeom, ribbonMat);
    bowL.rotation.z = -Math.PI / 2;
    bowL.position.set(-0.085, 0, 0);
    ribbonGroup.add(bowL);
    const bowR = new THREE.Mesh(bowWingGeom, ribbonMat);
    bowR.rotation.z = Math.PI / 2;
    bowR.position.set(0.085, 0, 0);
    ribbonGroup.add(bowR);
    ribbonGroup.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.044, 0), goldMat));
    this.bodyGroup.add(ribbonGroup);

    this.ponytailPivot = new THREE.Group();
    this.ponytailPivot.position.set(0, 1.49, -0.295);
    this.bodyGroup.add(this.ponytailPivot);

    const tailSeg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.115, 0.24, 7), hairMat);
    tailSeg1.position.set(0, -0.105, -0.055);
    tailSeg1.rotation.x = 0.36;
    this.ponytailPivot.add(tailSeg1);

    this.ponytailMidPivot = new THREE.Group();
    this.ponytailMidPivot.position.set(0, -0.21, -0.105);
    this.ponytailPivot.add(this.ponytailMidPivot);

    const tailSeg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.072, 0.27, 7), hairMat);
    tailSeg2.position.set(0, -0.13, -0.025);
    tailSeg2.rotation.x = 0.14;
    this.ponytailMidPivot.add(tailSeg2);

    const tailTip = new THREE.Mesh(new THREE.ConeGeometry(0.072, 0.23, 7), hairShadeMat);
    tailTip.rotation.x = Math.PI - 0.12;
    tailTip.position.set(0, -0.36, -0.05);
    this.ponytailMidPivot.add(tailTip);

    // Arms & Swappable Tool Pivot
    const buildArm = (pivot) => {
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.23, 6), ivoryMat);
      upper.position.y = -0.115;
      pivot.add(upper);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.046, 0.18, 6), navyMat);
      cuff.position.y = -0.3;
      pivot.add(cuff);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.052, 6, 5), skinMat);
      hand.position.y = -0.415;
      pivot.add(hand);
    };

    this.leftShoulderPivot = new THREE.Group();
    this.leftShoulderPivot.position.set(-0.255, 1.2, 0);
    buildArm(this.leftShoulderPivot);
    this.bodyGroup.add(this.leftShoulderPivot);

    this.rightShoulderPivot = new THREE.Group();
    this.rightShoulderPivot.position.set(0.255, 1.2, 0);
    buildArm(this.rightShoulderPivot);
    this.bodyGroup.add(this.rightShoulderPivot);

    this.toolPivot = new THREE.Group();
    this.toolPivot.position.set(0, -0.42, 0.06);
    this.toolPivot.rotation.x = Math.PI * 0.42;
    this.rightShoulderPivot.add(this.toolPivot);

    // Build 4 lightweight tool meshes
    this.toolModels = {};

    // 1. Hoe
    const hoe = new THREE.Group();
    const hoeShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 1.25, 6), woodMat);
    hoeShaft.position.y = 0.45;
    hoe.add(hoeShaft);
    const hoeBlade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.34), ironMat);
    hoeBlade.position.set(0, 1.04, 0.14);
    hoeBlade.rotation.x = 0.25;
    hoe.add(hoeBlade);
    this.toolPivot.add(hoe);
    this.toolModels.hoe = hoe;

    // 2. Scythe
    const scythe = new THREE.Group();
    const scShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 1.32, 6), woodMat);
    scShaft.position.y = 0.48;
    scythe.add(scShaft);
    const scBlade = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.05), ironMat);
    scBlade.position.set(0.26, 1.1, 0.04);
    scBlade.rotation.z = -0.22;
    scythe.add(scBlade);
    this.toolPivot.add(scythe);
    this.toolModels.scythe = scythe;

    // 3. Pickaxe
    const pick = new THREE.Group();
    const pkShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.032, 1.22, 6), woodMat);
    pkShaft.position.y = 0.44;
    pick.add(pkShaft);
    const pkHead = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.11, 0.1), ironMat);
    pkHead.position.set(0, 1.02, 0);
    pick.add(pkHead);
    const pkTipL = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.22, 4), ironMat);
    pkTipL.rotation.z = Math.PI / 2;
    pkTipL.position.set(-0.42, 1.0, 0);
    pick.add(pkTipL);
    const pkTipR = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.22, 4), ironMat);
    pkTipR.rotation.z = -Math.PI / 2;
    pkTipR.position.set(0.42, 1.0, 0);
    pick.add(pkTipR);
    this.toolPivot.add(pick);
    this.toolModels.pickaxe = pick;

    // 4. Axe (woodcutting tool)
    const axe = new THREE.Group();
    const axShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 1.18, 6), woodMat);
    axShaft.position.y = 0.44;
    axe.add(axShaft);
    const axHead = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.24, 0.28), ironMat);
    axHead.position.set(0, 0.96, 0.1);
    axe.add(axHead);
    const axEdge = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.22, 4), flatMat(0xd5e2ec, { metalness: 0.5, roughness: 0.32 }));
    axEdge.rotation.x = Math.PI / 2;
    axEdge.scale.set(0.32, 1, 1.05);
    axEdge.position.set(0, 0.96, 0.24);
    axe.add(axEdge);
    this.toolPivot.add(axe);
    this.toolModels.axe = axe;

    // 5. Placement Pouch / Parcel Block
    const pouch = new THREE.Group();
    const bag = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), flatMat(0xd6a65a));
    bag.position.set(0, 0.16, 0.05);
    pouch.add(bag);
    this.toolPivot.add(pouch);
    this.toolModels.place = pouch;

    // 5. Fishing Rod (shown only while actively fishing at a pier)
    const rod = new THREE.Group();
    const rodGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.36, 6), flatMat(0x5c3e26));
    rodGrip.position.y = 0.18;
    rod.add(rodGrip);
    const rodShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.028, 1.85, 6), flatMat(0xb5864c));
    rodShaft.position.y = 1.2;
    rod.add(rodShaft);
    const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 8), ironMat);
    reel.rotation.z = Math.PI / 2;
    reel.position.set(0, 0.34, 0.055);
    rod.add(reel);
    this.rodTipAnchor = new THREE.Object3D();
    this.rodTipAnchor.position.set(0, 2.12, 0);
    rod.add(this.rodTipAnchor);
    rod.visible = false;
    this.toolPivot.add(rod);
    this.toolModels.fishing_rod = rod;

    this.scene.add(this.root);
  }

  /**
   * Returns the fishing rod tip position in worldRoot-local coordinates so the fishing line
   * attaches precisely to the wooden rod tip at every yaw & wobble frame.
   */
  getFishingRodTipLocal(target) {
    if (!this.rodTipAnchor) {
      return target.set(this.position.x, this.position.y + 1.9, this.position.z);
    }
    this.root.updateMatrixWorld(true);
    this.rodTipAnchor.getWorldPosition(target);
    if (this.scene) {
      target.sub(this.scene.position);
    }
    return target;
  }

  setEquippedTool(slotId) {
    this.activeToolId = slotId || 'barehand';
    if (this.isFishingPose) return;
    if (!slotId || slotId === 'barehand' || slotId === 'none') {
      for (const m of Object.values(this.toolModels)) {
        m.visible = false;
      }
      return;
    }
    const key =
      slotId === 'hoe' || slotId === 'scythe' || slotId === 'pickaxe' || slotId === 'axe'
        ? slotId
        : 'place';
    for (const [k, m] of Object.entries(this.toolModels)) {
      m.visible = k === key;
    }
  }

  setFishingPose(active, biting = false) {
    this.isFishingPose = Boolean(active);
    this.isFishingBite = Boolean(biting);
    if (this.isFishingPose) {
      for (const [k, m] of Object.entries(this.toolModels)) {
        m.visible = k === 'fishing_rod';
      }
    } else {
      this.setEquippedTool(this.activeToolId);
    }
  }

  triggerToolSwing(slotId) {
    this.isSwinging = true;
    this.swingTimer = 0;
    this.swingDuration = PLAYER_CONFIG.TOOL_SWING_DURATION;
    this.swingKind = slotId;
  }

  teleportTo(x, z) {
    this.vy = 0;
    this.isGrounded = true;
    const y = this.terrain.getHeight(x, z);
    this.position.set(x, y, z);
    this.root.position.copy(this.position);
  }

  tryJump() {
    if (!this.isGrounded) return false;
    this.vy = PLAYER_CONFIG.JUMP_VELOCITY;
    this.isGrounded = false;
    if (this.audio) this.audio.playJump();
    return true;
  }

  update(dt, input) {
    const forward = this.cameraController.getForwardXZ(this._fwdTmp);
    const right = this.cameraController.getRightXZ(this._rightTmp);
    const moveDir = this._moveDirTmp.set(0, 0, 0);

    if (input.forward) moveDir.add(forward);
    if (input.backward) moveDir.sub(forward);
    if (input.right) moveDir.add(right);
    if (input.left) moveDir.sub(right);
    if (input.analogX || input.analogY) {
      moveDir.addScaledVector(right, input.analogX || 0);
      moveDir.addScaledVector(forward, input.analogY || 0);
    }

    const moveMag = Math.min(1, moveDir.length());
    if (moveMag > 0.001) moveDir.divideScalar(moveDir.length());

    this.onStonePath = this.tileGrid ? this.tileGrid.isOnStonePath(this.position.x, this.position.z) : false;
    const pathMult = this.onStonePath ? PLAYER_CONFIG.PATH_SPEED_MULT : 1.0;

    let dx = 0;
    let dz = 0;

    if (moveMag > 0.001) {
      // Smooth 35 deg+ uphill slowdown (min 0.55x), zero wall blocking
      let climbSpeedMult = 1.0;
      if (this.isGrounded) {
        const probeDist = 1.2;
        const curH = this.terrain.getHeight(this.position.x, this.position.z);
        const aheadH = this.terrain.getHeight(
          this.position.x + moveDir.x * probeDist,
          this.position.z + moveDir.z * probeDist
        );
        const rise = aheadH - curH;
        if (rise > 0) {
          const uphillDeg = (Math.atan2(rise, probeDist) * 180) / Math.PI;
          if (uphillDeg >= 35) {
            const t = Math.min(1, (uphillDeg - 35) / 30);
            climbSpeedMult = 1 - t * 0.45;
          }
        }
      }

      const speed = PLAYER_CONFIG.MOVE_SPEED * pathMult * (0.45 + 0.55 * moveMag) * climbSpeedMult;
      dx = moveDir.x * speed * dt;
      dz = moveDir.z * speed * dt;

      const targetYaw = Math.atan2(moveDir.x, moveDir.z);
      this.yaw += wrapAngle(targetYaw - this.yaw) * Math.min(1, dt * 14);

      this.runCycle += dt * speed * 1.45;
      const swing = Math.sin(this.runCycle);
      this.leftLeg.rotation.x = swing * 0.55;
      this.rightLeg.rotation.x = -swing * 0.55;
      this.leftShoulderPivot.rotation.x = -swing * 0.35;
      if (!this.isSwinging) {
        this.rightShoulderPivot.rotation.set(swing * 0.25 - 0.15, 0, -0.1);
      }
      this.bodyGroup.position.y = Math.abs(Math.cos(this.runCycle)) * 0.075;
      this.cloak.rotation.x = 0.28 + Math.abs(swing) * 0.12;
    } else {
      const idleLerp = Math.min(1, dt * 10);
      this.leftLeg.rotation.x *= 1 - idleLerp;
      this.rightLeg.rotation.x *= 1 - idleLerp;
      this.leftShoulderPivot.rotation.x *= 1 - idleLerp;
      if (!this.isSwinging) {
        this.rightShoulderPivot.rotation.x = THREE.MathUtils.lerp(
          this.rightShoulderPivot.rotation.x,
          -0.15,
          idleLerp
        );
        this.rightShoulderPivot.rotation.y *= 1 - idleLerp;
        this.rightShoulderPivot.rotation.z = THREE.MathUtils.lerp(
          this.rightShoulderPivot.rotation.z,
          -0.12,
          idleLerp
        );
      }
      this.bodyGroup.position.y = Math.sin(performance.now() * 0.003) * 0.025;
      this.cloak.rotation.x = 0.14;
    }

    if (this.isFishingPose) {
      const wobble = this.isFishingBite ? Math.sin(performance.now() * 0.032) * 0.18 : Math.sin(performance.now() * 0.004) * 0.04;
      this.rightShoulderPivot.rotation.set(-0.92 + wobble, 0, -0.06);
      this.bodyGroup.rotation.y = 0;
    } else if (this.isSwinging) {
      this.swingTimer += dt;
      const p = Math.min(1, this.swingTimer / this.swingDuration);
      if (this.swingKind === 'scythe') {
        const sweep = THREE.MathUtils.lerp(-1.1, 1.3, p);
        this.rightShoulderPivot.rotation.set(-0.55, sweep, -0.35);
        this.bodyGroup.rotation.y = THREE.MathUtils.lerp(-0.25, 0.32, p);
      } else {
        // Overhead chop for Hoe / Pickaxe / Place
        const pitch = p < 0.35 ? THREE.MathUtils.lerp(-0.2, -1.75, p / 0.35) : THREE.MathUtils.lerp(-1.75, 0.55, (p - 0.35) / 0.65);
        this.rightShoulderPivot.rotation.set(pitch, 0, -0.1);
        this.bodyGroup.rotation.y = 0;
      }
      if (this.swingTimer >= this.swingDuration) {
        this.isSwinging = false;
        this.bodyGroup.rotation.y = 0;
      }
    } else {
      this.bodyGroup.rotation.y = 0;
    }

    const resolved = this.collision.resolveHorizontalMove(
      this.position.x,
      this.position.z,
      dx,
      dz,
      PLAYER_CONFIG.RADIUS
    );

    // Block walking off piers/shores into deep water (bridges & wooden piers remain freely walkable!)
    let nextX = resolved.x;
    let nextZ = resolved.z;
    if (!this._isBlockedWater(this.position.x, this.position.z) && this._isBlockedWater(nextX, nextZ)) {
      if (!this._isBlockedWater(nextX, this.position.z)) {
        nextZ = this.position.z;
      } else if (!this._isBlockedWater(this.position.x, nextZ)) {
        nextX = this.position.x;
      } else {
        nextX = this.position.x;
        nextZ = this.position.z;
      }
    }

    const groundY = this._sampleSupportGroundY(nextX, nextZ);
    if (!this.isGrounded) {
      this.vy -= WORLD_CONFIG.GRAVITY * dt;
      let nextY = this.position.y + this.vy * dt;
      if (nextY <= groundY) {
        nextY = groundY;
        this.vy = 0;
        this.isGrounded = true;
      }
      this.position.set(nextX, nextY, nextZ);
      this.leftLeg.rotation.x = 0.32;
      this.rightLeg.rotation.x = -0.25;
    } else if (groundY < this.position.y - 1.15) {
      this.isGrounded = false;
      this.vy = 0;
      this.position.set(nextX, this.position.y, nextZ);
    } else {
      this.position.set(nextX, groundY, nextZ);
    }

    this.root.position.copy(this.position);
    this.root.rotation.y = this.yaw;
    this._updatePonytail(dt, moveMag);
  }

  _isBlockedWater(x, z) {
    if (!this.terrain?.getWaterInfo) return false;
    if (this.terrain.getBridgeDeckHeight?.(x, z) > -100) return false;
    if (this.tileGrid?.getPierDeckHeight?.(x, z) > -100) return false;
    const wInfo = this.terrain.getWaterInfo(x, z);
    return Boolean(wInfo && wInfo.submerged);
  }

  _sampleSupportGroundY(px, pz) {
    const centerY = this.terrain.getHeight(px, pz);
    const r = PLAYER_CONFIG.RADIUS * 0.45;
    const hE = this.terrain.getHeight(px + r, pz);
    const hW = this.terrain.getHeight(px - r, pz);
    const hS = this.terrain.getHeight(px, pz + r);
    const hN = this.terrain.getHeight(px, pz - r);
    const maxEdgeY = Math.max(hE, hW, hS, hN);
    const diff = maxEdgeY - centerY;
    if (diff <= 0.02) return centerY;
    const blend = Math.min(1.0, diff / 0.14);
    return centerY + diff * (0.35 + 0.65 * blend);
  }

  _updatePonytail(dt, moveMag) {
    if (!this.ponytailPivot || !this.ponytailMidPivot) return;
    this.ponytailTime += dt;

    let targetX = 0.1 + Math.sin(this.ponytailTime * 2.2) * 0.035;
    let targetZ = Math.sin(this.ponytailTime * 1.45) * 0.04;

    if (this.isFishingPose) {
      const wobble = this.isFishingBite ? Math.sin(performance.now() * 0.032) * 0.18 : Math.sin(performance.now() * 0.004) * 0.04;
      this.rightShoulderPivot.rotation.set(-0.92 + wobble, 0, -0.06);
      this.bodyGroup.rotation.y = 0;
    } else if (this.isSwinging) {
      targetX = 0.45;
      targetZ = Math.sin(this.ponytailTime * 14) * 0.18;
    } else if (moveMag > 0.01) {
      targetX = 0.25 + moveMag * 0.46 + Math.abs(Math.cos(this.runCycle)) * 0.14;
      targetZ = Math.sin(this.runCycle) * 0.24 * moveMag;
    }
    if (!this.isGrounded) {
      targetX += Math.max(-0.3, Math.min(0.7, -this.vy * 0.07));
    }

    const follow = 1 - Math.exp(-12 * dt);
    this.ponytailAngleX += (targetX - this.ponytailAngleX) * follow;
    this.ponytailAngleZ += (targetZ - this.ponytailAngleZ) * follow;

    this.ponytailPivot.rotation.set(this.ponytailAngleX, 0, this.ponytailAngleZ);
    this.ponytailMidPivot.rotation.set(
      this.ponytailAngleX * 0.42 + Math.sin(this.ponytailTime * 4.5) * 0.04,
      0,
      this.ponytailAngleZ * 0.65
    );
  }
}
