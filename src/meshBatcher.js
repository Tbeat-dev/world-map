import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const DYNAMIC_NAME_REGEX = /sail|windmillblade|flag|banner_wave|smoke|fire|flame|water|particle|waypoint|lanternglow|bunting_anim|light_shaft|ember|pollen|sky_dome|pixel_cloud|ao_disc|contact_ao|spring/i;

const DETAIL_NAME_REGEX = /micro|flower|planter|shutter|trim|brace|strut|beam_thin|frame|knob|handle|barrel|crate|bench|chair|table|stool|stall|step_sub|rail|balustrade|ivy|decal|post|stake|awning|sign|lantern|lamp|pot|bush|hedge|fence|wagon|hay|rack|shield|sword|mug|plate|food|bread|vine_leaf|trellis_wire|rope|bunting/i;

const MACRO_FORCE_REGEX = /wall|roof|tower|chimney|spire|bridge|plaza|road|tier|hq|cathedral|winery|house|arch|pier|foundation|ground|courtyard|bastion|gate|buttress|dome|drum|winemill|windmill|lighthouse|cottage|villa|inn|tavern|forge|dock|terrain/i;

const _batchStats = {
  rawMeshesBeforeBatch: 0,
  batchedMeshesAfter: 0,
  failedMergesCount: 0,
  skippedDynamicCount: 0,
  detailGroups: [],
  zonesBatched: [],
};

export function resetBatchStats() {
  _batchStats.rawMeshesBeforeBatch = 0;
  _batchStats.batchedMeshesAfter = 0;
  _batchStats.failedMergesCount = 0;
  _batchStats.skippedDynamicCount = 0;
  _batchStats.detailGroups.length = 0;
  _batchStats.zonesBatched.length = 0;
}

export function getBatchStats() {
  return {
    rawMeshesBeforeBatch: _batchStats.rawMeshesBeforeBatch,
    batchedMeshesAfter: _batchStats.batchedMeshesAfter,
    failedMergesCount: _batchStats.failedMergesCount,
    skippedDynamicCount: _batchStats.skippedDynamicCount,
    detailGroupsCount: _batchStats.detailGroups.length,
    detailGroups: _batchStats.detailGroups,
    zonesBatched: _batchStats.zonesBatched,
  };
}

/**
 * Deterministic material deduplication key so identical MeshLambert/Basic/Standard
 * materials created inside builder loops collapse into ONE single draw call!
 */
export function getMaterialKey(mat) {
  if (!mat) return 'null';
  const colorHex = mat.color?.getHexString ? mat.color.getHexString() : 'ffffff';
  const emissiveHex = mat.emissive?.getHexString ? mat.emissive.getHexString() : '000000';
  const emissiveInt = mat.emissiveIntensity !== undefined ? Number(mat.emissiveIntensity).toFixed(2) : '0';
  const mapId = mat.map?.uuid || 'nomap';
  const alphaT = mat.alphaTest !== undefined ? Number(mat.alphaTest).toFixed(2) : '0';
  const transp = mat.transparent ? 1 : 0;
  const opac = mat.opacity !== undefined ? Number(mat.opacity).toFixed(2) : '1';
  const side = mat.side ?? 0;
  const vc = mat.vertexColors ? 1 : 0;
  const dw = mat.depthWrite === false ? 0 : 1;
  const po = mat.polygonOffset ? `${mat.polygonOffsetFactor || 0}_${mat.polygonOffsetUnits || 0}` : '0';
  const fog = mat.fog === false ? 0 : 1;
  const flat = mat.flatShading ? 1 : 0;
  const shaderTag = mat.userData?._shaderCfg
    ? JSON.stringify({
        c: mat.userData._shaderCfg.cullTier || '',
        cs: mat.userData._shaderCfg.cloudShadow ? 1 : 0,
        sl: mat.userData._shaderCfg.stylizedLight ? 1 : 0,
        ss: mat.userData._shaderCfg.subsurface ? 1 : 0,
        hf: mat.userData._shaderCfg.heightFog ? 1 : 0,
        w: mat.userData._shaderCfg.wind || null,
        t: mat.userData._shaderCfg.cacheTag || '',
      })
    : mat.userData?.shaderOpts
      ? JSON.stringify(mat.userData.shaderOpts)
      : 'raw';
  return [
    mat.type,
    colorHex,
    emissiveHex,
    emissiveInt,
    mapId,
    alphaT,
    transp,
    opac,
    side,
    vc,
    dw,
    po,
    fog,
    flat,
    shaderTag,
  ].join('|');
}

function hasDynamicAncestor(obj, stopAt) {
  let cur = obj;
  while (cur && cur !== stopAt) {
    if (cur.userData?.dynamic === true) return true;
    if (cur.name && DYNAMIC_NAME_REGEX.test(cur.name)) return true;
    cur = cur.parent;
  }
  return false;
}

function hasDetailAncestor(obj, stopAt) {
  let cur = obj;
  while (cur && cur !== stopAt) {
    if (cur.userData?.detail === true) return true;
    if (cur.name && DETAIL_NAME_REGEX.test(cur.name)) return true;
    cur = cur.parent;
  }
  return false;
}

function hasMacroAncestor(obj, stopAt) {
  let cur = obj;
  while (cur && cur !== stopAt) {
    if (cur.userData?.macro === true) return true;
    if (cur.name && MACRO_FORCE_REGEX.test(cur.name)) return true;
    cur = cur.parent;
  }
  return false;
}

function isDetailMesh(mesh, rootGroup, diagSize) {
  if (mesh.userData?.macro === true) return false;
  if (mesh.userData?.detail === true) return true;
  if (hasDetailAncestor(mesh, rootGroup)) return true;
  if (hasMacroAncestor(mesh, rootGroup)) return false;
  // Small unnamed sub-parts (shutters, brackets, trim, flower boxes, posts, mugs, etc.)
  return diagSize < 3.8;
}

/**
 * Normalize a cloned geometry into non-indexed BufferGeometry with strictly matching
 * attribute sets (`position`, `normal`, `uv`, optional `color` if vertexColors=true).
 */
function normalizeGeometryForMerge(mesh, invRoot, keepVertexColors) {
  const srcGeo = mesh.geometry;
  if (!srcGeo || !srcGeo.attributes?.position || srcGeo.attributes.position.count === 0) {
    return null;
  }

  let g = srcGeo.clone();
  if (g.index) {
    const nonIdx = g.toNonIndexed();
    g.dispose();
    g = nonIdx;
  }

  const mat4 = new THREE.Matrix4().multiplyMatrices(invRoot, mesh.matrixWorld);
  g.applyMatrix4(mat4);

  const count = g.attributes.position.count;
  if (count === 0) {
    g.dispose();
    return null;
  }

  // Ensure normal exists and is Float32Array
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }

  // Ensure uv exists
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }

  // Handle color attribute cleanly
  if (keepVertexColors) {
    if (!g.attributes.color) {
      const white = new Float32Array(count * 3);
      white.fill(1.0);
      g.setAttribute('color', new THREE.BufferAttribute(white, 3));
    } else if (g.attributes.color.itemSize !== 3) {
      // Convert RGBA or non-3 color attribute safely to RGB
      const srcCol = g.attributes.color;
      const rgb = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        rgb[i * 3] = srcCol.getX(i);
        rgb[i * 3 + 1] = srcCol.getY(i);
        rgb[i * 3 + 2] = srcCol.getZ(i);
      }
      g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    }
  } else if (g.attributes.color) {
    g.deleteAttribute('color');
  }

  // Delete any extraneous attributes (uv1, uv2, tangent, etc.) so mergeGeometries never fails
  const allowed = keepVertexColors ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv'];
  for (const attrName of Object.keys(g.attributes)) {
    if (!allowed.includes(attrName)) {
      g.deleteAttribute(attrName);
    }
  }

  // Convert interleaved or unusual typed arrays to standard Float32BufferAttribute
  for (const attrName of allowed) {
    const attr = g.attributes[attrName];
    if (attr && (attr.isInterleavedBufferAttribute || !(attr.array instanceof Float32Array))) {
      const size = attr.itemSize;
      const arr = new Float32Array(count * size);
      for (let i = 0; i < count; i++) {
        for (let c = 0; c < size; c++) {
          arr[i * size + c] =
            c === 0 ? attr.getX(i) : c === 1 ? attr.getY(i) : c === 2 ? attr.getZ(i) : attr.getW(i);
        }
      }
      g.setAttribute(attrName, new THREE.BufferAttribute(arr, size));
    }
  }

  return g;
}

/**
 * Safely merges all static meshes under `rootGroup` into deduplicated `macro` and `detail` buckets,
 * while preserving every animated/dynamic/instanced/shader object untouched.
 */
export function batchStaticGroup(rootGroup, opts = {}) {
  if (!rootGroup) return { macroGroup: null, detailGroup: null, before: 0, after: 0, failed: 0 };

  const {
    zoneName = rootGroup.name || 'zone',
    detailGroups = _batchStats.detailGroups,
    detailHideDist = 240,
    materialCache = new Map(),
    forceDetail = false,
  } = opts;

  rootGroup.updateWorldMatrix(true, true);
  const invRoot = rootGroup.matrixWorld.clone().invert();
  const tmpBox = new THREE.Box3();
  const tmpSize = new THREE.Vector3();

  // Collect candidate meshes first (never mutate tree while traversing!)
  const candidates = [];
  const keptGeos = new Set();
  const skippedMeshes = [];

  rootGroup.traverse((obj) => {
    if (!obj || !obj.isMesh) return;

    // Never merge already-batched meshes, instanced meshes, or special types
    if (
      obj.userData?._isBatched ||
      obj.isInstancedMesh ||
      obj.isPoints ||
      obj.isLine ||
      obj.isSprite
    ) {
      if (obj.geometry) keptGeos.add(obj.geometry);
      return;
    }

    const mat = obj.material;
    if (!mat || Array.isArray(mat)) {
      if (obj.geometry) keptGeos.add(obj.geometry);
      skippedMeshes.push(obj);
      return;
    }

    // Skip custom shaders, additive blending (light shafts/glows), or dynamic animated meshes
    if (
      mat.isShaderMaterial ||
      mat.isRawShaderMaterial ||
      mat.blending === THREE.AdditiveBlending ||
      hasDynamicAncestor(obj, rootGroup)
    ) {
      if (obj.geometry) keptGeos.add(obj.geometry);
      _batchStats.skippedDynamicCount++;
      skippedMeshes.push(obj);
      return;
    }

    // Do NOT absorb child groups explicitly tagged as separate LOD zones
    let cur = obj.parent;
    let insideExternalSubzone = false;
    while (cur && cur !== rootGroup) {
      if (cur.userData?._separateBatchZone === true) {
        insideExternalSubzone = true;
        break;
      }
      cur = cur.parent;
    }
    if (insideExternalSubzone) {
      if (obj.geometry) keptGeos.add(obj.geometry);
      return;
    }

    if (!obj.geometry || !obj.geometry.attributes?.position || obj.geometry.attributes.position.count === 0) {
      return;
    }

    candidates.push(obj);
  });

  if (candidates.length <= 1) {
    return { macroGroup: null, detailGroup: null, before: candidates.length, after: candidates.length, failed: 0 };
  }

  // Group into macro & detail buckets keyed by deduplicated material key
  const macroBuckets = new Map();
  const detailBuckets = new Map();

  let beforeCount = 0;
  let failedCount = 0;
  const mergedOriginals = [];
  const oldGeosToDispose = new Set();

  for (let i = 0; i < candidates.length; i++) {
    const mesh = candidates[i];
    beforeCount++;

    const mat = mesh.material;
    const matKey = getMaterialKey(mat);
    let sharedMat = materialCache.get(matKey);
    if (!sharedMat) {
      sharedMat = mat;
      materialCache.set(matKey, sharedMat);
    }

    // Measure approximate world-space bounding box diagonal for macro vs detail classification
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    tmpBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    tmpBox.getSize(tmpSize);
    const diag = tmpSize.length();

    const useDetail = forceDetail || isDetailMesh(mesh, rootGroup, diag);
    const bucketMap = useDetail ? detailBuckets : macroBuckets;

    let bucket = bucketMap.get(matKey);
    if (!bucket) {
      bucket = {
        material: sharedMat,
        keepVertexColors: sharedMat.vertexColors === true,
        geos: [],
        sources: [],
      };
      bucketMap.set(matKey, bucket);
    }

    const normGeo = normalizeGeometryForMerge(mesh, invRoot, bucket.keepVertexColors);
    if (!normGeo) {
      if (mesh.geometry) keptGeos.add(mesh.geometry);
      failedCount++;
      console.warn(`[meshBatcher] Skipped invalid geometry in ${zoneName}: ${mesh.name || 'unnamed'}`);
      continue;
    }

    bucket.geos.push(normGeo);
    bucket.sources.push(mesh);
  }

  const macroGroup = new THREE.Group();
  macroGroup.name = `${zoneName}_macro_batched`;
  macroGroup.userData._isBatchedGroup = true;

  const detailGroup = new THREE.Group();
  detailGroup.name = `${zoneName}_detail_batched`;
  detailGroup.userData._isBatchedGroup = true;
  detailGroup.userData.detailHideDist = detailHideDist;

  let afterCount = 0;

  function flushBucketMap(bucketMap, targetGroup, label) {
    for (const [matKey, bucket] of bucketMap.entries()) {
      if (bucket.geos.length === 0) continue;

      let merged = null;
      try {
        merged = bucket.geos.length === 1 ? bucket.geos[0] : mergeGeometries(bucket.geos, false);
      } catch (err) {
        merged = null;
        console.warn(`[meshBatcher] mergeGeometries threw in ${zoneName}/${label} (${matKey.slice(0, 48)}):`, err?.message || err);
      }

      if (!merged) {
        failedCount++;
        console.warn(`[meshBatcher] Failed merge in ${zoneName}/${label} (${bucket.geos.length} meshes, key=${matKey.slice(0, 48)})`);
        // Clean up temporary normalized clones and keep original meshes untouched!
        for (const g of bucket.geos) g.dispose();
        for (const m of bucket.sources) {
          if (m.geometry) keptGeos.add(m.geometry);
        }
        continue;
      }

      if (bucket.geos.length > 1) {
        for (const g of bucket.geos) g.dispose();
      }

      merged.computeBoundingSphere();
      const batchedMesh = new THREE.Mesh(merged, bucket.material);
      batchedMesh.name = `${zoneName}_${label}_${afterCount}`;
      batchedMesh.frustumCulled = true;
      batchedMesh.userData._isBatched = true;
      targetGroup.add(batchedMesh);
      afterCount++;

      // Queue successfully merged source meshes for removal
      for (const m of bucket.sources) {
        mergedOriginals.push(m);
        if (m.geometry) oldGeosToDispose.add(m.geometry);
      }
    }
  }

  flushBucketMap(macroBuckets, macroGroup, 'macro');
  flushBucketMap(detailBuckets, detailGroup, 'detail');

  // Remove merged source meshes from their original parents
  for (let i = 0; i < mergedOriginals.length; i++) {
    const m = mergedOriginals[i];
    if (m.parent) m.parent.remove(m);
  }

  // Safely dispose ONLY geometries no longer referenced by any dynamic/skipped mesh!
  for (const g of oldGeosToDispose) {
    if (!keptGeos.has(g)) {
      g.dispose();
    }
  }

  if (macroGroup.children.length > 0) {
    rootGroup.add(macroGroup);
  }
  if (detailGroup.children.length > 0) {
    detailGroup.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(detailGroup);
    if (!box.isEmpty()) {
      const sph = new THREE.Sphere();
      box.getBoundingSphere(sph);
      detailGroup.userData._worldSphere = sph;
    }
    rootGroup.add(detailGroup);
    detailGroups.push({
      group: detailGroup,
      zoneName,
      hideDist: detailHideDist,
    });
  }

  _batchStats.rawMeshesBeforeBatch += beforeCount;
  _batchStats.batchedMeshesAfter += afterCount;
  _batchStats.failedMergesCount += failedCount;
  _batchStats.zonesBatched.push({
    zoneName,
    before: beforeCount,
    after: afterCount,
    macroMeshes: macroGroup.children.length,
    detailMeshes: detailGroup.children.length,
    failed: failedCount,
  });

  return {
    macroGroup: macroGroup.children.length > 0 ? macroGroup : null,
    detailGroup: detailGroup.children.length > 0 ? detailGroup : null,
    before: beforeCount,
    after: afterCount,
    failed: failedCount,
  };
}

/**
 * Mandatory draw-call & triangle audit printed immediately after batching.
 */
export function runDrawCallAudit({
  scene = null,
  renderer = null,
  optimizer = null,
  fps = 60,
} = {}) {
  const groupCounts = new Map();
  let trianglesMacroOnly = 0;
  let trianglesWithDetail = 0;

  if (scene) {
    scene.traverse((obj) => {
      if (!obj || !obj.isMesh) return;
      const gName = obj.parent?.name || obj.parent?.parent?.name || 'root';
      groupCounts.set(gName, (groupCounts.get(gName) || 0) + 1);

      const geo = obj.geometry;
      const baseTris = geo
        ? geo.index
          ? geo.index.count / 3
          : geo.attributes?.position
            ? geo.attributes.position.count / 3
            : 0
        : 0;
      const tris = obj.isInstancedMesh ? baseTris * obj.count : baseTris;

      let isDetail = false;
      let cur = obj;
      while (cur) {
        if (cur.userData?._isBatchedGroup && /_detail_batched$/i.test(cur.name || '')) {
          isDetail = true;
          break;
        }
        cur = cur.parent;
      }

      trianglesWithDetail += tris;
      if (!isDetail) trianglesMacroOnly += tris;
    });
  }

  const top5 = Array.from(groupCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => `${name}(${count})`)
    .join(', ');

  const optStats = optimizer?.getStats ? optimizer.getStats() : null;
  const audit = {
    rawMeshesBeforeBatch: _batchStats.rawMeshesBeforeBatch,
    batchedMeshesAfter: _batchStats.batchedMeshesAfter,
    failedMergesCount: _batchStats.failedMergesCount,
    top5RemainingGroupsByMeshCount: top5,
    drawCallsSceneMain: optStats?.drawCalls ?? renderer?.info?.render?.calls ?? 0,
    trianglesMacroOnly: Math.round(trianglesMacroOnly),
    trianglesWithDetail: Math.round(trianglesWithDetail),
    fps: Math.round(fps),
  };

  if (typeof window !== 'undefined') {
    window.__drawCallAudit = audit;
  }
  if (typeof console !== 'undefined' && console.table) {
    console.table([audit]);
  }
  return audit;
}
