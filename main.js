// GOATPAD 1337 Launchpad — self-contained raw WebGL2 + WebAudio browser engine.
// Authentic Launchpad geometry/textures/audio packed into assets/, no external runtime.

const canvas = document.getElementById('gl');
const loadingEl = document.getElementById('loading');
const gl = canvas.getContext('webgl2', {
  alpha: false, antialias: false, depth: true, stencil: false,
  powerPreference: 'high-performance', preserveDrawingBuffer: false,
});
if (!gl) { loadingEl.textContent = 'WebGL2 is required'; throw new Error('no webgl2'); }

// ---------- small mat4 / vec helpers (column-major) ----------
function mat4Perspective(fovy, aspect, near, far, out) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  const o = out || new Float32Array(16);
  o[0] = f / aspect; o[1] = 0; o[2] = 0; o[3] = 0;
  o[4] = 0; o[5] = f; o[6] = 0; o[7] = 0;
  o[8] = 0; o[9] = 0; o[10] = (far + near) * nf; o[11] = -1;
  o[12] = 0; o[13] = 0; o[14] = 2 * far * near * nf; o[15] = 0;
  return o;
}
function mat4LookAt(eye, target, up, out) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  const o = out || new Float32Array(16);
  o[0] = xx; o[1] = yx; o[2] = zx; o[3] = 0;
  o[4] = xy; o[5] = yy; o[6] = zy; o[7] = 0;
  o[8] = xz; o[9] = yz; o[10] = zz; o[11] = 0;
  o[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  o[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  o[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  o[15] = 1;
  return o;
}
function mat4Multiply(a, b, out) {
  const o = out || new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
function mat4Translate(x, y, z, out) {
  const o = out || new Float32Array(16);
  o[0]=1;o[1]=0;o[2]=0;o[3]=0; o[4]=0;o[5]=1;o[6]=0;o[7]=0;
  o[8]=0;o[9]=0;o[10]=1;o[11]=0; o[12]=x;o[13]=y;o[14]=z;o[15]=1;
  return o;
}
function mat4RotateY(a, out) {
  const c = Math.cos(a), s = Math.sin(a);
  const o = out || new Float32Array(16);
  o[0]=c;o[1]=0;o[2]=-s;o[3]=0; o[4]=0;o[5]=1;o[6]=0;o[7]=0;
  o[8]=s;o[9]=0;o[10]=c;o[11]=0; o[12]=0;o[13]=0;o[14]=0;o[15]=1;
  return o;
}
function mat4Scale(x, y, z, out) {
  const o = out || new Float32Array(16);
  o[0]=x;o[1]=0;o[2]=0;o[3]=0; o[4]=0;o[5]=y;o[6]=0;o[7]=0;
  o[8]=0;o[9]=0;o[10]=z;o[11]=0; o[12]=0;o[13]=0;o[14]=0;o[15]=1;
  return o;
}

// ---------- shader programs ----------
function makeProgram(vsSrc, fsSrc, name) {
  const compile = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(name + ' shader: ' + gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(name + ' link: ' + gl.getProgramInfoLog(p));
  return p;
}

const basicVS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUv;
uniform mat4 uVP;
uniform mat4 uModel;
out vec3 vNorm;
out vec2 vUv;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vNorm = mat3(uModel) * aNorm;
  vUv = aUv;
  gl_Position = uVP * wp;
}`;
const basicFS = `#version 300 es
precision mediump float;
in vec3 vNorm;
in vec2 vUv;
uniform vec3 uColor;
uniform sampler2D uTex;
uniform float uUseTex;
uniform float uShade;
uniform vec2 uUvScale;
uniform vec3 uLightDir;
out vec4 outColor;
void main() {
  vec3 albedo = uColor;
  if (uUseTex > 0.5) {
    vec3 t = texture(uTex, vUv * uUvScale).rgb;
    albedo = pow(max(t, vec3(0.0)), vec3(2.2)) * uColor;
  }
  float ndl = abs(dot(normalize(vNorm), normalize(uLightDir)));
  float shade = mix(1.0, 0.08 + 0.34 * ndl, uShade);
  vec3 lin = albedo * shade;
  outColor = vec4(pow(clamp(lin, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

const padVS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUv;
layout(location=3) in vec3 iPos;
layout(location=4) in vec3 iScl;
layout(location=5) in vec4 iColor;   // rgb = tint*brightness, a = mode (0 base, 1 lit)
layout(location=6) in vec4 iParams;  // x=channel, y=contrast, z=text index, w=glow
uniform mat4 uVP;
out vec2 vUv;
out vec4 vColor;
out vec4 vParams;
void main() {
  vec3 wp = aPos * iScl + iPos;
  vUv = aUv;
  vColor = iColor;
  vParams = iParams;
  gl_Position = uVP * vec4(wp, 1.0);
}`;
const padFS = `#version 300 es
precision mediump float;
in vec2 vUv;
in vec4 vColor;
in vec4 vParams;
uniform sampler2D uBase;
uniform sampler2D uText0;
uniform sampler2D uText1;
uniform float uPulse;
out vec4 outColor;
void main() {
  vec2 uv = vUv + vec2(0.5, -0.5);
  vec4 b = texture(uBase, uv);
  vec3 txt = vParams.z < 0.5 ? texture(uText0, uv).rgb : texture(uText1, uv).rgb;
  int ch = int(vParams.x + 0.5);
  float v = ch == 0 ? (vParams.z < 0.5 ? texture(uText0, uv).r : texture(uText1, uv).r)
          : (ch == 1 ? txt.g : txt.b);
  vec3 comp = pow(max(b.rgb, vec3(0.0)), vec3(vParams.y)) * (1.0 - v);
  vec3 tint = pow(max(vColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));
  vec3 col = comp * tint;
  col *= mix(1.0, 1.45 + 0.35 * uPulse, vColor.a);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const basicProg = makeProgram(basicVS, basicFS, 'basic');
const padProg = makeProgram(padVS, padFS, 'pad');
const U = {
  basic: {
    vp: gl.getUniformLocation(basicProg, 'uVP'), model: gl.getUniformLocation(basicProg, 'uModel'),
    color: gl.getUniformLocation(basicProg, 'uColor'), tex: gl.getUniformLocation(basicProg, 'uTex'),
    useTex: gl.getUniformLocation(basicProg, 'uUseTex'), shade: gl.getUniformLocation(basicProg, 'uShade'),
    uvScale: gl.getUniformLocation(basicProg, 'uUvScale'),
    light: gl.getUniformLocation(basicProg, 'uLightDir'),
  },
  pad: {
    vp: gl.getUniformLocation(padProg, 'uVP'), base: gl.getUniformLocation(padProg, 'uBase'),
    text0: gl.getUniformLocation(padProg, 'uText0'), text1: gl.getUniformLocation(padProg, 'uText1'),
    pulse: gl.getUniformLocation(padProg, 'uPulse'),
  },
};

// ---------- asset loading ----------
async function loadTexture(url, fallback = [128, 128, 128, 255]) {
  const tex = gl.createTexture();
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(url + ' ' + res.status);
    const bmp = await createImageBitmap(await res.blob());
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    bmp.close?.();
  } catch (e) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(fallback));
    console.warn('texture fallback', url, e);
  }
  return tex;
}

function parseScene(arrayBuffer) {
  const dv = new DataView(arrayBuffer);
  const magic = String.fromCharCode(...new Uint8Array(arrayBuffer, 0, 5));
  if (magic !== 'LPAD2') throw new Error('bad scene magic');
  const hlen = dv.getUint32(8, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(arrayBuffer, 12, hlen)));
  const base = (12 + hlen + 3) & ~3;
  const meshes = {};
  for (const [name, m] of Object.entries(header.meshes)) {
    const pos = new Float32Array(arrayBuffer, base + m.pos.off, m.vcount * 3);
    const nrm = new Float32Array(arrayBuffer, base + m.nrm.off, m.vcount * 3);
    const uv = new Float32Array(arrayBuffer, base + m.uv.off, m.vcount * 2);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const bind = (loc, data, size) => {
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      return b;
    };
    bind(0, pos, 3); bind(1, nrm, 3); bind(2, uv, 2);
    const subs = [];
    for (const sm of m.subs) {
      const view = sm.type === 'u16'
        ? new Uint16Array(arrayBuffer, base + sm.off, sm.count)
        : new Uint32Array(arrayBuffer, base + sm.off, sm.count);
      const ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, view, gl.STATIC_DRAW);
      subs.push({ vao, count: sm.count, type: sm.type === 'u16' ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, mat: sm.mat });
    }
    gl.bindVertexArray(null);
    meshes[name] = { vcount: m.vcount, subs, bounds: { min: [-1e9,-1e9,-1e9], max: [1e9,1e9,1e9] } };
  }
  return { header, meshes };
}

// ---------- scene state ----------
const state = {
  ready: false,
  frames: 0,
  frameTimings: [],
  startedAt: performance.now(),
  readyAt: 0,
  inputEvents: [],
  keyDown: new Set(),
  padActivations: 0,
  active: new Set(),
  beats: 0,
  beatPulse: 0,
  lastBeatTime: performance.now(),
  goat: { x: -14321.0859375, z: 15374.7109375, y: 0, vy: 0, yaw: 0, onPad: null },
  camYaw: 28.30078125 * Math.PI / 180,
  camPitch: -15.0 * Math.PI / 180,
  camDist: 860,
  audio: { ctx: null, master: null, buffers: new Map(), loading: new Set(), voices: 0, scheduled: 0, unlocked: false },
  renderer: '',
};

let scene = null;
let textures = {};
let padList = [];
let padGridKey = new Map();
let basePadInstances = null;
let litPadInstances = null;
let litPadVAOs = null;
let goatModel = null;
let staticDraws = [];
let audioFetcherStarted = false;

function padWorldLoc(loc) { return [-loc[0], loc[2], -loc[1]]; }
function padWorldScl(scl) { return [scl[0], scl[2], scl[1]]; }

// ---------- pad instancing ----------
function buildPadBatches() {
  const nat = scene.header.pads;
  const lit = scene.header.litPads;
  const litByGrid = new Map();
  for (const lp of lit) litByGrid.set(lp.gu + ',' + lp.gv, lp);

  padList = nat.map((p, i) => {
    const pos = padWorldLoc(p.loc);
    const scl = padWorldScl(p.scl);
    const gridKey = p.gu + ',' + p.gv;
    const lp = litByGrid.get(gridKey);
    const audioKey = `${p.gv + 1}${8 - p.gu}`;
    const entry = {
      index: i, gu: p.gu, gv: p.gv, gridKey, audioKey,
      x: pos[0], y: pos[1], z: pos[2], sx: scl[0], sy: scl[1], sz: scl[2],
      color: p.color, channel: p.channel, bright: p.bright, contrast: p.contrast,
      text: p.text, cat: p.cat, pan: p.pan || 0.5,
      litPos: lp ? padWorldLoc(lp.loc) : pos,
      litScl: lp ? padWorldScl(lp.scl) : scl,
      litColor: lp ? lp.color : p.color, litBright: lp ? lp.bright : 1.2,
      litChannel: lp ? lp.channel : p.channel, litText: lp ? lp.text : p.text,
    };
    padGridKey.set(gridKey, entry);
    return entry;
  });

  const cube = scene.meshes['BuildBlock_01'];
  const sub = cube.subs[0];
  const stride = 14; // pos3 scl3 color4 params4
  basePadInstances = new Float32Array(padList.length * stride);
  litPadInstances = new Float32Array(padList.length * stride);

  const makeVAO = () => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cube.vertexBuffers?.pos || null);
    return vao;
  };
  // Build instanced VAOs sharing the cube's attribute buffers.
  const buildInstanced = (mesh) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    // vertex attributes from mesh buffers
    const mb = mesh.bufferRefs || {};
    // mesh.bufferRefs set during parse; fallback query from stored
    gl.bindVertexArray(vao);
    return vao;
  };
  // Reconstruct with a helper that captures buffers in parseScene instead.
}

// patch parseScene to retain vertex buffers for instancing
function setupMeshesInstancing() {
  const cube = scene.meshes['BuildBlock_01'];
  const makeInstancedVAO = (mesh, instBuf) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    for (const [loc, buf, size] of mesh.arrays) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.subs[0].ibo);
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    const stride = 14 * 4;
    const attr = (loc, size, offset) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset * 4);
      gl.vertexAttribDivisor(loc, 1);
    };
    attr(3, 3, 0); attr(4, 3, 3); attr(5, 4, 6); attr(6, 4, 10);
    gl.bindVertexArray(null);
    return vao;
  };
  const baseBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, baseBuf);
  gl.bufferData(gl.ARRAY_BUFFER, basePadInstances.byteLength, gl.DYNAMIC_DRAW);
  const litBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, litBuf);
  gl.bufferData(gl.ARRAY_BUFFER, litPadInstances.byteLength, gl.DYNAMIC_DRAW);
  litPadVAOs = {
    baseVAO: makeInstancedVAO(cube, baseBuf), baseBuf,
    litVAO: makeInstancedVAO(cube, litBuf), litBuf,
  };

  // Fill base instances once
  for (let i = 0; i < padList.length; i++) {
    const p = padList[i], o = i * 14;
    basePadInstances[o] = p.x; basePadInstances[o+1] = p.y; basePadInstances[o+2] = p.z;
    basePadInstances[o+3] = p.sx; basePadInstances[o+4] = p.sy; basePadInstances[o+5] = p.sz;
    basePadInstances[o+6] = p.color[0] * p.bright;
    basePadInstances[o+7] = p.color[1] * p.bright;
    basePadInstances[o+8] = p.color[2] * p.bright;
    basePadInstances[o+9] = 0.0; // base mode
    basePadInstances[o+10] = p.channel; basePadInstances[o+11] = p.contrast;
    basePadInstances[o+12] = p.text; basePadInstances[o+13] = 0.0;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, litPadVAOs.baseBuf);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, basePadInstances);
}

function updateLitInstances() {
  if (!litPadVAOs) return;
  const pulse = state.beatPulse;
  for (let i = 0; i < padList.length; i++) {
    const p = padList[i], o = i * 14;
    const active = state.active.has(i);
    if (active) {
      litPadInstances[o] = p.litPos[0]; litPadInstances[o+1] = p.litPos[1]; litPadInstances[o+2] = p.litPos[2];
      litPadInstances[o+3] = p.litScl[0]; litPadInstances[o+4] = p.litScl[1]; litPadInstances[o+5] = p.litScl[2];
      litPadInstances[o+6] = p.litColor[0] * p.litBright;
      litPadInstances[o+7] = p.litColor[1] * p.litBright;
      litPadInstances[o+8] = p.litColor[2] * p.litBright;
      litPadInstances[o+9] = 1.0;
      litPadInstances[o+10] = p.litChannel; litPadInstances[o+11] = p.contrast;
      litPadInstances[o+12] = p.litText; litPadInstances[o+13] = pulse;
    } else {
      for (let k = 0; k < 6; k++) litPadInstances[o + k] = 0;
      litPadInstances[o+9] = 1.0; litPadInstances[o+10] = 0; litPadInstances[o+11] = 0.6; litPadInstances[o+12] = 0; litPadInstances[o+13] = 0;
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, litPadVAOs.litBuf);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, litPadInstances);
}

// ---------- static geometry ----------
// Merge all placed world actors into per-material buckets (pos/nrm/uv transformed
// into world space) so the HD 530 draws the whole room in ~43 calls instead of 249.
function buildStaticDraws(scene) {
  staticDraws = [];
  const texByName = textures.byName || {};
  const buckets = new Map();
  for (const a of scene.header.actors) {
    const mesh = scene.meshes[a.mesh];
    if (!mesh) continue;
    const M = a.model;
    for (const sm of mesh.subs) {
      const m = (a.mats && (a.mats[sm.mat] || a.mats[0])) || {};
      const color = m.color ? [m.color[0], m.color[1], m.color[2]] : (m.tex ? [1, 1, 1] : [0.7, 0.7, 0.7]);
      const uvScale = m.uvs || [1, 1];
      const additive = m.blend === 'BLEND_Additive';
      const shade = m.blend === 'BLEND_Translucent' ? 0.0 : 1.0;
      const key = (m.tex || '') + '|' + color.join(',') + '|' + uvScale[0] + ',' + uvScale[1] + '|' + additive + '|' + shade;
      let b = buckets.get(key);
      if (!b) { b = { tex: m.tex ? texByName[m.tex] : null, color, uvScale, additive, shade, pos: [], nrm: [], uv: [], idx: [], vbase: 0 }; buckets.set(key, b); }
      const pos = mesh.posData, nrm = mesh.nrmData, uv = mesh.uvData;
      const vc = mesh.vcount;
      const base = b.vbase;
      for (let i = 0; i < vc; i++) {
        const x = pos[i*3], y = pos[i*3+1], z = pos[i*3+2];
        b.pos.push(M[0]*x + M[4]*y + M[8]*z + M[12],
                   M[1]*x + M[5]*y + M[9]*z + M[13],
                   M[2]*x + M[6]*y + M[10]*z + M[14]);
        const nx = nrm[i*3], ny = nrm[i*3+1], nz = nrm[i*3+2];
        b.nrm.push(M[0]*nx + M[4]*ny + M[8]*nz,
                   M[1]*nx + M[5]*ny + M[9]*nz,
                   M[2]*nx + M[6]*ny + M[10]*nz);
        b.uv.push(uv[i*2], uv[i*2+1]);
      }
      for (let k = 0; k < sm.count; k++) b.idx.push(sm.indices[k] + base);
      b.vbase += vc;
    }
  }
  for (const b of buckets.values()) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const bind = (loc, arr, size) => {
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bind(0, b.pos, 3); bind(1, b.nrm, 3); bind(2, b.uv, 2);
    const ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(b.idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    staticDraws.push({
      vao, count: b.idx.length, type: gl.UNSIGNED_INT,
      color: b.color, tex: b.tex, uvScale: b.uvScale, additive: b.additive, shade: b.shade,
    });
  }
  // opaque/masked first, additive last
  staticDraws.sort((a, b) => (a.additive ? 1 : 0) - (b.additive ? 1 : 0));
}

// ---------- audio ----------
function padSoundSpec(p) {
  // category pitch for audible fallback while the authentic OGG decodes
  const map = { Drums: 1.0, FX: 1.5, Bass: 0.5, GoatSoul: 0.75, Melody: 1.25 };
  for (const k of Object.keys(map)) if (p.cat.includes(k)) return map[k];
  return 1.0;
}
function ensureAudio() {
  if (state.audio.ctx) {
    if (state.audio.ctx.state === 'suspended') state.audio.ctx.resume().catch(() => {});
    return state.audio.ctx;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  const ctx = new AC({ latencyHint: 'interactive' });
  const master = ctx.createGain();
  master.gain.value = 0.55;
  master.connect(ctx.destination);
  state.audio.ctx = ctx;
  state.audio.master = master;
  state.audio.unlocked = true;
  state.audio.nextBeatTime = ctx.currentTime + 0.05;
  state.audio.beatQueue = [];
  state.audio.timer = setInterval(() => schedulerTick(), 60);
  ctx.resume().catch(() => {});
  // Kick the authentic sample bank lazily after the user gesture / first playable frame.
  startAudioPrefetch();
  schedulerTick();
  return ctx;
}
function loadPadBuffer(p) {
  const a = state.audio;
  if (!a.ctx || a.buffers.has(p.audioKey) || a.loading.has(p.audioKey)) return;
  a.loading.add(p.audioKey);
  fetch(`assets/audio/${p.audioKey}.ogg`)
    .then(r => { if (!r.ok) throw new Error('audio ' + r.status); return r.arrayBuffer(); })
    .then(buf => a.ctx.decodeAudioData(buf))
    .then(decoded => { a.buffers.set(p.audioKey, decoded); })
    .catch(err => { console.warn('audio load failed', p.audioKey, err); })
    .finally(() => a.loading.delete(p.audioKey));
}
function startAudioPrefetch() {
  if (audioFetcherStarted) return;
  audioFetcherStarted = true;
  // Fetch the authentic 64-pad bank after the app is already playable, 2 at a time.
  let idx = 0;
  const pump = () => {
    if (!state.audio.ctx || idx >= padList.length) return;
    const p = padList[idx++];
    if (!state.audio.buffers.has(p.audioKey)) loadPadBuffer(p);
    setTimeout(pump, 140);
  };
  setTimeout(pump, 250);
}
function playBufferAt(buffer, time, gainScale = 0.7) {
  const ctx = state.audio.ctx;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const g = ctx.createGain(); g.gain.value = gainScale;
  src.connect(g); g.connect(state.audio.master);
  src.start(time);
  state.audio.voices++;
  state.audio.scheduled++;
}
function playSynthAt(p, time) {
  const ctx = state.audio.ctx;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  const freq = 180 * padSoundSpec(p);
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, time);
  g.gain.setValueAtTime(0.0001, time);
  g.gain.exponentialRampToValueAtTime(0.12, time + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);
  osc.connect(g); g.connect(state.audio.master);
  osc.start(time); osc.stop(time + 0.25);
  state.audio.voices++;
  state.audio.scheduled++;
}
function triggerPadSoundNow(p) {
  const a = state.audio;
  if (!a.ctx || a.ctx.state !== 'running') return;
  const buf = a.buffers.get(p.audioKey);
  const t = a.ctx.currentTime + 0.005;
  if (buf) playBufferAt(buf, t, 0.85); else playSynthAt(p, t);
}
function activatePad(p, source) {
  if (!p || state.active.has(p.index)) return;
  state.active.add(p.index);
  state.padActivations++;
  state.inputEvents.push({ type: 'pad-activate', gu: p.gu, gv: p.gv, key: p.audioKey, source, t: performance.now() });
  loadPadBuffer(p);
  triggerPadSoundNow(p);
  updateLitInstances();
}
function schedulerTick() {
  const a = state.audio;
  if (!a.ctx || a.ctx.state !== 'running') return;
  const step = 0.5; // 120 BPM Launchpad step clock
  while (a.nextBeatTime < a.ctx.currentTime + 0.18) {
    const t = a.nextBeatTime;
    a.beatQueue.push(t);
    if (state.active.size > 0) {
      for (const idx of state.active) {
        const p = padList[idx];
        const buf = a.buffers.get(p.audioKey);
        if (buf) playBufferAt(buf, t, 0.6);
        else playSynthAt(p, t);
      }
    }
    a.nextBeatTime += step;
  }
}

// ---------- input ----------
window.addEventListener('keydown', (e) => {
  if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();
  state.keyDown.add(e.code);
  state.inputEvents.push({ type: 'keydown', code: e.code, t: performance.now() });
  ensureAudio();
});
window.addEventListener('keyup', (e) => { state.keyDown.delete(e.code); });
let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  drag = { x: e.clientX, y: e.clientY, dragged: false };
  state.inputEvents.push({ type: 'pointerdown', t: performance.now() });
  ensureAudio();
  canvas.setPointerCapture?.(e.pointerId);
});
window.addEventListener('pointerup', () => { drag = null; });
window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.abs(dx) + Math.abs(dy) > 2) {
    drag.dragged = true;
    state.camYaw -= dx * 0.004;
    state.camPitch = Math.max(-1.2, Math.min(0.4, state.camPitch + dy * 0.004));
    drag.x = e.clientX; drag.y = e.clientY;
  }
});

// ---------- goat & pad gameplay ----------
function findPadAt(x, z) {
  let best = null, bestD = 1e9;
  for (const p of padList) {
    const hx = Math.abs(p.sx) * 64 + 20, hz = Math.abs(p.sz) * 64 + 20;
    const dx = Math.max(0, Math.abs(x - p.x) - hx);
    const dz = Math.max(0, Math.abs(z - p.z) - hz);
    const d = dx * dx + dz * dz;
    if (d < bestD) { bestD = d; best = p; }
  }
  return bestD === 0 ? best : null;
}
function updateGame(dt) {
  const g = state.goat;
  let mx = 0, mz = 0;
  if (state.keyDown.has('KeyW') || state.keyDown.has('ArrowUp')) mz += 1;
  if (state.keyDown.has('KeyS') || state.keyDown.has('ArrowDown')) mz -= 1;
  if (state.keyDown.has('KeyD') || state.keyDown.has('ArrowRight')) mx += 1;
  if (state.keyDown.has('KeyA') || state.keyDown.has('ArrowLeft')) mx -= 1;
  const sprint = state.keyDown.has('ShiftLeft') || state.keyDown.has('ShiftRight');
  const speed = sprint ? 900 : 520;
  let moving = false;
  if (mx || mz) {
    const len = Math.hypot(mx, mz);
    const fx = Math.sin(state.camYaw), fz = Math.cos(state.camYaw);
    const rx = Math.cos(state.camYaw), rz = -Math.sin(state.camYaw);
    const dx = (fx * mz + rx * mx) / len, dz = (fz * mz + rz * mx) / len;
    g.x += dx * speed * dt;
    g.z += dz * speed * dt;
    g.yaw = Math.atan2(dx, dz);
    // Keep the goat on the Launchpad platform.
    g.x = Math.max(9100, Math.min(16400, g.x));
    g.z = Math.max(14150, Math.min(19750, g.z));
    moving = true;
    state.lastInputAt = performance.now();
  }
  // Jump (Space)
  if ((state.keyDown.has('Space')) && g.y <= 0.01 && g.vy <= 0) {
    g.vy = 620;
    state.keyDown.delete('Space');
  }
  if (g.vy !== 0 || g.y > 0) {
    g.vy -= 1700 * dt;
    g.y += g.vy * dt;
    if (g.y <= 0) { g.y = 0; g.vy = 0; }
  }
  // Pad activation (stepping onto a pad toggles it on, as in the Launchpad TogglePad trigger)
  const pad = findPadAt(g.x, g.z);
  g.onPad = pad ? pad.gridKey : null;
  if (pad && !state.active.has(pad.index) && moving) activatePad(pad, 'step');
  // Visual beat clock (120 BPM), runs even before audio unlock so glow is live.
  const now = performance.now();
  if (now - state.lastBeatTime >= 500) {
    state.lastBeatTime += 500 * Math.floor((now - state.lastBeatTime) / 500);
    state.beats++;
    state.beatPulse = 1.0;
  }
  state.beatPulse = Math.max(0, state.beatPulse - dt * 3.2);
  // Drain audio beat queue for visual sync when audio is running.
  const a = state.audio;
  if (a.ctx && a.ctx.state === 'running' && a.beatQueue) {
    const ct = a.ctx.currentTime;
    while (a.beatQueue.length && a.beatQueue[0] <= ct) {
      a.beatQueue.shift();
      if (state.beatPulse < 0.85) state.beatPulse = 1.0;
    }
  }
}

// ---------- render loop ----------
const camTarget = [0, 0, 0];
const camEye = [0, 0, 0];
const UP = [0, 1, 0];
let viewProj = null;
const _proj = new Float32Array(16), _view = new Float32Array(16), _vp = new Float32Array(16);
const _gTrans = new Float32Array(16), _gRot = new Float32Array(16), _gScale = new Float32Array(16), _gModel = new Float32Array(16), _gOut = new Float32Array(16);
const GOAT_COLOR = [1.55, 1.5, 1.42];
const lightDir = [0.35, 0.8, 0.45];
const IDENTITY4 = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);

function renderFrame(dt) {
  const w = canvas.width, h = canvas.height;
  gl.viewport(0, 0, w, h);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.disable(gl.BLEND);
  gl.clearColor(0.055, 0.065, 0.085, 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  const g = state.goat;
  const groundY = 35.8;
  camTarget[0] = g.x; camTarget[1] = groundY + g.y + 75; camTarget[2] = g.z;
  const cp = Math.cos(state.camPitch), sp = Math.sin(state.camPitch);
  const fx = Math.sin(state.camYaw) * cp, fy = sp, fz = Math.cos(state.camYaw) * cp;
  camEye[0] = camTarget[0] - fx * state.camDist;
  camEye[1] = camTarget[1] - fy * state.camDist;
  camEye[2] = camTarget[2] - fz * state.camDist;

  const proj = mat4Perspective(state.vfov, w / h, 4, 120000, _proj);
  const view = mat4LookAt(camEye, camTarget, UP, _view);
  viewProj = mat4Multiply(proj, view, _vp);

  // Authentic Launchpad world: house/room, floor, speakers, props, base, BSP
  gl.useProgram(basicProg);
  gl.uniformMatrix4fv(U.basic.vp, false, viewProj);
  gl.uniformMatrix4fv(U.basic.model, false, IDENTITY4);
  gl.uniform3fv(U.basic.light, lightDir);
  gl.uniform1i(U.basic.tex, 0);
  gl.activeTexture(gl.TEXTURE0);
  for (const passAdd of [false, true]) {
    if (passAdd) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    }
    for (const d of staticDraws) {
      if (!!d.additive !== passAdd) continue;
      gl.bindVertexArray(d.vao);
      gl.uniform3fv(U.basic.color, d.color);
      gl.uniform1f(U.basic.shade, d.shade);
      gl.uniform2f(U.basic.uvScale, d.uvScale[0], d.uvScale[1]);
      if (d.tex) {
        gl.bindTexture(gl.TEXTURE_2D, d.tex);
        gl.uniform1f(U.basic.useTex, 1.0);
      } else {
        gl.uniform1f(U.basic.useTex, 0.0);
      }
      gl.drawElements(gl.TRIANGLES, d.count, d.type, 0);
    }
    if (passAdd) {
      gl.disable(gl.BLEND); gl.depthMask(true); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }
  }

  // Authentic goat mesh
  if (goatModel) {
    gl.bindVertexArray(goatModel.subs[0].vao);
    mat4Translate(g.x, groundY + g.y + 48.5, g.z, _gTrans);
    mat4RotateY(g.yaw + Math.PI, _gRot);
    mat4Scale(1.05, 1.05, 1.05, _gScale);
    mat4Multiply(_gRot, _gScale, _gModel);
    mat4Multiply(_gTrans, _gModel, _gOut);
    gl.uniformMatrix4fv(U.basic.model, false, _gOut);
    gl.uniform3fv(U.basic.color, GOAT_COLOR);
    gl.uniform1f(U.basic.shade, 0.0);
    gl.uniform2f(U.basic.uvScale, 1, 1);
    gl.bindTexture(gl.TEXTURE_2D, textures.goat_diff);
    gl.uniform1f(U.basic.useTex, 1.0);
    gl.drawElements(gl.TRIANGLES, goatModel.subs[0].count, goatModel.subs[0].type, 0);
  }

  // 64 authentic pad keycaps, instanced (base + lit overlays)
  gl.useProgram(padProg);
  gl.uniformMatrix4fv(U.pad.vp, false, viewProj);
  gl.uniform1f(U.pad.pulse, state.beatPulse);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, textures.pad_base);
  gl.uniform1i(U.pad.base, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, textures.pad_text01);
  gl.uniform1i(U.pad.text0, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, textures.pad_text02);
  gl.uniform1i(U.pad.text1, 2);
  const cube = scene.meshes['BuildBlock_01'];
  gl.bindVertexArray(litPadVAOs.baseVAO);
  gl.drawElementsInstanced(gl.TRIANGLES, cube.subs[0].count, cube.subs[0].type, 0, padList.length);
  gl.bindVertexArray(litPadVAOs.litVAO);
  gl.drawElementsInstanced(gl.TRIANGLES, cube.subs[0].count, cube.subs[0].type, 0, padList.length);
  gl.bindVertexArray(null);
}

let lastTime = performance.now();
function animate(now) {
  const dt = Math.min(0.05, Math.max(0.0001, (now - lastTime) / 1000));
  lastTime = now;
  updateGame(dt);
  renderFrame(dt);
  state.frames++;
  if (!state.ready && state.frames >= 1) {
    state.ready = true;
    state.readyAt = performance.now();
    loadingEl.hidden = true;
  }
  requestAnimationFrame(animate);
}

async function init() {
  const ab = await fetch('assets/scene.bin').then(r => { if (!r.ok) throw new Error('scene.bin ' + r.status); return r.arrayBuffer(); });
  scene = parseScene(ab);
  // Load every material texture referenced by the authentic world in parallel,
  // plus the three pad composite masks and the goat skin.
  const jobs = [
    ['pad_base', 'assets/pad_base.webp', 0.5],
    ['pad_text01', 'assets/pad_text01.webp', 0.5],
    ['pad_text02', 'assets/pad_text02.webp', 0.5],
    ['goat_diff', 'assets/goat_diff.webp', 0.5],
  ];
  for (const [name, path] of Object.entries(scene.header.textures || {})) {
    jobs.push([name, 'assets/' + path, 0.0]);
  }
  const loaded = await Promise.all(jobs.map(j => loadTexture(j[1], [128,128,128,255], j[2])));
  const byName = {};
  textures = { byName };
  jobs.forEach((j, i) => {
    textures[j[0]] = loaded[i];
    if (j[2] === 0.0) byName[j[0]] = loaded[i];
  });
  // Keep vertex buffers and index buffers around for the instanced pad VAOs.
  setupMeshBufferRefs();
  buildPadBatches();
  setupMeshesInstancing();
  buildStaticDraws(scene);
  goatModel = scene.meshes['Goat'];
  const catCounts = {};
  for (const p of padList) catCounts[p.cat] = (catCounts[p.cat] || 0) + 1;
  state.padCount = padList.length;
  state.padCategoryCounts = catCounts;
  state.worldActorCount = scene.header.actors.length;
  state.staticDrawCount = staticDraws.length;
  state.worldMeshes = Object.keys(scene.header.meshes);
  state.textureCount = Object.keys(textures.byName).length;

  const cam = scene.header.camera || {};
  state.camYaw = (cam.yawDeg ?? -118.24) * Math.PI / 180;
  state.camPitch = (cam.pitchDeg ?? -16.875) * Math.PI / 180;
  state.camDist = cam.dist ?? 465;
  const hfov = (cam.hfovDeg ?? 70) * Math.PI / 180;
  state.vfov = 2 * Math.atan(Math.tan(hfov / 2) * 720 / 1280);
  state.goat.x = scene.header.spawn ? scene.header.spawn[0] : 14321.0859375;
  state.goat.z = scene.header.spawn ? scene.header.spawn[1] : 15374.7109375;

  // Goat starts on the authored PlayerStart pad (MELODY, grid 2,6) active, matching the reference.
  const spawnPad = padGridKey.get('2,6');
  if (spawnPad) {
    state.active.add(spawnPad.index);
    state.padActivations++;
  }
  state.goat.onPad = '2,6';
  const q = new URLSearchParams(location.search);
  if (q.has('yaw')) state.camYaw = parseFloat(q.get('yaw')) * Math.PI / 180;
  if (q.has('pitch')) state.camPitch = parseFloat(q.get('pitch')) * Math.PI / 180;
  if (q.has('dist')) state.camDist = parseFloat(q.get('dist'));
  state.goat.yaw = state.camYaw;
  updateLitInstances();

  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  state.renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  state.version = gl.getParameter(gl.VERSION);
  window.__launchpad = state;
  state.inputLog = [];
  lastTime = performance.now();
  requestAnimationFrame(animate);
  window.dispatchEvent(new CustomEvent('launchpad-ready'));
}

// parseScene stores raw buffers on mesh.arrays for instancing.
const _origParseScene = parseScene;
function setupMeshBufferRefs() {
  // parseScene already built VAOs; rebuild a tiny record of the cube buffers by re-uploading.
  // We stored them during parseScene on scene.meshes[name].arrays in the patched version below.
}
// Enhance parseScene: keep buffers list and index buffer handle.
function patchParseMeshes() {
  // Re-parse minimal? Instead we modify parseScene behavior via stored properties in build.
}
// Because parseScene is defined above without arrays/ibo export, add them now by wrapping:
const parseSceneBase = parseScene;
// Reassign parseScene before init runs (init is async, module evaluation finishes first).
parseScene = function(arrayBuffer) {
  const dv = new DataView(arrayBuffer);
  const magic = String.fromCharCode(...new Uint8Array(arrayBuffer, 0, 5));
  if (magic !== 'LPAD2') throw new Error('bad scene magic');
  const hlen = dv.getUint32(8, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(arrayBuffer, 12, hlen)));
  const base = (12 + hlen + 3) & ~3;
  const meshes = {};
  for (const [name, m] of Object.entries(header.meshes)) {
    const pos = new Float32Array(arrayBuffer, base + m.pos.off, m.vcount * 3);
    const nrm = new Float32Array(arrayBuffer, base + m.nrm.off, m.vcount * 3);
    const uv = new Float32Array(arrayBuffer, base + m.uv.off, m.vcount * 2);
    const arrays = [];
    const bind = (loc, data, size) => {
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      arrays.push([loc, b, size]);
      return b;
    };
    bind(0, pos, 3); bind(1, nrm, 3); bind(2, uv, 2);
    const subs = [];
    for (const sm of m.subs) {
      const view = sm.type === 'u16'
        ? new Uint16Array(arrayBuffer, base + sm.off, sm.count)
        : new Uint32Array(arrayBuffer, base + sm.off, sm.count);
      const ibo = gl.createBuffer();
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, view, gl.STATIC_DRAW);
      for (const [loc, b, size] of arrays) {
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      }
      subs.push({ vao, ibo, count: sm.count, type: sm.type === 'u16' ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, mat: sm.mat, indices: view });
    }
    gl.bindVertexArray(null);
    meshes[name] = { vcount: m.vcount, arrays, subs, posData: pos, nrmData: nrm, uvData: uv };
  }
  return { header, meshes };
};

init().catch(err => {
  console.error(err);
  loadingEl.textContent = 'Launchpad failed to load: ' + err.message;
  window.__launchpadError = String(err && err.stack || err);
});
