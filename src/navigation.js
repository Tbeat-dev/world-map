import * as THREE from 'three';
import { WORLD_HALF, SEA_LEVEL, getTerrainHeight } from './terrain.js';

/**
 * Exploration & Survey controller layered over OrbitControls for the 1920x1920m RPG world:
 * - WASD / Arrow keys: walk relative to camera heading (34 m/s)
 * - Shift: sprint (2.8x = 95 m/s)
 * - F: toggle Free Fly / Survey mode (Space/E ascend, Q/C descend)
 * - Automatic terrain & sea floor clearance (>= 2.5m above surface)
 * - Smooth exponential glide teleportation from Minimap / World Map / Quick Travel buttons
 */
/**
 * Per-landmark Active-Zone culling radii and HD-2D Tilt-Shift/DoF blur strength.
 * - Close eye-level walks (1.8m): crisp foreground/midground, strong diorama bokeh
 * - Villages: balanced mid-range sharpness
 * - Wide panoramas & Giant Banyan: wide focal clarity, subtle distant mountain blur
 * - Top-down map: DoF blur strictly OFF (0.0) with full macro visibility
 */
export const CAMERA_OPTIMIZER_PRESETS = {
  city_street: { nearRadius: 55, midRadius: 150, farCullRadius: 310, blurStrength: 0.85, blurPresetId: 'strong' },
  city_rooftops: { nearRadius: 115, midRadius: 270, farCullRadius: 620, blurStrength: 0.36, blurPresetId: 'light' },
  banyan_under: { nearRadius: 55, midRadius: 150, farCullRadius: 310, blurStrength: 0.85, blurPresetId: 'strong' },
  springvale: { nearRadius: 90, midRadius: 220, farCullRadius: 420, blurStrength: 0.65, blurPresetId: 'light' },
  dawn_winery: { nearRadius: 90, midRadius: 220, farCullRadius: 420, blurStrength: 0.65, blurPresetId: 'light' },
  watchpost: { nearRadius: 90, midRadius: 220, farCullRadius: 420, blurStrength: 0.65, blurPresetId: 'light' },
  city_overview: { nearRadius: 260, midRadius: 520, farCullRadius: 1200, blurStrength: 0.30, blurPresetId: 'light' },
  windrise: { nearRadius: 260, midRadius: 520, farCullRadius: 1200, blurStrength: 0.30, blurPresetId: 'light' },
  tree: { nearRadius: 260, midRadius: 520, farCullRadius: 1200, blurStrength: 0.30, blurPresetId: 'light' },
  city_topdown: { nearRadius: 520, midRadius: 920, farCullRadius: 1400, blurStrength: 0.0, blurPresetId: 'off' },
};

export function getOptimizerPresetForId(id) {
  if (CAMERA_OPTIMIZER_PRESETS[id]) {
    return { activeCameraPreset: id, ...CAMERA_OPTIMIZER_PRESETS[id] };
  }
  return {
    activeCameraPreset: id || 'explore',
    nearRadius: 120,
    midRadius: 280,
    farCullRadius: 680,
    blurStrength: 0.42,
    blurPresetId: 'light',
  };
}

export function createNavigator(camera, controls, getSeed, onFlyChange = null) {
  const keys = new Set();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const moveDelta = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  let glide = null;
  let flyMode = false;

  const setFlyMode = (enabled) => {
    const next = Boolean(enabled);
    if (flyMode === next) return;
    flyMode = next;
    controls.maxDistance = flyMode ? 620 : 520;
    if (onFlyChange) onFlyChange(flyMode);
  };

  const onKeyDown = (e) => {
    // Ignore typing inside inputs
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const code = e.code;
    if (code === 'KeyF' && !e.repeat) {
      setFlyMode(!flyMode);
      return;
    }

    if (
      code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
      code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight' ||
      code === 'ShiftLeft' || code === 'ShiftRight' ||
      code === 'Space' || code === 'KeyE' || code === 'KeyQ' || code === 'KeyC'
    ) {
      if (code === 'Space' && flyMode) e.preventDefault();
      keys.add(code);
      glide = null;
    }
  };

  const onKeyUp = (e) => {
    keys.delete(e.code);
  };

  const onControlsStart = () => {
    glide = null;
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  controls.addEventListener('start', onControlsStart);

  function teleportTo(destX, destZ, { offsetX = 28, offsetZ = 54, lookHeight = 6.0, camHeightBoost = 22.0 } = {}) {
    const seed = getSeed();
    const clampX = Math.max(-WORLD_HALF + 24, Math.min(WORLD_HALF - 24, destX));
    const clampZ = Math.max(-WORLD_HALF + 24, Math.min(WORLD_HALF - 24, destZ));
    const groundY = Math.max(SEA_LEVEL, getTerrainHeight(clampX, clampZ, seed));

    const camX = Math.max(-WORLD_HALF + 16, Math.min(WORLD_HALF - 16, clampX + offsetX));
    const camZ = Math.max(-WORLD_HALF + 16, Math.min(WORLD_HALF - 16, clampZ + offsetZ));
    const camGround = Math.max(SEA_LEVEL, getTerrainHeight(camX, camZ, seed));

    glide = {
      cam: new THREE.Vector3(camX, Math.max(camGround + 6.0, groundY + camHeightBoost), camZ),
      look: new THREE.Vector3(clampX, groundY + lookHeight, clampZ),
    };
  }

  function snapTo(destX, destZ, { offsetX = 28, offsetZ = 54, lookHeight = 6.0, camHeightBoost = 20.0 } = {}) {
    const seed = getSeed();
    const groundY = Math.max(SEA_LEVEL, getTerrainHeight(destX, destZ, seed));
    const camX = destX + offsetX;
    const camZ = destZ + offsetZ;
    const camGround = Math.max(SEA_LEVEL, getTerrainHeight(camX, camZ, seed));

    glide = null;
    controls.target.set(destX, groundY + lookHeight, destZ);
    camera.position.set(camX, Math.max(camGround + 6.0, groundY + camHeightBoost), camZ);
    controls.update();
  }

  function update(dt) {
    const seed = getSeed();

    if (glide) {
      const k = 1 - Math.exp(-5.4 * dt);
      camera.position.lerp(glide.cam, k);
      controls.target.lerp(glide.look, k);
      if (camera.position.distanceTo(glide.cam) < 0.6 && controls.target.distanceTo(glide.look) < 0.6) {
        camera.position.copy(glide.cam);
        controls.target.copy(glide.look);
        glide = null;
      }
      return;
    }

    const fwdInput =
      (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
      (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const sideInput =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const vertInput =
      (keys.has('Space') || keys.has('KeyE') ? 1 : 0) -
      (keys.has('KeyQ') || keys.has('KeyC') ? 1 : 0);

    const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.8 : 1.0;
    const baseSpeed = flyMode ? 58.0 : 34.0;
    const speed = baseSpeed * sprint;

    if (fwdInput !== 0 || sideInput !== 0) {
      camera.getWorldDirection(forward);
      forward.y = 0;
      if (forward.lengthSq() > 0.0001) forward.normalize();
      else forward.set(0, 0, -1);

      right.crossVectors(forward, up).normalize();
      moveDelta
        .set(0, 0, 0)
        .addScaledVector(forward, fwdInput)
        .addScaledVector(right, sideInput);
      if (moveDelta.lengthSq() > 0.0001) moveDelta.normalize();
      moveDelta.multiplyScalar(speed * dt);

      const nextTx = Math.max(-WORLD_HALF + 16, Math.min(WORLD_HALF - 16, controls.target.x + moveDelta.x));
      const nextTz = Math.max(-WORLD_HALF + 16, Math.min(WORLD_HALF - 16, controls.target.z + moveDelta.z));
      const dx = nextTx - controls.target.x;
      const dz = nextTz - controls.target.z;

      let dy = 0;
      if (!flyMode) {
        const prevGround = Math.max(SEA_LEVEL, getTerrainHeight(controls.target.x, controls.target.z, seed));
        const nextGround = Math.max(SEA_LEVEL, getTerrainHeight(nextTx, nextTz, seed));
        dy = (nextGround - prevGround) * 0.72;
      }

      controls.target.x = nextTx;
      controls.target.z = nextTz;
      controls.target.y += dy;

      camera.position.x += dx;
      camera.position.z += dz;
      camera.position.y += dy;
    }

    if (flyMode && vertInput !== 0) {
      const climb = vertInput * speed * 0.75 * dt;
      controls.target.y = Math.max(2, Math.min(340, controls.target.y + climb));
      camera.position.y = Math.max(4, Math.min(380, camera.position.y + climb));
    }

    // Keep camera safely >= 2.5m above terrain or ocean
    const floorY = Math.max(SEA_LEVEL, getTerrainHeight(camera.position.x, camera.position.z, seed)) + 2.5;
    if (camera.position.y < floorY) {
      camera.position.y = THREE.MathUtils.lerp(camera.position.y, floorY, Math.min(1, dt * 12));
    }
  }

  function dispose() {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    controls.removeEventListener('start', onControlsStart);
  }

  return {
    teleportTo,
    snapTo,
    setFlyMode,
    isFlyMode: () => flyMode,
    update,
    dispose,
  };
}
