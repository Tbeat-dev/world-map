/**
 * Central configuration constants for the extracted Eteru Survival
 * "Graveyard / Vigil Square" procedural map.
 *
 * All values mirror the upstream repository:
 *   - src/survival/districts.js
 *   - src/survival/trail.js
 *   - src/survival/grove/plots.js
 *   - src/survival/grove/palette.js
 *   - src/survival/camera.js
 *   - src/survival/renderer.js
 */

export const MAP_CONFIG = Object.freeze({
  defaultSeed: 4767,
  districtSize: 24,          // RUIN_SPACING (metres per square district)
  loadedSpan: 2,             // 5x5 active district ring (2*span + 1)^2 = 25 districts
  sitesPerDistrict: 4,       // 4 quadrant monument slots per district
  trailRepeat: 72,           // 3 * RUIN_SPACING
  trailClearance: 2.4,       // Clear lane on either side of district centre lines
  shrineRadius: 2.74,        // Interaction radius for sacred well shrines
  shrineHoldSeconds: 3,      // Time inside shrine circle to trigger blessing
  shrineCellPeriod: 3,       // 1 shrine per 3x3 block of districts
  heroCollisionRadius: 0.4,  // Player AABB separation radius
  heroBaseSpeed: 5.8,        // Explorer walking speed (m/s)
  camera: Object.freeze({
    fov: 34,
    heading: Math.PI / 4,    // Fixed isometric 45° diagonal angle
    elevation: 0.615,        // ~35.2° isometric pitch
    distance: 19.2,
    minDistance: 10,
    maxDistance: 42,
    near: 0.18,
    far: 155
  }),
  lighting: Object.freeze({
    backgroundHex: 0x243546,
    fogNear: 21,
    fogFar: 55,
    keyColor: 0xfff1de,
    keyIntensity: 1.49,
    keyPos: [6, 12, 8],
    rimColor: 0x85d7ff,
    rimIntensity: 0.72,
    rimPos: [-6, 4, -3],
    hemiSky: 0xecf5ff,
    hemiGround: 0x9392ba,
    hemiIntensity: 1.06,
    accentColor: 0xffb454,
    accentIntensity: 0.85,
    accentDistance: 7.5
  })
});

export const DISTRICT_ARCHETYPES = Object.freeze([
  {key: 'lantern', name: 'Lantern Court', sites: ['graves', 'gate', 'crypt', 'tree'], leaves: ['jade', 'jade', 'moss', 'moss', 'crimson'], wood: 0.35},
  {key: 'ashen',   name: 'Ashen Grove',   sites: ['tree', 'tree', 'graves', 'crypt'],  leaves: ['crimson', 'crimson', 'plum', 'crimson', 'jade'], wood: 0.62},
  {key: 'sunken',  name: 'Sunken Chapel', sites: ['graves', 'gate', 'crypt', 'gate'],  leaves: ['teal', 'teal', 'jade', 'teal', 'moss'], wood: 0.42},
  {key: 'royal',   name: 'Royal Tombs',   sites: ['crypt', 'graves', 'gate', 'graves'],leaves: ['jade', 'plum', 'teal', 'jade', 'plum'], wood: 0.30}
]);

export const ORIGIN_DISTRICT_NAME = 'Vigil Square';

export const MONUMENT_FOOTPRINTS = Object.freeze({
  tree:   {half: 0.21, depth: 0.21, height: 3.20, destructible: true},
  gate:   {half: 1.66, depth: 0.38, height: 1.85, destructible: true},
  graves: {half: 1.45, depth: 0.47, height: 1.26, destructible: true},
  shrine: {half: 0.94, depth: 0.94, height: 2.90, destructible: false},
  crypt:  {half: 1.68, depth: 0.76, height: 1.46, destructible: true}
});

export const ORIGIN_LAYOUT = Object.freeze([
  {site: 'crypt',  x: -3.50, z: -7.70, turn: true},
  {site: 'tree',   x:  8.55, z: -4.55, turn: false},
  {site: 'graves', x:  7.20, z:  6.45, turn: true},
  {site: 'gate',   x: -4.90, z:  3.80, turn: false}
]);

export const MAP_REBUILD_FILES = Object.freeze([
  {path: 'src/map/mapConfig.js',        role: 'Constants, district archetypes, monument footprints, camera & lighting'},
  {path: 'src/map/mapLogic.js',         role: 'Pure DOM/Three.js-free map streaming, collision, trail, shrine & meteor logic'},
  {path: 'src/map/mapWorld.js',         role: 'Three.js world assembly + debug collision overlay + explorer pawn'},
  {path: 'src/map/minimap.js',          role: 'Circular isometric 2D canvas radar minimap'},
  {path: 'src/survival/districts.js',   role: 'Seeded infinite 24m x 24m district generator & meteor destruction'},
  {path: 'src/survival/trail.js',       role: 'Processional path curve + shared GLSL ground cover function'},
  {path: 'src/survival/paving.js',      role: 'Weathered slate, brass inlay dais & meadow paving shader'},
  {path: 'src/survival/grass.js',       role: '4-ring nested instanced clipmap grass manager'},
  {path: 'src/survival/grassShader.js', role: 'Grass vertex/fragment shaders (wind, mist-flow, footprint flattening)'},
  {path: 'src/survival/tracks.js',      role: 'Toroidal 256x256 world-locked grass flattening texture'},
  {path: 'src/survival/ruins.js',       role: 'Instanced monuments (gate, graves, crypt, shrine) & foreground fade'},
  {path: 'src/survival/landmarks.js',   role: 'Procedural vertex-coloured monument geometry'},
  {path: 'src/survival/grove/plots.js', role: 'Deterministic tree & bush placement per district'},
  {path: 'src/survival/grove/layer.js', role: 'Instanced procedural trees/bushes with wind & shockwave sway'},
  {path: 'src/survival/craters.js',     role: 'Basalt crater basins, radiating fractures & ejected rubble'},
  {path: 'src/survival/mistTerrain.js', role: 'Signed distance field (SDF) of district walls for fluid mist'},
  {path: 'src/survival/arena.js',       role: 'separateWalls, wallContact, discContact & pathDistance math'}
]);
