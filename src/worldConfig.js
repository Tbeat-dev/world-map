/**
 * Shared scale, chunking, LOD, and rendering constants for the
 * 1920m x 1920m Quest-scale 3D Pixel Art Ghibli Continent.
 * ZERO Three.js / DOM dependencies.
 */

export const WORLD_SIZE = 1920;
export const WORLD_HALF = WORLD_SIZE / 2; // 960m

export const CHUNK_SIZE = 128;
export const CHUNK_GRID = WORLD_SIZE / CHUNK_SIZE; // 15 x 15 = 225 chunks
export const CHUNK_SKIRT_DEPTH = 4.5;

export const TERRAIN_SEG_HIGH = 24;
export const TERRAIN_SEG_LOW = 8;
export const TERRAIN_LOD_NEAR_DIST = 460;

export const SEA_LEVEL = 0.0;
export const SNOW_HEIGHT = 68.0; // Northern peaks reach 82..108m!

export const PATH_HALF_WIDTH = 3.2;
export const RIVER_HALF_WIDTH = 10.5;

// Camera & distance fog tuned for huge 1920m horizon vistas
export const CAMERA_NEAR = 0.5;
export const CAMERA_FAR = 2800;

// Distance-based LOD budgets tuned for smooth 60 FPS on integrated GPU
export const GRASS_LOD_RADIUS = 115;
export const GRASS_FADE_START = 95;
export const GRASS_FADE_END = 115;

export const PROP_LOD_RADIUS = 260;

export const TREE_FULL_RADIUS = 420;
export const TREE_PROXY_RADIUS = 860;
