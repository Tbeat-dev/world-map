/**
 * Bridge helper for indexing 3D architectural assets directly from
 * https://github.com/Tbeat-dev/kho-assets without cloning locally.
 *
 * - Uses GitHub REST `/contents/` recursively (avoids `git/trees` truncation).
 * - Skips any directory/file whose path contains `FBX` or `Unreal` (case-insensitive).
 * - Filters strictly to `.glb`, `.gltf`, `.bin`, `.png`, `.jpg`, `.webp`, `.json`.
 * - Encodes every URL path segment safely (`path.split('/').map(encodeURIComponent).join('/')`).
 * - Caches index inside `localStorage` with a manual refresh helper to respect
 *   unauthenticated GitHub API rate limits (60 req/hr).
 * - Detects `403`/`404` and Git LFS pointer files (`version https://git-lfs.github.com`).
 */

export const KHO_REPO_OWNER = 'Tbeat-dev';
export const KHO_REPO_NAME = 'kho-assets';
export const KHO_REPO_API = `https://api.github.com/repos/${KHO_REPO_OWNER}/${KHO_REPO_NAME}`;
export const KHO_TARGET_DIRS = ['building', 'timber-village-building'];
export const KHO_ALLOWED_EXTENSIONS = new Set([
  '.glb',
  '.gltf',
  '.bin',
  '.png',
  '.jpg',
  '.webp',
  '.json',
]);
export const KHO_CACHE_KEY = 'kho_assets_index_v1';
export const KHO_DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const KHO_LFS_SIGNATURE = 'version https://git-lfs.github.com';

const SKIP_SEGMENT_REGEX = /(?:^|[^a-z])(fbx|unreal)(?:[^a-z]|$)|fbx|unreal/i;

/**
 * Safely encode every segment of a repository-relative path so spaces & unicode
 * resolve cleanly on `raw.githubusercontent.com`.
 */
export function encodeRepoPath(repoPath) {
  return String(repoPath || '')
    .split('/')
    .filter((seg) => seg.length > 0)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

/**
 * Build the raw CDN URL for a repo-relative asset path.
 */
export function buildRawAssetUrl(branch, repoPath) {
  const safeBranch = encodeURIComponent(String(branch || 'main'));
  const encodedPath = encodeRepoPath(repoPath);
  return `https://raw.githubusercontent.com/${KHO_REPO_OWNER}/${KHO_REPO_NAME}/${safeBranch}/${encodedPath}`;
}

/**
 * Extract lowercase extension including leading dot, or `''`.
 */
export function getFileExt(pathOrName) {
  const s = String(pathOrName || '');
  const slash = s.lastIndexOf('/');
  const base = slash >= 0 ? s.slice(slash + 1) : s;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
}

/**
 * Returns true if any segment or filename should be skipped (FBX / Unreal).
 */
export function shouldSkipPath(repoPath) {
  return SKIP_SEGMENT_REGEX.test(String(repoPath || ''));
}

/**
 * Resolve optional branch override from argument, Vite env, or Node env.
 */
export function resolveBranchOverride(explicitBranch) {
  if (explicitBranch && String(explicitBranch).trim()) {
    return String(explicitBranch).trim();
  }
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_KHO_ASSETS_BRANCH) {
      return String(import.meta.env.VITE_KHO_ASSETS_BRANCH).trim();
    }
  } catch {
    // Ignore when executed in plain Node without Vite env injection.
  }
  try {
    if (typeof process !== 'undefined' && process.env?.BRANCH) {
      return String(process.env.BRANCH).trim();
    }
  } catch {
    // Ignore in browser runtimes without process.
  }
  return '';
}

function getSafeStorage() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      return localStorage;
    }
  } catch {
    // Storage disabled or unavailable.
  }
  return null;
}

/**
 * Read cached index from `localStorage` if still valid and matching the branch filter.
 */
export function readKhoAssetsCache(branchOverride = '', maxAgeMs = KHO_DEFAULT_CACHE_TTL_MS) {
  const store = getSafeStorage();
  if (!store) return null;
  try {
    const raw = store.getItem(KHO_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.fetchedAt || !Array.isArray(parsed.files)) return null;
    if (branchOverride && parsed.branch !== branchOverride) return null;
    if (maxAgeMs > 0 && Date.now() - parsed.fetchedAt > maxAgeMs) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Save index snapshot into `localStorage`.
 */
export function writeKhoAssetsCache(indexData) {
  const store = getSafeStorage();
  if (!store || !indexData) return false;
  try {
    store.setItem(KHO_CACHE_KEY, JSON.stringify(indexData));
    return true;
  } catch {
    return false;
  }
}

/**
 * Clear cached index manually (e.g., wired to a refresh button in UI or devtools).
 */
export function clearKhoAssetsCache() {
  const store = getSafeStorage();
  if (!store) return false;
  try {
    store.removeItem(KHO_CACHE_KEY);
    return true;
  } catch {
    return false;
  }
}

function buildFetchHeaders() {
  return {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'ghibli-pixel-valley-asset-index',
  };
}

function formatGitHubError(status, url, remaining, resetEpochSec) {
  if (status === 404) {
    return `HTTP 404 tại ${url} — Repo có thể đang ở chế độ private, sai tên nhánh hoặc thiếu thư mục.`;
  }
  if (status === 403) {
    const resetHint = resetEpochSec
      ? ` (reset khoảng ${new Date(Number(resetEpochSec) * 1000).toLocaleTimeString('vi-VN')})`
      : '';
    return `HTTP 403 tại ${url} — Bị chặn quyền truy cập hoặc chạm rate limit 60 req/giờ (remaining=${remaining ?? '0'})${resetHint}.`;
  }
  return `HTTP ${status} tại ${url}`;
}

async function fetchJsonChecked(url, fetchImpl) {
  const res = await fetchImpl(url, { headers: buildFetchHeaders() });
  const rateLimit = {
    limit: res.headers?.get?.('x-ratelimit-limit') ?? null,
    remaining: res.headers?.get?.('x-ratelimit-remaining') ?? null,
    reset: res.headers?.get?.('x-ratelimit-reset') ?? null,
  };
  if (!res.ok) {
    const err = new Error(formatGitHubError(res.status, url, rateLimit.remaining, rateLimit.reset));
    err.status = res.status;
    err.rateLimit = rateLimit;
    err.url = url;
    throw err;
  }
  const data = await res.json();
  return { data, rateLimit };
}

/**
 * Check whether a remote raw file is actually a Git LFS pointer text file.
 * Uses HTTP Range `bytes=0-127` to avoid downloading large `.glb` binaries!
 */
export async function probeGitLfsPointer(rawUrl, fetchImpl = globalThis.fetch) {
  try {
    const res = await fetchImpl(rawUrl, {
      headers: {
        Range: 'bytes=0-127',
        'User-Agent': 'ghibli-pixel-valley-asset-index',
      },
    });
    if (!res.ok && res.status !== 206) {
      return { checked: true, isLfs: false, status: res.status, sample: '' };
    }
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf.slice(0, 128));
    const headText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const isLfs = headText.trimStart().startsWith(KHO_LFS_SIGNATURE);
    return {
      checked: true,
      isLfs,
      status: res.status,
      sample: isLfs ? headText.trim() : headText.slice(0, 24),
    };
  } catch (err) {
    return {
      checked: false,
      isLfs: false,
      status: 0,
      error: err?.message || String(err),
      sample: '',
    };
  }
}

/**
 * Group indexed files by subfolder relative to `building/` and `timber-village-building/`
 * and count `.glb`, `.gltf`, `.bin`, texture, and `.json` files.
 */
export function summarizeBySubfolder(files) {
  const map = new Map();
  for (const f of files) {
    const parts = f.path.split('/');
    const folder = parts.length > 1 ? parts.slice(0, -1).join('/') : '(root)';
    let row = map.get(folder);
    if (!row) {
      row = {
        folder,
        glb: 0,
        gltf: 0,
        bin: 0,
        images: 0,
        json: 0,
        totalBytes: 0,
      };
      map.set(folder, row);
    }
    if (f.ext === '.glb') row.glb++;
    else if (f.ext === '.gltf') row.gltf++;
    else if (f.ext === '.bin') row.bin++;
    else if (f.ext === '.json') row.json++;
    else row.images++;
    row.totalBytes += f.size || 0;
  }
  return Array.from(map.values()).sort((a, b) => a.folder.localeCompare(b.folder));
}

const CORE_TUDOR_PRIORITY_PATTERNS = [
  // 2 prebuilt houses from timber-village-building/GLB
  { role: 'prebuilt', match: (f) => f.ext === '.glb' && /^Building_\d+/i.test(f.name) },
  // Plaster, brick & corner walls
  { role: 'wall', match: (f) => /^Wall_Plaster_Straight\.gltf$/i.test(f.name) },
  { role: 'wall', match: (f) => /^Wall_Plaster_Straight_Base\.gltf$/i.test(f.name) },
  { role: 'wall', match: (f) => /^Wall_Plaster_WoodGrid\.gltf$/i.test(f.name) },
  { role: 'wall', match: (f) => /^Wall_UnevenBrick_Straight\.gltf$/i.test(f.name) },
  { role: 'wall', match: (f) => /^Wall_Arch\.gltf$/i.test(f.name) },
  { role: 'wall', match: (f) => /^Corner_Exterior_Wood\.gltf$/i.test(f.name) },
  { role: 'wall', match: (f) => /^Corner_Exterior_Brick\.gltf$/i.test(f.name) },
  // Roofs, gables, dormers & ridge supports
  { role: 'roof', match: (f) => /^Roof_RoundTiles_4x6\.gltf$/i.test(f.name) },
  { role: 'roof', match: (f) => /^Roof_RoundTiles_6x8\.gltf$/i.test(f.name) },
  { role: 'roof', match: (f) => /^Roof_Front_Brick4\.gltf$/i.test(f.name) },
  { role: 'roof', match: (f) => /^Roof_Front_Brick6\.gltf$/i.test(f.name) },
  { role: 'roof', match: (f) => /^Roof_Dormer_RoundTile\.gltf$/i.test(f.name) },
  { role: 'roof', match: (f) => /^Roof_Tower_RoundTiles\.gltf$/i.test(f.name) },
  { role: 'roof', match: (f) => /^Roof_FrontSupports\.gltf$/i.test(f.name) },
  // Tudor jettying / overhangs & timber supports
  { role: 'timber', match: (f) => /^Overhang_Plaster_Long\.gltf$/i.test(f.name) },
  { role: 'timber', match: (f) => /^Overhang_Plaster_Corner\.gltf$/i.test(f.name) },
  { role: 'timber', match: (f) => /^Overhang_Roof_Plaster\.gltf$/i.test(f.name) },
  { role: 'timber', match: (f) => /^Prop_Support\.gltf$/i.test(f.name) },
  // Doors & frames
  { role: 'door', match: (f) => /^Wall_Plaster_Door_RoundInset\.gltf$/i.test(f.name) },
  { role: 'door', match: (f) => /^Wall_UnevenBrick_Door_Round\.gltf$/i.test(f.name) },
  { role: 'door', match: (f) => /^Door_1_Round\.gltf$/i.test(f.name) },
  { role: 'door', match: (f) => /^Door_2_Flat\.gltf$/i.test(f.name) },
  { role: 'door', match: (f) => /^DoorFrame_Round_WoodDark\.gltf$/i.test(f.name) },
  // Windows & shutters
  { role: 'window', match: (f) => /^Wall_Plaster_Window_Wide_Round\.gltf$/i.test(f.name) },
  { role: 'window', match: (f) => /^Wall_UnevenBrick_Window_Thin_Round\.gltf$/i.test(f.name) },
  { role: 'window', match: (f) => /^Window_Wide_Round1\.gltf$/i.test(f.name) },
  { role: 'window', match: (f) => /^Window_Thin_Flat1\.gltf$/i.test(f.name) },
  { role: 'window', match: (f) => /^WindowShutters_Wide_Round_Open\.gltf$/i.test(f.name) },
  // Chimneys
  { role: 'chimney', match: (f) => /^Prop_Chimney\.gltf$/i.test(f.name) },
  { role: 'chimney', match: (f) => /^Prop_Chimney2\.gltf$/i.test(f.name) },
  // Exterior stairs, balconies & foundation floor
  { role: 'stairs_balcony', match: (f) => /^Stairs_Exterior_Straight\.gltf$/i.test(f.name) },
  { role: 'stairs_balcony', match: (f) => /^Balcony_Cross_Straight\.gltf$/i.test(f.name) },
  { role: 'stairs_balcony', match: (f) => /^Balcony_Cross_Corner\.gltf$/i.test(f.name) },
  { role: 'stairs_balcony', match: (f) => /^Floor_UnevenBrick\.gltf$/i.test(f.name) },
];

/**
 * Score and pick ~28–36 core `.glb`/`.gltf` pieces covering walls, roofs, gables,
 * windows, doors, overhangs/supports, chimneys, stairs/balconies, and 2 prebuilt houses.
 */
export function selectCoreTudorKit(files, targetMin = 28, targetMax = 36) {
  const models = files.filter((f) => f.ext === '.glb' || f.ext === '.gltf');
  if (models.length <= targetMax) {
    return models.map((f) => ({
      role: classifyModelRole(f.name),
      name: f.name,
      path: f.path,
      url: f.url,
      sizeKB: Math.round((f.size || 0) / 1024),
    }));
  }

  const picked = [];
  const pickedPaths = new Set();
  const pushItem = (role, item) => {
    if (picked.length >= targetMax || pickedPaths.has(item.path)) return;
    picked.push({
      role,
      name: item.name,
      path: item.path,
      url: item.url,
      sizeKB: Math.round((item.size || 0) / 1024),
    });
    pickedPaths.add(item.path);
  };

  // First pass: curated Tudor architectural set matched strictly against filename (`f.name`)
  for (const rule of CORE_TUDOR_PRIORITY_PATTERNS) {
    if (picked.length >= targetMax) break;
    const matches = models
      .filter((f) => !pickedPaths.has(f.path) && rule.match(f))
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const m of matches) {
      pushItem(rule.role, m);
      if (rule.role !== 'prebuilt') break;
    }
  }

  // Second pass: generic fallback per role on filename only (supports future repo additions)
  if (picked.length < targetMin) {
    const buckets = [
      { role: 'prebuilt', regex: /\b(house|cottage|building_?\d+|tavern|inn|manor|bakery|gatehouse|watchpost|shop)\b/i, quota: 4 },
      { role: 'roof', regex: /roof|gable|ridge|dormer|eave|shingle|tile/i, quota: 7 },
      { role: 'wall', regex: /^wall_|^corner_/i, quota: 7 },
      { role: 'door', regex: /door|gate|arch|porch|entry/i, quota: 4 },
      { role: 'window', regex: /window|shutter/i, quota: 5 },
      { role: 'timber', regex: /overhang|beam|timber|pillar|post|brace|truss|support/i, quota: 4 },
      { role: 'chimney', regex: /chimney|flue|hearth/i, quota: 2 },
      { role: 'stairs_balcony', regex: /stair|balcon|rail|fence|floor/i, quota: 4 },
    ];
    for (const b of buckets) {
      if (picked.length >= targetMin) break;
      const candidates = models
        .filter((f) => !pickedPaths.has(f.path) && b.regex.test(f.name))
        .sort((a, c) => a.name.localeCompare(c.name));
      for (const item of candidates.slice(0, b.quota)) {
        if (picked.length >= targetMin) break;
        pushItem(b.role, item);
      }
    }
  }

  return picked;
}

function classifyModelRole(fileName) {
  const n = String(fileName || '').split('/').pop() || '';
  if (/^building_?\d+|house|cottage|tavern|bakery|gatehouse|watchpost|manor/i.test(n)) return 'prebuilt';
  if (/chimney|flue|hearth/i.test(n)) return 'chimney';
  if (/roof|gable|ridge|dormer|eave|shingle|tile/i.test(n)) return 'roof';
  if (/window|shutter/i.test(n)) return 'window';
  if (/door|gate|porch|entry/i.test(n)) return 'door';
  if (/overhang|beam|timber|pillar|post|brace|truss|support/i.test(n)) return 'timber';
  if (/stair|balcon|rail|fence|floor/i.test(n)) return 'stairs_balcony';
  if (/wall|corner|arch/i.test(n)) return 'wall';
  return 'prop';
}

/**
 * Fetch and index all allowed asset files recursively under `building/` and
 * `timber-village-building/` from GitHub REST `/contents/` API.
 */
export async function fetchKhoAssetsIndex(options = {}) {
  const {
    branch = '',
    targetDirs = KHO_TARGET_DIRS,
    forceRefresh = false,
    cacheMaxAgeMs = KHO_DEFAULT_CACHE_TTL_MS,
    probeLfs = true,
    maxApiRequests = 55,
    fetchImpl = globalThis.fetch,
  } = options;

  if (typeof fetchImpl !== 'function') {
    throw new Error('Môi trường hiện tại không có fetch() để gọi GitHub API.');
  }

  const branchOverride = resolveBranchOverride(branch);
  if (!forceRefresh) {
    const cached = readKhoAssetsCache(branchOverride, cacheMaxAgeMs);
    if (cached) {
      return { ...cached, fromCache: true };
    }
  }

  let requestCount = 0;
  let lastRateLimit = null;
  let resolvedBranch = branchOverride;
  let availableBranchNote = '';

  const guardedGetJson = async (url) => {
    if (requestCount >= maxApiRequests) {
      throw new Error(`Đã đạt giới hạn an toàn ${maxApiRequests} request GitHub API để tránh hết quota 60 req/giờ.`);
    }
    requestCount++;
    const result = await fetchJsonChecked(url, fetchImpl);
    lastRateLimit = result.rateLimit;
    return result.data;
  };

  // Step 1: Resolve `default_branch` when no override is supplied
  if (!resolvedBranch) {
    const repoInfo = await guardedGetJson(KHO_REPO_API);
    resolvedBranch = repoInfo?.default_branch || 'main';
    availableBranchNote = `default_branch=${resolvedBranch}`;
  } else {
    availableBranchNote = `override BRANCH=${resolvedBranch}`;
  }

  // Step 2: Recursively walk target directories using `/contents/`
  const files = [];
  const skippedPaths = [];
  const missingDirs = [];

  const walkDir = async (dirPath) => {
    if (shouldSkipPath(dirPath)) {
      skippedPaths.push(dirPath);
      return;
    }
    const encodedDir = encodeRepoPath(dirPath);
    const url = `${KHO_REPO_API}/contents/${encodedDir}?ref=${encodeURIComponent(resolvedBranch)}`;
    let entries;
    try {
      entries = await guardedGetJson(url);
    } catch (err) {
      if (err.status === 404 && targetDirs.includes(dirPath)) {
        missingDirs.push({ dir: dirPath, status: 404, message: err.message });
        return;
      }
      throw err;
    }

    if (!Array.isArray(entries)) return;

    for (const entry of entries) {
      const entryPath = entry?.path || '';
      if (!entryPath) continue;
      if (shouldSkipPath(entryPath) || shouldSkipPath(entry.name)) {
        skippedPaths.push(entryPath);
        continue;
      }
      if (entry.type === 'dir') {
        await walkDir(entryPath);
      } else if (entry.type === 'file') {
        const ext = getFileExt(entry.name || entryPath);
        if (!KHO_ALLOWED_EXTENSIONS.has(ext)) continue;
        files.push({
          name: entry.name,
          path: entryPath,
          ext,
          size: entry.size || 0,
          sha: entry.sha || '',
          url: buildRawAssetUrl(resolvedBranch, entryPath),
        });
      }
    }
  };

  for (const dir of targetDirs) {
    await walkDir(dir);
  }

  // Step 3: Probe first `.glb`/`.gltf` file (if any) to detect Git LFS pointers immediately
  let lfsCheck = { checked: false, isLfs: false, probedPath: null, sample: '' };
  if (probeLfs) {
    const sampleModel =
      files.find((f) => f.ext === '.glb') || files.find((f) => f.ext === '.gltf') || null;
    if (sampleModel) {
      const probe = await probeGitLfsPointer(sampleModel.url, fetchImpl);
      lfsCheck = { ...probe, probedPath: sampleModel.path, probedUrl: sampleModel.url };
    }
  }

  const summary = summarizeBySubfolder(files);
  const coreKit = selectCoreTudorKit(files, 28, 36);

  const indexData = {
    repo: `${KHO_REPO_OWNER}/${KHO_REPO_NAME}`,
    branch: resolvedBranch,
    branchNote: availableBranchNote,
    fetchedAt: Date.now(),
    apiRequestsUsed: requestCount,
    rateLimit: lastRateLimit,
    missingDirs,
    skippedCount: skippedPaths.length,
    totalFiles: files.length,
    totalModels: files.filter((f) => f.ext === '.glb' || f.ext === '.gltf').length,
    lfsCheck,
    summary,
    coreKit,
    files,
    fromCache: false,
  };

  writeKhoAssetsCache(indexData);
  return indexData;
}

/**
 * Manual refresh shortcut for UI buttons or console calls (`refreshKhoAssetsIndex()`).
 */
export async function refreshKhoAssetsIndex(options = {}) {
  clearKhoAssetsCache();
  return fetchKhoAssetsIndex({ ...options, forceRefresh: true });
}

/**
 * Pretty console report helper printing subfolder `.glb`/`.gltf` counts and core kit.
 */
export function printKhoAssetsReport(indexData) {
  if (!indexData) return;
  console.log(
    `[kho-assets] repo=${indexData.repo} | branch=${indexData.branch} (${indexData.branchNote}) | files=${indexData.totalFiles} | models=${indexData.totalModels} | apiReqs=${indexData.apiRequestsUsed} | cached=${Boolean(indexData.fromCache)}`
  );
  if (indexData.missingDirs?.length) {
    console.warn('[kho-assets] Thư mục không tồn tại:', indexData.missingDirs);
  }
  if (indexData.lfsCheck?.isLfs) {
    console.warn(
      `[kho-assets] PHÁT HIỆN GIT LFS POINTER tại ${indexData.lfsCheck.probedPath} — cần nạp local hoặc tải qua LFS!`
    );
  }
  if (indexData.summary?.length && typeof console.table === 'function') {
    console.table(
      indexData.summary.map((r) => ({
        folder: r.folder,
        glb: r.glb,
        gltf: r.gltf,
        bin: r.bin,
        images: r.images,
        json: r.json,
        sizeMB: Number((r.totalBytes / (1024 * 1024)).toFixed(2)),
      }))
    );
  }
  if (indexData.coreKit?.length && typeof console.table === 'function') {
    console.table(indexData.coreKit);
  }
}

if (typeof window !== 'undefined') {
  window.khoAssetsIndex = {
    fetch: fetchKhoAssetsIndex,
    refresh: refreshKhoAssetsIndex,
    clearCache: clearKhoAssetsCache,
    readCache: readKhoAssetsCache,
    printReport: printKhoAssetsReport,
    encodeRepoPath,
    buildRawAssetUrl,
  };
}
