# Vigil Square Procedural Map — Agent Integration Guide

This folder (`map/`) is a **100% self-contained procedural 3D map package** extracted from **Eteru-ThreeJS-VFX (2026.12.17)**.
It includes every runtime shader, geometry builder, district generator, collision solver, minimap renderer, vendored Three.js module, font, and unit test. **Zero external texture, audio, or model fetches are required.**

## Quick Facts

- **Dependency**: `three` `0.187.0` (also vendored in `vendor/three.module.min.js` + `vendor/three.core.min.js` + `vendor/OrbitControls.js`)
- **Module format**: Native ES Modules (`"type": "module"`)
- **Origin district**: `Vigil Square` at world `(0, 0)`
- **District size**: `24m × 24m` (`RUIN_SPACING = 24`), streaming a `5×5` ring (25 active districts)
- **Processional trail**: `trailX(z)` repeats every `72m` (`TRAIL_REPEAT = 72`)
- **Sacred shrines**: 1 per `3×3` district block, `SHRINE_RADIUS = 2.74m`, hold `3s` to bless
- **Camera**: 45° isometric heading (`Math.PI / 4`), pitch `0.615 rad`, distance `19.2m`, FOV `34°`
- **Included runtime modules**: 74 JS files (total self-contained graph)

## Folder Structure

```text
map/
  AGENT_INSTALL.md          # This integration specification
  README.md                 # Human overview (VI / EN)
  package.json              # Standalone metadata & test script
  map.html                  # Standalone interactive map explorer demo
  styles/map.css            # Styling for standalone explorer (no backdrop-filter)
  tests/map.test.mjs        # node:test unit tests for pure map logic
  assets/dummy.svg          # App icon
  vendor/                   # Three.js 0.187.0, OrbitControls, Bree Serif & Nunito fonts + licenses
  src/map/
    mapConfig.js            # Constants, archetypes, footprints, camera & lighting
    mapLogic.js             # PURE DOM-free & Three.js-free map logic facade
    mapWorld.js             # Full Three.js world renderer (paving, grass, grove, ruins, fluid mist, film, debug overlay)
    minimap.js              # Circular 45° isometric 2D canvas radar minimap
    mapApp.js               # Demo UI controller wiring mapLogic + mapWorld + minimap
  src/survival/ ...         # Exact upstream map subsystems (districts, paving, grass, grove, ruins, craters, mist, arena)
  src/survival/fluidMist.js # GPU fluid mist simulation (plus mistArcs, mistEddies, mistHistory, mistLighting, mistShaders, mistSources, mistTerrain)
  src/core/ ...             # RNG, GLSL chunks, material helper, disposal, instanced helpers
  src/engine/ ...           # Film/bloom pass (with standalone runtimeReady guard), mistComposite, mistVolume, clock/optics helpers
  src/combat/ ...           # Crater surface, mistShaders & mist upload helpers
  src/packs/grove/ ...      # Procedural tree & bush species, shaders & leaf sheets
  src/reactions/ ...        # Shore mask helper
  src/i18n/en/survivalWorld.js # District/world label strings
  server.mjs                # Zero-dependency static server opening /map.html?mode=editor
```

## Complete Mist & Fog Architecture (Included)

This package includes **both** mist systems used in Eteru Survival:
1. **GPU Fluid Mist Simulation (hardware WebGL with float/half-float textures):**
   - `src/survival/fluidMist.js` — simulation loop, impulse emission (`mist.emitImpulse`), `mist.step`, `mist.atmosphere`
   - `src/survival/mistArcs.js`, `mistEddies.js`, `mistHistory.js`, `mistLighting.js`, `mistShaders.js`, `mistSources.js`, `mistTerrain.js`
   - `src/combat/mistShaders.js`, `src/engine/mistComposite.js`, `src/engine/mistVolume.js`
   - Automatically coupled to grass bending (`meadow`), grove shockwaves (`grove.shock`), explorer movement, and meteor craters.
2. **Procedural Ground-Mist Fallback (software WebGL / non-float-buffer devices):**
   - Dual drifting `fbm(vec2)` ground-mist shader sheets built directly into `src/map/mapWorld.js` so mist always renders smoothly even without float render targets.
3. **Scene Distance Fog & Dusk Lighting:**
   - `THREE.Fog(bg, 21, 52)` synced with the `dusk` slider (`0..1`) inside `world.update(state, dt)`.

## Integration Instructions for Coding Agents

### Option A — Mount the Full 3D Map inside a Three.js / Vite / React Game

1. Copy this `map/` folder into your project (for example `src/map-pack/` or keep at `map/`).
2. Ensure `three` (`^0.187.0` recommended) is installed in your host project:
   ```bash
   npm install three@0.187.0
   ```
   *(Or load `./map/vendor/three.module.min.js` via importmap in plain HTML.)*
3. Import the pure state controller, 3D world builder, and optional minimap:
   ```js
   import {
     createMapState,
     readIsoMovement,
     stepExplorer,
     triggerMeteorImpact,
     findDistrictByArchetype,
     getMapSnapshot
   } from './map/src/map/mapLogic.js'
   import { createMapWorld } from './map/src/map/mapWorld.js'
   import { createRadarMinimap } from './map/src/map/minimap.js'

   // 1. Create deterministic map state (same seed = identical world everywhere)
   const mapState = createMapState(4767, {
     x: 0,
     z: 0,
     notify: (msg) => console.log(msg)
   })

   // 2. Mount Three.js world onto your <canvas>
   const world = createMapWorld(canvas)
   world.resetWorld(mapState)

   // 3. Optional circular radar minimap
   const minimap = createRadarMinimap(minimapCanvas, districtTitleEl)

   // 4. Inside your game loop (clamped dt <= 0.05s)
   function update(dt) {
     readIsoMovement(mapState.input, heldKeysSet) // or set mapState.input.x / .z directly (-1..1)
     const { changedDistrict, shrineEvent } = stepExplorer(mapState, dt)
     world.update(mapState, dt)
     minimap.draw(mapState, { showDebug: false })
   }

   // 5. Trigger destructible crater / meteor impact (never breaks sacred shrines)
   const impact = triggerMeteorImpact(mapState, hitX, hitZ, 3.2)
   world.crater(hitX, hitZ, 3.2)

   // 6. Clean up on unmount
   world.dispose()
   ```
4. **React note**: Mount `createMapWorld(canvas)` once inside `useEffect(..., [])` and keep `mapState` / callbacks in refs so React HUD updates never tear down the WebGL renderer.
5. **Custom player/enemies**: Replace or hide the built-in explorer pawn in `src/map/mapWorld.js` (`explorer.group`) and sync `mapState.x`, `mapState.z`, `mapState.vx`, `mapState.vz`, `mapState.aimAngle` from your game's player controller. Use `separateWalls(mapState.walls, entity, radius)` for enemy/player AABB collisions.

### Option B — Pure Map Logic Only (Any Engine: Unity, Godot, Bevy, Phaser, Server)

`src/map/mapLogic.js` and `src/map/mapConfig.js` have **zero DOM and zero Three.js dependencies**.
Run the unit tests directly in Node.js 20+:
```bash
node --test map/tests/map.test.mjs
```
Use `getMapSnapshot(mapState)` to export portable JSON containing:
- `seed`, `districtSize`, `trailRepeat`, `shrineRadius`, `currentCell`, `district`
- `monuments[]` (`id, site, x, z, hx, hz, height, turn, spent`)
- `trees[]` (`id, species, x, z, radius, height`)
- `bushes[]` (`id, x, z, size, uprooted`)
- `brokenIds[]`, `spentShrineIds[]`

### Option C — Standalone Demo Preview & Visual Map Editor

Serve the `map/` folder with any static HTTP server and open `/map.html`.
Switch between **Explore** and **Map Editor** tabs inside the bottom dock (or press `E`).
Controls:
- `WASD` / Arrow keys: move across the 45° isometric plane
- **Explore mode**: Click ground or press `M` to drop a meteor crater (destroys nearby ruins/bushes, protects shrines)
- **Map Editor mode**:
  - Click ground to place `crypt`, `gate`, `graves`, `shrine`, `pine`, `broad`, or `bush` (with live 3D footprint preview)
  - Use **Rotate** (`Q`), **Erase**, **Turn 90°**, **Leaf Palette** (5 swatches), **Size**, **Snap** (`off`/`0.5m`/`1m`/`2m`), and **Undo** (`Ctrl+Z`)
  - Click **Blank Map** to clear all procedural objects and build from scratch
  - Click **Export Custom JSON** / **Import JSON** to save and reload `custom-map-v1` layouts
- `G`: toggle 24m district grid, `trailX` curve, monument/tree AABBs & shrine rings
- `C`: toggle Isometric Follow vs Free Orbit camera
- `H`: hide/show bottom control dock
- `R`: reset current seed (in Explore mode)

## Custom Map Editing API (`custom-map-v1`)

When a user builds their own layout in the visual Map Editor (or wants to script custom levels), use these pure helpers in `src/map/mapLogic.js`:
- `clearMapObjects(mapState)` — switches to manual mode (`state.manual = true`) and removes all procedural monuments, shrines, trees, bushes, craters, and broken state so streaming never overwrites user edits
- `addMapObject(mapState, { type, x, z, turn, leaves, size, yaw, shape })` — places `'crypt' | 'gate' | 'graves' | 'shrine' | 'pine' | 'broad' | 'bush'` directly into `mapState`
- `rotateMapObjectNear(mapState, x, z, maxRadius)` — flips monument orientation or rotates plants by 45°
- `removeMapObjectNear(mapState, x, z, maxRadius)` — deletes the nearest monument, shrine, tree, or bush
- `exportCustomMap(mapState, name)` — returns a round-trippable `custom-map-v1` JSON object (`{ format: 'custom-map-v1', seed, manual, spawn, monuments, trees, bushes }`)
- `importCustomMap(mapState, jsonData)` — loads a `custom-map-v1` (or legacy snapshot) JSON back into `mapState` with `manual: true` (call `world.resetWorld(mapState)` after importing to prewarm tree/bush shapes for the new seed)

## Critical Visual Fidelity Checklist (DO NOT SKIP)

If your integrated map looks bare (missing trees/bushes, flat green grass with zero mist, straight-on vertical road, or empty minimap), one of these rules was skipped:

1. **Always call `world.resetWorld(mapState)` on startup and seed changes.** This calls `grove.prewarm(state.seed)` to grow all 14 procedural tree & bush shapes immediately on frame 1 (otherwise `grove.sync` grows only half a shape per frame and most trees/bushes stay invisible for 25+ frames!).
2. **Always keep the 45° diagonal isometric camera** (`heading = Math.PI / 4`, `elevation = 0.615`, `distance = 19.2`, `fov = 34`). Replacing it with a straight-on `yaw = 0` camera breaks alignment with the stone path, crypts, and radar minimap. Use `world.setCameraHeading(rad)` only if the user explicitly asks to rotate the world.
3. **Always render through `world.update(mapState, dt)`** — do NOT bypass it with a raw `renderer.render(scene, camera)` call, or you will strip the fluid mist / procedural ground-mist fallback, ACES tone mapping, bloom, vignette, and dusk fog.
4. **Always sync the minimap with `mapState`**: pass the live `mapState` into `minimap.draw(mapState)` every frame (not an empty object) so the stone trail, monuments, trees, shrines, and player chevron appear.
5. **Integrating a 2D pixel-art character sprite**: Keep `createMapWorld(canvas)` intact, call `world.setExplorerVisible(false)` to hide the default white pawn, and attach your `THREE.Sprite` / billboard directly to `world.scene` at `(mapState.x, spriteHeight / 2, mapState.z)`.

## Important `mapWorld.js` API

- `world.update(state, dt)` — steps grass, grove, ruins, fluid mist (or procedural ground-mist fallback), lighting, camera & renders
- `world.crater(x, z, radius)` — stamps basalt crater & fractures onto paving + shakes nearby trees + emits mist impulse
- `world.resetWorld(state)` — resets paving/grass/grove/mist, **prewarms all 14 tree & bush shapes on frame 1**, attaches `state.mist`, & snaps camera to `state.x, state.z`
- `world.setLayerVisible(layer, visible)` — `layer` in `'paving' | 'grass' | 'grove' | 'ruins' | 'mist' | 'motes' | 'debug'`
- `world.setExplorerVisible(visible)` — hide built-in pawn when mounting your own character or 2D sprite billboard
- `world.setEditorPreview({ visible, mode, x, z, hx, hz, height, radius })` — renders live 3D footprint/brush preview (`'place' | 'erase' | 'rotate'`) for custom map editing
- `world.setCameraMode('isometric' | 'orbit', state)`
- `world.setCameraHeading(radians)` — defaults to `Math.PI / 4` (45° diagonal isometric)
- `world.setZoom(distance)` — clamped `[10, 42]`
- `world.setDusk(0..1)` — blends sky/fog/ground lighting toward dusk
- `world.screenToGround(clientX, clientY)` — raycasts mouse click to `{ x, z } | null`
- `world.hasFluidMist` — `true` when GPU fluid mist is active (`false` uses the built-in procedural ground-mist shader automatically)
- `world.isSoftwareGl` & `world.afterDraw(cb)` — automatic SwiftShader/software-WebGL pacing
- `world.dispose()` — frees all WebGL resources

## Verification Checklist After Integration

1. `node --test map/tests/map.test.mjs` passes 7/7 tests.
2. No 404 requests or console errors when loading the canvas.
3. Walking across `±12m` updates `mapState.cellX / cellZ` and seamlessly streams new `24m × 24m` districts.
4. Destructible monuments (`crypt`, `graves`, `gate`) break on `triggerMeteorImpact`, while `shrine` stays intact.
5. Check `src/map/mapConfig.js` (`MAP_REBUILD_FILES`) for the full role breakdown of every subsystem.
