import * as THREE from 'three';
import {
  WORLD_SIZE,
  WORLD_HALF,
  SEA_LEVEL,
  getTerrainHeight,
  getGroundColor,
  getPathDistance,
  getBridges,
  PATH_HALF_WIDTH,
} from './terrain.js';
import {
  CITY_CENTER,
  CITY_WALL_RADIUS,
  CITY_BRIDGE,
  CITY_EAST_PIER,
  COBBLE_ROADS,
  VILLAGES,
  WINDRISE_TREE,
  SETTLEMENT_LANDMARKS,
} from './settlements.js';
import { WORLD_POIS, POI_TYPE_META } from './worldData.js';

/**
 * Bake the 1920x1920m continent map into an offscreen crisp pixel-art Canvas once per seed.
 * Draws biomes, Cider Lake, 320m fortress walls, South stone bridge, East pier, cobble roads,
 * 3 villages, Windrise Great Tree, and all river bridges.
 */
export function bakeMinimapCanvas(seed, size = 320) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const tmpColor = new THREE.Color();

  for (let py = 0; py < size; py++) {
    const wz = -WORLD_HALF + (py / (size - 1)) * WORLD_SIZE;
    for (let px = 0; px < size; px++) {
      const wx = -WORLD_HALF + (px / (size - 1)) * WORLD_SIZE;
      const h = getTerrainHeight(wx, wz, seed);
      const idx = (py * size + px) * 4;

      if (h < SEA_LEVEL) {
        const depth = SEA_LEVEL - h;
        if (depth < 1.8) {
          data[idx] = 74; data[idx + 1] = 191; data[idx + 2] = 186;
        } else if (depth < 5.5) {
          data[idx] = 39; data[idx + 1] = 141; data[idx + 2] = 179;
        } else {
          data[idx] = 24; data[idx + 1] = 86; data[idx + 2] = 136;
        }
      } else {
        getGroundColor(wx, wz, tmpColor, undefined, seed);
        tmpColor.convertLinearToSRGB();
        let r = tmpColor.r;
        let g = tmpColor.g;
        let b = tmpColor.b;

        const hE = getTerrainHeight(wx + 8.0, wz, seed);
        const hS = getTerrainHeight(wx, wz + 8.0, seed);
        const shade = 1.0 + Math.max(-0.24, Math.min(0.24, ((h - hE) + (h - hS)) * 0.055));

        if (getPathDistance(wx, wz, seed) < PATH_HALF_WIDTH + 2.5) {
          r = 0.85; g = 0.72; b = 0.48;
        }

        data[idx] = Math.max(0, Math.min(255, Math.round(r * shade * 255)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(g * shade * 255)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(b * shade * 255)));
      }
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  const toX = (wx) => ((wx + WORLD_HALF) / WORLD_SIZE) * size;
  const toY = (wz) => ((wz + WORLD_HALF) / WORLD_SIZE) * size;

  // Wide cobblestone road network
  ctx.strokeStyle = '#e8dcc2';
  ctx.lineWidth = Math.max(1.8, size * 0.006);
  for (const road of COBBLE_ROADS) {
    ctx.beginPath();
    road.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(toX(pt.x), toY(pt.z));
      else ctx.lineTo(toX(pt.x), toY(pt.z));
    });
    ctx.stroke();
  }

  // Main South 115m Stone Bridge
  ctx.fillStyle = '#f2e8d0';
  ctx.fillRect(
    Math.round(toX(CITY_BRIDGE.x - CITY_BRIDGE.width * 0.5)),
    Math.round(toY(CITY_BRIDGE.zStart)),
    Math.max(3, Math.round((CITY_BRIDGE.width / WORLD_SIZE) * size)),
    Math.max(6, Math.round(((CITY_BRIDGE.zEnd - CITY_BRIDGE.zStart) / WORLD_SIZE) * size))
  );

  // Secondary East Pier Causeway
  ctx.fillStyle = '#8b6440';
  ctx.fillRect(
    Math.round(toX(CITY_EAST_PIER.xStart)),
    Math.round(toY(CITY_EAST_PIER.z - CITY_EAST_PIER.width * 0.5)),
    Math.max(4, Math.round(((CITY_EAST_PIER.xEnd - CITY_EAST_PIER.xStart) / WORLD_SIZE) * size)),
    Math.max(2, Math.round((CITY_EAST_PIER.width / WORLD_SIZE) * size))
  );

  // 12-sided ~320m fortress wall ring
  ctx.strokeStyle = '#f5eedc';
  ctx.lineWidth = Math.max(2.2, size * 0.008);
  ctx.beginPath();
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const vx = toX(CITY_CENTER.x + Math.sin(a) * CITY_WALL_RADIUS);
    const vy = toY(CITY_CENTER.z + Math.cos(a) * CITY_WALL_RADIUS);
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.stroke();

  // Citadel inner warm terracotta & Cathedral teal rooftop blocks
  ctx.fillStyle = '#d46b42';
  ctx.fillRect(Math.round(toX(-76)), Math.round(toY(-22)), Math.round(size * 0.032), Math.round(size * 0.028));
  ctx.fillRect(Math.round(toX(32)), Math.round(toY(-22)), Math.round(size * 0.032), Math.round(size * 0.028));
  ctx.fillStyle = '#3b8c96';
  ctx.fillRect(Math.round(toX(-18)), Math.round(toY(-204)), Math.round(size * 0.028), Math.round(size * 0.032));

  // 3 Satellite Village clusters
  for (const v of VILLAGES) {
    ctx.fillStyle = v.id === 'dawn_winery' ? '#9e384b' : v.id === 'watchpost' ? '#d4b26a' : '#d66d42';
    const r = Math.max(4, Math.round((v.radius / WORLD_SIZE) * size * 0.65));
    ctx.fillRect(Math.round(toX(v.x) - r), Math.round(toY(v.z) - r), r * 2, r * 2);
  }

  // River bridges
  const bridges = getBridges(seed);
  ctx.fillStyle = '#5c3b20';
  for (const b of bridges) {
    ctx.fillRect(Math.round(toX(b.x) - 3), Math.round(toY(b.z) - 2), 6, 4);
  }

  return canvas;
}

/**
 * Draw crisp Minimap frame supporting BOTH zoom modes:
 * - zoomSpan = 1920 -> full continent view
 * - zoomSpan = 500  -> close-up centered on player!
 */
export function drawMinimapFrame(displayCanvas, cachedMapCanvas, playerX, playerZ, yawRad, zoomSpan = 1920) {
  if (!displayCanvas || !cachedMapCanvas) return;
  const ctx = displayCanvas.getContext('2d');
  const w = displayCanvas.width;
  const h = displayCanvas.height;
  const srcSize = cachedMapCanvas.width;

  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#185688';
  ctx.fillRect(0, 0, w, h);

  const halfSpan = zoomSpan * 0.5;
  const minX = Math.max(-WORLD_HALF, Math.min(WORLD_HALF - zoomSpan, playerX - halfSpan));
  const minZ = Math.max(-WORLD_HALF, Math.min(WORLD_HALF - zoomSpan, playerZ - halfSpan));

  const sx = ((minX + WORLD_HALF) / WORLD_SIZE) * srcSize;
  const sy = ((minZ + WORLD_HALF) / WORLD_SIZE) * srcSize;
  const sw = (zoomSpan / WORLD_SIZE) * srcSize;
  ctx.drawImage(cachedMapCanvas, sx, sy, sw, sw, 0, 0, w, h);

  const toX = (wx) => ((wx - minX) / zoomSpan) * w;
  const toY = (wz) => ((wz - minZ) / zoomSpan) * h;

  // Draw Quest POI tiny crisp dots
  for (const p of WORLD_POIS) {
    const px = toX(p.x);
    const py = toY(p.z);
    if (px < -4 || px > w + 4 || py < -4 || py > h + 4) continue;
    ctx.fillStyle = '#101b14';
    ctx.fillRect(Math.round(px - 2.5), Math.round(py - 2.5), 5, 5);
    ctx.fillStyle = p.color;
    ctx.fillRect(Math.round(px - 1.5), Math.round(py - 1.5), 3, 3);
  }

  // Draw settlement markers
  for (const sl of SETTLEMENT_LANDMARKS) {
    const lx = toX(sl.x);
    const ly = toY(sl.z);
    if (lx < -5 || lx > w + 5 || ly < -5 || ly > h + 5) continue;
    ctx.fillStyle = '#121f17';
    ctx.fillRect(Math.round(lx - 3), Math.round(ly - 3), 6, 6);
    ctx.fillStyle = sl.color;
    ctx.fillRect(Math.round(lx - 2), Math.round(ly - 2), 4, 4);
  }

  // Player directional cone + dot
  const px = toX(playerX);
  const py = toY(playerZ);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(yawRad);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-7, -14);
  ctx.lineTo(7, -14);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 252, 224, 0.42)';
  ctx.fill();

  ctx.fillStyle = '#101d15';
  ctx.beginPath();
  ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fffef0';
  ctx.beginPath();
  ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draw full-screen crisp World Map Canvas 2D (`M` key) with all settlements,
 * 10 Quest POIs, labels, biome headers, and live player view cone.
 */
export function drawWorldMapFrame(displayCanvas, cachedMapCanvas, playerX, playerZ, yawRad) {
  if (!displayCanvas || !cachedMapCanvas) return;
  const ctx = displayCanvas.getContext('2d');
  const w = displayCanvas.width;
  const h = displayCanvas.height;

  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(cachedMapCanvas, 0, 0, w, h);

  const toX = (wx) => ((wx + WORLD_HALF) / WORLD_SIZE) * w;
  const toY = (wz) => ((wz + WORLD_HALF) / WORLD_SIZE) * h;

  // Subtle biome watermarks for spatial orientation
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255, 255, 240, 0.52)';
  ctx.fillText('CAO NGUYÊN & NÚI TUYẾT', toX(-60), toY(-760));
  ctx.fillText('RỪNG THU HỔ PHÁCH', toX(590), toY(185));
  ctx.fillText('ĐẦM HỒ TÂY', toX(-545), toY(125));
  ctx.fillText('BIỂN NAM', toX(-60), toY(825));

  // Helper to draw clean outlined map label pill
  const drawTag = (lx, ly, text, color) => {
    ctx.font = '600 11px system-ui, sans-serif';
    const tw = ctx.measureText(text).width;
    const bx = Math.round(lx - tw * 0.5 - 5);
    const by = Math.round(ly + 8);
    ctx.fillStyle = 'rgba(13, 22, 16, 0.85)';
    ctx.fillRect(bx, by, Math.round(tw + 10), 16);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, Math.round(tw + 10), 16);
    ctx.fillStyle = '#f5f2e4';
    ctx.textAlign = 'center';
    ctx.fillText(text, lx, by + 12);
  };

  // Draw 10 Quest POIs with diamond/circle icons + Vietnamese labels
  for (const p of WORLD_POIS) {
    const px = toX(p.x);
    const py = toY(p.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.PI * 0.25);
    ctx.fillStyle = '#0f1b13';
    ctx.fillRect(-6, -6, 12, 12);
    ctx.fillStyle = p.color;
    ctx.fillRect(-4.5, -4.5, 9, 9);
    ctx.restore();
    drawTag(px, py, p.shortName, p.color);
  }

  // Draw major settlements & Windrise
  for (const sl of SETTLEMENT_LANDMARKS) {
    const lx = toX(sl.x);
    const ly = toY(sl.z);
    ctx.fillStyle = '#0e1912';
    ctx.beginPath();
    ctx.arc(lx, ly, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = sl.color;
    ctx.beginPath();
    ctx.arc(lx, ly, 5.2, 0, Math.PI * 2);
    ctx.fill();
    if (sl.id !== 'city_bridge') {
      drawTag(lx, ly - 2, sl.label, sl.color);
    }
  }

  // Player directional cone
  const px = toX(playerX);
  const py = toY(playerZ);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(yawRad);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-10, -24);
  ctx.lineTo(10, -24);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 250, 210, 0.45)';
  ctx.fill();
  ctx.fillStyle = '#101d15';
  ctx.beginPath();
  ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fffef0';
  ctx.beginPath();
  ctx.arc(0, 0, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Convert click offset inside the Minimap (with optional zoom window) to world (x, z).
 */
export function minimapClickToWorld(offsetX, offsetY, width, height, zoomSpan = WORLD_SIZE, playerX = 0, playerZ = 0) {
  const nx = Math.max(0, Math.min(1, offsetX / Math.max(1, width)));
  const ny = Math.max(0, Math.min(1, offsetY / Math.max(1, height)));
  const halfSpan = zoomSpan * 0.5;
  const minX = Math.max(-WORLD_HALF, Math.min(WORLD_HALF - zoomSpan, playerX - halfSpan));
  const minZ = Math.max(-WORLD_HALF, Math.min(WORLD_HALF - zoomSpan, playerZ - halfSpan));
  return {
    x: minX + nx * zoomSpan,
    z: minZ + ny * zoomSpan,
  };
}

export { POI_TYPE_META, WINDRISE_TREE };
