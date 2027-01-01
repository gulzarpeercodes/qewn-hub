'use strict';
/* Voxelcraft part 2: chunk meshing, clouds, player, input, main loop. Loads after engine.js. */

const chunkMeshes = new Map();
const NCX = SIZE / CHUNK, NCZ = SIZE / CHUNK;

function buildChunk(cx, cz) {
  const key = cx + ',' + cz;
  const old = chunkMeshes.get(key);
  if (old) {
    for (const m of [old.solid, old.water]) {
      if (m) { scene.remove(m); m.geometry.dispose(); }
    }
  }
  const buf = { pos: [], uv: [], col: [], idx: [] };
  const wbuf = { pos: [], uv: [], col: [], idx: [] };
  const x0 = cx * CHUNK, z0 = cz * CHUNK;

  for (let x = x0; x < x0 + CHUNK; x++) {
    for (let z = z0; z < z0 + CHUNK; z++) {
      for (let y = 0; y < HEIGHT; y++) {
        const t = get(x, y, z);
        if (t === B.AIR) continue;
        const def = BLOCKS[t];
        const isWater = t === B.WATER;
        for (let f = 0; f < 6; f++) {
          const face = FACES[f];
          const nx = x + face.dir[0], ny = y + face.dir[1], nz = z + face.dir[2];
          const nt = get(nx, ny, nz);
          if (isWater) {
            if (nt !== B.AIR) continue; // water surface only against air
          } else {
            if (nt !== B.AIR && nt !== B.WATER) continue;
          }
          const out = isWater ? wbuf : buf;
          const base = out.pos.length / 3;
          const ti = def.tiles[f];
          const nAxis = face.dir[0] !== 0 ? 0 : face.dir[1] !== 0 ? 1 : 2;
          const t1 = (nAxis + 1) % 3, t2 = (nAxis + 2) % 3;
          const aos = [];
          for (let c = 0; c < 4; c++) {
            const corner = face.corners[c];
            out.pos.push(x + corner[0], y + corner[1], z + corner[2]);
            let u, v;
            if (nAxis === 1) { u = corner[0]; v = corner[2]; }
            else if (nAxis === 0) { u = corner[2]; v = corner[1]; }
            else { u = corner[0]; v = corner[1]; }
            const uv = tileUV(ti, u, v);
            out.uv.push(uv[0], uv[1]);
            let light = face.shade;
            if (!isWater) {
              const s1 = corner[t1] ? 1 : -1, s2 = corner[t2] ? 1 : -1;
              const p = [nx, ny, nz];
              const q1 = p.slice(); q1[t1] += s1;
              const q2 = p.slice(); q2[t2] += s2;
              const qc = p.slice(); qc[t1] += s1; qc[t2] += s2;
              const o1 = occl(q1[0], q1[1], q1[2]), o2 = occl(q2[0], q2[1], q2[2]);
              const oc = occl(qc[0], qc[1], qc[2]);
              const ao = (o1 && o2) ? 0 : 3 - (o1 + o2 + oc);
              aos.push(ao);
              light *= AO_LEVELS[ao];
            }
            out.col.push(light, light, light);
          }
          if (!isWater && aos[0] + aos[3] > aos[1] + aos[2]) {
            out.idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
          } else {
            out.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
          }
        }
      }
    }
  }

  function makeMesh(b, mat) {
    if (b.idx.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    g.setIndex(b.idx);
    const mesh = new THREE.Mesh(g, mat);
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    return mesh;
  }
  chunkMeshes.set(key, { solid: makeMesh(buf, solidMat), water: makeMesh(wbuf, waterMat) });
}

function rebuildAt(x, z) {
  const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
  const set = new Set([cx + ',' + cz]);
  if (x % CHUNK === 0 && cx > 0) set.add((cx - 1) + ',' + cz);
  if (x % CHUNK === CHUNK - 1 && cx < NCX - 1) set.add((cx + 1) + ',' + cz);
  if (z % CHUNK === 0 && cz > 0) set.add(cx + ',' + (cz - 1));
  if (z % CHUNK === CHUNK - 1 && cz < NCZ - 1) set.add(cx + ',' + (cz + 1));
  for (const k of set) { const [a, b] = k.split(',').map(Number); buildChunk(a, b); }
}

function setBlock(x, y, z, t) {
  setRaw(x, y, z, t);
  edits[widx(x, y, z)] = t;
  saveEdits();
  rebuildAt(x, z);
}

// ---------- Clouds ----------
const clouds = [];
{
  const rnd = mulberry32(42);
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
  for (let i = 0; i < 14; i++) {
    const w = 8 + rnd() * 14, d = 5 + rnd() * 9;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1.2, d), cloudMat);
    m.position.set(rnd() * (SIZE + 80) - 40, HEIGHT + 4 + rnd() * 5, rnd() * (SIZE + 80) - 40);
    scene.add(m);
    clouds.push(m);
  }
}

// ---------- Player ----------
const player = {
  pos: new THREE.Vector3(SIZE / 2 + 0.5, HEIGHT - 5, SIZE / 2 + 0.5),
  vel: new THREE.Vector3(),
  yaw: Math.PI * 0.25, pitch: -0.1,
  onGround: false, fly: false,
};
const P_HALF = 0.3, P_HEIGHT = 1.8, EYE = 1.62;

function spawn() {
  for (let r = 0; r < 30; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = SIZE / 2 + dx, z = SIZE / 2 + dz;
        if (x < 2 || x >= SIZE - 2 || z < 2 || z >= SIZE - 2) continue;
        const h = heightMap[z * SIZE + x];
        if (h > SEA + 1 && !solid(x, h + 1, z) && !solid(x, h + 2, z)) {
          player.pos.set(x + 0.5, h + 1.01, z + 0.5);
          return;
        }
      }
    }
  }
}

function collideAxis(axis) {
  const p = player.pos;
  const x0 = Math.floor(p.x - P_HALF), x1 = Math.floor(p.x + P_HALF);
  const y0 = Math.floor(p.y), y1 = Math.floor(p.y + P_HEIGHT);
  const z0 = Math.floor(p.z - P_HALF), z1 = Math.floor(p.z + P_HALF);
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        if (!solid(x, y, z)) continue;
        const e = 1e-4;
        if (axis === 'x') { p.x = player.vel.x > 0 ? x - P_HALF - e : x + 1 + P_HALF + e; player.vel.x = 0; }
        else if (axis === 'z') { p.z = player.vel.z > 0 ? z - P_HALF - e : z + 1 + P_HALF + e; player.vel.z = 0; }
        else {
          if (player.vel.y > 0) p.y = y - P_HEIGHT - e;
          else { p.y = y + 1 + e; player.onGround = true; }
          player.vel.y = 0;
        }
        return;
      }
    }
  }
}

const keys = {};
function inWater() {
  return get(Math.floor(player.pos.x), Math.floor(player.pos.y + 0.4), Math.floor(player.pos.z)) === B.WATER;
}

function physics(dt) {
  const water = inWater();
  const sprint = keys['ControlLeft'] || keys['ControlRight'];
  const speed = player.fly ? 11 : water ? 3.2 : sprint ? 7 : 4.5;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
  let wx = 0, wz = 0;
  if (keys['KeyW']) { wx += fx; wz += fz; }
  if (keys['KeyS']) { wx -= fx; wz -= fz; }
  if (keys['KeyD']) { wx += rx; wz += rz; }
  if (keys['KeyA']) { wx -= rx; wz -= rz; }
  const len = Math.hypot(wx, wz);
  if (len > 0) { wx /= len; wz /= len; }
  player.vel.x = wx * speed;
  player.vel.z = wz * speed;

  const wasGround = player.onGround;
  if (player.fly) {
    player.vel.y = (keys['Space'] ? speed : 0) + (keys['ShiftLeft'] || keys['ShiftRight'] ? -speed : 0);
  } else {
    player.vel.y -= (water ? 7 : 25) * dt;
    player.vel.y = Math.max(player.vel.y, water ? -4 : -38);
    if (water && keys['Space']) player.vel.y = 4;
    else if (wasGround && keys['Space']) player.vel.y = 8.6;
  }

  const maxDisp = Math.max(Math.abs(player.vel.x), Math.abs(player.vel.y), Math.abs(player.vel.z)) * dt;
  const steps = Math.max(1, Math.ceil(maxDisp / 0.4));
  const sdt = dt / steps;
  player.onGround = false;
  for (let i = 0; i < steps; i++) {
    player.pos.x += player.vel.x * sdt; collideAxis('x');
    player.pos.z += player.vel.z * sdt; collideAxis('z');
    player.pos.y += player.vel.y * sdt; collideAxis('y');
  }
  if (player.pos.y < -10) spawn(); // safety net
}

// ---------- Raycast (voxel DDA) ----------
function raycast(maxDist) {
  const o = camera.position;
  const d = new THREE.Vector3();
  camera.getWorldDirection(d);
  let x = Math.floor(o.x), y = Math.floor(o.y), z = Math.floor(o.z);
  const stepX = Math.sign(d.x), stepY = Math.sign(d.y), stepZ = Math.sign(d.z);
  const tdx = Math.abs(1 / d.x), tdy = Math.abs(1 / d.y), tdz = Math.abs(1 / d.z);
  let tmx = d.x !== 0 ? (stepX > 0 ? (x + 1 - o.x) : (o.x - x)) * tdx : Infinity;
  let tmy = d.y !== 0 ? (stepY > 0 ? (y + 1 - o.y) : (o.y - y)) * tdy : Infinity;
  let tmz = d.z !== 0 ? (stepZ > 0 ? (z + 1 - o.z) : (o.z - z)) * tdz : Infinity;
  let face = [0, 0, 0], t = 0;
  for (let i = 0; i < 256; i++) {
    const bt = get(x, y, z);
    if (bt !== B.AIR && bt !== B.WATER) return { x, y, z, face, type: bt };
    if (tmx < tmy && tmx < tmz) { x += stepX; t = tmx; tmx += tdx; face = [-stepX, 0, 0]; }
    else if (tmy < tmz) { y += stepY; t = tmy; tmy += tdy; face = [0, -stepY, 0]; }
    else { z += stepZ; t = tmz; tmz += tdz; face = [0, 0, -stepZ]; }
    if (t > maxDist) return null;
  }
  return null;
}

// ---------- Block highlight ----------
const highlight = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
  new THREE.LineBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.7 })
);
highlight.visible = false;
scene.add(highlight);

// ---------- HUD ----------
const overlay = document.getElementById('overlay');
const infoEl = document.getElementById('info');
const underwaterEl = document.getElementById('underwater');
const hotbarEl = document.getElementById('hotbar');
let selected = 0;
const slotEls = [];

function buildHotbar() {
  HOTBAR.forEach((t, i) => {
    const slot = document.createElement('div');
    slot.className = 'slot';
    const icon = document.createElement('canvas');
    icon.width = icon.height = 32;
    const ctx = icon.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const ti = BLOCKS[t].icon;
    ctx.drawImage(atlasCanvas, (ti % ATLAS_TILES) * TILE, Math.floor(ti / ATLAS_TILES) * TILE, TILE, TILE, 0, 0, 32, 32);
    const num = document.createElement('span');
    num.textContent = i + 1;
    slot.appendChild(icon);
    slot.appendChild(num);
    slot.addEventListener('mousedown', (e) => { e.stopPropagation(); selectSlot(i); });
    hotbarEl.appendChild(slot);
    slotEls.push(slot);
  });
  selectSlot(0);
}
function selectSlot(i) {
  selected = (i + HOTBAR.length) % HOTBAR.length;
  slotEls.forEach((el, j) => el.classList.toggle('selected', j === selected));
}

// ---------- Input ----------
let locked = false;
const canvas = renderer.domElement;

overlay.addEventListener('click', (e) => {
  if (e.target.id === 'reset') return;
  canvas.requestPointerLock();
});
document.getElementById('reset').addEventListener('click', (e) => {
  e.stopPropagation();
  localStorage.removeItem(SAVE_KEY);
  location.reload();
});
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  overlay.style.display = locked ? 'none' : 'flex';
});
document.addEventListener('mousemove', (e) => {
  if (!locked) return;
  player.yaw -= e.movementX * 0.0024;
  player.pitch -= e.movementY * 0.0024;
  player.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, player.pitch));
});
document.addEventListener('mousedown', (e) => {
  if (!locked) return;
  const hit = raycast(6);
  if (!hit) return;
  if (e.button === 0) {
    if (!BLOCKS[hit.type].unbreakable) setBlock(hit.x, hit.y, hit.z, B.AIR);
  } else if (e.button === 1) {
    e.preventDefault();
    const i = HOTBAR.indexOf(hit.type);
    if (i >= 0) selectSlot(i);
  } else if (e.button === 2) {
    const px = hit.x + hit.face[0], py = hit.y + hit.face[1], pz = hit.z + hit.face[2];
    if (px < 0 || px >= SIZE || pz < 0 || pz >= SIZE || py < 1 || py >= HEIGHT) return;
    const cur = get(px, py, pz);
    if (cur !== B.AIR && cur !== B.WATER) return;
    const p = player.pos;
    const overlaps = px + 1 > p.x - P_HALF && px < p.x + P_HALF &&
      pz + 1 > p.z - P_HALF && pz < p.z + P_HALF &&
      py + 1 > p.y && py < p.y + P_HEIGHT;
    if (overlaps) return;
    setBlock(px, py, pz, HOTBAR[selected]);
  }
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('wheel', (e) => {
  if (!locked) return;
  selectSlot(selected + (e.deltaY > 0 ? 1 : -1));
});
document.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (!locked) return;
  if (e.code === 'Space') e.preventDefault();
  if (e.code.startsWith('Digit')) {
    const n = +e.code.slice(5);
    if (n >= 1 && n <= HOTBAR.length) selectSlot(n - 1);
  }
  if (e.code === 'KeyF') { player.fly = !player.fly; player.vel.y = 0; }
});
document.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------- Boot ----------
generate();
loadEdits();
spawn();
for (let cx = 0; cx < NCX; cx++) for (let cz = 0; cz < NCZ; cz++) buildChunk(cx, cz);
buildHotbar();

// ---------- Main loop ----------
let last = performance.now(), fpsAcc = 0, fpsN = 0, infoTimer = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  if (locked) physics(dt);

  camera.position.set(player.pos.x, player.pos.y + EYE, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0);

  const hit = locked ? raycast(6) : null;
  if (hit) { highlight.visible = true; highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5); }
  else highlight.visible = false;

  const eyeWater = get(Math.floor(camera.position.x), Math.floor(camera.position.y), Math.floor(camera.position.z)) === B.WATER;
  underwaterEl.style.display = eyeWater ? 'block' : 'none';

  for (const c of clouds) {
    c.position.x += dt * 1.2;
    if (c.position.x > SIZE + 60) c.position.x = -60;
  }

  fpsAcc += dt; fpsN++; infoTimer += dt;
  if (infoTimer > 0.25) {
    const fps = Math.round(fpsN / fpsAcc);
    fpsAcc = 0; fpsN = 0; infoTimer = 0;
    const p = player.pos;
    infoEl.textContent = 'XYZ ' + p.x.toFixed(1) + ' / ' + p.y.toFixed(1) + ' / ' + p.z.toFixed(1) +
      '  ·  ' + fps + ' fps  ·  ' + BLOCKS[HOTBAR[selected]].name + (player.fly ? '  ·  FLYING' : '');
  }

  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
