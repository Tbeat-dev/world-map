/**
 * Interactive browser controller for the standalone Vigil Square Map Explorer
 * (map.html). Wires src/map/mapLogic.js, src/map/mapWorld.js, and
 * src/map/minimap.js with keyboard locomotion, meteor craters, biome jumps,
 * layer toggles, debug collision overlay, dusk/zoom sliders, and JSON export.
 */

import {MAP_CONFIG} from './mapConfig.js'
import {
  EDITOR_OBJECT_TYPES,
  LEAF_PALETTES,
  SHRINE_RADIUS,
  addMapObject,
  clearMapObjects,
  createMapState,
  exportCustomMap,
  findDistrictByArchetype,
  getMapSnapshot,
  importCustomMap,
  inspectDistrict,
  readIsoMovement,
  removeMapObjectNear,
  rotateMapObjectNear,
  snapCoord,
  stepExplorer,
  triggerMeteorImpact
} from './mapLogic.js'
import {createMapWorld} from './mapWorld.js'
import {createRadarMinimap} from './minimap.js'

const canvas = document.getElementById('map-canvas')
const minimapCanvas = document.getElementById('map-minimap')
const titleEl = document.getElementById('map-district-title')
const badgeEl = document.getElementById('map-biome-badge')
const coordsEl = document.getElementById('map-coords')
const countsEl = document.getElementById('map-counts')
const toastEl = document.getElementById('map-toast')
const dockWrap = document.getElementById('map-dock-wrap')
const btnDockToggle = document.getElementById('btn-dock-toggle')
const tabExplore = document.getElementById('tab-explore')
const tabEditor = document.getElementById('tab-editor')
const panelExplore = document.getElementById('panel-explore')
const panelEditor = document.getElementById('panel-editor')
const modeHintEl = document.getElementById('map-mode-hint')
const inputSeed = document.getElementById('input-seed')
const btnApplySeed = document.getElementById('btn-apply-seed')
const selectBiome = document.getElementById('select-biome')
const btnJump = document.getElementById('btn-jump')
const btnCamera = document.getElementById('btn-camera')
const btnMeteor = document.getElementById('btn-meteor')
const btnReset = document.getElementById('btn-reset')
const btnExport = document.getElementById('btn-export')
const rangeDusk = document.getElementById('range-dusk')
const rangeZoom = document.getElementById('range-zoom')
const layerChecks = document.querySelectorAll('input[data-layer]')

// Map Editor controls
const toolButtons = document.querySelectorAll('button[data-tool]')
const btnTurn = document.getElementById('btn-turn')
const swatchesEl = document.getElementById('editor-swatches')
const rangePlantSize = document.getElementById('range-plant-size')
const selectSnap = document.getElementById('select-snap')
const btnUndo = document.getElementById('btn-undo')
const btnBlank = document.getElementById('btn-blank')
const btnImport = document.getElementById('btn-import')
const btnExportCustom = document.getElementById('btn-export-custom')
const inputImportJson = document.getElementById('input-import-json')

const OBJECT_TYPE_MAP = new Map(EDITOR_OBJECT_TYPES.map(t => [t.key, t]))
const MAX_UNDO = 30

const params = new URLSearchParams(location.search)
const initialSeed = Number(params.get('seed')) || MAP_CONFIG.defaultSeed
inputSeed.value = String(initialSeed)

let toastTimer = 0
function showToast(message) {
  if (!toastEl) return
  toastEl.textContent = message
  toastEl.hidden = false
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toastEl.hidden = true
  }, 2400)
}

let state = createMapState(initialSeed, {notify: showToast})
const world = createMapWorld(canvas)
const minimap = createRadarMinimap(minimapCanvas, titleEl)

let camMode = 'isometric'
let showDebug = params.get('debug') === '1'
let lastHudUpdate = -Infinity
let frameId = 0
let disposed = false
const keys = new Set()

const editor = {
  mode: params.get('mode') === 'editor' ? 'editor' : 'explore',
  tool: 'crypt',
  turn: false,
  leaves: 3,
  size: 0.78,
  snap: 0.5,
  hover: null,
  undoStack: []
}

const debugCheckbox = document.querySelector('input[data-layer="debug"]')
if (debugCheckbox && showDebug) {
  debugCheckbox.checked = true
  world.setLayerVisible('debug', true)
}

function downloadJson(payload, filename) {
  const json = JSON.stringify(payload, null, 2)
  const blob = new Blob([json], {type: 'application/json'})
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function syncUndoButton() {
  if (btnUndo) btnUndo.disabled = editor.undoStack.length === 0
}

function pushUndoSnapshot() {
  editor.undoStack.push(exportCustomMap(state))
  if (editor.undoStack.length > MAX_UNDO) editor.undoStack.shift()
  syncUndoButton()
}

function updatePreview() {
  if (editor.mode !== 'editor' || camMode !== 'isometric' || !editor.hover) {
    world.setEditorPreview({visible: false})
    return
  }
  const x = snapCoord(editor.hover.x, editor.snap)
  const z = snapCoord(editor.hover.z, editor.snap)
  if (editor.tool === 'erase') {
    world.setEditorPreview({visible: true, mode: 'erase', x, z, radius: 1.6})
    return
  }
  if (editor.tool === 'rotate') {
    world.setEditorPreview({visible: true, mode: 'rotate', x, z, radius: 1.6})
    return
  }
  const meta = OBJECT_TYPE_MAP.get(editor.tool)
  if (!meta) {
    world.setEditorPreview({visible: false})
    return
  }
  const isMon = meta.category === 'monument'
  const hx = isMon && editor.turn ? meta.hz : meta.hx
  const hz = isMon && editor.turn ? meta.hx : meta.hz
  const height = isMon ? meta.height : meta.height * (editor.size / 0.78)
  const radius = meta.key === 'shrine' ? SHRINE_RADIUS : meta.category !== 'monument' ? 0.55 + editor.size * 0.5 : 0
  world.setEditorPreview({visible: true, mode: 'place', x, z, hx, hz, height, radius})
}

function setEditorTool(tool) {
  editor.tool = tool
  for (const btn of toolButtons) {
    btn.setAttribute('aria-pressed', String(btn.dataset.tool === tool))
  }
  updatePreview()
}

function setTurn(nextTurn) {
  editor.turn = Boolean(nextTurn)
  if (btnTurn) btnTurn.setAttribute('aria-pressed', String(editor.turn))
  updatePreview()
}

function setDockMode(mode) {
  editor.mode = mode === 'editor' ? 'editor' : 'explore'
  const isEdit = editor.mode === 'editor'
  tabExplore.setAttribute('aria-selected', String(!isEdit))
  tabEditor.setAttribute('aria-selected', String(isEdit))
  panelExplore.hidden = isEdit
  panelEditor.hidden = !isEdit
  if (modeHintEl) {
    modeHintEl.textContent = isEdit
      ? 'Click ground to place/edit · Q rotate · Ctrl+Z undo · E explore'
      : 'WASD move · Click ground for meteor · E editor'
  }
  if (isEdit && dockWrap.classList.contains('is-collapsed')) {
    setDockCollapsed(false)
  }
  document.body.dataset.mode = editor.mode
  updatePreview()
}

// Build leaf palette swatch buttons
const swatchButtons = []
if (swatchesEl) {
  for (const p of LEAF_PALETTES) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'map-swatch'
    btn.style.backgroundColor = p.color
    btn.title = `Leaf palette: ${p.name}`
    btn.setAttribute('aria-label', `${p.name} leaf color`)
    btn.setAttribute('aria-pressed', String(p.index === editor.leaves))
    btn.addEventListener('click', () => {
      editor.leaves = p.index
      for (const b of swatchButtons) {
        b.setAttribute('aria-pressed', String(b === btn))
      }
    })
    swatchesEl.appendChild(btn)
    swatchButtons.push(btn)
  }
}

function updateHud(force = false) {
  const now = performance.now()
  if (!force && now - lastHudUpdate < 110) return
  lastHudUpdate = now

  const info = inspectDistrict(state.seed, state.cellX, state.cellZ)
  if (badgeEl) badgeEl.textContent = state.manual ? 'Custom' : info.isOrigin ? 'Origin' : info.key
  if (coordsEl) {
    coordsEl.textContent = `${state.x.toFixed(1)}, ${state.z.toFixed(1)} · Cell (${state.cellX}, ${state.cellZ})`
  }
  if (countsEl) {
    const monCount = state.walls.filter(w => w.site !== 'tree').length
    countsEl.textContent = `${monCount} monuments · ${state.trees.length} trees · ${state.shrines.length} shrines`
  }
  document.body.dataset.district = state.district
  document.body.dataset.cell = `${state.cellX},${state.cellZ}`
  document.body.dataset.state = 'ready'
}

function refreshViews() {
  updateHud(true)
  minimap.draw(state, {force: true, showDebug})
  updatePreview()
}

function dropMeteor(x, z) {
  const result = triggerMeteorImpact(state, x, z, 3.2)
  world.crater(x, z, 3.2)
  refreshViews()
  showToast(`Crater at (${x.toFixed(1)}, ${z.toFixed(1)}) · ${result.destroyedWalls} broken`)
}

function loadSeed(seed) {
  const safeSeed = (Math.floor(Number(seed)) >>> 0) || MAP_CONFIG.defaultSeed
  inputSeed.value = String(safeSeed)
  editor.undoStack.length = 0
  syncUndoButton()
  state = createMapState(safeSeed, {notify: showToast})
  world.resetWorld(state)
  refreshViews()
  showToast(`Loaded seed ${safeSeed}`)
}

function applyUndo() {
  if (!editor.undoStack.length) return
  const prev = editor.undoStack.pop()
  syncUndoButton()
  const keepManual = prev.manual
  importCustomMap(state, prev)
  if (!keepManual) {
    state.manual = false
    const info = inspectDistrict(state.seed, state.cellX, state.cellZ)
    state.district = info.name
  }
  refreshViews()
  showToast('Undid last map edit')
}

function handleEditorClick(rawX, rawZ) {
  const x = snapCoord(rawX, editor.snap)
  const z = snapCoord(rawZ, editor.snap)

  if (editor.tool === 'erase') {
    pushUndoSnapshot()
    const removed = removeMapObjectNear(state, rawX, rawZ, 2.6)
    if (!removed) {
      editor.undoStack.pop()
      syncUndoButton()
      showToast('No object nearby to erase')
      return
    }
    refreshViews()
    showToast(`Erased ${removed.kind}`)
    return
  }

  if (editor.tool === 'rotate') {
    pushUndoSnapshot()
    const rotated = rotateMapObjectNear(state, rawX, rawZ, 2.6)
    if (!rotated) {
      editor.undoStack.pop()
      syncUndoButton()
      showToast('No object nearby to rotate')
      return
    }
    refreshViews()
    showToast(`Rotated ${rotated.kind}`)
    return
  }

  pushUndoSnapshot()
  const added = addMapObject(state, {
    type: editor.tool,
    x,
    z,
    turn: editor.turn,
    leaves: editor.leaves,
    size: editor.size
  })
  if (!added) {
    editor.undoStack.pop()
    syncUndoButton()
    return
  }
  refreshViews()
  const label = OBJECT_TYPE_MAP.get(editor.tool)?.label || editor.tool
  showToast(`Placed ${label} at (${x.toFixed(1)}, ${z.toFixed(1)})`)
}

function jumpTo(targetKey) {
  const target = findDistrictByArchetype(state.seed, targetKey)
  state.x = target.centerX ?? 0
  state.z = target.centerZ ?? 0
  state.vx = 0
  state.vz = 0
  world.resetWorld(state)
  stepExplorer(state, 0)
  refreshViews()
  showToast(`Jumped to ${target.name} (${target.ix}, ${target.iz})`)
}

function toggleCamera() {
  camMode = camMode === 'isometric' ? 'orbit' : 'isometric'
  world.setCameraMode(camMode, state)
  btnCamera.setAttribute('aria-pressed', String(camMode === 'orbit'))
  btnCamera.textContent = camMode === 'orbit' ? 'Camera: Free Orbit' : 'Camera: Isometric'
  updatePreview()
}

function setDockCollapsed(collapsed) {
  dockWrap.classList.toggle('is-collapsed', collapsed)
  btnDockToggle.setAttribute('aria-expanded', String(!collapsed))
  btnDockToggle.textContent = collapsed ? 'Show Controls' : 'Hide Controls'
}

btnDockToggle.addEventListener('click', () => {
  setDockCollapsed(!dockWrap.classList.contains('is-collapsed'))
})

tabExplore.addEventListener('click', () => setDockMode('explore'))
tabEditor.addEventListener('click', () => setDockMode('editor'))

for (const btn of toolButtons) {
  btn.addEventListener('click', () => setEditorTool(btn.dataset.tool))
}

btnTurn?.addEventListener('click', () => setTurn(!editor.turn))
rangePlantSize?.addEventListener('input', () => {
  editor.size = Number(rangePlantSize.value)
  updatePreview()
})
selectSnap?.addEventListener('change', () => {
  editor.snap = Number(selectSnap.value) || 0
  updatePreview()
})
btnUndo?.addEventListener('click', applyUndo)
btnBlank?.addEventListener('click', () => {
  pushUndoSnapshot()
  clearMapObjects(state)
  world.resetWorld(state)
  refreshViews()
  showToast('Cleared map — ready to build from scratch')
})
btnExportCustom?.addEventListener('click', () => {
  downloadJson(exportCustomMap(state), `custom-map-seed-${state.seed}.json`)
  showToast('Exported custom-map-v1 JSON')
})
btnImport?.addEventListener('click', () => inputImportJson?.click())
inputImportJson?.addEventListener('change', async () => {
  const file = inputImportJson.files?.[0]
  inputImportJson.value = ''
  if (!file) return
  try {
    const parsed = JSON.parse(await file.text())
    pushUndoSnapshot()
    importCustomMap(state, parsed)
    inputSeed.value = String(state.seed)
    world.resetWorld(state)
    refreshViews()
    showToast(`Imported ${state.district} (${state.walls.length} walls, ${state.bushes.length} bushes)`)
  } catch (err) {
    showToast(`Import failed: ${err?.message || 'invalid JSON'}`)
  }
})

btnApplySeed.addEventListener('click', () => loadSeed(inputSeed.value))
inputSeed.addEventListener('keydown', e => {
  if (e.key === 'Enter') loadSeed(inputSeed.value)
})

btnJump.addEventListener('click', () => jumpTo(selectBiome.value))
btnCamera.addEventListener('click', toggleCamera)
btnMeteor.addEventListener('click', () => dropMeteor(state.x + Math.sin(state.aimAngle) * 3.5, state.z + Math.cos(state.aimAngle) * 3.5))
btnReset.addEventListener('click', () => loadSeed(inputSeed.value))

btnExport.addEventListener('click', () => {
  downloadJson(getMapSnapshot(state), `vigil-square-seed-${state.seed}.json`)
  showToast('Exported map snapshot JSON')
})

for (const check of layerChecks) {
  check.addEventListener('change', () => {
    const layer = check.dataset.layer
    if (layer === 'debug') showDebug = check.checked
    world.setLayerVisible(layer, check.checked)
    minimap.draw(state, {force: true, showDebug})
  })
}

rangeDusk.addEventListener('input', () => world.setDusk(Number(rangeDusk.value)))
rangeZoom.addEventListener('input', () => world.setZoom(Number(rangeZoom.value)))

canvas.addEventListener('pointermove', e => {
  if (editor.mode !== 'editor' || camMode !== 'isometric') return
  editor.hover = world.screenToGround(e.clientX, e.clientY)
  updatePreview()
})

canvas.addEventListener('pointerleave', () => {
  editor.hover = null
  updatePreview()
})

canvas.addEventListener('pointerdown', e => {
  if (camMode !== 'isometric' || e.button !== 0) return
  const pt = world.screenToGround(e.clientX, e.clientY)
  if (!pt) return
  if (editor.mode === 'editor') {
    editor.hover = pt
    handleEditorClick(pt.x, pt.z)
  } else {
    dropMeteor(pt.x, pt.z)
  }
})

window.addEventListener('keydown', e => {
  const tag = e.target?.tagName
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && editor.mode === 'editor') {
    e.preventDefault()
    applyUndo()
    return
  }
  keys.add(e.code)
  if (e.code === 'KeyE') setDockMode(editor.mode === 'editor' ? 'explore' : 'editor')
  if (e.code === 'KeyH') setDockCollapsed(!dockWrap.classList.contains('is-collapsed'))
  if (e.code === 'KeyG') {
    showDebug = !showDebug
    if (debugCheckbox) debugCheckbox.checked = showDebug
    world.setLayerVisible('debug', showDebug)
    minimap.draw(state, {force: true, showDebug})
  }
  if (e.code === 'KeyC') toggleCamera()
  if (e.code === 'KeyQ' && editor.mode === 'editor') {
    if (editor.tool === 'rotate' && editor.hover) {
      pushUndoSnapshot()
      const rotated = rotateMapObjectNear(state, editor.hover.x, editor.hover.z, 2.6)
      if (!rotated) {
        editor.undoStack.pop()
        syncUndoButton()
      } else {
        refreshViews()
        showToast(`Rotated ${rotated.kind}`)
      }
    } else {
      setTurn(!editor.turn)
    }
  }
  if (e.code === 'KeyM' && editor.mode === 'explore') {
    dropMeteor(state.x + Math.sin(state.aimAngle) * 3.5, state.z + Math.cos(state.aimAngle) * 3.5)
  }
  if (e.code === 'KeyR' && editor.mode === 'explore') loadSeed(state.seed)
})

window.addEventListener('keyup', e => {
  keys.delete(e.code)
})

window.addEventListener('blur', () => keys.clear())
window.addEventListener('resize', () => world.resize())

world.resetWorld(state)
setDockMode(editor.mode)
updateHud(true)
minimap.draw(state, {force: true, showDebug})

let lastTime = performance.now()
function tick() {
  if (disposed) return
  const now = performance.now()
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
  lastTime = now

  readIsoMovement(state.input, keys)
  stepExplorer(state, dt)
  world.update(state, dt)
  minimap.draw(state, {showDebug})
  updateHud(false)

  if (world.isSoftwareGl) {
    frameId = world.afterDraw(tick)
  } else {
    frameId = window.requestAnimationFrame(tick)
  }
}

world.update(state, 0.016)
if (world.isSoftwareGl) {
  frameId = world.afterDraw(tick)
} else {
  frameId = window.requestAnimationFrame(tick)
}

window.addEventListener('pagehide', () => {
  disposed = true
  window.cancelAnimationFrame(frameId)
  window.clearTimeout(frameId)
  world.dispose()
})
