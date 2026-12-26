/**
 * Standalone Three.js world renderer for the extracted Eteru Survival
 * "Graveyard / Vigil Square" map.
 *
 * Mounts the exact upstream map subsystems:
 *   - createPaving (weathered slate, brass inlay dais, processional path, craters)
 *   - createMeadow (4-ring nested instanced clipmap grass + footprint flattening)
 *   - createGrove  (procedural trees & bushes with wind/shockwave sway)
 *   - createRuins  (gate, graves, crypt, shrine, epitaphs, rubble)
 *   - createSurvivalFluidMist (GPU fluid mist parted by movement & shockwaves)
 *   - createFilm   (cinematic bloom/grade pass on hardware WebGL)
 *
 * Adds:
 *   - Minimal composite explorer pawn with warm lantern glow & contact shadow
 *   - Toggleable debug collision overlay (district 24m grid, trailX, wall AABBs, shrine rings)
 *   - Toggleable Isometric follow camera vs Free Orbit camera
 *   - Automatic software-WebGL detection (isSoftwareGl) for fast, responsive pacing
 */

import * as T from 'three'
import {OrbitControls} from '../../vendor/OrbitControls.js'
import {disposeTree} from '../core/dispose.js'
import {fxMaterial} from '../core/material.js'
import {lcg, randomFloats} from '../core/rng.js'
import {createFilm} from '../engine/film.js'
import {createPaving} from '../survival/paving.js'
import {createMeadow} from '../survival/grass.js'
import {createGrove} from '../survival/grove/layer.js'
import {createRuins} from '../survival/ruins.js'
import {MIST_DETAIL, createSurvivalFluidMist} from '../survival/fluidMist.js'
import {MAP_CONFIG} from './mapConfig.js'
import {RUIN_SPACING, SHRINE_RADIUS, TRAIL_REPEAT, trailX} from './mapLogic.js'

const detectSoftwareGl = () => {
  try {
    const probe = document.createElement('canvas')
    const gl = probe.getContext('webgl2') || probe.getContext('webgl')
    if (!gl) return true
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER
    const name = String(gl.getParameter(param) || '')
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(name)
  } catch {
    return true
  }
}

const motesVertex = `
  uniform vec2 center;
  uniform float seconds,scale;
  varying float glow;
  varying vec3 color;
  void main(){
    vec3 p=position*vec3(34.,4.,34.);
    float t=seconds*(.18+position.x*.28)+position.z*68.;
    p.xz=mod(p.xz-center+17.,34.)+center-17.;
    p.xz+=.4*vec2(cos(t),sin(t*1.42));
    p.y=mod(p.y+seconds*.19,4.);
    glow=sin(3.14159*p.y*.25)*(.6+.4*sin(t*4.));
    color=position.x>.48?vec3(.29,.76,1.):vec3(1.,.51,.18);
    vec4 v=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*v;
    gl_PointSize=clamp(scale*(.45+position.z)/max(.1,-v.z),1.,21.);
  }`

const motesFragment = `
  varying float glow;
  varying vec3 color;
  void main(){
    vec2 p=gl_PointCoord*2.-1.;
    float d=dot(p,p);
    float v=max(0.,1.-d);
    gl_FragColor=vec4(color*(.2+1.8*exp(-d*17.)),glow*v*v);
  }`

const mistSheetVertex = `
  varying vec2 vWorld;
  varying vec2 vLocal;
  void main(){
    vLocal=uv*2.-1.;
    vec4 wp=modelMatrix*vec4(position,1.);
    vWorld=wp.xz;
    gl_Position=projectionMatrix*viewMatrix*wp;
  }`

const mistSheetFragment = `
  uniform float seconds,dusk,layerSeed,opacityScale;
  uniform vec2 focus;
  varying vec2 vWorld;
  varying vec2 vLocal;
  void main(){
    vec2 drift=vec2(seconds*(.28+layerSeed*.09),seconds*(-.16+layerSeed*.06));
    float n1=fbm(vWorld*.115+drift+layerSeed*7.1);
    float n2=fbm(vWorld*.23-drift*.65+vec2(layerSeed*13.7,seconds*.05));
    float wisps=smoothstep(.38,.82,n1*.62+n2*.38);
    float edge=1.-smoothstep(.45,.98,length(vLocal));
    float playerDist=length(vWorld-focus);
    float clearCenter=mix(.38,1.,smoothstep(1.6,6.2,playerDist));
    vec3 coolMist=vec3(.69,.80,.88);
    vec3 duskMist=vec3(.56,.52,.66);
    vec3 col=mix(coolMist,duskMist,dusk*.55);
    float alpha=wisps*edge*clearCenter*opacityScale;
    gl_FragColor=vec4(col,alpha);
  }`

/**
 * Minimal composite explorer figure (body, cloak mantle, visor/eyes, plume, lantern, contact ring)
 * matching Eteru's stylized silhouette without pulling in combat actor systems.
 */
function createExplorerPawn() {
  const group = new T.Group()
  group.name = 'Map Explorer'

  const whiteMat = new T.MeshStandardMaterial({color: 0xf4efe6, roughness: 0.58, metalness: 0.05})
  const trimMat = new T.MeshStandardMaterial({color: 0xb48b52, roughness: 0.28, metalness: 0.85})
  const cloakMat = new T.MeshStandardMaterial({color: 0x8b2833, roughness: 0.72, metalness: 0.05, side: T.DoubleSide})
  const eyeMat = new T.MeshBasicMaterial({color: 0xffa43b})
  const glowMat = new T.MeshBasicMaterial({color: 0x62f2ff, transparent: true, opacity: 0.22, depthWrite: false})

  // Lower torso
  const base = new T.Mesh(new T.SphereGeometry(0.29, 18, 14), whiteMat)
  base.scale.set(1, 1.15, 0.92)
  base.position.y = 0.58
  group.add(base)

  // Head
  const head = new T.Mesh(new T.SphereGeometry(0.25, 18, 14), whiteMat)
  head.position.y = 1.07
  group.add(head)

  // Glowing visor eyes
  for (const s of [-1, 1]) {
    const eye = new T.Mesh(new T.SphereGeometry(0.048, 8, 8), eyeMat)
    eye.scale.set(1.2, 0.75, 0.5)
    eye.position.set(s * 0.085, 1.08, 0.225)
    group.add(eye)
  }

  // Brass shoulder collar
  const collar = new T.Mesh(new T.TorusGeometry(0.22, 0.032, 8, 20), trimMat)
  collar.rotation.x = Math.PI / 2
  collar.position.y = 0.84
  group.add(collar)

  // Flowing cloak
  const cloak = new T.Mesh(new T.ConeGeometry(0.32, 0.78, 10, 1, true, Math.PI * 0.65, Math.PI * 0.7), cloakMat)
  cloak.position.set(0, 0.62, -0.06)
  cloak.rotation.x = 0.28
  group.add(cloak)

  // Crest plume
  const crest = new T.Mesh(new T.ConeGeometry(0.065, 0.34, 8), cloakMat)
  crest.position.set(0, 1.38, -0.08)
  crest.rotation.x = -0.45
  group.add(crest)

  // Soft brass ring at feet
  const footRing = new T.Mesh(new T.RingGeometry(0.42, 0.49, 32), new T.MeshBasicMaterial({
    color: 0xffd088, transparent: true, opacity: 0.45, side: T.DoubleSide, depthWrite: false
  }))
  footRing.rotation.x = -Math.PI / 2
  footRing.position.y = 0.03
  group.add(footRing)

  // Subtle aura sphere (matching screenshot shield read)
  const aura = new T.Mesh(new T.SphereGeometry(0.88, 20, 14), glowMat)
  aura.position.y = 0.78
  group.add(aura)

  // Ground contact disc
  const shadow = new T.Mesh(new T.CircleGeometry(0.54, 24), new T.MeshBasicMaterial({
    color: 0x050910, transparent: true, opacity: 0.48, depthWrite: false
  }))
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.015
  group.add(shadow)

  return {group, cloak, aura}
}

/**
 * Debug overlay rendering exact district boundaries (24m), processional trailX,
 * monument AABB collision boxes (hx, hz, height), and shrine activation rings.
 */
function createDebugOverlay(parent) {
  const group = new T.Group()
  group.name = 'Map Debug Overlay'
  group.visible = false
  parent.add(group)

  const boxGeo = new T.EdgesGeometry(new T.BoxGeometry(1, 1, 1))
  const wallMat = new T.LineBasicMaterial({color: 0xffb85c, transparent: true, opacity: 0.85})
  const treeMat = new T.LineBasicMaterial({color: 0x62f29e, transparent: true, opacity: 0.75})
  const shrineMat = new T.LineBasicMaterial({color: 0x52eadf, transparent: true, opacity: 0.95})
  const gridMat = new T.LineBasicMaterial({color: 0x7cb8e8, transparent: true, opacity: 0.35})
  const trailMat = new T.LineBasicMaterial({color: 0xffd166, transparent: true, opacity: 0.85})

  // Pooled wireframe boxes
  const boxPool = []
  function ensureBox(i) {
    if (!boxPool[i]) {
      const lines = new T.LineSegments(boxGeo, wallMat)
      group.add(lines)
      boxPool[i] = lines
    }
    return boxPool[i]
  }

  // Shrine radius rings
  const ringGeo = new T.BufferGeometry()
  const ringPts = []
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2
    ringPts.push(Math.cos(a) * SHRINE_RADIUS, 0.08, Math.sin(a) * SHRINE_RADIUS)
  }
  ringGeo.setAttribute('position', new T.Float32BufferAttribute(ringPts, 3))
  const ringPool = []
  function ensureRing(i) {
    if (!ringPool[i]) {
      const line = new T.Line(ringGeo, shrineMat)
      group.add(line)
      ringPool[i] = line
    }
    return ringPool[i]
  }

  // District 24m grid
  const gridGeo = new T.BufferGeometry()
  const gridLines = new T.LineSegments(gridGeo, gridMat)
  group.add(gridLines)

  // Trail centreline
  const trailGeo = new T.BufferGeometry()
  const trailLine = new T.Line(trailGeo, trailMat)
  group.add(trailLine)

  let lastCellKey = ''

  function sync(state) {
    if (!group.visible) return
    let used = 0
    for (const w of state.walls) {
      if ((w.x - state.x) ** 2 + (w.z - state.z) ** 2 > 36 * 36) continue
      const box = ensureBox(used++)
      box.material = w.site === 'shrine' ? shrineMat : w.site === 'tree' ? treeMat : wallMat
      box.position.set(w.x, w.height * 0.5, w.z)
      box.scale.set(w.hx * 2, w.height, w.hz * 2)
      box.visible = true
    }
    for (let i = used; i < boxPool.length; i++) boxPool[i].visible = false

    let usedRings = 0
    for (const s of state.shrines) {
      const ring = ensureRing(usedRings++)
      ring.position.set(s.x, 0.08, s.z)
      ring.visible = true
    }
    for (let i = usedRings; i < ringPool.length; i++) ringPool[i].visible = false

    const cellKey = `${state.cellX}:${state.cellZ}`
    if (cellKey !== lastCellKey) {
      lastCellKey = cellKey
      const cx = state.cellX * RUIN_SPACING
      const cz = state.cellZ * RUIN_SPACING
      const span = 2 * RUIN_SPACING + RUIN_SPACING * 0.5
      const pts = []
      for (let k = -2; k <= 3; k++) {
        const x = cx + (k - 0.5) * RUIN_SPACING
        pts.push(x, 0.07, cz - span, x, 0.07, cz + span)
        const z = cz + (k - 0.5) * RUIN_SPACING
        pts.push(cx - span, 0.07, z, cx + span, 0.07, z)
      }
      gridGeo.setAttribute('position', new T.Float32BufferAttribute(pts, 3))

      const pathBase = Math.round(cx / TRAIL_REPEAT) * TRAIL_REPEAT
      const tPts = []
      for (let z = cz - span; z <= cz + span; z += 1.5) {
        tPts.push(pathBase + trailX(z), 0.12, z)
      }
      trailGeo.setAttribute('position', new T.Float32BufferAttribute(tPts, 3))
    }
  }

  return {group, sync}
}

export function createMapWorld(canvas, options = {}) {
  const isSoftwareGl = detectSoftwareGl()
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance'
  })
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.6))

  const scene = new T.Scene()
  const bg = MAP_CONFIG.lighting.backgroundHex
  scene.background = new T.Color(bg)
  scene.fog = new T.Fog(bg, MAP_CONFIG.lighting.fogNear, MAP_CONFIG.lighting.fogFar)

  // Three-point + accent lighting matching Eteru Survival
  const key = new T.DirectionalLight(MAP_CONFIG.lighting.keyColor, MAP_CONFIG.lighting.keyIntensity)
  key.position.set(...MAP_CONFIG.lighting.keyPos)
  const rim = new T.DirectionalLight(MAP_CONFIG.lighting.rimColor, MAP_CONFIG.lighting.rimIntensity)
  rim.position.set(...MAP_CONFIG.lighting.rimPos)
  const hemi = new T.HemisphereLight(MAP_CONFIG.lighting.hemiSky, MAP_CONFIG.lighting.hemiGround, MAP_CONFIG.lighting.hemiIntensity)
  const glow = new T.PointLight(MAP_CONFIG.lighting.accentColor, MAP_CONFIG.lighting.accentIntensity, MAP_CONFIG.lighting.accentDistance, 1.8)
  scene.add(key, rim, hemi, glow)

  // Camera & OrbitControls
  const camera = new T.PerspectiveCamera(MAP_CONFIG.camera.fov, 1, MAP_CONFIG.camera.near, MAP_CONFIG.camera.far)
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = !isSoftwareGl
  controls.enablePan = true
  controls.maxPolarAngle = Math.PI * 0.47
  controls.minDistance = MAP_CONFIG.camera.minDistance
  controls.maxDistance = MAP_CONFIG.camera.maxDistance
  controls.enabled = false

  // Optional film bloom + fluid mist on real GPUs
  const film = isSoftwareGl ? null : createFilm(renderer)
  const mist = isSoftwareGl ? null : createSurvivalFluidMist(renderer, MIST_DETAIL.desk)
  const useFluidMist = !!mist?.supported
  const filmPreset = {
    style: 'cinematic', exposure: 1, bloom: 0.71, saturation: 1.04, contrast: 1.02,
    vignette: 0.83, air: 0.04, lensBlur: 0, quality: 'auto', resolve: 0.96
  }

  // World layers
  const root = new T.Group()
  root.name = 'Vigil Square Map'
  scene.add(root)
  const hiddenHall = new T.Group()
  hiddenHall.visible = false
  root.add(hiddenHall)

  const paving = createPaving(root, hiddenHall)
  const ruinsGroup = new T.Group()
  ruinsGroup.name = 'Ruins Layer'
  root.add(ruinsGroup)
  const ruins = createRuins(ruinsGroup)

  const grassGroup = new T.Group()
  grassGroup.name = 'Grass Layer'
  root.add(grassGroup)
  const meadow = createMeadow(grassGroup, paving.field, useFluidMist ? mist.flow : null, isSoftwareGl)

  const groveGroup = new T.Group()
  groveGroup.name = 'Grove Layer'
  root.add(groveGroup)
  const grove = createGrove(groveGroup, {field: paving.field, contact: meadow.contact, flow: useFluidMist ? mist.flow : null})
  if (useFluidMist) mist.onImpulse?.(grove.shock)

  // Lightweight procedural drifting mist fallback whenever GPU fluid mist is unavailable
  const fallbackMistGroup = new T.Group()
  fallbackMistGroup.name = 'Procedural Mist Fallback'
  fallbackMistGroup.visible = !useFluidMist
  const mistSheetGeo = new T.PlaneGeometry(58, 58)
  mistSheetGeo.rotateX(-Math.PI / 2)
  const mistSheets = [
    {y: 0.28, seed: 0.0, opacity: 0.24},
    {y: 0.78, seed: 1.4, opacity: 0.16}
  ].map(({y, seed, opacity}) => {
    const mat = fxMaterial({
      vertex: mistSheetVertex,
      fragment: mistSheetFragment,
      fragmentChunks: ['hash21_a', 'noise2d', 'fbm3'],
      uniforms: {
        seconds: {value: 0},
        dusk: {value: 0.08},
        layerSeed: {value: seed},
        opacityScale: {value: opacity},
        focus: {value: new T.Vector2()}
      },
      transparent: true,
      depthWrite: false
    })
    const mesh = new T.Mesh(mistSheetGeo, mat)
    mesh.position.y = y
    mesh.renderOrder = 10
    fallbackMistGroup.add(mesh)
    return {mesh, mat}
  })
  root.add(fallbackMistGroup)

  // Floating dusk motes
  const moteUniforms = {center: {value: new T.Vector2()}, seconds: {value: 0}, scale: {value: 67}}
  const moteGeo = new T.BufferGeometry()
  moteGeo.setAttribute('position', new T.BufferAttribute(randomFloats(720 * 3, lcg(713)), 3))
  const motes = new T.Points(moteGeo, fxMaterial({
    uniforms: moteUniforms, vertex: motesVertex, fragment: motesFragment,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending
  }))
  motes.name = 'Dusk Motes'
  motes.frustumCulled = false
  root.add(motes)

  // Explorer pawn + cursor target ring
  const explorer = createExplorerPawn()
  scene.add(explorer.group)

  const debugOverlay = createDebugOverlay(scene)

  // Lightweight 3D placement/rotate/erase preview ghost for Map Editor mode
  const editorPreview = new T.Group()
  editorPreview.name = 'Map Editor Preview'
  editorPreview.visible = false
  const previewFillMat = new T.MeshBasicMaterial({
    color: 0xffb454,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: T.DoubleSide
  })
  const previewWireMat = new T.LineBasicMaterial({
    color: 0xffb454,
    transparent: true,
    opacity: 0.92
  })
  const previewFill = new T.Mesh(new T.PlaneGeometry(1, 1), previewFillMat)
  previewFill.rotation.x = -Math.PI / 2
  previewFill.position.y = 0.055
  const previewWire = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(1, 1, 1)), previewWireMat)
  const previewRingGeo = new T.BufferGeometry()
  const previewRingPts = []
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2
    previewRingPts.push(Math.cos(a), 0.075, Math.sin(a))
  }
  previewRingGeo.setAttribute('position', new T.Float32BufferAttribute(previewRingPts, 3))
  const previewRing = new T.Line(previewRingGeo, previewWireMat)
  previewRing.visible = false
  editorPreview.add(previewFill, previewWire, previewRing)
  scene.add(editorPreview)

  const PREVIEW_COLORS = {
    place: 0xffb454,
    erase: 0xff6b6b,
    rotate: 0x52eadf
  }

  function setEditorPreview(spec) {
    if (!spec || !spec.visible) {
      editorPreview.visible = false
      return
    }
    const mode = spec.mode || 'place'
    const color = PREVIEW_COLORS[mode] ?? PREVIEW_COLORS.place
    previewFillMat.color.setHex(color)
    previewWireMat.color.setHex(color)
    previewFillMat.opacity = mode === 'erase' ? 0.28 : 0.22
    editorPreview.position.set(spec.x || 0, 0, spec.z || 0)
    const showBox = mode === 'place' && (spec.hx > 0 || spec.hz > 0)
    previewWire.visible = showBox
    previewFill.visible = showBox
    if (showBox) {
      const w = Math.max(0.24, (spec.hx || 0.5) * 2)
      const d = Math.max(0.24, (spec.hz || 0.5) * 2)
      const h = Math.max(0.4, spec.height || 1.2)
      previewFill.scale.set(w, d, 1)
      previewWire.scale.set(w, h, d)
      previewWire.position.y = h * 0.5
    }
    const r = Number(spec.radius) || 0
    previewRing.visible = r > 0
    if (r > 0) previewRing.scale.set(r, 1, r)
    editorPreview.visible = true
  }

  // Ground raycaster for clicking to trigger meteor / walk
  const raycaster = new T.Raycaster()
  const groundPlane = new T.Plane(new T.Vector3(0, 1, 0), 0)
  const ndc = new T.Vector2()
  const hitPt = new T.Vector3()
  const camTarget = new T.Vector3()
  const lookTarget = new T.Vector3()

  let camMode = 'isometric'
  let camHeading = MAP_CONFIG.camera.heading
  let camZoom = MAP_CONFIG.camera.distance
  let camX = 0
  let camZ = 0
  let duskOverride = 0.08
  let width = 1
  let height = 1
  let lod = isSoftwareGl ? 0 : 2
  let mistEnabled = true
  let filmPrepared = false

  function resize() {
    const w = canvas.clientWidth || window.innerWidth || 1
    const h = canvas.clientHeight || window.innerHeight || 1
    if (w === width && h === height) return
    width = w
    height = h
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }

  function setLayerVisible(layer, visible) {
    if (layer === 'grass') grassGroup.visible = visible
    if (layer === 'grove') groveGroup.visible = visible
    if (layer === 'ruins') ruinsGroup.visible = visible
    if (layer === 'motes') motes.visible = visible
    if (layer === 'debug') debugOverlay.group.visible = visible
    if (layer === 'mist') {
      mistEnabled = visible
      fallbackMistGroup.visible = !useFluidMist && visible
    }
    if (layer === 'paving') {
      const slate = root.getObjectByName('Weathered slate')
      if (slate) slate.visible = visible
    }
  }

  function setExplorerVisible(visible) {
    explorer.group.visible = visible
  }

  function setCameraHeading(radians) {
    if (Number.isFinite(radians)) camHeading = radians
  }

  function setCameraMode(mode, state) {
    camMode = mode
    controls.enabled = mode === 'orbit'
    if (mode === 'orbit' && state) {
      controls.target.set(state.x, 0.78, state.z)
      controls.update()
    }
  }

  function setZoom(dist) {
    camZoom = T.MathUtils.clamp(dist, MAP_CONFIG.camera.minDistance, MAP_CONFIG.camera.maxDistance)
  }

  function setDusk(v) {
    duskOverride = T.MathUtils.clamp(v, 0, 1)
  }

  function screenToGround(clientX, clientY) {
    const rect = canvas.getBoundingClientRect()
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2)
    raycaster.setFromCamera(ndc, camera)
    if (!raycaster.ray.intersectPlane(groundPlane, hitPt)) return null
    return {x: hitPt.x, z: hitPt.z}
  }

  function resetWorld(state) {
    paving.reset('play')
    meadow.reset('play')
    grove.reset('play')
    grove.prewarm(state.seed)
    state.mist = useFluidMist && mistEnabled ? mist : null
    if (useFluidMist) mist.reset('play', state)
    camX = state.x
    camZ = state.z
    if (camMode === 'orbit') {
      controls.target.set(state.x, 0.78, state.z)
      controls.update()
    }
  }

  function crater(x, z, radius = 3.2) {
    paving.crater(x, z, radius, 0xff6216)
    grove.shock(x, z, 0, 0, radius * 1.4, 2.2, 0.6)
    if (useFluidMist) mist.emitImpulse(x, z, 0, 0, radius * 1.4, 2.2, 0.5, 1.4, 0.6)
  }

  // Expose minimal frustum check helper for clipmap culling & foreground canopy fade
  const frustum = new T.Frustum()
  const projScreenMatrix = new T.Matrix4()
  const sphere = new T.Sphere()
  const view = {
    eye: camera.position,
    visible(x, y, z, r) {
      sphere.center.set(x, y, z)
      sphere.radius = r
      return frustum.intersectsSphere(sphere)
    }
  }

  const _baseBg = new T.Color(0x243546)
  const _duskBg = new T.Color(0x3a2434)

  function update(state, dt) {
    resize()
    if (camMode === 'isometric') {
      const k = 1 - Math.exp(-Math.max(0, dt) * 10)
      camX += (state.x - camX) * k
      camZ += (state.z - camZ) * k
      const yaw = camHeading
      const tilt = MAP_CONFIG.camera.elevation
      lookTarget.set(camX, 0.78, camZ)
      camTarget.set(
        Math.sin(yaw) * Math.cos(tilt) * camZoom,
        Math.sin(tilt) * camZoom,
        Math.cos(yaw) * Math.cos(tilt) * camZoom
      ).add(lookTarget)
      camera.position.copy(camTarget)
      camera.lookAt(lookTarget)
    } else {
      controls.update()
    }
    camera.updateMatrixWorld(true)
    projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(projScreenMatrix)

    // Explorer visual pose
    explorer.group.position.set(state.x, 0, state.z)
    explorer.group.rotation.y = state.aimAngle
    const speed = Math.hypot(state.vx, state.vz)
    explorer.cloak.rotation.x = 0.28 + Math.min(0.45, speed * 0.08) + Math.sin(state.airTime * 4) * 0.05
    explorer.aura.scale.setScalar(1 + Math.sin(state.airTime * 3.1) * 0.03)
    glow.position.set(state.x, 0.55, state.z)
    glow.intensity = 0.52 + Math.sin(state.airTime * 4.2) * 0.08

    // Keep state.mist synced with toggle & step GPU fluid mist or procedural fallback
    state.mist = useFluidMist && mistEnabled ? mist : null
    if (useFluidMist && mistEnabled) {
      mist.step(Math.min(0.05, dt), state.x, state.z, state.airTime)
    } else if (!useFluidMist && mistEnabled) {
      fallbackMistGroup.visible = true
      fallbackMistGroup.position.set(state.x, 0, state.z)
      for (const s of mistSheets) {
        s.mat.uniforms.seconds.value = state.airTime
        s.mat.uniforms.dusk.value = duskOverride
        s.mat.uniforms.focus.value.set(state.x, state.z)
      }
    } else {
      fallbackMistGroup.visible = false
    }

    // Update map subsystems
    paving.update(state, Math.min(0.05, dt), lod, false, 0)
    paving.field.dusk.value = duskOverride
    if (ruinsGroup.visible) ruins.sync(state, false, lod, view)
    if (grassGroup.visible) meadow.update(state, lod, false, view)
    if (groveGroup.visible) grove.sync(state, Math.min(0.05, dt), lod, false, view)
    moteUniforms.center.value.set(state.x, state.z)
    moteUniforms.seconds.value = state.airTime
    moteGeo.setDrawRange(0, 200 + lod * 260)

    debugOverlay.sync(state)

    // Dusk fog tint
    scene.background.copy(_baseBg).lerp(_duskBg, duskOverride * 0.55)
    scene.fog.color.copy(scene.background)

    if (film) {
      if (!filmPrepared) {
        filmPrepared = true
        film.prepare(scene, camera, scene)
      }
      film.draw(scene, camera, state.airTime, filmPreset, false, 0, 0, {}, mistEnabled && useFluidMist ? mist.atmosphere : null)
    } else {
      renderer.render(scene, camera)
    }
  }

  function afterDraw(cb) {
    const gl = renderer.getContext()
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      gl.flush()
      const poll = () => {
        const s = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS)
        if (s === gl.UNSIGNALED) {
          return window.setTimeout(poll, 8)
        }
        if (sync) gl.deleteSync(sync)
        return window.setTimeout(cb, 80)
      }
      return window.setTimeout(poll, 8)
    }
    return window.setTimeout(cb, 80)
  }

  function dispose() {
    controls.dispose()
    meadow.dispose()
    mist?.dispose()
    film?.dispose()
    disposeTree(root)
    disposeTree(explorer.group)
    disposeTree(debugOverlay.group)
    disposeTree(editorPreview)
    renderer.dispose()
  }

  return {
    renderer,
    scene,
    camera,
    isSoftwareGl,
    hasMist: true,
    hasFluidMist: useFluidMist,
    resize,
    update,
    crater,
    resetWorld,
    setLayerVisible,
    setExplorerVisible,
    setEditorPreview,
    setCameraMode,
    setCameraHeading,
    setZoom,
    setDusk,
    screenToGround,
    afterDraw,
    dispose
  }
}
