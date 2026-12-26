import * as THREE from 'three';
import { WORLD_HALF, SEA_LEVEL, getTerrainHeight, getTerrainNormal } from './terrain.js';
import {
  BRIDGE_LOCAL,
  CITY_WORLD_CENTER,
  cityLocalToWorld,
  worldToCityLocal,
  tier1Y,
  tier2Y,
  tier3Y,
  cathedralY,
} from './cityLayout.js';

const WALK_SPEED = 8.4;
const SPRINT_SPEED = 16.2;
const JUMP_VELOCITY = 9.4;
const GRAVITY = 24.5;
const COYOTE_TIME = 0.11;
const CAMERA_LOOK_HEIGHT = 1.52;
const DEFAULT_CAM_DIST = 9.5;
const DEFAULT_CAM_HEIGHT = 4.2;

/**
 * Compute walkable surface height at world (x, z), taking into account
 * the main multi-arch stone bridge deck and mainland terrain/ocean floor.
 */
function sampleWalkHeight(wx, wz, seed) {
  let h = Math.max(SEA_LEVEL, getTerrainHeight(wx, wz, seed));
  const loc = worldToCityLocal(wx, wz);
  // Keep feet smoothly on the main SE city stone bridge deck (parabolic camber)
  if (
    Math.abs(loc.lx - BRIDGE_LOCAL.lx) <= BRIDGE_LOCAL.width * 0.5 + 0.6 &&
    loc.lz >= BRIDGE_LOCAL.zStart - 2 &&
    loc.lz <= BRIDGE_LOCAL.zEnd + 2
  ) {
    const t = THREE.MathUtils.clamp(
      (loc.lz - BRIDGE_LOCAL.zStart) / (BRIDGE_LOCAL.zEnd - BRIDGE_LOCAL.zStart),
      0,
      1
    );
    const deck = BRIDGE_LOCAL.deckY + Math.sin(t * Math.PI) * 0.35;
    if (deck > h) h = deck;
  }
  return h;
}

/**
 * Playable 3rd-person Ghibli / Mondstadt fantasy traveler character:
 * - Articulated tunic, flowing teal cape & scarf, leather backpack & belt pouch,
 *   expressive eyes, beret hat, boots, soft ground contact shadow, and warm belt lantern.
 * - WASD / Arrows move relative to camera yaw, Shift sprints, Space jumps.
 * - Camera smoothly follows player position while keeping full mouse OrbitControls rotation/zoom.
 */
export function createPlayerCharacter(scene, camera, controls, options = {}) {
  const getSeed = options.getSeed || (() => 4207);
  const onModeChange = options.onModeChange || null;
  let customGroundHeight = options.getGroundHeight || null;
  let customGroundNormal = options.getGroundNormal || null;
  let topdownLock = options.topdownLock || null;

  function queryGroundHeight(wx, wz, seed) {
    return customGroundHeight ? customGroundHeight(wx, wz, seed) : sampleWalkHeight(wx, wz, seed);
  }

  function queryGroundNormal(wx, wz, out, seed) {
    if (customGroundNormal) return customGroundNormal(wx, wz, out, seed);
    return getTerrainNormal(wx, wz, out, seed);
  }

  const group = new THREE.Group();
  group.name = 'playable_traveler_root';
  group.userData._skipBatch = true;
  scene.add(group);

  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  // Curated Ghibli / Mondstadt adventurer palette
  const matSkin = trackMat(new THREE.MeshStandardMaterial({ color: 0xf4cfb0, roughness: 0.72, metalness: 0.0 }));
  const matHair = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b2a22, roughness: 0.85, metalness: 0.0 }));
  const matTunic = trackMat(new THREE.MeshStandardMaterial({ color: 0xf1ead8, roughness: 0.82, metalness: 0.0 }));
  const matVest = trackMat(new THREE.MeshStandardMaterial({ color: 0x3f6250, roughness: 0.78, metalness: 0.05 }));
  const matCape = trackMat(new THREE.MeshStandardMaterial({ color: 0x2f7d6e, roughness: 0.76, metalness: 0.04, side: THREE.DoubleSide }));
  const matScarf = trackMat(new THREE.MeshStandardMaterial({ color: 0xd98a3b, roughness: 0.80, metalness: 0.0, side: THREE.DoubleSide }));
  const matLeather = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c3c28, roughness: 0.75, metalness: 0.08 }));
  const matPants = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b4640, roughness: 0.88, metalness: 0.0 }));
  const matBrass = trackMat(new THREE.MeshStandardMaterial({ color: 0xd6a84a, roughness: 0.35, metalness: 0.75 }));
  const matEye = trackMat(new THREE.MeshStandardMaterial({ color: 0x201815, roughness: 0.25, metalness: 0.1 }));
  const matBeltGlow = trackMat(new THREE.MeshStandardMaterial({
    color: 0xffdf99,
    emissive: new THREE.Color('#ffae42'),
    emissiveIntensity: 0.25,
    roughness: 0.25,
    metalness: 0.0,
  }));

  // Character body pivot (handles bobbing, landing squash, sprint lean)
  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'traveler_body_pivot';
  group.add(bodyPivot);

  // Soft ground contact shadow disc (always keeps traveler firmly grounded)
  const shadowGeo = trackGeo(new THREE.CircleGeometry(0.58, 18));
  shadowGeo.rotateX(-Math.PI * 0.5);
  const shadowMat = trackMat(new THREE.MeshBasicMaterial({
    color: 0x0b120e,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }));
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.name = 'traveler_contact_shadow';
  contactShadow.position.y = 0.04;
  scene.add(contactShadow);

  // --- Torso (tunic + vest + belt + buckle + belt lantern) ---
  const torso = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.29, 0.56, 10)), matTunic);
  torso.position.y = 0.94;
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyPivot.add(torso);

  const vest = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.252, 0.275, 0.40, 10)), matVest);
  vest.position.y = 0.98;
  vest.castShadow = true;
  bodyPivot.add(vest);

  const belt = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.282, 0.292, 0.085, 10)), matLeather);
  belt.position.y = 0.78;
  bodyPivot.add(belt);

  const buckle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.09, 0.06)), matBrass);
  buckle.position.set(0, 0.78, 0.275);
  bodyPivot.add(buckle);

  // Tiny leather adventurer backpack
  const pack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.38, 0.19)), matLeather);
  pack.position.set(0, 1.00, -0.26);
  pack.castShadow = true;
  bodyPivot.add(pack);

  const packBedroll = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.40, 8)), matScarf);
  packBedroll.rotation.z = Math.PI * 0.5;
  packBedroll.position.set(0, 1.22, -0.26);
  bodyPivot.add(packBedroll);

  // Tiny glowing belt lantern (emissive only, zero extra PointLight)
  const beltLamp = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.045, 0.04, 0.11, 6)), matBeltGlow);
  beltLamp.position.set(0.28, 0.72, 0.14);
  bodyPivot.add(beltLamp);
  const beltLampCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.06, 0.05, 6)), matBrass);
  beltLampCap.position.set(0.28, 0.79, 0.14);
  bodyPivot.add(beltLampCap);

  // --- Head + hair + eyes + adventurer beret ---
  const headPivot = new THREE.Group();
  headPivot.position.y = 1.28;
  bodyPivot.add(headPivot);

  const neck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.085, 0.10, 0.10, 8)), matSkin);
  neck.position.y = 0.01;
  headPivot.add(neck);

  const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.225, 14, 12)), matSkin);
  head.position.y = 0.22;
  head.castShadow = true;
  headPivot.add(head);

  // Eyes (facing +Z local forward)
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.028, 8, 8));
  const eyeL = new THREE.Mesh(eyeGeo, matEye);
  eyeL.position.set(-0.08, 0.22, 0.198);
  const eyeR = new THREE.Mesh(eyeGeo, matEye);
  eyeR.position.set(0.08, 0.22, 0.198);
  headPivot.add(eyeL, eyeR);

  // Hair cap + bangs
  const hairCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.236, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62)), matHair);
  hairCap.position.set(0, 0.235, -0.01);
  headPivot.add(hairCap);

  const hairBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.20, 0.16)), matHair);
  hairBack.position.set(0, 0.14, -0.15);
  headPivot.add(hairBack);

  // Stylish tilted traveler beret with brass pin
  const beret = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.26, 0.22, 0.11, 12)), matCape);
  beret.position.set(0.02, 0.42, -0.02);
  beret.rotation.z = -0.14;
  beret.rotation.x = -0.08;
  beret.castShadow = true;
  headPivot.add(beret);

  const beretPin = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.036, 8, 8)), matBrass);
  beretPin.position.set(-0.14, 0.44, 0.14);
  headPivot.add(beretPin);

  // --- Scarf collar + trailing ribbon ---
  const scarfCollar = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.195, 0.055, 8, 14)), matScarf);
  scarfCollar.rotation.x = Math.PI * 0.5;
  scarfCollar.position.y = 1.24;
  bodyPivot.add(scarfCollar);

  const scarfPivot = new THREE.Group();
  scarfPivot.position.set(0.06, 1.22, -0.18);
  bodyPivot.add(scarfPivot);
  const scarfTailGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.48, 0.025));
  scarfTailGeo.translate(0, -0.24, 0);
  const scarfTail = new THREE.Mesh(scarfTailGeo, matScarf);
  scarfTail.rotation.x = 0.28;
  scarfPivot.add(scarfTail);

  // --- Flowing cape ---
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 1.22, -0.15);
  bodyPivot.add(capePivot);
  const capeGeo = trackGeo(new THREE.PlaneGeometry(0.56, 0.68, 2, 3));
  capeGeo.translate(0, -0.34, 0);
  // Slight flare toward hem
  const cPos = capeGeo.getAttribute('position');
  for (let i = 0; i < cPos.count; i++) {
    const y = cPos.getY(i);
    const t = Math.max(0, Math.min(1, -y / 0.68));
    cPos.setX(i, cPos.getX(i) * (0.78 + t * 0.52));
    cPos.setZ(i, -t * 0.16);
  }
  capeGeo.computeVertexNormals();
  const capeMesh = new THREE.Mesh(capeGeo, matCape);
  capeMesh.castShadow = true;
  capePivot.add(capeMesh);

  // --- Limbs (pivoted at shoulders & hips for natural stride) ---
  function buildArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.30, 1.18, 0);
    const sleeve = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.068, 0.06, 0.36, 8)), matTunic);
    sleeve.position.y = -0.18;
    sleeve.castShadow = true;
    pivot.add(sleeve);
    const glove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.065, 8, 8)), matLeather);
    glove.position.y = -0.39;
    pivot.add(glove);
    bodyPivot.add(pivot);
    return pivot;
  }

  function buildLeg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.125, 0.66, 0);
    const thigh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.088, 0.072, 0.42, 8)), matPants);
    thigh.position.y = -0.21;
    thigh.castShadow = true;
    pivot.add(thigh);
    const boot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.145, 0.24, 0.23)), matLeather);
    boot.position.set(0, -0.52, 0.035);
    boot.castShadow = true;
    pivot.add(boot);
    bodyPivot.add(pivot);
    return pivot;
  }

  const leftArmPivot = buildArm(-1);
  const rightArmPivot = buildArm(1);
  const leftLegPivot = buildLeg(-1);
  const rightLegPivot = buildLeg(1);

  // --- Character state ---
  const spawnWorld = cityLocalToWorld(0, 198); // Right at SE bridge gate overlooking plaza & lanterns
  const state = {
    active: false,
    x: spawnWorld.x,
    y: sampleWalkHeight(spawnWorld.x, spawnWorld.z, getSeed()),
    z: spawnWorld.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: Math.PI, // Facing NW toward city gate / plaza / World Tree
    grounded: true,
    coyoteTimer: 0,
    stridePhase: 0,
    landingSquash: 0,
    speed: 0,
    isSprinting: false,
  };

  group.position.set(state.x, state.y, state.z);
  group.rotation.y = state.yaw;

  const keys = new Set();
  const _forward = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _wishDir = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);
  const _groundNorm = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _prevMinDist = controls.minDistance;
  let nightFactor = 0;

  const onKeyDown = (e) => {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const code = e.code;

    if (code === 'KeyP' && !e.repeat) {
      setPlayMode(!state.active);
      return;
    }

    if (!state.active) return;

    if (
      code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
      code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight' ||
      code === 'ShiftLeft' || code === 'ShiftRight'
    ) {
      keys.add(code);
    }
    if (code === 'Space') {
      e.preventDefault();
      if (state.grounded || state.coyoteTimer > 0) {
        state.vy = JUMP_VELOCITY;
        state.grounded = false;
        state.coyoteTimer = 0;
        state.landingSquash = -0.14; // Brief stretch upward
      }
    }
  };

  const onKeyUp = (e) => {
    keys.delete(e.code);
  };

  const onBlur = () => {
    keys.clear();
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  function snapCameraBehindPlayer() {
    if (topdownLock?.enabled) {
      const dist = topdownLock.defaultDist ?? 22.0;
      const polar = topdownLock.polarAngle ?? 0.6283;
      const yaw = topdownLock.yawRad ?? Math.PI * 0.25;
      const horiz = dist * Math.sin(polar);
      const vert = dist * Math.cos(polar);
      controls.target.set(state.x, state.y + CAMERA_LOOK_HEIGHT * 0.6, state.z);
      camera.position.set(
        state.x + Math.sin(yaw) * horiz,
        state.y + vert,
        state.z + Math.cos(yaw) * horiz
      );
      controls.update();
      return;
    }
    const behindX = state.x - Math.sin(state.yaw) * DEFAULT_CAM_DIST;
    const behindZ = state.z - Math.cos(state.yaw) * DEFAULT_CAM_DIST;
    const camGround = queryGroundHeight(behindX, behindZ, getSeed());
    const lookY = state.y + CAMERA_LOOK_HEIGHT;
    controls.target.set(state.x, lookY, state.z);
    camera.position.set(behindX, Math.max(camGround + 2.2, state.y + DEFAULT_CAM_HEIGHT), behindZ);
    controls.update();
  }

  function teleport(wx, wz, yaw = null) {
    const seed = getSeed();
    const cx = customGroundHeight ? wx : Math.max(-WORLD_HALF + 20, Math.min(WORLD_HALF - 20, wx));
    const cz = customGroundHeight ? wz : Math.max(-WORLD_HALF + 20, Math.min(WORLD_HALF - 20, wz));
    state.x = cx;
    state.z = cz;
    state.y = queryGroundHeight(cx, cz, seed);
    state.vx = 0;
    state.vy = 0;
    state.vz = 0;
    state.grounded = true;
    state.coyoteTimer = COYOTE_TIME;
    if (yaw !== null && Number.isFinite(yaw)) state.yaw = yaw;
    group.position.set(state.x, state.y, state.z);
    group.rotation.y = state.yaw;
    if (state.active) snapCameraBehindPlayer();
  }

  function setPlayMode(enabled, opts = {}) {
    const next = Boolean(enabled);
    if (state.active === next) return state.active;
    state.active = next;
    keys.clear();

    if (next) {
      if (!topdownLock?.enabled) controls.minDistance = 4.2;
      if (opts.respawnAtCenter) {
        if (customGroundHeight) {
          teleport(0, 0, Math.PI);
        } else {
          const sp = cityLocalToWorld(0, 198);
          teleport(sp.x, sp.z, Math.atan2(CITY_WORLD_CENTER.x - sp.x, CITY_WORLD_CENTER.z - sp.z));
        }
      } else if (!customGroundHeight) {
        const seed = getSeed();
        const th = queryGroundHeight(controls.target.x, controls.target.z, seed);
        if (Math.hypot(controls.target.x - CITY_WORLD_CENTER.x, controls.target.z - CITY_WORLD_CENTER.z) < 1100 && Number.isFinite(th)) {
          state.x = controls.target.x;
          state.z = controls.target.z;
          state.y = th;
          state.vy = 0;
          state.grounded = true;
        }
        snapCameraBehindPlayer();
      } else {
        snapCameraBehindPlayer();
      }
    } else {
      if (!topdownLock?.enabled) controls.minDistance = _prevMinDist;
      state.vx = 0;
      state.vz = 0;
      state.speed = 0;
    }

    if (onModeChange) onModeChange(state.active);
    return state.active;
  }

  function setNightFactor(nf) {
    nightFactor = THREE.MathUtils.clamp(Number(nf) || 0, 0, 1);
    matBeltGlow.emissiveIntensity = 0.16 + nightFactor * 2.2;
  }

  function update(dt, elapsedTime, windStrength = 1.0) {
    const seed = getSeed();
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);

    if (state.active) {
      const fwdInput =
        (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
        (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const sideInput =
        (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
        (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);

      camera.getWorldDirection(_forward);
      _forward.y = 0;
      if (_forward.lengthSq() > 0.0001) _forward.normalize();
      else _forward.set(0, 0, -1);
      _right.crossVectors(_forward, _up).normalize();

      _wishDir.set(0, 0, 0).addScaledVector(_forward, fwdInput).addScaledVector(_right, sideInput);
      const hasInput = _wishDir.lengthSq() > 0.001;
      if (hasInput) _wishDir.normalize();

      state.isSprinting = hasInput && (keys.has('ShiftLeft') || keys.has('ShiftRight'));
      const targetSpeed = hasInput ? (state.isSprinting ? SPRINT_SPEED : WALK_SPEED) : 0;
      const targetVx = _wishDir.x * targetSpeed;
      const targetVz = _wishDir.z * targetSpeed;
      const accel = hasInput ? 14.0 : 12.0;
      const k = 1 - Math.exp(-accel * safeDt);
      state.vx += (targetVx - state.vx) * k;
      state.vz += (targetVz - state.vz) * k;

      const prevX = state.x;
      const prevY = state.y;
      const prevZ = state.z;

      state.x = customGroundHeight ? (state.x + state.vx * safeDt) : Math.max(-WORLD_HALF + 20, Math.min(WORLD_HALF - 20, state.x + state.vx * safeDt));
      state.z = customGroundHeight ? (state.z + state.vz * safeDt) : Math.max(-WORLD_HALF + 20, Math.min(WORLD_HALF - 20, state.z + state.vz * safeDt));

      // Vertical physics & ground clamping
      const groundY = queryGroundHeight(state.x, state.z, seed);
      if (state.grounded) {
        state.coyoteTimer = COYOTE_TIME;
        // Follow gentle slopes smoothly without falling off tiny steps
        const stepDiff = groundY - state.y;
        if (stepDiff < -1.1) {
          state.grounded = false;
        } else {
          state.y = groundY;
          state.vy = 0;
        }
      } else {
        state.coyoteTimer = Math.max(0, state.coyoteTimer - safeDt);
        state.vy -= GRAVITY * safeDt;
        state.y += state.vy * safeDt;
        if (state.y <= groundY) {
          const impact = Math.abs(state.vy);
          state.y = groundY;
          state.vy = 0;
          state.grounded = true;
          if (impact > 3.5) state.landingSquash = Math.min(0.22, impact * 0.018);
        }
      }

      // Smoothly turn character toward velocity direction
      const horizSpeed = Math.hypot(state.vx, state.vz);
      state.speed = horizSpeed;
      if (horizSpeed > 0.35) {
        const targetYaw = Math.atan2(state.vx, state.vz);
        let diff = targetYaw - state.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        state.yaw += diff * (1 - Math.exp(-13.0 * safeDt));
      }

      // Translate camera & OrbitControls target by EXACT player delta so mouse orbit stays silky smooth
      const dx = state.x - prevX;
      const dy = state.y - prevY;
      const dz = state.z - prevZ;
      controls.target.x += dx;
      controls.target.y += dy;
      controls.target.z += dz;
      camera.position.x += dx;
      camera.position.y += dy;
      camera.position.z += dz;

      // Gently ensure target stays locked onto traveler's shoulder height
      const desiredLookY = state.y + CAMERA_LOOK_HEIGHT;
      const lookCorr = (desiredLookY - controls.target.y) * (1 - Math.exp(-10 * safeDt));
      controls.target.y += lookCorr;
      camera.position.y += lookCorr * 0.5;

      // Keep camera safely above ground when orbiting low
      if (!topdownLock?.enabled) {
        const camFloor = queryGroundHeight(camera.position.x, camera.position.z, seed) + 1.2;
        if (camera.position.y < camFloor) {
          camera.position.y = THREE.MathUtils.lerp(camera.position.y, camFloor, Math.min(1, safeDt * 12));
        }
      }
    } else {
      // Gently keep idle standing character grounded
      const groundY = queryGroundHeight(state.x, state.z, seed);
      state.y = groundY;
      state.speed = 0;
    }

    // Update transforms
    group.position.set(state.x, state.y, state.z);
    group.rotation.y = state.yaw;

    // Ground contact shadow follows slope beneath feet
    const groundY = queryGroundHeight(state.x, state.z, seed);
    const heightAboveGround = Math.max(0, state.y - groundY);
    queryGroundNormal(state.x, state.z, _groundNorm, seed);
    _quat.setFromUnitVectors(_up, _groundNorm);
    contactShadow.position.set(state.x, groundY + 0.045, state.z);
    contactShadow.quaternion.copy(_quat);
    const shadowScale = Math.max(0.45, 1.0 - heightAboveGround * 0.14);
    contactShadow.scale.setScalar(shadowScale);
    shadowMat.opacity = 0.38 * Math.max(0.2, 1.0 - heightAboveGround * 0.2);

    // Procedural animation (idle breathe / walk / sprint / jump + wind cape & scarf)
    const speedNorm = Math.min(1.0, state.speed / WALK_SPEED);
    const sprintFactor = Math.max(0, Math.min(1, (state.speed - WALK_SPEED) / (SPRINT_SPEED - WALK_SPEED)));

    state.landingSquash *= Math.exp(-12.0 * safeDt);
    const sy = 1.0 - state.landingSquash;
    const sxz = 1.0 + state.landingSquash * 0.5;
    bodyPivot.scale.set(sxz, sy, sxz);

    if (state.grounded && state.speed > 0.25) {
      state.stridePhase += safeDt * (state.isSprinting ? 14.5 : 9.6);
      const swing = Math.sin(state.stridePhase);
      const bob = Math.abs(Math.cos(state.stridePhase)) * (0.06 + sprintFactor * 0.05);
      const amp = 0.62 + sprintFactor * 0.28;

      leftLegPivot.rotation.x = swing * amp;
      rightLegPivot.rotation.x = -swing * amp;
      leftArmPivot.rotation.x = -swing * amp * 0.78;
      rightArmPivot.rotation.x = swing * amp * 0.78;
      bodyPivot.position.y = bob;
      bodyPivot.rotation.x = 0.08 + sprintFactor * 0.14;
      headPivot.rotation.x = -bodyPivot.rotation.x * 0.5;
    } else if (!state.grounded) {
      // Mid-air joyful tuck
      leftLegPivot.rotation.x = THREE.MathUtils.lerp(leftLegPivot.rotation.x, 0.38, safeDt * 10);
      rightLegPivot.rotation.x = THREE.MathUtils.lerp(rightLegPivot.rotation.x, -0.25, safeDt * 10);
      leftArmPivot.rotation.x = THREE.MathUtils.lerp(leftArmPivot.rotation.x, -0.75, safeDt * 10);
      rightArmPivot.rotation.x = THREE.MathUtils.lerp(rightArmPivot.rotation.x, -0.55, safeDt * 10);
      bodyPivot.position.y = 0;
      bodyPivot.rotation.x = 0.06;
    } else {
      // Calm idle breathing
      const breathe = Math.sin(elapsedTime * 2.1);
      leftLegPivot.rotation.x *= Math.exp(-10 * safeDt);
      rightLegPivot.rotation.x *= Math.exp(-10 * safeDt);
      leftArmPivot.rotation.x = breathe * 0.03;
      rightArmPivot.rotation.x = -breathe * 0.03;
      bodyPivot.position.y = breathe * 0.018;
      bodyPivot.rotation.x *= Math.exp(-10 * safeDt);
      headPivot.rotation.x = Math.sin(elapsedTime * 1.4) * 0.025;
    }

    // Wind & velocity reactive flowing cape + scarf ribbon
    const windFlutter = Math.sin(elapsedTime * 4.8 + state.stridePhase * 0.5) * (0.06 + windStrength * 0.06);
    const speedLift = speedNorm * (0.34 + sprintFactor * 0.34) + (state.grounded ? 0 : 0.38);
    capePivot.rotation.x = 0.10 + speedLift + windFlutter;
    scarfPivot.rotation.x = 0.25 + speedLift * 1.15 + Math.sin(elapsedTime * 6.2) * (0.08 + windStrength * 0.08);
    scarfPivot.rotation.z = Math.cos(elapsedTime * 3.7) * 0.06 * (0.5 + speedNorm);

    // Subtle belt lantern flicker at night
    if (nightFactor > 0.05) {
      matBeltGlow.emissiveIntensity = (0.35 + nightFactor * 2.1) * (0.94 + 0.06 * Math.sin(elapsedTime * 4.3));
    }
  }

  function getState() {
    return {
      active: state.active,
      x: Number(state.x.toFixed(2)),
      y: Number(state.y.toFixed(2)),
      z: Number(state.z.toFixed(2)),
      yaw: Number(state.yaw.toFixed(3)),
      speed: Number(state.speed.toFixed(2)),
      grounded: state.grounded,
      isSprinting: state.isSprinting,
      tiersRef: { tier1Y, tier2Y, tier3Y, cathedralY },
    };
  }

  function dispose() {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    if (group.parent) group.parent.remove(group);
    if (contactShadow.parent) contactShadow.parent.remove(contactShadow);
    for (const d of disposables) d.dispose();
  }

  function setGroundHandlers(hFn, nFn, lockCfg) {
    customGroundHeight = hFn || null;
    customGroundNormal = nFn || null;
    topdownLock = lockCfg || null;
  }

  return {
    group,
    setPlayMode,
    isPlayMode: () => state.active,
    teleport,
    setNightFactor,
    setGroundHandlers,
    update,
    getState,
    dispose,
  };
}
