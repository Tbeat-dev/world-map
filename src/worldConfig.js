/**
 * Shared scale, chunking, LOD, and rendering constants for the
 * 2800m x 2800m open-world 3D Pixel Art Ghibli Continent & 2.4x Mondstadt citadel.
 * ZERO Three.js / DOM dependencies.
 */

export const CITY_SCALE = 2.4;

export const WORLD_SIZE = 2800;
export const WORLD_HALF = WORLD_SIZE / 2; // 1400m

export const CHUNK_SIZE = 175;
export const CHUNK_GRID = WORLD_SIZE / CHUNK_SIZE; // 16 x 16 = 256 chunks
export const CHUNK_SKIRT_DEPTH = 5.5;

export const TERRAIN_SEG_HIGH = 34;
export const TERRAIN_SEG_LOW = 10;
export const TERRAIN_LOD_NEAR_DIST = 720;

export const SEA_LEVEL = 0.0;
export const SNOW_HEIGHT = 76.0; // Northern peaks reach 95..124m!

export const PATH_HALF_WIDTH = 3.8;
export const RIVER_HALF_WIDTH = 13.0;

// Camera & distance fog tuned for huge 2800m open-world vistas
export const CAMERA_NEAR = 0.8;
export const CAMERA_FAR = 4200;

// Distance-based LOD budgets tuned for smooth 60 FPS on integrated GPU
export const GRASS_LOD_RADIUS = 135;
export const GRASS_FADE_START = 108;
export const GRASS_FADE_END = 135;

export const PROP_LOD_RADIUS = 260;

export const TREE_FULL_RADIUS = 620;
export const TREE_PROXY_RADIUS = 1380;

// World-meter UV tiling sizes (keeps masonry & flagstones calm & crisp next to 1.8m humans!)
export const UV_TILE_WALL_STONE = 6.0;
export const UV_TILE_COBBLESTONE = 8.0;
export const UV_TILE_PARK_GRASS = 6.0;
export const UV_TILE_ROOF = 3.6;
