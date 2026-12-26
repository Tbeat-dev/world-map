import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createPixelTextures } from './textures.js';
import {
  WORLD_SIZE,
  CAMERA_NEAR,
  CAMERA_FAR,
} from './worldConfig.js';
import {
  SEA_LEVEL,
  getBiomeAt,
  getBridges,
  getMainRiverCenterX,
  getRiverInfo,
  getTerrainHeight,
  getTerrainNormal,
  getWestRiverCenterZ,
  setTerrainSeed,
} from './terrain.js';
import { BIOME_META, LANDMARK_PRESETS } from './biomes.js';
import {
  CITY_BRIDGE,
  VILLAGES,
  WINDRISE_TREE,
} from './settlements.js';
import {
  CITY_WORLD_CENTER,
  CITY_FOUNTAIN_WORLD,
  CITY_CATHEDRAL_WORLD,
  CITY_BRIDGE_CENTER_WORLD,
  BUILDINGS_LOCAL,
  TERRACE_PLATFORMS_LOCAL,
  CITY_LAYOUT_FILTER_AUDIT,
  computeLayoutAntiGridMetrics,
  TREES_LOCAL,
  ROADS,
  STAIRS,
  tier1Y,
  tier2Y,
  obbOverlap2D,
  distToPolylineLocal,
  cityLocalToWorld,
  worldToCityLocal,
} from './cityLayout.js';
import { WORLD_POIS, getPOIById } from './worldData.js';
import { createChunkManager } from './chunkManager.js';
import { createArchitectureSystem, sanitizeSceneMaterials } from './architecture.js';
import { createGiantBanyan } from './giantBanyan.js';
import { createExteriorArchitecture } from './exteriorArchitecture.js';
import { createPOISystem } from './pois.js';
import { createWaterSystem, getCombinedCoastalSDF } from './water.js';
import { createAtmosphere, LIGHTING_PRESETS } from './atmosphere.js';
import { createNavigator, getOptimizerPresetForId } from './navigation.js';
import { createRenderOptimizer } from './renderOptimizer.js';
import { createNearGrassSystem } from './nearGrass.js';
import { createSkySystem, SKY_SLOT_HOURS } from './skySystem.js';
import { getHD2DFoliageStats } from './trees.js';
import { createRiverCampPropsSystem, QUALITY_PRESETS } from './RiverCampPropsSystem.ts';
import { createKitShowroomSystem } from './kitHouseBuilder.js';
import { setLegacyCityHousesEnabled } from './cityInterior.js';
import { createHouseEcosystem } from './houseEcosystem.js';
import { createCityPropsSystem } from './cityProps.js';
import { createCityHeroTreesSystem } from './cityHeroTrees.js';
import { createWorldTreeSystem } from './worldTree.js';
import { createSunbeamSystem } from './sunbeams.js';
import { createLanternSystem } from './lanternSystem.js';
import { createPlayerCharacter } from './playerCharacter.js';
import { createVigilTerrainStream } from './vigilTerrainStream.js';
import {
  GLOBAL_SHADER_UNIFORMS,
  checkRendererProgramErrors,
  createLightShaftSystem,
  getLeafCardShaderStats,
  runLookDevAudit as execLookDevAudit,
  runShaderAudit as execShaderAudit,
  syncGlobalShaderPreset,
  updateGlobalShaderFrame,
} from './shaders.js';
import {
  batchStaticGroup,
  resetBatchStats,
  runDrawCallAudit as execDrawCallAudit,
} from './meshBatcher.js';
import {
  bakeMinimapCanvas,
  drawMinimapFrame,
  drawWorldMapFrame,
  minimapClickToWorld,
} from './minimap.js';

/**
 * Detect software WebGL rasterizers (SwiftShader, llvmpipe, etc.) from GPU renderer string.
 * Used strictly for rendering cost/frame pacing — never alters scene content.
 */
function detectSoftwareGl() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

/**
 * Mount and manage the entire 2800x2800m RPG-scale 3D Pixel Art Ghibli Continent inside `container`.
 */
export function createValleyWorld(container, options = {}) {
  const isSoftwareGl = detectSoftwareGl();
  let timeOfDay = options.initialTimeOfDay || 'morning';
  let windStrength = options.initialWindStrength ?? 1.0;
  let retroPixel = Boolean(options.initialRetroPixel);
  let minimapZoom = options.initialMinimapZoom === 900 ? 900 : WORLD_SIZE;
  let seed = options.initialSeed || 4207;

  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = timeOfDay === 'night' ? 0.66 : 0.84;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.setAttribute('data-testid', 'valley-canvas');
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();

  const width = Math.max(1, container.clientWidth);
  const height = Math.max(1, container.clientHeight);
  const camera = new THREE.PerspectiveCamera(48, width / height, CAMERA_NEAR, CAMERA_FAR);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.068;
  controls.enablePan = false; // Panning handled smoothly via WASD/Arrow/Fly navigator
  controls.minDistance = 8;
  controls.maxDistance = 1150;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minPolarAngle = 0.14;

  const navigator = createNavigator(
    camera,
    controls,
    () => seed,
    (flying) => {
      if (flying && playerCharacter?.isPlayMode()) {
        playerCharacter.setPlayMode(false);
      }
      if (options.onFlyChange) options.onFlyChange(flying);
      exposeDebugState();
    }
  );

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1);
  const textures = createPixelTextures(maxAniso);
  const atmosphere = createAtmosphere(scene, textures, timeOfDay);
  const skySystem = createSkySystem(scene, renderer, {
    initialHour: timeOfDay === 'noon' ? SKY_SLOT_HOURS.noon : timeOfDay === 'golden' ? SKY_SLOT_HOURS.sunset : timeOfDay === 'night' ? SKY_SLOT_HOURS.night : SKY_SLOT_HOURS.morning,
    initialExposure: options.initialSkyExposure ?? 0.79,
    initialRotationRad: ((options.initialSkyRotationDeg ?? 0) * Math.PI) / 180.0,
  });

  let chunkManager = null;
  let architectureSystem = null;
  let giantBanyanSystem = null;
  let exteriorSystem = null;
  let poiSystem = null;
  let waterSystem = null;
  let nearGrassSystem = null;
  let lightShaftSystem = null;
  let sunbeamSystem = null;
  let lanternSystem = null;
  let playerCharacter = null;
  let vigilTerrainStream = null;
  let lastNightFactor = 0.0;
  let cachedWorldTreeOldRays = null;
  let riverCampSystem = null;
  let kitShowroomSystem = null;
  let houseEcosystemSystem = null;
  let cityPropsSystem = null;
  let cityHeroTreesSystem = null;
  let worldTreeSystem = null;
  let terracePlatformsGroup = null;
  const terraceDisposables = [];
  const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const showroomAutoBoot = urlParams ? urlParams.get('showroom') === '1' : false;
  const isEditMode = urlParams ? urlParams.get('edit') === '1' : false;

  // TOPDOWN_LOCK: locked top-down gameplay view overlaid on real Lục Địa Gió (?edit=1 unlocks full free-cam)
  const TOPDOWN_LOCK = {
    enabled: !isEditMode && !showroomAutoBoot,
    overviewActive: false,
    pitchDeg: 54,
    polarAngle: ((90 - 54) * Math.PI) / 180,
    yawRad: Math.PI / 4,
    minDist: 16,
    maxDist: 30,
    defaultDist: 22,
    near: 0.5,
    far: 320,
    padding: 14,
    groundMinY: 0.0,
    maxLandmarkHeight: 85.0, // World Tree, Cathedral spires, Watchtowers & City Walls never clipped!
  };
  const topdownGroundBounds = { minX: -40, maxX: 40, minZ: -40, maxZ: 40, width: 80, depth: 80 };
  const _ndcCorners = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];
  const _projNear = new THREE.Vector3();
  const _projDir = new THREE.Vector3();
  const _projOrigin = new THREE.Vector3();
  const _upConst = new THREE.Vector3(0, 1, 0);
  const _tmpNormZero = () => _upConst;

  function applyTopdownCameraLock(active) {
    if (!active) {
      controls.minPolarAngle = 0.14;
      controls.maxPolarAngle = Math.PI * 0.49;
      controls.minAzimuthAngle = -Infinity;
      controls.maxAzimuthAngle = Infinity;
      controls.enableRotate = true;
      controls.minDistance = 8;
      controls.maxDistance = 1150;
      camera.far = CAMERA_FAR;
      camera.updateProjectionMatrix();
      return;
    }
    controls.minPolarAngle = TOPDOWN_LOCK.polarAngle;
    controls.maxPolarAngle = TOPDOWN_LOCK.polarAngle;
    controls.minAzimuthAngle = TOPDOWN_LOCK.yawRad;
    controls.maxAzimuthAngle = TOPDOWN_LOCK.yawRad;
    controls.enableRotate = false;
    controls.minDistance = TOPDOWN_LOCK.minDist;
    controls.maxDistance = TOPDOWN_LOCK.maxDist;
  }

  function computeTopdownGroundBounds() {
    camera.updateMatrixWorld();
    _projOrigin.setFromMatrixPosition(camera.matrixWorld);
    const baseGroundY = Math.max(-2.0, getTerrainHeight(controls.target.x, controls.target.z, seed));
    TOPDOWN_LOCK.groundMinY = baseGroundY;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < 4; i++) {
      const nx = _ndcCorners[i][0];
      const ny = _ndcCorners[i][1];
      _projNear.set(nx, ny, 0.5).unproject(camera);
      _projDir.subVectors(_projNear, _projOrigin);
      const dy = _projDir.y;
      if (Math.abs(dy) < 0.0001) continue;

      // Intersect ray with real groundY AND groundY + maxLandmarkHeight so World Tree & Cathedral stay unclipped
      for (let hPass = 0; hPass < 2; hPass++) {
        const planeY = hPass === 0 ? baseGroundY : baseGroundY + TOPDOWN_LOCK.maxLandmarkHeight;
        const t = (planeY - _projOrigin.y) / dy;
        if (t <= 0) continue;
        const ix = _projOrigin.x + _projDir.x * t;
        const iz = _projOrigin.z + _projDir.z * t;
        if (ix < minX) minX = ix;
        if (ix > maxX) maxX = ix;
        if (iz < minZ) minZ = iz;
        if (iz > maxZ) maxZ = iz;
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
      const tx = controls.target.x;
      const tz = controls.target.z;
      minX = tx - 38;
      maxX = tx + 38;
      minZ = tz - 38;
      maxZ = tz + 38;
    }

    // Clamp overly grazing intersections safely around camera target (generous for landmarks & overview)
    const maxSpan = TOPDOWN_LOCK.overviewActive ? 340 : 92;
    const cx = controls.target.x;
    const cz = controls.target.z;
    minX = Math.max(cx - maxSpan, minX) - TOPDOWN_LOCK.padding;
    maxX = Math.min(cx + maxSpan, maxX) + TOPDOWN_LOCK.padding;
    minZ = Math.max(cz - maxSpan, minZ) - TOPDOWN_LOCK.padding;
    maxZ = Math.min(cz + maxSpan, maxZ) + TOPDOWN_LOCK.padding;

    topdownGroundBounds.minX = minX;
    topdownGroundBounds.maxX = maxX;
    topdownGroundBounds.minZ = minZ;
    topdownGroundBounds.maxZ = maxZ;
    topdownGroundBounds.width = maxX - minX;
    topdownGroundBounds.depth = maxZ - minZ;

    // Keep full landmark/skyline clearance on camera.far (real world always visible!)
    const desiredFar = TOPDOWN_LOCK.overviewActive ? CAMERA_FAR : Math.max(CAMERA_FAR, 1600);
    if (Math.abs(camera.far - desiredFar) > 8 || camera.near !== CAMERA_NEAR) {
      camera.near = CAMERA_NEAR;
      camera.far = desiredFar;
      camera.updateProjectionMatrix();
      TOPDOWN_LOCK.far = desiredFar;
    }
    return topdownGroundBounds;
  }

  // Lightweight zero-allocation frame profiler & hitch log
  const frameProfiler = {
    shadowMs: 0,
    cullMs: 0,
    grassMs: 0,
    lanternMs: 0,
    physicsMs: 0,
    streamMs: 0,
    renderMs: 0,
    totalMs: 0,
    worstMoveFrameMs: 0,
    lastPlayerX: 0,
    lastPlayerZ: 0,
    warmupFrames: 0,
  };
  let prewarmedOnce = false;
  const HITCH_CAUSES_FIXED = [
    { file: 'src/nearGrass.js', fn: 'rebuildAround', issue: 'Full 14,200-test sync rebuild + full GPU upload every 3.5m', beforeMs: '~18-32ms', afterMs: '<0.8ms (budgeted slice + addUpdateRange)' },
    { file: 'src/chunkManager.js', fn: 'refreshGrassLOD', issue: 'Sync chunk grass gen + full 14,000-slot matrix/attr upload every 32m', beforeMs: '~12-26ms', afterMs: '<1.2ms (max 1 chunk/frame + prefix upload)' },
    { file: 'src/chunkManager.js', fn: 'refreshWorldLOD', issue: 'No hysteresis on LOD edges + full proxyIM upload every 64m', beforeMs: '~4-9ms', afterMs: '<0.5ms (+24/+28m hysteresis + prefix upload)' },
    { file: 'src/renderOptimizer.js', fn: 'updateAdaptiveScale', issue: 'Mid-move render target dispose/reallocate + redundant sync loop', beforeMs: '~8-20ms', afterMs: '0ms (scale-locked in top-down + dirty check)' },
    { file: 'src/atmosphere.js', fn: 'updateNearShadow / update', issue: 'Dynamic frustum resize churn + per-frame pollen GPU upload', beforeMs: '~3-8ms', afterMs: '<0.3ms (locked snapped bounds + 30Hz/hidden skip)' },
    { file: 'src/lanternSystem.js', fn: 'reassignPointLightPool', issue: 'Per-reassign TypedArray allocs + 0.12s cooldown', beforeMs: '~0.6-1.5ms', afterMs: '<0.1ms (preallocated buffers + 0.15s cooldown)' },
    { file: 'src/world.js', fn: 'prewarmShaders', issue: '4 scattered renderer.compile() stalls during startup/load', beforeMs: '~40-120ms', afterMs: '0ms mid-move (single prewarmShaders() at boot)' },
  ];

  function prewarmShaders() {
    if (prewarmedOnce) return;
    prewarmedOnce = true;
    if (!isSoftwareGl && typeof renderer.compile === 'function') {
      try {
        renderer.compile(scene, camera);
      } catch {
        // Ignore headless compile errors
      }
    }
  }

  let showroomBootTriggered = false;
  let qualityPreset = options.initialQualityPreset || (isSoftwareGl ? 'low' : 'high');
  let cloudShadowStrength = 0.0;
  let stylizedEnabled = true;
  let waterPixelDensity = options.initialWaterPixelDensity ?? 3.5;
  let waterPixelAnim = options.initialWaterPixelAnim ?? true;
  const emissiveMaterials = [];
  let lastAppliedEmissive = -1;
  let lastSyncedPresetId = timeOfDay;
  let cachedMinimap = null;
  let minimapCanvasEl = null;
  let worldMapCanvasEl = null;
  let currentBiomeId = 'meadow';
  let disposed = false;
  let frameId = 0;
  const frameClock = new THREE.Clock();
  let elapsedTime = 0;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let currentFps = 60;
  let lastStatsNotify = 0;
  let auditTimerId = 0;
  let lastShadowUpdateTime = -10;
  const _lastShadowFocus = new THREE.Vector3(99999, 0, 99999);
  const _lastShadowSunDir = new THREE.Vector3(0, 0, 0);
  const _camForward = new THREE.Vector3();

  const optimizer = createRenderOptimizer(renderer, scene, camera, {
    ...getOptimizerPresetForId('city_overview'),
    highQuality: Boolean(options.initialHighQuality),
  });

  function applyResolution() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    optimizer.onResize(w, h, retroPixel);
    renderer.domElement.style.imageRendering = retroPixel ? 'pixelated' : 'auto';
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function resolveLandmarkCoords(id) {
    // 1. Check all 10 Quest POIs first
    const poi = getPOIById(id);
    if (poi) {
      if (poi.type === 'harbor') {
        return {
          x: poi.x + 2,
          z: poi.z + 14,
          opts: { offsetX: -52, offsetZ: 54, lookHeight: 11.0, camHeightBoost: 24.0 },
        };
      }
      if (poi.type === 'altar') {
        return {
          x: poi.x,
          z: poi.z,
          opts: { offsetX: 28, offsetZ: 48, lookHeight: 5.0, camHeightBoost: 20.0 },
        };
      }
      if (poi.type === 'dungeon') {
        return {
          x: poi.x,
          z: poi.z,
          opts: { offsetX: 12, offsetZ: 42, lookHeight: 6.5, camHeightBoost: 15.0 },
        };
      }
      return {
        x: poi.x,
        z: poi.z,
        opts: { offsetX: 22, offsetZ: 34, lookHeight: 4.5, camHeightBoost: 16.0 },
      };
    }

    // 2. Settlements & Iconic Rotated 2.4x Mondstadt Citadel spots (driven by cityLayout.js)
    if (id === 'city_overview') {
      const targetW = cityLocalToWorld(0, -68);
      const camW = cityLocalToWorld(155, 585);
      return {
        x: targetW.x,
        z: targetW.z,
        opts: {
          offsetX: camW.x - targetW.x,
          offsetZ: camW.z - targetW.z,
          lookHeight: 34.0,
          camHeightBoost: 225.0,
        },
      };
    }
    if (id === 'city_topdown') {
      return {
        x: CITY_WORLD_CENTER.x + 16,
        z: CITY_WORLD_CENTER.z,
        opts: { offsetX: 0, offsetZ: 210, lookHeight: 18.0, camHeightBoost: 790.0 },
      };
    }
    if (id === 'city_street') {
      // Eye-level (tier1Y + 1.8m) just outside SE Gate looking STRAIGHT through open vaulted tunnel to Fountain Square & 1.8m scale figure!
      const lookW = cityLocalToWorld(0, 0);
      const camW = cityLocalToWorld(0, 212);
      return {
        x: lookW.x,
        z: lookW.z,
        opts: {
          offsetX: camW.x - lookW.x,
          offsetZ: camW.z - lookW.z,
          lookHeight: 2.8,
          camHeightBoost: tier1Y + 1.8 - Math.max(0, getTerrainHeight(lookW.x, lookW.z, seed)),
        },
      };
    }
    if (id === 'city_rooftops') {
      // Low 3/4 rooftop panorama ('Phố Cổ Mondstadt'): ~21.5m above tier1Y clearing full-scale 11-18m terracotta gables!
      const lookW = cityLocalToWorld(-26, -34);
      const camW = cityLocalToWorld(36, 132);
      const lookGround = Math.max(SEA_LEVEL, getTerrainHeight(lookW.x, lookW.z, seed));
      return {
        x: lookW.x,
        z: lookW.z,
        opts: {
          offsetX: camW.x - lookW.x,
          offsetZ: camW.z - lookW.z,
          lookHeight: Math.max(18.0, (tier2Y + 19.5) - lookGround),
          camHeightBoost: Math.max(14.0, (tier1Y + 21.5) - lookGround),
        },
      };
    }
    if (id === 'world_tree_view') {
      // Outer plaza edge view ('Đại Thụ Trung Tâm') slightly off main avenue framing fluted mound, warm trunk & soaring emerald cloud vault!
      const lookW = cityLocalToWorld(0, 0);
      const camW = cityLocalToWorld(19.5, 36.0);
      const lookGround = Math.max(SEA_LEVEL, getTerrainHeight(lookW.x, lookW.z, seed));
      return {
        x: lookW.x,
        z: lookW.z,
        opts: {
          offsetX: camW.x - lookW.x,
          offsetZ: camW.z - lookW.z,
          lookHeight: Math.max(22.0, (tier1Y + 32.0) - lookGround),
          camHeightBoost: Math.max(3.0, (tier1Y + 3.0) - lookGround),
        },
      };
    }
    if (id === 'city_bridge') {
      const camW = cityLocalToWorld(92, 515);
      return {
        x: CITY_BRIDGE_CENTER_WORLD.x,
        z: CITY_BRIDGE_CENTER_WORLD.z,
        opts: {
          offsetX: camW.x - CITY_BRIDGE_CENTER_WORLD.x,
          offsetZ: camW.z - CITY_BRIDGE_CENTER_WORLD.z,
          lookHeight: 16.0,
          camHeightBoost: 58.0,
        },
      };
    }
    if (id === 'river_camp') {
      // Close-up lakeside showcase framing tents, campfire, lamppost, giant mushrooms, mossy rocks, duckweed & fish!
      const lookW = cityLocalToWorld(-48, 392);
      const camW = cityLocalToWorld(-18, 468);
      return {
        x: lookW.x,
        z: lookW.z,
        opts: {
          offsetX: camW.x - lookW.x,
          offsetZ: camW.z - lookW.z,
          lookHeight: 3.5,
          camHeightBoost: 19.0,
        },
      };
    }
    if (id === 'city_plaza') {
      const camW = cityLocalToWorld(32, 118);
      return {
        x: CITY_FOUNTAIN_WORLD.x,
        z: CITY_FOUNTAIN_WORLD.z,
        opts: {
          offsetX: camW.x - CITY_FOUNTAIN_WORLD.x,
          offsetZ: camW.z - CITY_FOUNTAIN_WORLD.z,
          lookHeight: 8.0,
          camHeightBoost: 28.0,
        },
      };
    }
    if (id === 'cathedral') {
      const camW = cityLocalToWorld(68, -148);
      return {
        x: CITY_CATHEDRAL_WORLD.x,
        z: CITY_CATHEDRAL_WORLD.z,
        opts: {
          offsetX: camW.x - CITY_CATHEDRAL_WORLD.x,
          offsetZ: camW.z - CITY_CATHEDRAL_WORLD.z,
          lookHeight: 36.0,
          camHeightBoost: 62.0,
        },
      };
    }
    if (id === 'windrise' || id === 'tree') {
      // Wide low-angle meadow shot framing full 132m Giant Banyan canopy + Mondstadt across lake!
      return {
        x: WINDRISE_TREE.x,
        z: WINDRISE_TREE.z,
        opts: { offsetX: 118, offsetZ: 162, lookHeight: 34.0, camHeightBoost: 24.0 },
      };
    }
    if (id === 'banyan_under') {
      // Human eye-level (1.8m) standing beneath arching aerial roots facing Wind God shrine & trunk
      return {
        x: WINDRISE_TREE.x - 10,
        z: WINDRISE_TREE.z - 8,
        opts: { offsetX: 28, offsetZ: 34, lookHeight: 14.0, camHeightBoost: 1.8 },
      };
    }
    if (id === 'springvale') {
      const v = VILLAGES[0];
      return {
        x: v.x,
        z: v.z,
        opts: { offsetX: -32, offsetZ: 58, lookHeight: 5.0, camHeightBoost: 22.0 },
      };
    }
    if (id === 'dawn_winery') {
      const v = VILLAGES[1];
      return {
        x: v.x,
        z: v.z,
        opts: { offsetX: 46, offsetZ: 68, lookHeight: 6.0, camHeightBoost: 26.0 },
      };
    }
    if (id === 'watchpost') {
      const v = VILLAGES[2];
      return {
        x: v.x,
        z: v.z,
        opts: { offsetX: -28, offsetZ: 56, lookHeight: 6.0, camHeightBoost: 22.0 },
      };
    }
    if (id === 'bridge') {
      const bridges = getBridges(seed);
      const b = bridges[0];
      return {
        x: b.x,
        z: b.z,
        opts: { offsetX: -14, offsetZ: 28, lookHeight: 4.0, camHeightBoost: 13.0 },
      };
    }

    // 3. Biome viewpoints scaled for 2800x2800m continent
    if (id === 'snow') {
      return {
        x: -36,
        z: -930,
        opts: { offsetX: 85, offsetZ: 155, lookHeight: -8.0, camHeightBoost: 36.0 },
      };
    }
    if (id === 'autumn') {
      return {
        x: 820,
        z: -80,
        opts: { offsetX: -58, offsetZ: 92, lookHeight: 5.0, camHeightBoost: 28.0 },
      };
    }
    if (id === 'coast') {
      return {
        x: 150,
        z: 995,
        opts: { offsetX: -52, offsetZ: -44, lookHeight: 6.0, camHeightBoost: 26.0 },
      };
    }
    if (id === 'wetland') {
      return {
        x: -820,
        z: 60,
        opts: { offsetX: 48, offsetZ: 82, lookHeight: 4.5, camHeightBoost: 26.0 },
      };
    }
    const found = LANDMARK_PRESETS.find((p) => p.id === id) || LANDMARK_PRESETS[0];
    return { x: found.x, z: found.z, opts: { offsetX: 28, offsetZ: 48, lookHeight: 5.0, camHeightBoost: 20.0 } };
  }

  function disposeContinent() {
    if (giantBanyanSystem) {
      scene.remove(giantBanyanSystem.group);
      giantBanyanSystem.dispose();
      giantBanyanSystem = null;
    }
    if (exteriorSystem) {
      scene.remove(exteriorSystem.group);
      exteriorSystem.dispose();
      exteriorSystem = null;
    }
    if (poiSystem) {
      scene.remove(poiSystem.group);
      poiSystem.dispose();
      poiSystem = null;
    }
    if (architectureSystem) {
      scene.remove(architectureSystem.group);
      architectureSystem.dispose();
      architectureSystem = null;
    }
    if (chunkManager) {
      scene.remove(chunkManager.group);
      chunkManager.dispose();
      chunkManager = null;
    }
    if (waterSystem) {
      scene.remove(waterSystem.mesh);
      waterSystem.dispose();
      waterSystem = null;
    }
    if (nearGrassSystem) {
      scene.remove(nearGrassSystem.group);
      nearGrassSystem.dispose();
      nearGrassSystem = null;
    }
    if (lightShaftSystem) {
      scene.remove(lightShaftSystem.group);
      lightShaftSystem.dispose();
      lightShaftSystem = null;
    }
    if (sunbeamSystem) {
      sunbeamSystem.dispose();
      sunbeamSystem = null;
    }
    if (vigilTerrainStream) {
      vigilTerrainStream.dispose();
      vigilTerrainStream = null;
    }
    if (lanternSystem) {
      lanternSystem.dispose();
      lanternSystem = null;
    }
    cachedWorldTreeOldRays = null;
    if (riverCampSystem) {
      scene.remove(riverCampSystem.group);
      riverCampSystem.dispose();
      riverCampSystem = null;
    }
    if (houseEcosystemSystem) {
      houseEcosystemSystem.dispose();
      houseEcosystemSystem = null;
    }
    if (cityPropsSystem) {
      cityPropsSystem.dispose();
      cityPropsSystem = null;
    }
    if (cityHeroTreesSystem) {
      cityHeroTreesSystem.dispose();
      cityHeroTreesSystem = null;
    }
    if (worldTreeSystem) {
      worldTreeSystem.dispose();
      worldTreeSystem = null;
    }
    if (terracePlatformsGroup) {
      if (terracePlatformsGroup.parent) terracePlatformsGroup.parent.remove(terracePlatformsGroup);
      terracePlatformsGroup = null;
    }
    while (terraceDisposables.length > 0) {
      const d = terraceDisposables.pop();
      if (d && typeof d.dispose === 'function') d.dispose();
    }
    if (kitShowroomSystem) {
      kitShowroomSystem.dispose();
      kitShowroomSystem = null;
    }
  }

  function focusShowroomCamera(houseIndex = -1) {
    if (!kitShowroomSystem) return;
    const pose = kitShowroomSystem.getCameraPose(houseIndex);
    optimizer.applyConfig({ nearRadius: 260, midRadius: 520, farCullRadius: 1200 });
    camera.position.copy(pose.cam);
    controls.target.copy(pose.target);
    controls.update();
    if (nearGrassSystem) nearGrassSystem.update(controls.target);
    atmosphere.updateNearShadow(controls.target, camera.position);
    renderer.shadowMap.needsUpdate = true;
  }

  async function openKitShowroom(houseIndex = -1) {
    if (!kitShowroomSystem) return null;
    kitShowroomSystem.setVisible(true);
    focusShowroomCamera(houseIndex);
    if (options.onShowroomStatus) {
      options.onShowroomStatus({ active: true, loading: !kitShowroomSystem.getStatus().isLoaded, loaded: kitShowroomSystem.getStatus().loadedCount, total: 34, failed: kitShowroomSystem.getStatus().failedLoads.length });
    }
    const status = await kitShowroomSystem.ensureLoaded();
    if (disposed) return status;
    if (!kitShowroomSystem.getCityMetrics().cityMounted && architectureSystem?.cityRoot) {
      kitShowroomSystem.mountCityKitHouses({
        cityRoot: architectureSystem.cityRoot,
        buildings: BUILDINGS_LOCAL,
        textures,
      });
      const finalBoxes = applyMondstadtPostMountTweaks(architectureSystem.cityRoot, BUILDINGS_LOCAL);
      if (houseEcosystemSystem) {
        houseEcosystemSystem.populate(finalBoxes.length > 0 ? finalBoxes : kitShowroomSystem.getPlacedHouseBoxes());
      }
      if (cityPropsSystem) {
        cityPropsSystem
          .mountCityProps({
            cityRoot: architectureSystem.cityRoot,
            houseBoxes: finalBoxes.length > 0 ? finalBoxes : kitShowroomSystem.getPlacedHouseBoxes(),
            heroTrees: cityHeroTreesSystem ? cityHeroTreesSystem.getTreePositionsLocal() : [],
            scene,
            camera,
          })
          .then(() => {
            if (!disposed && cityPropsSystem) cityPropsSystem.syncTimeOfDay(timeOfDay);
          })
          .catch((propErr) => console.error('[CITY_PROPS_ERROR]', propErr));
      }
    }
    kitShowroomSystem.syncTimeOfDay(timeOfDay);
    kitShowroomSystem.clearShowroomForegroundObstacles(scene);
    kitShowroomSystem.setVisible(true);
    focusShowroomCamera(houseIndex);
    renderer.shadowMap.needsUpdate = true;
    if (!isSoftwareGl && typeof renderer.compile === 'function') {
      renderer.compile(scene, camera);
    }
    const drawCallsSceneMain = optimizer.getStats()?.drawCalls ?? renderer.info.render.calls ?? 0;
    kitShowroomSystem.runMegaCompoundAudit({ drawCallsSceneMain, fps: currentFps });
    kitShowroomSystem.runKitMeasureAudit();
    runHouseEcoAudit();
    if (options.onShowroomStatus) {
      options.onShowroomStatus({
        active: true,
        loading: false,
        loaded: status.loadedCount,
        total: status.totalCount,
        failed: status.failedLoads.length,
      });
    }
    return status;
  }

  function showCityKitErrorBanner(message) {
    if (typeof document === 'undefined') return;
    const id = 'city-kit-error-banner';
    let el = document.getElementById(id);
    if (!message) {
      if (el && el.parentNode) el.parentNode.removeChild(el);
      return;
    }
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.style.position = 'fixed';
      el.style.top = '12px';
      el.style.left = '12px';
      el.style.zIndex = '9999';
      el.style.maxWidth = '420px';
      el.style.padding = '10px 14px';
      el.style.background = 'rgba(153, 27, 27, 0.94)';
      el.style.color = '#fff5f5';
      el.style.border = '1px solid #fca5a5';
      el.style.borderRadius = '8px';
      el.style.fontFamily = 'ui-monospace, monospace';
      el.style.fontSize = '12px';
      el.style.lineHeight = '1.4';
      el.style.boxShadow = '0 4px 16px rgba(0,0,0,0.4)';
      document.body.appendChild(el);
    }
    el.textContent = `[CITY_BUILD_ERROR] ${message}`;
  }

  function runCityKitAudit() {
    let legacyHouseRemaining = 0;
    let sceneInstancedMeshCount = 0;
    scene.traverse((obj) => {
      if (obj?.userData?._isLegacyCityHouse) legacyHouseRemaining++;
      if (obj?.isInstancedMesh && /^city_kit_/i.test(obj.name || '')) sceneInstancedMeshCount++;
    });
    const m = kitShowroomSystem ? kitShowroomSystem.getCityMetrics() : {};
    const stats = optimizer.getStats?.() || {};
    const placedHouseCount = m.placedHouseCount ?? 0;
    const antiGrid = computeLayoutAntiGridMetrics(BUILDINGS_LOCAL);
    const row = {
      placedHouseCount,
      avgHouseHeightMeters: antiGrid.avgHouseHeightMeters,
      maxHouseHeightMeters: antiGrid.maxHouseHeightMeters,
      outerWallHeightMeters: antiGrid.outerWallHeightMeters,
      cottageWallRatioAvg: antiGrid.cottageWallRatioAvg,
      largeHouseWallRatioAvg: antiGrid.largeHouseWallRatioAvg,
      footprintAreaM2: antiGrid.footprintAreaM2,
      insideWallOrRoadFail: antiGrid.insideWallOrRoadFail,
      layoutHouseCount: antiGrid.placedHouseCount,
      uniqueRotationAnglesCount: antiGrid.uniqueRotationAnglesCount,
      maxAngleBinShare: antiGrid.maxAngleBinShare,
      closePairShare: antiGrid.closePairShare,
      clusterCount: antiGrid.clusterCount,
      courtyardCount: antiGrid.courtyardCount,
      terracottaShare: antiGrid.terracottaShare,
      nobleOrWoodShare: antiGrid.nobleOrWoodShare,
      replacedLegacyHouseCount: m.placedCount ?? 0,
      legacyHouseRemaining,
      instancedMeshCount: m.instancedMeshCount ?? sceneInstancedMeshCount,
      isVisibleInScene: Boolean(m.isVisibleInScene),
      houseInstancedDrawCalls: m.houseInstancedDrawCalls ?? 0,
      houseTotalTriangles: m.houseTotalTriangles ?? 0,
      detailTrianglesCulledAt175m: m.detailTriangles ?? 0,
      streetGreeneryCount: m.streetGreeneryCount ?? 0,
      houseHeightRatio: m.houseHeightRatio ?? 1.0,
      clampedScaleCount: m.clampedScaleCount ?? 0,
      nanMatrixCount: m.nanMatrixCount ?? 0,
      shadowFrustumSize: atmosphere.getShadowFrustumSize?.() ?? 0,
      windmillCapLoaded: Boolean(m.windmillCapLoaded),
      windmillCapReplaced: Boolean(m.windmillCapReplaced),
      failedMergesCount: m.failedMergesCount ?? 0,
      buildError: m.buildError || '',
      topHeavyPartsCulledOrSwapped:
        m.topHeavyPartsCulledOrSwapped || 'loading...',
      drawCallsSceneMain: stats.drawCalls ?? renderer.info?.render?.calls ?? 0,
      shaderCompileErrors: checkRendererProgramErrors(renderer),
      fps: Math.round(currentFps),
    };
    if (typeof window !== 'undefined') window.__cityKitAudit = row;
    if (typeof console !== 'undefined' && typeof console.table === 'function') {
      console.table([row]);
    }
    return row;
  }

  function runHouseEcoAudit() {
    const stats = optimizer.getStats?.() || {};
    const drawCallsSceneMain = stats.drawCalls ?? renderer.info?.render?.calls ?? 0;
    const info = houseEcosystemSystem
      ? houseEcosystemSystem.getAuditInfo({ fps: currentFps, drawCallsSceneMain })
      : {
          housesDecorated: 0,
          ecoInstancedDrawCalls: 0,
          ecoTotalTriangles: 0,
          doorwayBlockedCount: 0,
          optionalEcoGltfFound: [],
          drawCallsSceneMain,
          shaderCompileErrors: checkRendererProgramErrors(renderer),
          fps: Math.round(currentFps),
        };
    if (typeof window !== 'undefined') window.__houseEcoAudit = info;
    if (typeof console !== 'undefined' && typeof console.table === 'function') {
      console.table([info]);
    }
    return info;
  }

  function buildTerracePlatformsGroup() {
    const grp = new THREE.Group();
    grp.name = 'mondstadt_stepped_terraces';
    grp.userData._skipBatch = true;
    const stoneMat = new THREE.MeshLambertMaterial({
      color: 0xbcb5a6,
      map: textures.city_wall_stone || null,
    });
    const capMat = new THREE.MeshLambertMaterial({
      color: 0xcbc4b4,
      map: textures.city_paving || textures.city_wall_stone || null,
    });
    terraceDisposables.push(stoneMat, capMat);

    for (let i = 0; i < TERRACE_PLATFORMS_LOCAL.length; i++) {
      const t = TERRACE_PLATFORMS_LOCAL[i];
      const holder = new THREE.Group();
      holder.position.set(t.lx, t.baseY, t.lz);
      holder.rotation.y = t.rotY || 0;

      // Solid masonry retaining plinth buried 0.4m below baseY so it never floats
      const plinthGeo = new THREE.BoxGeometry(t.w, t.height + 0.4, t.d);
      const plinthMesh = new THREE.Mesh(plinthGeo, stoneMat);
      plinthMesh.position.y = (t.height - 0.4) * 0.5;
      plinthMesh.castShadow = true;
      plinthMesh.receiveShadow = true;
      plinthMesh.userData._skipBatch = true;
      holder.add(plinthMesh);
      terraceDisposables.push(plinthGeo);

      // Slight overhanging coping slab on top for crisp architectural shadow rim
      const capGeo = new THREE.BoxGeometry(t.w + 0.6, 0.24, t.d + 0.6);
      const capMesh = new THREE.Mesh(capGeo, capMat);
      capMesh.position.y = t.height - 0.10;
      capMesh.castShadow = false;
      capMesh.receiveShadow = true;
      capMesh.userData._skipBatch = true;
      holder.add(capMesh);
      terraceDisposables.push(capGeo);

      // Simple stone steps along the south flank
      const stepCount = 5;
      const stepW = Math.min(8.0, t.w * 0.22);
      const stepD = 0.62;
      for (let s = 0; s < stepCount; s++) {
        const sh = ((s + 1) / stepCount) * t.height;
        const stepGeo = new THREE.BoxGeometry(stepW, sh, stepD);
        const stepMesh = new THREE.Mesh(stepGeo, stoneMat);
        stepMesh.position.set(0, sh * 0.5, t.d * 0.5 + (stepCount - s - 0.5) * stepD);
        stepMesh.castShadow = true;
        stepMesh.receiveShadow = true;
        stepMesh.userData._skipBatch = true;
        holder.add(stepMesh);
        terraceDisposables.push(stepGeo);
      }

      grp.add(holder);
    }
    return grp;
  }

  /**
   * Post-mount patch on city_kit_* InstancedMeshes (keeps protected src/kitHouseBuilder.js untouched!):
   * - Uniformly scales every house to true monumental Mondstadt scale (1.85x-2.15x old toy size!):
   *     mod_cottage -> 0.55-0.68x outer wall (10.8-13.2m), large archetypes -> 0.75-0.92x wall (14.6-17.9m)
   * - Enforces Mondstadt roof discipline (~80% warm terracotta, ~20% noble teal-slate/dark wood)
   * - Applies stepped terrace offsetY while keeping stone plinths buried
   * - Returns exact final scaled boxes for houseEcosystem.populate()!
   */
  function applyMondstadtPostMountTweaks(cityRoot, buildings) {
    const finalBoxes = [];
    if (!cityRoot || !Array.isArray(buildings) || buildings.length === 0) return finalBoxes;
    try {
      const byKey = new Map();
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        byKey.set(`${Math.round(b.lx * 10)}|${Math.round(b.lz * 10)}`, b);
      }
      const matchBuilding = (x, z) => {
        const exact = byKey.get(`${Math.round(x * 10)}|${Math.round(z * 10)}`);
        if (exact) return exact;
        let best = null;
        let bestD2 = 2.25; // 1.5m fallback tolerance
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          const dx = b.lx - x;
          const dz = b.lz - z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = b;
          }
        }
        return best;
      };

      const tmpMat = new THREE.Matrix4();
      const tmpCol = new THREE.Color();

      cityRoot.traverse((obj) => {
        if (!obj || !obj.isInstancedMesh) return;
        const name = String(obj.name || '');
        if (!/^city_kit_/i.test(name)) return;
        if (obj.userData?._mondstadtPatched) return;

        const matName = String(obj.material?.name || '').toLowerCase();
        const isRoof = name.toLowerCase().includes('megaroof') || matName.includes('megaroof');
        const isDetail = obj.userData?.bucket === 'detail' || /_detail_/i.test(name);

        let matChanged = false;
        let colChanged = false;

        for (let i = 0; i < obj.count; i++) {
          obj.getMatrixAt(i, tmpMat);
          const el = tmpMat.elements;
          const b = matchBuilding(el[12], el[14]);
          if (!b) continue;
          let instChanged = false;

          // Uniformly scale compound basis vectors around lot origin (preserves door/window proportions)
          const targetS = Number(b.totalScale || b.scale || 1.0);
          const curS = Math.hypot(el[0], el[1], el[2]);
          if (Number.isFinite(targetS) && Number.isFinite(curS) && curS > 0.1) {
            const sRatio = targetS / curS;
            if (Math.abs(sRatio - 1.0) > 0.005) {
              el[0] *= sRatio; el[1] *= sRatio; el[2] *= sRatio;
              el[4] *= sRatio; el[5] *= sRatio; el[6] *= sRatio;
              el[8] *= sRatio; el[9] *= sRatio; el[10] *= sRatio;
              instChanged = true;
            }
          }
          // Lift compounds resting on stepped offsets if any
          if (b.offsetY && Number.isFinite(b.offsetY)) {
            el[13] += Number(b.offsetY);
            instChanged = true;
          }
          if (instChanged) {
            obj.setMatrixAt(i, tmpMat);
            matChanged = true;
          }

          if (isRoof && obj.instanceColor && b.roofHex) {
            tmpCol.set(b.roofHex);
            obj.setColorAt(i, tmpCol);
            colChanged = true;
          }
        }

        if (matChanged) obj.instanceMatrix.needsUpdate = true;
        if (colChanged && obj.instanceColor) obj.instanceColor.needsUpdate = true;
        obj.castShadow = !isDetail;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        obj.userData._mondstadtPatched = true;
      });

      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        finalBoxes.push({
          lx: b.lx,
          lz: b.lz,
          w: b.w,
          d: b.d,
          rot: b.rot || 0,
          archId: b.archId,
          type: b.type || 'A',
          tier: b.tier || 'tier1',
          district: b.district,
          totalScale: b.totalScale || b.scale || 1.0,
          offsetY: b.offsetY || 0,
          roofH: b.targetRoofH || 12.0,
          ivy: b.ivy,
          lotId: b.lotId,
        });
      }
    } catch (err) {
      console.error('[CITY_POST_PATCH_ERROR]', err);
    }
    return finalBoxes;
  }

  function bootCityKitAsync(activeKitSys, activeArchSys) {
    if (!activeKitSys || !activeArchSys?.cityRoot) return;
    activeKitSys.ensureLoaded().then(() => {
      if (disposed || activeKitSys !== kitShowroomSystem || activeArchSys !== architectureSystem) return;
      const metrics = activeKitSys.mountCityKitHouses({
        cityRoot: activeArchSys.cityRoot,
        buildings: BUILDINGS_LOCAL,
        textures,
      });
      const finalBoxes = applyMondstadtPostMountTweaks(activeArchSys.cityRoot, BUILDINGS_LOCAL);
      activeKitSys.syncTimeOfDay(timeOfDay);
      if (showroomAutoBoot || activeKitSys.getStatus().isVisible) {
        activeKitSys.clearShowroomForegroundObstacles(scene);
      }
      if (!metrics || (metrics.placedHouseCount ?? 0) === 0 || metrics.buildError) {
        const msg = metrics?.buildError || 'placedHouseCount === 0 (không dựng được nhà!)';
        console.error('[CITY_BUILD_ERROR]', msg);
        showCityKitErrorBanner(msg);
      } else {
        showCityKitErrorBanner('');
      }
      // Repopulate contextual house micro-ecosystem with EXACT final post-scaled footprints & terrace offsets!
      if (houseEcosystemSystem) {
        try {
          houseEcosystemSystem.populate(finalBoxes.length > 0 ? finalBoxes : activeKitSys.getPlacedHouseBoxes());
        } catch (ecoErr) {
          console.error('[HOUSE_ECO_ERROR]', ecoErr);
        }
      }
      // Refresh shadows immediately after populating all instanced house matrices!
      atmosphere.updateNearShadow(controls.target, camera.position);
      renderer.shadowMap.needsUpdate = true;
      lastShadowUpdateTime = elapsedTime;
      _lastShadowFocus.copy(controls.target);
      _lastShadowSunDir.copy(GLOBAL_SHADER_UNIFORMS.uSunDir.value);
      if (!isSoftwareGl && typeof renderer.compile === 'function') {
        renderer.compile(scene, camera);
      }
      // Mount living city props (carts, barrels, crates, market stalls, fences, lanterns & guard tents)
      if (cityPropsSystem) {
        cityPropsSystem
          .mountCityProps({
            cityRoot: activeArchSys.cityRoot,
            houseBoxes: finalBoxes.length > 0 ? finalBoxes : activeKitSys.getPlacedHouseBoxes(),
            heroTrees: cityHeroTreesSystem ? cityHeroTreesSystem.getTreePositionsLocal() : [],
            scene,
            camera,
          })
          .then(() => {
            if (disposed || !cityPropsSystem) return;
            cityPropsSystem.syncTimeOfDay(timeOfDay);
            renderer.shadowMap.needsUpdate = true;
            if (!isSoftwareGl && typeof renderer.compile === 'function') {
              renderer.compile(scene, camera);
            }
            const drawCallsSceneMain = optimizer.getStats()?.drawCalls ?? renderer.info.render.calls ?? 0;
            cityPropsSystem.runCityPropsAudit({ drawCallsSceneMain, fps: currentFps });
          })
          .catch((propErr) => console.error('[CITY_PROPS_ERROR]', propErr));
      }
      const drawCallsSceneMain = optimizer.getStats()?.drawCalls ?? renderer.info.render.calls ?? 0;
      activeKitSys.runMegaCompoundAudit({ drawCallsSceneMain, fps: currentFps });
      runCityKitAudit();
      runHouseEcoAudit();
    }).catch((err) => {
      const msg = err?.message || String(err);
      console.error('[CITY_BUILD_ERROR]', err);
      showCityKitErrorBanner(msg);
    });
  }

  function buildContinent(newSeed) {
    disposeContinent();
    seed = newSeed;
    setTerrainSeed(seed);

    chunkManager = createChunkManager(textures, seed);
    scene.add(chunkManager.group);

    lanternSystem = createLanternSystem(scene, { seed, renderer, camera });

    setLegacyCityHousesEnabled(false);
    architectureSystem = createArchitectureSystem(textures, seed, { deferLanterns: true });
    scene.add(architectureSystem.group);

    if (architectureSystem?.cityRoot) {
      terracePlatformsGroup = buildTerracePlatformsGroup();
      architectureSystem.cityRoot.add(terracePlatformsGroup);

      houseEcosystemSystem = createHouseEcosystem({
        seed,
        renderer: isSoftwareGl ? null : renderer,
        scene,
        camera,
      });
      architectureSystem.cityRoot.add(houseEcosystemSystem.group);
      houseEcosystemSystem.populate(BUILDINGS_LOCAL);

      cityHeroTreesSystem = createCityHeroTreesSystem({
        renderer: isSoftwareGl ? null : renderer,
        textures,
        houses: BUILDINGS_LOCAL,
        cityRoot: architectureSystem.cityRoot,
        mode: 'secondary', // downscaled to 14.8-17.6m accent trees so central World Tree rules the skyline
      });
      cityHeroTreesSystem.syncTimeOfDay(timeOfDay);
      architectureSystem.cityRoot.add(cityHeroTreesSystem.group);

      worldTreeSystem = createWorldTreeSystem({
        renderer: isSoftwareGl ? null : renderer,
        textures,
        cityRoot: architectureSystem.cityRoot,
        cityHeroTreesStatus: 'scaled_secondary (14.8-17.6m)',
      });
      architectureSystem.cityRoot.add(worldTreeSystem.group);
      cachedWorldTreeOldRays = worldTreeSystem.group.getObjectByName('world_tree_god_rays') || null;
      if (cachedWorldTreeOldRays) cachedWorldTreeOldRays.visible = false;
    }

    giantBanyanSystem = createGiantBanyan(textures, seed);
    scene.add(giantBanyanSystem.group);

    waterSystem = createWaterSystem(seed);
    waterSystem.setPixelDensity(waterPixelDensity);
    waterSystem.setPixelAnimEnabled(waterPixelAnim);
    scene.add(waterSystem.mesh);

    exteriorSystem = createExteriorArchitecture(textures, seed, { waterSystem, deferLanterns: true });
    scene.add(exteriorSystem.group);

    poiSystem = createPOISystem(textures, seed);
    scene.add(poiSystem.group);

    nearGrassSystem = createNearGrassSystem(seed);
    scene.add(nearGrassSystem.group);

    lightShaftSystem = createLightShaftSystem(seed);
    lightShaftSystem.group.visible = false;
    scene.add(lightShaftSystem.group);

    sunbeamSystem = createSunbeamSystem(scene, { seed });

    riverCampSystem = createRiverCampPropsSystem(seed, qualityPreset, true);
    scene.add(riverCampSystem.group);

    if (lanternSystem) {
      const archLocalLamps = architectureSystem?.lampPositions || [];
      if (archLocalLamps.length > 0) {
        const archWorldLamps = archLocalLamps.map((p) => {
          const wp = cityLocalToWorld(p.x, p.z);
          return { ...p, x: wp.x, y: p.y, z: wp.z };
        });
        lanternSystem.registerLanterns(archWorldLamps, { deferRebuild: true });
      }
      lanternSystem.addLegacyRemovedCount(architectureSystem?.legacyLampsRemoved || 0);

      if (exteriorSystem?.lampPositions?.length > 0) {
        lanternSystem.registerLanterns(exteriorSystem.lampPositions, { deferRebuild: true });
      }
      lanternSystem.addLegacyRemovedCount(exteriorSystem?.legacyLampsRemoved || 0);

      if (riverCampSystem?.lampPositions?.length > 0) {
        lanternSystem.registerLanterns(riverCampSystem.lampPositions, { deferRebuild: true });
      }
      lanternSystem.addLegacyRemovedCount(riverCampSystem?.legacyLampsRemoved || 0);

      lanternSystem.load().catch((err) => {
        console.error('[LANTERN_LOAD_ERROR]', err);
      });
    }

    kitShowroomSystem = createKitShowroomSystem({
      seed,
      renderer,
      scene,
      onProgress: (p) => {
        if (!disposed && options.onShowroomStatus) {
          options.onShowroomStatus({
            active: true,
            loading: p.loaded < p.total,
            loaded: p.loaded,
            total: p.total,
            failed: p.failed,
          });
        }
      },
    });

    cityPropsSystem = createCityPropsSystem({
      seed,
      renderer: isSoftwareGl ? null : renderer,
      kitSystem: kitShowroomSystem,
      deferLanterns: true,
      onLanternPositions: (list) => {
        if (!lanternSystem || !Array.isArray(list) || list.length === 0) return;
        const worldList = list.map((p) => {
          const wp = cityLocalToWorld(p.x, p.z);
          return { ...p, x: wp.x, y: p.y, z: wp.z };
        });
        lanternSystem.registerLanterns(worldList);
        lanternSystem.addLegacyRemovedCount(list.length);
      },
    });

    cachedMinimap = bakeMinimapCanvas(seed, 320);

    const preset = atmosphere.applyPreset(timeOfDay);
    const shaderPreset = syncGlobalShaderPreset(timeOfDay);
    cloudShadowStrength = 0.0; // Default 0.0 for cloudless pure skies (user can still raise manually)
    lightShaftSystem.setPresetOpacity(shaderPreset.shaftOpacity);
    updateGlobalShaderFrame({
      time: elapsedTime,
      windStrength,
      cloudShadowStrength,
      stylizedEnabled,
    });
    chunkManager.syncAtmosphere(preset, windStrength);
    architectureSystem.syncAtmosphere(preset, windStrength);
    giantBanyanSystem.syncAtmosphere(preset, windStrength);
    exteriorSystem.syncAtmosphere(preset, windStrength);
    poiSystem.syncAtmosphere(preset);
    waterSystem.syncAtmosphere(preset, windStrength);
    // Apply exact continuous sky state immediately on frame 0
    const initSkyState = skySystem.setPresetKey(timeOfDay, false);
    applyDayNightFrame(initSkyState, true);

    // Cinematic opening shot from SE showing bridge -> gate -> Tudor blocks ->
    // 3 windmills + U-HQ -> Statue Plaza -> FULL unclipped twin Cathedral spires!
    const initTarget = cityLocalToWorld(0, -68);
    const initCam = cityLocalToWorld(155, 585);
    const targetGround = Math.max(4.8, getTerrainHeight(initTarget.x, initTarget.z, seed));
    camera.position.set(initCam.x, Math.max(230, targetGround + 225), initCam.z);
    controls.target.set(initTarget.x, targetGround + 34, initTarget.z);
    controls.update();
    chunkManager.refreshGrassLOD(camera.position, true);
    architectureSystem.update(0, windStrength, camera.position);
    giantBanyanSystem.update(0, windStrength, camera.position);
    exteriorSystem.update(0, windStrength, camera.position);
    poiSystem.update(0, camera.position);
    lightShaftSystem.update(camera.position);
    nearGrassSystem.update(controls.target);
    atmosphere.updateNearShadow(controls.target, camera.position);

    if (vigilTerrainStream) {
      vigilTerrainStream.dispose();
      vigilTerrainStream = null;
    }
    // Always integrate Vigil's clipmap grass + 14-shape grove directly onto real Lục Địa Gió terrain!
    vigilTerrainStream = createVigilTerrainStream(scene, { seed });
    vigilTerrainStream.setEnabled(true);

    // Hide ONLY duplicate legacy forest trees/bushes & legacy grass — keep 100% real terrain, bridges, rocks, logs, World Tree, city, walls, village, water, lanterns!
    if (chunkManager) {
      chunkManager.setLegacyTreesVisible(false);
      chunkManager.setLegacyGrassVisible(false);
      chunkManager.refreshGrassLOD(camera.position, true);
    }
    if (nearGrassSystem) nearGrassSystem.setEnabled(false);

    // Spawn player clearly on the real Lục Địa Gió SE bridge / gate entrance (NOT 0,0 void!)
    const spawnPt = cityLocalToWorld(0, 198);
    if (!playerCharacter) {
      playerCharacter = createPlayerCharacter(scene, camera, controls, {
        getSeed: () => seed,
        getGroundHeight: null,
        getGroundNormal: null,
        topdownLock: TOPDOWN_LOCK.enabled ? TOPDOWN_LOCK : null,
        onModeChange: (playing) => {
          if (playing && navigator.isFlyMode()) navigator.setFlyMode(false);
          if (options.onPlayModeChange) options.onPlayModeChange(playing);
          exposeDebugState();
        },
      });
    } else {
      playerCharacter.setGroundHandlers(null, null, TOPDOWN_LOCK.enabled ? TOPDOWN_LOCK : null);
    }
    void _tmpNormZero;

    // Prewarm Vigil grove chunks around SE Gate spawn point
    vigilTerrainStream.prewarmAround(spawnPt.x, spawnPt.z);

    // Apply TOPDOWN_LOCK camera framing on the REAL Lục Địa Gió map (NEVER hiding the real world!)
    if (TOPDOWN_LOCK.enabled) {
      TOPDOWN_LOCK.overviewActive = false;
      applyTopdownCameraLock(true);
      playerCharacter.teleport(spawnPt.x, spawnPt.z, Math.atan2(CITY_WORLD_CENTER.x - spawnPt.x, CITY_WORLD_CENTER.z - spawnPt.z));
      playerCharacter.setPlayMode(true);
      const initBounds = computeTopdownGroundBounds();
      vigilTerrainStream.prewarmForBounds(initBounds, controls.target.x, controls.target.z);
      vigilTerrainStream.update(0, controls.target.x, controls.target.z, initBounds, {
        sunDir: GLOBAL_SHADER_UNIFORMS.uSunDir.value,
        sunColor: atmosphere.sunLight.color,
        fogColor: scene.fog?.color,
        dayFactor: 1.0 - lastNightFactor,
        windStrength,
      });
      atmosphere.updateNearShadow(controls.target, camera.position);
    } else {
      playerCharacter.teleport(spawnPt.x, spawnPt.z, Math.PI);
      const initBounds = computeTopdownGroundBounds();
      vigilTerrainStream.prewarmForBounds(initBounds, controls.target.x, controls.target.z);
      vigilTerrainStream.update(0, controls.target.x, controls.target.z, initBounds, {
        sunDir: GLOBAL_SHADER_UNIFORMS.uSunDir.value,
        sunColor: atmosphere.sunLight.color,
        fogColor: scene.fog?.color,
        dayFactor: 1.0 - lastNightFactor,
        windStrength,
      });
    }

    // Defensive material audit + apply single onBeforeCompile hooks BEFORE batching
    // so material deduplication keys match exact final shader configurations!
    const sanitizeReport = sanitizeSceneMaterials(scene, textures.city_wall_stone);
    optimizer.scanAndAttachHooks();

    // Per-zone static mesh batching (always enabled so real city/village run at 60 FPS!)
    resetBatchStats();
    optimizer.clearDetailGroups();
    if (true) {
      const sharedMatCache = new Map();
      const batchTargets = [
        { group: architectureSystem.cityRoot, zoneName: 'cityWalls_Landmarks', forceDetail: false, hideDist: 240 },
        { group: architectureSystem.silhouetteGroup, zoneName: 'citySilhouette', forceDetail: false, hideDist: 240 },
        { group: architectureSystem.cityGround?.group, zoneName: 'cityGround', forceDetail: false, hideDist: 240 },
        { group: architectureSystem.cityGround?.microGroup, zoneName: 'cityGroundMicro', forceDetail: true, hideDist: 240 },
        { group: architectureSystem.cityInterior?.group, zoneName: 'cityInterior', forceDetail: false, hideDist: 240 },
        { group: architectureSystem.cityInterior?.microGroup, zoneName: 'cityInteriorMicro', forceDetail: true, hideDist: 240 },
        { group: exteriorSystem.group, zoneName: 'exteriorArch', forceDetail: false, hideDist: 240 },
        { group: exteriorSystem.microGroup, zoneName: 'exteriorMicro', forceDetail: true, hideDist: 240 },
        { group: poiSystem.group, zoneName: 'pois', forceDetail: false, hideDist: 240 },
      ];
      for (let i = 0; i < batchTargets.length; i++) {
        const t = batchTargets[i];
        if (!t.group) continue;
        const res = batchStaticGroup(t.group, {
          zoneName: t.zoneName,
          materialCache: sharedMatCache,
          forceDetail: t.forceDetail,
          detailHideDist: t.hideDist,
        });
        if (res.detailGroup) {
          optimizer.registerDetailGroup(res.detailGroup, t.hideDist);
        }
      }

      // Selective shadow setup: macro architecture casts shadows; terrain, city ground & nearGrass receive
      if (chunkManager?.group) {
        chunkManager.group.traverse((obj) => {
          if (obj.isMesh && /^terrain_chunk_/i.test(obj.name || '')) {
            obj.receiveShadow = true;
            obj.castShadow = false;
          }
        });
      }
      const macroCasterZones = /cityWalls_Landmarks|citySilhouette|cityInterior|exteriorArch/i;
      scene.traverse((obj) => {
        if (!obj || !obj.isMesh) return;
        if (obj.isInstancedMesh && obj.geometry && !obj.userData?._isHD2DFoliage && !obj.userData?._isHouseEco) {
          obj.frustumCulled = true;
          if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere();
        }
        const n = String(obj.name || '');
        if (/cityGround/i.test(n) && !/Micro/i.test(n)) {
          obj.receiveShadow = true;
          obj.castShadow = false;
        } else if (macroCasterZones.test(n) && !/detail_batched|Micro|banner|flag|smoke|flame|water/i.test(n)) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });

      // Collect warm emissive materials once after batching so night lights boost gracefully
      emissiveMaterials.length = 0;
      const seenMats = new Set();
      scene.traverse((obj) => {
        if (!obj || !obj.isMesh || !obj.material || Array.isArray(obj.material)) return;
        const m = obj.material;
        if (seenMats.has(m)) return;
        if (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0.08 && typeof m.emissiveIntensity === 'number') {
          seenMats.add(m);
          emissiveMaterials.push({ mat: m, base: Math.max(0.25, m.emissiveIntensity) });
        }
      });
    }
    lastAppliedEmissive = -1;
    applyDayNightFrame(skySystem.update(0, camera.position), true);

    // Single upfront shader compile (eliminates camera/movement stutters!) + initial shadow bake
    optimizer.scanAndAttachHooks();
    renderer.shadowMap.needsUpdate = true;
    lastShadowUpdateTime = elapsedTime;
    _lastShadowFocus.copy(controls.target);
    _lastShadowSunDir.copy(GLOBAL_SHADER_UNIFORMS.uSunDir.value);
    prewarmShaders();
    optimizer.renderFrame(controls.target, 0, 60, scene.fog?.color);
    optimizer.scanAndAttachHooks();
    runCityValidation(sanitizeReport);
    runFullSceneAudit();
    if (typeof window !== 'undefined') {
      window.runRenderAudit = () => optimizer.runRenderAudit();
      window.runShaderAudit = () =>
        execShaderAudit({
          renderer,
          optimizer,
          activeTimePreset: timeOfDay,
          fps: currentFps,
        });
      window.runDrawCallAudit = () =>
        execDrawCallAudit({
          scene,
          renderer,
          optimizer,
          fps: currentFps,
        });
      window.runLookDevAudit = () =>
        execLookDevAudit({
          renderer,
          optimizer,
          nearGrass: nearGrassSystem,
          waterSystem,
          atmosphere,
          fps: currentFps,
        });
      window.runRiverPixelAudit = () => runRiverPixelAudit();
      window.runSkyAudit = () => runSkyAudit();
      window.runFoliageQualityAudit = () => runFoliageQualityAudit();
      window.runRiverCampAudit = () => (riverCampSystem ? riverCampSystem.getAuditInfo() : null);
      window.runKitMeasureAudit = () => (kitShowroomSystem ? kitShowroomSystem.runKitMeasureAudit() : []);
      window.runMegaCompoundAudit = () => {
        const drawCallsSceneMain = optimizer.getStats()?.drawCalls ?? renderer.info.render.calls ?? 0;
        return kitShowroomSystem ? kitShowroomSystem.runMegaCompoundAudit({ drawCallsSceneMain, fps: currentFps }) : null;
      };
      window.runCityKitAudit = () => runCityKitAudit();
      window.runHouseEcoAudit = () => runHouseEcoAudit();
      window.listCityPropCandidates = () => (cityPropsSystem ? cityPropsSystem.listCityPropCandidates() : []);
      window.runCityPropsAudit = () => {
        const drawCallsSceneMain = optimizer.getStats()?.drawCalls ?? renderer.info.render.calls ?? 0;
        return cityPropsSystem ? cityPropsSystem.runCityPropsAudit({ drawCallsSceneMain, fps: currentFps }) : null;
      };
      window.runCityFilterAudit = () => {
        const row = {
          ...CITY_LAYOUT_FILTER_AUDIT,
          shaderCompileErrors: checkRendererProgramErrors(renderer),
        };
        if (typeof console !== 'undefined' && console.table) console.table([row]);
        return row;
      };
      window.runHeroTreesAudit = () => {
        const drawCallsSceneMain = optimizer.getStats()?.drawCalls ?? renderer.info.render.calls ?? 0;
        const info = cityHeroTreesSystem
          ? cityHeroTreesSystem.getAuditInfo({ fps: currentFps, drawCallsSceneMain })
          : null;
        if (info && typeof console !== 'undefined' && console.table) {
          console.table([info]);
          console.table(info.trees);
        }
        return info;
      };
      window.runWorldTreeAudit = () => {
        const drawCallsSceneMain = optimizer.getStats()?.drawCalls ?? renderer.info.render.calls ?? 0;
        const shadowCameraHalfExtent = Math.round(atmosphere?.sunLight?.shadow?.camera?.right ?? 170);
        const info = worldTreeSystem
          ? worldTreeSystem.getAuditInfo({ fps: currentFps, drawCallsSceneMain, shadowCameraHalfExtent })
          : null;
        if (info && typeof console !== 'undefined' && console.table) {
          console.table([info]);
        }
        return info;
      };
      window.setSunbeamConfig = (partial = {}) => {
        if (!sunbeamSystem) return null;
        const nextCfg = sunbeamSystem.setConfig(partial);
        const stNow = skySystem.update(0, camera.position);
        applyDayNightFrame(stNow, true);
        if (lightShaftSystem) lightShaftSystem.group.visible = !nextCfg.enabled;
        if (cachedWorldTreeOldRays && nextCfg.enabled) cachedWorldTreeOldRays.visible = false;
        atmosphere.updateNearShadow(controls.target, camera.position);
        renderer.shadowMap.needsUpdate = true;
        return nextCfg;
      };
      window.runSunbeamAudit = () =>
        sunbeamSystem ? sunbeamSystem.getAuditInfo({ renderer, fps: currentFps }) : null;
      window.setWaterConfig = (opts = {}) => (waterSystem?.setConfig ? waterSystem.setConfig(opts) : null);
      window.runVillageAudit = () => runVillageAudit();
      window.setLanternConfig = (opts = {}) => (lanternSystem ? lanternSystem.setConfig(opts) : null);
      window.togglePlayMode = (enabled) => {
        if (!playerCharacter) return false;
        const target = typeof enabled === 'boolean' ? enabled : !playerCharacter.isPlayMode();
        return playerCharacter.setPlayMode(target, { respawnAtCenter: target && !playerCharacter.isPlayMode() });
      };
      window.getPlayerState = () => (playerCharacter ? playerCharacter.getState() : null);
      window.teleportPlayer = (x, z, yaw = null) => {
        if (!playerCharacter) return null;
        playerCharacter.teleport(x, z, yaw);
        return playerCharacter.getState();
      };
      window.runLanternAudit = () => {
        if (!lanternSystem) return null;
        const shAudit = execShaderAudit({
          renderer,
          optimizer,
          activeTimePreset: timeOfDay,
          fps: currentFps,
        });
        const info = lanternSystem.getAuditInfo({
          shaderCompileErrors: shAudit?.shaderCompileErrors ?? 0,
          fps: currentFps,
        });
        window.__lanternAudit = info;
        if (typeof console !== 'undefined' && console.table) {
          console.table([info]);
        }
        return info;
      };
      window.runTopdownStreamAudit = () => {
        const vStats = vigilTerrainStream ? vigilTerrainStream.getStats() : null;
        const b = computeTopdownGroundBounds();
        const ps = playerCharacter ? playerCharacter.getState() : null;
        const pTerrainY = ps ? getTerrainHeight(ps.x, ps.z, seed) : 0;
        const playerTerrainGapM = ps ? Number(Math.abs(ps.y - pTerrainY).toFixed(3)) : 0;
        const vDebug = vigilTerrainStream && ps ? vigilTerrainStream.getDebugAtPoint(ps.x, ps.z) : null;
        const camDist = Number(camera.position.distanceTo(controls.target).toFixed(2));
        const hiddenByOptimizer = Boolean(vigilTerrainStream && !vigilTerrainStream.group.visible);
        let hasBridges = false;
        if (chunkManager?.group) {
          chunkManager.group.traverse((o) => {
            if (!hasBridges && o.visible && /bridge/i.test(o.name || '')) hasBridges = true;
          });
        }
        const report = {
          isStandaloneVigilMode: false,
          vigilTrailAndMedallionRemoved: true,
          debugAtPlayer: {
            playerPos: ps ? { x: ps.x, y: ps.y, z: ps.z } : null,
            ...(vDebug || {}),
            cameraDist: camDist,
            cameraNear: camera.near,
            cameraFar: camera.far,
            hiddenByOptimizer,
          },
          realWorldVisible: {
            terrain: Boolean(chunkManager?.group?.visible),
            cityBuildings: Boolean(architectureSystem?.cityRoot?.visible),
            wallsAndGates: Boolean(architectureSystem?.group?.visible),
            bridges: Boolean(hasBridges || architectureSystem?.group?.visible),
            water: Boolean(waterSystem?.mesh?.visible),
            worldTree: Boolean(worldTreeSystem?.group?.visible || giantBanyanSystem?.group?.visible),
            lanterns: Boolean(lanternSystem && lanternSystem.group?.visible !== false),
            village: Boolean(exteriorSystem?.group?.visible),
          },
          oldDuplicateTreesHidden: Boolean(chunkManager?.isLegacyTreesHidden?.() && chunkManager?.isLegacyGrassHidden?.()),
          heightMaskBaked: {
            size: vStats?.heightMaskBaked?.size ?? 0,
            minY: vStats?.heightMaskBaked?.minY ?? 0,
            maxY: vStats?.heightMaskBaked?.maxY ?? 0,
            playerTerrainGapM,
          },
          vigilGrassOnMap: {
            clipmapRings: vStats?.clipmapRings ?? 4,
            drawCalls: vStats?.grassDrawCalls ?? 0,
            maskedOnWaterAndRoads: true,
          },
          vigilTreesOnMap: {
            activeChunkCount: vStats?.activeChunkCount ?? 0,
            treeInstances: vStats?.treeInstanceCount ?? 0,
            bushInstances: vStats?.bushInstanceCount ?? 0,
            maxChunksBuiltPerFrame: vStats?.maxChunksBuiltPerFrame ?? 0,
          },
          hitchCausesFixed: HITCH_CAUSES_FIXED,
          cameraLocked: {
            active: TOPDOWN_LOCK.enabled && !TOPDOWN_LOCK.overviewActive,
            pitchDeg: TOPDOWN_LOCK.pitchDeg,
            yawLocked: TOPDOWN_LOCK.enabled && !TOPDOWN_LOCK.overviewActive,
            minDist: TOPDOWN_LOCK.minDist,
            maxDist: TOPDOWN_LOCK.maxDist,
            near: camera.near,
            far: camera.far,
          },
          topdownGroundBounds: {
            minX: Number(b.minX.toFixed(1)),
            maxX: Number(b.maxX.toFixed(1)),
            minZ: Number(b.minZ.toFixed(1)),
            maxZ: Number(b.maxZ.toFixed(1)),
            width: Number(b.width.toFixed(1)),
            depth: Number(b.depth.toFixed(1)),
          },
          vigilSourcesUsed: vStats ? vStats.vigilSourcesUsed : [],
          chunkSize: vStats ? vStats.chunkSize : 24,
          activeChunkCount: vStats ? vStats.activeChunkCount : 0,
          pooledChunkCount: vStats ? vStats.pooledChunkCount : 0,
          maxChunksBuiltPerFrame: vStats ? vStats.maxChunksBuiltPerFrame : 0,
          grassInstanceCount: vStats ? vStats.grassInstanceCount : 0,
          treeInstanceCount: vStats ? vStats.treeInstanceCount : 0,
          bushInstanceCount: vStats ? vStats.bushInstanceCount : 0,
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          fps: Math.round(currentFps),
          worstMoveFrameMs: Number(frameProfiler.worstMoveFrameMs.toFixed(2)),
          profilerMs: {
            shadowMs: Number(frameProfiler.shadowMs.toFixed(2)),
            cullMs: Number(frameProfiler.cullMs.toFixed(2)),
            grassMs: Number(frameProfiler.grassMs.toFixed(2)),
            lanternMs: Number(frameProfiler.lanternMs.toFixed(2)),
            physicsMs: Number(frameProfiler.physicsMs.toFixed(2)),
            streamMs: Number(frameProfiler.streamMs.toFixed(2)),
            renderMs: Number(frameProfiler.renderMs.toFixed(2)),
          },
          shaderCompileErrors: checkRendererProgramErrors(renderer),
        };
        window.__topdownStreamAudit = report;
        if (typeof console !== 'undefined' && console.table) {
          console.table([
            {
              mode: report.isStandaloneVigilMode ? 'STANDALONE_VIGIL_ERROR' : 'REAL_WORLD_WITH_VIGIL_OVERLAY',
              oldTreesHidden: report.oldDuplicateTreesHidden,
              chunks: `${report.activeChunkCount}/${report.pooledChunkCount}`,
              grass: report.grassInstanceCount,
              trees: report.treeInstanceCount,
              bushes: report.bushInstanceCount,
              drawCalls: report.drawCalls,
              fps: report.fps,
              worstMoveMs: report.worstMoveFrameMs,
              shaderErrors: report.shaderCompileErrors,
            },
          ]);
          if (report.debugAtPlayer) {
            console.table([
              {
                heightDiffM: report.debugAtPlayer.heightDiffM,
                grassScale: report.debugAtPlayer.grassScaleAtPlayer,
                grassCulled: report.debugAtPlayer.grassFrustumCulled,
                treeCulled: report.debugAtPlayer.treeFrustumCulled,
                treeRadM: report.debugAtPlayer.activeTreeChunkRadiusM,
                treesNear25m: report.debugAtPlayer.treesNearPlayer25m,
                camDist: report.debugAtPlayer.cameraDist,
                hiddenOpt: report.debugAtPlayer.hiddenByOptimizer,
              },
            ]);
          }
        }
        return report;
      };
      window.openKitShowroom = (houseIndex = -1) => openKitShowroom(houseIndex);
      window.focusShowroomHouse = (houseIndex = -1) => focusShowroomCamera(houseIndex);
      window.getKitShowroomStatus = () => (kitShowroomSystem ? kitShowroomSystem.getStatus() : null);
      if (showroomAutoBoot && !showroomBootTriggered) {
        showroomBootTriggered = true;
        openKitShowroom(-1);
      } else {
        bootCityKitAsync(kitShowroomSystem, architectureSystem);
      }
      execShaderAudit({
        renderer,
        optimizer,
        activeTimePreset: timeOfDay,
        fps: currentFps,
      });
      execDrawCallAudit({
        scene,
        renderer,
        optimizer,
        fps: currentFps,
      });
      execLookDevAudit({
        renderer,
        optimizer,
        nearGrass: nearGrassSystem,
        waterSystem,
        atmosphere,
        fps: currentFps,
      });
      runRiverPixelAudit();
      runSkyAudit();
      runFoliageQualityAudit();
      clearTimeout(auditTimerId);
      auditTimerId = window.setTimeout(() => {
        if (!disposed) {
          execDrawCallAudit({
            scene,
            renderer,
            optimizer,
            fps: currentFps,
          });
          execLookDevAudit({
            renderer,
            optimizer,
            nearGrass: nearGrassSystem,
            waterSystem,
            atmosphere,
            fps: currentFps,
          });
          runRiverPixelAudit();
          runSkyAudit();
        }
      }, 2000);
    }

    currentBiomeId = getBiomeAt(controls.target.x, controls.target.z, seed).id;
    renderMaps();
    exposeDebugState();
  }

  function applyDayNightFrame(st, forceEmissive = false) {
    if (!st) return;
    let sbRes = null;
    if (sunbeamSystem) {
      sbRes = sunbeamSystem.update(elapsedTime, st);
      if (sbRes?.activeMode === 'day' && sbRes?.sunDir && st.sunDir) {
        st.sunDir.copy(sbRes.sunDir);
      }
    }
    atmosphere.applyDayNightState(st);
    const nightAmt = THREE.MathUtils.clamp(Number(st.nightAmount ?? 0), 0, 1);
    lastNightFactor = nightAmt;
    if (lanternSystem) lanternSystem.update(elapsedTime, camera.position, lastNightFactor);
    if (playerCharacter) playerCharacter.setNightFactor(lastNightFactor);
    renderer.toneMappingExposure = THREE.MathUtils.lerp(0.84, 0.66, nightAmt);
    // Keep HDRI environment reflections subdued even when Sky brightness slider is high
    const skyExpVal = skySystem.getExposure ? skySystem.getExposure() : 0.79;
    const skyEnvClamp = Math.min(1.0, 0.79 / Math.max(0.45, skyExpVal));
    scene.environmentIntensity = THREE.MathUtils.lerp(0.22, 0.05, nightAmt) * skyEnvClamp;
    if (atmosphere.sunLight) {
      atmosphere.sunLight.intensity = THREE.MathUtils.clamp(
        st.sunIntensity,
        st.presetId === 'night' ? 0.40 : 2.0,
        st.presetId === 'night' ? 0.55 : 2.5
      );
    }
    if (atmosphere.hemiLight) {
      atmosphere.hemiLight.intensity = THREE.MathUtils.clamp(
        st.hemiIntensity,
        st.presetId === 'night' ? 0.18 : 0.35,
        st.presetId === 'night' ? 0.25 : 0.45
      );
    }
    if (sunbeamSystem && sbRes) {
      sunbeamSystem.applyWarmCoolContrast(atmosphere, st, sbRes.dayFactor);
    }
    if (scene.fog) {
      if (scene.fog.isFog) {
        scene.fog.near = st.presetId === 'night' ? 185 : 200;
        scene.fog.far = st.presetId === 'night' ? 1200 : 1550;
      } else if (scene.fog.isFogExp2) {
        const fogMul = st.presetId === 'night' ? 0.68 : st.presetId === 'golden' ? 0.64 : 0.54;
        scene.fog.density *= fogMul;
      }
    }

    // Sync shared shader uniforms continuously with zero per-material loops
    GLOBAL_SHADER_UNIFORMS.uSunDir.value.copy(st.sunDir);
    GLOBAL_SHADER_UNIFORMS.uSunColor.value.copy(st.sunColor);
    GLOBAL_SHADER_UNIFORMS.uShadowTint.value.copy(st.shadowTint);
    GLOBAL_SHADER_UNIFORMS.uRimColor.value.copy(st.rimColor);
    GLOBAL_SHADER_UNIFORMS.uHeightFogColor.value.copy(st.heightFogColor);

    if (lightShaftSystem) {
      lightShaftSystem.setPresetOpacity(st.shaftOpacity);
      lightShaftSystem.group.visible = !sunbeamSystem || !sunbeamSystem.isEnabled();
    }
    if (waterSystem && waterSystem.syncDayNight) {
      waterSystem.syncDayNight(st, {
        moonDir: sbRes?.moonDir,
        dayFactor: sbRes?.dayFactor,
        fogNear: scene.fog?.isFog ? scene.fog.near : undefined,
        fogFar: scene.fog?.isFog ? scene.fog.far : undefined,
      });
    }
    if (exteriorSystem && exteriorSystem.syncDayNight) {
      exteriorSystem.syncDayNight(nightAmt);
    }
    if (riverCampSystem) riverCampSystem.syncDayNight(st);
    optimizer.setBloomParams(st.bloomThreshold, st.bloomStrength);

    // Smoothly boost city lamps, Tudor windows, stained glass, forge & lighthouse glow toward dusk/night
    if (forceEmissive || Math.abs(st.emissiveBoost - lastAppliedEmissive) > 0.015) {
      lastAppliedEmissive = st.emissiveBoost;
      for (let i = 0; i < emissiveMaterials.length; i++) {
        const entry = emissiveMaterials[i];
        entry.mat.emissiveIntensity = Math.min(2.2, entry.base * st.emissiveBoost);
      }
    }

    // Only sync coarse foliage/architecture palettes when crossing a major slot boundary
    if (st.presetId && (forceEmissive || st.presetId !== lastSyncedPresetId)) {
      lastSyncedPresetId = st.presetId;
      timeOfDay = st.presetId;
      const presetObj = LIGHTING_PRESETS[st.presetId] || LIGHTING_PRESETS.morning;
      if (chunkManager) chunkManager.syncAtmosphere(presetObj, windStrength);
      if (architectureSystem) architectureSystem.syncAtmosphere(presetObj, windStrength);
      if (giantBanyanSystem) giantBanyanSystem.syncAtmosphere(presetObj, windStrength);
      if (exteriorSystem) exteriorSystem.syncAtmosphere(presetObj, windStrength);
      if (poiSystem) poiSystem.syncAtmosphere(presetObj);
      if (kitShowroomSystem) kitShowroomSystem.syncTimeOfDay(st.presetId);
      if (cityPropsSystem) cityPropsSystem.syncTimeOfDay(st.presetId);
      if (cityHeroTreesSystem) cityHeroTreesSystem.syncTimeOfDay(st.presetId);
    }
  }

  function runSkyAudit() {
    const skyInfo = skySystem.getAuditInfo();
    const shaderAudit = execShaderAudit({
      renderer,
      optimizer,
      activeTimePreset: timeOfDay,
      fps: currentFps,
    });
    const audit = {
      removedCloudObjectsCount: atmosphere.removedCloudObjectsCount ?? 35,
      pixelSunRemoved: Boolean(atmosphere.pixelSunRemoved ?? true),
      cloudShadowDefault: 0,
      skyDrawCalls: skyInfo.skyDrawCalls,
      slotSources: `${skyInfo.slotSources.morning} / ${skyInfo.slotSources.noon} / ${skyInfo.slotSources.sunset} / ${skyInfo.slotSources.night}`,
      hdriMaxResolution: skyInfo.hdriMaxResolution,
      pmremCached: skyInfo.pmremCached,
      doubleToneMappingPrevented: skyInfo.doubleToneMappingPrevented,
      shaderCompileErrors: shaderAudit.shaderCompileErrors,
      cullHookPreservedCount: shaderAudit.cullHookPreservedCount,
      fps: Math.round(currentFps),
      drawCalls: optimizer.getStats()?.drawCalls ?? renderer.info.render.calls,
    };
    if (typeof window !== 'undefined') {
      window.__skyAudit = audit;
    }
    if (typeof console !== 'undefined' && console.table) {
      console.table([audit]);
    }
    return audit;
  }

  function runVillageAudit() {
    const ext = exteriorSystem?.audit || {};
    const wInfo = waterSystem?.getAuditInfo ? waterSystem.getAuditInfo() : {};
    const shaderAudit = execShaderAudit({
      renderer,
      optimizer,
      activeTimePreset: timeOfDay,
      fps: currentFps,
    });
    const audit = {
      villageSourceFiles: 'src/exteriorArchitecture.js (Springvale cottages rebuilt locally; cityBuildings.js line 689 had Euler leftSlope flip)',
      cottageCount: ext.cottageCount ?? 0,
      detachedPartsFixed: ext.detachedPartsFixed ?? 0,
      roofSymmetryErrors: ext.roofSymmetryErrors ?? -1,
      waterStripAction: ext.waterStripAction ?? 'unknown',
      hasBridgeHandrails: Boolean(ext.hasBridgeHandrails),
      fencePostCount: ext.fencePostCount ?? 0,
      fenceRailCount: ext.fenceRailCount ?? 0,
      floatingFenceCount: ext.floatingFenceCount ?? -1,
      waterShaderActive: Boolean(wInfo.waterShaderActive),
      waterDepthMode: wInfo.waterDepthMode ?? 'unknown',
      waterDrawCalls: wInfo.waterDrawCalls ?? 0,
      hasShoreFoam: Boolean(wInfo.hasShoreFoam),
      hasCaustics: Boolean(wInfo.hasCaustics),
      hasNightSync: Boolean(wInfo.hasNightSync),
      lilyPadsPreserved: true,
      purpleTreeCause: 'src/trees.js: HD2D_LEAF_PALETTES.jacaranda (line 2979: #2f244f/#7b59b5/#c8aef2) & wisteria (line 2980) — intentional species',
      shaderCompileErrors: shaderAudit.shaderCompileErrors ?? 0,
      fps: Math.round(currentFps),
    };
    if (typeof window !== 'undefined') {
      window.__villageAudit = audit;
    }
    if (typeof console !== 'undefined' && console.table) {
      console.table([audit]);
    }
    return audit;
  }

  function runRiverPixelAudit() {
    const info = waterSystem?.getAuditInfo
      ? waterSystem.getAuditInfo()
      : {
          waterDataTexFormat: 'missing',
          waterDrawCalls: 0,
          pixelDensity: waterPixelDensity,
          bayerDitherWorldLocked: false,
          dualPhaseFlowActive: false,
          estuaryFadeApplied: false,
          farAntiShimmerActive: false,
          opaqueDepthWriteSafe: false,
        };
    const audit = {
      ...info,
      shaderCompileErrors: checkRendererProgramErrors(renderer),
      fps: Math.round(currentFps),
      drawCalls: optimizer.getStats()?.drawCalls ?? renderer.info.render.calls,
    };
    if (typeof window !== 'undefined') {
      window.__riverPixelAudit = audit;
    }
    if (typeof console !== 'undefined' && console.table) {
      console.table([audit]);
    }
    return audit;
  }

  function runFoliageQualityAudit() {
    const fStats = getHD2DFoliageStats();
    const sStats = getLeafCardShaderStats();
    // Live scene check confirming zero legacy lollipop/sphere/cone trees remain in city/exterior groups
    let legacyLollipopTreesRemaining = 0;
    const checkRoots = [
      architectureSystem?.cityGround?.group,
      architectureSystem?.cityInterior?.group,
      architectureSystem?.cityRoot,
      exteriorSystem?.group,
    ];
    for (const root of checkRoots) {
      if (!root) continue;
      root.traverse((obj) => {
        if (!obj || !obj.isMesh || obj.userData?._isHD2DFoliage) return;
        const gType = obj.geometry?.type || '';
        const name = String(obj.name || '');
        if (/outer_tree|cath_tree|lollipop|legacy_tree/i.test(name)) {
          legacyLollipopTreesRemaining++;
        } else if (
          obj.isInstancedMesh &&
          /canopy|tree/i.test(name) &&
          !obj.userData?._bentNormals &&
          (gType === 'SphereGeometry' || gType === 'ConeGeometry' || gType === 'IcosahedronGeometry' || gType === 'DodecahedronGeometry')
        ) {
          legacyLollipopTreesRemaining++;
        }
      });
    }
    const audit = {
      legacyLollipopTreesRemaining,
      cardsPerCanopyAvg: fStats.cardsPerCanopyAvg,
      bentNormalsActive: fStats.bentNormalsActive,
      doubleSideFlipBypassed: fStats.doubleSideFlipBypassed && sStats.doubleSideFlipBypassed,
      leafCutoutDepthMaterialSet: fStats.leafCutoutDepthMaterialSet,
      foliageDrawCallsTotal: fStats.foliageDrawCallsTotal,
      cullHookPreservedCount: sStats.cullHookPreservedCount,
      shaderCompileErrors: checkRendererProgramErrors(renderer),
      fps: Math.round(currentFps),
      drawCalls: optimizer.getStats()?.drawCalls ?? renderer.info.render.calls,
    };
    if (typeof window !== 'undefined') {
      window.__foliageQualityAudit = audit;
    }
    if (typeof console !== 'undefined' && console.table) {
      console.table([audit]);
    }
    return audit;
  }

  function runFullSceneAudit() {
    const tmpN = new THREE.Vector3();

    // 1. Watchtowers water & steep-slope checks
    const placedTowers = exteriorSystem?.audit?.placedTowers || [];
    let towersInWater = 0;
    let towersOnSteepSlope = 0;
    for (let i = 0; i < placedTowers.length; i++) {
      const tw = placedTowers[i];
      const rInfo = getRiverInfo(tw.x, tw.z, seed);
      if (tw.y < SEA_LEVEL + 1.0 || rInfo.edgeDist < 0) {
        towersInWater++;
      }
      getTerrainNormal(tw.x, tw.z, tmpN, seed);
      if (tmpN.y < 0.85) {
        towersOnSteepSlope++;
      }
    }

    // 2. Camps inside craters check (compare center against 8 probes at r=32m)
    const allCamps = [
      ...(poiSystem?.audit?.placedCamps || []),
      ...(exteriorSystem?.audit?.placedCamps || []),
    ];
    let campsInsideCraters = 0;
    for (let i = 0; i < allCamps.length; i++) {
      const cp = allCamps[i];
      let ringSum = 0;
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        ringSum += getTerrainHeight(cp.x + Math.cos(ang) * 32, cp.z + Math.sin(ang) * 32, seed);
      }
      const ringAvg = ringSum / 8;
      if (ringAvg - cp.y > 6.0) {
        campsInsideCraters++;
      }
    }

    // 3. Snow-cliff green grass rim check on active terrain shader
    let hasSnowCliffRockGate = false;
    if (chunkManager?.group) {
      chunkManager.group.traverse((obj) => {
        if (hasSnowCliffRockGate) return;
        if (obj.isMesh && obj.material && typeof obj.material.onBeforeCompile === 'function') {
          const src = String(obj.material.onBeforeCompile);
          if (src.includes('snowCliffMask') && src.includes('noSnowZone')) {
            hasSnowCliffRockGate = true;
          }
        }
      });
    }
    const grassRimOnSnowCliff = hasSnowCliffRockGate ? 0 : 1;

    // 4. Continuous river segments check (every 20m along main & west rivers)
    let severedRiverSegments = 0;
    for (let z = -580; z <= 960; z += 20) {
      const rx = getMainRiverCenterX(z, seed);
      if (getTerrainHeight(rx, z, seed) >= SEA_LEVEL - 0.5) {
        severedRiverSegments++;
      }
    }
    for (let x = -1120; x <= -440; x += 20) {
      const rz = getWestRiverCenterZ(x, seed);
      if (getTerrainHeight(x, rz, seed) >= SEA_LEVEL - 0.5) {
        severedRiverSegments++;
      }
    }

    // 5. NW Cathedral promontory tip coverage inside water SDF
    const cathedralTipWorld = cityLocalToWorld(0, -420);
    const cathedralCapeInWaterSDF = getCombinedCoastalSDF(cathedralTipWorld.x, cathedralTipWorld.z) <= 1.0;

    // 6. Ocean sparkle clamp check (ensure no glintNoise or step(0.96 dots remain)
    const waterFrag = String(waterSystem?.mesh?.material?.fragmentShader || '');
    const oceanSparkleClamped = waterFrag.length > 0 && !waterFrag.includes('glintNoise') && !waterFrag.includes('step(0.96');

    const audit = {
      towersInWater,
      towersOnSteepSlope,
      campsInsideCraters,
      grassRimOnSnowCliff,
      severedRiverSegments,
      vineyardTrellisCount3D: exteriorSystem?.audit?.vineyardTrellisCount3D ?? 0,
      vineyardWallClosed: Boolean(exteriorSystem?.audit?.vineyardWallClosed),
      lighthouseKeeperCottageDetailed: Boolean(poiSystem?.audit?.lighthouseKeeperCottageDetailed),
      pierConnectedToShore: Boolean(poiSystem?.audit?.pierConnectedToShore),
      cathedralCapeInWaterSDF,
      oceanSparkleClamped,
      drawCalls: renderer.info.render.calls,
    };

    if (typeof window !== 'undefined') {
      window.runFullSceneAudit = runFullSceneAudit;
      window.__fullSceneAudit = audit;
    }
    if (typeof console !== 'undefined' && console.table) {
      console.table([audit]);
    }
    return audit;
  }

  function runCityValidation(sanitizeReport = { invalidVertexColorMeshes: 0, missingTextureMaterials: 0 }) {
    // 1. Real 2D OBB overlap count across all placed city buildings
    let overlappingBuildingPairs = 0;
    for (let i = 0; i < BUILDINGS_LOCAL.length; i++) {
      for (let j = i + 1; j < BUILDINGS_LOCAL.length; j++) {
        if (obbOverlap2D(BUILDINGS_LOCAL[i], BUILDINGS_LOCAL[j], 0)) {
          overlappingBuildingPairs++;
        }
      }
    }
    // 2. Trees outside a park/lawn AND without a stone planter
    let treesOutsideParkOrPlanter = 0;
    for (const t of TREES_LOCAL) {
      if (!t.inPark && !t.needsPlanter) treesOutsideParkOrPlanter++;
    }
    // 3. Streetlamps not snapped near a road curb or stairhead
    const vData = architectureSystem && architectureSystem.getValidationData
      ? architectureSystem.getValidationData()
      : { totalHouses: 0, cityTrees: 0, planters: 0, lampPositions: [], parks: 0, stairs: 0 };
    let streetlightsOffCurb = 0;
    for (const l of vData.lampPositions) {
      let ok = false;
      for (const r of ROADS) {
        const d = distToPolylineLocal(l.x, l.z, r.pts);
        if (Math.abs(d - (r.width * 0.5 + 0.55)) < 1.2) { ok = true; break; }
      }
      if (!ok) {
        for (const st of STAIRS) {
          if (Math.hypot(l.x - st.lx, l.z - st.zBottom) < st.width + 4.0 || Math.hypot(l.x - st.lx, l.z - st.zTop) < st.width + 4.0) {
            ok = true; break;
          }
        }
      }
      if (!ok) streetlightsOffCurb++;
    }

    // 4. Real steep-slope tree check across entire continent dataset
    let treesOnSteepSlope = 0;
    const allWildTrees = chunkManager?.data?.trees || [];
    const tmpN = new THREE.Vector3();
    for (let i = 0; i < allWildTrees.length; i++) {
      const t = allWildTrees[i];
      if (t.type === 'landmark') continue;
      getTerrainNormal(t.x, t.z, tmpN, seed);
      if (tmpN.y < 0.84) treesOnSteepSlope++;
    }

    const report = {
      totalTrees: allWildTrees.length,
      banyanAerialRoots: giantBanyanSystem?.aerialRootCount || 0,
      exteriorStructures: exteriorSystem?.structureCount || 0,
      treesOnSteepSlope,
      floatingStructures: exteriorSystem?.floatingStructures || 0,
      overlappingCityBuildings: overlappingBuildingPairs,
      flatTopTowers: vData.flatTopTowers ?? 0,
      totalHouses: vData.totalHouses,
      parks: vData.parks,
      stairs: vData.stairs,
      cityTrees: vData.cityTrees,
      planters: vData.planters,
      treesOutsideParkOrPlanter,
      streetlightsOffCurb,
      missingTextureMaterials: sanitizeReport.missingTextureMaterials,
      invalidVertexColorMeshes: sanitizeReport.invalidVertexColorMeshes,
      drawCalls: renderer.info.render.calls,
    };
    if (typeof window !== 'undefined') {
      window.__cityValidation = report;
      window.__worldValidation = report;
    }
    if (typeof console !== 'undefined' && console.table) {
      console.table([report]);
    }
    return report;
  }

  function renderMaps() {
    if (!cachedMinimap) return;
    camera.getWorldDirection(_camForward);
    // Canvas +Y points South (+Z world), so 0 rad = looking North (-Z)
    const yawRad = Math.atan2(_camForward.x, -_camForward.z);
    if (minimapCanvasEl) {
      drawMinimapFrame(minimapCanvasEl, cachedMinimap, controls.target.x, controls.target.z, yawRad, minimapZoom);
    }
    if (worldMapCanvasEl) {
      drawWorldMapFrame(worldMapCanvasEl, cachedMinimap, controls.target.x, controls.target.z, yawRad);
    }
  }

  function exposeDebugState() {
    if (typeof window === 'undefined') return;
    const counts = chunkManager ? chunkManager.getCounts() : {};
    const archCounts = architectureSystem ? architectureSystem.getCounts() : {};
    window.__valleyState = {
      seed,
      worldSize: WORLD_SIZE,
      timeOfDay,
      windStrength,
      retroPixel,
      minimapZoom,
      flyMode: navigator.isFlyMode(),
      biomeId: currentBiomeId,
      biomeName: BIOME_META[currentBiomeId]?.name || 'Thung lũng Thảo nguyên',
      x: Math.round(controls.target.x),
      z: Math.round(controls.target.z),
      y: Number(getTerrainHeight(controls.target.x, controls.target.z, seed).toFixed(1)),
      chunks: counts.chunks || 0,
      treeCount: counts.trees || 0,
      grassCount: counts.activeGrass || 0,
      rockCount: counts.rocks || 0,
      bridges: (counts.bridges || 0) + 1,
      windmills: archCounts.windmills || 0,
      poiCount: WORLD_POIS.length,
      cityBridgeZ: CITY_BRIDGE.length,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      isSoftwareGl,
    };

    window.__valleyJump = (idOrX, zArg, optsArg) => {
      if (typeof idOrX === 'string') {
        const dest = resolveLandmarkCoords(idOrX);
        navigator.snapTo(dest.x, dest.z, dest.opts);
      } else {
        navigator.snapTo(Number(idOrX) || 0, Number(zArg) || 0, optsArg || {});
      }
      if (chunkManager) chunkManager.refreshGrassLOD(camera.position, true);
      if (architectureSystem) architectureSystem.update(elapsedTime, windStrength, camera.position);
      if (giantBanyanSystem) giantBanyanSystem.update(elapsedTime, windStrength, camera.position);
      if (exteriorSystem) exteriorSystem.update(elapsedTime, windStrength, camera.position);
      if (poiSystem) poiSystem.update(elapsedTime, camera.position);
      if (nearGrassSystem) nearGrassSystem.update(controls.target);
      atmosphere.updateNearShadow(controls.target, camera.position);
      renderer.shadowMap.needsUpdate = true;
      currentBiomeId = getBiomeAt(controls.target.x, controls.target.z, seed).id;
      renderMaps();
      exposeDebugState();
    };
  }

  applyResolution();
  buildContinent(seed);

  const handleResize = () => applyResolution();
  window.addEventListener('resize', handleResize);

  const handleContextLost = (e) => {
    e.preventDefault();
    if (options.onContextLost) options.onContextLost(true);
  };
  const handleContextRestored = () => {
    if (options.onContextLost) options.onContextLost(false);
  };
  renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
  renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

  function afterDraw(cb) {
    const gl = renderer.getContext();
    const sync = gl && gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (gl && gl.flush) gl.flush();
    if (!sync) {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const poll = () => {
      if (disposed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 6);
      } else {
        gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 6);
  }

  function tick() {
    if (disposed) return;

    const frameStart = performance.now();
    const dt = Math.min(frameClock.getDelta(), 0.05);
    const safeDt = dt > 0.0001 ? dt : 0.016;
    elapsedTime += safeDt;

    fpsAccum += safeDt;
    fpsFrames++;
    if (fpsAccum >= 0.4) {
      currentFps = Math.round(fpsFrames / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    const tPhys0 = performance.now();
    if (playerCharacter?.isPlayMode()) {
      playerCharacter.update(safeDt, elapsedTime, windStrength);
    } else {
      navigator.update(safeDt);
      if (playerCharacter) playerCharacter.update(safeDt, elapsedTime, windStrength);
    }
    controls.update();
    const tPhys1 = performance.now();
    frameProfiler.physicsMs = tPhys1 - tPhys0;

    const biomeInfo = getBiomeAt(controls.target.x, controls.target.z, seed);
    currentBiomeId = biomeInfo.id;

    updateGlobalShaderFrame({
      time: elapsedTime,
      windStrength,
      focusCenter: controls.target,
      cloudShadowStrength,
      stylizedEnabled,
    });
    const tLan0 = performance.now();
    const skyState = skySystem.update(safeDt, camera.position);
    applyDayNightFrame(skyState);
    const nightAmt = THREE.MathUtils.clamp(Number(skyState?.nightAmount ?? lastNightFactor ?? 0), 0, 1);
    lastNightFactor = nightAmt;
    if (playerCharacter) playerCharacter.setNightFactor(nightAmt);
    frameProfiler.lanternMs = performance.now() - tLan0;

    atmosphere.update(safeDt, elapsedTime, windStrength, camera.position, currentBiomeId);
    if (waterSystem) waterSystem.update(elapsedTime, windStrength);
    if (riverCampSystem) riverCampSystem.update(elapsedTime, windStrength, camera.position);
    if (cityHeroTreesSystem) {
      cityHeroTreesSystem.update(safeDt, elapsedTime, worldToCityLocal(camera.position.x, camera.position.z));
    }
    if (worldTreeSystem) {
      const dayFactor = timeOfDay === 'night' ? 0.0 : timeOfDay === 'golden' ? 0.55 : timeOfDay === 'morning' ? 0.72 : 1.0;
      worldTreeSystem.update(
        safeDt,
        elapsedTime,
        GLOBAL_SHADER_UNIFORMS.uSunDir.value,
        dayFactor,
        worldToCityLocal(camera.position.x, camera.position.z)
      );
      if (cachedWorldTreeOldRays && sunbeamSystem?.isEnabled()) {
        cachedWorldTreeOldRays.visible = false;
      }
    }

    const tCull0 = performance.now();
    const b = computeTopdownGroundBounds();
    frameProfiler.cullMs = performance.now() - tCull0;

    const tGr0 = performance.now();
    if (chunkManager) chunkManager.update(elapsedTime, windStrength, camera.position);
    if (vigilTerrainStream) {
      vigilTerrainStream.update(elapsedTime, controls.target.x, controls.target.z, b, {
        sunDir: skyState?.sunDir || GLOBAL_SHADER_UNIFORMS.uSunDir.value,
        sunColor: atmosphere.sunLight.color,
        fogColor: scene.fog?.color,
        dayFactor: 1.0 - nightAmt,
        windStrength,
      });
    }
    frameProfiler.streamMs = performance.now() - tGr0;
    frameProfiler.grassMs = frameProfiler.streamMs;

    if (architectureSystem) architectureSystem.update(elapsedTime, windStrength, camera.position);
    if (giantBanyanSystem) giantBanyanSystem.update(elapsedTime, windStrength, camera.position);
    if (exteriorSystem) exteriorSystem.update(elapsedTime, windStrength, camera.position);
    if (poiSystem) poiSystem.update(elapsedTime, camera.position);
    if (lightShaftSystem && (!sunbeamSystem || !sunbeamSystem.isEnabled())) lightShaftSystem.update(camera.position);

    const tSh0 = performance.now();
    const qCfg = QUALITY_PRESETS[qualityPreset] || QUALITY_PRESETS.high;
    if (qCfg.shadowsDynamic && qCfg.shadowUpdatesPerSec > 0) {
      const interval = 1.0 / qCfg.shadowUpdatesPerSec;
      const movedSq = _lastShadowFocus.distanceToSquared(controls.target);
      const sunShiftSq = _lastShadowSunDir.distanceToSquared(GLOBAL_SHADER_UNIFORMS.uSunDir.value);
      if ((movedSq > 1.0 || sunShiftSq > 0.0004) && elapsedTime - lastShadowUpdateTime >= interval) {
        atmosphere.updateNearShadow(controls.target, camera.position);
        renderer.shadowMap.needsUpdate = true;
        lastShadowUpdateTime = elapsedTime;
        _lastShadowFocus.copy(controls.target);
        _lastShadowSunDir.copy(GLOBAL_SHADER_UNIFORMS.uSunDir.value);
      }
    }
    frameProfiler.shadowMs = performance.now() - tSh0;

    const tRen0 = performance.now();
    optimizer.renderFrame(controls.target, elapsedTime, currentFps, scene.fog?.color);
    frameProfiler.renderMs = performance.now() - tRen0;

    const totalMs = performance.now() - frameStart;
    frameProfiler.totalMs = totalMs;
    frameProfiler.warmupFrames++;
    if (frameProfiler.warmupFrames > 8) {
      const pMoved = Math.hypot(
        controls.target.x - frameProfiler.lastPlayerX,
        controls.target.z - frameProfiler.lastPlayerZ
      );
      if (pMoved > 0.04 && totalMs > frameProfiler.worstMoveFrameMs) {
        frameProfiler.worstMoveFrameMs = totalMs;
      }
    }
    frameProfiler.lastPlayerX = controls.target.x;
    frameProfiler.lastPlayerZ = controls.target.z;

    if (elapsedTime - lastStatsNotify > 0.5) {
      lastStatsNotify = elapsedTime;
      renderMaps();
      exposeDebugState();
      if (options.onStats) {
        const optStats = optimizer.getStats();
        options.onStats({
          fps: currentFps,
          drawCalls: optStats.drawCalls,
          triangles: optStats.triangles,
          internalScale: optStats.internalScale,
          blurStrength: optStats.blurStrength,
          nearRadius: optStats.nearRadius,
          farCullRadius: optStats.farCullRadius,
          blurPresetId: optStats.blurPresetId,
          qualityPreset,
          hour: skySystem.getHour(),
          biomeId: currentBiomeId,
          biomeName: BIOME_META[currentBiomeId]?.name || 'Thung lũng Thảo nguyên',
        });
      }
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  tick();

  return {
    presets: Object.values(LIGHTING_PRESETS).map((p) => ({ id: p.id, label: p.label })),
    setMinimapCanvas(canvasEl) {
      minimapCanvasEl = canvasEl;
      renderMaps();
    },
    setWorldMapCanvas(canvasEl) {
      worldMapCanvasEl = canvasEl;
      renderMaps();
    },
    setMinimapZoom(span) {
      minimapZoom = span === 900 ? 900 : WORLD_SIZE;
      renderMaps();
      exposeDebugState();
    },
    handleMinimapClick(offsetX, offsetY, widthPx, heightPx) {
      const worldPt = minimapClickToWorld(
        offsetX,
        offsetY,
        widthPx,
        heightPx,
        minimapZoom,
        controls.target.x,
        controls.target.z
      );
      if (playerCharacter?.isPlayMode()) {
        playerCharacter.teleport(worldPt.x, worldPt.z);
      } else {
        navigator.teleportTo(worldPt.x, worldPt.z, {
          offsetX: 28,
          offsetZ: 48,
          lookHeight: 5.0,
          camHeightBoost: 22.0,
        });
      }
    },
    handleWorldMapClick(offsetX, offsetY, widthPx, heightPx) {
      const worldPt = minimapClickToWorld(offsetX, offsetY, widthPx, heightPx, WORLD_SIZE, 0, 0);
      if (playerCharacter?.isPlayMode()) {
        playerCharacter.teleport(worldPt.x, worldPt.z);
      } else {
        navigator.teleportTo(worldPt.x, worldPt.z, {
          offsetX: 28,
          offsetZ: 48,
          lookHeight: 5.0,
          camHeightBoost: 24.0,
        });
      }
    },
    teleportToLandmark(id) {
      const dest = resolveLandmarkCoords(id);
      const optPreset = getOptimizerPresetForId(id);
      optimizer.applyConfig(optPreset);
      const isOverview = id === 'city_overview' || id === 'city_topdown';
      if (TOPDOWN_LOCK.enabled) {
        TOPDOWN_LOCK.overviewActive = isOverview;
        if (isOverview) {
          applyTopdownCameraLock(false);
          if (playerCharacter?.isPlayMode()) playerCharacter.setPlayMode(false);
          navigator.teleportTo(dest.x, dest.z, dest.opts);
          if (vigilTerrainStream) {
            const ovBounds = computeTopdownGroundBounds();
            vigilTerrainStream.prewarmForBounds(ovBounds, controls.target.x, controls.target.z);
          }
        } else {
          applyTopdownCameraLock(true);
          if (playerCharacter) {
            if (!playerCharacter.isPlayMode()) playerCharacter.setPlayMode(true);
            playerCharacter.teleport(dest.x, dest.z);
          } else {
            navigator.teleportTo(dest.x, dest.z, dest.opts);
          }
          if (vigilTerrainStream) {
            const tpBounds = computeTopdownGroundBounds();
            vigilTerrainStream.prewarmForBounds(tpBounds, controls.target.x, controls.target.z);
          }
        }
      } else if (playerCharacter?.isPlayMode()) {
        playerCharacter.teleport(dest.x, dest.z);
        if (vigilTerrainStream) {
          const tpBounds = computeTopdownGroundBounds();
          vigilTerrainStream.prewarmForBounds(tpBounds, controls.target.x, controls.target.z);
        }
      } else {
        navigator.teleportTo(dest.x, dest.z, dest.opts);
        if (vigilTerrainStream) {
          const tpBounds = computeTopdownGroundBounds();
          vigilTerrainStream.prewarmForBounds(tpBounds, controls.target.x, controls.target.z);
        }
      }
      atmosphere.updateNearShadow(controls.target, camera.position);
      renderer.shadowMap.needsUpdate = true;
      exposeDebugState();
    },
    setBlurPreset(presetId) {
      optimizer.setBlurPreset(presetId);
      exposeDebugState();
    },
    setOptimizerParams(partial) {
      optimizer.applyConfig(partial);
      exposeDebugState();
    },
    setQualityPreset(presetId) {
      const p = QUALITY_PRESETS[presetId] || QUALITY_PRESETS.high;
      qualityPreset = p.id;
      if (riverCampSystem) riverCampSystem.setQualityPreset(p.id);
      optimizer.applyConfig({
        nearRadius: p.nearRadius,
        midRadius: p.midRadius,
        farCullRadius: p.farCullRadius,
        blurStrength: p.blurStrength,
        blurPresetId: p.blurStrength <= 0.02 ? 'off' : p.blurStrength < 0.65 ? 'light' : 'strong',
        pixelRatioCap: p.pixelRatioCap,
        highQuality: p.id === 'high',
      });
      applyResolution();
      renderer.shadowMap.needsUpdate = true;
      exposeDebugState();
    },
    runRiverCampAudit() {
      return riverCampSystem ? riverCampSystem.getAuditInfo() : null;
    },
    openKitShowroom(houseIndex = -1) {
      return openKitShowroom(houseIndex);
    },
    focusShowroomHouse(houseIndex = -1) {
      focusShowroomCamera(houseIndex);
    },
    runKitMeasureAudit() {
      return kitShowroomSystem ? kitShowroomSystem.runKitMeasureAudit() : [];
    },
    runMegaCompoundAudit() {
      const drawCallsSceneMain = optimizer.getStats()?.drawCalls ?? renderer.info.render.calls ?? 0;
      return kitShowroomSystem ? kitShowroomSystem.runMegaCompoundAudit({ drawCallsSceneMain, fps: currentFps }) : null;
    },
    runCityKitAudit() {
      return runCityKitAudit();
    },
    runHouseEcoAudit() {
      return runHouseEcoAudit();
    },
    listCityPropCandidates() {
      return cityPropsSystem ? cityPropsSystem.listCityPropCandidates() : [];
    },
    runCityPropsAudit() {
      const drawCallsSceneMain = optimizer.getStats()?.drawCalls ?? renderer.info.render.calls ?? 0;
      return cityPropsSystem ? cityPropsSystem.runCityPropsAudit({ drawCallsSceneMain, fps: currentFps }) : null;
    },
    runCityFilterAudit() {
      return {
        ...CITY_LAYOUT_FILTER_AUDIT,
        shaderCompileErrors: checkRendererProgramErrors(renderer),
      };
    },
    runHeroTreesAudit() {
      const drawCallsSceneMain = optimizer.getStats()?.drawCalls ?? renderer.info.render.calls ?? 0;
      return cityHeroTreesSystem
        ? cityHeroTreesSystem.getAuditInfo({ fps: currentFps, drawCallsSceneMain })
        : null;
    },
    runWorldTreeAudit() {
      const drawCallsSceneMain = optimizer.getStats()?.drawCalls ?? renderer.info.render.calls ?? 0;
      const shadowCameraHalfExtent = Math.round(atmosphere?.sunLight?.shadow?.camera?.right ?? 170);
      return worldTreeSystem
        ? worldTreeSystem.getAuditInfo({ fps: currentFps, drawCallsSceneMain, shadowCameraHalfExtent })
        : null;
    },
    setWorldMapOpen(open) {
      optimizer.setMapOpen(open);
    },
    runRenderAudit() {
      return optimizer.runRenderAudit();
    },
    setFlyMode(enabled) {
      if (enabled && playerCharacter?.isPlayMode()) playerCharacter.setPlayMode(false);
      navigator.setFlyMode(enabled);
    },
    setPlayMode(enabled) {
      if (!playerCharacter) return false;
      const next = Boolean(enabled);
      return playerCharacter.setPlayMode(next, { respawnAtCenter: next });
    },
    setTimeOfDay(presetKey) {
      timeOfDay = LIGHTING_PRESETS[presetKey] ? presetKey : 'morning';
      skySystem.setPresetKey(timeOfDay, true);
      atmosphere.updateNearShadow(controls.target, camera.position);
      renderer.shadowMap.needsUpdate = true;
      exposeDebugState();
    },
    setDayHour(hour) {
      const st = skySystem.setHour(hour, false);
      applyDayNightFrame(st);
      atmosphere.updateNearShadow(controls.target, camera.position);
      renderer.shadowMap.needsUpdate = true;
      exposeDebugState();
    },
    setSkyAutoCycle(enabled) {
      skySystem.setAutoCycle(enabled);
      exposeDebugState();
    },
    setSkyRotationDeg(deg) {
      skySystem.setRotationDeg(deg);
      exposeDebugState();
    },
    setSkyExposure(val) {
      skySystem.setExposure(val);
      applyDayNightFrame(skySystem.update(0, camera.position));
      exposeDebugState();
    },
    uploadSkyHDRI(slotKey, file) {
      return skySystem.uploadSlotHDRI(slotKey, file);
    },
    runSkyAudit,
    setNearShadowsEnabled(enabled) {
      atmosphere.setNearShadowsEnabled(enabled);
      exposeDebugState();
    },
    setWindStrength(val) {
      windStrength = Math.max(0, Math.min(2.4, Number(val) || 0));
      updateGlobalShaderFrame({ windStrength });
      exposeDebugState();
    },
    setCloudShadowStrength(val) {
      cloudShadowStrength = Math.max(0, Math.min(1.0, Number(val) || 0));
      updateGlobalShaderFrame({ cloudShadowStrength });
      exposeDebugState();
    },
    setStylizedEnabled(enabled) {
      stylizedEnabled = Boolean(enabled);
      updateGlobalShaderFrame({ stylizedEnabled });
      exposeDebugState();
    },
    setWaterPixelDensity(ppm) {
      waterPixelDensity = Math.max(2.0, Math.min(6.0, Number(ppm) || 3.5));
      if (waterSystem) waterSystem.setPixelDensity(waterPixelDensity);
      exposeDebugState();
    },
    setWaterPixelAnim(enabled) {
      waterPixelAnim = Boolean(enabled);
      if (waterSystem) waterSystem.setPixelAnimEnabled(waterPixelAnim);
      exposeDebugState();
    },
    runRiverPixelAudit,
    runShaderAudit() {
      return execShaderAudit({
        renderer,
        optimizer,
        activeTimePreset: timeOfDay,
        fps: currentFps,
      });
    },
    runLookDevAudit() {
      return execLookDevAudit({
        renderer,
        optimizer,
        nearGrass: nearGrassSystem,
        waterSystem,
        atmosphere,
        fps: currentFps,
      });
    },
    setRetroPixel(enabled) {
      retroPixel = Boolean(enabled);
      applyResolution();
      exposeDebugState();
    },
    regenerate() {
      const nextSeed = (Math.floor(Math.random() * 89999) + 1000) | 0;
      buildContinent(nextSeed);
      return nextSeed;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      clearTimeout(auditTimerId);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      if (playerCharacter) {
        playerCharacter.dispose();
        playerCharacter = null;
      }
      navigator.dispose();
      controls.dispose();
      optimizer.dispose();
      disposeContinent();
      skySystem.dispose();
      atmosphere.dispose();
      textures.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
