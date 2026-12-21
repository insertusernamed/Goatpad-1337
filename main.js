// GOATPAD 1337 Launchpad — self-contained raw WebGL2 + WebAudio browser engine.
// Authentic Launchpad geometry/textures/audio packed into assets/, no external runtime.

const canvas = document.getElementById('gl');
const loadingEl = document.getElementById('loading');
const gl = canvas.getContext('webgl2', {
  alpha: false, antialias: false, depth: true, stencil: false,
  powerPreference: 'high-performance', preserveDrawingBuffer: false,
});
if (!gl) { loadingEl.textContent = 'WebGL2 is required'; throw new Error('no webgl2'); }
// Lightweight startup/hitch diagnostics: phase marks, >50 ms presented-frame
// gaps, longtask entries (where supported), and slow audio decodes. Bounded
// ring buffers; zero allocation on normal frames. Dump with ?diag=1 or
// window.__hitchDump(). Used to diagnose Firefox/Mac stalls without a profiler.
const HITCH = window.__hitchLog = { t0: performance.now(), marks: [], gaps: [], longtasks: [], decodes: [], uploads: [], longtaskObserver: false };
function hitchMark(name, extra) {
  if (HITCH.marks.length >= 400) return;
  const e = { t: +(performance.now() - HITCH.t0).toFixed(1), name };
  if (extra) Object.assign(e, extra);
  HITCH.marks.push(e);
}
function hitchLastMark() {
  return HITCH.marks.length ? HITCH.marks[HITCH.marks.length - 1].name : 'boot';
}
// Early boot watchdog: capture presented-frame gaps before animate() exists
// (scene fetch/parse/shader/texture uploads all happen before the first app
// frame), so a load-phase stall on a slower Mac is attributed instead of
// disappearing between module eval and state.ready. Stops at first playable frame.
(function earlyHitchWatch() {
  let prev = 0;
  const watch = (t) => {
    if (prev) {
      const dt = t - prev;
      if (dt > 50 && HITCH.gaps.length < 200) {
        HITCH.gaps.push({ t: +(performance.now() - HITCH.t0).toFixed(1), dt: +dt.toFixed(1), phase: 'boot', frames: 0, lastMark: hitchLastMark() });
      }
    }
    prev = t;
    if (!(window.__launchpad && window.__launchpad.ready)) requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
})();
try {
  const po = new PerformanceObserver(list => {
    for (const e of list.getEntries()) {
      if (HITCH.longtasks.length < 200) HITCH.longtasks.push({ t: +(e.startTime - HITCH.t0).toFixed(1), dur: +e.duration.toFixed(1), name: e.name });
    }
  });
  po.observe({ entryTypes: ['longtask'] });
  HITCH.longtaskObserver = true;
} catch (e) {}
window.__hitchDump = () => JSON.stringify({
  t0: HITCH.t0, marks: HITCH.marks, gaps: HITCH.gaps, longtasks: HITCH.longtasks,
  decodes: HITCH.decodes,
  slowUploads: HITCH.uploads.slice().sort((a, b) => (b.uploadMs + b.decodeMs) - (a.uploadMs + a.decodeMs)).slice(0, 12),
  loadTimings: state.loadTimings, readyAt: state.readyAt,
  longtaskObserver: HITCH.longtaskObserver,
  renderer: state.renderer || null,
  audioCache: { resident: state.audio.buffers.size, cap: AUDIO_CACHE_MAX, prefetchMax: AUDIO_PREFETCH_MAX, evictions: state.audio.cacheEvictions || 0, blobsCached: state.audio.blobs ? state.audio.blobs.size : 0, blobBytes: state.audio.blobBytes || 0, blobHits: state.audio.blobHits || 0, blobFetches: state.audio.blobFetches ? state.audio.blobFetches.size : 0, decodeActive: state.audio.decodeActive || 0, decodeQueue: state.audio.decodeQueue ? state.audio.decodeQueue.length : 0, decodeStats: state.audio.decodeStats || null },
});
const anisoExt = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
const maxAniso = anisoExt ? Math.min(16, gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 0;

// Offscreen 32-bit floating-point depth target for reversed-Z rendering. The
// default WebGL2 framebuffer has a 24-bit fixed-point depth buffer whose far
// precision degrades as z^2/near, producing distance-dependent z-fighting on
// distant shelf/pot/room surfaces at this map's ~100k-460k unit coordinates.
// Reversed-Z (near=1, far=0) in float32 gives ~1/z precision at every distance
// while keeping hardware early-Z (unlike gl_FragDepth logging).
let sceneFbo = null, sceneFboColor = null, sceneFboDepth = null, sceneFboW = 0, sceneFboH = 0, sceneFboOk = false;
function ensureSceneFbo(w, h) {
  if (!sceneFbo) {
    sceneFbo = gl.createFramebuffer();
    sceneFboColor = gl.createRenderbuffer();
    sceneFboDepth = gl.createRenderbuffer();
    sceneFboW = 0; sceneFboH = 0; sceneFboOk = false;
  }
  if (sceneFboW === w && sceneFboH === h) return sceneFboOk;
  sceneFboW = w; sceneFboH = h;
  gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
  gl.bindRenderbuffer(gl.RENDERBUFFER, sceneFboColor);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, sceneFboColor);
  gl.bindRenderbuffer(gl.RENDERBUFFER, sceneFboDepth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, w, h);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, sceneFboDepth);
  sceneFboOk = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  return sceneFboOk;
}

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
  let ux = up[0], uy = up[1], uz = up[2];
  let xx = uy * zz - uz * zy, xy = uz * zx - ux * zz, xz = ux * zy - uy * zx;
  let xl = Math.hypot(xx, xy, xz);
  if (xl < 1e-5) {
    // Degenerate look vector parallel to up: fall back to an orthogonal reference axis.
    ux = Math.abs(zz) < 0.9 ? 0 : 1; uy = 0; uz = Math.abs(zz) < 0.9 ? 1 : 0;
    xx = uy * zz - uz * zy; xy = uz * zx - ux * zz; xz = ux * zy - uy * zx;
    xl = Math.hypot(xx, xy, xz) || 1;
  }
  xx /= xl; xy /= xl; xz /= xl;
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
function mat4RotateX(a, out) {
  const c = Math.cos(a), s = Math.sin(a);
  const o = out || new Float32Array(16);
  o[0]=1;o[1]=0;o[2]=0;o[3]=0; o[4]=0;o[5]=c;o[6]=s;o[7]=0;
  o[8]=0;o[9]=-s;o[10]=c;o[11]=0; o[12]=0;o[13]=0;o[14]=0;o[15]=1;
  return o;
}
function mat4RotateZ(a, out) {
  const c = Math.cos(a), s = Math.sin(a);
  const o = out || new Float32Array(16);
  o[0]=c;o[1]=s;o[2]=0;o[3]=0; o[4]=-s;o[5]=c;o[6]=0;o[7]=0;
  o[8]=0;o[9]=0;o[10]=1;o[11]=0; o[12]=0;o[13]=0;o[14]=0;o[15]=1;
  return o;
}
function mat4FromTQ(px, py, pz, q, out) {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const xx = x*x, yy = y*y, zz = z*z, xy = x*y, xz = x*z, yz = y*z, wx = w*x, wy = w*y, wz = w*z;
  const o = out || new Float32Array(16);
  o[0]=1-2*(yy+zz); o[1]=2*(xy+wz); o[2]=2*(xz-wy); o[3]=0;
  o[4]=2*(xy-wz); o[5]=1-2*(xx+zz); o[6]=2*(yz+wx); o[7]=0;
  o[8]=2*(xz+wy); o[9]=2*(yz-wx); o[10]=1-2*(xx+yy); o[11]=0;
  o[12]=px; o[13]=py; o[14]=pz; o[15]=1;
  return o;
}
function mat4InvOrtho(m, out) {
  const o = out || new Float32Array(16);
  o[0]=m[0]; o[1]=m[4]; o[2]=m[8]; o[3]=0;
  o[4]=m[1]; o[5]=m[5]; o[6]=m[9]; o[7]=0;
  o[8]=m[2]; o[9]=m[6]; o[10]=m[10]; o[11]=0;
  o[12]=-(o[0]*m[12] + o[4]*m[13] + o[8]*m[14]);
  o[13]=-(o[1]*m[12] + o[5]*m[13] + o[9]*m[14]);
  o[14]=-(o[2]*m[12] + o[6]*m[13] + o[10]*m[14]);
  o[15]=1;
  return o;
}

// ---------- shader programs ----------
// Compile/link all programs without synchronously blocking on completion.
// With KHR_parallel_shader_compile the driver compiles on its own threads while
// init fetches/parses assets and decodes textures; finishPrograms() awaits
// COMPLETION_STATUS_KHR before uniforms are queried or the first frame draws.
const _parCompileExt = gl.getExtension('KHR_parallel_shader_compile');
const _pendingPrograms = [];
function makeProgram(vsSrc, fsSrc, name) {
  const compile = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    return s;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  const p = gl.createProgram();
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  if (!_parCompileExt) {
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) throw new Error(name + ' shader: ' + gl.getShaderInfoLog(vs));
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) throw new Error(name + ' shader: ' + gl.getShaderInfoLog(fs));
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(name + ' link: ' + gl.getProgramInfoLog(p));
    try { gl.deleteShader(vs); gl.deleteShader(fs); } catch (e) {}
  } else {
    _pendingPrograms.push({ p, vs, fs, name });
  }
  return p;
}
async function finishPrograms() {
  for (const { p, vs, fs, name } of _pendingPrograms) {
    if (_parCompileExt) {
      while (!gl.getProgramParameter(p, _parCompileExt.COMPLETION_STATUS_KHR)) {
        await new Promise(r => setTimeout(r, 1));
      }
      if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) throw new Error(name + ' shader: ' + gl.getShaderInfoLog(vs));
      if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) throw new Error(name + ' shader: ' + gl.getShaderInfoLog(fs));
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(name + ' link: ' + gl.getProgramInfoLog(p));
      try { gl.deleteShader(vs); gl.deleteShader(fs); } catch (e) {}
    }
  }
  _pendingPrograms.length = 0;
}

const basicVS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUv;
layout(location=3) in vec2 aLmUv;
layout(location=4) in vec3 aLmS0;
layout(location=5) in vec3 aLmS1;
layout(location=6) in vec4 aTan;
layout(location=7) in vec4 aCell;
layout(location=8) in vec2 aShadowUv;
layout(location=9) in vec4 aShadowCell;
uniform mat4 uVP;
uniform mat4 uModel;
uniform vec3 uCamPos;
out vec3 vNorm;
out vec2 vUv;
out vec3 vWorldPos;
out vec2 vLmUv;
out vec3 vLmS0;
out vec3 vLmS1;
out vec3 vTangent;
out vec3 vBitangent;
out vec4 vCell;
out vec2 vShadowUv;
out vec4 vShadowCell;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNorm = mat3(uModel) * aNorm;
  // UE3/scene UVs are bottom-left origin while ImageBitmap uploads are flipped; flip V once here
  // for all basic-shader geometry (static world, GoatPad_dif, props, goat) to match the real game.
  vUv = vec2(aUv.x, 1.0 - aUv.y);
  vLmUv = aLmUv;
  vLmS0 = aLmS0;
  vLmS1 = aLmS1;
  vCell = aCell;
  vShadowUv = aShadowUv;
  vShadowCell = aShadowCell;
  vec3 wN = normalize(vNorm);
  vec3 wT = mat3(uModel) * aTan.xyz;
  wT = dot(wT, wT) > 1e-8 ? normalize(wT) : vec3(0.0);
  vTangent = wT;
  vBitangent = cross(wN, wT) * aTan.w;
  // Camera-relative clip-space transform: subtract the eye before applying the
  // rotation-only view/projection, avoiding fp32 cancellation at large world coords.
  gl_Position = uVP * vec4(wp.xyz - uCamPos, 1.0);
}`;
const basicFS = `#version 300 es
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
in vec3 vNorm;
in vec2 vUv;
in vec3 vWorldPos;
in vec2 vLmUv;
in vec3 vLmS0;
in vec3 vLmS1;
in vec3 vTangent;
in vec3 vBitangent;
in vec4 vCell;
in vec2 vShadowUv;
in vec4 vShadowCell;
uniform vec3 uColor;
uniform sampler2D uTex;
uniform sampler2D uLmAvg;
uniform sampler2D uLmDir;
uniform sampler2D uLmShadow;
uniform float uHasShadow;
uniform vec2 uShadowTexel;
uniform float uUseTex;
uniform float uShade;
uniform float uAlphaTest;
uniform vec3 uSpecColor;
uniform float uSpecPow;
uniform vec2 uUvScale;
uniform vec2 uLmTexel;
uniform vec3 uLightDir;
uniform vec3 uCamPos;
uniform float uOpacity;
uniform vec3 uCamFwd;
uniform vec3 uFogScale;
uniform vec3 uFogExt;
uniform vec3 uFogStart;
uniform vec3 uFogMinH;
uniform vec3 uFogMaxH;
uniform vec3 uFogCol0;
uniform vec3 uFogCol1;
uniform vec3 uFogCol2;
uniform float uFogCount;
uniform float uCamY;
vec3 applyHeightFog(vec3 src, vec3 worldVec, float viewZ) {
  vec3 accum = vec3(0.0);
  float trans = 1.0;
  for (int i = 0; i < 3; i++) {
    if (float(i) >= uFogCount) break;
    float sc = i == 0 ? uFogScale.x : (i == 1 ? uFogScale.y : uFogScale.z);
    float ex = i == 0 ? uFogExt.x : (i == 1 ? uFogExt.y : uFogExt.z);
    float st = i == 0 ? uFogStart.x : (i == 1 ? uFogStart.y : uFogStart.z);
    float mn = i == 0 ? uFogMinH.x : (i == 1 ? uFogMinH.y : uFogMinH.z);
    float mx = i == 0 ? uFogMaxH.x : (i == 1 ? uFogMaxH.y : uFogMaxH.z);
    vec3 fc = i == 0 ? uFogCol0 : (i == 1 ? uFogCol1 : uFogCol2);
    float rayY = abs(worldVec.y) <= 0.001 ? 0.001 : worldVec.y;
    float minPct = (mn - uCamY) / rayY;
    float maxPct = (mx - uCamY) / rayY;
    float slab = abs(clamp(maxPct, 0.0, 1.0) - clamp(minPct, 0.0, 1.0));
    float layerDist = max(0.0, viewZ - st) * slab;
    float scat = layerDist < ex ? exp2(sc * layerDist) : 0.0;
    trans *= scat;
    accum *= scat;
    accum += (scat - 1.0) * fc;
  }
  return accum + src * trans;
}

uniform sampler2D uReflTex;
uniform float uReflMode;
uniform vec3 uReflScale;
uniform vec3 uEmissive;
uniform float uAuthSun;
uniform float uVlm;
uniform vec3 uSunRadiance;
uniform vec3 uEnvDir;
uniform vec3 uEnvRadiance;
uniform vec3 uEnvUpper;
uniform vec3 uEnvLower;
uniform sampler2D uNormalTex;
uniform sampler2D uDetailTex;
uniform float uUseNormal;
uniform float uUseDetail;
uniform vec2 uNormalScale;
uniform vec2 uDetailScale;
out vec4 outColor;
vec3 sampleGlassRefl(vec3 R) {
  // Cubemap faces are authored in UE3 space (+X,-X,+Y,-Y,+Z,-Z); convert the
  // app-space reflection vector back via UE->app = (-x, z, -y).
  R = vec3(-R.x, -R.z, R.y);
  vec3 a = abs(R);
  float ma; vec2 sc; float face;
  if (a.x >= a.y && a.x >= a.z) {
    ma = a.x;
    if (R.x > 0.0) { face = 0.0; sc = vec2(-R.z, -R.y); } else { face = 1.0; sc = vec2(R.z, -R.y); }
  } else if (a.y >= a.z) {
    ma = a.y;
    if (R.y > 0.0) { face = 2.0; sc = vec2(R.x, R.z); } else { face = 3.0; sc = vec2(R.x, -R.z); }
  } else {
    ma = a.z;
    if (R.z > 0.0) { face = 4.0; sc = vec2(R.x, -R.y); } else { face = 5.0; sc = vec2(-R.x, -R.y); }
  }
  vec2 uv = 0.5 + 0.5 * sc / ma;
  float col = mod(face, 3.0);
  float row = floor(face / 3.0);
  vec2 auv = vec2((col + uv.x) / 3.0, (row + uv.y) / 2.0);
  return texture(uReflTex, auv).rgb;
}
void main() {
  vec3 albedo = uColor;
  if (uUseTex > 0.5) {
    vec4 t4 = texture(uTex, vUv * uUvScale);
    if (uAlphaTest > 0.5 && t4.a < 0.30) discard;
    vec3 t = t4.rgb;
    albedo = pow(max(t, vec3(0.0)), vec3(2.2)) * uColor;
  }
  vec3 N = normalize(vNorm);
  if (uUseNormal > 0.5 && dot(vTangent, vTangent) > 0.5) {
    vec3 nm = texture(uNormalTex, vUv * uNormalScale).xyz * 2.0 - 1.0;
    // UDK/UE3 tangent-space normal maps use D3D (green-down) convention.
    nm.y = -nm.y;
    vec3 Nt = normalize(vTangent);
    vec3 Bt = normalize(vBitangent);
    N = normalize(Nt * nm.x + Bt * nm.y + N * nm.z);
  }
  if (uUseDetail > 0.5) {
    albedo *= pow(max(texture(uDetailTex, vUv * uDetailScale).rgb, vec3(0.0)), vec3(2.2));
  }
  vec3 L = normalize(uLightDir);
  float ndl = abs(dot(N, L));
  float shade = mix(1.0, 0.13 + 0.39 * ndl, uShade);
  // Authentic baked UE3 lightmap path (NormalizedAverageColor * directional max
  // component; no-normal-map diffuse transfer = 1/3 as in the UE3 base pass).
  float hasLm = step(1e-5, dot(vLmS0, vec3(1.0)));
  // Lightmap atlases pack 173 authored cells (many 16-32 px) with 1 px gutters in
  // one 2048x4096 texture. Mipmapping averaged across cells/gutters into black
  // blocks that popped/flickered with camera motion; atlases are loaded without
  // mips and every fragment samples strictly inside its own authored cell
  // (half-texel inset) so bilinear taps never bleed into neighboring cells.
  vec2 lmMin = vCell.xy + uLmTexel * 0.5;
  vec2 lmMax = vCell.zw - uLmTexel * 0.5;
  vec2 lmUv = (lmMax.x > lmMin.x && lmMax.y > lmMin.y) ? clamp(vLmUv, lmMin, lmMax) : vLmUv;
  vec3 lmAvg = texture(uLmAvg, lmUv).rgb * vLmS0;
  vec3 lmDir = texture(uLmDir, lmUv).rgb * vLmS1;
  // UE3 baked-light exposure calibrated to the authentic reference frame.
  vec3 lmIrr = lmAvg * dot(lmDir, vec3(1.0 / 3.0)) * 0.75;
  vec3 lin;
  if (hasLm > 0.5) {
    float sunMask = 1.0;
    if (uVlm > 0.5) {
      // Authentic UE3 FLightMap1D vertex lightmap (A coeff * dot(B, 1/3 transfer)).
      vec3 vlmIrr = vLmS0 * dot(vLmS1, vec3(1.0 / 3.0));
      lin = albedo * vlmIrr;
      sunMask = vCell.x; // authored vertexShadowMap factor (1 when absent)
    } else {
      lin = albedo * lmIrr;
      if (uHasShadow > 0.5) {
        // Authentic UE3 ShadowMapTexture2D distance-field transition distance:
        // shadowFactor = (transitionDistance - 0.5 + penumbra/2) / penumbra,
        // mask = pow(clamp(shadowFactor,0,1), distanceFieldShadowExponent).
        vec2 shMin = vShadowCell.xy + uShadowTexel * 0.5;
        vec2 shMax = vShadowCell.zw - uShadowTexel * 0.5;
        vec2 shUv = (shMax.x > shMin.x && shMax.y > shMin.y) ? clamp(vShadowUv, shMin, shMax) : vShadowUv;
        float transD = texture(uLmShadow, shUv).r;
        float penumbra = 0.06666667;
        float sf = (transD + (-0.5 + penumbra * 0.5)) / penumbra;
        sunMask = pow(clamp(sf, 0.0, 1.0), 2.0);
      }
    }
    // Dominant directional sun (lighting.json): dynamic direct diffuse masked by
    // the authored static shadow binding; uSunRadiance is zero when irrelevantLights
    // carries the sun GUID.
    vec3 sunL2 = normalize(uLightDir);
    lin += albedo * uSunRadiance * max(dot(N, sunL2), 0.0) * sunMask;
  } else if (uShade > 0.5 && uAuthSun > 0.5) {
    // Authentic UE3 base pass for non-lightmapped actors: cooked per-actor
    // dynamic light environment (light-environments.json) + dominant sun.
    vec3 sunL = normalize(uLightDir);
    float sunNdl = max(dot(N, sunL), 0.0);
    float upW = clamp(0.5 + 0.5 * N.y, 0.0, 1.0);
    float dnW = 1.0 - upW;
    vec3 amb = uEnvUpper * (upW * upW) + uEnvLower * (dnW * dnW);
    vec3 dir = vec3(0.0);
    if (dot(uEnvRadiance, vec3(1.0)) > 0.0) {
      dir = uEnvRadiance * max(dot(N, normalize(uEnvDir)), 0.0);
    }
    vec3 lit = uSunRadiance * sunNdl + dir + amb;
    lin = albedo * lit;
  } else {
    lin = albedo * shade;
  }
  lin += uEmissive;
  // Authentic UE3 baked directional-lightmap specular (ue3LightmapSpecular):
  // tangent-space reflection dotted against the three lightmap basis directions.
  if (uShade > 0.5 && hasLm > 0.5 && uVlm < 0.5 && dot(uSpecColor, vec3(1.0)) > 0.0 && dot(vTangent, vTangent) > 0.5) {
    vec3 Vv = normalize(uCamPos - vWorldPos);
    vec3 Tt = normalize(vTangent);
    vec3 Bt = normalize(vBitangent);
    vec3 Nn = normalize(vNorm);
    vec3 tView = vec3(dot(Vv, Tt), dot(Vv, Bt), dot(Vv, Nn));
    vec3 refl = reflect(-tView, vec3(0.0, 0.0, 1.0));
    vec3 r3 = vec3(
      dot(refl, vec3(0.0, 0.816496580927726, 0.577350269189626)),
      dot(refl, vec3(-0.707106781186548, -0.408248290463863, 0.577350269189626)),
      dot(refl, vec3(0.707106781186548, -0.408248290463863, 0.577350269189626)));
    vec3 transfer = pow(clamp(r3, 0.0, 1.0), vec3(uSpecPow + 1.0));
    // ue3-lightmap.js consumes the authored gamma-space lightmap texels directly.
    vec3 rawAvg = pow(max(lmAvg / max(vLmS0, vec3(1e-4)), vec3(0.0)), vec3(1.0 / 2.2)) * vLmS0;
    vec3 rawDir = pow(max(lmDir / max(vLmS1, vec3(1e-4)), vec3(0.0)), vec3(1.0 / 2.2)) * vLmS1;
    // UE3 baked highlight is normalized by the tone-mapped exposure; 0.42 matches the
    // reference Launchpad foreground sheen vs the dark Desk_01 matte response.
    lin += uSpecColor * rawAvg * dot(rawDir, transfer) * 0.42;
  }
  if (uReflMode > 0.5 && uOpacity < 0.999) {
    // Authentic UE3 BLEND_Translucent glass material graph (traced
    // Window_Level_02_Mat_02: glass-base/glass-sun.frag.glsl + json):
    //  - reflectionCube sampled along the surface reflection vector and
    //    multiplied by the authored reflectionScale in gamma space (emissive
    //    reflectionMode; not linearized/re-encoded).
    //  - fresnel = ((1 - N.L)/2)^2 * 0.2 with two light passes: ambient up
    //    tint (PConstFloat[1] of base pass) and dominant sun radiance
    //    (PConstFloat[1] of additive sun pass). The additive sun pass uses
    //    SRC_ALPHA (0.25) / ONE, which is identical to adding its colour into
    //    this single SRC_ALPHA/ONE_MINUS_SRC_ALPHA output before blending.
    //  - height fog is applied to the glass colour itself, after reflection.
    vec3 Nn = normalize(vNorm);
    vec3 Vr = normalize(uCamPos - vWorldPos);
    vec3 Rr = reflect(-Vr, Nn);
    vec3 refl = sampleGlassRefl(Rr) * uReflScale * 2.0;
    float fUp = (1.0 - clamp(Nn.y, -1.0, 1.0)) * 0.5;
    float fSun = (1.0 - clamp(dot(Nn, normalize(uLightDir)), -1.0, 1.0)) * 0.5;
    vec3 fres = (fUp * fUp) * 0.2 * vec3(0.08506919, 0.07248607, 0.1315874)
              + (fSun * fSun) * 0.2 * vec3(3.5, 2.657548, 1.961747);
    vec3 gcol = clamp(refl + fres, 0.0, 1.0);
    if (uFogCount > 0.5) {
      vec3 gwv = vWorldPos - uCamPos;
      float gviewZ = dot(gwv, uCamFwd);
      if (gviewZ > 4000.0) gcol = applyHeightFog(gcol, gwv, gviewZ);
    }
    outColor = vec4(gcol, uOpacity);
    return;
  }
  if (uReflMode > 0.5) {
    vec3 Vr = normalize(uCamPos - vWorldPos);
    vec3 Rr = reflect(-Vr, normalize(vNorm));
    vec3 refl = pow(max(sampleGlassRefl(Rr), vec3(0.0)), vec3(2.2));
    lin += refl * uReflScale;
  }
  if (uFogCount > 0.5) {
    vec3 wv = vWorldPos - uCamPos;
    float viewZ = dot(wv, uCamFwd);
    // Authored fog densities are 2e-6..5e-6 in the interior slabs; below
    // 4000 units the optical depth is <0.005 (native interior delta ~5e-6 avg).
    // Skipping the 3-layer loop for near interior surfaces avoids fill-rate cost
    // on HD 530/400 while exterior/window rays still get full UE3 height fog.
    if (viewZ > 4000.0) lin = applyHeightFog(lin, wv, viewZ);
  }
  outColor = vec4(pow(clamp(lin, 0.0, 1.0), vec3(1.0 / 2.2)), uOpacity);
}`;

const padVS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUv;
layout(location=3) in vec3 iPos;
layout(location=4) in vec3 iScl;
layout(location=5) in vec4 iColor;   // rgb = tint*brightness, a = mode (0 base, 1 lit)
layout(location=6) in vec4 iParams;  // x=channel, y=contrast, z=text index, w=glow
uniform mat4 uVP;
uniform vec3 uCamPos;
out vec2 vUv;
out vec4 vColor;
out vec4 vParams;
void main() {
  vec3 wp = aPos * iScl + iPos;
  vUv = aUv;
  vColor = iColor;
  vParams = iParams;
  gl_Position = uVP * vec4(wp - uCamPos, 1.0);
}`;
const padFS = `#version 300 es
precision highp float;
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
  // Exact cooked Buttons_*_Mat graph (old browser compositor + captured Linux
  // final gamma 2.0): srgb->linear base ^ contrast * (1 - linear text mask),
  // multiplied by linear HDR Color*Brightness in the diffuse+emissive graph.
  float mask = pow(clamp(v, 0.0, 1.0), 2.2);
  vec3 baseLin = pow(max(b.rgb, vec3(0.0)), vec3(2.2));
  vec3 compLin = pow(max(baseLin, vec3(0.0)), vec3(vParams.y)) * (1.0 - mask);
  vec3 tintLin = max(vColor.rgb, vec3(0.0));
  vec3 colLin = compLin * tintLin * 2.0 * mix(1.0, 1.36, vColor.a);
  outColor = vec4(sqrt(clamp(colLin, 0.0, 1.0)), 1.0);
}`;

const dancerVS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUv;
layout(location=3) in vec4 aSkinIdx;
layout(location=4) in vec4 aSkinW;
uniform mat4 uVP;
uniform mat4 uModel;
uniform vec3 uCamPos;
uniform mat4 uBones[43];
out vec2 vUv;
out vec3 vNorm;
void main() {
  mat4 S = uBones[int(aSkinIdx.x + 0.5)] * aSkinW.x
         + uBones[int(aSkinIdx.y + 0.5)] * aSkinW.y
         + uBones[int(aSkinIdx.z + 0.5)] * aSkinW.z
         + uBones[int(aSkinIdx.w + 0.5)] * aSkinW.w;
  vec4 lp = S * vec4(aPos, 1.0);
  vec4 wp = uModel * lp;
  vNorm = mat3(uModel) * mat3(S) * aNorm;
  vUv = vec2(aUv.x, 1.0 - aUv.y);
  gl_Position = uVP * vec4(wp.xyz - uCamPos, 1.0);
}`;
const dancerFS = `#version 300 es
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
in vec2 vUv;
in vec3 vNorm;
uniform sampler2D uTex;
uniform vec3 uLightDir;
out vec4 outColor;
void main() {
  vec3 t = pow(max(texture(uTex, vUv).rgb, vec3(0.0)), vec3(2.2));
  float ndl = 0.45 + 0.55 * abs(dot(normalize(vNorm), normalize(uLightDir)));
  outColor = vec4(pow(clamp(t * ndl * 1.15, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

// Authentic playable goat: GPU-skinned UE3 goat rig (34 bones, Idle/Run/Sprint).
const goatVS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUv;
layout(location=3) in vec4 aSkinIdx;
layout(location=4) in vec4 aSkinW;
uniform mat4 uVP;
uniform mat4 uModel;
uniform vec3 uCamPos;
uniform mat4 uBones[34];
out vec2 vUv;
out vec3 vNorm;
void main() {
  mat4 S = uBones[int(aSkinIdx.x + 0.5)] * aSkinW.x
         + uBones[int(aSkinIdx.y + 0.5)] * aSkinW.y
         + uBones[int(aSkinIdx.z + 0.5)] * aSkinW.z
         + uBones[int(aSkinIdx.w + 0.5)] * aSkinW.w;
  vec4 lp = S * vec4(aPos, 1.0);
  vec4 wp = uModel * lp;
  vNorm = mat3(uModel) * mat3(S) * aNorm;
  vUv = vec2(aUv.x, 1.0 - aUv.y);
  gl_Position = uVP * vec4(wp.xyz - uCamPos, 1.0);
}`;
const goatFS = `#version 300 es
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
in vec2 vUv;
in vec3 vNorm;
uniform sampler2D uTex;
uniform vec3 uColor;
out vec4 outColor;
void main() {
  vec3 t = pow(max(texture(uTex, vUv).rgb, vec3(0.0)), vec3(2.2));
  vec3 lin = t * uColor;
  outColor = vec4(pow(clamp(lin, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;


// Authentic M_Procedural_Sky_Afternoon / SpaceBG_Mat sky-dome shader (raw
// WebGL2 port of the cooked UE3 sky material graph + old renderer reference).
const skyVS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec4 aTan;
layout(location=3) in vec2 aUv0;
layout(location=4) in vec2 aUv1;
layout(location=5) in vec2 aUv2;
uniform mat4 uVP;
uniform mat4 uModel;
uniform vec3 uCamPos;
uniform float uDepthSign;
out vec3 vSkyDir;
out vec3 vWorldPos;
out vec3 vNormalWorld;
out vec3 vTangentWorld;
out vec3 vBitangentWorld;
out vec2 vUv0;
out vec2 vUv2;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vec3 center = uModel[3].xyz;
  vWorldPos = wp.xyz;
  vSkyDir = normalize(wp.xyz - center);
  vNormalWorld = normalize(mat3(uModel) * aNorm);
  vTangentWorld = normalize(mat3(uModel) * aTan.xyz);
  vBitangentWorld = normalize(mat3(uModel) * (cross(aNorm, aTan.xyz) * aTan.w));
  vUv0 = aUv0;
  vUv2 = aUv2;
  vec4 clip = uVP * vec4(wp.xyz - uCamPos, 1.0);
  // Sky pass runs after opaque world with depth test LEQUAL at far depth, so it
  // shades only truly visible sky pixels (interior walls occlude it) and the
  // enclosing 409600-unit dome is never far-plane clipped.
  gl_Position = vec4(clip.xy, clip.w * 0.999999 * uDepthSign, clip.w);
}`;
const skyFS = `#version 300 es
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
in vec3 vSkyDir;
in vec3 vWorldPos;
in vec3 vNormalWorld;
in vec3 vTangentWorld;
in vec3 vBitangentWorld;
in vec2 vUv0;
in vec2 vUv2;
uniform sampler2D uCloudMask;
uniform sampler2D uCloudNormal;
uniform sampler2D uStars;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uSpeed;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform float uCloudBrightness;
uniform float uCloudDarkness;
uniform float uCloudOpacity;
uniform float uRimBrightness;
uniform float uSkyBrightness;
uniform float uStarTiling;
uniform vec3 uRimColor;
uniform float uRimColorAlpha;
uniform vec3 uStarColor;
uniform float uStarColorAlpha;
uniform vec3 uSunColor;
uniform float uSunColorAlpha;
uniform vec3 uSunDir;
uniform vec3 uSunRadiance;
uniform float uStarsEnabled;
uniform float uLargeSun;
uniform float uOutputGamma;
uniform vec3 uCamFwd;
uniform vec3 uFogScale;
uniform vec3 uFogExt;
uniform vec3 uFogStart;
uniform vec3 uFogMinH;
uniform vec3 uFogMaxH;
uniform vec3 uFogCol0;
uniform vec3 uFogCol1;
uniform vec3 uFogCol2;
uniform float uFogCount;
uniform float uCamY;
vec3 applyHeightFog(vec3 src, vec3 worldVec, float viewZ) {
  vec3 accum = vec3(0.0);
  float trans = 1.0;
  for (int i = 0; i < 3; i++) {
    if (float(i) >= uFogCount) break;
    float sc = i == 0 ? uFogScale.x : (i == 1 ? uFogScale.y : uFogScale.z);
    float ex = i == 0 ? uFogExt.x : (i == 1 ? uFogExt.y : uFogExt.z);
    float st = i == 0 ? uFogStart.x : (i == 1 ? uFogStart.y : uFogStart.z);
    float mn = i == 0 ? uFogMinH.x : (i == 1 ? uFogMinH.y : uFogMinH.z);
    float mx = i == 0 ? uFogMaxH.x : (i == 1 ? uFogMaxH.y : uFogMaxH.z);
    vec3 fc = i == 0 ? uFogCol0 : (i == 1 ? uFogCol1 : uFogCol2);
    float rayY = abs(worldVec.y) <= 0.001 ? 0.001 : worldVec.y;
    float minPct = (mn - uCamY) / rayY;
    float maxPct = (mx - uCamY) / rayY;
    float slab = abs(clamp(maxPct, 0.0, 1.0) - clamp(minPct, 0.0, 1.0));
    float layerDist = max(0.0, viewZ - st) * slab;
    float scat = layerDist < ex ? exp2(sc * layerDist) : 0.0;
    trans *= scat;
    accum *= scat;
    accum += (scat - 1.0) * fc;
  }
  return accum + src * trans;
}

out vec4 outColor;
vec3 srgbDecode(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }
void main() {
  float slowTime = uTime * uSpeed * 4.0;
  vec2 cloudUv0 = vUv0 + vec2(0.001 * slowTime, 0.0);
  vec2 cloudUv1 = vec2(-vUv0.x, vUv0.y) + vec2(-0.002 * slowTime, 0.0);
  vec2 cloudUv2 = vec2(-vUv0.x, vUv0.y) + vec2(-0.020 * uTime * uSpeed, 0.0);
  float mask0 = srgbDecode(texture(uCloudMask, cloudUv0).rgb).r;
  float mask1 = srgbDecode(texture(uCloudMask, cloudUv1).rgb).r;
  float mask2 = srgbDecode(texture(uCloudMask, cloudUv2).rgb).r;
  float maskSum = mask0 + 0.5 * mask1;
  float cloud = clamp(mix(maskSum * 0.5, maskSum, mask2), 0.0, 1.0) * uCloudOpacity;
  vec3 normal0 = texture(uCloudNormal, cloudUv0).rgb * 2.0 - 1.0;
  vec3 normal1 = texture(uCloudNormal, cloudUv1).rgb * 2.0 - 1.0;
  vec3 blendedNormal = mix(normal1, normal0, mask0);
  mat3 tangentToWorld = mat3(normalize(vTangentWorld), normalize(vBitangentWorld), normalize(vNormalWorld));
  vec3 cloudN = tangentToWorld * blendedNormal;
  vec3 rimN = normalize(tangentToWorld * normalize(normal0 + normal1));
  float biasedLight = dot(cloudN, uSunDir) * 0.5 + 0.5;
  float cloudShade = mix(uCloudDarkness, uCloudBrightness, biasedLight * biasedLight);
  float cylG = clamp(1.0 - vUv0.y, 0.0, 1.0);
  float horizonAlpha = 1.0 - pow(1.0 - cylG * cylG, 2.0);
  vec3 baseSky = mix(uZenith, uHorizon, horizonAlpha);
  if (uStarsEnabled > 0.5) {
    vec2 starUv = vUv2 * uStarTiling;
    vec3 starBase = srgbDecode(texture(uStars, starUv).rgb);
    vec3 starPan = srgbDecode(texture(uStars, starUv + vec2(0.02, -0.02) * uTime).rgb);
    baseSky += starBase * (vec3(1.0) + 5.0 * starPan) * uStarColor * uStarColorAlpha;
  }
  vec3 cameraVector = normalize(uCamPos - vWorldPos);
  float cameraFresnel = clamp(1.0 - dot(rimN, cameraVector), 0.0, 1.0);
  float sunFacing = clamp(dot(-cameraVector, uSunDir), 0.0, 1.0);
  float rim = cameraFresnel * uRimBrightness * pow(sunFacing, 10.0) * cloud;
  float sunRadius = uLargeSun > 0.5 ? 0.002 : 0.001;
  float sunDisc = clamp(1.0 - abs(sunFacing - 1.0) / sunRadius, 0.0, 1.0);
  vec3 customLighting = vec3(cloudShade) * cloud;
  customLighting += rim * uRimColor * uRimColorAlpha;
  customLighting += sunDisc * uSunColor * uSunColorAlpha * (1.0 - cloud);
  vec3 color = baseSky * (1.0 - cloud) + customLighting * uSunRadiance;
  color *= uSkyBrightness;
  if (uFogCount > 0.5) {
    vec3 wv = vWorldPos - uCamPos;
    color = applyHeightFog(color, wv, dot(wv, uCamFwd));
  }
  color = pow(clamp(color, 0.0, 1.0), vec3(uOutputGamma));
  outColor = vec4(color, 1.0);
}`;

// Visual style: 'classic' (UE3 original) or 'remastered' (UE4 Remastered assets).
// Remastered .bin files are stored gzipped for fast GitHub Pages transfer and
// decompressed via browser-native DecompressionStream('gzip').
const INITIAL_STYLE = (() => {
  const p = new URLSearchParams(location.search).get('style');
  if (p === 'remastered' || p === 'classic') return p;
  try { if (localStorage.getItem('goatpad_style') === 'remastered') return 'remastered'; } catch {}
  return 'classic';
})();
async function fetchMaybeGz(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  const ab = await r.arrayBuffer();
  const u8 = new Uint8Array(ab);
  if (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b && typeof DecompressionStream === 'function') {
    return new Response(new Blob([ab]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  return ab;
}
let _remasteredTexSetP = null;
function getRemasteredTexSet() {
  if (!_remasteredTexSetP) {
    _remasteredTexSetP = fetch('assets/remastered/tex_list.json')
      .then(r => (r.ok ? r.json() : []))
      .then(arr => new Set(arr))
      .catch(() => new Set());
  }
  return _remasteredTexSetP;
}
function resolveStyleTexUrl(path, style, rmSet) {
  if (style === 'remastered' && rmSet && path.startsWith('tex/')) {
    const fn = path.slice(4);
    if (rmSet.has(fn)) return 'assets/remastered/' + path;
  }
  return 'assets/' + path;
}
const _styleCache = new Map();
const _sharedTexPromises = new Map();
function loadTexShared(url, q = 0.5, flip = true, mip = true, fallback = [128,128,128,255], rgb = false) {
  const key = `${url}|${q}|${flip ? 1 : 0}|${mip ? 1 : 0}|${rgb ? 1 : 0}`;
  let p = _sharedTexPromises.get(key);
  if (!p) { p = loadTexture(url, fallback, q, flip, mip, rgb); _sharedTexPromises.set(key, p); }
  return p;
}
// Start critical asset transfers before the synchronous shader compile so
// network latency overlaps GL program compilation (textures stay behind core
// assets to avoid HTTP/1.1 connection contention delaying scene.bin).
const _coreFetch = {
  scene: fetchMaybeGz(INITIAL_STYLE === 'remastered' ? 'assets/remastered/scene.bin.gz' : 'assets/scene.bin'),
  dancer: fetch('assets/dancer.json').then(r => { if (!r.ok) throw new Error('dancer.json ' + r.status); return r.json(); }),
  goatRig: fetch('assets/goat_rig.json').then(r => { if (!r.ok) throw new Error('goat_rig.json ' + r.status); return r.json(); }),
  collision: fetchMaybeGz(INITIAL_STYLE === 'remastered' ? 'assets/remastered/collision.bin.gz' : 'assets/collision.bin'),
  remasteredTex: INITIAL_STYLE === 'remastered' ? getRemasteredTexSet() : Promise.resolve(null),
  ragdoll: fetch('assets/goat_ragdoll.json').then(r => { if (!r.ok) throw new Error('goat_ragdoll.json ' + r.status); return r.json(); }),
  props: fetch('assets/authentic_props.json').then(r => { if (!r.ok) throw new Error('authentic_props.json ' + r.status); return r.json(); }),
  audioMeta: fetch('assets/audio_meta.json').then(r => { if (!r.ok) throw new Error('audio_meta.json ' + r.status); return r.json(); }),
  sky: fetch('assets/sky.bin').then(r => { if (!r.ok) throw new Error('sky.bin ' + r.status); return r.arrayBuffer(); }),
  padTriggers: fetch('assets/pad_triggers.json').then(r => { if (!r.ok) throw new Error('pad_triggers.json ' + r.status); return r.json(); }),
};
const _texBlobP = new Map();
function prefetchTextureBlob(url) {
  let p = _texBlobP.get(url);
  if (!p) {
    p = fetch(url).then(r => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.blob(); });
    _texBlobP.set(url, p);
  }
  return p;
}
const _shaderT0 = performance.now();
const basicProg = makeProgram(basicVS, basicFS, 'basic');
const skyProg = makeProgram(skyVS, skyFS, 'sky');
const padProg = makeProgram(padVS, padFS, 'pad');
const debugQuery = new URLSearchParams(location.search).get('dq') || '';
const dancerProg = makeProgram(debugQuery.includes('noskin') ? dancerVS.replace('vec4 lp = S * vec4(aPos, 1.0);', 'vec4 lp = vec4(aPos, 1.0);') : dancerVS, dancerFS, 'dancer');
const goatProg = makeProgram(goatVS, goatFS, 'goat');
let _shaderSyncMs = performance.now() - _shaderT0;
let _shaderCompileMs = 0;
let uniforms = null;
function initUniforms() {
uniforms = {
  basic: {
    vp: gl.getUniformLocation(basicProg, 'uVP'), model: gl.getUniformLocation(basicProg, 'uModel'),
    color: gl.getUniformLocation(basicProg, 'uColor'), tex: gl.getUniformLocation(basicProg, 'uTex'),
    useTex: gl.getUniformLocation(basicProg, 'uUseTex'), shade: gl.getUniformLocation(basicProg, 'uShade'),
    uvScale: gl.getUniformLocation(basicProg, 'uUvScale'), alphaTest: gl.getUniformLocation(basicProg, 'uAlphaTest'), lmTexel: gl.getUniformLocation(basicProg, 'uLmTexel'),
    specColor: gl.getUniformLocation(basicProg, 'uSpecColor'), specPow: gl.getUniformLocation(basicProg, 'uSpecPow'),
    light: gl.getUniformLocation(basicProg, 'uLightDir'), camPos: gl.getUniformLocation(basicProg, 'uCamPos'),
    lmAvg: gl.getUniformLocation(basicProg, 'uLmAvg'), lmDir: gl.getUniformLocation(basicProg, 'uLmDir'),
    opacity: gl.getUniformLocation(basicProg, 'uOpacity'),
    reflTex: gl.getUniformLocation(basicProg, 'uReflTex'),
    reflMode: gl.getUniformLocation(basicProg, 'uReflMode'),
    reflScale: gl.getUniformLocation(basicProg, 'uReflScale'),
    camFwd: gl.getUniformLocation(basicProg, 'uCamFwd'),
    fogScale: gl.getUniformLocation(basicProg, 'uFogScale'),
    fogExt: gl.getUniformLocation(basicProg, 'uFogExt'),
    fogStart: gl.getUniformLocation(basicProg, 'uFogStart'),
    fogMinH: gl.getUniformLocation(basicProg, 'uFogMinH'),
    fogMaxH: gl.getUniformLocation(basicProg, 'uFogMaxH'),
    fogCol0: gl.getUniformLocation(basicProg, 'uFogCol0'),
    fogCol1: gl.getUniformLocation(basicProg, 'uFogCol1'),
    fogCol2: gl.getUniformLocation(basicProg, 'uFogCol2'),
    fogCount: gl.getUniformLocation(basicProg, 'uFogCount'),
    camY: gl.getUniformLocation(basicProg, 'uCamY'),
    emissive: gl.getUniformLocation(basicProg, 'uEmissive'),
    receivesSun: gl.getUniformLocation(basicProg, 'uAuthSun'),
    sunRadiance: gl.getUniformLocation(basicProg, 'uSunRadiance'), vlm: gl.getUniformLocation(basicProg, 'uVlm'),
    lmShadow: gl.getUniformLocation(basicProg, 'uLmShadow'), hasShadow: gl.getUniformLocation(basicProg, 'uHasShadow'),
    shadowTexel: gl.getUniformLocation(basicProg, 'uShadowTexel'),
    envDir: gl.getUniformLocation(basicProg, 'uEnvDir'),
    envRadiance: gl.getUniformLocation(basicProg, 'uEnvRadiance'),
    envUpper: gl.getUniformLocation(basicProg, 'uEnvUpper'),
    envLower: gl.getUniformLocation(basicProg, 'uEnvLower'),
    normalTex: gl.getUniformLocation(basicProg, 'uNormalTex'),
    detailTex: gl.getUniformLocation(basicProg, 'uDetailTex'),
    useNormal: gl.getUniformLocation(basicProg, 'uUseNormal'),
    useDetail: gl.getUniformLocation(basicProg, 'uUseDetail'),
    normalScale: gl.getUniformLocation(basicProg, 'uNormalScale'),
    detailScale: gl.getUniformLocation(basicProg, 'uDetailScale'),
  },
  pad: {
    vp: gl.getUniformLocation(padProg, 'uVP'), base: gl.getUniformLocation(padProg, 'uBase'),
    text0: gl.getUniformLocation(padProg, 'uText0'), text1: gl.getUniformLocation(padProg, 'uText1'),
    pulse: gl.getUniformLocation(padProg, 'uPulse'),
    camPos: gl.getUniformLocation(padProg, 'uCamPos'),
  },
  dancer: {
    vp: gl.getUniformLocation(dancerProg, 'uVP'), model: gl.getUniformLocation(dancerProg, 'uModel'),
    bones: gl.getUniformLocation(dancerProg, 'uBones[0]'), tex: gl.getUniformLocation(dancerProg, 'uTex'),
    light: gl.getUniformLocation(dancerProg, 'uLightDir'),
    camPos: gl.getUniformLocation(dancerProg, 'uCamPos'),
  },
  sky: {
    vp: gl.getUniformLocation(skyProg, 'uVP'), model: gl.getUniformLocation(skyProg, 'uModel'),
    camPos: gl.getUniformLocation(skyProg, 'uCamPos'), time: gl.getUniformLocation(skyProg, 'uTime'),
    cloudMask: gl.getUniformLocation(skyProg, 'uCloudMask'), cloudNormal: gl.getUniformLocation(skyProg, 'uCloudNormal'),
    stars: gl.getUniformLocation(skyProg, 'uStars'),
    speed: gl.getUniformLocation(skyProg, 'uSpeed'), horizon: gl.getUniformLocation(skyProg, 'uHorizon'),
    zenith: gl.getUniformLocation(skyProg, 'uZenith'), cloudBrightness: gl.getUniformLocation(skyProg, 'uCloudBrightness'),
    cloudDarkness: gl.getUniformLocation(skyProg, 'uCloudDarkness'), cloudOpacity: gl.getUniformLocation(skyProg, 'uCloudOpacity'),
    rimBrightness: gl.getUniformLocation(skyProg, 'uRimBrightness'), skyBrightness: gl.getUniformLocation(skyProg, 'uSkyBrightness'),
    starTiling: gl.getUniformLocation(skyProg, 'uStarTiling'), rimColor: gl.getUniformLocation(skyProg, 'uRimColor'),
    rimColorAlpha: gl.getUniformLocation(skyProg, 'uRimColorAlpha'), starColor: gl.getUniformLocation(skyProg, 'uStarColor'),
    starColorAlpha: gl.getUniformLocation(skyProg, 'uStarColorAlpha'), sunColor: gl.getUniformLocation(skyProg, 'uSunColor'),
    sunColorAlpha: gl.getUniformLocation(skyProg, 'uSunColorAlpha'), sunDir: gl.getUniformLocation(skyProg, 'uSunDir'),
    sunRadiance: gl.getUniformLocation(skyProg, 'uSunRadiance'), starsEnabled: gl.getUniformLocation(skyProg, 'uStarsEnabled'),
    largeSun: gl.getUniformLocation(skyProg, 'uLargeSun'),
    depthSign: gl.getUniformLocation(skyProg, 'uDepthSign'),
    outputGamma: gl.getUniformLocation(skyProg, 'uOutputGamma'),
    camFwd: gl.getUniformLocation(skyProg, 'uCamFwd'),
    fogScale: gl.getUniformLocation(skyProg, 'uFogScale'),
    fogExt: gl.getUniformLocation(skyProg, 'uFogExt'),
    fogStart: gl.getUniformLocation(skyProg, 'uFogStart'),
    fogMinH: gl.getUniformLocation(skyProg, 'uFogMinH'),
    fogMaxH: gl.getUniformLocation(skyProg, 'uFogMaxH'),
    fogCol0: gl.getUniformLocation(skyProg, 'uFogCol0'),
    fogCol1: gl.getUniformLocation(skyProg, 'uFogCol1'),
    fogCol2: gl.getUniformLocation(skyProg, 'uFogCol2'),
    fogCount: gl.getUniformLocation(skyProg, 'uFogCount'),
    camY: gl.getUniformLocation(skyProg, 'uCamY'),
  },
  goat: {
    vp: gl.getUniformLocation(goatProg, 'uVP'), model: gl.getUniformLocation(goatProg, 'uModel'),
    bones: gl.getUniformLocation(goatProg, 'uBones[0]'), tex: gl.getUniformLocation(goatProg, 'uTex'),
    color: gl.getUniformLocation(goatProg, 'uColor'),
    camPos: gl.getUniformLocation(goatProg, 'uCamPos'),
  },
};
}

// ---------- asset loading ----------
async function loadTexture(url, fallback = [128, 128, 128, 255], q = 0.5, flip = true, mip = true, rgb = false) {
  const tex = gl.createTexture();
  const _t0 = performance.now();
  let _w = 0, _h = 0, _fetchMs = 0, _decodeMs = 0, _uploadMs = 0;
  try {
    // Do not premultiply alpha: some authentic UE3 diffuse maps (e.g. BeachBall)
    // carry an alpha channel unrelated to opacity; premultiplication would zero RGB.
    const _blob = await prefetchTextureBlob(url);
    _fetchMs = performance.now() - _t0;
    const _td0 = performance.now();
    const bmp = await createImageBitmap(_blob, { premultiplyAlpha: 'none' });
    _decodeMs = performance.now() - _td0;
    _w = bmp.width; _h = bmp.height;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
    const _u0 = performance.now();
    // Opaque data maps (lightmaps, cubemap faces, sky) carry no alpha: upload as
    // RGB8 (3 B/px instead of 4) to cut GPU upload bytes and texture memory by
    // 25% on large lightmap/cubemap sheets, helping low-end/Firefox startup.
    if (rgb) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, bmp);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    if (mip) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      if (anisoExt && maxAniso > 0) gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    _uploadMs = performance.now() - _u0;
    bmp.close?.();
  } catch (e) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(fallback));
    console.warn('texture fallback', url, e);
  }
  if (HITCH.uploads.length < 400) {
    HITCH.uploads.push({ url: url.replace(/^assets\//, ''), w: _w, h: _h, rgb,
      fetchMs: +_fetchMs.toFixed(1), decodeMs: +_decodeMs.toFixed(1), uploadMs: +_uploadMs.toFixed(1),
      ms: +(performance.now() - _t0).toFixed(1) });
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
    const nrmQ = m.nrm.fmt === 'i8n';
    const nrm = nrmQ ? new Int8Array(arrayBuffer, base + m.nrm.off, m.vcount * 3)
                     : new Float32Array(arrayBuffer, base + m.nrm.off, m.vcount * 3);
    const uv = new Float32Array(arrayBuffer, base + m.uv.off, m.vcount * 2);
    const lmuv = m.lmuv ? new Float32Array(arrayBuffer, base + m.lmuv.off, m.vcount * 2) : uv;
    const tanQ = m.tan && m.tan.fmt === 'i8n';
    const tan = m.tan ? (tanQ ? new Int8Array(arrayBuffer, base + m.tan.off, m.vcount * 4)
                               : new Float32Array(arrayBuffer, base + m.tan.off, m.vcount * 4))
                       : new Float32Array(m.vcount * 4);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const bind = (loc, data, size, type = gl.FLOAT, norm = false) => {
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 0, 0);
      return b;
    };
    bind(0, pos, 3); bind(1, nrm, 3, nrmQ ? gl.BYTE : gl.FLOAT, nrmQ); bind(2, uv, 2);
    bind(3, lmuv, 2); bind(6, tan, 4, tanQ ? gl.BYTE : gl.FLOAT, tanQ);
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
    meshes[name] = { vcount: m.vcount, subs, uvData: uv, lmUvData: lmuv, tanData: tan, bounds: { min: [-1e9,-1e9,-1e9], max: [1e9,1e9,1e9] } };
  }
  return { header, meshes };
}

function parseSky(arrayBuffer) {
  const dv = new DataView(arrayBuffer);
  const magic = String.fromCharCode(...new Uint8Array(arrayBuffer, 0, 4));
  if (magic !== 'SKY1') throw new Error('bad sky magic');
  const hlen = dv.getUint32(8, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(arrayBuffer, 12, hlen)));
  const base = (12 + hlen + 3) & ~3;
  const L = header.layout;
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const bind = (loc, data, size) => {
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  };
  const arr = (k) => new Float32Array(arrayBuffer, base + L[k].off, L[k].count);
  bind(0, arr('pos'), 3); bind(1, arr('nrm'), 3); bind(2, arr('tan'), 4);
  bind(3, arr('uv0'), 2); bind(4, arr('uv1'), 2); bind(5, arr('uv2'), 2);
  const idx = new Uint16Array(arrayBuffer, base + L.idx.off, L.idx.count);
  const ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { header, vao, count: idx.length };
}

// ---------- scene state ----------
// authored GGCameraModeOrbital gameplay defaults: boom 420, look-at offset +50
// (UE Z), initial pitch -16.875 deg, hFOV 70. the reference bookmark keeps the
// closer look-at offset/pitch and longer boom (495/45/-15.875).
const CAM_DEFAULT_DIST = 420, CAM_DEFAULT_TARGET_Y_OFF = 50, CAM_DEFAULT_PITCH_DEG = -16.875;
const CAM_DEFAULT_YAW = 28.30078125 * Math.PI / 180;
const CAM_DEFAULT_PITCH = CAM_DEFAULT_PITCH_DEG * Math.PI / 180;
const REF_VIEW_DIST = 495, REF_VIEW_TARGET_Y_OFF = 45, REF_VIEW_PITCH_DEG = -15.875;
const INITIAL_APP_MODE = (new URLSearchParams(location.search).get('mode') === 'goat') ? 'goat' : 'board';
const state = {
  ready: false,
  appMode: INITIAL_APP_MODE,
  visualStyle: INITIAL_STYLE,
  swoop: {
    active: false, dir: 'in', t: 0, dur: 1.45, released: false,
    fromEye: [0, 0, 0], fromTarget: [0, 0, 0], fromUp: [0, 1, 0],
    fromQuat: [0, 0, 0, 1], goalEye: [0, 0, 0], goalQuat: [0, 0, 0, 1],
    curEye: [0, 0, 0], curTarget: [0, 0, 0], curUp: [0, 1, 0],
  },
  frames: 0,
  frameTimings: [],
  startedAt: performance.now(),
  readyAt: 0,
  inputEvents: [],
  keyDown: new Set(),
  touch: { forward: 0, right: 0, magnitude: 0, active: false },
  headbuttRemain: 0,
  headbuttHitDone: false,
  jumpQueued: false,
  padActivations: 0,
  active: new Set(),
  beats: 0,
  beatPulse: 0,
  lastBeatTime: performance.now(),
  transportStart: performance.now(),
  transportStepIdx: -1,
  thermosStep: 0,
  thermosCycle: 0,
  transportLog: [],
  ledOverlayDraws: [],
  goat: { x: -14321.0859375, z: 15374.7109375, y: 0, vy: 0, vx: 0, vz: 0, grounded: true, yaw: 0, onPad: null, clip: 'Idle', speed: 0, wallRun: false, wrNx: 0, wrNz: 0, wrTime: 0, wrAimX: 0, wrAimY: 0, wrLean: 0, wallTop: 0, readyToWallRun: true,

    // Explicit wall-attached body basis (smoothly blended in/out). Target
    // body-up = wall normal, forward = tangential travel (horizontal tangent +
    // climb velocity); render columns are [right, up, -forward] in app space.
    wallBasis: { blend: 0, tux: 0, tuy: 1, tuz: 0, tfx: 0, tfy: 0, tfz: 1, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: 1, rx: -1, ry: 0, rz: 0 } },
  wallContact: null, wallRunCooldown: 0, wallRunEvents: [], wallRunJumps: 0,
  groundSpeedForward: 500,
  airRefine: { active: false, oldVx: 0, oldVz: 0, oldVy: 0, oldX: 0, oldZ: 0, oldAbsH: 0 },
  landRemain: 0,
  fallState: 'none', fallAirElapsed: 0,
  airStart: null,
  lastLanding: null,
  jumpEvents: [],
  fallTransitions: [],
  pawnTime: 0, triedPerfectLanding: false, triedJumpTime: -100,
  impactEvents: [],
  camYaw: 28.30078125 * Math.PI / 180,
  camPitch: CAM_DEFAULT_PITCH_DEG * Math.PI / 180,
  camDist: CAM_DEFAULT_DIST,
  hfov: 70 * Math.PI / 180,
  aspect: 1280 / 720,
  vfov: 2 * Math.atan(Math.tan(35 * Math.PI / 180) * 720 / 1280),
  audio: { ctx: null, master: null, buffers: new Map(), blobs: new Map(), blobFetches: new Map(), blobBytes: 0, blobHits: 0, loading: new Set(), pending: new Map(), decodeQueue: [], decodeActive: 0, priorityKeys: new Set(), decodeStats: { count: 0, totalMs: 0, maxMs: 0, lastMs: 0 }, voices: 0, scheduled: 0, unlocked: false, meta: null, colEnd: [], colSource: [], colKey: [] },
  renderer: '',
  audioRms: {},
  physicsBodies: 4,
  ragdollTested: false,
  ragdoll: false,
  ragdollCtl: null, ragdollCollision: null, ragdollProxies: null, ragdollAccum: 0,
  ragdollStandUps: 0, ragdollEvents: [], ragdollMountOff: 15,
  wasRagdollStartedByPlayer: false, ragdollExitTime: 0,
  ragdollLaunch: null, ragdollControl: { frames: 0, applied: 0, lastDv: [0, 0, 0], lastDir: [0, 0], yaw: 0 },
  goatDisplacement: 0,
  ragdollStart: null,
  viewName: 'spawn',
  groundY: 35.8, supportTop: 0, collisionHits: 0, collision: null,
  viewOverride: null,
  camTargetYOff: CAM_DEFAULT_TARGET_Y_OFF,
  dancerScreenBBox: [0, 0, 0, 0],
  triggerPads: [],
  padTriggers: null, padTriggersLoaded: 0, padBounceUp: 2200,
  padGoatTouch: new Uint8Array(64),
  padBounceEvents: [], padBounceCount: 0, justLandedPadImpact: 0,
  closeupPad: -1,
  views: {},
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
let staticTransDraws = [];
let lodActors = [];
let ledOverlayDraws = [];
let audioFetcherStarted = false;
let offlineDecodeCtx = null;
let dancer = null;
let goatRig = null;
let physicsProps = [];
let padAtlasTex = null;
let skyMesh = null;
let skyTex = null;

function padWorldPosition(loc) { return [-loc[0], loc[2], -loc[1]]; }
function padWorldScale(scl) { return [scl[0], scl[2], scl[1]]; }

// ---------- pad instancing ----------
function buildPadBatches() {
  const nat = scene.header.pads;
  const lit = scene.header.litPads;
  const litByGrid = new Map();
  for (const lp of lit) litByGrid.set(lp.gu + ',' + lp.gv, lp);

  padList = nat.map((p, i) => {
    const pos = padWorldPosition(p.loc);
    const scl = padWorldScale(p.scl);
    const gridKey = p.gu + ',' + p.gv;
    const lp = litByGrid.get(gridKey);
    const audioKey = `${p.gv + 1}${8 - p.gu}`;
    const entry = {
      index: i, gu: p.gu, gv: p.gv, gridKey, audioKey,
      x: pos[0], y: pos[1], z: pos[2], sx: scl[0], sy: scl[1], sz: scl[2],
      color: p.color, channel: p.channel, bright: p.bright, contrast: p.contrast,
      text: p.text, cat: p.cat, pan: p.pan || 0.5,
      litPos: lp ? padWorldPosition(lp.loc) : pos,
      litScl: lp ? padWorldScale(lp.scl) : scl,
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
    for (const [loc, buf, size, type, norm] of mesh.arrays) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, type || gl.FLOAT, !!norm, 0, 0);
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
    basePadInstances[o+6] = p.color[0] * (p.bright || 1.0);
    basePadInstances[o+7] = p.color[1] * (p.bright || 1.0);
    basePadInstances[o+8] = p.color[2] * (p.bright || 1.0);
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
      litPadInstances[o+6] = p.litColor[0] * (p.litBright || 1.2);
      litPadInstances[o+7] = p.litColor[1] * (p.litBright || 1.2);
      litPadInstances[o+8] = p.litColor[2] * (p.litBright || 1.2);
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
function growF32(a, need) {
  if (a.length >= need) return a;
  let n = a.length || 64;
  while (n < need) n *= 2;
  const b = new Float32Array(n);
  b.set(a);
  return b;
}
function growU32(a, need) {
  if (a.length >= need) return a;
  let n = a.length || 64;
  while (n < need) n *= 2;
  const b = new Uint32Array(n);
  b.set(a);
  return b;
}
// Merge all placed world actors into per-material buckets (pos/nrm/uv transformed
// into world space) so the HD 530 draws the whole room in ~43 calls instead of 249.
let staticBuckets = null;
function matchPropActorsByTransform(defs) {
  const set = new Set();
  for (const d of defs || []) {
    if (!d || !d.mesh || !d.model || !scene.meshes[d.mesh]) continue;
    for (let ai = 0; ai < scene.header.actors.length; ai++) {
      const ha = scene.header.actors[ai];
      if (ha.mesh !== d.mesh) continue;
      let same = true;
      for (let k = 0; k < 16; k++) {
        if (Math.abs(ha.model[k] - d.model[k]) > 1e-3) { same = false; break; }
      }
      if (same) { set.add(ai); break; }
    }
  }
  return set;
}
// Phase 1: pure CPU vertex merge into material buckets. Runs while texture
// fetches/decodes are in flight; produces no GL uploads and does not touch
// texture objects (resolved by buildStaticDrawsFinish once textures are ready).
// Fallback on the main thread if the static-build worker fails/unavailable.
function buildStaticBucketsCPU(scene) {
  staticBuckets = self.StaticBuildCore.buildBuckets(scene, state.authoredPropActorIdx);
}
// Off-main-thread merge: worker gets a private copy of scene.bin and returns
// transferable per-material bucket arrays; overlaps texture decode/upload work.
function startStaticBuildWorker(sceneAb, propSet, preloaded) {
  return new Promise((resolve, reject) => {
    let w = preloaded || null;
    if (!w) {
      try { w = new Worker('static-build-worker.js'); } catch (e) { reject(e); return; }
    }
    w.onmessage = (ev) => {
      if (ev.data && ev.data.ready) return;
      try { w.terminate(); } catch {}
      if (ev.data && ev.data.buckets) {
        if (state.loadTimings) {
          state.loadTimings.workerParseMs = +(ev.data.parseMs || 0).toFixed(1);
          state.loadTimings.workerBuildMs = +(ev.data.buildMs || 0).toFixed(1);
          state.loadTimings.workerSelfMs = +(ev.data.selfMs || 0).toFixed(1);
        }
        resolve(ev.data.buckets);
      } else reject(new Error((ev.data && ev.data.error) || 'worker returned no buckets'));
    };
    w.onerror = (e) => {
      try { w.terminate(); } catch {}
      reject(new Error('static-build-worker.js ' + (e.message || 'load error')));
    };
    const abCopy = sceneAb.slice(0);
    w.postMessage({ ab: abCopy, props: Array.from(propSet || []) }, [abCopy]);
  });
}

// Phase 2: GL buffer upload + texture reference resolution after textures load.
function buildStaticDrawsFinish() {
  staticDraws = [];
  ledOverlayDraws = [];
  const texByName = textures.byName || {};
  const lodGroups = new Map();
  for (const b of staticBuckets) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const bind = (loc, arr, size) => {
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bind(0, b.pos.subarray(0, b.vc * 3), 3); bind(1, b.nrm.subarray(0, b.vc * 3), 3); bind(2, b.uv.subarray(0, b.vc * 2), 2);
    bind(3, b.lmu.subarray(0, b.vc * 2), 2); bind(4, b.ls0.subarray(0, b.vc * 3), 3); bind(5, b.ls1.subarray(0, b.vc * 3), 3);
    bind(6, b.tan.subarray(0, b.vc * 4), 4); bind(7, b.cell.subarray(0, b.vc * 4), 4);
    bind(8, b.shu.subarray(0, b.vc * 2), 2); bind(9, b.shcell.subarray(0, b.vc * 4), 4);
    const ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, b.idx.subarray(0, b.ic), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const reflTex = b.reflName && textures.cube ? (textures.cube[b.reflName] || null) : null;
    const draw = {
      vao, count: b.ic, type: gl.UNSIGNED_INT,
      color: b.color, tex: b.texName ? (texByName[b.texName] || null) : null, uvScale: b.uvScale, additive: b.additive, masked: b.masked, twoSided: !!b.twoSided, shade: b.shade,
      translucent: b.translucent, opacity: b.opacity, reflTex, reflMode: reflTex ? 1.0 : 0.0,
      reflScale: b.reflScale, center: b.translucent ? [b.cx / Math.max(1, b.vc), b.cy / Math.max(1, b.vc), b.cz / Math.max(1, b.vc)] : null,
      specColor: b.specColor, specPow: b.specPow,
      emissive: b.emissive, normalTex: b.normalTexName ? (texByName[b.normalTexName] || null) : null, detailTex: b.detailTexName ? (texByName[b.detailTexName] || null) : null, normalScale: b.normalScale, detailScale: b.detailScale, receivesSun: b.receivesSun, env: b.env,
      vlm: b.vlm ? 1 : 0, hasShadow: b.hasShadow, sunRel: b.sunRel, lodOwner: b.lodOwner, lodLevel: b.lodLevel,
    };
    if (b.lodOwner >= 0) {
      let lg = lodGroups.get(b.lodOwner);
      if (!lg) { lg = { lod0: [], lod1: [] }; lodGroups.set(b.lodOwner, lg); }
      (b.lodLevel === 1 ? lg.lod1 : lg.lod0).push(draw);
    } else if (b.ledOverlayIndex >= 0) ledOverlayDraws.push({ col: b.ledOverlayIndex, draw });
    else staticDraws.push(draw);
  }
  // opaque/masked first, translucent after, additive last
  staticDraws.sort((a, b) => ((a.translucent ? 1 : 0) + (a.additive ? 2 : 0)) - ((b.translucent ? 1 : 0) + (b.additive ? 2 : 0)));
  staticTransDraws = staticDraws.filter(d => d.translucent);
  lodActors = [];
  for (const [owner, lg] of lodGroups) {
    const a = scene.header.actors[owner];
    if (!a || !a.lod) continue;
    lodActors.push({ mesh: a.mesh, src: a.src, min: a.lod.min, max: a.lod.max, maxRange: a.lod.maxRange, ratio: a.lod.ratio, count: a.lod.count, draw0: lg.lod0, draw1: lg.lod1, current: 0 });
  }
  state.ledOverlayDraws = ledOverlayDraws;
  state.glassDrawCount = staticTransDraws.length;
  // GL buffers now own the static world geometry; release the CPU staging
  // arrays (exact-sized from the worker) for GC after upload.
  staticBuckets = null;
}

// ---------- audio ----------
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
  const padGain = ctx.createGain();
  padGain.gain.value = 0.65;
  padGain.connect(master);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  master.connect(analyser);
  analyser.connect(ctx.destination);
  state.audio.analyser = analyser;
  state.audio.rmsBuf = new Float32Array(analyser.fftSize);
  state.audio.ctx = ctx;
  state.audio.master = master;
  state.audio.padGain = padGain;
  state.audio.unlocked = true;
  state.audio.colEnd = new Array(8).fill(0);
  state.audio.colSource = new Array(8).fill(null);
  state.audio.colKey = new Array(8).fill(null);
  state.audio.columnLog = [];
  state.audio.selectionLog = [];
  state.audio.columnScheduled = 0;
  state.audio.columnSkipped = 0;
  state.audio.columnPending = 0;
  state.audio.cycle = 0;
  state.audio.nextBarIdx = -1;
  state.audio.timer = setInterval(() => schedulerTick(), 40);
  ctx.resume().catch(() => {});
  // The level's own default selection (cooked PlayerStart_2 sits in the spawn
  // column, pad 76) and any currently selected pads are the first sounds of a
  // session: start their authentic OGG fetches immediately, ahead of the lazy
  // bank sweep, so the first bar downbeat already has the real cue decoded.
  for (const idx of state.active) {
    const p = padList[idx];
    if (p) loadPadBuffer(p, true);
  }
  // Kick the authentic sample bank lazily after the user gesture / first playable frame.
  startAudioPrefetch();
  schedulerTick();
  return ctx;
}
function decodeContext() {
  const a = state.audio;
  if (a.ctx) return a.ctx;
  // Cold-load default-cue decoding runs before the user gesture that is allowed
  // to create/unlock the live AudioContext. An OfflineAudioContext can decode
  // the authentic OGG immediately; AudioBuffers are context-independent and are
  // reused by the live context once the first real gesture resumes audio.
  if (!offlineDecodeCtx) {
    const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    // Authentic pad OGGs are 44.1 kHz stereo. Decode at their native rate so
    // Firefox/Chrome decodeAudioData does not resample every cue on the CPU
    // (slower Mac decode bursts) and decoded PCM stays at native 44.1 kHz
    // (~8% smaller); playback nodes resample to the live device rate natively.
    if (OC) offlineDecodeCtx = new OC(1, 1, 44100);
  }
  return offlineDecodeCtx;
}
// Bound resident decoded audio: 64 authentic stereo float32 cues are ~240 MB
// PCM (~681 s at 44.1 kHz). Pre-decode only a tiny warm set (2 short cues per
// column + active pads, <=16) in the background and keep an LRU of up to 24
// inactive-decoded AudioBuffers, evicting only unselected, non-playing cues;
// other cues fetch their cached OGG blob + decode on first selection. This
// removes the large post-ready Vorbis decode burst / memory spike that could
// stall Firefox during play. Active/selected column cues stay pinned.
const AUDIO_PREFETCH_MAX = 16;
const AUDIO_CACHE_MAX = 24;
function touchAudioBuffer(key) {
  const a = state.audio;
  if (!a.buffers.has(key)) return;
  const b = a.buffers.get(key);
  a.buffers.delete(key);
  a.buffers.set(key, b);
}
function enforceAudioCacheLimit(protectKey) {
  const a = state.audio;
  if (a.buffers.size <= AUDIO_CACHE_MAX) return;
  const pinned = new Set();
  if (state.active) {
    for (const idx of state.active) { const p = padList[idx]; if (p) pinned.add(p.audioKey); }
  }
  if (a.colKey) for (const k of a.colKey) if (k) pinned.add(String(k).replace(':pending', ''));
  for (const k of [...a.buffers.keys()]) {
    if (a.buffers.size <= AUDIO_CACHE_MAX) break;
    if (k === protectKey || pinned.has(k) || a.loading.has(k) || (a.pending && a.pending.has(k))) continue;
    a.buffers.delete(k);
    a.cacheEvictions = (a.cacheEvictions || 0) + 1;
  }
}
// Compressed OGG cache: the whole authentic 64-cue Vorbis bank is only ~8 MB,
// while its decoded float32 PCM is ~240 MB. Keep every compressed blob in
// memory once fetched and pass decodeAudioData a detached copy, so LRU-evicted
// or lazy cues can be decoded again with zero network round-trips. The bank
// prefetch fetches blobs for all 64 pads after first playable frame; decode
// remains bounded by AUDIO_PREFETCH_MAX/AUDIO_CACHE_MAX below.
function fetchAudioBlob(key) {
  const a = state.audio;
  if (a.blobs.has(key)) { a.blobHits++; return Promise.resolve(a.blobs.get(key)); }
  if (a.blobFetches.has(key)) return a.blobFetches.get(key);
  const pending = fetch(`assets/audio/${key}.ogg`)
    .then(r => { if (!r.ok) throw new Error('audio ' + r.status); return r.arrayBuffer(); })
    .then(buf => {
      a.blobs.set(key, buf);
      a.blobBytes += buf.byteLength;
      return buf;
    })
    .finally(() => { a.blobFetches.delete(key); });
  a.blobFetches.set(key, pending);
  return pending;
}
function loadPadBuffer(p, priority = false) {
  const a = state.audio;
  const decCtx = decodeContext();
  if (!p || !decCtx) return Promise.resolve();
  if (a.buffers.has(p.audioKey)) { touchAudioBuffer(p.audioKey); return Promise.resolve(); }
  if (a.loading.has(p.audioKey)) {
    if (priority) {
      const queued = a.decodeQueue && a.decodeQueue.find(j => j.key === p.audioKey);
      if (queued) { queued.priority = true; pumpAudioDecodeQueue(); }
      else a.priorityKeys.add(p.audioKey);
    }
    return a.pending.get(p.audioKey) || Promise.resolve();
  }
  a.loading.add(p.audioKey);
  if (priority) a.priorityKeys.add(p.audioKey);
  let finishJob;
  const pending = new Promise(resolve => { finishJob = resolve; });
  a.pending.set(p.audioKey, pending);
  fetchAudioBlob(p.audioKey)
    .then(buf => {
      // decodeAudioData detaches its input ArrayBuffer; slice() keeps the
      // cached compressed OGG reusable for a later LRU reload.
      a.decodeQueue.push({
        key: p.audioKey, buf: buf.slice(0),
        priority: priority || a.priorityKeys.has(p.audioKey),
        resolve: () => { a.pending.delete(p.audioKey); a.loading.delete(p.audioKey); finishJob(); },
      });
      a.priorityKeys.delete(p.audioKey);
      pumpAudioDecodeQueue();
    })
    .catch(err => {
      console.warn('audio load failed', p.audioKey, err);
      a.priorityKeys.delete(p.audioKey);
      a.pending.delete(p.audioKey);
      a.loading.delete(p.audioKey);
      finishJob();
    });
  return pending;
}
// Firefox's Vorbis decodeAudioData work overlaps badly when the lazy bank
// prefetch and an interactive pad selection decode at the same time (first
// activation waited up to 262 ms in the 15 s cold trace). Serialize decodes
// (up to 4 in flight for the background bank), let selected pads jump the
// queue, and pause background starts while pads are being tapped. Prefetch can
// still fetch the next OGG while decodes are running and starts after the
// first playable frame instead of waiting for the first pointer gesture.
const AUDIO_DECODE_CONCURRENCY = 4;
const AUDIO_BACKGROUND_CONCURRENCY = 1;
const AUDIO_PAD_QUIET_MS = 500;
function audioPadBusy() {
  return state.lastPadActivityAt > 0 && performance.now() - state.lastPadActivityAt < AUDIO_PAD_QUIET_MS;
}
function pumpAudioDecodeQueue() {
  const a = state.audio;
  if (!a.decodeQueue) return;
  if (a.decodeActive === undefined) a.decodeActive = 0;
  // One background decode at a time (instead of four concurrent Vorbis
  // decoders) smooths CPU/memory bursts during play; interactive/priority
  // decodes still fan out to AUDIO_DECODE_CONCURRENCY and preempt the queue.
  const q0 = a.decodeQueue;
  let hasPriority = false;
  for (let i = 0; i < q0.length; i++) { if (q0[i].priority) { hasPriority = true; break; } }
  const concurrency = hasPriority ? AUDIO_DECODE_CONCURRENCY : AUDIO_BACKGROUND_CONCURRENCY;
  while (a.decodeActive < concurrency && a.decodeQueue.length) {
    const q = a.decodeQueue;
    let best = -1;
    for (let i = 0; i < q.length; i++) {
      if (q[i].priority) { best = i; break; }
    }
    // Background decodes yield while the player is actively tapping pads; any
    // queued job for a pad that just became active is promoted above.
    if (best < 0 && audioPadBusy()) {
      if (!a.decodeResumeTimer) {
        a.decodeResumeTimer = setTimeout(() => {
          a.decodeResumeTimer = 0;
          pumpAudioDecodeQueue();
        }, AUDIO_PAD_QUIET_MS);
      }
      return;
    }
    if (best < 0) best = 0;
    const job = q.splice(best, 1)[0];
    const decCtx = decodeContext();
    if (!decCtx) { job.resolve(); continue; }
    a.decodeActive++;
    const t0 = performance.now();
    let decoding;
    try { decoding = decCtx.decodeAudioData(job.buf); } catch (e) { decoding = Promise.reject(e); }
    Promise.resolve(decoding).then(decoded => {
      a.buffers.set(job.key, decoded);
      enforceAudioCacheLimit(job.key);
      if (a.ctx && a.ctx.state === 'running') schedulerTick();
    }).catch(err => {
      console.warn('audio decode failed', job.key, err);
    }).finally(() => {
      const dt = performance.now() - t0;
      a.decodeStats.count++;
      a.decodeStats.totalMs += dt;
      a.decodeStats.lastMs = dt;
      if (dt > a.decodeStats.maxMs) a.decodeStats.maxMs = dt;
      if (dt > 30 && HITCH.decodes.length < 200) HITCH.decodes.push({ t: +(performance.now() - HITCH.t0).toFixed(1), key: job.key, ms: +dt.toFixed(1) });
      a.decodeActive--;
      job.resolve();
      pumpAudioDecodeQueue();
    });
  }
}
function startAudioPrefetch() {
  if (audioFetcherStarted) return;
  audioFetcherStarted = true;
  const a = state.audio;
  // Phase 1: fetch all 64 compressed OGG blobs (~8 MB total) with bounded
  // concurrency, without decoding. This warms every pad's first-use path and
  // removes network from interactive latency; decoded PCM stays bounded.
  const keys = [...new Set(padList.map(p => p.audioKey))];
  let fetchIdx = 0, fetchInflight = 0;
  const fetchPump = () => {
    while (fetchIdx < keys.length && fetchInflight < 4) {
      const key = keys[fetchIdx++];
      fetchInflight++;
      fetchAudioBlob(key).catch(() => {}).finally(() => {
        fetchInflight--;
        setTimeout(fetchPump, 25);
      });
    }
    if (fetchIdx >= keys.length && fetchInflight === 0) {
      hitchMark('audioBlobsCached', { count: keys.length, bytes: a.blobBytes });
    }
  };
  setTimeout(fetchPump, 120);
  // Phase 2: pre-decode a small warm set for low first-use latency: active
  // pads plus the two shortest cues per column (<= AUDIO_PREFETCH_MAX), one
  // background decoder at a time and yielding while pads are hot. All other
  // cues decode on demand from the cached compressed blob.
  const warmPads = [], warmKeys = new Set();
  for (const idx of state.active) {
    const p = padList[idx];
    if (p && !warmKeys.has(p.audioKey)) { warmKeys.add(p.audioKey); warmPads.push(p); }
  }
  const colPads = Array.from({ length: 8 }, () => []);
  for (const p of padList) if (p && p.gv >= 0 && p.gv < 8) colPads[p.gv].push(p);
  const metaDur = (k) => {
    const d = a.meta && a.meta[k] ? a.meta[k].duration : 0;
    return d >= 9999 ? 9999 : (d || 9999);
  };
  for (const list of colPads) list.sort((x, y) => metaDur(x.audioKey) - metaDur(y.audioKey) || (x.audioKey < y.audioKey ? -1 : x.audioKey > y.audioKey ? 1 : 0));
  for (let round = 0; round < 2 && warmPads.length < AUDIO_PREFETCH_MAX; round++) {
    for (let col = 0; col < 8 && warmPads.length < AUDIO_PREFETCH_MAX; col++) {
      const p = colPads[col][round];
      if (!p || warmKeys.has(p.audioKey)) continue;
      warmKeys.add(p.audioKey); warmPads.push(p);
    }
  }
  let idx = 0;
  const prefetchEnd = Math.min(warmPads.length, AUDIO_PREFETCH_MAX);
  const pump = () => {
    if (idx >= prefetchEnd) return;
    if (audioPadBusy()) { setTimeout(pump, 100); return; }
    if (a.loading.size >= 2 || a.decodeQueue.length >= 2) { setTimeout(pump, 40); return; }
    const p = warmPads[idx++];
    if (!a.buffers.has(p.audioKey) && !a.loading.has(p.audioKey)) {
      loadPadBuffer(p, false);
      setTimeout(pump, 60);
    } else {
      // Priority/default keys are already in flight or decoded; do not spend
      // the spacing delay on them.
      setTimeout(pump, 0);
    }
  };
  setTimeout(pump, 180);
}
function audioMetaFor(key, buffer) {
  const meta = state.audio.meta && state.audio.meta[key];
  if (meta && meta.duration > 0 && meta.duration < 9999) return meta;
  return {
    duration: buffer ? buffer.duration : 0,
    volume: meta ? meta.volume : 1,
    loop: !!(meta && meta.loop),
  };
}
function playBufferAt(buffer, time, gainScale = 0.7, loopFlag = false) {
  const ctx = state.audio.ctx;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  if (loopFlag) {
    src.loop = true;
    src.loopStart = 0;
    src.loopEnd = buffer.duration;
  }
  if (Math.abs(gainScale - 0.65) < 0.1 && state.audio.padGain) {
    src.connect(state.audio.padGain);
  } else {
    const g = ctx.createGain(); g.gain.value = gainScale;
    src.connect(g); g.connect(state.audio.master);
  }
  src.start(time);
  state.audio.voices++;
  state.audio.scheduled++;
  return src;
}
function stopColumnVoice(col, when) {
  const a = state.audio;
  if (!a || !a.colSource) return;
  const s = a.colSource[col];
  if (s) {
    try { if (when !== undefined) s.stop(when); else s.stop(); } catch {}
    a.colSource[col] = null;
  }
  if (a.colEnd) a.colEnd[col] = 0;
  if (a.colKey) a.colKey[col] = null;
}
// Base-game Kismet (Level_MMO_Launchpad.goat, Main_Sequence):
// `2134 SeqEvent_LevelLoaded_0` -> `1525 SeqAct_Log_0`, whose OutputLinks[0]
// has `ActivateDelay = 6.960000038146973 s` (= 8 * 0.8700000047683716 s, one
// full 8-beat bar at ~69 BPM) and loops back to itself. Every 6.96 s bar
// downbeat, `1525` fires ALL 8 columns AND `1945 SeqAct_ToggleHidden_3` (the
// 8-step Thermos_02 countdown) simultaneously.
// Stepping on a pad ONLY queues `cN` (no immediate play or stop). On each
// 6.96 s bar downbeat: if `cN > 0` and `cN != CNOld`, the old column voice
// stops and the queued cue starts right on the downbeat; if `cN == CNOld`
// (e.g. a 16-beat or 32-beat cue still mid-phrase, or a SoundNodeLooping cue),
// it continues uninterrupted until its Finished event resets `CNOld = 0`.
const LAUNCHPAD_BEAT_SEC = 0.8700000047683716;
const LAUNCHPAD_BAR_SEC = 6.960000038146973;

function startColumnCue(col, p, when, reason) {
  const a = state.audio;
  if (!a || !a.ctx || !p) return false;
  const buf = a.buffers.get(p.audioKey);
  if (!buf) {
    loadPadBuffer(p, true);
    if (!a.columnLog) a.columnLog = [];
    if (a.colKey[col] !== p.audioKey + ':pending') {
      a.colKey[col] = p.audioKey + ':pending';
      a.columnPending = (a.columnPending || 0) + 1;
      a.columnLog.push({ t: +when.toFixed(3), col, key: p.audioKey, action: 'pending-decode' });
      if (a.columnLog.length > 200) a.columnLog.shift();
    }
    return false;
  }
  const meta = audioMetaFor(p.audioKey, buf);
  const prev = a.colSource[col];
  if (prev) { try { prev.stop(when); } catch {} }
  const gain = 0.6 * (meta.volume || 1);
  const src = playBufferAt(buf, when, gain, meta.loop);
  a.colSource[col] = src;
  a.colKey[col] = p.audioKey;
  const dur = meta.duration > 0 && meta.duration < 9999 ? meta.duration : buf.duration;
  a.colEnd[col] = meta.loop ? Infinity : when + dur;
  a.columnScheduled = (a.columnScheduled || 0) + 1;
  if (!a.columnLog) a.columnLog = [];
  a.columnLog.push({
    t: +when.toFixed(3), col, key: p.audioKey,
    beats: Math.round(dur / LAUNCHPAD_BEAT_SEC), cycles: +(dur / LAUNCHPAD_BAR_SEC).toFixed(2),
    volume: +(meta.volume || 1).toFixed(2),
    action: reason === 'loop' ? 'play-loop' : (reason === 'switch' ? 'switch-on-bar' : 'play-on-bar'),
  });
  if (a.columnLog.length > 200) a.columnLog.shift();
  return true;
}
function sampleAudioRmsOnce() {
  const a = state.audio;
  if (!a.ctx || !a.analyser || !a.rmsBuf) return 0;
  a.analyser.getFloatTimeDomainData(a.rmsBuf);
  let sum = 0;
  const b = a.rmsBuf;
  for (let i = 0; i < b.length; i++) sum += b[i] * b[i];
  return Math.sqrt(sum / b.length);
}
// Base-game Kismet: touching a pad updates cN (and toggles its lit overlay),
// queuing it for the next 6.96 s bar downbeat. No sound is started or stopped
// mid-bar; the current column phrase finishes cleanly or switches on the bar.
function stageColumnSelection(p, source) {
  const a = state.audio;
  if (!a.selectionLog) a.selectionLog = [];
  const hadVoice = !!(a.colSource && a.colSource[p.gv]);
  a.selectionLog.push({
    t: a.ctx ? +a.ctx.currentTime.toFixed(3) : +(performance.now() / 1000).toFixed(3),
    col: p.gv, key: p.audioKey, source: source || '', action: hadVoice ? 'queue-replace' : 'queue',
  });
  if (a.selectionLog.length > 128) a.selectionLog.shift();
}
// Authored Goatpad shortAudio set (from the 1337 soundboard / launchpad.js transport):
// plays on every other 8-beat cycle; all selected pads play on the alternating cycle.
const SHORT_AUDIO = new Set([
  '14','15','16','17','18','22','23','24','25','26','27','28','32','34','37','38',
  '41','44','45','46','48','57','64','67','71','72','74','75','77','87','88',
]);
function activatePad(p, source) {
  if (!p) return { active: false };
  // Radio column: one active pad per sound column (gridV). Selecting a pad replaces any
  // other selected pad in the same column; same-pad toggle is handled by togglePad().
  for (const idx of [...state.active]) {
    const q = padList[idx];
    if (q && q.gv === p.gv) state.active.delete(idx);
  }
  if (!state.active.has(p.index)) {
    state.active.add(p.index);
    state.padActivations++;
    state.lastPadActivityAt = performance.now();
    state.inputEvents.push({ type: 'pad-activate', gu: p.gu, gv: p.gv, key: p.audioKey, source, t: performance.now() });
    loadPadBuffer(p, true);
    stageColumnSelection(p, source);
  }
  updateLitInstances();
  return { active: true, gu: p.gu, gv: p.gv, audioKey: p.audioKey };
}
function deactivatePad(p, source) {
  if (!p || !state.active.has(p.index)) return { active: false };
  state.active.delete(p.index);
  // Authentic Kismet deselect (cN -> 0): does not cut off a non-looping phrase
  // mid-bar; at the next 6.96 s bar boundary the column won't retrigger (and
  // SoundNodeLooping cues 15/25 stop cleanly on the bar instead of looping forever).
  const a = state.audio;
  if (a) {
    if (!a.selectionLog) a.selectionLog = [];
    const tail = !!(a.colSource && a.colSource[p.gv]);
    a.selectionLog.push({
      t: a.ctx ? +a.ctx.currentTime.toFixed(3) : +(performance.now() / 1000).toFixed(3),
      col: p.gv, key: p.audioKey, source: source || '',
      action: tail ? 'deselect-keep-tail' : 'deselect-idle',
    });
    if (a.selectionLog.length > 128) a.selectionLog.shift();
  }
  state.inputEvents.push({ type: 'pad-deactivate', gu: p.gu, gv: p.gv, key: p.audioKey, source, t: performance.now() });
  updateLitInstances();
  return { active: false, gu: p.gu, gv: p.gv, audioKey: p.audioKey };
}
function togglePad(p, source) {
  if (!p) return { active: false };
  if (state.active.has(p.index)) return deactivatePad(p, source);
  return activatePad(p, source);
}
function triggerPadByIndex(i, source) {
  return togglePad(padList[i], source);
}
const scheduledColumnPads = new Int32Array(8);
function fireBarDownbeat(barIdx, when) {
  const a = state.audio;
  a.cycle = barIdx;
  // Allocation-free per-column active-pad lookup (c1..c8).
  for (let col = 0; col < 8; col++) scheduledColumnPads[col] = -1;
  for (let i = 0, n = padList.length; i < n; i++) {
    if (!state.active.has(i)) continue;
    const q = padList[i];
    if (q && q.gv >= 0 && q.gv < 8 && scheduledColumnPads[q.gv] < 0) scheduledColumnPads[q.gv] = i;
  }
  // All 8 columns evaluate simultaneously on the exact 6.96 s bar downbeat.
  // Tolerance of 0.08 s accounts for 8/16/32-beat cue durations (6.9565 s,
  // 13.913 s, 27.826 s) finishing 3.5..14 ms before the 6.96 s bar tick
  // (where Kismet's PlaySound Finished output resets CNOld = 0).
  const FINISH_EPS = 0.08;
  for (let col = 0; col < 8; col++) {
    const pi = scheduledColumnPads[col];
    const p = pi >= 0 ? padList[pi] : null;
    const prevKey = a.colKey[col];
    const prevEnd = a.colEnd[col] || 0;
    const prevStillPlaying = !!(a.colSource[col] && prevKey && !String(prevKey).endsWith(':pending') &&
      (prevEnd === Infinity || prevEnd > when + FINISH_EPS));

    if (!prevStillPlaying && a.colSource[col]) {
      // Previous phrase finished before this bar -> CNOld reset to 0.
      a.colSource[col] = null;
      a.colKey[col] = null;
      a.colEnd[col] = 0;
    }

    if (!p) {
      // cN == 0 (column deselected): stop infinite SoundNodeLooping cues
      // (15/25) cleanly on the bar; let non-looping phrases finish naturally.
      if (prevStillPlaying && prevEnd === Infinity) {
        stopColumnVoice(col, when);
        a.columnLog.push({ t: +when.toFixed(3), col, key: prevKey, action: 'stop-loop-on-bar' });
        if (a.columnLog.length > 200) a.columnLog.shift();
      }
      continue;
    }

    if (prevStillPlaying && prevKey === p.audioKey) {
      // cN == CNOld and cue is still mid-phrase (16-beat, 32-beat, or looping):
      // Kismet does nothing — let it continue seamlessly across this bar!
      a.columnSkipped = (a.columnSkipped || 0) + 1;
      a.columnLog.push({ t: +when.toFixed(3), col, key: p.audioKey, action: 'skip-still-sounding' });
      if (a.columnLog.length > 200) a.columnLog.shift();
      continue;
    }

    // cN > 0 and (CNOld == 0 or cN != CNOld): stop old voice (if switching)
    // and start the queued pad cue right on the exact bar downbeat.
    const reason = prevStillPlaying ? 'switch' : (prevKey === p.audioKey ? 'loop' : 'play');
    startColumnCue(col, p, when, reason);
  }
}
function schedulerTick() {
  const a = state.audio;
  if (!a.ctx || a.ctx.state !== 'running') return;
  if (!a.colEnd) a.colEnd = new Array(8).fill(0);
  if (!a.colSource) a.colSource = new Array(8).fill(null);
  if (!a.colKey) a.colKey = new Array(8).fill(null);
  if (!a.columnLog) a.columnLog = [];
  const ctxNow = a.ctx.currentTime;
  const perfNowSec = performance.now() / 1000;
  const startSec = state.transportStart / 1000;
  const elapsedSec = Math.max(0, perfNowSec - startSec);
  const currentBar = Math.floor(elapsedSec / LAUNCHPAD_BAR_SEC);

  // Initialize nextBarIdx to the upcoming 6.96 s bar downbeat so unlocking
  // audio mid-bar snaps cleanly to the next thermos reset (never replays old bars).
  if (a.nextBarIdx === undefined || a.nextBarIdx < 0) {
    a.nextBarIdx = currentBar + 1;
  }

  // Schedule any bar downbeat within the 200 ms WebAudio lookahead window.
  const LOOKAHEAD_SEC = 0.20;
  let guard = 0;
  while (guard++ < 4) {
    const barWallSec = startSec + a.nextBarIdx * LAUNCHPAD_BAR_SEC;
    const leadSec = barWallSec - perfNowSec;
    if (leadSec > LOOKAHEAD_SEC) break;
    if (leadSec < -0.25) {
      // Tab was backgrounded or paused: jump cleanly to the next live bar.
      a.nextBarIdx = currentBar + 1;
      break;
    }
    const when = Math.max(ctxNow + 0.005, ctxNow + leadSec);
    fireBarDownbeat(a.nextBarIdx, when);
    a.nextBarIdx++;
  }
}

// ---------- input ----------
const TRIGGER_CODES = ['Digit1','Digit2','Digit3','Digit4','Digit5','Digit6','Digit7','Digit8','Digit9','Digit0','Minus','Equal'];

// ---------- goat ragdoll (GGGoat rules + cooked physics asset) ----------
// ragdoll-lib.js bundles the 27-body / 26-joint PhysX solver and GGGoat ragdoll
// controller with the cooked goat_ragdoll.json data. Coordinates are unmirrored
// app world space; UE = [cx, -cz, cy].
function buildRagdollCollision() {
  const c = state.collision;
  if (!c) return null;
  const tris = c.tris;
  const triBB = [], triN = [];
  for (let i = 0; i < tris.length; i += 9) {
    const ax = tris[i], ay = tris[i+1], az = tris[i+2];
    const bx = tris[i+3], by = tris[i+4], bz = tris[i+5];
    const cx = tris[i+6], cy = tris[i+7], cz = tris[i+8];
    triBB.push(Math.min(ax,bx,cx), Math.min(ay,by,cy), Math.min(az,bz,cz),
               Math.max(ax,bx,cx), Math.max(ay,by,cy), Math.max(az,bz,cz));
    const e1x = bx-ax, e1y = by-ay, e1z = bz-az, e2x = cx-ax, e2y = cy-ay, e2z = cz-az;
    let nx = e1y*e2z - e1z*e2y, ny = e1z*e2x - e1x*e2z, nz = e1x*e2y - e1y*e2x;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    // walkable floor/ramp triangles: keep the outward normal on the up side
    if (ny < -0.05) { nx = -nx; ny = -ny; nz = -nz; }
    triN.push(nx, ny, nz);
  }
  // Pad keycap boxes (BuildBlock_01 instanced over the 64 pads): their visual
  // top is the floor the goat walks on (groundY 35.8, keycap top ~40); the
  // collision.bin brush base sits 16 units below it. Without these the ragdoll
  // sinks into the keycap art.
  const extraBoxes = [];
  if (typeof padList !== 'undefined' && padList.length && typeof scene !== 'undefined' && scene.meshes && scene.meshes['BuildBlock_01']) {
    const bb = meshBBox(scene.meshes['BuildBlock_01']);
    const hx0 = Math.max(Math.abs(bb[0]), Math.abs(bb[3])), hy0 = Math.max(Math.abs(bb[1]), Math.abs(bb[4])), hz0 = Math.max(Math.abs(bb[2]), Math.abs(bb[5]));
    for (const p of padList) {
      extraBoxes.push({ cx: p.x, cz: p.z, axx: 1, axz: 0, bxx: 0, bxz: 1,
        hx: hx0 * p.sx, hz: hz0 * p.sz, y0: p.y - hy0 * p.sy, y1: p.y + hy0 * p.sy });
    }
  }
  // Thick solid slab boxes for the Launchpad chassis (GoatPad_Base / Brush_2)
  // and Desk tabletop (Desk_01 / SM_OfficeDesk) so fast-falling ragdoll bodies
  // can never tunnel through the thin top surface triangles.
  extraBoxes.push({
    cx: 12758.5, cz: 16968.0, axx: 1, axz: 0, bxx: 0, bxz: 1,
    hx: 3610, hz: 2875, y0: -403.5, y1: 24.3,
  });
  if (typeof scene !== 'undefined' && scene && scene.header && scene.header.actors) {
    for (const a of scene.header.actors) {
      if (a.mesh !== 'Desk_01' && a.mesh !== 'SM_OfficeDesk') continue;
      const m = scene.meshes && scene.meshes[a.mesh];
      if (!m || !a.model) continue;
      const bb = meshBBox(m);
      const M = a.model;
      // Local XZ axes in world space (projected onto XZ plane)
      let axx = M[0], axz = M[2], al = Math.hypot(axx, axz) || 1;
      let bxx = M[8], bxz = M[10], bl = Math.hypot(bxx, bxz) || 1;
      const lcx = (bb[0] + bb[3]) * 0.5, lcz = (bb[2] + bb[5]) * 0.5;
      const wcx = M[0]*lcx + M[8]*lcz + M[12];
      const wcz = M[2]*lcx + M[10]*lcz + M[14];
      const hx = (bb[3] - bb[0]) * 0.5 * al;
      const hz = (bb[5] - bb[2]) * 0.5 * bl;
      extraBoxes.push({
        cx: wcx, cz: wcz, axx: axx / al, axz: axz / al, bxx: bxx / bl, bxz: bxz / bl,
        hx, hz, y0: -720, y1: -278.5,
      });
    }
  }
  const boxes = extraBoxes.length ? c.boxes.concat(extraBoxes) : c.boxes;
  const tmpV = [0, 0, 0];
  function closestOnTri(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, out) {
    const abx = bx-ax, aby = by-ay, abz = bz-az, acx = cx-ax, acy = cy-ay, acz = cz-az;
    const apx = px-ax, apy = py-ay, apz = pz-az;
    const d1 = abx*apx + aby*apy + abz*apz, d2 = acx*apx + acy*apy + acz*apz;
    if (d1 <= 0 && d2 <= 0) { out[0]=ax; out[1]=ay; out[2]=az; return; }
    const bpx = px-bx, bpy = py-by, bpz = pz-bz;
    const d3 = abx*bpx + aby*bpy + abz*bpz, d4 = acx*bpx + acy*bpy + acz*bpz;
    if (d3 >= 0 && d4 <= d3) { out[0]=bx; out[1]=by; out[2]=bz; return; }
    const vc = d1*d4 - d3*d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) {
      const v = d1 / (d1 - d3);
      out[0]=ax + abx*v; out[1]=ay + aby*v; out[2]=az + abz*v; return;
    }
    const cpx = px-cx, cpy = py-cy, cpz = pz-cz;
    const d5 = abx*cpx + aby*cpy + abz*cpz, d6 = acx*cpx + acy*cpy + acz*cpz;
    if (d6 >= 0 && d5 <= d6) { out[0]=cx; out[1]=cy; out[2]=cz; return; }
    const vb = d5*d2 - d1*d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) {
      const w = d2 / (d2 - d6);
      out[0]=ax + acx*w; out[1]=ay + acy*w; out[2]=az + acz*w; return;
    }
    const va = d3*d6 - d5*d4;
    if (va <= 0 && (d4-d3) >= 0 && (d5-d6) >= 0) {
      const w = (d4-d3) / ((d4-d3) + (d5-d6));
      out[0]=bx + (cx-bx)*w; out[1]=by + (cy-by)*w; out[2]=bz + (cz-bz)*w; return;
    }
    const denom = 1 / (va + vb + vc);
    const v = vb * denom, w = vc * denom;
    out[0]=ax + abx*v + acx*w; out[1]=ay + aby*v + acy*w; out[2]=az + abz*v + acz*w;
  }
  const triOut = [0, 0, 0];
  function sphereContacts(center, radius, sink) {
    // Unmirrored app world space: solver coordinates === app world coordinates.
    const px = center.x, py = center.y, pz = center.z;
    let count = 0;
    const cap = sink.capacity !== undefined ? sink.capacity : sink.slots.length;
    const cand = collectTrisInBox(px - radius, pz - radius, px + radius, pz + radius);
    for (let ck = 0; ck < cand.length; ck++) {
      const ti = cand[ck] * 9, bi = cand[ck] * 6, ni = cand[ck] * 3;
      if (count >= cap) break;
      const Nx = triN[ni], Ny = triN[ni+1], Nz = triN[ni+2];
      // conservative slab test along N plus AABB
      const rb = radius;
      if (px + rb < triBB[bi] || px - rb > triBB[bi+3] ||
          pz + rb < triBB[bi+2] || pz - rb > triBB[bi+5]) continue;
      const s0 = (px - tris[ti]) * Nx + (py - tris[ti+1]) * Ny + (pz - tris[ti+2]) * Nz;
      // Distance from the sphere centre to the triangle's plane is |s0|; if
      // that exceeds the radius it cannot touch the triangle from either side.
      // (Only checking s0 > rb let spheres below a floor/table top through to
      // a signed-distance penetration of thousands of units, which ejected a
      // ragdoll resting on a chair under Desk_01 straight up onto the table.)
      if (Math.abs(s0) > rb) continue;
      closestOnTri(px, py, pz, tris[ti],tris[ti+1],tris[ti+2], tris[ti+3],tris[ti+4],tris[ti+5], tris[ti+6],tris[ti+7],tris[ti+8], triOut);
      const dx = px - triOut[0], dy = py - triOut[1], dz = pz - triOut[2];
      const d2 = dx*dx + dy*dy + dz*dz;
      const dist = Math.sqrt(d2);
      // Plane-distance of the sphere centre; the closest point lies on the
      // triangle plane so this equals the signed distance of the centre.
      const signed = (px - triOut[0]) * Nx + (py - triOut[1]) * Ny + (pz - triOut[2]) * Nz;
      const face = dist < 1e-6 || Math.abs(Math.abs(signed) - dist) < 0.02 * Math.max(1, dist);
      let nx, ny, nz, depth;
      if (face) {
        // Face contact is two-sided: the normal always faces the sphere centre
        // and penetration uses the unsigned plane distance. This lets a sphere
        // hit a floor from above or a table/slab from below without the sign of
        // the authored normal inflating depth by the whole plane offset.
        const sgn = signed < 0 ? -1 : 1;
        nx = Nx * sgn; ny = Ny * sgn; nz = Nz * sgn;
        depth = radius - Math.abs(signed);
        if (!(depth > 0)) continue;
      } else {
        if (d2 > rb * rb) continue;
        nx = dx/dist; ny = dy/dist; nz = dz/dist; depth = radius - dist;
      }
      const slot = sink.slots[count++];
      slot.normal.set(nx, ny, nz);
      slot.point.set(triOut[0], triOut[1], triOut[2]);
      slot.depth = depth;
    }
    for (let k = 0; k < boxes.length; k++) {
      if (count >= cap) break;
      const o = boxes[k];
      if (py + radius < o.y0 || py - radius > o.y1) continue;
      const dx = px - o.cx, dz = pz - o.cz;
      const u = dx * o.axx + dz * o.axz, v = dx * o.bxx + dz * o.bxz;
      // coarse radial reject using box half extents
      const reach = o.hx + o.hz + radius;
      if (u > reach || u < -reach || v > reach || v < -reach) continue;
      const cu = u > o.hx ? o.hx : (u < -o.hx ? -o.hx : u);
      const cv = v > o.hz ? o.hz : (v < -o.hz ? -o.hz : v);
      const cy = py > o.y1 ? o.y1 : (py < o.y0 ? o.y0 : py);
      const qx = o.cx + cu * o.axx + cv * o.bxx;
      const qz = o.cz + cu * o.axz + cv * o.bxz;
      let rx = px - qx, ry = py - cy, rz = pz - qz;
      const d2 = rx*rx + ry*ry + rz*rz;
      if (d2 >= radius * radius) continue;
      let nx, ny, nz, dist, depth;
      if (d2 > 1e-10) {
        dist = Math.sqrt(d2); nx = rx/dist; ny = ry/dist; nz = rz/dist; depth = radius - dist;
      } else {
        // sphere centre inside the box: push out through the nearest face
        const dy0 = py - o.y0, dy1 = o.y1 - py, du = o.hx - Math.abs(u), dv = o.hz - Math.abs(v);
        let best = dy0, face = 0;
        if (dy1 < best) { best = dy1; face = 1; }
        if (du < best) { best = du; face = 2; }
        if (dv < best) { best = dv; face = 3; }
        if (face === 0) { nx = 0; ny = -1; nz = 0; }
        else if (face === 1) { nx = 0; ny = 1; nz = 0; }
        else if (face === 2) { const s = u >= 0 ? 1 : -1; nx = s * o.axx; nz = s * o.axz; ny = 0; }
        else { const s = v >= 0 ? 1 : -1; nx = s * o.bxx; nz = s * o.bxz; ny = 0; }
        dist = 0; depth = best + radius;
        // contact point on the face
        triOut[0] = px - nx * best; triOut[1] = py - ny * best; triOut[2] = pz - nz * best;
      }
      const slot = sink.slots[count++];
      slot.normal.set(nx, ny, nz);
      if (d2 > 1e-10) triOut[0] = qx, triOut[1] = cy, triOut[2] = qz;
      slot.point.set(triOut[0], triOut[1], triOut[2]);
      slot.depth = depth;
    }
    sink.count = count;
    return count;
  }
  const contactSink = { count: 0, capacity: 8, slots: Array.from({ length: 8 }, () => ({ normal: { set() {} }, point: { set() {} }, depth: 0 })) };
  function contactAt(center, half) {
    const r = Math.max(half.x, half.z);
    contactSink.count = 0;
    sphereContacts(center, r, contactSink);
    return contactSink.count > 0 ? { depth: contactSink.slots[0].depth } : null;
  }
  return { sphereContacts, contactAt };
}

function buildRagdoll(data) {
  if (!goatRig || !state.collision || !window.RagdollLib) return;
  const RL = window.RagdollLib;
  const T = RL.THREE;
  const proxies = goatRig.bonesData.map((b, i) => ({
    name: b.name, parent: null,
    position: new T.Vector3(b.position[0], b.position[1], b.position[2]),
    quaternion: new T.Quaternion(b.quaternion[0], b.quaternion[1], b.quaternion[2], b.quaternion[3]),
    matrixWorld: new T.Matrix4(),
  }));
  proxies.forEach((b, i) => {
    const p = goatRig.bonesData[i].parent;
    b.parent = (p >= 0 && p < i) ? proxies[p] : null;
  });
  const colProxy = {
    inner: buildRagdollCollision(),
    sphereContacts(center, radius, sink) { return this.inner ? this.inner.sphereContacts(center, radius, sink) : 0; },
    contactAt(center, half) { return this.inner ? this.inner.contactAt(center, half) : null; },
  };
  state.ragdollCollisionProxy = colProxy;
  state.ragdollCollision = colProxy;
  state.ragdollProxies = proxies;
  state.ragdollScratch = {
    model: new T.Matrix4(), mount: new T.Matrix4(), localM: new T.Matrix4(), localWorld: new T.Matrix4(),
    q: new T.Quaternion(), v: new T.Vector3(), s: new T.Vector3(1, 1, 1),
  };
  // UE3 PhysX PHYS_RigidBody uses WorldGravityZ (-750 u/s^2), whereas
  // APawn::physFalling uses 2*WorldGravityZ (-1500 u/s^2) — which is why
  // ragdolling mid-jump or on a pad bounce gets 2x the height in Goat Simulator.
  state.ragdollCtl = RL.createRagdollController({
    data, skeleton: { bones: proxies }, collision: state.ragdollCollision,
    options: { mirroredX: false, gravityY: -GRAVITY_Z, substeps: 2, positionIterations: 5, playerRadius: 25, playerHalfHeight: 46 },
  });
}

function goatModelMatrixInto(target, g, sc = 1.0) {
  const y = state.groundY + g.y + 48.5;
  const a = g.yaw + Math.PI, c = Math.cos(a), sn = Math.sin(a);
  const e = target.elements;
  e[0]=c*sc; e[1]=0; e[2]=-sn*sc; e[3]=0;
  e[4]=0; e[5]=sc; e[6]=0; e[7]=0;
  e[8]=sn*sc; e[9]=0; e[10]=c*sc; e[11]=0;
  e[12]=g.x; e[13]=y; e[14]=g.z; e[15]=1;
  return target;
}

// Sync the proxy bone hierarchy from the animated rig in unmirrored app world space (scale 1.0).
function syncRagdollProxiesFromRig() {
  if (!state.ragdollCtl) return;
  const rig = goatRig, ps = state.ragdollProxies, sc = state.ragdollScratch;
  const g = state.goat;
  goatModelMatrixInto(sc.model, g, 1.0);
  for (let i = 0; i < ps.length; i++) {
    sc.localM.elements.set(rig.localMats[i]);
    const e = sc.localM.elements;
    ps[i].position.set(e[12], e[13], e[14]);
    sc.q.setFromRotationMatrix(sc.localM);
    ps[i].quaternion.copy(sc.q);
    sc.localWorld.elements.set(rig.worlds[i]);
    ps[i].matrixWorld.copy(sc.model).multiply(sc.localWorld);
  }
}

function updateRagdollGame(dt) {
  const ctl = state.ragdollCtl, g = state.goat;
  if (!ctl) return false;
  if (!ctl.active) {
    // tick off-state cooldown timer (AllowRagdoll 0.1 s)
    if (ctl.allowRagdollIn > 0) ctl.step(dt);
    if (state.ragdoll) state.ragdoll = false;
    return false;
  }
  // fixed 120 Hz controller step as in GGGoat's fixed tick
  state.ragdollAccum += dt;
  const h = 1 / 120;
  let steps = 0;
  // Midair ragdoll control: the same camera-relative WASD / touch stick input
  // that drives the pawn feeds a directional acceleration (ground AccelRate
  // 1175 * AirControl 0.4 = 470 u/s^2) into the solved rigid-body root while
  // the ragdoll is active, so the player can steer/limb-flail in the air and
  // stabilize a landing instead of tumbling as a passive object.
  let cmx = 0, cmz = 0;
  if (state.keyDown.has('KeyW') || state.keyDown.has('ArrowUp')) cmz += 1;
  if (state.keyDown.has('KeyS') || state.keyDown.has('ArrowDown')) cmz -= 1;
  if (state.keyDown.has('KeyD') || state.keyDown.has('ArrowRight')) cmx += 1;
  if (state.keyDown.has('KeyA') || state.keyDown.has('ArrowLeft')) cmx -= 1;
  if (state.touch.magnitude > 0) { cmx += state.touch.right; cmz += state.touch.forward; }
  const clen = Math.hypot(cmx, cmz);
  let cdx = 0, cdz = 0;
  if (clen > 1e-4) {
    const fx = Math.sin(state.camYaw), fz = Math.cos(state.camYaw);
    const rx = -Math.cos(state.camYaw), rz = Math.sin(state.camYaw);
    cdx = (fx * cmz + rx * cmx) / clen;
    cdz = (fz * cmz + rz * cmx) / clen;
  }
  const ctlMag = Math.min(1, clen);
  state.ragdollControl.frames++;
  if (clen > 1e-4) state.ragdollControl.applied++;
  state.ragdollControl.yaw = state.camYaw;
  while (state.ragdollAccum >= h && steps < 8) {
    const cr = ctl.rootBody();
    if (ctl.state === 'active' && cr && clen > 1e-4) {
      // Wake sleeping ragdoll so WASD immediately steers in midair or rolls/flops on the ground.
      if (ctl.solver && ctl.solver.wake) ctl.solver.wake();
      const bodies = ctl.bodies || [];
      const inAirNow = ctl.inAir ? ctl.inAir() : false;
      // In midair: crisp air-control acceleration (1100 u/s^2) equally across
      // all 27 bodies + flip/spin angular velocity.
      // On the ground: at -750 gravity, PhysMat_Goat friction is 3.5 * 750 = 2625 u/s^2,
      // so apply 3800 u/s^2 flop/roll acceleration (capped at 480 u/s) + gentle hop.
      const horizSpeed = Math.hypot(cr.velocity.x, cr.velocity.z);
      const speedCap = inAirNow ? AIR_SPEED : 480;
      const alongDir = cr.velocity.x * cdx + cr.velocity.z * cdz;
      const accel = inAirNow ? 1100 : (alongDir < speedCap ? 3800 : 900);
      const dv = accel * ctlMag * h;
      const svx = cdx * dv, svz = cdz * dv;
      const unstickY = (!inAirNow && cr.velocity.y < 110) ? (520 * ctlMag * h) : 0;
      // Right-handed roll axis = up x moveDir = (0,1,0) x (cdx,0,cdz) = (cdz, 0, -cdx)
      const rollTorque = (inAirNow ? 10.0 : 18.0) * ctlMag * h;
      const rax = cdz * rollTorque, raz = -cdx * rollTorque;
      for (let bi = 0; bi < bodies.length; bi++) {
        const b = bodies[bi];
        b.velocity.x += svx;
        b.velocity.z += svz;
        if (unstickY > 0) b.velocity.y += unstickY;
        b.angularVelocity.x += rax;
        b.angularVelocity.z += raz;
      }
      const ldv = state.ragdollControl.lastDv, ldir = state.ragdollControl.lastDir;
      ldv[0] = svx; ldv[1] = unstickY; ldv[2] = svz;
      ldir[0] = cdx; ldir[1] = cdz;
    }
    ctl.step(h);
    state.ragdollAccum -= h;
    steps++;
    if (ctl.state === 'terminating') {
      const ho = ctl.takeHandoff();
      if (ho) {
        const u = ho.location;
        // threeToUeArray returns [x, -z, y] -> app world is (u[0], u[2], -u[1]).
        g.x = u[0]; g.z = -u[1];
        const supH = querySupport(g.x, g.z, u[2] + 120);
        if (supH !== null) { state.supportTop = supH; state.groundY = supH + state.groundSupportOff; }
        // GGGoat.StandUp pushes the pawn straight down to the floor (moveSmooth)
        // before blending PhysicsWeight -> 0, so the goat never hovers mid-air.
        g.y = 0;
        g.vx = 0; g.vz = 0; g.vy = 0;
        if (ho.yaw !== null && ho.yaw !== undefined && Number.isFinite(ho.yaw)) g.yaw = ho.yaw;
        resetWallBasis(g);
        g.grounded = true; state.landRemain = 0; state.airStart = null; g.clip = 'Idle';
        state.fallState = 'none'; state.fallAirElapsed = 0;
        state.ragdollStandUps++;
        state.ragdollEvents.push({ t: +performance.now().toFixed(1), type: 'standup', yaw: +g.yaw.toFixed(3), x: +g.x.toFixed(1), z: +g.z.toFixed(1) });
        if (state.ragdollEvents.length > 32) state.ragdollEvents.shift();
      }
    }
  }
  const root = ctl.rootBody();
  if (ctl.state === 'active' && root) {
    const p = root.position;
    // Unmirrored app world: solver position/velocity === app world position/velocity.
    g.x = p.x; g.z = p.z;
    state.ragdollLastRootY = p.y;
    // Keep state.groundY tracking the real surface beneath the ragdoll so
    // falling off the Launchpad onto the desk/floor never leaves groundY stale.
    const supR = querySupport(g.x, g.z, p.y + 80);
    if (supR !== null) { state.supportTop = supR; state.groundY = supR + state.groundSupportOff; }
    g.y = p.y + 18 - (state.groundY + 45);
    g.vx = root.velocity.x; g.vz = root.velocity.z; g.vy = root.velocity.y;
    if (state.ragdollStart) {
      const disp = Math.hypot(g.x - state.ragdollStart.x, g.z - state.ragdollStart.z) / 100;
      if (disp > state.goatDisplacement) state.goatDisplacement = disp;
    }
  }
  if (ctl.state === 'off') {
    state.ragdoll = false;
    g.roll = 0; g.pitch = 0; g.spinX = 0; g.spinZ = 0;
    g.grounded = true; state.landRemain = 0; state.airStart = null;
    state.fallState = 'none'; state.fallAirElapsed = 0;
    const refY = state.ragdollLastRootY !== undefined ? state.ragdollLastRootY : (state.groundY + g.y);
    const sup = querySupport(g.x, g.z, refY + 120);
    if (sup !== null) { state.supportTop = sup; state.groundY = sup + state.groundSupportOff; }
    g.y = 0; g.vy = 0; g.vx = 0; g.vz = 0;
    resetWallBasis(g);
    const rb = document.getElementById('ragdollButton');
    if (rb) rb.setAttribute('aria-pressed', 'false');
  }
  return true;
}

// Called in renderFrame after the animation evaluate; writes the solved ragdoll
// (blended by GGGoat PhysicsWeight while terminating) into the rig skin matrices.
function applyRagdollPose() {
  const ctl = state.ragdollCtl, rig = goatRig, ps = state.ragdollProxies, sc = state.ragdollScratch;
  if (!ctl || !ctl.active) return;
  const e = sc.model.elements;
  for (let i = 0; i < 16; i++) e[i] = _gOut[i];
  for (let i = 0; i < ps.length; i++) {
    sc.localM.elements.set(rig.localMats[i]);
    const le = sc.localM.elements;
    ps[i].position.set(le[12], le[13], le[14]);
    sc.q.setFromRotationMatrix(sc.localM);
    ps[i].quaternion.copy(sc.q);
    sc.localWorld.elements.set(rig.worlds[i]);
    ps[i].matrixWorld.copy(sc.model).multiply(sc.localWorld);
  }
  // Unmirrored right-handed mount (det = +1, scale = 1.0): NO row-0 negation!
  sc.mount.copy(sc.model);
  ctl.setMount(sc.mount);
  ctl.writePose();
  const qa = _ragQ4;
  for (let i = 0; i < ps.length; i++) {
    const b = ps[i];
    qa[0] = b.quaternion.x; qa[1] = b.quaternion.y; qa[2] = b.quaternion.z; qa[3] = b.quaternion.w;
    mat4FromTQ(b.position.x, b.position.y, b.position.z, qa, rig.localMats[i]);
  }
  rig.computeBoneWorld(rig.localMats);
  for (let i = 0; i < ps.length; i++) {
    mat4Multiply(rig.worlds[i], rig.invRest[i], _ragTmpM);
    rig.skinned.set(_ragTmpM, i * 16);
  }
}
// Live 4-link floppy ragdoll tongue chain (Tongue_01..04, indices 8..11):
// In Goat Simulator, the tongue dangles and flops with gravity & head inertia
// even while standing, walking, sprinting, jumping, and headbutting.
const _tongue = {
  init: false,
  p: Array.from({ length: 5 }, () => new Float32Array(3)),
  prev: Array.from({ length: 5 }, () => new Float32Array(3)),
  a: Array.from({ length: 5 }, () => new Float32Array(3)),
  len: new Float32Array(4),
  invG: new Float32Array(16),
  wTmp: new Float32Array(16),
};
function _mat4TransformPoint(m, x, y, z, out) {
  out[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
  out[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
  out[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
}
function _mat4InvRigidScale(m, out) {
  // _gOut is T * R * S(uniform). Invert cleanly without allocations.
  const sx = Math.hypot(m[0], m[1], m[2]) || 1;
  const invS2 = 1 / (sx * sx);
  out[0] = m[0] * invS2; out[4] = m[1] * invS2; out[8] = m[2] * invS2;
  out[1] = m[4] * invS2; out[5] = m[5] * invS2; out[9] = m[6] * invS2;
  out[2] = m[8] * invS2; out[6] = m[9] * invS2; out[10] = m[10] * invS2;
  out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
  const tx = m[12], ty = m[13], tz = m[14];
  out[12] = -(out[0] * tx + out[4] * ty + out[8] * tz);
  out[13] = -(out[1] * tx + out[5] * ty + out[9] * tz);
  out[14] = -(out[2] * tx + out[6] * ty + out[10] * tz);
}
function applyFloppyTongue(dt) {
  const rig = goatRig;
  if (!rig || !rig.worlds || rig.bones < 12) return;
  const tb = [8, 9, 10, 11]; // Tongue_01..Tongue_04
  const T = _tongue;
  // Animated world positions of Tongue_01..04 + extrapolated tip
  for (let k = 0; k < 4; k++) {
    const w = rig.worlds[tb[k]];
    _mat4TransformPoint(_gOut, w[12], w[13], w[14], T.a[k]);
  }
  {
    const a2 = T.a[2], a3 = T.a[3], a4 = T.a[4];
    let dx = a3[0] - a2[0], dy = a3[1] - a2[1], dz = a3[2] - a2[2];
    const dl = Math.hypot(dx, dy, dz) || 1;
    a4[0] = a3[0] + (dx / dl) * 7.5;
    a4[1] = a3[1] + (dy / dl) * 7.5;
    a4[2] = a3[2] + (dz / dl) * 7.5;
  }
  for (let k = 0; k < 4; k++) {
    T.len[k] = Math.hypot(T.a[k + 1][0] - T.a[k][0], T.a[k + 1][1] - T.a[k][1], T.a[k + 1][2] - T.a[k][2]) || 6;
  }
  const jumpDist = Math.hypot(T.a[0][0] - T.p[0][0], T.a[0][1] - T.p[0][1], T.a[0][2] - T.p[0][2]);
  if (!T.init || jumpDist > 250 || !Number.isFinite(jumpDist)) {
    for (let k = 0; k < 5; k++) {
      T.p[k][0] = T.prev[k][0] = T.a[k][0];
      T.p[k][1] = T.prev[k][1] = T.a[k][1];
      T.p[k][2] = T.prev[k][2] = T.a[k][2];
    }
    T.init = true;
    return;
  }
  const h = Math.min(Math.max(dt, 1 / 240), 1 / 30);
  const h2 = h * h;
  // Pin base node to Tongue_01 mouth attachment
  T.p[0][0] = T.prev[0][0] = T.a[0][0];
  T.p[0][1] = T.prev[0][1] = T.a[0][1];
  T.p[0][2] = T.prev[0][2] = T.a[0][2];
  const stiff = [0, 26, 16, 10, 6];
  for (let k = 1; k < 5; k++) {
    const pk = T.p[k], pr = T.prev[k], ak = T.a[k];
    const vx = (pk[0] - pr[0]) * 0.90;
    const vy = (pk[1] - pr[1]) * 0.90;
    const vz = (pk[2] - pr[2]) * 0.90;
    pr[0] = pk[0]; pr[1] = pk[1]; pr[2] = pk[2];
    const st = stiff[k];
    pk[0] += vx + (ak[0] - pk[0]) * st * h2;
    pk[1] += vy + (-GRAVITY_Z + (ak[1] - pk[1]) * st) * h2;
    pk[2] += vz + (ak[2] - pk[2]) * st * h2;
  }
  // 4 iterations of exact bone-length + swing-cone constraints (matches 20-28 deg/joint)
  const cosLim = 0.85; // ~31 deg max swing per joint -> floppy without clipping into skull
  for (let it = 0; it < 4; it++) {
    for (let k = 0; k < 4; k++) {
      const p0 = T.p[k], p1 = T.p[k + 1], a0 = T.a[k], a1 = T.a[k + 1];
      const L = T.len[k];
      let dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
      let d = Math.hypot(dx, dy, dz) || 1e-5;
      dx /= d; dy /= d; dz /= d;
      let rx = a1[0] - a0[0], ry = a1[1] - a0[1], rz = a1[2] - a0[2];
      const rl = Math.hypot(rx, ry, rz) || 1;
      rx /= rl; ry /= rl; rz /= rl;
      const dot = dx * rx + dy * ry + dz * rz;
      if (dot < cosLim) {
        // Project onto swing cone boundary around animated rest direction
        let px = dx - rx * dot, py = dy - ry * dot, pz = dz - rz * dot;
        const pl = Math.hypot(px, py, pz) || 1e-5;
        const sinLim = Math.sqrt(1 - cosLim * cosLim);
        dx = rx * cosLim + (px / pl) * sinLim;
        dy = ry * cosLim + (py / pl) * sinLim;
        dz = rz * cosLim + (pz / pl) * sinLim;
      }
      p1[0] = p0[0] + dx * L;
      p1[1] = p0[1] + dy * L;
      p1[2] = p0[2] + dz * L;
    }
  }
  // Write solved world tongue chain back into rig.worlds[8..11] & skinned matrices
  _mat4InvRigidScale(_gOut, T.invG);
  const pRig = [0, 0, 0], nRig = [0, 0, 0], aRig = [0, 0, 0], anRig = [0, 0, 0];
  for (let k = 0; k < 4; k++) {
    const bi = tb[k];
    const w = rig.worlds[bi];
    _mat4TransformPoint(T.invG, T.p[k][0], T.p[k][1], T.p[k][2], pRig);
    _mat4TransformPoint(T.invG, T.p[k + 1][0], T.p[k + 1][1], T.p[k + 1][2], nRig);
    _mat4TransformPoint(T.invG, T.a[k][0], T.a[k][1], T.a[k][2], aRig);
    _mat4TransformPoint(T.invG, T.a[k + 1][0], T.a[k + 1][1], T.a[k + 1][2], anRig);
    let ux = anRig[0] - aRig[0], uy = anRig[1] - aRig[1], uz = anRig[2] - aRig[2];
    let ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    let vx = nRig[0] - pRig[0], vy = nRig[1] - pRig[1], vz = nRig[2] - pRig[2];
    let vl = Math.hypot(vx, vy, vz) || 1; vx /= vl; vy /= vl; vz /= vl;
    // Shortest-arc Rodrigues rotation from u -> v in rig space
    const c = Math.max(-1, Math.min(1, ux * vx + uy * vy + uz * vz));
    let cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const s = Math.hypot(cx, cy, cz);
    if (s > 1e-5) {
      cx /= s; cy /= s; cz /= s;
      const omc = 1 - c;
      const r00 = c + cx * cx * omc,      r01 = cx * cy * omc - cz * s, r02 = cx * cz * omc + cy * s;
      const r10 = cy * cx * omc + cz * s, r11 = c + cy * cy * omc,      r12 = cy * cz * omc - cx * s;
      const r20 = cz * cx * omc - cy * s, r21 = cz * cy * omc + cx * s, r22 = c + cz * cz * omc;
      for (let col = 0; col < 3; col++) {
        const bx = w[col * 4], by = w[col * 4 + 1], bz = w[col * 4 + 2];
        w[col * 4]     = r00 * bx + r01 * by + r02 * bz;
        w[col * 4 + 1] = r10 * bx + r11 * by + r12 * bz;
        w[col * 4 + 2] = r20 * bx + r21 * by + r22 * bz;
      }
    }
    w[12] = pRig[0]; w[13] = pRig[1]; w[14] = pRig[2];
    mat4Multiply(w, rig.invRest[bi], _ragTmpM);
    rig.skinned.set(_ragTmpM, bi * 16);
  }
}
const _ragTmpM = new Float32Array(16);

function startRagdollFromVelocity(velUE, reason, extra) {
  const g = state.goat, ctl = state.ragdollCtl;
  if (!ctl || ctl.state !== 'off' || ctl.allowRagdollIn > 0) return false;
  // refresh proxy bone world matrices from the animated pose before creation
  syncRagdollProxiesFromRig();
  // PlayerStartRagdoll -> SetRagdoll(true): inherits pawn velocity, no invented kick.
  // app velocity -> UE [X,Y,Z] = [-vx, -vz, vy]
  const ok = ctl.toggle(velUE);
  if (!ok) return false;
  state.ragdoll = true;
  state.ragdollAccum = 0;
  if (reason === 'manual-facing-launch') state.wasRagdollStartedByPlayer = true;
  const rb0 = ctl.rootBody();
  if (rb0) state.ragdollMountOff = (state.groundY + g.y + 48.5) - rb0.position.y;
  g.roll = 0; g.pitch = 0; g.spinX = 0; g.spinZ = 0;
  const ev = { t: +performance.now().toFixed(1), type: 'start', reason, velUE: velUE.map(v => +v.toFixed(1)), ...(extra || {}) };
  state.ragdollEvents.push(ev);
  if (state.ragdollEvents.length > 32) state.ragdollEvents.shift();
  const rb = document.getElementById('ragdollButton');
  if (rb) rb.setAttribute('aria-pressed', 'true');
  return true;
}

// GGGoat.StandUp first line clears mWasRagdollStartedByPlayer before its gates.
// Jump and ToggleRagdoll call GGGoat.StandUp directly (consume/request gates).
function tryGoatStandUp(consume) {
  state.wasRagdollStartedByPlayer = false;
  const ctl = state.ragdollCtl;
  if (!ctl) return false;
  return consume ? ctl.requestStandUpAttempt() : ctl.requestStandUp();
}
// GGPlayerInputGame exec StandUp (bound to W/A/S/D via GBA_Forward/Back/Left/Right):
// refuses player-initiated ragdolls (mWasRagdollStartedByPlayer) and a 1.0 s combo
// break, then calls GGGoat.StandUp() (whose gate still enforces min 1.0 s / speed).
function standUpFromMoveKeys() {
  if (!state.ragdollCtl) return false;
  if (state.wasRagdollStartedByPlayer) return false;
  if ((state.pawnTime - state.ragdollExitTime) <= 1.0) return false;
  return tryGoatStandUp(false);
}
function toggleRagdoll() {
  const g = state.goat;
  const ctl = state.ragdollCtl;
  if (!ctl) return;
  if (ctl.state === 'off') {
    if (!state.ragdollTested) {
      state.ragdollTested = true;
      state.ragdollStart = { x: g.x, z: g.z };
      state.goatDisplacement = 0;
    }
    // 1:1 GGGoat.PlayerStartRagdoll -> SetRagdoll(true) -> InitRagdoll():
    // Keep the goat's EXACT current facing (g.yaw) and inherit its EXACT
    // current linear velocity (vx, vy, vz) — ZERO invented upward or forward launch!
    const fwdX = Math.sin(g.yaw), fwdZ = Math.cos(g.yaw);
    const lvx = g.vx || 0;
    const lvz = g.vz || 0;
    const lvy = g.vy || 0;
    // ueToThree([ux, uy, uz]) = (ux, uz, -uy) -> pass [lvx, -lvz, lvy] for app (lvx, lvy, lvz).
    const velUE = [lvx, -lvz, lvy];
    const launchInfo = {
      t: +performance.now().toFixed(1), facingYaw: +g.yaw.toFixed(4),
      look: [+fwdX.toFixed(4), +fwdZ.toFixed(4)],
      launchAppVel: [+lvx.toFixed(2), +lvy.toFixed(2), +lvz.toFixed(2)],
      speed: +Math.hypot(lvx, lvz).toFixed(2), up: +lvy.toFixed(2),
    };
    const ok = startRagdollFromVelocity(velUE, 'manual-facing-launch', { launch: launchInfo });
    if (ok) {
      state.ragdollLaunch = launchInfo;
      state.inputEvents.push({ type: 'ragdoll', t: performance.now() });
    }
  } else {
    // GGPlayerInputGame.ToggleRagdoll while ragdolled = GGGoat.StandUp() (gated)
    const stood = tryGoatStandUp(false);
    state.inputEvents.push({ type: 'ragdoll-standup-attempt', ok: !!stood, t: performance.now() });
  }
}

window.addEventListener('keydown', (e) => {
  if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.code === 'Space' && !e.repeat) {
    if (state.ragdollCtl && state.ragdollCtl.active) {
      // GGPlayerInputGame.Jump: while ragdolled on land -> GGGoat.StandUp() (consuming gate)
      tryGoatStandUp(true);
      state.inputEvents.push({ type: 'ragdoll-jump-attempt', active: state.ragdollCtl.active, t: performance.now() });
    } else {
      recordPerfectLandingAttempt(state.goat);
      if ((state.goat.grounded && state.goat.y <= 0.01) || state.goat.wallRun) state.jumpQueued = true;
    }
  }
  if (!e.repeat && (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD') &&
      state.ragdollCtl && state.ragdollCtl.active) {
    // W/A/S/D bindings include exec StandUp (GBA_Forward/Back/Left/Right).
    const stood = standUpFromMoveKeys();
    state.inputEvents.push({ type: 'ragdoll-wasd-standup', key: e.code, ok: !!stood, active: state.ragdollCtl.active, t: performance.now() });
  }
  state.keyDown.add(e.code);
  state.inputEvents.push({ type: 'keydown', code: e.code, t: performance.now() });
  ensureAudio();
  const ti = TRIGGER_CODES.indexOf(e.code);
  if (ti >= 0 && state.triggerPads[ti] !== undefined) {
    e.preventDefault();
    triggerPadByIndex(state.triggerPads[ti], 'key');
  }
  // DefaultInput.ini: Q = GBA_ToggleRagdoll, R = GBA_Special (Kismet special-key event).
  if (e.code === 'KeyQ' && !e.repeat) {
    e.preventDefault();
    toggleRagdoll();
  } else if (e.code === 'KeyG' && !e.repeat) {
    if (state.appMode === 'board') startSwoopToGoat();
    else if (state.appMode === 'goat') startSwoopToBoard();
  } else if (e.code === 'Enter' && !e.repeat && state.appMode === 'board') {
    startSwoopToGoat();
  } else if (e.code === 'KeyF' && !e.repeat) {
    triggerHeadbutt('key');
  } else if (e.code === 'KeyR' && !e.repeat) {
    state.inputEvents.push({ type: 'special-key', t: performance.now() });
  }
});
window.addEventListener('keyup', (e) => { state.keyDown.delete(e.code); });
// Authored GGCameraModeOrbital defaults (player-data.json / live game console):
// mCameraLookAtOffset 50, mDesiredZoomDistance 420, mZoomUnit 50, range [20,1500],
// OnBecomeActive pitch -3072 rotators = -16.875 deg, horizontal FOV 70 deg.
const CAM_ZOOM_MIN = 20, CAM_ZOOM_MAX = 1500, CAM_ZOOM_STEP = 50;
const CAM_LOOK_SPEED = 0.003;
const CAM_TOUCH_LOOK_SPEED = 0.0052;
const canvasPointers = new Map();
let drag = null;
let pinchPrevDist = null;
const isCoarsePointer = () => !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
let landscapeAttempted = false;
function tryLockLandscape(forceFullscreen = false) {
  if (!isCoarsePointer()) return;
  const orient = screen.orientation;
  const doLock = () => {
    if (orient && typeof orient.lock === 'function') {
      orient.lock('landscape').catch(() => {});
    }
  };
  if (forceFullscreen && !document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().then(doLock).catch(doLock);
  } else {
    doLock();
  }
}
// Block mobile Safari pinch/double-tap page zoom so the user never gets stuck zoomed in.
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
  e.preventDefault();
  ensureAudio();
  if (!landscapeAttempted && isCoarsePointer()) {
    landscapeAttempted = true;
    tryLockLandscape(false);
  }
  if (state.appMode === 'board') {
    const pad = pickBoardPad(e.clientX, e.clientY);
    if (pad) togglePad(pad, 'board-click');
    return;
  }
  if (state.appMode !== 'goat') return;
  canvasPointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
  if (canvasPointers.size === 1) {
    drag = { x: e.clientX, y: e.clientY, dragged: false, id: e.pointerId, type: e.pointerType };
    pinchPrevDist = null;
  } else if (canvasPointers.size === 2) {
    // Enter smooth 2-finger pinch-to-zoom (in & out) on the 3D camera; pause single-finger look.
    drag = null;
    const pts = [...canvasPointers.values()];
    pinchPrevDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  }
  state.inputEvents.push({ type: 'pointerdown', t: performance.now() });
  try { canvas.setPointerCapture?.(e.pointerId); } catch {}
});
const endCanvasPointer = (e) => {
  if (e.pointerId !== undefined) canvasPointers.delete(e.pointerId);
  if (canvasPointers.size < 2) pinchPrevDist = null;
  if (drag && (e.pointerId === undefined || e.pointerId === drag.id)) {
    drag = null;
  }
  // If one finger remains after a pinch, hand off smoothly from its current position (zero snap).
  if (!drag && canvasPointers.size === 1) {
    const [remId, remPt] = canvasPointers.entries().next().value;
    drag = { x: remPt.x, y: remPt.y, dragged: false, id: remId, type: remPt.type };
  }
};
window.addEventListener('pointerup', endCanvasPointer);
window.addEventListener('pointercancel', endCanvasPointer);
canvas.addEventListener('lostpointercapture', endCanvasPointer);
window.addEventListener('blur', () => { canvasPointers.clear(); drag = null; pinchPrevDist = null; });
window.addEventListener('pointermove', (e) => {
  if (canvasPointers.has(e.pointerId)) {
    const pt = canvasPointers.get(e.pointerId);
    pt.x = e.clientX; pt.y = e.clientY;
  }
  if (canvasPointers.size >= 2) {
    const pts = [...canvasPointers.values()];
    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    if (pinchPrevDist !== null && dist > 10) {
      const delta = dist - pinchPrevDist;
      // Pinch apart (delta > 0) zooms IN (smaller camDist); pinch together zooms OUT (larger camDist).
      state.camDist = Math.max(CAM_ZOOM_MIN, Math.min(CAM_ZOOM_MAX, state.camDist - delta * 2.4));
    }
    pinchPrevDist = dist;
    return;
  }
  if (!drag || e.pointerId !== drag.id) return;
  const rawDx = e.clientX - drag.x, rawDy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY;
  const dx = Math.max(-120, Math.min(120, rawDx));
  const dy = Math.max(-120, Math.min(120, rawDy));
  if (Math.abs(dx) + Math.abs(dy) > 0) {
    drag.dragged = true;
    const speed = drag.type === 'touch' ? CAM_TOUCH_LOOK_SPEED : CAM_LOOK_SPEED;
    // GGCameraModeOrbital / base renderer drag: euler.y -= dx*speed, euler.x -= dy*speed
    state.camYaw -= dx * speed;
    const maxP = Math.PI / 2 - 0.01;
    state.camPitch = Math.max(-maxP, Math.min(maxP, state.camPitch - dy * speed));
  }
});
// Authored wheel zoom: DefaultInput.ini MouseScrollUp=GBA_ZoomIn / MouseScrollDown=GBA_ZoomOut,
// GGCameraModeOrbital mZoomUnit=50, mMinZoomDistance=20, mMaxZoomDistance=1500.
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const dir = e.deltaY < 0 ? -1 : (e.deltaY > 0 ? 1 : 0);
  if (!dir) return;
  state.camDist = Math.max(CAM_ZOOM_MIN, Math.min(CAM_ZOOM_MAX, state.camDist + dir * CAM_ZOOM_STEP));
  state.inputEvents.push({ type: 'wheel', dist: state.camDist, t: performance.now() });
}, { passive: false });

// ---------- mobile touch HUD (phone aspect only; see #touchControls CSS) ----------
function setupTouchControls() {
  const root = document.getElementById('touchControls');
  const stick = document.getElementById('moveStick');
  if (!root || !stick) return;
  const ring = stick.querySelector('[data-stick-ring]');
  const knob = stick.querySelector('[data-stick-knob]');
  let ptrId = null, originX = 0, originY = 0, ringX = 0, ringY = 0, radius = 44;
  const DEAD = 0.14;
  const syncStick = () => {
    const active = ptrId !== null;
    stick.classList.toggle('stick-active', active);
    state.touch.active = active;
    if (!active) {
      state.touch.forward = 0; state.touch.right = 0; state.touch.magnitude = 0;
      if (ring) ring.style.transform = '';
      if (knob) knob.style.transform = '';
    }
  };
  stick.addEventListener('pointerdown', (e) => {
    if (ptrId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const rect = stick.getBoundingClientRect();
    originX = e.clientX; originY = e.clientY;
    ringX = e.clientX - rect.left; ringY = e.clientY - rect.top;
    const rw = ring ? ring.getBoundingClientRect().width : 0;
    radius = rw > 0 ? rw / 2 : Math.max(24, Math.min(rect.width, rect.height) * 0.4);
    ptrId = e.pointerId;
    if (ring) ring.style.transform = `translate(${ringX}px, ${ringY}px)`;
    if (knob) knob.style.transform = `translate(${ringX}px, ${ringY}px)`;
    state.touch.forward = 0; state.touch.right = 0; state.touch.magnitude = 0;
    state.touch.active = true;
    syncStick();
    stick.classList.add('stick-active');
    state.inputEvents.push({ type: 'touch-stick', t: performance.now() });
    ensureAudio();
    try { stick.setPointerCapture?.(ptrId); } catch {}
  });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId !== ptrId) return;
    const dx = e.clientX - originX, dy = e.clientY - originY;
    const d = Math.hypot(dx, dy);
    const clamp = d > radius ? radius / d : 1;
    if (knob) knob.style.transform = `translate(${ringX + dx * clamp}px, ${ringY + dy * clamp}px)`;
    if (d > DEAD * radius) {
      const mag = Math.min(1, d / radius);
      state.touch.forward = -dy / d * mag;
      state.touch.right = dx / d * mag;
      state.touch.magnitude = mag;
    } else {
      state.touch.forward = 0; state.touch.right = 0; state.touch.magnitude = 0;
    }
  });
  const endStick = (e) => {
    if (e.pointerId !== ptrId) return;
    ptrId = null;
    syncStick();
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) stick.addEventListener(type, endStick);

  const jump = document.getElementById('jumpButton');
  if (jump) {
    const up = () => { state.keyDown.delete('Space'); jump.classList.remove('held'); };
    jump.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      ensureAudio();
      state.keyDown.add('Space');
      if (state.ragdollCtl && state.ragdollCtl.active) {
        tryGoatStandUp(true);
      } else {
        recordPerfectLandingAttempt(state.goat);
        if ((state.goat.grounded && state.goat.y <= 0.01) || state.goat.wallRun) state.jumpQueued = true;
      }
      jump.classList.add('held');
      state.inputEvents.push({ type: 'touch-jump', t: performance.now() });
      try { jump.setPointerCapture?.(e.pointerId); } catch {}
    });
    jump.addEventListener('pointerup', up);
    jump.addEventListener('pointercancel', up);
    jump.addEventListener('lostpointercapture', up);
    jump.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  const rag = document.getElementById('ragdollButton');
  if (rag) {
    rag.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      ensureAudio();
      toggleRagdoll();
      rag.classList.add('held');
      state.inputEvents.push({ type: 'touch-ragdoll', t: performance.now() });
    });
    for (const type of ['pointerup', 'pointercancel']) rag.addEventListener(type, () => rag.classList.remove('held'));
    rag.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  const head = document.getElementById('headbuttButton');
  if (head) {
    const up = () => { head.setAttribute('aria-pressed', 'false'); head.classList.remove('held'); };
    head.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      ensureAudio();
      triggerHeadbutt('touch');
      head.setAttribute('aria-pressed', 'true');
      head.classList.add('held');
      state.inputEvents.push({ type: 'touch-headbutt', t: performance.now() });
      try { head.setPointerCapture?.(e.pointerId); } catch {}
    });
    head.addEventListener('pointerup', up);
    head.addEventListener('pointercancel', up);
    head.addEventListener('lostpointercapture', up);
    head.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  window.addEventListener('blur', () => { ptrId = null; syncStick(); state.keyDown.delete('Space'); });
  window.addEventListener('resize', () => { if (ptrId !== null) { ptrId = null; syncStick(); } });
  window.addEventListener('orientationchange', () => {
    if (ptrId !== null) { ptrId = null; syncStick(); }
    setTimeout(() => resizeViewport(), 120);
  });
  const rotHint = document.getElementById('rotateHint');
  if (rotHint) {
    rotHint.addEventListener('click', (e) => {
      e.stopPropagation();
      tryLockLandscape(true);
      document.body.classList.add('rotate-dismissed');
    });
  }
}

// ---------- goat & pad gameplay ----------
function findPadAt(x, z) {
  let best = null, bestD = 1e9;
  for (let i = 0, n = padList.length; i < n; i++) {
    const p = padList[i];
    const hx = Math.abs(p.sx) * 64 + 20, hz = Math.abs(p.sz) * 64 + 20;
    const dx = Math.max(0, Math.abs(x - p.x) - hx);
    const dz = Math.max(0, Math.abs(z - p.z) - hz);
    const d = dx * dx + dz * dz;
    if (d < bestD) { bestD = d; best = p; }
  }
  return bestD === 0 ? best : null;
}

// ---------- cooked Launchpad pad triggers (SeqEvent_Touch -> SeqAct_SetVelocity) ----------
// 64 TriggerVolume AABBs from Level_MMO_Launchpad.goat (interactions.json) mapped
// onto the 64 visual pads by gridU/gridV. Every new overlap fires the authored
// SetVelocity [0,0,2200] on the touching actor (absolute velocity vector, so
// horizontal components are cleared) and toggles the pad/column like Kismet
// ToggleHidden + radio selection. Re-arms only after the actor leaves the box,
// producing repeated bounces when the goat/prop lands back on a pad.
function buildPadTriggers(data) {
  const list = new Array(padList.length).fill(null);
  const byGrid = new Map();
  for (const p of padList) byGrid.set(p.gu + ',' + p.gv, p.index);
  const src = (data && data.triggers) || [];
  state.padBounceUp = (data && data.velocityUE && data.velocityUE[2]) || 2200;
  for (const t of src) {
    const idx = byGrid.get(t.gu + ',' + t.gv);
    if (idx === undefined) continue;
    const mn = t.min, mx = t.max;
    list[idx] = {
      minX: mn[0], minY: mn[1], minZ: mn[2],
      maxX: mx[0], maxY: mx[1], maxZ: mx[2],
      up: (t.velocityUE && t.velocityUE[2]) || state.padBounceUp,
    };
  }
  state.padTriggers = list;
  state.padTriggersLoaded = src.length;
  let bx0 = Infinity, by0 = Infinity, bz0 = Infinity, bx1 = -Infinity, by1 = -Infinity, bz1 = -Infinity;
  for (const t of list) {
    if (!t) continue;
    if (t.minX < bx0) bx0 = t.minX; if (t.minY < by0) by0 = t.minY; if (t.minZ < bz0) bz0 = t.minZ;
    if (t.maxX > bx1) bx1 = t.maxX; if (t.maxY > by1) by1 = t.maxY; if (t.maxZ > bz1) bz1 = t.maxZ;
  }
  state.padTriggerBounds = { minX: bx0, minY: by0, minZ: bz0, maxX: bx1, maxY: by1, maxZ: bz1 };
  if (!state.padGoatTouch || state.padGoatTouch.length !== list.length) state.padGoatTouch = new Uint8Array(list.length);
  else state.padGoatTouch.fill(0);
  for (const p of physicsProps) { p.padTouch = new Uint8Array(list.length); p.padTouchedEver = false; }
}
function goatPadOverlapFor(t) {
  const g = state.goat, ctl = state.ragdollCtl;
  if (ctl && ctl.active) {
    const root = ctl.rootBody();
    if (root) {
      const x = root.position.x, y = root.position.y, z = root.position.z;
      if (x + 25 >= t.minX && x - 25 <= t.maxX &&
          y + 46 >= t.minY && y - 46 <= t.maxY &&
          z + 25 >= t.minZ && z - 25 <= t.maxZ) return true;
    }
    const bodies = ctl.bodies;
    for (let i = 0; i < bodies.length; i++) {
      const p = bodies[i].position;
      const x = p.x, y = p.y, z = p.z;
      if (x + 20 >= t.minX && x - 20 <= t.maxX &&
          y + 20 >= t.minY && y - 20 <= t.maxY &&
          z + 20 >= t.minZ && z - 20 <= t.maxZ) return true;
    }
    return false;
  }
  const y = state.groundY + g.y + 46;
  return g.x + 25 >= t.minX && g.x - 25 <= t.maxX &&
    y + 46 >= t.minY && y - 46 <= t.maxY &&
    g.z + 25 >= t.minZ && g.z - 25 <= t.maxZ;
}
function propPadOverlapFor(p, t) {
  const nx = p.x < t.minX ? t.minX : (p.x > t.maxX ? t.maxX : p.x);
  const ny = p.y < t.minY ? t.minY : (p.y > t.maxY ? t.maxY : p.y);
  const nz = p.z < t.minZ ? t.minZ : (p.z > t.maxZ ? t.maxZ : p.z);
  const dx = p.x - nx, dy = p.y - ny, dz = p.z - nz;
  return dx * dx + dy * dy + dz * dz <= p.r * p.r;
}
function pushPadBounceEvent(ev) {
  state.padBounceEvents.push(ev);
  if (state.padBounceEvents.length > 64) state.padBounceEvents.shift();
  state.inputEvents.push({ type: 'pad-bounce', actor: ev.actor, gu: ev.gu, gv: ev.gv, up: ev.up, t: ev.t });
}
function syncPadTouchState() {
  const list = state.padTriggers;
  if (!list) return;
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    state.padGoatTouch[i] = t && goatPadOverlapFor(t) ? 1 : 0;
  }
  for (const p of physicsProps) {
    if (!p.padTouch || p.padTouch.length !== list.length) p.padTouch = new Uint8Array(list.length);
    else p.padTouch.fill(0);
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (t && propPadOverlapFor(p, t)) p.padTouch[i] = 1;
    }
  }
}
function updatePadTriggers() {
  const list = state.padTriggers;
  if (!list) return;
  const now = performance.now();
  const rag = !!(state.ragdollCtl && state.ragdollCtl.active);
  const g = state.goat;
  const gx = g.x, gz = g.z, gy = state.groundY + g.y + 46;
  const pb = state.padTriggerBounds;
  const justLandedImpact = state.justLandedPadImpact || 0;
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (!t) continue;
    const ov = (!rag
      ? (gx + 25 >= t.minX && gx - 25 <= t.maxX &&
         gy + 46 >= t.minY && gy - 46 <= t.maxY &&
         gz + 25 >= t.minZ && gz - 25 <= t.maxZ)
      : goatPadOverlapFor(t)) ? 1 : 0;
    if (ov && !state.padGoatTouch[i]) {
      const up = t.up || state.padBounceUp;
      let beforeVx = g.vx || 0, beforeVy = g.vy || 0, beforeVz = g.vz || 0;
      let actor = 'goat';
      let launch;
      if (rag) {
        // Ragdoll: launch only when a body overlapping this volume is moving
        // downward into it (landing/slam contact), not while rolling across
        // the pad on the floor.
        let downVy = 0;
        const root = state.ragdollCtl.rootBody();
        if (root) { beforeVx = root.velocity.x; beforeVy = root.velocity.y; beforeVz = root.velocity.z; }
        const bodies = state.ragdollCtl.bodies || [];
        for (let bi = 0; bi < bodies.length; bi++) {
          const rb = bodies[bi];
          const p = rb.position, v = rb.velocity;
          if (!p || !v) continue;
          const vyl = v.y !== undefined ? v.y : v[1];
          const x = p.x, y = p.y, z = p.z;
          if (x + 20 >= t.minX && x - 20 <= t.maxX &&
              y + 20 >= t.minY && y - 20 <= t.maxY &&
              z + 20 >= t.minZ && z - 20 <= t.maxZ && vyl < downVy) downVy = vyl;
        }
        launch = downVy < -25;
        if (launch) {
          state.ragdollCtl.launch([0, 0, up]);
          // Add playful tumble spin on trampoline pad launch in ragdoll mode.
          for (let bi = 0; bi < bodies.length; bi++) {
            const b = bodies[bi];
            b.angularVelocity.x += 3.5;
            b.angularVelocity.y += 1.5;
            b.angularVelocity.z -= 2.2;
          }
        }
        actor = 'ragdoll';
      } else {
        // Base-game GGTrampolineVolume contact launches only a falling/landing
        // pawn: walking or standing across the pad enters the volume (Kismet
        // Touch still toggles the pad) but does NOT apply SeqAct_SetVelocity.
        const falling = !g.grounded && g.vy < -1;
        const landed = !g.grounded ? false : justLandedImpact < -1;
        launch = falling || landed;
        if (launch) {
          // SeqAct_SetVelocity sets the full velocity vector (0,0,2200):
          // horizontal motion is overwritten, not added, and the pawn enters
          // PHYS_Falling.
          g.vx = 0; g.vz = 0; g.vy = up;
          g.grounded = false; g.wallRun = false; g.wrTime = 0; g.readyToWallRun = true;
          state.landRemain = 0; state.airStart = now;
          state.fallState = 'rising'; state.fallAirElapsed = 0;
          state.airRefine.active = false;
        }
      }
      const p = padList[i];
      const res = p ? togglePad(p, 'step') : null;
      if (launch) state.padBounceCount++;
      pushPadBounceEvent({
        t: +now.toFixed(1), type: launch ? 'pad-bounce' : 'pad-touch', launched: launch,
        actor, pad: p ? p.gridKey : null, key: p ? p.audioKey : null, gu: p ? p.gu : -1, gv: p ? p.gv : -1,
        up, before: [+beforeVx.toFixed(2), +beforeVy.toFixed(2), +beforeVz.toFixed(2)],
        after: launch ? [0, up, 0] : [+beforeVx.toFixed(2), +beforeVy.toFixed(2), +beforeVz.toFixed(2)],
        activeAfter: !!(p && state.active.has(p.index)),
        toggleTo: res ? !!res.active : null,
        x: +g.x.toFixed(1), z: +g.z.toFixed(1),
      });
    }
    state.padGoatTouch[i] = ov;
    for (let pi = 0; pi < physicsProps.length; pi++) {
      const prop = physicsProps[pi];
      if (!prop.padTouch || prop.padTouch.length !== list.length) { prop.padTouch = new Uint8Array(list.length); prop.padTouchedEver = false; }
      // Authored desk props sit far outside the pad grid; skip all 64 trigger
      // tests with one AABB check until a prop actually approaches the board.
      if (pb && (prop.x + prop.r < pb.minX || prop.x - prop.r > pb.maxX ||
                 prop.z + prop.r < pb.minZ || prop.z - prop.r > pb.maxZ)) {
        if (prop.padTouchedEver) { prop.padTouch.fill(0); prop.padTouchedEver = false; }
        continue;
      }
      const po = propPadOverlapFor(prop, t) ? 1 : 0;
      if (po) prop.padTouchedEver = true;
      if (po && !prop.padTouch[i]) {
        const up = t.up || state.padBounceUp;
        const before = [prop.vx || 0, prop.vy || 0, prop.vz || 0];
        // A prop launches only when falling/landing into the volume; sliding
        // or resting across it toggles the pad without a launch.
        const launch = (prop.vy || 0) < -1;
        if (launch) {
          prop.vx = 0; prop.vz = 0; prop.vy = up; prop.awake = true;
        }
        const p = padList[i];
        const res = p ? togglePad(p, 'step') : null;
        if (launch) state.padBounceCount++;
        pushPadBounceEvent({
          t: +now.toFixed(1), type: launch ? 'pad-bounce' : 'pad-touch', launched: launch,
          actor: 'prop:' + prop.sourceExport,
          pad: p ? p.gridKey : null, key: p ? p.audioKey : null, gu: p ? p.gu : -1, gv: p ? p.gv : -1,
          up, before: [+before[0].toFixed(2), +before[1].toFixed(2), +before[2].toFixed(2)],
          after: launch ? [0, up, 0] : [+before[0].toFixed(2), +before[1].toFixed(2), +before[2].toFixed(2)],
          activeAfter: !!(p && state.active.has(p.index)),
          toggleTo: res ? !!res.active : null,
          x: +prop.x.toFixed(1), z: +prop.z.toFixed(1),
        });
      }
      prop.padTouch[i] = po;
    }
  }
}
function meshBBox(mesh) {
  const p = mesh.posData;
  let mnx = 1e9, mny = 1e9, mnz = 1e9, mxx = -1e9, mxy = -1e9, mxz = -1e9;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i] < mnx) mnx = p[i]; if (p[i] > mxx) mxx = p[i];
    if (p[i+1] < mny) mny = p[i+1]; if (p[i+1] > mxy) mxy = p[i+1];
    if (p[i+2] < mnz) mnz = p[i+2]; if (p[i+2] > mxz) mxz = p[i+2];
  }
  return [mnx, mny, mnz, mxx, mxy, mxz];
}
function transformPoint(M, x, y, z, out) {
  out[0] = M[0]*x + M[4]*y + M[8]*z + M[12];
  out[1] = M[1]*x + M[5]*y + M[9]*z + M[13];
  out[2] = M[2]*x + M[6]*y + M[10]*z + M[14];
  return out;
}

// ---------- world collision (cooked body boxes + rendered triangle surfaces) ----------
// Loaded from assets/collision.bin, built by tools/build_collision.mjs from
// the placed scene models.
function parseCollision(ab) {
  const dv = new DataView(ab);
  const nTris = dv.getUint32(0, true), nBoxes = dv.getUint32(4, true);
  // Packed tri block starts at byte 8 (4-byte aligned on a fetched ArrayBuffer).
  const tris = (ab.byteOffset & 3) === 0
    ? new Float32Array(ab, 8, nTris * 9)
    : (() => { const t = new Float32Array(nTris * 9); for (let i = 0; i < t.length; i++) t[i] = dv.getFloat32(8 + i * 4, true); return t; })();
  const boxesOff = 8 + nTris * 9 * 4;
  const boxes = [];
  for (let i = 0; i < nBoxes; i++) {
    const o = boxesOff + i * 40;
    boxes.push({
      cx: dv.getFloat32(o, true), cz: dv.getFloat32(o + 4, true),
      axx: dv.getFloat32(o + 8, true), axz: dv.getFloat32(o + 12, true),
      bxx: dv.getFloat32(o + 16, true), bxz: dv.getFloat32(o + 20, true),
      hx: dv.getFloat32(o + 24, true), hz: dv.getFloat32(o + 28, true),
      y0: dv.getFloat32(o + 32, true), y1: dv.getFloat32(o + 36, true),
    });
  }
  let nHulls = 0, nHullTris = 0;
  const hullOff = boxesOff + nBoxes * 40;
  if (ab.byteLength >= hullOff + 8) {
    nHulls = dv.getUint32(hullOff, true);
    nHullTris = dv.getUint32(hullOff + 4, true);
  }
  // Per-triangle bounds + unit normals for support, pawn blocking, camera
  // collision and ragdoll sphere contacts. Spatial grid is a dense counting-
  // sort CSR over 512-unit XZ cells (690x1223 map extent): startup builds
  // 1.8M cell entries in typed arrays instead of 213k JS arrays/Map, and
  // queries read contiguous Int32Array slices.
  const triBounds = new Float32Array(nTris * 6);
  const triNormals = new Float32Array(nTris * 3);
  const CELL = 512;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let t = 0, o = 0, ti = 0; ti < nTris; t += 9, o += 6, ti++) {
    const ax = tris[t], ay = tris[t+1], az = tris[t+2];
    const bx = tris[t+3], by = tris[t+4], bz = tris[t+5];
    const cx = tris[t+6], cy = tris[t+7], cz = tris[t+8];
    const mnx = Math.min(ax, bx, cx), mxx = Math.max(ax, bx, cx);
    const mny = Math.min(ay, by, cy), mxy = Math.max(ay, by, cy);
    const mnz = Math.min(az, bz, cz), mxz = Math.max(az, bz, cz);
    triBounds[o] = mnx; triBounds[o+1] = mny; triBounds[o+2] = mnz;
    triBounds[o+3] = mxx; triBounds[o+4] = mxy; triBounds[o+5] = mxz;
    if (mnx < minX) minX = mnx; if (mxx > maxX) maxX = mxx;
    if (mnz < minZ) minZ = mnz; if (mxz > maxZ) maxZ = mxz;
    const e1x = bx-ax, e1y = by-ay, e1z = bz-az, e2x = cx-ax, e2y = cy-ay, e2z = cz-az;
    let nx = e1y*e2z - e1z*e2y, ny = e1z*e2x - e1x*e2z, nz = e1x*e2y - e1y*e2x;
    const nl = Math.hypot(nx, ny, nz) || 1;
    triNormals[ti*3] = nx / nl; triNormals[ti*3+1] = ny / nl; triNormals[ti*3+2] = nz / nl;
  }
  const ix0g = Math.floor(minX / CELL), ix1g = Math.floor(maxX / CELL);
  const iz0g = Math.floor(minZ / CELL), iz1g = Math.floor(maxZ / CELL);
  const nx = ix1g - ix0g + 1, nz = iz1g - iz0g + 1;
  const cellCount = nx * nz;
  const counts = new Uint32Array(cellCount);
  const largeList = [];
  let populated = 0;
  // Pass B: count entries per cell (triangles spanning >4096 cells go to the global list).
  for (let ti = 0; ti < nTris; ti++) {
    const o = ti * 6;
    const ix0 = Math.floor(triBounds[o] / CELL), ix1 = Math.floor(triBounds[o+3] / CELL);
    const iz0 = Math.floor(triBounds[o+2] / CELL), iz1 = Math.floor(triBounds[o+5] / CELL);
    if ((ix1 - ix0 + 1) * (iz1 - iz0 + 1) > 4096) { largeList.push(ti); continue; }
    for (let ix = ix0; ix <= ix1; ix++) {
      const row = (ix - ix0g) * nz;
      for (let iz = iz0; iz <= iz1; iz++) {
        const ci = row + (iz - iz0g);
        if (counts[ci]++ === 0) populated++;
      }
    }
  }
  const offsets = new Uint32Array(cellCount + 1);
  let acc = 0;
  for (let i = 0; i < cellCount; i++) { offsets[i] = acc; acc += counts[i]; }
  offsets[cellCount] = acc;
  const cellTris = new Int32Array(acc);
  const cursor = offsets.slice(0, cellCount);
  // Pass C: fill contiguous cell slices.
  for (let ti = 0; ti < nTris; ti++) {
    const o = ti * 6;
    const ix0 = Math.floor(triBounds[o] / CELL), ix1 = Math.floor(triBounds[o+3] / CELL);
    const iz0 = Math.floor(triBounds[o+2] / CELL), iz1 = Math.floor(triBounds[o+5] / CELL);
    if ((ix1 - ix0 + 1) * (iz1 - iz0 + 1) > 4096) continue;
    for (let ix = ix0; ix <= ix1; ix++) {
      const row = (ix - ix0g) * nz;
      for (let iz = iz0; iz <= iz1; iz++) {
        const ci = row + (iz - iz0g);
        cellTris[cursor[ci]++] = ti;
      }
    }
  }
  const largeTris = Int32Array.from(largeList);
  let nWallTris = 0;
  for (let ti = 0; ti < nTris; ti++) if (Math.abs(triNormals[ti*3+1]) < 0.6) nWallTris++;
  return { tris, boxes, nTris, nBoxes, nHulls, nHullTris, nWallTris, triBounds, triNormals,
    grid: { CELL, offsets, cellTris, largeTris, ix0: ix0g, iz0: iz0g, nx, nz, cellCount: populated },
    candList: [], candStamp: new Int32Array(nTris), queryId: 0 };
}
// Collect triangle indices whose grid cells overlap the XZ box. Results are
// deduplicated per query in c.candList (valid until the next call).
function collectTrisInBox(x0, z0, x1, z1) {
  const c = state.collision;
  const list = c.candList;
  list.length = 0;
  if (!c.grid) {
    for (let ti = 0; ti < c.nTris; ti++) list.push(ti);
    return list;
  }
  const q = ++c.queryId, stamp = c.candStamp;
  const g = c.grid, CELL = g.CELL;
  let ix0 = Math.floor(x0 / CELL), ix1 = Math.floor(x1 / CELL);
  let iz0 = Math.floor(z0 / CELL), iz1 = Math.floor(z1 / CELL);
  if (ix0 < g.ix0) ix0 = g.ix0; if (ix1 >= g.ix0 + g.nx) ix1 = g.ix0 + g.nx - 1;
  if (iz0 < g.iz0) iz0 = g.iz0; if (iz1 >= g.iz0 + g.nz) iz1 = g.iz0 + g.nz - 1;
  const offs = g.offsets, ct = g.cellTris;
  for (let ix = ix0; ix <= ix1; ix++) {
    const row = (ix - g.ix0) * g.nz;
    for (let iz = iz0; iz <= iz1; iz++) {
      const ci = row + (iz - g.iz0);
      const e = offs[ci + 1];
      for (let k = offs[ci]; k < e; k++) {
        const ti = ct[k];
        if (stamp[ti] !== q) { stamp[ti] = q; list.push(ti); }
      }
    }
  }
  const lt = g.largeTris;
  for (let k = 0; k < lt.length; k++) {
    const ti = lt[k];
    if (stamp[ti] !== q && triPassesBox(c, ti, x0, z0, x1, z1)) { stamp[ti] = q; list.push(ti); }
  }
  return list;
}
function triPassesBox(c, ti, x0, z0, x1, z1) {
  const b = ti * 6, tb = c.triBounds;
  return !(tb[b + 3] < x0 || tb[b] > x1 || tb[b + 5] < z0 || tb[b + 2] > z1);
}
// Highest walkable surface at (x,z) not above maxTop: all collision triangles
// (brushes + bodyless render fallback) plus tops of cooked OBBs.
function querySupport(x, z, maxTop, radius = 18) {
  const c = state.collision;
  if (!c) return null;
  let best = -Infinity;
  const tris = c.tris, nrm = c.triNormals, tb = c.triBounds;
  const list = collectTrisInBox(x - radius, z - radius, x + radius, z + radius);
  for (let k = 0; k < list.length; k++) {
    const ti = list[k];
    // walkable floor/ramp: up-facing enough (base WalkableFloorZ 0.6; allow
    // ramps/uneven props down to |ny| 0.5, ignore vertical walls/grass blades)
    if (Math.abs(nrm[ti*3+1]) < 0.5) continue;
    const bi = ti * 6;
    if (x + radius < tb[bi] || x - radius > tb[bi+3] || z + radius < tb[bi+2] || z - radius > tb[bi+5]) continue;
    const t = ti * 9;
    const ax = tris[t], ay = tris[t+1], az = tris[t+2];
    const bx = tris[t+3], by = tris[t+4], bz = tris[t+5];
    const cx = tris[t+6], cy = tris[t+7], cz = tris[t+8];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
    const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    const w = 1 - u - v;
    if (u < -0.02 || v < -0.02 || w < -0.02) continue;
    const y = u * ay + v * by + w * cy;
    if (y <= maxTop && y > best) best = y;
  }
  for (let bi = 0, bn = c.boxes.length; bi < bn; bi++) {
    const o = c.boxes[bi];
    if (o.y1 > maxTop || o.y1 <= best) continue;
    if (o.hx < 20 || o.hz < 20) continue;
    const dx = x - o.cx, dz = z - o.cz;
    const u = dx * o.axx + dz * o.axz, v = dx * o.bxx + dz * o.bxz;
    if (Math.abs(u) <= o.hx + radius && Math.abs(v) <= o.hz + radius) best = o.y1;
  }
  return best > -Infinity ? best : null;
}
// Resolve horizontal overlap of the pawn circle (radius 25) against cooked OBBs
// whose vertical span intersects the pawn body (feet..feet+130). Boxes whose
// top is within step-up range are stepped onto, not treated as walls.
const PAWN_RADIUS = 25, PAWN_HEIGHT = 130, STEP_UP = 70;
function resolveWorldXZ(obj, feetY) {
  const c = state.collision;
  if (!c) return;
  if (obj === state.goat) state.wallContact = null;
  let x = obj.x, z = obj.z;
  const topLimit = feetY + STEP_UP;
  const head = feetY + PAWN_HEIGHT;
  for (let iter = 0; iter < 3; iter++) {
    let pushed = false;
    for (let bi = 0, bn = c.boxes.length; bi < bn; bi++) {
      const o = c.boxes[bi];
      if (o.y1 <= topLimit || o.y0 >= head) continue;
      const dx = x - o.cx, dz = z - o.cz;
      let u = dx * o.axx + dz * o.axz;
      let v = dx * o.bxx + dz * o.bxz;
      const cu = Math.max(-o.hx, Math.min(o.hx, u));
      const cv = Math.max(-o.hz, Math.min(o.hz, v));
      const du = u - cu, dv = v - cv;
      const d2 = du * du + dv * dv;
      if (d2 >= PAWN_RADIUS * PAWN_RADIUS) continue;
      let pu, pv, pen;
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        pen = PAWN_RADIUS - d;
        pu = du / d; pv = dv / d;
      } else {
        // center inside the OBB: push out through the nearest face
        const puIn = o.hx - Math.abs(u), pvIn = o.hz - Math.abs(v);
        if (puIn < pvIn) { pu = u >= 0 ? 1 : -1; pv = 0; pen = puIn + PAWN_RADIUS; }
        else { pu = 0; pv = v >= 0 ? 1 : -1; pen = pvIn + PAWN_RADIUS; }
      }
      // local push (pu along axis A, pv along axis B) -> world xz
      const wnx = pu * o.axx + pv * o.bxx, wnz = pu * o.axz + pv * o.bxz;
      x += wnx * pen;
      z += wnz * pen;
      const wl = Math.hypot(wnx, wnz) || 1;
      recordWallContact(c, obj, x, z, feetY, wnx / wl, wnz / wl, 0, o.y1, pen, 'box');
      state.collisionHits++;
      pushed = true;
    }
    // Bodyless meshes + brush walls/ramps: push the pawn circle out of any
    // non-walkable triangle surface across the blocking vertical band.
    const list = collectTrisInBox(x - PAWN_RADIUS, z - PAWN_RADIUS, x + PAWN_RADIUS, z + PAWN_RADIUS);
    const tris = c.tris, nrm = c.triNormals, tb = c.triBounds;
    for (let k = 0; k < list.length; k++) {
      const ti = list[k];
      const ny = Math.abs(nrm[ti*3+1]);
      if (ny >= 0.6) continue; // walkable floor/ramp, not a wall
      const bi = ti * 6;
      if (x + PAWN_RADIUS < tb[bi] || x - PAWN_RADIUS > tb[bi+3] ||
          z + PAWN_RADIUS < tb[bi+2] || z - PAWN_RADIUS > tb[bi+5] ||
          head <= tb[bi+1] || topLimit >= tb[bi+4]) continue;
      const t = ti * 9;
      const ax = tris[t], az = tris[t+2];
      const bx = tris[t+3], bz = tris[t+5];
      const cx = tris[t+6], cz = tris[t+8];
      // closest point on triangle in XZ (robust for vertical planes whose
      // XZ projection is a degenerate line segment)
      const area2 = (bx-ax)*(cz-az) - (cx-ax)*(bz-az);
      let inside = false;
      if (Math.abs(area2) > 1e-3) {
        const s1 = (bx-ax)*(z-az) - (bz-az)*(x-ax);
        const s2 = (cx-bx)*(z-bz) - (cz-bz)*(x-bx);
        const s3 = (ax-cx)*(z-cz) - (az-cz)*(x-cx);
        const hasNeg = s1 < 0 || s2 < 0 || s3 < 0;
        const hasPos = s1 > 0 || s2 > 0 || s3 > 0;
        inside = !(hasNeg && hasPos);
      }
      let qx = ax, qz = az;
      if (!inside) {
        let bestD = Infinity;
        for (let e = 0; e < 3; e++) {
          const ex = e === 0 ? ax : (e === 1 ? bx : cx);
          const ez = e === 0 ? az : (e === 1 ? bz : cz);
          const fx = e === 0 ? bx : (e === 1 ? cx : ax);
          const fz = e === 0 ? bz : (e === 1 ? cz : az);
          const ex2 = fx - ex, ez2 = fz - ez;
          const el2 = ex2*ex2 + ez2*ez2;
          let t = el2 > 1e-9 ? ((x - ex) * ex2 + (z - ez) * ez2) / el2 : 0;
          if (t < 0) t = 0; else if (t > 1) t = 1;
          const px2 = ex + ex2 * t, pz2 = ez + ez2 * t;
          const dd = (x - px2) * (x - px2) + (z - pz2) * (z - pz2);
          if (dd < bestD) { bestD = dd; qx = px2; qz = pz2; }
        }
      }
      let pnx, pnz, pen;
      if (inside) {
        let nx = nrm[ti*3], nz = nrm[ti*3+2];
        const nl = Math.hypot(nx, nz);
        if (nl < 1e-4) continue;
        nx /= nl; nz /= nl;
        const side = (x - ax) * nx + (z - az) * nz;
        const sgn = side >= 0 ? 1 : -1;
        pnx = nx * sgn; pnz = nz * sgn; pen = PAWN_RADIUS;
      } else {
        const dx = x - qx, dz = z - qz;
        const d2p = dx*dx + dz*dz;
        if (d2p >= PAWN_RADIUS * PAWN_RADIUS) continue;
        const d = Math.sqrt(d2p);
        if (d < 1e-5) continue;
        pnx = dx / d; pnz = dz / d; pen = PAWN_RADIUS - d;
      }
      x += pnx * pen; z += pnz * pen;
      recordWallContact(c, obj, x, z, feetY, pnx, pnz, Math.abs(nrm[ti*3+1]), tb[bi+4], pen, 'tri');
      if (obj.vx !== undefined) {
        const vn = obj.vx * pnx + obj.vz * pnz;
        if (vn < 0) { obj.vx -= vn * pnx; obj.vz -= vn * pnz; }
      }
      state.collisionHits++;
      pushed = true;
    }
    if (!pushed) break;
  }
  obj.x = x; obj.z = z;
}
// Build the authentic dynamic-prop draw list using the same cooked material
// graph as static actors: per-actor vertex lightmaps / lightmap bindings,
// dominant-sun shadow atlas, normal/detail maps, specular, and env lighting.
// Positions/normals/tangents stay mesh-local; the per-frame model matrix applies
// the exact cooked transform plus any physics displacement/rotation.
function buildPropDraws(a, p, mesh) {
  const draws = [];
  if (!a) return draws;
  const atlas = scene.header.lmAtlas || null;
  const texByName = textures.byName || {};
  const lmuv = mesh.lmUvData || mesh.uvData;
  const vc = mesh.vcount;
  let vlmData = null;
  if (a.vlm && scene.buf) {
    const bytes = new Uint8Array(scene.buf, scene.base + a.vlm.off, a.vlm.count * 7);
    vlmData = {
      A: bytes.subarray(0, a.vlm.count * 3),
      B: bytes.subarray(a.vlm.count * 3, a.vlm.count * 6),
      S: bytes.subarray(a.vlm.count * 6, a.vlm.count * 7),
      count: a.vlm.count,
    };
  }
  for (let si = 0; si < mesh.subs.length; si++) {
    const sm = mesh.subs[si];
    const m = (a.mats && (a.mats[si] || a.mats[0])) || {};
    const subLm = a.subLm && a.subLm[si] ? a.subLm[si] : a.lm;
    const cell = subLm && atlas ? atlas.cells[subLm.avg] : null;
    const useLm = !!(cell && !vlmData);
    const shName = subLm ? subLm.sh : null;
    const shCell = shName && atlas ? atlas.cells[shName] : null;
    const useSh = !!(shCell && !vlmData);
    const lmu = new Float32Array(vc * 2), ls0 = new Float32Array(vc * 3), ls1 = new Float32Array(vc * 3);
    const cellA = new Float32Array(vc * 4), shu = new Float32Array(vc * 2), shcell = new Float32Array(vc * 4);
    const AW = atlas ? atlas.w : 1, AH = atlas ? atlas.h : 1;
    const SW = (atlas && atlas.shadowW) || 1, SH = (atlas && atlas.shadowH) || 1;
    const csx = subLm ? subLm.cs[0] : 1, csy = subLm ? subLm.cs[1] : 1;
    const cbx = subLm ? subLm.cb[0] : 0, cby = subLm ? subLm.cb[1] : 0;
    const s0 = subLm ? subLm.s0 : [0, 0, 0], s1 = subLm ? subLm.s1 : [0, 0, 0];
    const scsx = subLm && subLm.shcs ? subLm.shcs[0] : 1, scsy = subLm && subLm.shcs ? subLm.shcs[1] : 1;
    const scbx = subLm && subLm.shcb ? subLm.shcb[0] : 0, scby = subLm && subLm.shcb ? subLm.shcb[1] : 0;
    for (let i = 0; i < vc; i++) {
      if (vlmData && i < vlmData.count) {
        ls0[i*3] = vlmData.A[i*3] / 255; ls0[i*3+1] = vlmData.A[i*3+1] / 255; ls0[i*3+2] = vlmData.A[i*3+2] / 255;
        ls1[i*3] = vlmData.B[i*3] / 255; ls1[i*3+1] = vlmData.B[i*3+1] / 255; ls1[i*3+2] = vlmData.B[i*3+2] / 255;
        cellA[i*4] = vlmData.S[i] / 255;
      } else if (useLm) {
        const au = lmuv[i*2], av = lmuv[i*2+1];
        let lx = au * csx + cbx, ly = csy * (1.0 - av) + cby;
        lx = lx < 0 ? 0 : (lx > 1 ? 1 : lx); ly = ly < 0 ? 0 : (ly > 1 ? 1 : ly);
        lmu[i*2] = (cell[0] + lx * cell[2]) / AW;
        lmu[i*2+1] = (cell[1] + ly * cell[3]) / AH;
        ls0[i*3] = s0[0]; ls0[i*3+1] = s0[1]; ls0[i*3+2] = s0[2];
        ls1[i*3] = s1[0]; ls1[i*3+1] = s1[1]; ls1[i*3+2] = s1[2];
        cellA[i*4] = cell[0] / AW; cellA[i*4+1] = cell[1] / AH;
        cellA[i*4+2] = (cell[0] + cell[2]) / AW; cellA[i*4+3] = (cell[1] + cell[3]) / AH;
      }
      if (useSh && shCell) {
        const au = lmuv[i*2], av = lmuv[i*2+1];
        let sx = au * scsx + scbx, sy = scsy * (1.0 - av) + scby;
        sx = sx < 0 ? 0 : (sx > 1 ? 1 : sx); sy = sy < 0 ? 0 : (sy > 1 ? 1 : sy);
        shu[i*2] = (shCell[0] + sx * shCell[2]) / SW;
        shu[i*2+1] = (shCell[1] + sy * shCell[3]) / SH;
        shcell[i*4] = shCell[0] / SW; shcell[i*4+1] = shCell[1] / SH;
        shcell[i*4+2] = (shCell[0] + shCell[2]) / SW; shcell[i*4+3] = (shCell[1] + shCell[3]) / SH;
      }
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    for (const [loc, buf, size, type, norm] of mesh.arrays) {
      if (loc === 3) continue; // computed atlas-space lightmap UVs below
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, type || gl.FLOAT, !!norm, 0, 0);
    }
    const bindF = (loc, arr, size) => {
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bindF(3, lmu, 2); bindF(4, ls0, 3); bindF(5, ls1, 3);
    bindF(7, cellA, 4); bindF(8, shu, 2); bindF(9, shcell, 4);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sm.ibo);
    gl.bindVertexArray(null);
    const env = (a.src !== undefined && scene.header.env) ? (scene.header.env[String(a.src)] || null) : null;
    draws.push({
      vao, count: sm.count, type: sm.type,
      color: p.color || [1, 1, 1], tex: p.tex, uvScale: p.uvScale || [1, 1],
      additive: false, masked: false, shade: 1.0, opacity: 1.0,
      reflTex: null, reflMode: 0.0, reflScale: [0, 0, 0],
      specColor: p.specColor || [0, 0, 0], specPow: p.specPow !== undefined ? p.specPow : 15.0,
      emissive: m.em ? [m.em[0], m.em[1], m.em[2]] : [0, 0, 0],
      normalTex: m.ntex ? (texByName[m.ntex] || null) : null,
      detailTex: m.dtex ? (texByName[m.dtex] || null) : null,
      normalScale: m.nuv || [1, 1], detailScale: m.duv || [3, 3],
      receivesSun: env ? 1.0 : 0.0, env, vlm: !!vlmData, hasShadow: useSh,
      sunRel: a.sunRel !== undefined ? a.sunRel : 1.0,
      lighting: vlmData ? 'vlm' : (useLm ? 'lightmap' : 'basic'),
    });
  }
  return draws;
}
function initPhysicsProps(defs) {
  // Desk objects (paperboxes, papers, Thermos_02, Tools_Book_02) are giant
  // static room props in this level and must not spin or move when the goat
  // walks near them. Leave them rendered statically in the scene.
  state.authoredPropActorIdx = new Set();
  physicsProps = [];
  state.physicsBodies = 0;
  state.authoredPhysicsProps = [];
}
function updatePhysics(dt) {
  // No movable desk props to simulate.
}
// authored movement and jump constants: JumpZ 650, WorldGravityZ -750,
// walk 500, sprint 1200, accel 1175, reverse accel 425, AirControl 0.4,
// AirSpeed 2000, ground friction 8, slow velocity 10, terminal 4000.
// realized pawn gravity is 2 x GetGravityZ() = 1500 u/s^2: UE3 APawn::physFalling
// recomputes stored velocity from the sub-step average and doubles each gravity
// increment on both rises and falls. jump apex 650^2/(2*1500)=140.83 u, air
// time 0.8667 s. physx rigid bodies (ragdoll) use RBGravityZ once per step (-750).
const JUMP_Z = 650, GRAVITY_Z = 750, PAWN_GRAVITY_Z = 2 * GRAVITY_Z, TERMINAL_VELOCITY = 4000;
// the Launchpad pawn disables multi-jump (MultiJumpRemaining=0), so Space is
// single-jump only.
const MAX_MULTI_JUMP = 0, MULTI_JUMP_BOOST = 100, DOUBLE_JUMP_THRESHOLD = 500;
const WALK_SPEED = 500, SPRINT_SPEED = 1200, GROUND_ACCEL = 1175, REVERSE_ACCEL = 425;
const AIR_CONTROL = 0.4, AIR_ACCEL = GROUND_ACCEL * AIR_CONTROL, AIR_SPEED = 2000;
const GROUND_FRICTION = 8, SLOW_VELOCITY = 10;
// authored wall-run defaults: run speed 750, wall jump Z 1000, min wall-run Z
// -100, wall-run Z 300, boost Z 200, max wall normal Z 0.8, min normal Z -0.1,
// max wall-run dot 0.25. the wall-run animation uses the looping Sprint sequence
// leaning via wall-normal dots; landing clears ready-to-wall-run and jumping
// arms it so wall running starts on contact and exits on loss, top-out, timeout,
// or Space wall-jump.
const WALLRUN = {
  minNormalZ: -0.1, maxNormalZ: 0.8,
  minWallRunZ: -100, maxWallRunDot: 0.25, thresholdWallRunDot: 0,
  runSpeed: 750, wallRunZ: 300, wallRunBoostZ: 200, wallJumpZ: 1000,
  maxTime: 2.5, minApproach: 90, cooldown: 0.12,
};
// pawn turn interpolation follows RInterpTo with speed 5.0 (current + (target -
// current) * min(1, dt * 5)). forward speed decays from sprint 1200 back to
// walk 500 with FInterpTo speed 10 and snaps below 1.
const PAWN_TURN_INTERP_SPEED = 5.0;
const GROUND_DECEL_INTERP_SPEED = 10.0;
// landing impact rules: orientation fails if horizontal speed > 700 and the
// forward axis faces > 60 deg away from the camera; otherwise speed > 1780
// ragdolls unless a jump press while falling occurred < 0.2 s before impact.
const RAGDOLL_LAND_SPEED = 1780, PERFECT_LANDING_JUMP_TIME = 0.20000000298023224;
// manual ragdoll launch ($Q / touch button) leaves along the current look
// direction even from standstill with an upward hop; WASD/touch steer the
// airborne body with air-control acceleration. auto impact ragdolls inherit the
// pre-impact velocity.
const RAGDOLL_LAUNCH_SPEED = 500, RAGDOLL_LAUNCH_UP = 260;
const RAGDOLL_AIR_CONTROL_ACCEL = GROUND_ACCEL * AIR_CONTROL;
function recordPerfectLandingAttempt(g) {
  if (g.grounded || !(g.vy < 0)) return;
  if (!((state.pawnTime - state.triedJumpTime) > 3 || !state.triedPerfectLanding)) return;
  state.triedPerfectLanding = true;
  state.triedJumpTime = state.pawnTime;
}
// UE3 RInterpTo on yaw: shortest angular difference, scaled by
// min(1, dt * mPawnTurnInterpSpeed); no angular snap.
function turnGoatToward(g, targetYaw, dt) {
  let diff = targetYaw - g.yaw;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const alpha = Math.min(1, dt * PAWN_TURN_INTERP_SPEED);
  g.yaw += diff * alpha;
  while (g.yaw > Math.PI) g.yaw -= Math.PI * 2;
  while (g.yaw < -Math.PI) g.yaw += Math.PI * 2;
}
// APawn::ApplyVelocityBraking ported verbatim from the validated base-game
// controller (goatpad/repo/3d/player.js): substeps <=0.03 s, removes
// 2 * v * step * GroundFriction per axis, averages the resulting velocity over
// the tick, and snaps to zero below SLOWVELOCITY or if it would reverse.
const _brakeOut = [0, 0];
function brakeGroundVelocity(vx, vz, dt) {
  const oldx = vx, oldz = vz;
  let sx = 0, sz = 0, remaining = dt;
  while (remaining > 0) {
    const step = Math.min(remaining, 0.03);
    remaining -= step;
    vx -= 2 * vx * step * GROUND_FRICTION;
    vz -= 2 * vz * step * GROUND_FRICTION;
    if (vx * oldx + vz * oldz > 0) {
      sx += step * vx / dt;
      sz += step * vz / dt;
    }
  }
  const sizeSquared = sx * sx + sz * sz;
  if (oldx * sx + oldz * sz < 0 || sizeSquared < SLOW_VELOCITY * SLOW_VELOCITY) {
    _brakeOut[0] = 0; _brakeOut[1] = 0;
  } else {
    _brakeOut[0] = sx; _brakeOut[1] = sz;
  }
  return _brakeOut;
}
// Authored Goat_AnimTree UDKAnimBlendByFall (GoatGame.u export 15396):
// PreLandTime 0.1 s with the published *1.5 look-ahead; ChildBlendTimes
// [Up/Jump 0.1, Down/JumpIdle 1.0, PreLand 0.1, Land 0.1]; Land clip 0.3333 s.
const PRELAND_TIME = 0.10000000149011612, PRELAND_LOOKAHEAD = 1.5;
const FALL_BLEND = { Jump: 0.1, JumpIdle: 1.0, PreLand: 0.1, Land: 0.1, Falling: 0.2, Ram: 0.1 };
const HEADBUTT_DURATION = 0.5067;
const HEADBUTT_HIT_AT = 0.16;
const HEADBUTT_IMPULSE = 800;
function triggerHeadbutt(source) {
  if (state.ragdoll || (state.ragdollCtl && state.ragdollCtl.active)) return false;
  if (state.headbuttRemain > 0) return false;
  state.headbuttRemain = HEADBUTT_DURATION;
  state.headbuttHitDone = false;
  state.inputEvents.push({ type: 'headbutt', source: source || 'touch', t: performance.now() });
  return true;
}
function performHeadbuttImpact() {
  const g = state.goat;
  const fx = Math.sin(g.yaw), fz = Math.cos(g.yaw);
  const hx = g.x + fx * 55, hz = g.z + fz * 55, hy = state.groundY + g.y + 65;
  for (let i = 0; i < physicsProps.length; i++) {
    const p = physicsProps[i];
    const dx = p.x - hx, dy = p.y - hy, dz = p.z - hz;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < (p.r || 30) + 140) {
      p.vx = (p.vx || 0) + fx * HEADBUTT_IMPULSE;
      p.vz = (p.vz || 0) + fz * HEADBUTT_IMPULSE;
      p.vy = (p.vy || 0) + 320;
    }
  }
}
const LAND_HOLD = 0.3333333432674408;
// after 1.5 s airborne while descending, the looping `Falling` clip replaces
// JumpIdle with a 0.2 s crossfade until landing is imminent.
const FREE_FALL_SECONDS = 1.5, FREE_FALL_CLIP = 'Falling';
function setGoatClip(g, clip, now) {
  if (g.clip !== clip) {
    state.fallTransitions.push({ t: +now.toFixed(1), from: g.clip, to: clip, y: +g.y.toFixed(1), vy: +g.vy.toFixed(1), grounded: !!g.grounded });
    if (state.fallTransitions.length > 128) state.fallTransitions.shift();
  }
  g.clip = clip;
}
// wall-run orientation builds an orthonormal body basis: body-up aligns with
// the contact wall normal (away from the wall), body-forward follows travel
// projected onto the wall plane (tangent + vertical climb), body-right =
// forward x up, blended in/out for enter, top-out, wall-jump, landing and exit.
// do not snap; ragdoll clears the wall basis immediately.
function updateWallRunBasis(g, dt) {
  const wb = g.wallBasis;
  if (!wb) return;
  if (state.ragdoll) {
    wb.blend = 0;
  } else if (g.wallRun) {
    let nx = g.wrNx || 0, nz = g.wrNz || 0;
    const nl = Math.hypot(nx, nz);
    if (nl > 1e-5) { nx /= nl; nz /= nl; } else { nx = 0; nz = 1; }
    wb.tux = nx; wb.tuy = 0; wb.tuz = nz;
    const tx = -nz, tz = nx;
    const vt = (g.vx || 0) * tx + (g.vz || 0) * tz;
    let fx = tx * vt, fy = g.vy || 0, fz = tz * vt;
    let fl = Math.hypot(fx, fy, fz);
    if (fl < 1) {
      // Degenerate horizontal motion: face up the wall or keep current yaw
      // projected along the wall tangent, never leaving the wall plane.
      if (Math.abs(fy) > 1) { fx = 0; fz = 0; fy = fy >= 0 ? 1 : -1; fl = 1; }
      else {
        const gy = Math.sin(g.yaw), gz = Math.cos(g.yaw);
        const sgn = (gy * tx + gz * tz) >= 0 ? 1 : -1;
        fx = tx * sgn; fy = 0; fz = tz * sgn; fl = 1;
      }
    }
    fx /= fl; fy /= fl; fz /= fl;
    const d = fx * nx + fz * nz;
    fx -= nx * d; fz -= nz * d;
    const fl2 = Math.hypot(fx, fy, fz) || 1;
    wb.tfx = fx / fl2; wb.tfy = fy / fl2; wb.tfz = fz / fl2;
    wb.blend = Math.min(1, wb.blend + dt * 16);
  } else {
    wb.blend = Math.max(0, wb.blend - dt * 12);
  }
  const w = wb.blend;
  if (w <= 0) {
    const f0x = Math.sin(g.yaw), f0z = Math.cos(g.yaw);
    wb.ux = 0; wb.uy = 1; wb.uz = 0;
    wb.fx = f0x; wb.fy = 0; wb.fz = f0z;
    wb.rx = -f0z; wb.ry = 0; wb.rz = f0x;
    return;
  }
  // Blend upright orientation (yaw) with wall target, then re-orthonormalize.
  let ux = wb.tux * w, uy = 1 - w, uz = wb.tuz * w;
  let ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
  let fx = Math.sin(g.yaw) * (1 - w) + wb.tfx * w;
  let fy = wb.tfy * w;
  let fz = Math.cos(g.yaw) * (1 - w) + wb.tfz * w;
  let fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
  const d = fx * ux + fy * uy + fz * uz;
  fx -= ux * d; fy -= uy * d; fz -= uz * d;
  fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
  let rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux;
  const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
  wb.ux = ux; wb.uy = uy; wb.uz = uz;
  wb.fx = fx; wb.fy = fy; wb.fz = fz;
  wb.rx = rx; wb.ry = ry; wb.rz = rz;
}
function resetWallBasis(g) {
  const wb = g.wallBasis;
  if (!wb) return;
  wb.blend = 0;
  wb.ux = 0; wb.uy = 1; wb.uz = 0;
  wb.fx = Math.sin(g.yaw || 0); wb.fy = 0; wb.fz = Math.cos(g.yaw || 0);
  wb.rx = -wb.fz; wb.ry = 0; wb.rz = wb.fx;
}
// ---------- Launchpad overhead soundboard mode + smooth GTA-style swoop ----------
const BOARD_CENTER = [13380, 32, 16968];
const BOARD_UP = [-1, 0, 0]; // aligns MELODY / FX / GOAT SOUL labels right-side-up
// Exact world position of the circular Coffee Stain logo printed on the
// bottom-right bezel of GoatPad_Base (UV u=0.916, v_img=0.964).
const BOARD_LOGO_POS = [16116.7, 25, 14618.3];
const BOARD_LOGO_RADIUS = 132.4;
// Authentic cooked PlayerStart_2 height from Level_MMO_Launchpad.goat (spawn.js).
const PLAYER_START_Y = 10391.7236328125;

function computeBoardCamera(w, h, outEye, outTarget, outUp) {
  const aspect = w / Math.max(1, h);
  const vfov = state.vfov;
  const hfov = 2 * Math.atan(Math.tan(vfov * 0.5) * aspect);
  // With up = (-1,0,0), X runs vertically (span ~6400 incl. Thermos) and Z runs horizontally (~5800).
  const spanV = 6750, spanH = 5950;
  const needH = Math.max(
    (spanV * 0.54) / Math.tan(vfov * 0.5),
    (spanH * 0.54) / Math.tan(hfov * 0.5)
  );
  // Slight 5 deg tilt so 3D keycap bevels and glowing depth read subtly.
  outTarget[0] = BOARD_CENTER[0];
  outTarget[1] = BOARD_CENTER[1];
  outTarget[2] = BOARD_CENTER[2];
  outEye[0] = BOARD_CENTER[0] + needH * 0.085;
  outEye[1] = BOARD_CENTER[1] + needH;
  outEye[2] = BOARD_CENTER[2];
  outUp[0] = BOARD_UP[0]; outUp[1] = BOARD_UP[1]; outUp[2] = BOARD_UP[2];
}

// Convert a camera pose (eye, target, up) into a unit camera-to-world quaternion
// so swoop transitions SLERP orientation cleanly with zero gimbal roll or snap.
function basisToQuat(eye, target, up) {
  let bx = eye[0] - target[0], by = eye[1] - target[1], bz = eye[2] - target[2];
  const bl = Math.hypot(bx, by, bz) || 1; bx /= bl; by /= bl; bz /= bl;
  let rx = up[1] * bz - up[2] * by, ry = up[2] * bx - up[0] * bz, rz = up[0] * by - up[1] * bx;
  let rl = Math.hypot(rx, ry, rz);
  if (rl < 1e-6) {
    rx = -bz; ry = 0; rz = bx; rl = Math.hypot(rx, ry, rz) || 1;
  }
  rx /= rl; ry /= rl; rz /= rl;
  const ux = by * rz - bz * ry, uy = bz * rx - bx * rz, uz = bx * ry - by * rx;
  // Rotation matrix columns: [R, up, B]
  const m00 = rx, m01 = ux, m02 = bx;
  const m10 = ry, m11 = uy, m12 = by;
  const m20 = rz, m21 = uz, m22 = bz;
  const tr = m00 + m11 + m22;
  let qx, qy, qz, qw;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    qw = 0.25 * s; qx = (m21 - m12) / s; qy = (m02 - m20) / s; qz = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    qw = (m21 - m12) / s; qx = 0.25 * s; qy = (m01 + m10) / s; qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    qw = (m02 - m20) / s; qx = (m01 + m10) / s; qy = 0.25 * s; qz = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    qw = (m10 - m01) / s; qx = (m02 + m20) / s; qy = (m12 + m21) / s; qz = 0.25 * s;
  }
  const ql = Math.hypot(qx, qy, qz, qw) || 1;
  return [qx / ql, qy / ql, qz / ql, qw / ql];
}

function quatSlerp(a, b, t) {
  let bx = b[0], by = b[1], bz = b[2], bw = b[3];
  let dot = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (dot < 0) { dot = -dot; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  if (dot > 0.9995) {
    const x = a[0] + t * (bx - a[0]), y = a[1] + t * (by - a[1]);
    const z = a[2] + t * (bz - a[2]), w = a[3] + t * (bw - a[3]);
    const l = Math.hypot(x, y, z, w) || 1;
    return [x / l, y / l, z / l, w / l];
  }
  const theta0 = Math.acos(Math.max(-1, Math.min(1, dot)));
  const sin0 = Math.sin(theta0);
  const s0 = Math.sin((1 - t) * theta0) / sin0;
  const s1 = Math.sin(t * theta0) / sin0;
  return [s0 * a[0] + s1 * bx, s0 * a[1] + s1 * by, s0 * a[2] + s1 * bz, s0 * a[3] + s1 * bw];
}

function quatToForwardUp(q, outFwd, outUp) {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  // Column 1 = U, Column 2 = B => forward = -B
  outUp[0] = 2 * (x * y - w * z);
  outUp[1] = 1 - 2 * (x * x + z * z);
  outUp[2] = 2 * (y * z + w * x);
  outFwd[0] = -2 * (x * z + w * y);
  outFwd[1] = -2 * (y * z - w * x);
  outFwd[2] = -(1 - 2 * (x * x + y * y));
}

function projectBoardGoatBadge(vp, eye) {
  const badge = document.getElementById('boardGoatBadge');
  if (!badge) return;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const projPt = (px, py, pz) => {
    const rx = px - eye[0], ry = py - eye[1], rz = pz - eye[2];
    const cx = vp[0] * rx + vp[4] * ry + vp[8] * rz + vp[12];
    const cy = vp[1] * rx + vp[5] * ry + vp[9] * rz + vp[13];
    const cw = vp[3] * rx + vp[7] * ry + vp[11] * rz + vp[15];
    if (cw <= 1e-4) return null;
    return [(cx / cw * 0.5 + 0.5) * rect.width + rect.left, (0.5 - cy / cw * 0.5) * rect.height + rect.top];
  };
  const c = projPt(BOARD_LOGO_POS[0], BOARD_LOGO_POS[1], BOARD_LOGO_POS[2]);
  const e = projPt(BOARD_LOGO_POS[0], BOARD_LOGO_POS[1], BOARD_LOGO_POS[2] + BOARD_LOGO_RADIUS);
  if (!c || !e) return;
  const d = Math.max(22, Math.min(64, Math.hypot(e[0] - c[0], e[1] - c[1]) * 2.0));
  badge.style.left = c[0].toFixed(1) + 'px';
  badge.style.top = c[1].toFixed(1) + 'px';
  badge.style.width = d.toFixed(1) + 'px';
  badge.style.height = d.toFixed(1) + 'px';
}

function pickBoardPad(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
  const eye = [0, 0, 0], target = [0, 0, 0], upRef = [0, 0, 0];
  computeBoardCamera(rect.width, rect.height, eye, target, upRef);
  let fx = target[0] - eye[0], fy = target[1] - eye[1], fz = target[2] - eye[2];
  const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
  let rx = fy * upRef[2] - fz * upRef[1], ry = fz * upRef[0] - fx * upRef[2], rz = fx * upRef[1] - fy * upRef[0];
  const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
  const ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx;
  const tanY = Math.tan(state.vfov * 0.5);
  const tanX = tanY * (rect.width / rect.height);
  const dx = fx + rx * ndcX * tanX + ux * ndcY * tanY;
  const dy = fy + ry * ndcX * tanX + uy * ndcY * tanY;
  const dz = fz + rz * ndcX * tanX + uz * ndcY * tanY;
  if (Math.abs(dy) < 1e-6) return null;
  const t = (38.0 - eye[1]) / dy;
  if (t <= 0) return null;
  return findPadAt(eye[0] + dx * t, eye[2] + dz * t);
}

function syncModeUI() {
  document.body.dataset.mode = state.appMode;
}

function startSwoopToGoat() {
  if (state.appMode !== 'board') return;
  ensureAudio();
  tryLockLandscape(true);
  const sw = state.swoop;
  computeBoardCamera(canvas.width || window.innerWidth, canvas.height || window.innerHeight, sw.fromEye, sw.fromTarget, sw.fromUp);
  sw.fromQuat = basisToQuat(sw.fromEye, sw.fromTarget, sw.fromUp);
  sw.active = true;
  sw.dir = 'in';
  sw.t = 0;
  sw.dur = 1.45;
  sw.released = false;
  // Spawn goat at the authentic cooked PlayerStart_2 sky-drop height (y = 10391.7)
  if (state.ragdollCtl) state.ragdollCtl.abort();
  state.ragdoll = false;
  const g = state.goat;
  g.x = scene && scene.header && scene.header.spawn ? scene.header.spawn[0] : 14321.0859375;
  g.z = scene && scene.header && scene.header.spawn ? scene.header.spawn[1] : 15374.7109375;
  state.supportTop = 24.295242309570312;
  state.groundY = 35.8;
  g.y = PLAYER_START_Y - state.groundY;
  g.vx = 0; g.vz = 0; g.vy = 0;
  g.grounded = false; g.wallRun = false; g.wrTime = 0; g.readyToWallRun = true;
  g.onPad = null;
  g.yaw = CAM_DEFAULT_YAW;
  g.clip = 'JumpIdle';
  resetWallBasis(g);
  state.fallState = 'falling'; state.fallAirElapsed = 0; state.landRemain = 0;
  state.camYaw = CAM_DEFAULT_YAW;
  state.camPitch = CAM_DEFAULT_PITCH;
  state.camDist = CAM_DEFAULT_DIST;
  const goalTarget = [g.x, state.groundY + g.y + state.camTargetYOff, g.z];
  const cp = Math.cos(state.camPitch), sp = Math.sin(state.camPitch);
  const fx = Math.sin(state.camYaw) * cp, fy = sp, fz = Math.cos(state.camYaw) * cp;
  sw.goalEye = [
    goalTarget[0] - fx * state.camDist,
    goalTarget[1] - fy * state.camDist,
    goalTarget[2] - fz * state.camDist,
  ];
  sw.goalQuat = basisToQuat(sw.goalEye, goalTarget, UP);
  state.appMode = 'swoop-in';
  syncModeUI();
}

function startSwoopToBoard() {
  if (state.appMode !== 'goat') return;
  const sw = state.swoop;
  const lc = state.lastCamera;
  sw.fromEye[0] = lc ? lc.eye[0] : camEye[0];
  sw.fromEye[1] = lc ? lc.eye[1] : camEye[1];
  sw.fromEye[2] = lc ? lc.eye[2] : camEye[2];
  sw.fromTarget[0] = lc ? lc.target[0] : camTarget[0];
  sw.fromTarget[1] = lc ? lc.target[1] : camTarget[1];
  sw.fromTarget[2] = lc ? lc.target[2] : camTarget[2];
  sw.fromUp[0] = 0; sw.fromUp[1] = 1; sw.fromUp[2] = 0;
  sw.fromQuat = basisToQuat(sw.fromEye, sw.fromTarget, sw.fromUp);
  sw.active = true;
  sw.dir = 'out';
  sw.t = 0;
  sw.dur = 1.25;
  sw.released = false;
  state.keyDown.clear();
  state.appMode = 'swoop-out';
  syncModeUI();
}

function setupModeSwitchButton() {
  syncModeUI();
  const badge = document.getElementById('boardGoatBadge');
  if (badge) {
    badge.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.appMode === 'board') startSwoopToGoat();
    });
  }
  const btn = document.getElementById('modeSwitchBtn');
  if (btn) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.appMode === 'goat') startSwoopToBoard();
    });
  }
  setupStyleToggle();
}

let _styleSwitching = false;
function syncStyleToggleUI(targetStyle = null) {
  const wrap = document.getElementById('styleToggle');
  if (!wrap) return;
  wrap.classList.toggle('loading', !!targetStyle);
  for (const b of wrap.querySelectorAll('button[data-style]')) {
    const s = b.dataset.style;
    const active = s === state.visualStyle;
    b.classList.toggle('active', active);
    b.classList.toggle('target', s === targetStyle);
    b.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
}
async function switchVisualStyle(nextStyle) {
  if (_styleSwitching || !state.ready || (nextStyle !== 'classic' && nextStyle !== 'remastered')) return;
  if (state.visualStyle === nextStyle) return;
  _styleSwitching = true;
  syncStyleToggleUI(nextStyle);
  try {
    let cached = _styleCache.get(nextStyle);
    if (!cached) {
      const isRm = nextStyle === 'remastered';
      const [ab, colAb, rmSet] = await Promise.all([
        fetchMaybeGz(isRm ? 'assets/remastered/scene.bin.gz' : 'assets/scene.bin'),
        fetchMaybeGz(isRm ? 'assets/remastered/collision.bin.gz' : 'assets/collision.bin'),
        isRm ? getRemasteredTexSet() : Promise.resolve(null),
      ]);
      const parsedScene = parseScene(ab);
      const lmPrefix = isRm ? 'assets/remastered/' : 'assets/';
      const lmP = Promise.all([
        loadTexShared(lmPrefix + 'lm_avg.webp', 0.0, false, false, [0,0,0,255], true),
        loadTexShared(lmPrefix + 'lm_dir.webp', 0.0, false, false, [255,255,255,255], true),
        loadTexShared(lmPrefix + 'lm_shadow.webp', 0.0, false, false, [255,255,255,255], true),
      ]);
      const texEntries = Object.entries(parsedScene.header.textures || {});
      const texP = Promise.all(texEntries.map(([name, path]) =>
        loadTexShared(resolveStyleTexUrl(path, nextStyle, rmSet), 0.0).then(t => [name, t])
      ));
      const propSet = new Set();
      let buckets = null;
      try {
        buckets = await startStaticBuildWorker(ab, propSet, null);
      } catch {
        buckets = self.StaticBuildCore.buildBuckets(parsedScene, propSet);
      }
      const [lmAtlases, texPairs] = await Promise.all([lmP, texP]);
      const collision = parseCollision(colAb);
      cached = { scene: parsedScene, buckets, lmAtlases, texPairs, collision };
      _styleCache.set(nextStyle, cached);
    }
    // Snapshot the outgoing frame onto #styleWipe right before swapping so we can
    // peel it away with a smooth diagonal scan-wipe revealing the live new scene!
    const wipeCanvas = document.getElementById('styleWipe');
    const wipeLine = document.getElementById('styleWipeLine');
    let wipeReady = false;
    if (wipeCanvas && wipeLine) {
      try {
        renderFrame(0);
        wipeCanvas.width = canvas.width;
        wipeCanvas.height = canvas.height;
        const ctx2d = wipeCanvas.getContext('2d');
        if (ctx2d) {
          ctx2d.drawImage(canvas, 0, 0);
          wipeCanvas.style.clipPath = 'inset(0 0 0 0)';
          wipeCanvas.style.display = 'block';
          wipeReady = true;
        }
      } catch {}
    }
    // Swap active scene, lightmaps, textures, static draws, and collision cleanly in one frame
    // while keeping Goat position, active Launchpad beats, and audio uninterrupted.
    for (const d of staticDraws) { if (d && d.vao) try { gl.deleteVertexArray(d.vao); } catch {} }
    for (const o of ledOverlayDraws) { if (o && o.draw && o.draw.vao) try { gl.deleteVertexArray(o.draw.vao); } catch {} }
    scene = cached.scene;
    textures.lm_avg = cached.lmAtlases[0];
    textures.lm_dir = cached.lmAtlases[1];
    textures.lm_shadow = cached.lmAtlases[2];
    if (!textures.byName) textures.byName = {};
    for (const [name, t] of cached.texPairs) textures.byName[name] = t;
    staticBuckets = cached.buckets;
    buildStaticDrawsFinish();
    state.collision = cached.collision;
    // Rebuild ragdoll collision delegate so the ragdoll solver uses the new style's
    // triangles and Desk/Launchpad solid slab boxes immediately.
    if (state.ragdollCollisionProxy) state.ragdollCollisionProxy.inner = buildRagdollCollision();
    if (state.ragdollCtl && typeof state.ragdollCtl.setCollision === 'function') {
      state.ragdollCtl.setCollision(state.collision);
    }
    // Re-seat goat onto the new style's collision surface so height or footprint
    // differences between Classic and Remastered props (speakers +390u, chair +464u,
    // sofa +500u, desk/monitors) never embed or drop the goat through geometry.
    if (state.appMode === 'goat') {
      const g = state.goat;
      const curFootY = state.groundY + (g.y || 0);
      const sampleSupport = (px, pz, maxY) => {
        let best = querySupport(px, pz, maxY, 36);
        const r = 22;
        for (const [ox, oz] of [[r,0],[-r,0],[0,r],[0,-r]]) {
          const s = querySupport(px + ox, pz + oz, maxY, 24);
          if (s !== null && (best === null || s > best)) best = s;
        }
        return best;
      };
      // Search up to +700u above current feet so taller Remastered props lift the goat cleanly on top.
      const newSup = sampleSupport(g.x, g.z, curFootY + 700);
      if (state.ragdoll && state.ragdollCtl && state.ragdollCtl.active) {
        const rb = state.ragdollCtl.rootBody();
        if (rb && newSup !== null && rb.position.y < newSup + 32) {
          const lift = (newSup + 40) - rb.position.y;
          const solver = state.ragdollCtl.solver;
          if (solver && solver.bodies) {
            for (const b of solver.bodies) {
              b.position.y += lift;
              if (b.velocity.y < 0) b.velocity.y = 0;
            }
          }
          state.supportTop = newSup;
          state.groundY = newSup + state.groundSupportOff;
        }
      } else if (newSup !== null) {
        const newGroundY = newSup + state.groundSupportOff;
        state.supportTop = newSup;
        state.groundY = newGroundY;
        if (newSup >= curFootY - 80) {
          // Surface is at or above current feet (e.g. taller Remastered prop): place cleanly on top.
          g.y = 0; g.vy = Math.max(0, g.vy || 0); g.grounded = true;
        } else {
          // Prop moved away underneath: preserve exact world altitude and fall naturally (never teleport).
          g.y = Math.max(0, curFootY - newGroundY);
          g.grounded = false;
        }
        resolveWorldXZ(g, state.supportTop + g.y + 17);
      }
    }
    state.visualStyle = nextStyle;
    try { localStorage.setItem('goatpad_style', nextStyle); } catch {}
    if (wipeReady && wipeCanvas && wipeLine) {
      const toRm = nextStyle === 'remastered';
      wipeLine.classList.toggle('to-classic', !toRm);
      wipeLine.style.display = 'block';
      const dur = 680;
      const tStart = performance.now();
      const skew = 10; // diagonal tilt in vw%
      const tickWipe = (now) => {
        const s = Math.max(0, Math.min(1, (now - tStart) / dur));
        // Smooth ease-in-out cubic
        const u = s < 0.5 ? 4 * s * s * s : 1 - Math.pow(-2 * s + 2, 3) / 2;
        if (toRm) {
          // Sweep left -> right: keep old frame on the right of the diagonal
          const xTop = -skew + u * (100 + skew * 2);
          const xBot = xTop - skew;
          wipeCanvas.style.clipPath = `polygon(${xTop}% 0%, 100% 0%, 100% 100%, ${xBot}% 100%)`;
          wipeLine.style.transform = `translateX(${(xTop - skew * 0.5).toFixed(2)}vw) rotate(6deg)`;
        } else {
          // Sweep right -> left: keep old frame on the left of the diagonal
          const xTop = 100 + skew - u * (100 + skew * 2);
          const xBot = xTop - skew;
          wipeCanvas.style.clipPath = `polygon(0% 0%, ${xTop}% 0%, ${xBot}% 100%, 0% 100%)`;
          wipeLine.style.transform = `translateX(${(xTop - skew * 0.5).toFixed(2)}vw) rotate(6deg)`;
        }
        wipeLine.style.opacity = String(Math.sin(s * Math.PI));
        if (s < 1) {
          requestAnimationFrame(tickWipe);
        } else {
          wipeCanvas.style.display = 'none';
          wipeCanvas.style.clipPath = '';
          wipeLine.style.display = 'none';
        }
      };
      requestAnimationFrame(tickWipe);
    }
  } catch (err) {
    console.error('switchVisualStyle failed', err);
  } finally {
    _styleSwitching = false;
    syncStyleToggleUI(null);
  }
}
function setupStyleToggle() {
  syncStyleToggleUI(null);
  const wrap = document.getElementById('styleToggle');
  if (!wrap) return;
  const isCompact = () => !!(window.matchMedia && window.matchMedia('(max-width: 700px), (pointer: coarse)').matches);
  for (const b of wrap.querySelectorAll('button[data-style]')) {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = (isCompact() && b.dataset.style === state.visualStyle)
        ? (state.visualStyle === 'classic' ? 'remastered' : 'classic')
        : b.dataset.style;
      switchVisualStyle(target);
    });
  }
}

function updateGame(dt) {
  // Keep visual thermos beat clock ticking in board and swoop modes while goat is held.
  if (state.appMode === 'board' || state.appMode === 'swoop-in' || state.appMode === 'swoop-out') {
    const now = performance.now();
    const BEAT_MS = 870.0000047683716;
    const stepIdx = Math.floor(Math.max(0, now - state.transportStart) / BEAT_MS);
    if (stepIdx !== state.transportStepIdx) {
      state.transportStepIdx = stepIdx;
      state.beats = stepIdx + 1;
      state.beatPulse = 1.0;
      state.thermosStep = ((stepIdx % 8) + 8) % 8;
      state.thermosCycle = Math.floor(stepIdx / 8);
      state.transportLog.push({ step: state.thermosStep + 1, cycle: state.thermosCycle, t: +now.toFixed(1) });
      if (state.transportLog.length > 128) state.transportLog.shift();
    }
    state.beatPulse = Math.max(0, state.beatPulse - dt * 3.2);
    if (state.swoop.active) {
      state.swoop.t += dt / state.swoop.dur;
      if (state.swoop.t >= 1) {
        state.swoop.active = false;
        state.appMode = state.swoop.dir === 'in' ? 'goat' : 'board';
        syncModeUI();
      }
    }
    return;
  }
  const g = state.goat;
  state.pawnTime += dt;
  state.airRefine.active = false;
  state.justLandedPadImpact = 0;
  if (state.wallRunCooldown > 0) state.wallRunCooldown = Math.max(0, state.wallRunCooldown - dt);
  let mx = 0, mz = 0;
  let moving = false;
  let moveSpeed = 0;
  if (state.ragdollCtl && state.ragdollCtl.active) {
    updateRagdollGame(dt);
    moving = true;
  } else {
    if (state.ragdollCtl && state.ragdollCtl.allowRagdollIn > 0) updateRagdollGame(dt);
    if (state.keyDown.has('KeyW') || state.keyDown.has('ArrowUp')) mz += 1;
    if (state.keyDown.has('KeyS') || state.keyDown.has('ArrowDown')) mz -= 1;
    if (state.keyDown.has('KeyD') || state.keyDown.has('ArrowRight')) mx += 1;
    if (state.keyDown.has('KeyA') || state.keyDown.has('ArrowLeft')) mx -= 1;
    if (state.touch.magnitude > 0) { mx += state.touch.right; mz += state.touch.forward; }
    // GGPlayerInputGame.PreProcessInput: gamepad/mobile stick > 90% auto-sprints.
    const sprint = state.keyDown.has('ShiftLeft') || state.keyDown.has('ShiftRight') || state.touch.magnitude > 0.9;
    // GGGoat.UpdateGroundSpeed: forward speed cap moves to sprint/walk
    // immediately on request, and decays from a higher cap with FInterpTo at
    // mDecelerateInterpSpeed 10 (snapping when within 1 unit).
    const desiredForward = sprint ? SPRINT_SPEED : WALK_SPEED;
    if (state.groundSpeedForward > desiredForward) {
      state.groundSpeedForward += (desiredForward - state.groundSpeedForward) *
        (1 - Math.exp(-GROUND_DECEL_INTERP_SPEED * dt));
      if (state.groundSpeedForward - desiredForward < 1) state.groundSpeedForward = desiredForward;
    } else {
      state.groundSpeedForward = desiredForward;
    }
    const len = Math.hypot(mx, mz);
    const mag = Math.min(1, len);
    let dx = 0, dz = 0;
    if (len > 1e-4) {
      const fx = Math.sin(state.camYaw), fz = Math.cos(state.camYaw);
      // Screen right = forward x up = (-cos yaw, 0, sin yaw); D/Right moves screen-right.
      const rx = -Math.cos(state.camYaw), rz = Math.sin(state.camYaw);
      dx = (fx * mz + rx * mx) / len; dz = (fz * mz + rz * mx) / len;
      turnGoatToward(g, Math.atan2(dx, dz), dt);
      state.lastInputAt = performance.now();
    }
    const airborne = !g.grounded || g.y > 0.0001;
    // Wall-run jump exit (GGGoat mWallJumpZ 1000) on Space edge while in
    // PHYS_WallRun. Uses the wall normal pointing away from the wall.
    if (state.jumpQueued && g.wallRun) {
      state.jumpQueued = false;
      const nx = g.wrNx, nz = g.wrNz;
      g.wallRun = false;
      g.wrTime = 0;
      g.readyToWallRun = true;
      state.wallRunCooldown = WALLRUN.cooldown;
      g.vy = WALLRUN.wallJumpZ;
      g.vx = g.vx * 0.25 + nx * WALLRUN.runSpeed * 0.6;
      g.vz = g.vz * 0.25 + nz * WALLRUN.runSpeed * 0.6;
      g.grounded = false;
      state.wallRunJumps++;
      state.wallRunEvents.push({ t: +performance.now().toFixed(1), type: 'walljump', nx: +nx.toFixed(3), nz: +nz.toFixed(3), x: +g.x.toFixed(1), y: +g.y.toFixed(1), z: +g.z.toFixed(1), vy: +g.vy.toFixed(1) });
      if (state.wallRunEvents.length > 64) state.wallRunEvents.shift();
    }
    if (g.wallRun) {
      // PHYS_WallRun: stay glued to the wall with a small inward probe, carry
      // tangential motion capped at mWallRunSpeed 750, and arc vertically from
      // mWallRunZ+mWallRunBoostZ (500) down to mMinWallRunZ (-100).
      const nx = g.wrNx, nz = g.wrNz;
      const tx = -nz, tz = nx;
      const inputIntoWall = mag > 0 ? -(dx * nx + dz * nz) : 0;
      const inputTangent = mag > 0 ? (dx * tx + dz * tz) : 0;
      let tanV = g.vx * tx + g.vz * tz;
      if (Math.abs(inputTangent) > 0.05) tanV += inputTangent * 900 * dt;
      tanV = Math.max(-WALLRUN.runSpeed, Math.min(WALLRUN.runSpeed, tanV));
      g.vx = tx * tanV - nx * 110;
      g.vz = tz * tanV - nz * 110;
      const wrGrav = inputIntoWall > 0.05 ? 420 : 750;
      g.vy = Math.max(WALLRUN.minWallRunZ - 20, g.vy - wrGrav * dt);
      g.wrTime += dt;
    } else if (!airborne) {
      // APawn::physWalking -> CalcVelocity, ported from repo/3d/player.js:
      // while input is held, pull velocity toward the normalized input direction
      // at GroundFriction 8 and add Acceleration 1175 * analog deflection, then
      // clamp to GroundSpeed 500 / mSprintSpeed 1200. On release,
      // ApplyVelocityBraking(dt, 8) brakes at 2*GroundFriction and snaps to zero
      // below SLOWVELOCITY 10. (The old code only approached the target vector
      // at rate and braked at exp(-8dt), i.e. half the engine friction, which
      // caused the reported ice-style slide and slow reversals.)
      const maxSpeed = state.groundSpeedForward * (mag > 0 ? mag : 1);
      if (mag > 0) {
        const size = Math.hypot(g.vx, g.vz);
        g.vx -= (g.vx - dx * size) * dt * GROUND_FRICTION;
        g.vz -= (g.vz - dz * size) * dt * GROUND_FRICTION;
        g.vx += dx * GROUND_ACCEL * mag * dt;
        g.vz += dz * GROUND_ACCEL * mag * dt;
      } else {
        const b = brakeGroundVelocity(g.vx, g.vz, dt);
        g.vx = b[0]; g.vz = b[1];
      }
      const speed = Math.hypot(g.vx, g.vz);
      if (speed > maxSpeed) {
        g.vx *= maxSpeed / speed;
        g.vz *= maxSpeed / speed;
      }
    } else {
      // APawn::physFalling (UnPhysic.cpp:2155,2166,2266,2269): the sub-step
      // first integrates one gravity/air-control increment into the *move*
      // velocity, moves by that velocity, then rebuilds stored velocity as
      // 2*achievedAverage - oldVelocity. On clean flight the stored value is
      // old + 2*(AirControl*AccelRate)*dt, so both gravity (1500) and air
      // steering (2*470 = 940 u/s^2) run at the refined doubled rate while the
      // position uses the single-step move velocity. TickAirControl acceleration
      // is 0.4 * 1175 = 470; resulting horizontal speed is capped at AirSpeed
      // 2000. The refinement itself is applied after move/collision below.
      const rf = state.airRefine;
      const oldVx = g.vx, oldVz = g.vz;
      let mvx = oldVx, mvz = oldVz;
      if (mag > 0) {
        mvx += dx * AIR_ACCEL * mag * dt;
        mvz += dz * AIR_ACCEL * mag * dt;
      }
      const hs = Math.hypot(mvx, mvz);
      if (hs > AIR_SPEED) { mvx *= AIR_SPEED / hs; mvz *= AIR_SPEED / hs; }
      rf.active = true; rf.oldVx = oldVx; rf.oldVz = oldVz; rf.oldVy = g.vy;
      rf.oldX = g.x; rf.oldZ = g.z; rf.oldAbsH = state.supportTop + g.y;
      g.vx = mvx; g.vz = mvz;
    }
    g.x += g.vx * dt;
    g.z += g.vz * dt;
    // Authentic GGAbilityHorn: plays the Ram animation (0.507 s) and deals
    // directional horn knockback to props in front of headSocket — NO fake lunge.
    if (state.headbuttRemain > 0) {
      state.headbuttRemain = Math.max(0, state.headbuttRemain - dt);
      if (!state.headbuttHitDone && (HEADBUTT_DURATION - state.headbuttRemain) >= HEADBUTT_HIT_AT) {
        state.headbuttHitDone = true;
        performHeadbuttImpact();
      }
    }
    const preVx = g.vx, preVz = g.vz;
    // Authored pawn collision: circle radius 25 swept against cooked BodySetup OBBs.
    const curSupport = state.supportTop;
    resolveWorldXZ(g, curSupport + g.y + 17);
    // Walkable support query (GoatPad deck / World_BSP ramp / cooked floor slabs).
    // When falling fast, sweep from the pre-step height so high-speed drops
    // (-4000 u/s) never skip past the Launchpad or Desk on low-FPS frames.
    const prevAbsH = curSupport + g.y;
    const fallLead = (!g.grounded && g.vy < 0) ? Math.min(350, -g.vy * dt * 1.5) : 0;
    const maxStep = prevAbsH + STEP_UP + fallLead;
    const sup = querySupport(g.x, g.z, maxStep);
    if (sup !== null) {
      if (g.grounded) {
        if (sup >= curSupport - 60) {
          state.groundY = sup + state.groundSupportOff;
          state.supportTop = sup;
          if (sup > curSupport + 0.01) g.y = Math.max(0, g.y - (sup - curSupport));
        } else {
          // stepped off an edge: preserve absolute height and start falling
          const absH = curSupport + g.y;
          state.supportTop = sup;
          state.groundY = sup + state.groundSupportOff;
          g.y = absH - sup;
          g.grounded = false;
        }
      } else if (sup !== curSupport) {
        // airborne: keep absolute height while the floor reference under us
        // changes (jumping above the deck or falling past a ledge to the floor).
        const absH = curSupport + g.y;
        state.supportTop = sup;
        state.groundY = sup + state.groundSupportOff;
        g.y = Math.max(0, absH - sup);
      }
    }
    // GGGoat.CanWallRun: enter PHYS_WallRun on airborne contact with a vertical
    // wall whose normal.z lies in [mMinRunnableWallZ -0.1, mMaxRunnableWallZ 0.8]
    // when the pawn approaches into the wall (mMaxWallRunDot 0.25 gate) and
    // mReadyToWallRun is set. mTresholdWallRunDot 0 allows any positive approach.
    if (!g.wallRun && ((!g.grounded && g.readyToWallRun) || (g.grounded && Math.hypot(preVx, preVz) > 650)) && state.wallContact && state.wallRunCooldown <= 0) {
      const c = state.wallContact;
      const approach = -(preVx * c.nx + preVz * c.nz);
      const hSpeed = Math.hypot(preVx, preVz);
      const inDot = mag > 0 ? -(dx * c.nx + dz * c.nz) : 0;
      const ny = c.ny;
      if (ny >= WALLRUN.minNormalZ && ny <= WALLRUN.maxNormalZ &&
          approach > WALLRUN.minApproach &&
          hSpeed > WALLRUN.maxWallRunDot * 200 &&
          (inDot > WALLRUN.thresholdWallRunDot || approach > 250) &&
          g.vy > WALLRUN.minWallRunZ) {
        g.wallRun = true;
        g.wrNx = c.nx; g.wrNz = c.nz;
        g.wallTop = c.top;
        g.wrTime = 0;
        g.wrLostTime = 0;
        g.readyToWallRun = false;
        g.grounded = false;
        const tx = -c.nz, tz = c.nx;
        let tanV = preVx * tx + preVz * tz;
        tanV = Math.max(-WALLRUN.runSpeed, Math.min(WALLRUN.runSpeed, tanV));
        g.vx = tx * tanV - c.nx * 110;
        g.vz = tz * tanV - c.nz * 110;
        g.vy = WALLRUN.wallRunZ + (inDot > 0.05 ? WALLRUN.wallRunBoostZ : 0);
        state.landRemain = 0;
        if (state.airStart == null) state.airStart = performance.now();
        state.wallRunEvents.push({ t: +performance.now().toFixed(1), type: 'enter', nx: +c.nx.toFixed(3), nz: +c.nz.toFixed(3), ny: +c.ny.toFixed(3), kind: c.kind, x: +g.x.toFixed(1), y: +g.y.toFixed(1), z: +g.z.toFixed(1), preVx: +preVx.toFixed(1), preVz: +preVz.toFixed(1) });
        if (state.wallRunEvents.length > 64) state.wallRunEvents.shift();
      }
    }
    // UpdateWallRunLean (GGGoat.uc lines 1700-1720): pawnForward / pawnLeft dot
    // Normal2D(Floor=wall normal); Aim = (wallLeftDot, -wallForwardDot), with
    // Aim.Y clamped >= 0 when !mCanWallWalk.
    if (g.wallRun) {
      const fx = Math.sin(g.yaw), fz = Math.cos(g.yaw);
      const lx = fz, lz = -fx;
      const wallForwardDot = fx * g.wrNx + fz * g.wrNz;
      const wallLeftDot = lx * g.wrNx + lz * g.wrNz;
      g.wrAimX = wallLeftDot;
      g.wrAimY = Math.max(0, -wallForwardDot);
      g.wrLean = Math.max(-1, Math.min(1, wallLeftDot));
      const absH = state.supportTop + g.y;
      const touching = !!(state.wallContact && (state.wallContact.nx * g.wrNx + state.wallContact.nz * g.wrNz) > 0.5);
      if (touching) g.wrLostTime = 0; else g.wrLostTime = (g.wrLostTime || 0) + dt;
      const inputAway = mag > 0 ? (dx * g.wrNx + dz * g.wrNz) > 0.65 : false;
      let exitReason = null;
      if (g.wrTime > WALLRUN.maxTime) exitReason = 'timeout';
      else if (g.wrLostTime > 0.75) exitReason = 'left-wall';
      else if (absH > g.wallTop - 35) exitReason = 'top';
      else if (inputAway) exitReason = 'away';
      if (exitReason) {
        g.wallRun = false;
        g.wrTime = 0;
        state.wallRunEvents.push({ t: +performance.now().toFixed(1), type: 'exit', reason: exitReason, x: +g.x.toFixed(1), y: +g.y.toFixed(1), z: +g.z.toFixed(1), vy: +g.vy.toFixed(1) });
        if (state.wallRunEvents.length > 64) state.wallRunEvents.shift();
        if (exitReason === 'top') g.vy = Math.max(g.vy, 120);
      }
    }
    // UE3 APawn::DoJump: JumpZ 650 from the ground on the press edge (held Space
    // does not auto-bunny-hop; a tap shorter than one frame is still queued).
    if (state.jumpQueued) {
      state.jumpQueued = false;
      state.jumpDebug = { grounded: g.grounded, y: g.y, vy: g.vy, t: performance.now() };
      if (g.grounded && g.y <= 0.01 && g.vy <= 0) {
        g.vy = JUMP_Z;
        g.grounded = false;
        g.readyToWallRun = true;
        state.landRemain = 0;
        state.airStart = performance.now();
        state.jumpEvents.push({ t: +state.airStart.toFixed(1), x: +g.x.toFixed(1), z: +g.z.toFixed(1) });
        if (state.jumpEvents.length > 32) state.jumpEvents.shift();
        state.keyDown.delete('Space');
      }
    }
    // APawn::physFalling: realized gravity 2 * WorldGravityZ = 1500 u/s^2
    // (UE3 velocity refinement; native gravity capture), TerminalVelocity 4000;
    // landing clamps y=0 and triggers Land hold.
    if (g.wallRun) {
      // PHYS_WallRun: no falling gravity while climbing the wall face.
      g.y += g.vy * dt;
      if (g.y <= 0) {
        g.y = 0; g.vy = 0; g.grounded = true; g.wallRun = false; g.wrTime = 0;
        g.readyToWallRun = false; state.landRemain = LAND_HOLD; state.airStart = null;
        state.wallRunEvents.push({ t: +performance.now().toFixed(1), type: 'exit', reason: 'ground', x: +g.x.toFixed(1), y: 0, z: +g.z.toFixed(1) });
      }
    } else if (!g.grounded || g.y > 0 || g.vy !== 0) {
      const vy0 = g.vy;
      if (!g.grounded) g.vy = Math.max(-TERMINAL_VELOCITY, vy0 - PAWN_GRAVITY_Z * dt);
      // Trapezoidal vertical step matches the continuous 650/-1500 ballistic arc
      // (apex 140.83 u, air time 0.867 s) independent of 60 Hz frame phase.
      const prevGy = g.y;
      g.y += (vy0 + g.vy) * 0.5 * dt;
      if (g.y <= 0) {
        // Clamp feet onto the contact surface BEFORE spawning a landing ragdoll;
        // otherwise a -4000 u/s drop leaves g.y < -100 and spawns all 27 ragdoll
        // bodies underneath the Launchpad/Desk!
        g.y = 0;
        if (!g.grounded) {
          // GGGoat.Landed: impact uses the pre-response velocity at contact.
          const impactVx = g.vx || 0, impactVz = g.vz || 0, impactVy = g.vy;
          const hSpeed = Math.hypot(impactVx, impactVz);
          const impactSpeed = Math.hypot(hSpeed, impactVy);
          // Landing contact on a pad: updatePadTriggers consumes this downward
          // impact speed for the trampoline launch (walking never launches).
          state.justLandedPadImpact = impactVy;
          const fwdX = Math.sin(g.yaw), fwdZ = Math.cos(g.yaw);
          const viewX = Math.sin(state.camYaw), viewZ = Math.cos(state.camYaw);
          const facingDot = fwdX * viewX + fwdZ * viewZ;
          const perfectAttempt = state.triedPerfectLanding;
          const perfect = perfectAttempt && (state.pawnTime - state.triedJumpTime) < PERFECT_LANDING_JUMP_TIME;
          let ragdollReason = null;
          if (hSpeed > 700 && facingDot < 0.5) ragdollReason = 'orientation';
          else if (impactSpeed > RAGDOLL_LAND_SPEED && !perfect) ragdollReason = 'speed';
          const ctl = state.ragdollCtl;
          const allowed = !!(ctl && ctl.state === 'off' && ctl.allowRagdollIn <= 0);
          if (ragdollReason && !allowed) ragdollReason = 'not-allowed';
          state.lastLanding = {
            t: +performance.now().toFixed(1),
            airTime: state.airStart != null ? +((performance.now() - state.airStart) / 1000).toFixed(3) : null,
            impactVy: +impactVy.toFixed(1),
            impactSpeed: +impactSpeed.toFixed(1),
            horizontalSpeed: +hSpeed.toFixed(1),
            facingDot: +facingDot.toFixed(3),
            perfectLandingAttempt: perfectAttempt,
            perfectLanding: perfect,
            ragdollReason: ragdollReason || null,
          };
          state.impactEvents.push({ ...state.lastLanding, t: state.lastLanding.t });
          if (state.impactEvents.length > 32) state.impactEvents.shift();
          state.triedPerfectLanding = false;
          if (ragdollReason === 'orientation' || ragdollReason === 'speed') {
            // Clamp downward floor-punch velocity on landing impact so the ragdoll
            // splats/bounces on top of the Launchpad/Desk instead of tunneling through.
            const landedVz = Math.max(-240, impactVy * 0.12);
            const velUE = [impactVx, -impactVz, landedVz];
            const started = startRagdollFromVelocity(velUE, ragdollReason, {
              impactSpeed: +impactSpeed.toFixed(1), horizontalSpeed: +hSpeed.toFixed(1), facingDot: +facingDot.toFixed(3),
            });
            state.lastLanding.ragdollStarted = started;
            if (started) { state.airStart = null; }
          }
          if (!state.ragdoll) {
            state.landRemain = LAND_HOLD;
            state.airStart = null;
          }
        }
        if (!state.ragdoll || (state.ragdollCtl && !state.ragdollCtl.active)) {
          g.y = 0; g.vy = 0; g.grounded = true;
          g.wallRun = false; g.wrTime = 0; g.readyToWallRun = false;
        }
      }
    }
  }
  // APawn::physFalling velocity refinement for the whole vector: after the
  // sub-step move/slide, achieved average = delta/dt; when falling or when the
  // prior vertical velocity was upward/non-negative, stored velocity is
  // 2*average - prior (UnPhysic.cpp:2266-2269). Vertical stored velocity is
  // already the refined integral from the trapezoidal step above; horizontal
  // stored velocity is rebuilt here so clean flight steers at 2*AIR_ACCEL and
  // contact sub-steps keep the achieved slide average, matching the source.
  const rfEnd = state.airRefine;
  if (rfEnd.active && !state.ragdoll && !g.wallRun) {
    rfEnd.active = false;
    const achievedVx = (g.x - rfEnd.oldX) / dt;
    const achievedVz = (g.z - rfEnd.oldZ) / dt;
    const achievedVy = (state.supportTop + g.y - rfEnd.oldAbsH) / dt;
    if (achievedVy < rfEnd.oldVy || rfEnd.oldVy >= 0) {
      g.vx = 2 * achievedVx - rfEnd.oldVx;
      g.vz = 2 * achievedVz - rfEnd.oldVz;
    } else {
      g.vx = achievedVx;
      g.vz = achievedVz;
    }
  }
  if (!state.ragdoll) {
    const nowMs = performance.now();
    const hSpeed = Math.hypot(g.vx || 0, g.vz || 0);
    let clip;
    const airborne = !g.grounded || g.y > 0.001;
    if (g.wallRun) {
      // Goat_AnimTree PHYS_WallRun -> AnimNodeAimOffset WallRunLeanNode -> Sprint.
      clip = 'Sprint';
      state.fallState = 'none';
      state.fallAirElapsed = 0;
    } else if (airborne) {
      // Goat_AnimTree UDKAnimBlendByFall state machine (authored in
      // goatpad/repo/3d/goat-fall.js): rising -> Jump; falling -> JumpIdle;
      // descending with floor inside PreLandTime*1.5 look-ahead -> PreLand;
      // descending beyond 1.5 s airborne -> looping Falling override (0.2 s
      // fade); positive vertical velocity re-enters Jump (pad bounce rule).
      state.landRemain = 0;
      const wasLaunched = g.vy > 0 && state.fallState !== 'rising';
      state.fallAirElapsed = wasLaunched ? 0 : state.fallAirElapsed + dt;
      const prev = state.fallState;
      if (prev === 'none' || prev === 'land') {
        state.fallState = g.vy < 0 ? 'falling' : 'rising';
      } else if (prev === 'rising') {
        if (g.vy <= 0) state.fallState = 'falling';
      } else if (g.vy > 0) {
        state.fallState = 'rising';
      } else if (prev !== 'preLand' && (prev === 'falling' || prev === 'freeFall') &&
                 g.y + g.vy * PRELAND_TIME * PRELAND_LOOKAHEAD <= 0) {
        state.fallState = 'preLand';
      } else if (prev === 'falling' && state.fallAirElapsed >= FREE_FALL_SECONDS) {
        state.fallState = 'freeFall';
      }
      clip = state.fallState === 'rising' ? 'Jump'
        : state.fallState === 'freeFall' ? FREE_FALL_CLIP
        : state.fallState === 'preLand' ? 'PreLand' : 'JumpIdle';
    } else {
      state.fallAirElapsed = 0;
      const prev = state.fallState;
      if (prev === 'rising' || prev === 'falling' || prev === 'freeFall' || prev === 'preLand') {
        // First grounded tick after a fall plays the one-shot Land clip for
        // its authored length (0.3333 s), then the locomotion branch resumes.
        state.fallState = 'land';
        state.landRemain = LAND_HOLD;
        clip = 'Land';
      } else if (state.fallState === 'land' || state.landRemain > 0) {
        state.landRemain = Math.max(0, state.landRemain - dt);
        if (state.landRemain > 0) {
          clip = 'Land';
        } else {
          state.fallState = 'none';
          clip = hSpeed > 10 ? (hSpeed >= 554 ? 'Sprint' : 'Run') : 'Idle';
        }
      } else {
        state.fallState = 'none';
        // Authored goat locomotion state (goat.js): Idle <=10, Run below 554, Sprint >=554.
        clip = hSpeed > 10 ? (hSpeed >= 554 ? 'Sprint' : 'Run') : 'Idle';
      }
    }
    if (state.headbuttRemain > 0) clip = 'Ram';
    setGoatClip(g, clip, nowMs);
    g.speed = g.wallRun ? Math.max(WALLRUN.runSpeed, hSpeed) : (moveSpeed > hSpeed ? moveSpeed : hSpeed);
    if (hSpeed > 1) moving = true;
  } else {
    g.speed = moveSpeed;
  }
  updateWallRunBasis(g, dt);
  updatePhysics(dt);
  // Cooked pad TriggerVolumes: entering a pad fires SeqAct_SetVelocity (+2200
  // Z, absolute vector) on the touching actor/rigid body and toggles the pad
  // selection (Kismet ToggleHidden + radio column cN update). Re-arms when the
  // actor leaves the box, so landing back on a pad bounces again.
  updatePadTriggers();
  const pad = findPadAt(g.x, g.z);
  g.onPad = pad ? pad.gridKey : null;
  state.lastStepPad = pad ? pad.index : -1;
  // Visual thermos clock: exact authored SeqVar_Float_1 interval 0.8700000047683716 s.
  // Step k (0..7) lights thermos column k; the 8-step cycle repeats.
  const now = performance.now();
  const BEAT_MS = 870.0000047683716;
  const stepIdx = Math.floor(Math.max(0, now - state.transportStart) / BEAT_MS);
  if (stepIdx !== state.transportStepIdx) {
    state.transportStepIdx = stepIdx;
    state.beats = stepIdx + 1;
    state.beatPulse = 1.0;
    state.thermosStep = ((stepIdx % 8) + 8) % 8;
    state.thermosCycle = Math.floor(stepIdx / 8);
    state.transportLog.push({ step: state.thermosStep + 1, cycle: state.thermosCycle, t: +now.toFixed(1) });
    if (state.transportLog.length > 128) state.transportLog.shift();
  }
  state.beatPulse = Math.max(0, state.beatPulse - dt * 3.2);
}

// ---------- trigger keys, dancer skinning, camera bookmarks ----------
function setupTriggerKeys() {
  const spawn = padGridKey.get('2,6');
  const sx = spawn ? spawn.x : 14321, sz = spawn ? spawn.z : 15374;
  let target = 0, best = 1e12;
  for (let i = 0; i < padList.length; i++) {
    const p = padList[i];
    if (spawn && p.index === spawn.index) continue;
    const d = Math.hypot(p.x - sx, p.z - sz);
    if (d < best) { best = d; target = i; }
  }
  state.closeupPad = target;
  const cats = ['Drums', 'Melody', 'GoatSoul', 'Bass', 'FX'];
  const chosen = [target];
  for (const c of cats) {
    for (const p of padList) {
      if (p.cat === c && !chosen.includes(p.index)) { chosen.push(p.index); break; }
    }
  }
  for (const p of padList) {
    if (chosen.length >= 12) break;
    if (!chosen.includes(p.index)) chosen.push(p.index);
  }
  state.triggerPads = chosen.slice(0, 12);
}
function buildDancer(data) {
  const mesh = scene.meshes['CasualMan_01_Skeletal'];
  if (!mesh) return;
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  for (const [loc, buf, size, type, norm] of mesh.arrays) {
    if (loc > 2) continue;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, type || gl.FLOAT, !!norm, 0, 0);
  }
  const mkBuf = (loc, arr, size) => {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  };
  mkBuf(3, data.skinIndices, 4);
  mkBuf(4, data.skinWeights, 4);
  const sub = mesh.subs[0];
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sub.ibo);
  gl.bindVertexArray(null);

  const bones = data.bones;
  const n = bones.length;
  const debugQuery = new URLSearchParams(location.search).get('dq') || '';
  if (debugQuery.includes('conj')) {
    for (let i = 1; i < n; i++) { const q = bones[i].quaternion; q[0] = -q[0]; q[1] = -q[1]; q[2] = -q[2]; }
    for (const tr of data.animation.tracks) {
      const bi = typeof tr.bone === 'number' ? tr.bone : bones.findIndex(b => b.name === tr.bone);
      if (bi > 0 && tr.quaternions) for (let k = 0; k < tr.quaternions.length; k += 4) { tr.quaternions[k] = -tr.quaternions[k]; tr.quaternions[k+1] = -tr.quaternions[k+1]; tr.quaternions[k+2] = -tr.quaternions[k+2]; }
    }
  }
  const restLocal = bones.map(b => mat4FromTQ(b.position[0], b.position[1], b.position[2], b.quaternion));
  const worlds = bones.map(() => new Float32Array(16));
  function computeBoneWorld(locals) {
    for (let i = 0; i < n; i++) {
      const p = bones[i].parent;
      if (i === 0 || p < 0 || p >= i) worlds[i].set(locals[i]);
      else mat4Multiply(worlds[p], locals[i], worlds[i]);
    }
    return worlds;
  }
  const restWorld = computeBoneWorld(restLocal);
  const invRest = restWorld.map(m => mat4InvOrtho(m));
  const tracks = new Array(n).fill(null);
  const nameToIdx = {};
  bones.forEach((b, i) => { nameToIdx[b.name] = i; });
  for (const tr of data.animation.tracks) {
    const bi = typeof tr.bone === 'number' ? tr.bone : nameToIdx[tr.bone];
    if (bi !== undefined) tracks[bi] = tr;
  }
  const dur = data.animation.duration || 1.0;
  const localMats = bones.map(() => new Float32Array(16));
  const tmpM = new Float32Array(16);
  const tmpQ = [0, 0, 0, 1];
  function sampleTrack(times, values, stride, t, out) {
    const len = times.length;
    if (len <= 1 || t <= times[0]) {
      for (let k = 0; k < stride; k++) out[k] = values[k];
      return;
    }
    if (t >= times[len - 1]) {
      const off = (len - 1) * stride;
      for (let k = 0; k < stride; k++) out[k] = values[off + k];
      return;
    }
    let i = 0;
    while (i + 1 < len && times[i + 1] < t) i++;
    const t0 = times[i], t1 = times[i + 1];
    const u = (t - t0) / Math.max(1e-8, t1 - t0);
    for (let k = 0; k < stride; k++) out[k] = values[i * stride + k] * (1 - u) + values[(i + 1) * stride + k] * u;
  }
  function slerp(a, b, u, out) {
    let ax = a[0], ay = a[1], az = a[2], aw = a[3];
    let bx = b[0], by = b[1], bz = b[2], bw = b[3];
    let dot = ax*bx + ay*by + az*bz + aw*bw;
    if (dot < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; dot = -dot; }
    if (dot > 0.9995) {
      out[0] = ax + (bx - ax) * u; out[1] = ay + (by - ay) * u;
      out[2] = az + (bz - az) * u; out[3] = aw + (bw - aw) * u;
      const l = Math.hypot(out[0], out[1], out[2], out[3]) || 1;
      out[0] /= l; out[1] /= l; out[2] /= l; out[3] /= l;
      return out;
    }
    const th = Math.acos(Math.min(1, dot)), s = Math.sin(th);
    const wa = Math.sin((1 - u) * th) / s, wb = Math.sin(u * th) / s;
    out[0] = ax * wa + bx * wb; out[1] = ay * wa + by * wb;
    out[2] = az * wa + bz * wb; out[3] = aw * wa + bw * wb;
    return out;
  }
  const posOut = new Float32Array(3), q0 = new Float32Array(4), q1 = new Float32Array(4), qOut = new Float32Array(4);
  window.__dancerRef = () => dancer;
  dancer = {
    vao, count: sub.count, type: sub.type, tex: (textures.byName || {})['GSTFS_Dif_01'] || null,
    model: new Float32Array(data.model), bboxLocal: data.bboxLocal, data, bones, n, tracks, dur,
    restLocal, localMats, skinned: new Float32Array(n * 16), tmpM,
    update(time) {
      if (debugQuery.includes('ident')) { for (let i = 0; i < n; i++) { this.skinned.fill(0, i*16, i*16+16); this.skinned[i*16]=this.skinned[i*16+5]=this.skinned[i*16+10]=this.skinned[i*16+15]=1; } return; }
      const t = ((time % dur) + dur) % dur;
      for (let i = 0; i < n; i++) {
        const b = bones[i];
        const tr = tracks[i];
        let px = b.position[0], py = b.position[1], pz = b.position[2];
        let q = b.quaternion;
        if (tr) {
          if (tr.positionTimes && tr.positionTimes.length > 1) {
            sampleTrack(tr.positionTimes, tr.positions, 3, t, posOut);
            px = posOut[0]; py = posOut[1]; pz = posOut[2];
          } else if (tr.positions && tr.positions.length >= 3) {
            px = tr.positions[0]; py = tr.positions[1]; pz = tr.positions[2];
          }
          if (tr.quaternionTimes && tr.quaternionTimes.length > 1) {
            const times = tr.quaternionTimes, vals = tr.quaternions, len = times.length;
            let idx = 0;
            while (idx + 2 < len && times[idx + 1] < t) idx++;
            const t0 = times[idx], t1 = times[Math.min(len - 1, idx + 1)];
            const u = (t - t0) / Math.max(1e-8, t1 - t0);
            q0[0] = vals[idx*4]; q0[1] = vals[idx*4+1]; q0[2] = vals[idx*4+2]; q0[3] = vals[idx*4+3];
            const ni = Math.min(len - 1, idx + 1);
            q1[0] = vals[ni*4]; q1[1] = vals[ni*4+1]; q1[2] = vals[ni*4+2]; q1[3] = vals[ni*4+3];
            slerp(q0, q1, u, qOut);
            q = qOut;
          } else if (tr.quaternions && tr.quaternions.length >= 4) {
            q = tr.quaternions;
          }
        }
        mat4FromTQ(px, py, pz, q, localMats[i]);
      }
      const worlds = computeBoneWorld(localMats);
      for (let i = 0; i < n; i++) {
        mat4Multiply(worlds[i], invRest[i], this.tmpM);
        this.skinned.set(this.tmpM, i * 16);
      }
    },
  };
}
// ---------- playable goat skeletal rig (authentic UE3 goat.json, GPU skinning) ----------
function buildGoatRig(data) {
  const mesh = scene.meshes['Goat'];
  if (!mesh) return;
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  for (const [loc, buf, size, type, norm] of mesh.arrays) {
    if (loc > 2) continue;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, type || gl.FLOAT, !!norm, 0, 0);
  }
  const mkBuf = (loc, arr, size) => {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  };
  mkBuf(3, new Float32Array(data.skinIndices), 4);
  const sw = new Float32Array(data.skinWeights.length);
  for (let i = 0; i < sw.length; i++) sw[i] = data.skinWeights[i] / 255;
  mkBuf(4, sw, 4);
  const sub = mesh.subs[0];
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sub.ibo);
  gl.bindVertexArray(null);

  const bones = data.bones;
  const n = bones.length;
  const restLocal = bones.map(b => mat4FromTQ(b.position[0], b.position[1], b.position[2], b.quaternion));
  const worlds = bones.map(() => new Float32Array(16));
  function computeBoneWorld(locals) {
    for (let i = 0; i < n; i++) {
      const p = bones[i].parent;
      if (i === 0 || p < 0 || p >= i) worlds[i].set(locals[i]);
      else mat4Multiply(worlds[p], locals[i], worlds[i]);
    }
  }
  computeBoneWorld(restLocal);
  const invRest = worlds.map(m => mat4InvOrtho(m));
  const localMats = bones.map(() => new Float32Array(16));
  const tmpM = new Float32Array(16);
  const skinned = new Float32Array(n * 16);
  const prevSkinned = new Float32Array(n * 16);
  for (let i = 0; i < n; i++) {
    skinned[i * 16] = skinned[i * 16 + 5] = skinned[i * 16 + 10] = skinned[i * 16 + 15] = 1;
  }
  prevSkinned.set(skinned);

  const clips = {};
  for (const a of data.animations || []) {
    const tracks = new Array(n).fill(null);
    for (const tr of a.tracks) if (tr.bone >= 0 && tr.bone < n) tracks[tr.bone] = tr;
    clips[a.name] = { duration: a.duration || 1, tracks };
  }
  const q0 = new Float32Array(4), q1 = new Float32Array(4), qOut = new Float32Array(4);
  const posOut = new Float32Array(3);
  const posA = new Float32Array(n * 3), quatA = new Float32Array(n * 4);
  const posB = new Float32Array(n * 3), quatB = new Float32Array(n * 4);
  function samplePos(times, vals, stride, t, out, off) {
    const len = times.length;
    if (len <= 1 || t <= times[0]) { for (let k = 0; k < stride; k++) out[off + k] = vals[k]; return; }
    if (t >= times[len - 1]) { const o = (len - 1) * stride; for (let k = 0; k < stride; k++) out[off + k] = vals[o + k]; return; }
    let i = 0; while (i + 1 < len && times[i + 1] < t) i++;
    const u = (t - times[i]) / Math.max(1e-8, times[i + 1] - times[i]);
    for (let k = 0; k < stride; k++) out[off + k] = vals[i * stride + k] * (1 - u) + vals[(i + 1) * stride + k] * u;
  }
  function slerp(a, b, u, out) {
    let ax = a[0], ay = a[1], az = a[2], aw = a[3];
    let bx = b[0], by = b[1], bz = b[2], bw = b[3];
    let dot = ax * bx + ay * by + az * bz + aw * bw;
    if (dot < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; dot = -dot; }
    if (dot > 0.9995) {
      out[0] = ax + (bx - ax) * u; out[1] = ay + (by - ay) * u;
      out[2] = az + (bz - az) * u; out[3] = aw + (bw - aw) * u;
      const l = Math.hypot(out[0], out[1], out[2], out[3]) || 1;
      out[0] /= l; out[1] /= l; out[2] /= l; out[3] /= l;
      return out;
    }
    const th = Math.acos(Math.min(1, dot)), s = Math.sin(th);
    const wa = Math.sin((1 - u) * th) / s, wb = Math.sin(u * th) / s;
    out[0] = ax * wa + bx * wb; out[1] = ay * wa + by * wb;
    out[2] = az * wa + bz * wb; out[3] = aw * wa + bw * wb;
    return out;
  }
  // Sample one bone of a clip into local TQ arrays (UE3 Goat_AnimTree clips are
  // looping sequences except UDKAnimNodeSequence one-shots Jump/PreLand/Land).
  function sampleBoneTQ(c, oneShot, tt, i, outP, outQ, o3, o4) {
    const b = bones[i], tr = c.tracks[i];
    let px = b.position[0], py = b.position[1], pz = b.position[2];
    let q = b.quaternion;
    if (tr) {
      if (tr.positionTimes && tr.positionTimes.length > 1) {
        samplePos(tr.positionTimes, tr.positions, 3, tt, posOut, 0);
        px = posOut[0]; py = posOut[1]; pz = posOut[2];
      } else if (tr.positions && tr.positions.length >= 3) {
        px = tr.positions[0]; py = tr.positions[1]; pz = tr.positions[2];
      }
      if (tr.quaternionTimes && tr.quaternionTimes.length > 1) {
        const times = tr.quaternionTimes, vals = tr.quaternions, len = times.length;
        let idx = 0; while (idx + 2 < len && times[idx + 1] < tt) idx++;
        const ni = Math.min(len - 1, idx + 1);
        const u = (tt - times[idx]) / Math.max(1e-8, times[ni] - times[idx]);
        q0[0] = vals[idx * 4]; q0[1] = vals[idx * 4 + 1]; q0[2] = vals[idx * 4 + 2]; q0[3] = vals[idx * 4 + 3];
        q1[0] = vals[ni * 4]; q1[1] = vals[ni * 4 + 1]; q1[2] = vals[ni * 4 + 2]; q1[3] = vals[ni * 4 + 3];
        slerp(q0, q1, u, qOut);
        q = qOut;
      } else if (tr.quaternions && tr.quaternions.length >= 4) {
        q = tr.quaternions;
      }
    }
    outP[o3] = px; outP[o3 + 1] = py; outP[o3 + 2] = pz;
    outQ[o4] = q[0]; outQ[o4 + 1] = q[1]; outQ[o4 + 2] = q[2]; outQ[o4 + 3] = q[3];
  }
  function skinFromTQ(P, Q) {
    for (let i = 0; i < n; i++) {
      const o3 = i * 3, o4 = i * 4;
      q0[0] = Q[o4]; q0[1] = Q[o4 + 1]; q0[2] = Q[o4 + 2]; q0[3] = Q[o4 + 3];
      mat4FromTQ(P[o3], P[o3 + 1], P[o3 + 2], q0, localMats[i]);
    }
    computeBoneWorld(localMats);
    for (let i = 0; i < n; i++) {
      mat4Multiply(worlds[i], invRest[i], tmpM);
      skinned.set(tmpM, i * 16);
    }
  }
  function evaluate(clipName, t) {
    const c = clips[clipName];
    if (!c) return;
    const oneShot = clipName === 'Jump' || clipName === 'PreLand' || clipName === 'Land' || clipName === 'Ram';
    const dur = c.duration;
    const tt = oneShot ? Math.min(t, dur) : ((t % dur) + dur) % dur;
    for (let i = 0; i < n; i++) sampleBoneTQ(c, oneShot, tt, i, posA, quatA, i * 3, i * 4);
    skinFromTQ(posA, quatA);
  }
  // Goat_AnimTree ground locomotion branch: UDKAnimBlendBySpeed `sprintBlendNode`
  // (MinSpeed=500, MaxSpeed=554) crossfades the looping Run and Sprint children
  // continuously; both children run on their own looping clocks and their local
  // bone transforms are blended by speed weight (pos lerp, quat slerp).
  function evaluateBlend(aName, ta, bName, tb, w) {
    const ca = clips[aName], cb = clips[bName];
    if (!ca || !cb) return;
    const tta = ((ta % ca.duration) + ca.duration) % ca.duration;
    const ttb = ((tb % cb.duration) + cb.duration) % cb.duration;
    for (let i = 0; i < n; i++) {
      const o3 = i * 3, o4 = i * 4;
      sampleBoneTQ(ca, false, tta, i, posA, quatA, o3, o4);
      sampleBoneTQ(cb, false, ttb, i, posB, quatB, o3, o4);
      for (let k = 0; k < 3; k++) posA[o3 + k] = posA[o3 + k] * (1 - w) + posB[o3 + k] * w;
      q0[0] = quatA[o4]; q0[1] = quatA[o4 + 1]; q0[2] = quatA[o4 + 2]; q0[3] = quatA[o4 + 3];
      q1[0] = quatB[o4]; q1[1] = quatB[o4 + 1]; q1[2] = quatB[o4 + 2]; q1[3] = quatB[o4 + 3];
      slerp(q0, q1, w, qOut);
      quatA[o4] = qOut[0]; quatA[o4 + 1] = qOut[1]; quatA[o4 + 2] = qOut[2]; quatA[o4 + 3] = qOut[3];
    }
    skinFromTQ(posA, quatA);
  }
  let activeClip = null, clipTime = 0, fade = 1;
  let runTime = 0, sprintTime = 0, lastSprintBlend = 0;
  goatRig = {
    vao, count: sub.count, type: sub.type, bones: n, skinned, clips,
    bonesData: bones, localMats, worlds, invRest, computeBoneWorld,
    get clip() { return activeClip; },
    get time() { return clipTime; },
    get sprintBlend() { return lastSprintBlend; },
    get runTime() { return runTime; },
    get sprintTime() { return sprintTime; },
    get fade() { return fade; },
    update(dt, clipName, blendTime, sprintBlend) {
      if (!clipName || !clips[clipName]) return;
      const fam = clipName === 'Run' || clipName === 'Sprint';
      const wasFam = activeClip === 'Run' || activeClip === 'Sprint';
      if (fam) {
        const w = Math.max(0, Math.min(1, sprintBlend == null ? (clipName === 'Sprint' ? 1 : 0) : sprintBlend));
        lastSprintBlend = w;
        if (!wasFam) { prevSkinned.set(skinned); fade = 0; runTime = 0; sprintTime = 0; }
        activeClip = clipName;
        runTime += dt; sprintTime += dt;
        clipTime = clipName === 'Sprint' ? sprintTime : runTime;
        if (w <= 0.0001) evaluate('Run', runTime);
        else if (w >= 0.9999) evaluate('Sprint', sprintTime);
        else evaluateBlend('Run', runTime, 'Sprint', sprintTime, w);
      } else {
        if (wasFam) { runTime = 0; sprintTime = 0; lastSprintBlend = 0; }
        if (clipName !== activeClip) {
          prevSkinned.set(skinned);
          activeClip = clipName;
          clipTime = 0;
          fade = 0;
        }
        clipTime += dt;
        evaluate(activeClip, clipTime);
      }
      const bt = Math.max(0.01, blendTime || 0.12);
      if (fade < 1) {
        fade = Math.min(1, fade + dt / bt);
        const w = fade * fade * (3 - 2 * fade);
        for (let i = 0; i < skinned.length; i++) skinned[i] = skinned[i] * w + prevSkinned[i] * (1 - w);
      }
    },
  };
}

function eyeFor(yaw, pitch, dist, target) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const fx = Math.sin(yaw) * cp, fy = sp, fz = Math.cos(yaw) * cp;
  return { eye: [target[0] - fx * dist, target[1] - fy * dist, target[2] - fz * dist], target: target.slice() };
}
// Base engine camera drives a horizontal FOV (GGCameraModeOrbital DefaultFOV 70);
// UE3 converts it to the vertical FOV of the current aspect (old port renderer
// resize(): vfov = 2*atan(tan(hfov/2)/aspect)). Match the canvas backing store
// to the CSS viewport so portrait/phone layouts are not CSS-stretched.
function resizeViewport() {
  const cw = Math.max(1, Math.round(canvas.clientWidth || window.innerWidth || 1280));
  const ch = Math.max(1, Math.round(canvas.clientHeight || window.innerHeight || 720));
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  ensureSceneFbo(cw, ch);
  state.reversedDepth = sceneFboOk;
  state.aspect = cw / ch;
  state.vfov = Math.min(82 * Math.PI / 180, 2 * Math.atan(Math.tan(state.hfov / 2) / state.aspect));
  return { width: cw, height: ch, aspect: state.aspect, vfovDeg: state.vfov * 180 / Math.PI };
}

function computeViews() {
  const views = {};
  const spawnPad = padGridKey.get('2,6');
  // pads closeup
  const cp = padList[state.closeupPad] || padList[0];
  const cpTarget = [cp.x, cp.y + 40, cp.z];
  views.pads_closeup = eyeFor(state.camYaw, -0.62, 560, cpTarget);
  // dancer view framed full-body from inside the Launchpad room looking toward the dancing CasualMan
  if (dancer) {
    const bb = dancer.bboxLocal;
    const c = transformPoint(dancer.model, (bb[0]+bb[3])/2, (bb[1]+bb[4])/2, (bb[2]+bb[5])/2, [0,0,0]);
    let hmax = 0;
    for (let i = 0; i < 8; i++) {
      const wx = i & 1 ? bb[3] : bb[0], wy = i & 2 ? bb[4] : bb[1], wz = i & 4 ? bb[5] : bb[2];
      const w = transformPoint(dancer.model, wx, wy, wz, [0,0,0]);
      const d = Math.hypot(w[0]-c[0], w[1]-c[1], w[2]-c[2]);
      if (d > hmax) hmax = d;
    }
    const R = Math.max(2000, hmax);
    // Stand in the room (~32k units toward the Launchpad desk) so the full animated skeleton fits cleanly in frame
    const eye = [c[0] - R * 1.95, c[1] + R * 0.18, c[2] + R * 0.65];
    const target = [c[0], c[1] + R * 0.05, c[2]];
    views.dancer = { eye, target };
    views.dancerInfo = { center: c, radius: R };
  }
  // exterior map context: looking across the extracted UE3 house facade, balcony, beech trees and sky
  views.window = { eye: [40000, 20000, 120000], target: [30000, 20000, 320000] };
  // reference framing bookmark; gameplay uses the defaults (420/50/-16.875) above.
  {
    const refTarget = [state.goat.x, state.groundY + state.goat.y + REF_VIEW_TARGET_Y_OFF, state.goat.z];
    views.spawn_reference = eyeFor(state.camYaw, REF_VIEW_PITCH_DEG * Math.PI / 180, REF_VIEW_DIST, refTarget);
  }
  // Authentic desk prop cluster at authored transforms (Thermos_02, Tools_Book_02,
  // paperboxes, papers); no staged props near the board.
  views.authentic_props = { eye: [42000, 9500, -16000], target: [25500, 500, -1800] };
  // room scale overview
  {
    let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
    for (const p of padList) { mnx = Math.min(mnx, p.x); mxx = Math.max(mxx, p.x); mnz = Math.min(mnz, p.z); mxz = Math.max(mxz, p.z); }
    const ctr = [(mnx+mxx)/2, 60, (mnz+mxz)/2];
    const span = Math.hypot(mxx-mnx, mxz-mnz);
    views.room_scale = eyeFor(state.camYaw, -0.72, span * 1.45, ctr);
  }
  state.views = views;
}
function setView(name) {
  state.viewName = name;
  if (name === 'spawn' || !state.views[name]) state.viewOverride = null;
  else state.viewOverride = state.views[name];
  return !!state.viewOverride || name === 'spawn';
}

// ---------- authentic orbital camera boom clip / goat standoff ----------
// Base game: repo/3d/player-collision.js WorldCollision.clipCamera(target, desired,
// probeRadius 8) marches a probe sphere along the boom in 16-unit steps against the
// level collision bodies and stops at the last clear sample. Ported to collision.bin
// (cooked BodySetup OBBs + brush floor tris) and extended with a goat-body ellipsoid
// standoff so the wheel zoom (authored range 20..1500) cannot place the eye inside the
// goat mesh while the requested zoom distance stays at the base-game value.
const CAM_PROBE_R = 8, CAM_CLIP_STEP = 16, CAM_STANDOFF_LEN = 220;
function pointTriDist2(px, py, pz, t) {
  const ax = t[0], ay = t[1], az = t[2];
  const abx = t[3]-ax, aby = t[4]-ay, abz = t[5]-az;
  const acx = t[6]-ax, acy = t[7]-ay, acz = t[8]-az;
  const apx = px-ax, apy = py-ay, apz = pz-az;
  const d1 = abx*apx + aby*apy + abz*apz;
  const d2 = acx*apx + acy*apy + acz*apz;
  if (d1 <= 0 && d2 <= 0) return apx*apx + apy*apy + apz*apz;
  const bpx = px - (ax + abx), bpy = py - (ay + aby), bpz = pz - (az + abz);
  const d3 = abx*bpx + aby*bpy + abz*bpz;
  const d4 = acx*bpx + acy*bpy + acz*bpz;
  if (d3 >= 0 && d4 <= d3) return bpx*bpx + bpy*bpy + bpz*bpz;
  const vc = d1*d4 - d3*d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    const qx = apx - v*abx, qy = apy - v*aby, qz = apz - v*abz;
    return qx*qx + qy*qy + qz*qz;
  }
  const cpx = px - (ax + acx), cpy = py - (ay + acy), cpz = pz - (az + acz);
  const d5 = abx*cpx + aby*cpy + abz*cpz;
  const d6 = acx*cpx + acy*cpy + acz*cpz;
  if (d6 >= 0 && d5 <= d6) return cpx*cpx + cpy*cpy + cpz*cpz;
  const vb = d5*d2 - d1*d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    const qx = apx - w*acx, qy = apy - w*acy, qz = apz - w*acz;
    return qx*qx + qy*qy + qz*qz;
  }
  const va = d3*d6 - d5*d4;
  if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    const qx = bpx - w*(acx - abx), qy = bpy - w*(acy - aby), qz = bpz - w*(acz - abz);
    return qx*qx + qy*qy + qz*qz;
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom, w = vc * denom;
  const qx = apx - v*abx - w*acx, qy = apy - v*aby - w*acy, qz = apz - v*abz - w*acz;
  return qx*qx + qy*qy + qz*qz;
}
const _camTri = new Float32Array(9);
function cameraSphereBlocked(px, py, pz, r = CAM_PROBE_R) {
  const c = state.collision;
  if (!c) return false;
  const r2 = r * r;
  const boxes = c.boxes;
  for (let i = 0; i < boxes.length; i++) {
    const o = boxes[i];
    if (py + r <= o.y0 || py - r >= o.y1) continue;
    const dx = px - o.cx, dz = pz - o.cz;
    const u = dx * o.axx + dz * o.axz, v = dx * o.bxx + dz * o.bxz;
    const cu = u < -o.hx ? -o.hx : (u > o.hx ? o.hx : u);
    const cv = v < -o.hz ? -o.hz : (v > o.hz ? o.hz : v);
    const du = u - cu, dv = v - cv;
    const dy = py < o.y0 ? o.y0 - py : (py > o.y1 ? py - o.y1 : 0);
    if (du*du + dv*dv + dy*dy < r2) return true;
  }
  const tris = c.tris, tb = c.triBounds;
  const list = collectTrisInBox(px - r, pz - r, px + r, pz + r);
  for (let k = 0; k < list.length; k++) {
    const ti = list[k], t = ti * 9, o = ti * 6;
    if (px + r <= tb[o] || px - r >= tb[o+3] || py + r <= tb[o+1] || py - r >= tb[o+4] || pz + r <= tb[o+2] || pz - r >= tb[o+5]) continue;
    _camTri[0]=tris[t]; _camTri[1]=tris[t+1]; _camTri[2]=tris[t+2];
    _camTri[3]=tris[t+3]; _camTri[4]=tris[t+4]; _camTri[5]=tris[t+5];
    _camTri[6]=tris[t+6]; _camTri[7]=tris[t+7]; _camTri[8]=tris[t+8];
    if (pointTriDist2(px, py, pz, _camTri) < r2) return true;
  }
  return false;
}
// Goat body ellipsoid in app space (goat root sits at groundY+g.y; model center +48.5,
// ~1.05 scale UE3 mesh). Half axes: forward 96, vertical 74, lateral 56 incl. probe margin.
function goatEllipsoidNorm(px, py, pz, g, baseY) {
  const fx = Math.sin(g.yaw), fz = Math.cos(g.yaw);
  const dx = px - g.x, dz = pz - g.z;
  const lf = dx * fx + dz * fz, lr = -dx * fz + dz * fx;
  const ly = py - (baseY + 62);
  return Math.sqrt((lf / 96) ** 2 + (ly / 74) ** 2 + (lr / 56) ** 2);
}
const _camClip = { dist: 0, clippedWorld: false, clippedGoat: false, goatStandoff: 0, worldClear: 0, requested: 0 };
function clipOrbitalBoom(target, dirx, diry, dirz, reqDist, g, baseY) {
  const maxLen = Math.max(reqDist, CAM_STANDOFF_LEN);
  let worldClear = maxLen;
  let clippedWorld = false;
  if (state.collision) {
    const steps = Math.max(1, Math.ceil(maxLen / CAM_CLIP_STEP));
    let clear = 0;
    for (let s = 1; s <= steps; s++) {
      const d = maxLen * s / steps;
      if (cameraSphereBlocked(target[0] + dirx * d, target[1] + diry * d, target[2] + dirz * d, CAM_PROBE_R)) {
        clippedWorld = true;
        break;
      }
      clear = d;
    }
    worldClear = clear;
  }
  // Minimum distance along this boom ray that clears the goat body ellipsoid.
  let minGoat = 0;
  if (goatEllipsoidNorm(target[0], target[1], target[2], g, baseY) < 1) {
    const cap = 320;
    for (let d = 2; d <= cap; d += 2) {
      if (goatEllipsoidNorm(target[0] + dirx * d, target[1] + diry * d, target[2] + dirz * d, g, baseY) >= 1) { minGoat = d; break; }
      minGoat = cap;
    }
  }
  const want = Math.max(reqDist, minGoat);
  const effective = Math.min(worldClear, want);
  _camClip.dist = effective;
  _camClip.clippedWorld = clippedWorld && worldClear < want - 0.01;
  _camClip.clippedGoat = minGoat > reqDist + 0.01 && effective >= minGoat - 0.01;
  _camClip.goatStandoff = minGoat;
  _camClip.worldClear = worldClear;
  _camClip.requested = reqDist;
  return _camClip;
}

// ---------- render loop ----------
const camTarget = [0, 0, 0];
const camEye = [0, 0, 0];
const UP = [0, 1, 0];
let viewProj = null;
const _proj = new Float32Array(16), _view = new Float32Array(16), _vp = new Float32Array(16), _viewR = new Float32Array(16);
const _gTrans = new Float32Array(16), _gRot = new Float32Array(16), _gScale = new Float32Array(16), _gModel = new Float32Array(16), _gOut = new Float32Array(16);
const _gR2 = new Float32Array(16), _gR3 = new Float32Array(16);
const GOAT_COLOR = [1.55, 1.5, 1.42];
const lightDir = [0.35, 0.8, 0.45];
// Cooked lighting.json dominant sun (UE ray dir -> app world direction-to-light)
// and skylight hemisphere ambient for UE3's non-lightmapped dynamic base pass.
const SUN_DIR = [0.21352655, 0.68988765, -0.69170908];
const SUN_RAD = [3.5, 2.6575484, 1.9617470];
const SKY_AMB = [0.0850692, 0.0724861, 0.1315874];
const IDENTITY4 = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
const ZERO3 = new Float32Array([0, 0, 0]);
const ENV_DIR_DEF = new Float32Array([0, 1, 0]);
const ONE2 = new Float32Array([1, 1]);
const DETAIL_DEF = new Float32Array([3, 3]);
const _pw = new Float32Array(4);
const _ragQ4 = new Float32Array(4);
const _transDepthCmp = (a, b) => b._d2 - a._d2;
function recordWallContact(c, obj, x, z, feetY, nx, nz, ny, top, pen, kind) {
  if (obj !== state.goat) return;
  if (top <= feetY + 40) return;
  if (kind === 'tri') {
    const g = c.grid;
    if (g) {
      const CELL = g.CELL, ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
      let bestTop = top;
      const offs = g.offsets, ct = g.cellTris;
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const cx = ix + dx, cz = iz + dz;
        if (cx < g.ix0 || cx >= g.ix0 + g.nx || cz < g.iz0 || cz >= g.iz0 + g.nz) continue;
        const ci = (cx - g.ix0) * g.nz + (cz - g.iz0);
        const e = offs[ci + 1];
        for (let k = offs[ci]; k < e; k++) {
          const ti = ct[k];
          const tnx = c.triNormals[ti * 3], tny = c.triNormals[ti * 3 + 1], tnz = c.triNormals[ti * 3 + 2];
          if (Math.abs(tny) >= 0.5) continue;
          if (tnx * nx + tnz * nz < 0.8) continue;
          const bb = ti * 6;
          if (c.triBounds[bb + 3] < x - 120 || c.triBounds[bb] > x + 120 ||
              c.triBounds[bb + 5] < z - 120 || c.triBounds[bb + 2] > z + 120) continue;
          const ty = c.triBounds[bb + 4];
          if (ty > bestTop) bestTop = ty;
        }
      }
      top = bestTop;
    }
  }
  const prev = state.wallContact;
  if (!prev) state.wallContact = { nx, nz, ny, top, pen, kind };
  else if (pen > prev.pen) { prev.nx = nx; prev.nz = nz; prev.ny = ny; prev.top = top; prev.pen = pen; prev.kind = kind; }
}


// Authentic UE3 LegacyHeightFog pass (3 authored HeightFog actors from
// lighting.json / captured HeightFogCommon.usf). Layer order and color
// normalization follow the captured Linux shader and old renderer port.
const _fogState = {
  scale: new Float32Array(3), ext: new Float32Array(3), start: new Float32Array(3),
  minH: new Float32Array(3), maxH: new Float32Array(3),
  col0: new Float32Array(3), col1: new Float32Array(3), col2: new Float32Array(3), count: 0,
};
const _camFwd = new Float32Array(3);
const _fogOrder = new Uint8Array(3);
let _fogLayers = null;
function fogLayers() {
  if (_fogLayers !== null) return _fogLayers;
  const raw = (skyMesh && skyMesh.header.heightFog) || [];
  _fogLayers = raw.slice().sort((a, b) => b.height - a.height).slice(0, 3);
  for (const L of _fogLayers) {
    L._scale = Math.log2(Math.max(1e-8, Math.fround(1 - L.density)));
    L._ext = L.extinctionDistance !== undefined ? L.extinctionDistance : 100000000;
    L._start = Math.max(0, L.startDist || 0);
    const br = L.lightBrightness || 0;
    L._col = [
      Math.pow(L.lightColor[0], 2.2) * br / Math.log(0.5),
      Math.pow(L.lightColor[1], 2.2) * br / Math.log(0.5),
      Math.pow(L.lightColor[2], 2.2) * br / Math.log(0.5),
    ];
  }
  return _fogLayers;
}
function updateHeightFog(camEyeV, camTargetV) {
  let f = _camFwd;
  f[0] = camTargetV[0] - camEyeV[0]; f[1] = camTargetV[1] - camEyeV[1]; f[2] = camTargetV[2] - camEyeV[2];
  const fl = Math.hypot(f[0], f[1], f[2]) || 1;
  f[0] /= fl; f[1] /= fl; f[2] /= fl;
  const layers = fogLayers();
  if (!layers.length) { _fogState.count = 0; return; }
  const n = layers.length;
  const camY = camEyeV[1];
  let count = 0;
  for (let asc = n - 1; asc >= 0; asc--) {
    if (layers[asc].height > camY) {
      for (let dsc = 0; dsc <= asc; dsc++) _fogOrder[count++] = dsc;
      break;
    }
    _fogOrder[count++] = asc;
  }
  for (let slot = 0; slot < count; slot++) {
    const si = _fogOrder[slot], L = layers[si];
    _fogState.scale[slot] = L._scale;
    _fogState.ext[slot] = L._ext;
    _fogState.start[slot] = L._start;
    _fogState.minH[slot] = si + 1 < n ? layers[si + 1].height : -262144;
    _fogState.maxH[slot] = L.height;
    const col = slot === 0 ? _fogState.col0 : (slot === 1 ? _fogState.col1 : _fogState.col2);
    col[0] = L._col[0]; col[1] = L._col[1]; col[2] = L._col[2];
  }
  _fogState.count = count;
}
function setFogUniforms(u, camEyeV) {
  gl.uniform3fv(u.camFwd, _camFwd);
  gl.uniform3fv(u.fogScale, _fogState.scale);
  gl.uniform3fv(u.fogExt, _fogState.ext);
  gl.uniform3fv(u.fogStart, _fogState.start);
  gl.uniform3fv(u.fogMinH, _fogState.minH);
  gl.uniform3fv(u.fogMaxH, _fogState.maxH);
  gl.uniform3fv(u.fogCol0, _fogState.col0);
  gl.uniform3fv(u.fogCol1, _fogState.col1);
  gl.uniform3fv(u.fogCol2, _fogState.col2);
  gl.uniform1f(u.fogCount, _fogState.count);
  gl.uniform1f(u.camY, camEyeV[1]);
}

// Cache last uploaded basic-pass uniform values so consecutive static/actor
// draws that share material state skip redundant WebGL calls (Firefox in-process
// WebGL marshals every uniform call; ~57 draws share most of these per frame).
const basicUniformCache = {
  color: new Float32Array([NaN, NaN, NaN]), shade: NaN, alphaTest: NaN,
  opacity: NaN, reflMode: NaN, reflScale: new Float32Array([NaN, NaN, NaN]),
  specColor: new Float32Array([NaN, NaN, NaN]), specPow: NaN,
  uvScale: new Float32Array([NaN, NaN]), emissive: new Float32Array([NaN, NaN, NaN]),
  receivesSun: NaN, vlm: NaN, hasShadow: NaN, sun: new Float32Array([NaN, NaN, NaN]),
  envDir: new Float32Array([NaN, NaN, NaN]), envRad: new Float32Array([NaN, NaN, NaN]),
  envUp: new Float32Array([NaN, NaN, NaN]), envLo: new Float32Array([NaN, NaN, NaN]),
  useNormal: NaN, useDetail: NaN, useTex: NaN, normalScale: new Float32Array([NaN, NaN]),
  detailScale: new Float32Array([NaN, NaN]),
};
// Last bound texture per basic-pass sampler unit and last active unit. Cleared
// at frame setup and after the sky pass changes unit 0/3 bindings.
const basicTextureCache = { unit: 0, tex0: null, nrm: null, det: null, refl: null };
function setUniform3Cached(loc, c, v) {
  const x = v[0], y = v[1], z = v[2];
  if (c[0] === x && c[1] === y && c[2] === z) return;
  c[0] = x; c[1] = y; c[2] = z;
  gl.uniform3f(loc, x, y, z);
}
function setUniform2Cached(loc, c, x, y) {
  if (c[0] === x && c[1] === y) return;
  c[0] = x; c[1] = y;
  gl.uniform2f(loc, x, y);
}
function _invalidateBasicCache() {
  for (const k in basicUniformCache) {
    const c = basicUniformCache[k];
    if (typeof c === 'number') basicUniformCache[k] = NaN;
    else if (c.length === 2) { c[0] = NaN; c[1] = NaN; }
    else { c[0] = NaN; c[1] = NaN; c[2] = NaN; }
  }
}
const _sunTmp = new Float32Array(3);
function applyBasicDraw(d) {
  gl.bindVertexArray(d.vao);
  setUniform3Cached(uniforms.basic.color, basicUniformCache.color, d.color);
  let v = d.shade;
  if (basicUniformCache.shade !== v) { basicUniformCache.shade = v; gl.uniform1f(uniforms.basic.shade, v); }
  v = d.masked ? 1.0 : 0.0;
  if (basicUniformCache.alphaTest !== v) { basicUniformCache.alphaTest = v; gl.uniform1f(uniforms.basic.alphaTest, v); }
  v = d.opacity !== undefined ? d.opacity : 1.0;
  if (basicUniformCache.opacity !== v) { basicUniformCache.opacity = v; gl.uniform1f(uniforms.basic.opacity, v); }
  v = d.reflMode || 0.0;
  if (basicUniformCache.reflMode !== v) { basicUniformCache.reflMode = v; gl.uniform1f(uniforms.basic.reflMode, v); }
  setUniform3Cached(uniforms.basic.reflScale, basicUniformCache.reflScale, d.reflScale || ZERO3);
  setUniform3Cached(uniforms.basic.specColor, basicUniformCache.specColor, d.specColor || ZERO3);
  v = d.specPow || 15.0;
  if (basicUniformCache.specPow !== v) { basicUniformCache.specPow = v; gl.uniform1f(uniforms.basic.specPow, v); }
  setUniform2Cached(uniforms.basic.uvScale, basicUniformCache.uvScale, d.uvScale[0], d.uvScale[1]);
  setUniform3Cached(uniforms.basic.emissive, basicUniformCache.emissive, d.emissive || ZERO3);
  v = d.receivesSun || 0.0;
  if (basicUniformCache.receivesSun !== v) { basicUniformCache.receivesSun = v; gl.uniform1f(uniforms.basic.receivesSun, v); }
  v = d.vlm ? 1.0 : 0.0;
  if (basicUniformCache.vlm !== v) { basicUniformCache.vlm = v; gl.uniform1f(uniforms.basic.vlm, v); }
  v = d.hasShadow ? 1.0 : 0.0;
  if (basicUniformCache.hasShadow !== v) { basicUniformCache.hasShadow = v; gl.uniform1f(uniforms.basic.hasShadow, v); }
  const de = d.env;
  if (de) {
    const dom = d.sunRel === 0 ? 0 : (de.dom !== undefined ? de.dom : 1);
    _sunTmp[0] = SUN_RAD[0] * dom; _sunTmp[1] = SUN_RAD[1] * dom; _sunTmp[2] = SUN_RAD[2] * dom;
    setUniform3Cached(uniforms.basic.sunRadiance, basicUniformCache.sun, _sunTmp);
    setUniform3Cached(uniforms.basic.envDir, basicUniformCache.envDir, de.dir || ENV_DIR_DEF);
    setUniform3Cached(uniforms.basic.envRadiance, basicUniformCache.envRad, de.rad || ZERO3);
    setUniform3Cached(uniforms.basic.envUpper, basicUniformCache.envUp, de.up);
    setUniform3Cached(uniforms.basic.envLower, basicUniformCache.envLo, de.lo);
  } else {
    const sr = d.sunRel === 0 ? 0 : 1;
    _sunTmp[0] = SUN_RAD[0] * sr; _sunTmp[1] = SUN_RAD[1] * sr; _sunTmp[2] = SUN_RAD[2] * sr;
    setUniform3Cached(uniforms.basic.sunRadiance, basicUniformCache.sun, _sunTmp);
  }
  v = d.normalTex ? 1.0 : 0.0;
  if (basicUniformCache.useNormal !== v) { basicUniformCache.useNormal = v; gl.uniform1f(uniforms.basic.useNormal, v); }
  v = d.detailTex ? 1.0 : 0.0;
  if (basicUniformCache.useDetail !== v) { basicUniformCache.useDetail = v; gl.uniform1f(uniforms.basic.useDetail, v); }
  const ns = d.normalScale || ONE2, ds = d.detailScale || DETAIL_DEF;
  setUniform2Cached(uniforms.basic.normalScale, basicUniformCache.normalScale, ns[0], ns[1]);
  setUniform2Cached(uniforms.basic.detailScale, basicUniformCache.detailScale, ds[0], ds[1]);
  if (d.normalTex) {
    if (basicTextureCache.nrm !== d.normalTex) {
      if (basicTextureCache.unit !== 4) { gl.activeTexture(gl.TEXTURE4); basicTextureCache.unit = 4; }
      gl.bindTexture(gl.TEXTURE_2D, d.normalTex); basicTextureCache.nrm = d.normalTex;
    }
  }
  if (d.detailTex) {
    if (basicTextureCache.det !== d.detailTex) {
      if (basicTextureCache.unit !== 5) { gl.activeTexture(gl.TEXTURE5); basicTextureCache.unit = 5; }
      gl.bindTexture(gl.TEXTURE_2D, d.detailTex); basicTextureCache.det = d.detailTex;
    }
  }
  if (d.reflTex) {
    if (basicTextureCache.refl !== d.reflTex) {
      if (basicTextureCache.unit !== 3) { gl.activeTexture(gl.TEXTURE3); basicTextureCache.unit = 3; }
      gl.bindTexture(gl.TEXTURE_2D, d.reflTex); basicTextureCache.refl = d.reflTex;
    }
  }
  if (d.tex) {
    if (basicTextureCache.tex0 !== d.tex) {
      if (basicTextureCache.unit !== 0) { gl.activeTexture(gl.TEXTURE0); basicTextureCache.unit = 0; }
      gl.bindTexture(gl.TEXTURE_2D, d.tex); basicTextureCache.tex0 = d.tex;
    }
    if (basicUniformCache.useTex !== 1.0) { basicUniformCache.useTex = 1.0; gl.uniform1f(uniforms.basic.useTex, 1.0); }
  } else if (basicUniformCache.useTex !== 0.0) {
    basicUniformCache.useTex = 0.0; gl.uniform1f(uniforms.basic.useTex, 0.0);
  }
  gl.drawElements(gl.TRIANGLES, d.count, d.type, 0);
}

function renderFrame(dt) {
  const w = canvas.width, h = canvas.height;
  const revDepth = ensureSceneFbo(w, h);
  gl.bindFramebuffer(gl.FRAMEBUFFER, revDepth ? sceneFbo : null);
  gl.viewport(0, 0, w, h);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(revDepth ? gl.GEQUAL : gl.LEQUAL);
  gl.disable(gl.BLEND);
  gl.clearDepth(revDepth ? 0.0 : 1.0);
  gl.clearColor(0.42, 0.58, 0.76, 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  const g = state.goat;
  const groundY = state.groundY;
  let camUp = (state.viewOverride && state.viewOverride.up) || UP;
  if (state.viewOverride) {
    camEye[0] = state.viewOverride.eye[0]; camEye[1] = state.viewOverride.eye[1]; camEye[2] = state.viewOverride.eye[2];
    camTarget[0] = state.viewOverride.target[0]; camTarget[1] = state.viewOverride.target[1]; camTarget[2] = state.viewOverride.target[2];
  } else if (state.appMode === 'board') {
    computeBoardCamera(w, h, camEye, camTarget, state.swoop.curUp);
    camUp = state.swoop.curUp;
  } else if (state.swoop.active) {
    // Butter-smooth GTA-style camera swoop: quaternion SLERP on camera
    // orientation + quintic smoothstep on eye position with a gentle vertical
    // lift. Zero gimbal twist, zero velocity jump at handoff (C1 continuous).
    const sw = state.swoop;
    const s = Math.max(0, Math.min(1, sw.t));
    const u = s * s * s * (s * (s * 6 - 15) + 10);
    let goalEye, goalQuat;
    if (sw.dir === 'in') {
      goalEye = sw.goalEye;
      goalQuat = sw.goalQuat;
    } else {
      const bEye = [0, 0, 0], bTarget = [0, 0, 0], bUp = [0, 0, 0];
      computeBoardCamera(w, h, bEye, bTarget, bUp);
      goalEye = bEye;
      goalQuat = basisToQuat(bEye, bTarget, bUp);
    }
    const om = 1 - u;
    const arcLift = 650 * 4 * u * om;
    camEye[0] = sw.fromEye[0] * om + goalEye[0] * u;
    camEye[1] = sw.fromEye[1] * om + goalEye[1] * u + arcLift;
    camEye[2] = sw.fromEye[2] * om + goalEye[2] * u;
    const q = quatSlerp(sw.fromQuat, goalQuat, u);
    const fwd = [0, 0, 0];
    quatToForwardUp(q, fwd, sw.curUp);
    camTarget[0] = camEye[0] + fwd[0] * 1000;
    camTarget[1] = camEye[1] + fwd[1] * 1000;
    camTarget[2] = camEye[2] + fwd[2] * 1000;
    camUp = sw.curUp;
  } else {
    camTarget[0] = g.x; camTarget[1] = groundY + g.y + state.camTargetYOff; camTarget[2] = g.z;
    const cp = Math.cos(state.camPitch), sp = Math.sin(state.camPitch);
    const fx = Math.sin(state.camYaw) * cp, fy = sp, fz = Math.cos(state.camYaw) * cp;
    const clip = clipOrbitalBoom(camTarget, -fx, -fy, -fz, state.camDist, g, groundY + g.y);
    state.lastCameraClip = clip;
    camEye[0] = camTarget[0] - fx * clip.dist;
    camEye[1] = camTarget[1] - fy * clip.dist;
    camEye[2] = camTarget[2] - fz * clip.dist;
    // Camera boom floor clip: keep the orbital camera above the current floor
    // only when the target itself is above that floor (avoid collapsing t -> 0
    // when falling past a ledge below a stale groundY).
    const minEyeY = groundY + 8;
    if (camTarget[1] > minEyeY + 1 && camEye[1] < minEyeY) {
      const denom = camTarget[1] - camEye[1];
      const t = denom > 1e-3 ? Math.max(0.05, Math.min(1, (camTarget[1] - minEyeY) / denom)) : 0.05;
      camEye[0] = camTarget[0] + (camEye[0] - camTarget[0]) * t;
      camEye[1] = minEyeY;
      camEye[2] = camTarget[2] + (camEye[2] - camTarget[2]) * t;
    }
  }

  // Adaptive near plane: as close as allowed when zoomed in, up to 40 units at
  // normal boom distance. Depth precision scales with near; near=40 increases
  // z-buffer separation ~10x vs near=4 at the 8k-10k shelf/pot distances where
  // overlapping surfaces fought on distant camera moves.
  const camDistNow = Math.hypot(camTarget[0] - camEye[0], camTarget[1] - camEye[1], camTarget[2] - camEye[2]);
  const nearPlane = Math.max(4, Math.min(40, camDistNow * 0.09));
  const proj = mat4Perspective(state.vfov, w / h, nearPlane, 260000, _proj);
  // Reversed-Z: negate clip-space z so near maps to depth 1.0 and far to 0.0.
  if (revDepth) { proj[10] = -proj[10]; proj[14] = -proj[14]; }
  const lc = state.lastCamera || (state.lastCamera = { eye: [0, 0, 0], target: [0, 0, 0], near: 4, far: 260000 });
  lc.eye[0] = camEye[0]; lc.eye[1] = camEye[1]; lc.eye[2] = camEye[2];
  lc.target[0] = camTarget[0]; lc.target[1] = camTarget[1]; lc.target[2] = camTarget[2];
  lc.near = nearPlane; lc.far = 260000; lc.reversed = revDepth;
  const view = mat4LookAt(camEye, camTarget, camUp, _view);
  // Rotation-only view: all vertex shaders subtract uCamPos in camera-relative
  // space so world-coordinate magnitude (~100k-460k) never enters depth clip math.
  for (let i = 0; i < 16; i++) _viewR[i] = view[i];
  _viewR[12] = 0; _viewR[13] = 0; _viewR[14] = 0;
  viewProj = mat4Multiply(proj, _viewR, _vp);
  if (state.appMode === 'board') projectBoardGoatBadge(viewProj, camEye);
  updateHeightFog(camEye, camTarget);

  // Authentic Launchpad world: house/room, floor, speakers, props, base, BSP
  gl.useProgram(basicProg);
  gl.uniformMatrix4fv(uniforms.basic.vp, false, viewProj);
  gl.uniformMatrix4fv(uniforms.basic.model, false, IDENTITY4);
  gl.uniform3fv(uniforms.basic.light, SUN_DIR);
  gl.uniform3fv(uniforms.basic.camPos, camEye);
  gl.uniform3fv(uniforms.basic.sunRadiance, SUN_RAD);
  gl.uniform3fv(uniforms.basic.envDir, ENV_DIR_DEF);
  gl.uniform3fv(uniforms.basic.envRadiance, ZERO3);
  gl.uniform3fv(uniforms.basic.envUpper, ZERO3);
  gl.uniform3fv(uniforms.basic.envLower, ZERO3);
  gl.uniform3fv(uniforms.basic.emissive, ZERO3);
  gl.uniform1f(uniforms.basic.receivesSun, 0.0);
  gl.uniform1f(uniforms.basic.vlm, 0.0);
  gl.uniform1f(uniforms.basic.hasShadow, 0.0);
  gl.uniform1f(uniforms.basic.useNormal, 0.0);
  gl.uniform1f(uniforms.basic.useDetail, 0.0);
  gl.uniform2f(uniforms.basic.normalScale, 1, 1);
  gl.uniform2f(uniforms.basic.detailScale, 3, 3);
  gl.uniform1i(uniforms.basic.tex, 0);
  gl.uniform1i(uniforms.basic.normalTex, 4);
  gl.uniform1i(uniforms.basic.detailTex, 5);
  gl.activeTexture(gl.TEXTURE0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, textures.lm_avg);
  gl.uniform1i(uniforms.basic.lmAvg, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, textures.lm_dir);
  gl.uniform1i(uniforms.basic.lmDir, 2);
  const lmAtlasMeta = (state.sceneHeader && state.sceneHeader.lmAtlas) || null;
  gl.uniform2f(uniforms.basic.lmTexel, lmAtlasMeta ? 1 / lmAtlasMeta.w : 1 / 2048, lmAtlasMeta ? 1 / lmAtlasMeta.h : 1 / 4096);
  gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, textures.lm_shadow || null);
  gl.uniform1i(uniforms.basic.lmShadow, 6);
  gl.uniform2f(uniforms.basic.shadowTexel, lmAtlasMeta && lmAtlasMeta.shadowW ? 1 / lmAtlasMeta.shadowW : 1 / 2048, lmAtlasMeta && lmAtlasMeta.shadowH ? 1 / lmAtlasMeta.shadowH : 1 / 2048);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, textures.cube ? textures.cube.Level_02 : null);
  gl.uniform1i(uniforms.basic.reflTex, 3);
  setFogUniforms(uniforms.basic, camEye);
  gl.activeTexture(gl.TEXTURE0);
  // Sort translucent glass back-to-front for stable alpha compositing.
  if (staticTransDraws.length > 1) {
    for (let ti = 0, tn = staticTransDraws.length; ti < tn; ti++) {
      const d = staticTransDraws[ti];
      const dx = d.center[0] - camEye[0], dy = d.center[1] - camEye[1], dz = d.center[2] - camEye[2];
      d._d2 = dx * dx + dy * dy + dz * dz;
    }
    staticTransDraws.sort(_transDepthCmp);
  }
  // Direct uniform defaults/texture binds above bypass applyBasicDraw caches.
  _invalidateBasicCache();
  basicTextureCache.unit = 0; basicTextureCache.tex0 = null; basicTextureCache.nrm = null; basicTextureCache.det = null; basicTextureCache.refl = null;
  // UE3 models are single-sided: mirroring to app space makes front faces CW.
  // Back-face culling removes hidden faces from closed opaque world/prop meshes
  // (less GPU fill/vertex work); translucent glass/additive passes stay two-sided.
  gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CW);
  // pass 0 opaque/masked (two-sided foliage disables culling per draw),
  // pass 1 sorted translucent glass (alpha blend, no depth write), pass 2 additive
  let _cullOn = true;
  for (let di = 0, dn = staticDraws.length; di < dn; di++) {
    const d = staticDraws[di];
    if (d.translucent || d.additive) continue;
    const wantCull = !d.twoSided;
    if (wantCull !== _cullOn) {
      if (wantCull) gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE);
      _cullOn = wantCull;
    }
    applyBasicDraw(d);
  }
  if (!_cullOn) { gl.enable(gl.CULL_FACE); _cullOn = true; }
  // UE3 CULL_DISTANCE_TO_BOUNDS LOD selection (hFOV / DefaultFOV 70 scaling).
  const fovRatio = (state.hfov * 180 / Math.PI) / 70;
  for (let li = 0, ln = lodActors.length; li < ln; li++) {
    const la = lodActors[li];
    let dx = 0, dy = 0, dz = 0;
    if (camEye[0] < la.min[0]) dx = la.min[0] - camEye[0]; else if (camEye[0] > la.max[0]) dx = camEye[0] - la.max[0];
    if (camEye[1] < la.min[1]) dy = la.min[1] - camEye[1]; else if (camEye[1] > la.max[1]) dy = camEye[1] - la.max[1];
    if (camEye[2] < la.min[2]) dz = la.min[2] - camEye[2]; else if (camEye[2] > la.max[2]) dz = camEye[2] - la.max[2];
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) * fovRatio;
    const level = dist >= la.maxRange * la.ratio / la.count ? 1 : 0;
    la.current = level;
    const ld = level === 1 ? la.draw1 : la.draw0;
    for (let k = 0, kn = ld.length; k < kn; k++) applyBasicDraw(ld[k]);
  }

  // Authentic dynamic props: real Level_MMO_Launchpad actors at authored
  // transforms (or exact physics displacement) with their cooked materials,
  // VLM/lightmap bindings and dominant-sun shadow data. Drawn with opaque world
  // before sky/translucent so glass blends over them correctly.
  for (let pi = 0, pn = physicsProps.length; pi < pn; pi++) {
    const p = physicsProps[pi];
    if (!p.draws || !p.draws.length) continue;
    // T(center+delta) * RY(ang) * T(-baseCenter) * authoredModel
    mat4Translate(-p.baseX, -p.baseY, -p.baseZ, _gScale);
    mat4Multiply(_gScale, p.model, _gModel);
    mat4RotateY(p.ang, _gRot);
    mat4Multiply(_gRot, _gModel, _gR2);
    mat4Translate(p.x, p.y, p.z, _gTrans);
    mat4Multiply(_gTrans, _gR2, _gOut);
    gl.uniformMatrix4fv(uniforms.basic.model, false, _gOut);
    const pd = p.draws;
    for (let k = 0; k < pd.length; k++) applyBasicDraw(pd[k]);
  }
  gl.uniformMatrix4fv(uniforms.basic.model, false, IDENTITY4);
  gl.disable(gl.CULL_FACE);

  // Authentic sky domes first as background (no depth); opaque world draws over them.
  if (skyMesh && skyTex) {
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(revDepth ? gl.GEQUAL : gl.LEQUAL); gl.depthMask(false);
    // SM_SkySphere winding/normals face inward and the cooked sky materials are
    // single-sided (twoSided=false). Back-face cull so the smaller SpaceBG_Mat
    // sphere at high altitude disappears when the camera is outside it instead
    // of drawing its interior as coarse polygons over the enclosing dome.
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CW);
    gl.useProgram(skyProg);
    gl.uniformMatrix4fv(uniforms.sky.vp, false, viewProj);
    gl.uniform3fv(uniforms.sky.camPos, camEye);
    gl.uniform1f(uniforms.sky.depthSign, revDepth ? -1.0 : 1.0);
    gl.uniform1f(uniforms.sky.time, performance.now() / 1000);
    gl.uniform3fv(uniforms.sky.sunDir, skyMesh.header.sunDir);
    gl.uniform3fv(uniforms.sky.sunRadiance, skyMesh.header.sunRadiance);
    gl.uniform1f(uniforms.sky.outputGamma, 1.0 / 2.2);
    setFogUniforms(uniforms.sky, camEye);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, skyTex.cloud);
    gl.uniform1i(uniforms.sky.cloudMask, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, skyTex.cloudNormal);
    gl.uniform1i(uniforms.sky.cloudNormal, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, skyTex.stars);
    gl.uniform1i(uniforms.sky.stars, 2);
    gl.bindVertexArray(skyMesh.vao);
    const _domes = skyMesh.header;
    for (let di = 0; di < 2; di++) {
      const dome = di === 0 ? _domes.main : _domes.secondary;
      const p = dome.params;
      gl.uniformMatrix4fv(uniforms.sky.model, false, dome.model);
      gl.uniform1f(uniforms.sky.speed, p.speed);
      gl.uniform3fv(uniforms.sky.horizon, p.horizonColor);
      gl.uniform3fv(uniforms.sky.zenith, p.zenithColor);
      gl.uniform1f(uniforms.sky.cloudBrightness, p.cloudBrightness);
      gl.uniform1f(uniforms.sky.cloudDarkness, p.cloudDarkness);
      gl.uniform1f(uniforms.sky.cloudOpacity, p.cloudOpacity);
      gl.uniform1f(uniforms.sky.rimBrightness, p.rimBrightness);
      gl.uniform1f(uniforms.sky.skyBrightness, p.skyBrightness);
      gl.uniform1f(uniforms.sky.starTiling, p.starTiling);
      gl.uniform3fv(uniforms.sky.rimColor, p.rimColor);
      gl.uniform1f(uniforms.sky.rimColorAlpha, p.rimColorAlpha);
      gl.uniform3fv(uniforms.sky.starColor, p.starColor);
      gl.uniform1f(uniforms.sky.starColorAlpha, p.starColorAlpha);
      gl.uniform3fv(uniforms.sky.sunColor, p.sunColor);
      gl.uniform1f(uniforms.sky.sunColorAlpha, p.sunColorAlpha);
      gl.uniform1f(uniforms.sky.starsEnabled, p.stars);
      gl.uniform1f(uniforms.sky.largeSun, p.largeSun);
      gl.drawElements(gl.TRIANGLES, skyMesh.count, gl.UNSIGNED_SHORT, 0);
    }
    gl.disable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, textures.lm_avg);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, textures.lm_dir);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, textures.cube ? textures.cube.Level_02 : null);
    gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(basicProg);
    // Sky bound its own textures on units 0/1/2 and cube on 3.
    basicTextureCache.unit = 0; basicTextureCache.tex0 = null; basicTextureCache.refl = null;
  }

  if (staticTransDraws.length && !state.glassHidden) {
    // Authentic UE3 glass draw state (glass-base.json): GL_CULL_FACE true,
    // GL_FRONT culled (single-sided pane, one layer instead of double-blending
    // front+back). Mirroring UE->app flips winding, so with frontFace(CW)
    // GL_FRONT corresponds to the UE-kept face; same winding state as opaque.
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); gl.frontFace(gl.CW);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    for (let ti = 0, tn = staticTransDraws.length; ti < tn; ti++) applyBasicDraw(staticTransDraws[ti]);
    gl.disable(gl.BLEND); gl.depthMask(true); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
  }
  for (let oi = 0, on = ledOverlayDraws.length; oi < on; oi++) {
    const o = ledOverlayDraws[oi];
    if (o.col > state.thermosStep) continue;
    applyBasicDraw(o.draw);
  }
  for (let di = 0, dn = staticDraws.length; di < dn; di++) {
    const d = staticDraws[di];
    if (!d.additive) continue;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    applyBasicDraw(d);
    gl.disable(gl.BLEND); gl.depthMask(true); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  gl.uniform1f(uniforms.basic.opacity, 1.0);
  gl.uniform1f(uniforms.basic.reflMode, 0.0);
  gl.uniform3fv(uniforms.basic.reflScale, ZERO3);
  basicUniformCache.opacity = 1.0; basicUniformCache.reflMode = 0.0; basicUniformCache.reflScale[0] = 0; basicUniformCache.reflScale[1] = 0; basicUniformCache.reflScale[2] = 0;

  // Authentic extracted UE3 CasualMan dancing NPC (GPU skinning, Partyboy clip)
  if (dancer) {
    dancer.update(performance.now() / 1000);
    gl.useProgram(dancerProg);
    gl.uniformMatrix4fv(uniforms.dancer.vp, false, viewProj);
    gl.uniform3fv(uniforms.dancer.camPos, camEye);
    gl.uniformMatrix4fv(uniforms.dancer.model, false, dancer.model);
    gl.uniformMatrix4fv(uniforms.dancer.bones, false, dancer.skinned);
    gl.uniform3fv(uniforms.dancer.light, lightDir);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dancer.tex);
    gl.uniform1i(uniforms.dancer.tex, 0);
    gl.bindVertexArray(dancer.vao);
    gl.drawElements(gl.TRIANGLES, dancer.count, dancer.type, 0);
    // project dancer bounds to screen for debug diagnostics
    const bb = dancer.bboxLocal;
    let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    const pw = _pw;
    for (let ci = 0; ci < 8; ci++) {
      const bx = ci & 1 ? bb[3] : bb[0], by = ci & 2 ? bb[4] : bb[1], bz = ci & 4 ? bb[5] : bb[2];
      transformPoint(dancer.model, bx, by, bz, pw);
      const rx = pw[0] - camEye[0], ry = pw[1] - camEye[1], rz = pw[2] - camEye[2];
      const cx = viewProj[0]*rx + viewProj[4]*ry + viewProj[8]*rz + viewProj[12];
      const cy = viewProj[1]*rx + viewProj[5]*ry + viewProj[9]*rz + viewProj[13];
      const cw = viewProj[3]*rx + viewProj[7]*ry + viewProj[11]*rz + viewProj[15];
      if (cw <= 0.001) continue;
      const sx = (cx / cw * 0.5 + 0.5) * w;
      const sy = (1 - (cy / cw * 0.5 + 0.5)) * h;
      if (sx < minx) minx = sx; if (sx > maxx) maxx = sx;
      if (sy < miny) miny = sy; if (sy > maxy) maxy = sy;
    }
    if (maxx > minx && maxy > miny) {
      const padPx = 0.06 * Math.max(maxx - minx, maxy - miny);
      const x0 = Math.max(0, Math.floor(minx - padPx)), y0 = Math.max(0, Math.floor(miny - padPx));
      const x1 = Math.min(w, Math.ceil(maxx + padPx)), y1 = Math.min(h, Math.ceil(maxy + padPx));
      if (!state.dancerScreenBBox) state.dancerScreenBBox = [x0, y0, x1 - x0, y1 - y0];
      else { state.dancerScreenBBox[0] = x0; state.dancerScreenBBox[1] = y0; state.dancerScreenBBox[2] = x1 - x0; state.dancerScreenBBox[3] = y1 - y0; }
    }
  }

  // Authentic goat mesh: GPU-skinned UE3 rig (hidden while in overhead Soundboard mode)
  if ((goatRig || goatModel) && state.appMode !== 'board') {
    mat4Translate(g.x, groundY + g.y + 48.5, g.z, _gTrans);
    if (state.ragdoll) {
      // Ragdoll uses upright yaw plus its own roll/pitch and never inherits a
      // stale wall-attached basis.
      mat4RotateY(g.yaw + Math.PI, _gRot);
      mat4RotateZ(g.roll || 0, _gR2);
      mat4Multiply(_gRot, _gR2, _gModel);
      mat4RotateX(g.pitch || 0, _gR3);
      mat4Multiply(_gModel, _gR3, _gRot);
    } else {
      // Explicit body basis from updateWallRunBasis (upright when not on a
      // wall, smoothly wall-attached while wall-running). Column-major columns
      // are [right, up, -forward] because the extracted mesh faces local -Z.
      const wb = g.wallBasis;
      _gRot[0] = wb.rx; _gRot[1] = wb.ry; _gRot[2] = wb.rz; _gRot[3] = 0;
      _gRot[4] = wb.ux; _gRot[5] = wb.uy; _gRot[6] = wb.uz; _gRot[7] = 0;
      _gRot[8] = -wb.fx; _gRot[9] = -wb.fy; _gRot[10] = -wb.fz; _gRot[11] = 0;
      _gRot[12] = 0; _gRot[13] = 0; _gRot[14] = 0; _gRot[15] = 1;
    }
    const gScale = (state.ragdollCtl && state.ragdollCtl.active) ? 1.0 : 1.05;
    mat4Scale(gScale, gScale, gScale, _gScale);
    mat4Multiply(_gRot, _gScale, _gModel);
    mat4Multiply(_gTrans, _gModel, _gOut);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, textures.goat_diff);
    if (goatRig) {
      const gc = g.clip || 'Idle';
      // Goat_AnimTree UDKAnimBlendBySpeed sprintBlendNode MinSpeed 500, MaxSpeed 554.
      const spd = state.goat.speed || 0;
      const sprintW = Math.max(0, Math.min(1, (spd - 500) / (554 - 500)));
      goatRig.update(dt, gc, FALL_BLEND[gc] ?? 0.12, sprintW);
      if (state.ragdollCtl && state.ragdollCtl.active) applyRagdollPose();
      else applyFloppyTongue(dt);
      gl.useProgram(goatProg);
      gl.uniformMatrix4fv(uniforms.goat.vp, false, viewProj);
      gl.uniform3fv(uniforms.goat.camPos, camEye);
      gl.uniformMatrix4fv(uniforms.goat.model, false, _gOut);
      gl.uniformMatrix4fv(uniforms.goat.bones, false, goatRig.skinned);
      gl.uniform3fv(uniforms.goat.color, GOAT_COLOR);
      gl.uniform1i(uniforms.goat.tex, 0);
      gl.bindVertexArray(goatRig.vao);
      gl.drawElements(gl.TRIANGLES, goatRig.count, goatRig.type, 0);
    } else {
      gl.useProgram(basicProg);
      gl.uniformMatrix4fv(uniforms.basic.model, false, IDENTITY4);
      gl.uniformMatrix4fv(uniforms.basic.vp, false, viewProj);
      gl.uniform3fv(uniforms.basic.light, lightDir);
      gl.uniform3fv(uniforms.basic.emissive, [0, 0, 0]);
      gl.uniform1f(uniforms.basic.receivesSun, 0.0);
      gl.uniform1f(uniforms.basic.vlm, 0.0);
      gl.uniform1f(uniforms.basic.hasShadow, 0.0);
      gl.uniform1f(uniforms.basic.useNormal, 0.0);
      gl.uniform1f(uniforms.basic.useDetail, 0.0);
      gl.uniform1f(uniforms.basic.alphaTest, 0.0);
      gl.uniform1i(uniforms.basic.tex, 0);
      gl.bindVertexArray(goatModel.subs[0].vao);
      gl.uniformMatrix4fv(uniforms.basic.model, false, _gOut);
      gl.uniform3fv(uniforms.basic.color, GOAT_COLOR);
      gl.uniform1f(uniforms.basic.shade, 0.0);
      gl.uniform2f(uniforms.basic.uvScale, 1, 1);
      gl.uniform1f(uniforms.basic.useTex, 1.0);
      gl.drawElements(gl.TRIANGLES, goatModel.subs[0].count, goatModel.subs[0].type, 0);
    }
  }

  // 64 authentic pad keycaps, instanced (base + lit overlays) using authentic pad base/text textures
  gl.useProgram(padProg);
  gl.uniformMatrix4fv(uniforms.pad.vp, false, viewProj);
  gl.uniform3fv(uniforms.pad.camPos, camEye);
  gl.uniform1f(uniforms.pad.pulse, state.beatPulse);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, textures.pad_base);
  gl.uniform1i(uniforms.pad.base, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, textures.pad_text01);
  gl.uniform1i(uniforms.pad.text0, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, textures.pad_text02);
  gl.uniform1i(uniforms.pad.text1, 2);
  const cube = scene.meshes['BuildBlock_01'];
  gl.bindVertexArray(litPadVAOs.baseVAO);
  gl.drawElementsInstanced(gl.TRIANGLES, cube.subs[0].count, cube.subs[0].type, 0, padList.length);
  gl.bindVertexArray(litPadVAOs.litVAO);
  gl.drawElementsInstanced(gl.TRIANGLES, cube.subs[0].count, cube.subs[0].type, 0, padList.length);
  gl.bindVertexArray(null);
  if (revDepth) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, sceneFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}

let lastTime = performance.now();
function animate(now) {
  const rawDt = now - lastTime;
  if (rawDt > 50 && HITCH.gaps.length < 200) {
    HITCH.gaps.push({ t: +(performance.now() - HITCH.t0).toFixed(1), dt: +rawDt.toFixed(1), phase: state.ready ? 'play' : 'load', lastMark: hitchLastMark() });
  }
  if (rawDt > 250) {
    const _warnNow = performance.now();
    if (!HITCH.lastWarnAt || _warnNow - HITCH.lastWarnAt > 5000) {
      HITCH.lastWarnAt = _warnNow;
      try {
        console.warn('HITCH_GAP ' + JSON.stringify({
          dt: +rawDt.toFixed(1), t: +(_warnNow - HITCH.t0).toFixed(1),
          phase: state.ready ? 'play' : 'load', frames: state.frames,
          lastMark: hitchLastMark(),
          lastMarks: HITCH.marks.slice(-6),
          audio: { buffers: state.audio.buffers.size, loading: state.audio.loading.size, decodeActive: state.audio.decodeActive || 0, decodeQueue: state.audio.decodeQueue ? state.audio.decodeQueue.length : 0, stats: state.audio.decodeStats || null },
          lastUploads: HITCH.uploads.slice(-3),
          slowUploads: HITCH.uploads.slice().sort((a, b) => (b.uploadMs + b.decodeMs) - (a.uploadMs + a.decodeMs)).slice(0, 4),
        }));
      } catch (e) {}
    }
  }
  const dt = Math.min(0.05, Math.max(0.0001, rawDt / 1000));
  lastTime = now;
  updateGame(dt);
  renderFrame(dt);
  state.frames++;
  if (!state.ready && state.frames >= 1) {
    state.ready = true;
    state.readyAt = performance.now();
    hitchMark('ready', { readyAt: +state.readyAt.toFixed(1), frames: state.frames });
    if (new URLSearchParams(location.search).has('diag')) console.log('HITCH_DUMP ' + window.__hitchDump());
    loadingEl.hidden = true;
    // Warm the authentic pad bank after the first playable frame (never on the
    // cold-load critical path). Decodes can run without a live AudioContext.
    startAudioPrefetch();
  }
  requestAnimationFrame(animate);
}

async function init() {
  const _lt = { shaderCompileMs: +_shaderCompileMs.toFixed(1) };
  state.loadTimings = _lt;
  let _t = performance.now();
  const _initStart = _t;
  const _loadT0 = _t;
  // Begin fetching the static-build worker scripts now so its module + core
  // script are loaded by the time scene.bin is parsed (avoids being queued
  // behind the world texture request burst on HTTP/1.1).
  let staticWorkerPre = null, staticWorkerReady = Promise.resolve();
  try {
    staticWorkerPre = new Worker('static-build-worker.js');
    staticWorkerReady = new Promise(res => {
      const done = () => res();
      staticWorkerPre.addEventListener('message', ev => { if (ev.data && ev.data.ready) done(); }, { once: true });
      staticWorkerPre.addEventListener('error', done, { once: true });
      setTimeout(done, 300);
    });
  } catch (e) {}
  const BASE_TEX_JOBS = [
    ['pad_base', 'assets/pad_base.webp', 0.5],
    ['pad_text01', 'assets/pad_text01.webp', 0.5],
    ['pad_text02', 'assets/pad_text02.webp', 0.5],
    ['goat_diff', 'assets/goat_diff.webp', 0.5],
    ['BeachBall', 'assets/tex/BeachBall.webp', 0.0],
    ['Chairs_Table_Stereo_Thermos_Dif_01', 'assets/tex/Chairs_Table_Stereo_Thermos_Dif_01.webp', 0.0],
    ['PaperWhite_01', 'assets/tex/PaperWhite_01.webp', 0.0],
    ['PaperBoxGray_01', 'assets/tex/PaperBoxGray_01.webp', 0.0],
  ];
  // Single deduped texture load table: every URL/options pair decodes once.
  const texPromises = new Map();
  const loadTex = loadTexShared;
  _t = performance.now();
  const [ab, dancerData, goatRigData, colAb, ragdollData, authPropData, audioMeta, padTriggerData, skyAb, initRmSet] = await Promise.all([
    _coreFetch.scene, _coreFetch.dancer, _coreFetch.goatRig, _coreFetch.collision, _coreFetch.ragdoll,
    _coreFetch.props, _coreFetch.audioMeta, _coreFetch.padTriggers, _coreFetch.sky, _coreFetch.remasteredTex,
  ]);
  _lt.fetchWaitMs = +(performance.now() - _t).toFixed(1);
  hitchMark('fetch-wait', { ms: _lt.fetchWaitMs });
  state.audio.meta = audioMeta;
  _t = performance.now();
  scene = parseScene(ab);
  _lt.parseSceneMs = +(performance.now() - _t).toFixed(1);
  // Kick the off-thread static geometry merge (needs only scene.bin and the
  // prop actor index set), wait for its scripts to enter the HTTP queue, then
  // launch the texture request burst and parse collision on the main thread
  // while decodes are in flight.
  state.authoredPropActorIdx = matchPropActorsByTransform(authPropData);
  const _workerStart = performance.now();
  const workerP = startStaticBuildWorker(ab, state.authoredPropActorIdx, staticWorkerPre).then(buckets => {
    staticBuckets = buckets;
    _lt.staticBuildWorkerMs = +(performance.now() - _workerStart).toFixed(1);
    hitchMark('static-build-worker', { ms: _lt.staticBuildWorkerMs });
    return true;
  }).catch(err => {
    console.warn('static build worker failed, main-thread fallback', err);
    _lt.staticBuildWorkerError = String(err && err.message || err);
    buildStaticBucketsCPU(scene);
    _lt.staticBuildWorkerMs = +(performance.now() - _workerStart).toFixed(1);
    return false;
  });
  hitchMark('static-build-kickoff');
  await staticWorkerReady;
  _lt.workerReadyWaitMs = +(performance.now() - _workerStart).toFixed(1);
  hitchMark('worker-scripts-ready');
  // Issue sky (3 tiny textures, fetched right after the worker scripts) plus
  // the long-pole lightmap/cube textures, known static textures and the
  // parsed world texture burst (all after worker scripts are in the queue).
  const sm = parseSky(skyAb);
  skyMesh = sm;
  const skyP = Promise.all([
    loadTex(sm.header.textures.cloud, 0.0, false, true, [128,128,128,255], true),
    loadTex(sm.header.textures.cloudNormal, 0.0, false, true, [128,128,255,255], true),
    loadTex(sm.header.textures.stars, 0.0, false, true, [0,0,0,255], true),
  ]).then(v => { _lt.skyMs = +(performance.now() - _loadT0).toFixed(1); return v; });
  const lmPrefix = INITIAL_STYLE === 'remastered' ? 'assets/remastered/' : 'assets/';
  const lmP = Promise.all([
    loadTex(lmPrefix + 'lm_avg.webp', 0.0, false, false, [0,0,0,255], true),
    loadTex(lmPrefix + 'lm_dir.webp', 0.0, false, false, [255,255,255,255], true),
    loadTex(lmPrefix + 'lm_shadow.webp', 0.0, false, false, [255,255,255,255], true),
  ]).then(v => { _lt.lmAtlasesMs = +(performance.now() - _loadT0).toFixed(1); return v; });
  const cubeP = Promise.all([
    loadTex('assets/tex/Level_02_cube.webp', 0.0, false, true, undefined, true),
    loadTex('assets/tex/Metal_TexCube_02_cube.webp', 0.0, false, true, undefined, true),
  ]).then(v => { _lt.cubeTexMs = +(performance.now() - _loadT0).toFixed(1); return v; });
  for (const j of BASE_TEX_JOBS) loadTex(j[1], j[2]);
  // Load every material texture referenced by the authentic world in parallel,
  // plus the 64-tile pad atlas and the goat skin. Skip duplicates already in the
  // base list (same URL/name/options) to avoid decoding them twice.
  const jobs = BASE_TEX_JOBS.slice();
  const baseIdx = new Map(BASE_TEX_JOBS.map((j, i) => [j[0], i]));
  for (const [name, path] of Object.entries(scene.header.textures || {})) {
    const url = resolveStyleTexUrl(path, INITIAL_STYLE, initRmSet);
    if (baseIdx.has(name) && BASE_TEX_JOBS[baseIdx.get(name)][1] === url) continue;
    jobs.push([name, url, 0.0]);
  }
  const jobsP = Promise.all(jobs.map(j => loadTex(j[1], j[2])))
    .then(v => { _lt.texturesMs = +(performance.now() - _loadT0).toFixed(1); return v; });
  _t = performance.now();
  state.collision = parseCollision(colAb);
  _lt.parseCollisionMs = +(performance.now() - _t).toFixed(1);
  hitchMark('parse', { sceneMs: _lt.parseSceneMs, collisionMs: _lt.parseCollisionMs });
  // Programs were kicked off at module load; wait for async compile/link now
  // (overlapped with asset fetch/parse/texture decode) before querying uniforms.
  const _hadPendingPrograms = _pendingPrograms.length > 0;
  await finishPrograms();
  _shaderCompileMs = _hadPendingPrograms ? performance.now() - _shaderT0 : _shaderSyncMs;
  _lt.shaderCompileMs = +_shaderCompileMs.toFixed(1);
  hitchMark('shaders', { ms: _lt.shaderCompileMs });
  initUniforms();
  _t = performance.now();
  buildPadBatches();
  buildPadTriggers(padTriggerData);
  setupMeshesInstancing();
  _lt.padBatchesMs = +(performance.now() - _t).toFixed(1);
  const loaded = await jobsP;
  hitchMark('textures-ready', { ms: _lt.texturesMs });
  const byName = {};
  textures = { byName };
  jobs.forEach((j, i) => {
    textures[j[0]] = loaded[i];
    if (j[2] === 0.0) byName[j[0]] = loaded[i];
  });
  // Authentic UE3 lightmap atlases (average + directional max component), linear data.
  // Lightmap atlases: no mipmaps (cell-packed atlas; mips bleed between cells).
  const lmAtlases = await lmP;
  textures.lm_avg = lmAtlases[0];
  textures.lm_dir = lmAtlases[1];
  textures.lm_shadow = lmAtlases[2];
  // Authentic UE3 reflection cubemaps (2x3 face atlases, no vertical flip: D3D face layout)
  const cubeTex = await cubeP;
  textures.cube = { Level_02: cubeTex[0], Metal_TexCube_02: cubeTex[1] };
  // Authentic SM_SkySphere geometry + procedurally-authored afternoon/space skies.
  const skyTexes = await skyP;
  skyTex = { cloud: skyTexes[0], cloudNormal: skyTexes[1], stars: skyTexes[2] };
  state.lmAtlasNoMip = true;
  _lt.texturesTotalMs = +(performance.now() - _loadT0).toFixed(1);
  // Real authored prop actors become the dynamic physics bodies before merged
  // static draws are built, so their static copies are excluded (no duplicates).
  _t = performance.now();
  initPhysicsProps(authPropData);
  _lt.physicsPropsMs = +(performance.now() - _t).toFixed(1);
  await workerP;
  hitchMark('worker-joined');
  const _initBuckets = staticBuckets;
  _t = performance.now();
  buildStaticDrawsFinish();
  _styleCache.set(INITIAL_STYLE, {
    scene, buckets: _initBuckets, lmAtlases,
    texPairs: Object.keys(scene.header.textures || {}).map(n => [n, textures.byName[n]]),
    collision: state.collision,
  });
  _lt.staticDrawsUploadMs = +(performance.now() - _t).toFixed(1);
  _lt.staticDrawsMs = +_lt.staticDrawsUploadMs;
  hitchMark('static-upload', { ms: _lt.staticDrawsUploadMs });
  goatModel = scene.meshes['Goat'];
  padAtlasTex = textures.pad_atlas;
  _t = performance.now();
  buildDancer(dancerData);
  _lt.dancerMs = +(performance.now() - _t).toFixed(1);
  _t = performance.now();
  buildGoatRig(goatRigData);
  _lt.goatRigMs = +(performance.now() - _t).toFixed(1);
  const catCounts = {};
  for (const p of padList) catCounts[p.cat] = (catCounts[p.cat] || 0) + 1;
  state.padCount = padList.length;
  state.padCategoryCounts = catCounts;
  state.worldActorCount = scene.header.actors.length;
  state.staticDrawCount = staticDraws.length;
  state.worldMeshes = Object.keys(scene.header.meshes);
  state.textureCount = Object.keys(textures.byName).length;
  state.padTexturesUnique = (scene.header.meta && scene.header.meta.padAtlasUnique) || 0;
  state.dancerBones = dancerData.bones.length;
  state.worldMeta = scene.header.meta || {};
  state.sceneHeader = scene.header;
  let sceneMaxCoord = 0;
  for (const a of scene.header.actors) {
    const M = a.model;
    const v = Math.max(Math.abs(M[12]), Math.abs(M[13]), Math.abs(M[14]));
    if (v > sceneMaxCoord) sceneMaxCoord = v;
  }
  state.sceneMaxCoord = sceneMaxCoord;

  const cam = scene.header.camera || {};
  state.camYaw = (cam.yawDeg ?? -118.24) * Math.PI / 180;
  state.camPitch = CAM_DEFAULT_PITCH_DEG * Math.PI / 180;
  state.camDist = CAM_DEFAULT_DIST;
  state.camTargetYOff = CAM_DEFAULT_TARGET_Y_OFF;
  state.hfov = (cam.hfovDeg ?? 70) * Math.PI / 180;
  resizeViewport();
  state.goat.x = scene.header.spawn ? scene.header.spawn[0] : 14321.0859375;
  state.goat.z = scene.header.spawn ? scene.header.spawn[1] : 15374.7109375;
  state.spawnX = state.goat.x; state.spawnZ = state.goat.z;
  const spawnSup = querySupport(state.goat.x, state.goat.z, 200);
  state.supportTop = spawnSup !== null ? spawnSup : 16.2;
  state.groundSupportOff = 35.8 - state.supportTop;
  state.groundY = 35.8;

  // In ?mode=goat reference mode, pre-activate the authored PlayerStart pad (2,6).
  // In default overhead soundboard mode, start clean with all 64 pads unlit.
  if (INITIAL_APP_MODE === 'goat') {
    const spawnPad = padGridKey.get('2,6');
    if (spawnPad) {
      state.active.add(spawnPad.index);
      state.padActivations++;
    }
    state.goat.onPad = '2,6';
  } else {
    state.goat.onPad = null;
  }
  // The cooked PlayerStart spawn pad is the default selection and must be the
  // first sound of a fresh session. Decode its authentic cue during cold load so
  // the first column step after the user's audio-unlock gesture has the buffer
  // ready (no fetch/decode race, pending-decode gap, or filler tone).
  for (const idx of state.active) {
    const p = padList[idx];
    if (p) loadPadBuffer(p, true);
  }
  const q = new URLSearchParams(location.search);
  if (q.has('yaw')) state.camYaw = parseFloat(q.get('yaw')) * Math.PI / 180;
  if (q.has('pitch')) state.camPitch = parseFloat(q.get('pitch')) * Math.PI / 180;
  if (q.has('dist')) state.camDist = parseFloat(q.get('dist'));
  state.goat.yaw = state.camYaw;
  _t = performance.now();
  buildRagdoll(ragdollData);
  _lt.ragdollMs = +(performance.now() - _t).toFixed(1);
  syncPadTouchState();
  _t = performance.now();
  setupTriggerKeys();
  computeViews();
  updateLitInstances();
  _lt.tailMs = +(performance.now() - _t).toFixed(1);
  _lt.initTotalMs = +(performance.now() - _initStart).toFixed(1);

  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  state.renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  state.version = gl.getParameter(gl.VERSION);
  window.__launchpad = state;
  window.__shaderPrecisionInfo = () => {
    const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    const mp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.MEDIUM_FLOAT);
    let lmMinFilter = null;
    try {
      gl.bindTexture(gl.TEXTURE_2D, textures.lm_avg);
      lmMinFilter = gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER);
    } catch (e) {}
    return {
      highp: hp ? { rangeMax: hp.rangeMax, precision: hp.precision } : null,
      mediump: mp ? { rangeMax: mp.rangeMax, precision: mp.precision } : null,
      basicFSPrecision: /#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;/.test(basicFS) ? 'highp-guarded' : 'mediump',
      allFragmentShadersGuarded: [basicFS, padFS, dancerFS, goatFS].every(fs => /precision highp float;/.test(fs)),
      sceneMaxCoord: Math.round(state.sceneMaxCoord || 0),
      lmAtlasMinFilter: lmMinFilter,
      lmAtlasNoMip: lmMinFilter === gl.LINEAR,
      requiresExponent: Math.ceil(Math.log2(Math.max(1, state.sceneMaxCoord || 1))),
    };
  };
  window.__lodInfo = () => {
    const eye = state.lastCamera ? state.lastCamera.eye : [0, 0, 0];
    const fovRatio = (state.hfov * 180 / Math.PI) / 70;
    return (lodActors || []).map(la => {
      let dx = 0, dy = 0, dz = 0;
      if (eye[0] < la.min[0]) dx = la.min[0] - eye[0]; else if (eye[0] > la.max[0]) dx = eye[0] - la.max[0];
      if (eye[1] < la.min[1]) dy = la.min[1] - eye[1]; else if (eye[1] > la.max[1]) dy = eye[1] - la.max[1];
      if (eye[2] < la.min[2]) dz = la.min[2] - eye[2]; else if (eye[2] > la.max[2]) dz = eye[2] - la.max[2];
      return {
        mesh: la.mesh, src: la.src, currentLevel: la.current,
        surfaceDistance: +((Math.sqrt(dx*dx + dy*dy + dz*dz) * fovRatio).toFixed(2)),
        threshold: +(la.maxRange * la.ratio / la.count).toFixed(2),
        maxRange: la.maxRange, draw0: la.draw0.length, draw1: la.draw1.length,
      };
    });
  };
  window.__cameraInfo = () => ({
    yawDeg: state.camYaw * 180 / Math.PI,
    pitchDeg: state.camPitch * 180 / Math.PI,
    dist: state.camDist, targetYOff: state.camTargetYOff,
    vfovDeg: state.vfov * 180 / Math.PI,
    hfovDeg: 2 * Math.atan(Math.tan(state.vfov / 2) * state.aspect) * 180 / Math.PI,
    aspect: state.aspect,
    canvas: { width: canvas.width, height: canvas.height, clientWidth: canvas.clientWidth, clientHeight: canvas.clientHeight },
    eye: state.lastCamera ? state.lastCamera.eye : null,
    target: state.lastCamera ? state.lastCamera.target : null,
    near: state.lastCamera ? state.lastCamera.near : null,
    far: state.lastCamera ? state.lastCamera.far : null,
    reversedDepth: !!(state.lastCamera && state.lastCamera.reversed),
    clip: state.lastCameraClip ? { ...state.lastCameraClip, effectiveDist: state.lastCameraClip.dist } : null,
    eyeDist: state.lastCamera ? Math.hypot(
      state.lastCamera.eye[0] - state.lastCamera.target[0],
      state.lastCamera.eye[1] - state.lastCamera.target[1],
      state.lastCamera.eye[2] - state.lastCamera.target[2]) : null,
    eyeInsideGoat: state.lastCamera ? goatEllipsoidNorm(
      state.lastCamera.eye[0], state.lastCamera.eye[1], state.lastCamera.eye[2],
      state.goat, state.groundY + state.goat.y) < 1 : false,
    eyeBlocked: state.lastCamera ? cameraSphereBlocked(
      state.lastCamera.eye[0], state.lastCamera.eye[1], state.lastCamera.eye[2], 4) : false,
  });
  window.__cameraClipProbe = (x, y, z, r = 4) => cameraSphereBlocked(x, y, z, r);
  window.__goatEllipsoidNorm = (x, y, z) => goatEllipsoidNorm(x, y, z, state.goat, state.groundY + state.goat.y);
  window.__depthInfo = (z) => {
    const near = state.lastCamera && state.lastCamera.near ? state.lastCamera.near : 4;
    const far = state.lastCamera && state.lastCamera.far ? state.lastCamera.far : 260000;
    const bits = 24, q = (1 << bits) - 1;
    const dzStandard = (far - near) * z * z / (far * near * q);
    const dzNear4 = (far - 4) * z * z / (far * 4 * q);
    // Reversed-Z in float32: depth r = n/(f-n)*(f/z - 1) maps near->1, far->0.
    // World-space depth step = ulp(r) / |dr/dz| = ulp(r)*(f-n)*z^2/(f*n),
    // with ulp(r)=2^(floor(log2(r))-23). At r<<1 the float exponent gives
    // extra absolute precision, so dz grows ~z (vs z^2/n for fixed-point).
    const reversed = !!(state.lastCamera && state.lastCamera.reversed);
    const r = z < near ? 1 : (z > far ? 0 : (near / (far - near)) * (far / z - 1));
    const ulp = r > 0 ? Math.pow(2, Math.floor(Math.log2(r)) - 23) : Math.pow(2, -149);
    const dzRev = r > 0 ? ulp * (far - near) * z * z / (far * near) : 0;
    const dz = reversed ? dzRev : dzStandard;
    return { near, far, bits, z, cameraRelative: true, reversed, dz, dzStandard, dzRev, dzNear4, improvement: dzNear4 / dz, standardToReversed: dzStandard / Math.max(dzRev, 1e-300) };
  };
  window.__projectPoint = (x, y, z) => {
    if (!viewProj) return null;
    const e = state.lastCamera ? state.lastCamera.eye : [0, 0, 0];
    const rx = x - e[0], ry = y - e[1], rz = z - e[2];
    const cx = viewProj[0]*rx + viewProj[4]*ry + viewProj[8]*rz + viewProj[12];
    const cy = viewProj[1]*rx + viewProj[5]*ry + viewProj[9]*rz + viewProj[13];
    const cw = viewProj[3]*rx + viewProj[7]*ry + viewProj[11]*rz + viewProj[15];
    if (cw <= 1e-6) return null;
    const nx = cx / cw, ny = cy / cw;
    const rect = canvas.getBoundingClientRect();
    return { nx, ny, px: (nx * 0.5 + 0.5) * rect.width, py: (1 - (ny * 0.5 + 0.5)) * rect.height,
      rectW: rect.width, rectH: rect.height, canvasW: canvas.width, canvasH: canvas.height };
  };
  window.__props = () => physicsProps.map(p => ({
    sourceExport: p.sourceExport, mesh: p.meshName,
    authoredCenter: [p.baseX, p.baseY, p.baseZ],
    x: p.x, y: p.y, z: p.z, r: p.r, ang: p.ang, awake: p.awake,
    hasTex: !!p.tex, meshKey: Object.keys(scene.meshes).find(k => scene.meshes[k] === p.mesh),
    lighting: p.draws && p.draws[0] ? p.draws[0].lighting : null,
    drawCount: p.draws ? p.draws.length : 0,
    yOffsetFromAuthored: +(p.y - p.baseY).toFixed(3),
  }));
  window.__setView = setView;
  window.__collisionInfo = () => ({
    boxes: state.collision ? state.collision.nBoxes : 0,
    hulls: state.collision ? state.collision.nHulls : 0,
    hullTris: state.collision ? state.collision.nHullTris : 0,
    groundTris: state.collision ? state.collision.nTris : 0,
    wallTris: state.collision ? state.collision.nWallTris : 0,
    gridCells: state.collision && state.collision.grid ? state.collision.grid.cellCount : 0,
    largeTris: state.collision && state.collision.grid ? state.collision.grid.largeTris.length : 0,
    x: state.goat.x, z: state.goat.z, y: state.goat.y,
    supportTop: state.supportTop, groundY: state.groundY,
    grounded: state.goat.grounded, hits: state.collisionHits,
    velocity: [state.goat.vx || 0, state.goat.vy || 0, state.goat.vz || 0],
  });
  window.__teleportGoat = (x, z, maxTop = 1e6) => {
    const g = state.goat;
    g.x = x; g.z = z; g.y = 0; g.vx = 0; g.vz = 0; g.vy = 0; g.grounded = false; g.clip = 'Idle'; g.speed = 0;
    state.fallState = 'none'; state.fallAirElapsed = 0; state.landRemain = 0;
    g.wallRun = false; g.wrTime = 0; g.readyToWallRun = true; state.wallRunCooldown = 0; state.wallContact = null;
    resetWallBasis(g);
    if (state.ragdollCtl) state.ragdollCtl.abort();
    state.ragdoll = false; state.ragdollAccum = 0;
    const sup = querySupport(x, z, maxTop);
    state.supportTop = sup !== null ? sup : state.supportTop;
    state.groundY = state.supportTop + state.groundSupportOff;
    g.y = 0; g.grounded = true;
    syncPadTouchState();
    state.collisionHits = 0;
    return { x, z, supportTop: state.supportTop };
  };
  window.__preparePadView = () => {
    state.active.clear();
    updateLitInstances();
    setView('pads_closeup');
    return { padIndex: state.closeupPad, pad: padList[state.closeupPad] };
  };
  window.__getView = () => ({ name: state.viewName, override: state.viewOverride });
  window.__activatePad = (idx) => {
    const p = padList[idx];
    if (!p) return null;
    activatePad(p, 'eval');
    return { index: p.index, cat: p.cat, audioKey: p.audioKey, active: state.active.has(p.index) };
    };
  window.__padCatalog = () => padList.map(p => ({ index: p.index, cat: p.cat, audioKey: p.audioKey, gu: p.gu, gv: p.gv }));
  window.__togglePad = (idx) => triggerPadByIndex(idx, 'eval');
  window.__padBounceInfo = () => ({
    source: 'Level_MMO_Launchpad.goat Kismet SeqEvent_Touch -> SeqAct_SetVelocity (interactions.json; magnitude 2200 +Z absolute) + BuildBlock_01 pad keycap trigger boxes',
    triggers: state.padTriggers ? state.padTriggers.filter(Boolean).length : 0,
    velocityUE: [0, 0, state.padBounceUp],
    bounceCount: state.padBounceCount,
    touched: state.padTriggers ? Array.from(state.padGoatTouch).filter(Boolean).length : 0,
    events: state.padBounceEvents.slice(-24),
    justLandedImpact: state.justLandedPadImpact || 0,
    launchCondition: 'GGTrampolineVolume falling/landing contact only (airborne descending overlap or downward landing impact); walking overlap toggles selection without SetVelocity',
    active: state.active ? Array.from(state.active).map(i => padList[i] ? padList[i].gridKey : String(i)) : [],
  });
  window.__testPropOnPad = (propIndex, padIndex) => {
    const p = physicsProps[propIndex], pad = padList[padIndex];
    if (!p || !pad) return null;
    p.x = pad.x; p.z = pad.z; p.y = 40; p.restY = 20;
    p.vx = 0; p.vy = 0; p.vz = 0; p.awake = true;
    if (p.padTouch) p.padTouch.fill(0);
    return { sourceExport: p.sourceExport, x: p.x, y: p.y, z: p.z, r: p.r, pad: pad.gridKey };
  };
  window.__resetSpawn = (keepActive) => {
    state.goat.x = state.spawnX; state.goat.z = state.spawnZ; state.goat.y = 0; state.goat.vx = 0; state.goat.vz = 0; state.goat.vy = 0;
    state.supportTop = querySupport(state.goat.x, state.goat.z, 200) ?? state.supportTop;
    state.groundY = state.supportTop + state.groundSupportOff; state.goat.grounded = true; state.landRemain = 0; state.airStart = null; state.jumpQueued = false;
    state.fallState = 'none'; state.fallAirElapsed = 0;
    if (state.ragdollCtl) state.ragdollCtl.abort();
    state.ragdoll = false; state.ragdollStart = null; state.ragdollAccum = 0;
    state.goat.wallRun = false; state.goat.wrTime = 0; state.goat.readyToWallRun = true; state.wallRunCooldown = 0; state.wallContact = null;
    state.goat.yaw = state.camYaw;
    resetWallBasis(state.goat);
    state.goat.roll = 0; state.goat.pitch = 0; state.goat.spinX = 0; state.goat.spinZ = 0;
    state.triedPerfectLanding = false; state.triedJumpTime = -100;
    state.lastLanding = null;
    state.wasRagdollStartedByPlayer = false; state.ragdollExitTime = 0;
    state.camYaw = (scene.header.camera.yawDeg ?? -118.24) * Math.PI / 180;
    state.camPitch = CAM_DEFAULT_PITCH_DEG * Math.PI / 180;
    state.camDist = CAM_DEFAULT_DIST;
    state.camTargetYOff = CAM_DEFAULT_TARGET_Y_OFF;
    state.goat.yaw = state.camYaw;
    state.goat.clip = 'Idle'; state.goat.speed = 0;
    state.groundSpeedForward = WALK_SPEED;
    state.airRefine.active = false;
    state.active.clear();
    const sp = padGridKey.get('2,6');
    if (sp) state.active.add(sp.index);
    syncPadTouchState();
    updateLitInstances();
    setView('spawn');
  };
  window.__clearActive = () => { state.active.clear(); updateLitInstances(); };
  window.__setCustomView = (eye, target, up) => {
    state.viewName = 'custom';
    state.viewOverride = { eye, target, up: up || null };
    return { eye, target, up: up || null };
  };
  window.__setCam = (o) => {
    if (o.yaw !== undefined) state.camYaw = o.yaw * Math.PI / 180;
    if (o.pitch !== undefined) state.camPitch = o.pitch * Math.PI / 180;
    if (o.dist !== undefined) state.camDist = o.dist;
    if (o.ty !== undefined) state.camTargetYOff = o.ty;
    if (o.tx !== undefined) state.camTargetX = o.tx;
    if (o.tz !== undefined) state.camTargetZ = o.tz;
    state.viewOverride = null; state.viewName = 'spawn';
  };
  window.__preloadAllAudio = async () => {
    ensureAudio();
    if (!state.audio.ctx) return 0;
    const batch = 8;
    for (let i = 0; i < padList.length; i += batch) {
      await Promise.all(padList.slice(i, i + batch).map(p => loadPadBuffer(p)));
    }
    return state.audio.buffers.size;
  };
  window.__sampleAudioRms = sampleAudioRmsOnce;
  window.__transportState = () => {
    const a = state.audio;
    const cols = new Array(8).fill(null);
    for (const idx of state.active) { const p = padList[idx]; if (p && p.gv >= 0 && p.gv < 8 && !cols[p.gv]) cols[p.gv] = p.audioKey; }
    return {
      thermosStep: state.thermosStep, cycle: state.thermosCycle, beats: state.beats,
      beatSec: LAUNCHPAD_BEAT_SEC, barSec: LAUNCHPAD_BAR_SEC,
      nextBarIdx: a.nextBarIdx !== undefined ? a.nextBarIdx : -1,
      playingColumns: a.colKey ? a.colKey.slice() : [],
      transportLog: state.transportLog.slice(-16), activeColumns: cols,
      audioStep: a.step !== undefined ? a.step : null, audioCycle: a.cycle || 0,
      columnScheduled: a.columnScheduled || 0, columnSkipped: a.columnSkipped || 0, columnPending: a.columnPending || 0,
      columnLog: (a.columnLog || []).slice(-24), selectionLog: (a.selectionLog || []).slice(-12),
      scheduled: a.scheduled || 0, buffers: a.buffers ? a.buffers.size : 0,
    };
  };
  window.__setGlassVisible = (v) => { state.glassHidden = !v; };
  window.__glassInfo = () => {
    const trans = staticDraws.filter(d => d.translucent);
    const refl = staticDraws.filter(d => !d.translucent && d.reflTex);
    return {
      translucentDraws: trans.length,
      alphas: trans.map(d => +(+d.opacity).toFixed(3)),
      translucentRefl: trans.filter(d => !!d.reflTex).length,
      cubeTextures: !!(textures.cube && textures.cube.Level_02 && textures.cube.Metal_TexCube_02),
      meshes: [...new Set(scene.header.actors.filter(a => (a.mats || []).some(m => m.blend === 'BLEND_Translucent')).map(a => a.mesh))],
      opaqueReflectionDraws: refl.length,
      singleSidedFrontCull: true,
      gammaEmissiveReflection: true,
      fresnelBaseSun: true,
      glassHidden: !!state.glassHidden,
    };
  };
  window.__wallRunInfo = () => {
    const g = state.goat, wb = g.wallBasis || { blend: 0, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: 1, rx: -1, ry: 0, rz: 0 };
    const nx = g.wrNx || 0, nz = g.wrNz || 0;
    const nl = Math.hypot(nx, nz) || 1;
    const dotUpNormal = (wb.ux * nx + wb.uz * nz) / nl;
    return {
    active: !!state.goat.wallRun, ready: !!state.goat.readyToWallRun,
    time: +(state.goat.wrTime || 0).toFixed(4),
    normal: [state.goat.wrNx || 0, state.goat.wrNz || 0].map(v => +v.toFixed(4)),
    blend: +(wb.blend || 0).toFixed(4),
    bodyUp: [wb.ux, wb.uy, wb.uz].map(v => +v.toFixed(4)),
    bodyForward: [wb.fx, wb.fy, wb.fz].map(v => +v.toFixed(4)),
    bodyRight: [wb.rx, wb.ry, wb.rz].map(v => +v.toFixed(4)),
    dotUpNormal: +dotUpNormal.toFixed(4),
    bodyUpY: +wb.uy.toFixed(4),
    orthoErr: +(Math.abs(wb.fx * wb.ux + wb.fy * wb.uy + wb.fz * wb.uz) + Math.abs(wb.rx * wb.ux + wb.ry * wb.uy + wb.rz * wb.uz)).toFixed(4),
    wallTop: +(state.goat.wallTop || 0).toFixed(1),
    aim: [+(state.goat.wrAimX || 0).toFixed(4), +(state.goat.wrAimY || 0).toFixed(4)],
    lean: +(state.goat.wrLean || 0).toFixed(4),
    clip: state.goat.clip, speed: +state.goat.speed.toFixed(1),
    x: +state.goat.x.toFixed(2), y: +state.goat.y.toFixed(2), z: +state.goat.z.toFixed(2),
    vy: +state.goat.vy.toFixed(2), vx: +state.goat.vx.toFixed(2), vz: +state.goat.vz.toFixed(2),
    grounded: !!state.goat.grounded,
    contact: state.wallContact ? { nx: +state.wallContact.nx.toFixed(3), nz: +state.wallContact.nz.toFixed(3), ny: +state.wallContact.ny.toFixed(3), top: +state.wallContact.top.toFixed(1), kind: state.wallContact.kind } : null,
    events: state.wallRunEvents.slice(-16),
    jumps: state.wallRunJumps,
    constants: { ...WALLRUN },
    };
  };
  window.__parityInfo = () => ({
    padCount: padList.length,
    uniquePadTextures: state.padTexturesUnique || 0,
    uniqueAudioClips: new Set(padList.map(p => p.audioKey)).size,
    audioBuffers: state.audio.buffers.size,
    worldActors: state.worldActorCount,
    meta: state.worldMeta,
    dancerBones: state.dancerBones,
    dancerMeshSource: dancer ? 'extracted_ue3' : 'missing',
    dancerBBox: state.dancerScreenBBox.slice(),
    physicsBodies: state.physicsBodies,
    authenticPhysicsProps: state.authoredPhysicsProps || [],
    stagedPhysicsPropsRemoved: true,
    ragdollTested: state.ragdollTested,
    goatDisplacement: state.goatDisplacement,
    goatBones: goatRig ? goatRig.bones : 0,
    goatClips: goatRig ? Object.keys(goatRig.clips) : [],
    goatClip: state.goat.clip,
    goatSpeed: state.goat.speed,
    couch: (() => {
      const ca = scene.header.actors.filter(a => a.mesh === 'Sofa_01' || a.mesh === 'Armchair_01');
      const mats = ca.map(a => a.mats && a.mats[0] ? { tex: a.mats[0].tex || null, uvScale: a.mats[0].uvs || [1, 1] } : null);
      const sofaLm = !!(scene.meshes.Sofa_01 && scene.meshes.Sofa_01.hasSeparateLmUv);
      const armLm = !!(scene.meshes.Armchair_01 && scene.meshes.Armchair_01.hasSeparateLmUv);
      // Audit all furniture/room meshes whose authored geometry has multiple material
      // slots (scene-geometry.json flat indices repartitioned from scene.json subMeshes).
      const furniture = {};
      for (const mn of ['Sofa_01','Armchair_01','Dining_Chair','Hylla','Skop_01','Lamp','Ceiling_Lamp_01','TVset_01','Speakers_02','Goat_01','Goat_02']) {
        const acts = scene.header.actors.filter(a => a.mesh === mn);
        const mesh = scene.meshes[mn];
        if (!mesh || !acts.length) continue;
        const a = acts[0];
        furniture[mn] = {
          actors: acts.length,
          subs: mesh.subs.map(sm => {
            const m = (a.mats && (a.mats[sm.mat] || a.mats[0])) || {};
            return { mat: sm.mat, tex: m.tex || null, uvs: m.uvs || [1, 1], color: m.color || null };
          }),
        };
      }
      const f = furniture;
      const slot = (mn, i, tex, col) => f[mn] && f[mn].subs[i] && f[mn].subs[i].tex === tex &&
        (col === undefined || (f[mn].subs[i].color && f[mn].subs[i].color.every((v, k) => Math.abs(v - col[k]) < 1e-4)));
      const chairMesh = scene.meshes.Dining_Chair;
      const furnitureOk = !!(
        f.Hylla && f.Hylla.subs.length === 2 && slot('Hylla', 0, 'Wood') && slot('Hylla', 1, 'Wood_Panel_01') &&
        f.Hylla.subs[0].uvs[0] === 2 &&
        f.Skop_01 && f.Skop_01.subs.length === 2 && slot('Skop_01', 0, 'Wood_Panel_01') && slot('Skop_01', 1, null, [0.02, 0.02, 0.025]) &&
        chairMesh && chairMesh.subs.length === 2 &&
        f.Goat_01 && f.Goat_01.subs.length === 2 && slot('Goat_01', 0, 'Furniture_Wood') && slot('Goat_01', 1, 'VincentVanGoat_01') &&
        f.Goat_02 && f.Goat_02.subs.length === 2 && slot('Goat_02', 1, 'VincentVanGoat_02') &&
        f.Ceiling_Lamp_01 && f.Ceiling_Lamp_01.subs.length === 2 && slot('Ceiling_Lamp_01', 1, null, [0.99181, 1, 0.4])
      );
      const ok = !!(ca.length === 2 && mats.every(m => m && m.tex === 'Bed_Fabric2' && m.uvScale[0] === 4 && m.uvScale[1] === 4) && sofaLm && armLm && furnitureOk);
      return { actors: ca.length, materials: mats, sofaSeparateLmUv: sofaLm, armchairSeparateLmUv: armLm, furniture, furnitureOk, ok };
    })(),
  });
  window.__ragdollInfo = () => {
    const ctl = state.ragdollCtl;
    if (!ctl) return { available: false };
    const d = ctl.diagnostics();
    const root = ctl.rootBody();
    return {
      available: true, state: ctl.state, active: ctl.active, physicsWeight: ctl.physicsWeight,
      elapsed: ctl.elapsed, bodies: ctl.bodies.length, joints: ctl.joints.length,
      maxJointAnchorResidual: ctl.maxJointAnchorResidual, allowRagdollIn: ctl.allowRagdollIn,
      contacts: d.contacts, counters: d.counters, standUps: state.ragdollStandUps,
      root: root ? { position: [root.position.x, root.position.y, root.position.z], velocity: [root.velocity.x, root.velocity.y, root.velocity.z], speed: root.velocity.length() } : null,
      rules: { minRagdollTimeSeconds: ctl.rules.minRagdollTimeSeconds, standUpThresholdVelocity: ctl.rules.standUpThresholdVelocity, ragdollLandSpeed: ctl.rules.ragdollLandSpeed, gravity: 750, friction: 3.5 },
      wasRagdollStartedByPlayer: state.wasRagdollStartedByPlayer,
      ragdollExitTime: state.ragdollExitTime,
      bindings: { toggleRagdoll: 'Q', special: 'R', jumpStandUp: 'Space', wasdStandUpExec: 'W/A/S/D -> StandUp when !mWasRagdollStartedByPlayer && comboBreak > 1.0s' },
      events: state.ragdollEvents.slice(-12),
      manualLaunch: state.ragdollLaunch,
      airControl: state.ragdollControl ? { frames: state.ragdollControl.frames, applied: state.ragdollControl.applied, lastDv: state.ragdollControl.lastDv, lastDir: state.ragdollControl.lastDir, accel: RAGDOLL_AIR_CONTROL_ACCEL, yaw: state.ragdollControl.yaw } : null,
      launchRules: { speed: RAGDOLL_LAUNCH_SPEED, up: RAGDOLL_LAUNCH_UP, airControlAccel: RAGDOLL_AIR_CONTROL_ACCEL },
      counts: ctl.counters,
      bones: d.bones.length,
      bodySample: d.bones.slice(0, 3).map(b => ({ bone: b.bone, mass: b.mass, pos: b.position })),
    };
  };
  window.__goatRigInfo = () => ({
    bones: goatRig ? goatRig.bones : 0,
    clips: goatRig ? Object.keys(goatRig.clips) : [],
    active: goatRig ? goatRig.clip : null,
    time: goatRig ? goatRig.time : 0,
    stateClip: state.goat.clip,
    speed: state.goat.speed,
    grounded: state.goat.grounded,
    y: state.goat.y, vy: state.goat.vy, vx: state.goat.vx, vz: state.goat.vz,
    landRemain: state.landRemain,
    lastLanding: state.lastLanding,
    impactEvents: state.impactEvents.slice(-8),
    triedPerfectLanding: state.triedPerfectLanding,
    jumpEvents: state.jumpEvents.slice(-8),
    physics: {
      jumpZ: JUMP_Z, worldGravityZ: GRAVITY_Z, effectiveGravity: PAWN_GRAVITY_Z,
      airControl: AIR_CONTROL, airAccel: AIR_ACCEL, realizedAirAccel: AIR_ACCEL * 2,
      airSpeed: AIR_SPEED, terminalVelocity: TERMINAL_VELOCITY,
      velocityRefinement: '2*avg-old (whole vector)',
      maxMultiJump: MAX_MULTI_JUMP, multiJumpBoost: MULTI_JUMP_BOOST,
      doubleJumpThreshold: DOUBLE_JUMP_THRESHOLD,
      turnInterpSpeed: PAWN_TURN_INTERP_SPEED, decelerateInterpSpeed: GROUND_DECEL_INTERP_SPEED,
      groundSpeedForward: state.groundSpeedForward,
      walkSpeed: WALK_SPEED, sprintSpeed: SPRINT_SPEED, groundAccel: GROUND_ACCEL,
      groundFriction: GROUND_FRICTION, slowVelocity: SLOW_VELOCITY,
      // camera-relative movement turns the goat toward its travel direction, so
      // every held direction uses forward locomotion.
      reverseAccelRate: REVERSE_ACCEL, reverseSpeed: 200, strafeSpeed: 250,
      mass: 45, maxStepHeight: 20,
    },
    transitions: state.fallTransitions.slice(-24),
    skinned: goatRig ? Array.from(goatRig.skinned) : [],
  });
  window.__gaitInfo = () => ({
    clip: goatRig ? goatRig.clip : null,
    stateClip: state.goat.clip,
    clipTime: goatRig ? +goatRig.time.toFixed(4) : 0,
    clipDuration: goatRig && goatRig.clips[goatRig.clip] ? +goatRig.clips[goatRig.clip].duration.toFixed(6) : null,
    fade: goatRig ? +goatRig.fade.toFixed(4) : 0,
    sprintBlend: goatRig ? +goatRig.sprintBlend.toFixed(4) : 0,
    runTime: goatRig ? +goatRig.runTime.toFixed(4) : 0,
    sprintTime: goatRig ? +goatRig.sprintTime.toFixed(4) : 0,
    speed: +state.goat.speed.toFixed(1),
    hSpeed: +Math.hypot(state.goat.vx || 0, state.goat.vz || 0).toFixed(1),
    y: +state.goat.y.toFixed(2), vy: +state.goat.vy.toFixed(2), grounded: !!state.goat.grounded,
    yaw: +state.goat.yaw.toFixed(4),
    fallState: state.fallState,
    airElapsed: +state.fallAirElapsed.toFixed(4),
    landRemain: +state.landRemain.toFixed(4),
    blendMin: 500, blendMax: 554, idleMax: 10, freeFallSeconds: FREE_FALL_SECONDS,
    turnInterpSpeed: PAWN_TURN_INTERP_SPEED,
  });

  window.__debugGL = () => ({ bonesLoc0: gl.getUniformLocation(dancerProg,'uBones[0]'), bonesLocBase: gl.getUniformLocation(dancerProg,'uBones'), bonesLoc42: gl.getUniformLocation(dancerProg,'uBones[42]'), storedNull: uniforms.dancer.bones===null, err: gl.getError(), dancerTex: !!(dancer && dancer.tex), vao: !!(dancer && dancer.vao), count: dancer && dancer.count });
  state.inputLog = [];
  setupTouchControls();
  setupModeSwitchButton();
  window.addEventListener('resize', resizeViewport);
  lastTime = performance.now();
  requestAnimationFrame(animate);
  window.dispatchEvent(new CustomEvent('launchpad-ready'));
}

// keep scene mesh buffers for instancing; init is async, so this wrapper is
// assigned before first use.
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
    const nrmQ = m.nrm.fmt === 'i8n';
    const nrm = nrmQ ? new Int8Array(arrayBuffer, base + m.nrm.off, m.vcount * 3)
                     : new Float32Array(arrayBuffer, base + m.nrm.off, m.vcount * 3);
    // goat and basic-shader meshes share the V flip in basicVS.
    const uv = new Float32Array(arrayBuffer, base + m.uv.off, m.vcount * 2);
    const lmuv = m.lmuv ? new Float32Array(arrayBuffer, base + m.lmuv.off, m.vcount * 2) : uv;
    const tanQ = m.tan && m.tan.fmt === 'i8n';
    const tan = m.tan ? (tanQ ? new Int8Array(arrayBuffer, base + m.tan.off, m.vcount * 4)
                               : new Float32Array(arrayBuffer, base + m.tan.off, m.vcount * 4))
                       : new Float32Array(m.vcount * 4);
    const arrays = [];
    const bind = (loc, data, size, type = gl.FLOAT, norm = false) => {
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      arrays.push([loc, b, size, type, norm]);
      return b;
    };
    bind(0, pos, 3); bind(1, nrm, 3, nrmQ ? gl.BYTE : gl.FLOAT, nrmQ); bind(2, uv, 2);
    bind(3, lmuv, 2); bind(6, tan, 4, tanQ ? gl.BYTE : gl.FLOAT, tanQ);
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
      for (const [loc, b, size, type, norm] of arrays) {
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, type, norm, 0, 0);
      }
      subs.push({ vao, ibo, count: sm.count, type: sm.type === 'u16' ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, mat: sm.mat, indices: view });
    }
    gl.bindVertexArray(null);
    meshes[name] = { vcount: m.vcount, arrays, subs, posData: pos, nrmData: nrm, uvData: uv, lmUvData: lmuv, tanData: tan, hasSeparateLmUv: !!m.lmuv };
  }
  return { header, meshes, buf: arrayBuffer, base };
};

init().catch(err => {
  console.error(err);
  loadingEl.textContent = 'Launchpad failed to load: ' + err.message;
  window.__launchpadError = String(err && err.stack || err);
});
