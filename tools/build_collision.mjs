// Build pure rendered-model triangle collision directly from assets/scene.bin
// so every solid object in the room (monitor, desk, chair, keyboard, speakers,
// cable, sofa, shelves, walls, floor) collides 1:1 with its visible 3D model.
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(import.meta.dirname, '..');
const raw = fs.readFileSync(path.join(ROOT, 'assets/scene.bin'));
const hlen = raw.readUInt32LE(8);
const header = JSON.parse(raw.subarray(12, 12 + hlen).toString());
const base = (12 + hlen + 3) & ~3;

const meshData = {};
for (const [name, m] of Object.entries(header.meshes)) {
  const pos = new Float32Array(new Float32Array(raw.buffer, raw.byteOffset + base + m.pos.off, m.vcount * 3));
  const subs = [];
  for (const sm of m.subs) {
    const idx = sm.type === 'u16'
      ? new Uint16Array(new Uint16Array(raw.buffer, raw.byteOffset + base + sm.off, sm.count))
      : new Uint32Array(new Uint32Array(raw.buffer, raw.byteOffset + base + sm.off, sm.count));
    subs.push(idx);
  }
  meshData[name] = { pos, subs };
}

// Skip non-solid sky/foliage/characters/instanced pad caps (BuildBlock_01 pad
// caps are handled directly by main.js) and dynamic physics props (so
// kicking a dynamic prop doesn't leave an invisible static ghost behind).
const SKIP_MESH = new Set([
  'SM_SkySphere', 'Space_Cube_01', 'BuildBlock_01',
  'Goat', 'CasualMan_01_Skeletal',
  'Grass_02', 'Bush_01', 'Bush_01__LOD1', 'Bush_02',
  'beech_01_beech_a', 'beech_03', 'papers',
]);
const dynamicExports = new Set();

const xf = (m, v) => [
  m[0]*v[0] + m[4]*v[1] + m[8]*v[2] + m[12],
  m[1]*v[0] + m[5]*v[1] + m[9]*v[2] + m[13],
  m[2]*v[0] + m[6]*v[1] + m[10]*v[2] + m[14],
];

const boxes = [];
const groundTris = [];
const TRI_STATS = {};
let actorCount = 0;

for (const a of header.actors) {
  const name = a.mesh;
  if (SKIP_MESH.has(name)) continue;
  if (name === 'Thermos_02' && a.model[12] < 18000) continue;
  if (a.sourceExport !== undefined && dynamicExports.has(a.sourceExport)) continue;
  const md = meshData[name];
  if (!md) continue;
  let added = 0;
  for (const idx of md.subs) {
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const ia = idx[i]*3, ib = idx[i+1]*3, ic = idx[i+2]*3;
      const va = xf(a.model, [md.pos[ia], md.pos[ia+1], md.pos[ia+2]]);
      const vb = xf(a.model, [md.pos[ib], md.pos[ib+1], md.pos[ib+2]]);
      const vc = xf(a.model, [md.pos[ic], md.pos[ic+1], md.pos[ic+2]]);
      const ux=vb[0]-va[0], uy=vb[1]-va[1], uz=vb[2]-va[2];
      const vx=vc[0]-va[0], vy=vc[1]-va[1], vz=vc[2]-va[2];
      const nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx;
      if (nx*nx + ny*ny + nz*nz < 1e-8) continue;
      groundTris.push([va[0],va[1],va[2], vb[0],vb[1],vb[2], vc[0],vc[1],vc[2]]);
      added++;
    }
  }
  if (added > 0) {
    actorCount++;
    TRI_STATS[name] = (TRI_STATS[name] || 0) + added;
  }
}

// Binary: uint32 triCount, uint32 boxCount; then tris 9*f32; boxes 10*f32;
// Trailing uint32 hullCount, uint32 hullTriCount.
const tb = Buffer.alloc(groundTris.length * 36);
groundTris.forEach((t, i) => t.forEach((v, k) => tb.writeFloatLE(v, i*36 + k*4)));
const bb = Buffer.alloc(boxes.length * 40);
const tail = Buffer.alloc(8);
tail.writeUInt32LE(actorCount, 0);
tail.writeUInt32LE(groundTris.length, 4);
const total = Buffer.concat([Buffer.alloc(8), tb, bb, tail]);
total.writeUInt32LE(groundTris.length, 0);
total.writeUInt32LE(boxes.length, 4);
fs.writeFileSync(path.join(ROOT, 'assets/collision.bin'), total);
console.log('Pure model-triangle collision.bin:', {
  tris: groundTris.length, actors: actorCount, bytes: total.length,
  keyMeshes: Object.fromEntries(Object.entries(TRI_STATS).filter(([k]) =>
    /Monitor|Desk|chair|Keyboard|Speaker|GoatPad|World_BSP|Sofa|Armchair|Lamp|Table/i.test(k)
  )),
});
