'use strict';
/* Voxelcraft — a small Minecraft-like voxel game. Requires THREE (r128). */

// ---------- World config ----------
const SIZE = 96, HEIGHT = 48, CHUNK = 16, SEA = 13, SEED = 1337;
const B = { AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, LOG: 5, LEAF: 6, PLANK: 7, WATER: 8, BEDROCK: 9 };

// tiles: [+x, -x, +y, -y, +z, -z] atlas indices
const BLOCKS = {
  [B.GRASS]:   { name: 'Grass',   tiles: [1, 1, 0, 2, 1, 1], icon: 1 },
  [B.DIRT]:    { name: 'Dirt',    tiles: [2, 2, 2, 2, 2, 2], icon: 2 },
  [B.STONE]:   { name: 'Stone',   tiles: [3, 3, 3, 3, 3, 3], icon: 3 },
  [B.SAND]:    { name: 'Sand',    tiles: [4, 4, 4, 4, 4, 4], icon: 4 },
  [B.LOG]:     { name: 'Wood',    tiles: [5, 5, 6, 6, 5, 5], icon: 5 },
  [B.LEAF]:    { name: 'Leaves',  tiles: [7, 7, 7, 7, 7, 7], icon: 7 },
  [B.PLANK]:   { name: 'Planks',  tiles: [8, 8, 8, 8, 8, 8], icon: 8 },
  [B.WATER]:   { name: 'Water',   tiles: [9, 9, 9, 9, 9, 9], icon: 9 },
  [B.BEDROCK]: { name: 'Bedrock', tiles: [10, 10, 10, 10, 10, 10], icon: 10, unbreakable: true },
};
const HOTBAR = [B.GRASS, B.DIRT, B.STONE, B.SAND, B.LOG, B.LEAF, B.PLANK];

// ---------- RNG / noise ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(x, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(SEED, 974711);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function smooth(t) { return t * t * (3 - 2 * t); }
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = smooth(x - ix), fz = smooth(z - iz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
function fbm(x, z) {
  let v = 0, amp = 0.5, f = 1;
  for (let i = 0; i < 4; i++) { v += vnoise(x * f, z * f) * amp; f *= 2; amp *= 0.5; }
  return v / 0.9375;
}

// ---------- World data ----------
const world = new Uint8Array(SIZE * HEIGHT * SIZE);
const widx = (x, y, z) => (y * SIZE + z) * SIZE + x;
function get(x, y, z) {
  if (x < 0 || x >= SIZE || z < 0 || z >= SIZE || y < 0 || y >= HEIGHT) return B.AIR;
  return world[widx(x, y, z)];
}
function setRaw(x, y, z, t) { world[widx(x, y, z)] = t; }
function solid(x, y, z) {
  if (y < 0) return true;
  if (y >= HEIGHT) return false;
  if (x < 0 || x >= SIZE || z < 0 || z >= SIZE) return true; // invisible walls at world edge
  const t = world[widx(x, y, z)];
  return t !== B.AIR && t !== B.WATER;
}

const heightMap = new Int16Array(SIZE * SIZE);
function generate() {
  for (let x = 0; x < SIZE; x++) {
    for (let z = 0; z < SIZE; z++) {
      const n = fbm(x * 0.022, z * 0.022);
      const m = fbm(x * 0.007 + 100, z * 0.007 + 100);
      let h = Math.floor(5 + n * 14 + Math.pow(m, 2.4) * 26);
      h = Math.max(2, Math.min(HEIGHT - 10, h));
      heightMap[z * SIZE + x] = h;
      const beach = h <= SEA + 1;
      setRaw(x, 0, z, B.BEDROCK);
      for (let y = 1; y <= h; y++) {
        let t;
        if (y < h - 3) t = B.STONE;
        else if (y < h) t = beach ? B.SAND : B.DIRT;
        else t = beach ? B.SAND : B.GRASS;
        setRaw(x, y, z, t);
      }
      for (let y = h + 1; y <= SEA; y++) setRaw(x, y, z, B.WATER);
    }
  }
  // trees
  for (let x = 3; x < SIZE - 3; x++) {
    for (let z = 3; z < SIZE - 3; z++) {
      const h = heightMap[z * SIZE + x];
      if (h <= SEA + 1 || get(x, h, z) !== B.GRASS) continue;
      if (hash2(x * 3 + 7, z * 5 + 11) > 0.009) continue;
      const th = 4 + Math.floor(hash2(x + 31, z + 57) * 2);
      if (h + th + 2 >= HEIGHT) continue;
      for (let y = 1; y <= th; y++) setRaw(x, h + y, z, B.LOG);
      for (let dy = th - 1; dy <= th + 2; dy++) {
        const r = dy <= th ? 2 : 1;
        for (let dx = -r; dx <= r; dx++) {
          for (let dz = -r; dz <= r; dz++) {
            if (dx === 0 && dz === 0 && dy <= th) continue;
            if (Math.abs(dx) === r && Math.abs(dz) === r && hash2(x + dx * 13 + dy, z + dz * 17) < 0.4) continue;
            if (get(x + dx, h + dy, z + dz) === B.AIR) setRaw(x + dx, h + dy, z + dz, B.LEAF);
          }
        }
      }
    }
  }
}

// ---------- Saved edits ----------
const SAVE_KEY = 'voxelcraft:v1';
let edits = {};
function loadEdits() {
  try { edits = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'); } catch (e) { edits = {}; }
  for (const k in edits) {
    const i = +k;
    if (i >= 0 && i < world.length) world[i] = edits[k];
  }
}
function saveEdits() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(edits)); } catch (e) { /* storage full/blocked */ }
}

// ---------- Texture atlas (procedural, Minecraft-ish 16px tiles) ----------
const TILE = 16, ATLAS_TILES = 4, ATLAS_PX = TILE * ATLAS_TILES;
const atlasCanvas = document.createElement('canvas');
atlasCanvas.width = atlasCanvas.height = ATLAS_PX;
function paintTile(ti, base, vary, fn) {
  const ctx = atlasCanvas.getContext('2d');
  const tx = (ti % ATLAS_TILES) * TILE, ty = Math.floor(ti / ATLAS_TILES) * TILE;
  const rnd = mulberry32(1000 + ti * 77);
  for (let py = 0; py < TILE; py++) {
    for (let px = 0; px < TILE; px++) {
      let [r, g, b] = base;
      let s = 1 + (rnd() - 0.5) * 2 * vary;
      if (fn) { const o = fn(px, py, rnd); if (o) { if (o.c) { r = o.c[0]; g = o.c[1]; b = o.c[2]; } if (o.s !== undefined) s *= o.s; } }
      ctx.fillStyle = 'rgb(' + Math.min(255, r * s | 0) + ',' + Math.min(255, g * s | 0) + ',' + Math.min(255, b * s | 0) + ')';
      ctx.fillRect(tx + px, ty + py, 1, 1);
    }
  }
}
function buildAtlas() {
  const GRASS = [106, 176, 65], DIRT = [134, 96, 67], STONE = [128, 128, 128], SAND = [219, 206, 160];
  paintTile(0, GRASS, 0.09);                                        // grass top
  paintTile(1, DIRT, 0.10, (px, py, rnd) =>                         // grass side
    py < 3 + (rnd() < 0.5 ? 1 : 0) ? { c: GRASS, s: 1 + (rnd() - 0.5) * 0.18 } : null);
  paintTile(2, DIRT, 0.10);                                         // dirt
  paintTile(3, STONE, 0.07, (px, py, rnd) => rnd() < 0.08 ? { s: 0.82 } : null); // stone
  paintTile(4, SAND, 0.06);                                         // sand
  paintTile(5, [104, 82, 50], 0.08, (px) => ({ s: px % 4 === 0 ? 0.78 : 1 }));   // log side
  paintTile(6, [165, 133, 82], 0.06, (px, py) => {                  // log top rings
    const d = Math.max(Math.abs(px - 7.5), Math.abs(py - 7.5));
    return { s: (d | 0) % 3 === 0 ? 0.8 : 1 };
  });
  paintTile(7, [58, 138, 66], 0.16, (px, py, rnd) => rnd() < 0.12 ? { s: 0.7 } : null); // leaves
  paintTile(8, [168, 134, 80], 0.06, (px, py) => ({ s: py % 4 === 3 ? 0.72 : (px === 7 && (py >> 2) % 2 === 0) || (px === 15 && (py >> 2) % 2 === 1) ? 0.8 : 1 })); // planks
  paintTile(9, [52, 110, 190], 0.08, (px, py, rnd) => rnd() < 0.1 ? { s: 1.2 } : null); // water
  paintTile(10, [72, 72, 72], 0.28);                                // bedrock
}
buildAtlas();

// ---------- Three.js scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x87ceeb);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x87ceeb, 50, 160);
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 400);
camera.rotation.order = 'YXZ';

const atlasTex = new THREE.CanvasTexture(atlasCanvas);
atlasTex.magFilter = THREE.NearestFilter;
atlasTex.minFilter = THREE.NearestFilter;
atlasTex.generateMipmaps = false;
const solidMat = new THREE.MeshBasicMaterial({ map: atlasTex, vertexColors: true });
const waterMat = new THREE.MeshBasicMaterial({
  map: atlasTex, vertexColors: true, transparent: true, opacity: 0.62,
  side: THREE.DoubleSide, depthWrite: false,
});

// face table: corners wound CCW seen from outside; triangles (0,1,2),(2,1,3)
const FACES = [
  { dir: [-1, 0, 0], corners: [[0, 1, 0], [0, 0, 0], [0, 1, 1], [0, 0, 1]], shade: 0.80 },
  { dir: [1, 0, 0],  corners: [[1, 1, 1], [1, 0, 1], [1, 1, 0], [1, 0, 0]], shade: 0.80 },
  { dir: [0, -1, 0], corners: [[1, 0, 1], [0, 0, 1], [1, 0, 0], [0, 0, 0]], shade: 0.55 },
  { dir: [0, 1, 0],  corners: [[0, 1, 1], [1, 1, 1], [0, 1, 0], [1, 1, 0]], shade: 1.00 },
  { dir: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [1, 1, 0], [0, 1, 0]], shade: 0.65 },
  { dir: [0, 0, 1],  corners: [[0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], shade: 0.65 },
];
const AO_LEVELS = [0.5, 0.66, 0.82, 1.0];
function occl(x, y, z) { const t = get(x, y, z); return t !== B.AIR && t !== B.WATER ? 1 : 0; }

function tileUV(ti, u, v) {
  const tx = ti % ATLAS_TILES, ty = Math.floor(ti / ATLAS_TILES);
  const e = 0.02 / ATLAS_PX;
  const u0 = tx / ATLAS_TILES + e, u1 = (tx + 1) / ATLAS_TILES - e;
  const v1 = 1 - ty / ATLAS_TILES - e, v0 = 1 - (ty + 1) / ATLAS_TILES + e;
  return [u0 + (u1 - u0) * u, v0 + (v1 - v0) * v];
}

