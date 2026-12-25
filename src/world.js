import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createPixelTextures } from './textures.js';
import {
  WORLD_SIZE,
  CAMERA_NEAR,
  CAMERA_FAR,
} from './worldConfig.js';
import {
  getBiomeAt,
  getBridges,
  getTerrainHeight,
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
  TREES_LOCAL,
  ROADS,
  STAIRS,
  tier1Y,
  obbOverlap2D,
  distToPolylineLocal,
  cityLocalToWorld,
} from './cityLayout.js';
import { WORLD_POIS, getPOIById } from './worldData.js';
import { createChunkManager } from './chunkManager.js';
import { createArchitectureSystem, sanitizeSceneMaterials } from './architecture.js';
import { createGiantBanyan } from './giantBanyan.js';
import { createExteriorArchitecture } from './exteriorArchitecture.js';
import { createPOISystem } from './pois.js';
import { createWaterSystem } from './water.js';
import { createAtmosphere, LIGHTING_PRESETS } from './atmosphere.js';
import { createNavigator } from './navigation.js';
import { getTerrainNormal } from './terrain.js';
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
  let timeOfDay = options.initialTimeOfDay || 'noon';
  let windStrength = options.initialWindStrength ?? 1.0;
  let retroPixel = Boolean(options.initialRetroPixel);
  let minimapZoom = options.initialMinimapZoom === 900 ? 900 : WORLD_SIZE;
  let seed = options.initialSeed || 4207;

  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = false;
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
      if (options.onFlyChange) options.onFlyChange(flying);
      exposeDebugState();
    }
  );

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1);
  const textures = createPixelTextures(maxAniso);
  const atmosphere = createAtmosphere(scene, textures, timeOfDay);

  let chunkManager = null;
  let architectureSystem = null;
  let giantBanyanSystem = null;
  let exteriorSystem = null;
  let poiSystem = null;
  let waterSystem = null;
  let cachedMinimap = null;
  let minimapCanvasEl = null;
  let worldMapCanvasEl = null;
  let currentBiomeId = 'meadow';

  const _camForward = new THREE.Vector3();

  function applyResolution() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);

    if (retroPixel) {
      renderer.setPixelRatio(0.5);
      renderer.setSize(w, h, false);
      renderer.domElement.style.imageRendering = 'pixelated';
    } else {
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      renderer.domElement.style.imageRendering = 'auto';
    }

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
  }

  function buildContinent(newSeed) {
    disposeContinent();
    seed = newSeed;
    setTerrainSeed(seed);

    chunkManager = createChunkManager(textures, seed);
    scene.add(chunkManager.group);

    architectureSystem = createArchitectureSystem(textures, seed);
    scene.add(architectureSystem.group);

    giantBanyanSystem = createGiantBanyan(textures, seed);
    scene.add(giantBanyanSystem.group);

    exteriorSystem = createExteriorArchitecture(textures, seed);
    scene.add(exteriorSystem.group);

    poiSystem = createPOISystem(textures, seed);
    scene.add(poiSystem.group);

    waterSystem = createWaterSystem(seed);
    scene.add(waterSystem.mesh);

    cachedMinimap = bakeMinimapCanvas(seed, 320);

    const preset = atmosphere.applyPreset(timeOfDay);
    chunkManager.syncAtmosphere(preset, windStrength);
    architectureSystem.syncAtmosphere(preset, windStrength);
    giantBanyanSystem.syncAtmosphere(preset, windStrength);
    exteriorSystem.syncAtmosphere(preset, windStrength);
    poiSystem.syncAtmosphere(preset);
    waterSystem.syncAtmosphere(preset, windStrength);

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

    // Defensive material audit + render one frame so validation logs real drawCalls
    const sanitizeReport = sanitizeSceneMaterials(scene, textures.city_wall_stone);
    renderer.render(scene, camera);
    runCityValidation(sanitizeReport);

    currentBiomeId = getBiomeAt(controls.target.x, controls.target.z, seed).id;
    renderMaps();
    exposeDebugState();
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
      currentBiomeId = getBiomeAt(controls.target.x, controls.target.z, seed).id;
      renderMaps();
      exposeDebugState();
    };
  }

  applyResolution();
  buildContinent(seed);

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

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

  let disposed = false;
  let frameId = 0;
  let lastPerf = performance.now();
  let elapsedTime = 0;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let currentFps = 60;
  let lastStatsNotify = 0;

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

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastPerf) / 1000));
    lastPerf = now;
    elapsedTime += dt;

    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.4) {
      currentFps = Math.round(fpsFrames / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    navigator.update(dt);
    controls.update();

    const biomeInfo = getBiomeAt(controls.target.x, controls.target.z, seed);
    currentBiomeId = biomeInfo.id;

    atmosphere.update(dt, elapsedTime, windStrength, camera.position, currentBiomeId);
    if (waterSystem) waterSystem.update(elapsedTime, windStrength);
    if (chunkManager) chunkManager.update(elapsedTime, windStrength, camera.position);
    if (architectureSystem) architectureSystem.update(elapsedTime, windStrength, camera.position);
    if (giantBanyanSystem) giantBanyanSystem.update(elapsedTime, windStrength, camera.position);
    if (exteriorSystem) exteriorSystem.update(elapsedTime, windStrength, camera.position);
    if (poiSystem) poiSystem.update(elapsedTime, camera.position);

    renderer.render(scene, camera);

    if (now - lastStatsNotify > 180) {
      lastStatsNotify = now;
      renderMaps();
      exposeDebugState();
      if (options.onStats) {
        options.onStats({
          fps: currentFps,
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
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
      navigator.teleportTo(worldPt.x, worldPt.z, {
        offsetX: 28,
        offsetZ: 48,
        lookHeight: 5.0,
        camHeightBoost: 22.0,
      });
    },
    handleWorldMapClick(offsetX, offsetY, widthPx, heightPx) {
      const worldPt = minimapClickToWorld(offsetX, offsetY, widthPx, heightPx, WORLD_SIZE, 0, 0);
      navigator.teleportTo(worldPt.x, worldPt.z, {
        offsetX: 28,
        offsetZ: 48,
        lookHeight: 5.0,
        camHeightBoost: 24.0,
      });
    },
    teleportToLandmark(id) {
      const dest = resolveLandmarkCoords(id);
      navigator.teleportTo(dest.x, dest.z, dest.opts);
    },
    setFlyMode(enabled) {
      navigator.setFlyMode(enabled);
    },
    setTimeOfDay(presetKey) {
      timeOfDay = LIGHTING_PRESETS[presetKey] ? presetKey : 'noon';
      const preset = atmosphere.applyPreset(timeOfDay);
      if (chunkManager) chunkManager.syncAtmosphere(preset, windStrength);
      if (architectureSystem) architectureSystem.syncAtmosphere(preset, windStrength);
      if (giantBanyanSystem) giantBanyanSystem.syncAtmosphere(preset, windStrength);
      if (exteriorSystem) exteriorSystem.syncAtmosphere(preset, windStrength);
      if (poiSystem) poiSystem.syncAtmosphere(preset);
      if (waterSystem) waterSystem.syncAtmosphere(preset, windStrength);
      exposeDebugState();
    },
    setWindStrength(val) {
      windStrength = Math.max(0, Math.min(2.4, Number(val) || 0));
      exposeDebugState();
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
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      navigator.dispose();
      controls.dispose();
      disposeContinent();
      atmosphere.dispose();
      textures.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
