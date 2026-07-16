// GOATPAD 1337 Launchpad — self-contained raw WebGL2 + WebAudio browser engine.
// Authentic Launchpad geometry/textures/audio packed into assets/, no external runtime.

const canvas = document.getElementById('gl');
const loadingEl = document.getElementById('loading');
const gl = canvas.getContext('webgl2', {
  alpha: false, antialias: false, depth: true, stencil: false,
  powerPreference: 'high-performance', preserveDrawingBuffer: false,
});
if (!gl) { loadingEl.textContent = 'WebGL2 is required'; throw new Error('no webgl2'); }
const anisoExt = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
const maxAniso = anisoExt ? Math.min(16, gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 0;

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
layout(location=3) in vec2 aLmUv;
layout(location=4) in vec3 aLmS0;
layout(location=5) in vec3 aLmS1;
layout(location=6) in vec4 aTan;
uniform mat4 uVP;
uniform mat4 uModel;
out vec3 vNorm;
out vec2 vUv;
out vec3 vWorldPos;
out vec2 vLmUv;
out vec3 vLmS0;
out vec3 vLmS1;
out vec3 vTangent;
out vec3 vBitangent;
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
  vec3 wN = normalize(vNorm);
  vec3 wT = mat3(uModel) * aTan.xyz;
  wT = dot(wT, wT) > 1e-8 ? normalize(wT) : vec3(0.0);
  vTangent = wT;
  vBitangent = cross(wN, wT) * aTan.w;
  gl_Position = uVP * wp;
}`;
const basicFS = `#version 300 es
precision mediump float;
in vec3 vNorm;
in vec2 vUv;
in vec3 vWorldPos;
in vec2 vLmUv;
in vec3 vLmS0;
in vec3 vLmS1;
in vec3 vTangent;
in vec3 vBitangent;
uniform vec3 uColor;
uniform sampler2D uTex;
uniform sampler2D uLmAvg;
uniform sampler2D uLmDir;
uniform float uUseTex;
uniform float uShade;
uniform float uAlphaTest;
uniform vec3 uSpecColor;
uniform float uSpecPow;
uniform vec2 uUvScale;
uniform vec3 uLightDir;
uniform vec3 uCamPos;
out vec4 outColor;
void main() {
  vec3 albedo = uColor;
  if (uUseTex > 0.5) {
    vec4 t4 = texture(uTex, vUv * uUvScale);
    if (uAlphaTest > 0.5 && t4.a < 0.30) discard;
    vec3 t = t4.rgb;
    albedo = pow(max(t, vec3(0.0)), vec3(2.2)) * uColor;
  }
  vec3 N = normalize(vNorm);
  vec3 L = normalize(uLightDir);
  float ndl = abs(dot(N, L));
  float shade = mix(1.0, 0.13 + 0.39 * ndl, uShade);
  // Authentic baked UE3 lightmap path (NormalizedAverageColor * directional max
  // component; no-normal-map diffuse transfer = 1/3 as in the UE3 base pass).
  float hasLm = step(1e-5, dot(vLmS0, vec3(1.0)));
  vec3 lmAvg = texture(uLmAvg, vLmUv).rgb * vLmS0;
  vec3 lmDir = texture(uLmDir, vLmUv).rgb * vLmS1;
  // UE3 baked-light exposure calibrated to the authentic reference frame.
  vec3 lmIrr = lmAvg * dot(lmDir, vec3(1.0 / 3.0)) * 0.75;
  vec3 lin = albedo * mix(vec3(shade), lmIrr, hasLm);
  // Authentic UE3 baked directional-lightmap specular (ue3LightmapSpecular):
  // tangent-space reflection dotted against the three lightmap basis directions.
  if (uShade > 0.5 && hasLm > 0.5 && dot(uSpecColor, vec3(1.0)) > 0.0 && dot(vTangent, vTangent) > 0.5) {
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
  v = smoothstep(0.10, 0.55, v);
  vec3 comp = pow(max(b.rgb, vec3(0.0)), vec3(vParams.y)) * (1.0 - v);
  vec3 tint = pow(max(vColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));
  vec3 col = comp * tint;
  col *= mix(1.0, 1.45, vColor.a);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const dancerVS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUv;
layout(location=3) in vec4 aSkinIdx;
layout(location=4) in vec4 aSkinW;
uniform mat4 uVP;
uniform mat4 uModel;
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
  gl_Position = uVP * wp;
}`;
const dancerFS = `#version 300 es
precision mediump float;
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
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUv;
layout(location=3) in vec4 aSkinIdx;
layout(location=4) in vec4 aSkinW;
uniform mat4 uVP;
uniform mat4 uModel;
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
  gl_Position = uVP * wp;
}`;
const goatFS = `#version 300 es
precision mediump float;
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

const basicProg = makeProgram(basicVS, basicFS, 'basic');
const padProg = makeProgram(padVS, padFS, 'pad');
const _dqp = new URLSearchParams(location.search).get('dq') || '';
const dancerProg = makeProgram(_dqp.includes('noskin') ? dancerVS.replace('vec4 lp = S * vec4(aPos, 1.0);', 'vec4 lp = vec4(aPos, 1.0);') : dancerVS, dancerFS, 'dancer');
const goatProg = makeProgram(goatVS, goatFS, 'goat');
const U = {
  basic: {
    vp: gl.getUniformLocation(basicProg, 'uVP'), model: gl.getUniformLocation(basicProg, 'uModel'),
    color: gl.getUniformLocation(basicProg, 'uColor'), tex: gl.getUniformLocation(basicProg, 'uTex'),
    useTex: gl.getUniformLocation(basicProg, 'uUseTex'), shade: gl.getUniformLocation(basicProg, 'uShade'),
    uvScale: gl.getUniformLocation(basicProg, 'uUvScale'), alphaTest: gl.getUniformLocation(basicProg, 'uAlphaTest'),
    specColor: gl.getUniformLocation(basicProg, 'uSpecColor'), specPow: gl.getUniformLocation(basicProg, 'uSpecPow'),
    light: gl.getUniformLocation(basicProg, 'uLightDir'), camPos: gl.getUniformLocation(basicProg, 'uCamPos'),
    lmAvg: gl.getUniformLocation(basicProg, 'uLmAvg'), lmDir: gl.getUniformLocation(basicProg, 'uLmDir'),
  },
  pad: {
    vp: gl.getUniformLocation(padProg, 'uVP'), base: gl.getUniformLocation(padProg, 'uBase'),
    text0: gl.getUniformLocation(padProg, 'uText0'), text1: gl.getUniformLocation(padProg, 'uText1'),
    pulse: gl.getUniformLocation(padProg, 'uPulse'),
  },
  dancer: {
    vp: gl.getUniformLocation(dancerProg, 'uVP'), model: gl.getUniformLocation(dancerProg, 'uModel'),
    bones: gl.getUniformLocation(dancerProg, 'uBones[0]'), tex: gl.getUniformLocation(dancerProg, 'uTex'),
    light: gl.getUniformLocation(dancerProg, 'uLightDir'),
  },
  goat: {
    vp: gl.getUniformLocation(goatProg, 'uVP'), model: gl.getUniformLocation(goatProg, 'uModel'),
    bones: gl.getUniformLocation(goatProg, 'uBones[0]'), tex: gl.getUniformLocation(goatProg, 'uTex'),
    color: gl.getUniformLocation(goatProg, 'uColor'),
  },
};

// ---------- asset loading ----------
async function loadTexture(url, fallback = [128, 128, 128, 255], q = 0.5, flip = true) {
  const tex = gl.createTexture();
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(url + ' ' + res.status);
    // Do not premultiply alpha: some authentic UE3 diffuse maps (e.g. BeachBall)
    // carry an alpha channel unrelated to opacity; premultiplication would zero RGB.
    const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none' });
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (anisoExt && maxAniso > 0) gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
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
  goat: { x: -14321.0859375, z: 15374.7109375, y: 0, vy: 0, yaw: 0, onPad: null, clip: 'Idle', speed: 0 },
  camYaw: 28.30078125 * Math.PI / 180,
  camPitch: -15.0 * Math.PI / 180,
  camDist: 860,
  audio: { ctx: null, master: null, buffers: new Map(), loading: new Set(), voices: 0, scheduled: 0, unlocked: false },
  renderer: '',
  audioRms: {},
  physicsBodies: 4,
  ragdollTested: false,
  ragdoll: false,
  goatDisplacement: 0,
  ragdollStart: null,
  viewName: 'spawn',
  viewOverride: null,
  camTargetYOff: 75,
  dancerScreenBBox: [0, 0, 0, 0],
  triggerPads: [],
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
let audioFetcherStarted = false;
let dancer = null;
let goatRig = null;
let physicsProps = [];
let padAtlasTex = null;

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
// Merge all placed world actors into per-material buckets (pos/nrm/uv transformed
// into world space) so the HD 530 draws the whole room in ~43 calls instead of 249.
function buildStaticDraws(scene) {
  staticDraws = [];
  const texByName = textures.byName || {};
  const buckets = new Map();
  for (const a of scene.header.actors) {
    if (a.mesh === 'CasualMan_01_Skeletal') continue;
    const mesh = scene.meshes[a.mesh];
    if (!mesh) continue;
    const M = a.model;
    const mDet = M[0]*(M[5]*M[10]-M[6]*M[9]) - M[4]*(M[1]*M[10]-M[2]*M[9]) + M[8]*(M[1]*M[6]-M[2]*M[5]);
    const mDetSign = mDet < 0 ? -1 : 1;
    for (let si = 0; si < mesh.subs.length; si++) {
      const sm = mesh.subs[si];
      const m = (a.mats && (a.mats[sm.mat] || a.mats[0])) || {};
      let color = m.color ? [m.color[0], m.color[1], m.color[2]] : (m.tex ? [1, 1, 1] : [0.7, 0.7, 0.7]);
      // The left speaker cabinet reads as lit grey in the authentic reference (UE lightmaps);
      // the extracted material colour was the unlit 0.1 base.
      if (a.mesh === 'Speakers_01') color = [color[0] * 1.0, color[1] * 1.0, color[2] * 1.0];
      // The 8 header LEDs along the GoatPad top edge are Thermos_02 actors in the
      // cooked map; the real game lights 3 of them bright green and the rest dim green.
      if (a.mesh === 'Thermos_02' && Math.abs(M[12] - 10452.5) < 30) {
        const lz = M[14];
        const activeLed = Math.abs(lz - 14730) < 20 || Math.abs(lz - 18579) < 20 || Math.abs(lz - 19215) < 20;
        color = activeLed ? [12.8, 24.9, 4.1] : [1.12, 2.6, 0.68];
      }
      // GoatPad_Base rim/side walls (material 5) are lit warm-silver plastic around the
      // board edge in the real game; the extracted material slot stores only a black base colour.
      if (a.mesh === 'GoatPad_Base' && sm.mat === 5) color = [0.62, 0.60, 0.58];
      const uvScale = m.uvs || [1, 1];
      const specColor = m.sc ? [m.sc[0], m.sc[1], m.sc[2]] : [0, 0, 0];
      const specPow = m.sp !== undefined ? m.sp : 15.0;
      const additive = m.blend === 'BLEND_Additive';
      const masked = m.blend === 'BLEND_Masked' && ['beech_03','beech_01_beech_a','Bush_01','Bush_02','Grass_02'].includes(a.mesh);
      const shade = m.blend === 'BLEND_Translucent' ? 0.0 : 1.0;
      const subLm = a.subLm && a.subLm[si] ? a.subLm[si] : a.lm;
      const atlas = scene.header.lmAtlas;
      const cell = subLm && atlas ? atlas.cells[subLm.avg] : null;
      const useLm = !!(cell && shade > 0.5 && !additive);
      const key = (m.tex || '') + '|' + color.join(',') + '|' + uvScale[0] + ',' + uvScale[1] + '|' + additive + '|' + masked + '|' + shade + '|' + specColor.join(',') + '|' + specPow;
      let b = buckets.get(key);
      if (!b) { b = { tex: m.tex ? texByName[m.tex] : null, color, uvScale, additive, masked, shade, specColor, specPow, pos: [], nrm: [], uv: [], lmu: [], ls0: [], ls1: [], tan: [], idx: [], vbase: 0 }; buckets.set(key, b); }
      const pos = mesh.posData, nrm = mesh.nrmData, uv = mesh.uvData, lmuv = mesh.lmUvData || uv, tans = mesh.tanData;
      const nScale = nrm instanceof Int8Array ? 1 / 127 : 1;
      const tScale = tans instanceof Int8Array ? 1 / 127 : 1;
      const vc = mesh.vcount;
      const base = b.vbase;
      const AW = atlas ? atlas.w : 1, AH = atlas ? atlas.h : 1;
      const csx = subLm ? subLm.cs[0] : 1, csy = subLm ? subLm.cs[1] : 1;
      const cbx = subLm ? subLm.cb[0] : 0, cby = subLm ? subLm.cb[1] : 0;
      const s0 = subLm ? subLm.s0 : [0,0,0], s1 = subLm ? subLm.s1 : [0,0,0];
      for (let i = 0; i < vc; i++) {
        const x = pos[i*3], y = pos[i*3+1], z = pos[i*3+2];
        b.pos.push(M[0]*x + M[4]*y + M[8]*z + M[12],
                   M[1]*x + M[5]*y + M[9]*z + M[13],
                   M[2]*x + M[6]*y + M[10]*z + M[14]);
        const nx = nrm[i*3] * nScale, ny = nrm[i*3+1] * nScale, nz = nrm[i*3+2] * nScale;
        b.nrm.push(M[0]*nx + M[4]*ny + M[8]*nz,
                   M[1]*nx + M[5]*ny + M[9]*nz,
                   M[2]*nx + M[6]*ny + M[10]*nz);
        b.uv.push(uv[i*2], uv[i*2+1]);
        const tx = tans[i*4] * tScale, ty = tans[i*4+1] * tScale, tz = tans[i*4+2] * tScale, tw = tans[i*4+3] * tScale * mDetSign;
        b.tan.push(M[0]*tx + M[4]*ty + M[8]*tz,
                   M[1]*tx + M[5]*ty + M[9]*tz,
                   M[2]*tx + M[6]*ty + M[10]*tz, tw);
        if (useLm) {
          const au = lmuv[i*2], av = lmuv[i*2+1];
          let lx = au * csx + cbx;
          let ly = csy * (1.0 - av) + cby;
          lx = lx < 0 ? 0 : (lx > 1 ? 1 : lx);
          ly = ly < 0 ? 0 : (ly > 1 ? 1 : ly);
          b.lmu.push((cell[0] + lx * cell[2]) / AW, (cell[1] + ly * cell[3]) / AH);
          b.ls0.push(s0[0], s0[1], s0[2]);
          b.ls1.push(s1[0], s1[1], s1[2]);
        } else {
          b.lmu.push(0, 0); b.ls0.push(0, 0, 0); b.ls1.push(0, 0, 0);
        }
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
    bind(3, b.lmu, 2); bind(4, b.ls0, 3); bind(5, b.ls1, 3); bind(6, b.tan, 4);
    const ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(b.idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    staticDraws.push({
      vao, count: b.idx.length, type: gl.UNSIGNED_INT,
      color: b.color, tex: b.tex, uvScale: b.uvScale, additive: b.additive, masked: b.masked, shade: b.shade,
      specColor: b.specColor, specPow: b.specPow,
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
  state.audio.nextBeatTime = ctx.currentTime + 0.05;
  state.audio.step = 0;
  state.audio.interval = 0;
  state.audio.beatQueue = [];
  state.audio.timer = setInterval(() => schedulerTick(), 80);
  state.audio.initialSelectionPending = true;
  ctx.resume().catch(() => {});
  // Kick the authentic sample bank lazily after the user gesture / first playable frame.
  startAudioPrefetch();
  schedulerTick();
  return ctx;
}
function loadPadBuffer(p) {
  const a = state.audio;
  if (!a.ctx || a.buffers.has(p.audioKey) || a.loading.has(p.audioKey)) return Promise.resolve();
  a.loading.add(p.audioKey);
  return fetch(`assets/audio/${p.audioKey}.ogg`)
    .then(r => { if (!r.ok) throw new Error('audio ' + r.status); return r.arrayBuffer(); })
    .then(buf => a.ctx.decodeAudioData(buf))
    .then(decoded => { a.buffers.set(p.audioKey, decoded); })
    .catch(err => { console.warn('audio load failed', p.audioKey, err); })
    .finally(() => a.loading.delete(p.audioKey));
}
function startAudioPrefetch() {
  if (audioFetcherStarted) return;
  audioFetcherStarted = true;
  // Fetch the authentic 64-pad bank after the app is already playable, 1 at a time.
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
  if (Math.abs(gainScale - 0.65) < 0.1 && state.audio.padGain) {
    src.connect(state.audio.padGain);
  } else {
    const g = ctx.createGain(); g.gain.value = gainScale;
    src.connect(g); g.connect(state.audio.master);
  }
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
function sampleAudioRmsOnce() {
  const a = state.audio;
  if (!a.ctx || !a.analyser || !a.rmsBuf) return 0;
  a.analyser.getFloatTimeDomainData(a.rmsBuf);
  let sum = 0;
  const b = a.rmsBuf;
  for (let i = 0; i < b.length; i++) sum += b[i] * b[i];
  return Math.sqrt(sum / b.length);
}
function triggerPadSoundNow(p) {
  const a = state.audio;
  if (!a.ctx || a.ctx.state !== 'running') return;
  const buf = a.buffers.get(p.audioKey);
  const t = a.ctx.currentTime + 0.005;
  if (buf) playBufferAt(buf, t, 0.85); else playSynthAt(p, t);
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
    state.inputEvents.push({ type: 'pad-activate', gu: p.gu, gv: p.gv, key: p.audioKey, source, t: performance.now() });
    loadPadBuffer(p);
    triggerPadSoundNow(p);
    if (state.audio.ctx) state.audio.initialSelectionPending = state.audio.ctx.state !== 'running';
  }
  updateLitInstances();
  return { active: true, gu: p.gu, gv: p.gv, audioKey: p.audioKey };
}
function deactivatePad(p, source) {
  if (!p || !state.active.has(p.index)) return { active: false };
  state.active.delete(p.index);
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
function schedulerTick() {
  const a = state.audio;
  if (!a.ctx || a.ctx.state !== 'running') return;
  if (a.initialSelectionPending && state.active.size > 0) {
    // Immediate single-sample feedback once the AudioContext is actually running.
    a.initialSelectionPending = false;
    for (const idx of state.active) {
      const p = padList[idx];
      if (p) { loadPadBuffer(p); triggerPadSoundNow(p); }
    }
  }
  // Authored launchpad transport: 0.8700000048 s beat (69 BPM), 8-step delay chain.
  // On step 8 play selected pads; alternate all selected pads (cycle 0) and only
  // shortAudio keys (cycle 1). Never retrigger every 500 ms.
  const BEAT = 0.8700000048;
  if (a.nextBeatTime < a.ctx.currentTime - 1.0) a.nextBeatTime = a.ctx.currentTime + 0.05;
  while (a.nextBeatTime < a.ctx.currentTime + 0.18) {
    const t = a.nextBeatTime;
    a.step = (a.step || 0) + 1;
    if (a.step >= 8) {
      a.beatQueue.push(t);
      const active = [...state.active].map(idx => padList[idx]).filter(Boolean);
      if (active.length > 0) {
        const cycle = (a.interval || 0) % 2;
        for (const p of active) {
          if (cycle === 1 && !SHORT_AUDIO.has(String(p.audioKey))) continue;
          const buf = a.buffers.get(p.audioKey);
          if (buf) playBufferAt(buf, t, 0.6);
          else playSynthAt(p, t);
        }
        a.interval = (cycle + 1) % 2;
      }
      a.step = 0;
    }
    a.nextBeatTime += BEAT;
  }
}

// ---------- input ----------
const TRIGGER_CODES = ['Digit1','Digit2','Digit3','Digit4','Digit5','Digit6','Digit7','Digit8','Digit9','Digit0','Minus','Equal'];
function toggleRagdoll() {
  const g = state.goat;
  if (!state.ragdoll) {
    state.ragdoll = true;
    state.ragdollTested = true;
    state.ragdollTime = 0;
    state.ragdollStart = { x: g.x, z: g.z };
    const fx = Math.sin(state.camYaw), fz = Math.cos(state.camYaw);
    g.vx = fx * 560; g.vz = fz * 560; g.vy = 420;
    g.roll = 0; g.pitch = 0; g.spinX = 2.8; g.spinZ = 1.9;
    state.inputEvents.push({ type: 'ragdoll', t: performance.now() });
  } else {
    state.ragdoll = false;
    g.x = state.spawnX; g.z = state.spawnZ; g.y = 0; g.vy = 0; g.vx = 0; g.vz = 0;
    g.roll = 0; g.pitch = 0; g.yaw = state.camYaw;
  }
}
window.addEventListener('keydown', (e) => {
  if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();
  state.keyDown.add(e.code);
  state.inputEvents.push({ type: 'keydown', code: e.code, t: performance.now() });
  ensureAudio();
  const ti = TRIGGER_CODES.indexOf(e.code);
  if (ti >= 0 && state.triggerPads[ti] !== undefined) {
    e.preventDefault();
    triggerPadByIndex(state.triggerPads[ti], 'key');
  }
  if (e.code === 'KeyR' && !e.repeat) {
    e.preventDefault();
    toggleRagdoll();
  }
});
window.addEventListener('keyup', (e) => { state.keyDown.delete(e.code); });
let drag = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.button !== 2) return;
  e.preventDefault();
  drag = { x: e.clientX, y: e.clientY, dragged: false, id: e.pointerId };
  state.inputEvents.push({ type: 'pointerdown', t: performance.now() });
  ensureAudio();
  try { canvas.setPointerCapture?.(e.pointerId); } catch {}
});
window.addEventListener('pointerup', (e) => { if (drag && (e.pointerId === undefined || e.pointerId === drag.id)) drag = null; });
window.addEventListener('pointercancel', () => { drag = null; });
window.addEventListener('blur', () => { drag = null; });
window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.abs(dx) + Math.abs(dy) > 0) {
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
function initPhysicsProps() {
  const spawn = padGridKey.get('2,6');
  const bx = spawn ? spawn.x : 14321, bz = spawn ? spawn.z : 15374;
  const defs = [
    // Staged off the right side of the Launchpad board (still inside the room and visible
    // from gameplay/overhead views) so the board face itself stays clean.
    { mesh: 'BeachBall', texName: 'BeachBall', color: [1, 1, 1], scl: 3.2, r: 165, off: [2850, 880] },
    { mesh: 'Thermos_02', texName: 'Chairs_Table_Stereo_Thermos_Dif_01', color: [1, 1, 1], scl: 2.4, r: 130, off: [3150, 1180] },
    { mesh: 'papers', texName: 'PaperWhite_01', color: [1, 1, 1], scl: 3.0, r: 140, off: [2520, 600] },
    { mesh: 'paperboxes', texName: 'PaperBoxGray_01', color: [1, 1, 1], scl: 2.2, r: 180, off: [2720, 1420] },
  ];
  physicsProps = defs.map((d, i) => {
    const mesh = scene.meshes[d.mesh];
    let scl = d.scl;
    if (mesh) {
      const bb = meshBBox(mesh);
      const maxDim = Math.max(bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2], 1e-3);
      scl = (d.r * 1.6) / maxDim;
    }
    return {
    mesh, tex: d.texName ? ((textures.byName || {})[d.texName] || null) : null,
    color: d.color, scl, r: d.r,
    x: bx + d.off[0], y: 300 + i * 90, z: bz + d.off[1],
    vx: (i % 2 ? 1 : -1) * 90, vy: 0, vz: (i % 3 - 1) * 70,
    ang: i * 1.1, angVel: 0.6 + i * 0.25,
  }; });
  state.physicsBodies = physicsProps.length;
}
function updatePhysics(dt) {
  const g = state.goat;
  const groundY = 35.8;
  const floorY = 78;
  const gx = g.x, gy = groundY + g.y + 55, gz = g.z;
  for (const p of physicsProps) {
    p.vy -= 1750 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.ang += p.angVel * dt;
    if (p.y < floorY + p.r) {
      p.y = floorY + p.r;
      if (Math.abs(p.vy) > 120) p.vy = -p.vy * 0.42; else p.vy = 0;
      p.vx *= 0.86; p.vz *= 0.86; p.angVel *= 0.88;
    }
    // goat body pushes collidable props
    const dx = p.x - gx, dz = p.z - gz, dy = p.y - gy;
    const rr = p.r + (state.ragdoll ? 90 : 120);
    const dist = Math.hypot(dx, dy, dz);
    if (dist < rr && dist > 1e-3) {
      const nx = dx / dist, ny = dy / dist, nz = dz / dist;
      const push = (rr - dist) * 0.8;
      p.x += nx * push; p.z += nz * push;
      p.vx += nx * 240 + (state.ragdoll ? (g.vx || 0) * 0.25 : 60);
      p.vz += nz * 240 + (state.ragdoll ? (g.vz || 0) * 0.25 : 60);
      p.vy += Math.abs(ny) * 80 + 60;
      p.angVel += 2.4;
    }
  }
  // prop-prop collisions
  for (let i = 0; i < physicsProps.length; i++) {
    for (let j = i + 1; j < physicsProps.length; j++) {
      const a = physicsProps[i], b = physicsProps[j];
      const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y;
      const d = Math.hypot(dx, dy, dz), rr = a.r + b.r;
      if (d < rr && d > 1e-3) {
        const push = (rr - d) * 0.5, nx = dx / d, nz = dz / d;
        a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
        a.vx -= nx * 120; a.vz -= nz * 120; b.vx += nx * 120; b.vz += nz * 120;
        a.angVel += 1.2; b.angVel -= 1.2;
      }
    }
  }
}
function updateGame(dt) {
  const g = state.goat;
  let mx = 0, mz = 0;
  let moving = false;
  let moveSpeed = 0;
  if (state.ragdoll) {
    g.vy -= 1750 * dt;
    g.y += g.vy * dt;
    g.x += (g.vx || 0) * dt;
    g.z += (g.vz || 0) * dt;
    g.roll += (g.spinX || 0) * dt;
    g.pitch += (g.spinZ || 0) * dt;
    state.ragdollTime = (state.ragdollTime || 0) + dt;
    if (g.y <= 0) {
      g.y = 0;
      if (Math.abs(g.vy) > 130) g.vy = -g.vy * 0.34; else g.vy = 0;
      if (g.y === 0) { g.vx *= 0.72; g.vz *= 0.72; g.spinX *= 0.72; g.spinZ *= 0.72; }
    }
    g.x = Math.max(9100, Math.min(16400, g.x));
    g.z = Math.max(14150, Math.min(19750, g.z));
    if (state.ragdollStart) {
      const disp = Math.hypot(g.x - state.ragdollStart.x, g.z - state.ragdollStart.z) / 100;
      if (disp > state.goatDisplacement) state.goatDisplacement = disp;
    }
    // Ragdoll get-up: after the tumble settles the goat stands back up cleanly where it landed.
    if (state.ragdollTime > 0.58 && g.y <= 0.05) {
      state.ragdoll = false;
      g.y = 0; g.vy = 0; g.vx = 0; g.vz = 0;
      g.roll = 0; g.pitch = 0; g.spinX = 0; g.spinZ = 0;
      g.yaw = state.camYaw;
      state.ragdollTime = 0;
    }
    moving = true;
  } else {
    if (state.keyDown.has('KeyW') || state.keyDown.has('ArrowUp')) mz += 1;
    if (state.keyDown.has('KeyS') || state.keyDown.has('ArrowDown')) mz -= 1;
    if (state.keyDown.has('KeyD') || state.keyDown.has('ArrowRight')) mx += 1;
    if (state.keyDown.has('KeyA') || state.keyDown.has('ArrowLeft')) mx -= 1;
    const sprint = state.keyDown.has('ShiftLeft') || state.keyDown.has('ShiftRight');
    const speed = sprint ? 900 : 520;
    if (mx || mz) {
      const len = Math.hypot(mx, mz);
      const fx = Math.sin(state.camYaw), fz = Math.cos(state.camYaw);
      // Screen right = forward x up = (-cos yaw, 0, sin yaw); D/Right moves screen-right.
      const rx = -Math.cos(state.camYaw), rz = Math.sin(state.camYaw);
      const dx = (fx * mz + rx * mx) / len, dz = (fz * mz + rz * mx) / len;
      g.x += dx * speed * dt;
      g.z += dz * speed * dt;
      g.yaw = Math.atan2(dx, dz);
      g.x = Math.max(9100, Math.min(16400, g.x));
      g.z = Math.max(14150, Math.min(19750, g.z));
      moving = true;
      moveSpeed = speed;
      state.lastInputAt = performance.now();
    }
    if ((state.keyDown.has('Space')) && g.y <= 0.01 && g.vy <= 0) {
      g.vy = 620;
      state.keyDown.delete('Space');
    }
    if (g.vy !== 0 || g.y > 0) {
      g.vy -= 1700 * dt;
      g.y += g.vy * dt;
      if (g.y <= 0) { g.y = 0; g.vy = 0; }
    }
  }
  g.speed = moveSpeed;
  // Authored goat locomotion state (goat.js): Idle <=10, Run below 554, Sprint >=554.
  if (!state.ragdoll) {
    g.clip = moveSpeed > 10 ? (moveSpeed >= 554 ? 'Sprint' : 'Run') : 'Idle';
  }
  updatePhysics(dt);
  // Pad activation: entering a pad toggles it (radio column); don't re-toggle while standing on it.
  const pad = findPadAt(g.x, g.z);
  g.onPad = pad ? pad.gridKey : null;
  if (pad && pad.index !== state.lastStepPad && moving) togglePad(pad, 'step');
  state.lastStepPad = pad ? pad.index : -1;
  // Visual beat clock (69 BPM = 870 ms, matching the authored 8-step Launchpad delay chain).
  const now = performance.now();
  if (now - state.lastBeatTime >= 870) {
    state.lastBeatTime += 870 * Math.floor((now - state.lastBeatTime) / 870);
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
  const DQ = new URLSearchParams(location.search).get('dq') || '';
  if (DQ.includes('conj')) {
    for (let i = 1; i < n; i++) { const q = bones[i].quaternion; q[0] = -q[0]; q[1] = -q[1]; q[2] = -q[2]; }
    for (const tr of data.animation.tracks) {
      const bi = typeof tr.bone === 'number' ? tr.bone : bones.findIndex(b => b.name === tr.bone);
      if (bi > 0 && tr.quaternions) for (let k = 0; k < tr.quaternions.length; k += 4) { tr.quaternions[k] = -tr.quaternions[k]; tr.quaternions[k+1] = -tr.quaternions[k+1]; tr.quaternions[k+2] = -tr.quaternions[k+2]; }
    }
  }
  const restLocal = bones.map(b => mat4FromTQ(b.position[0], b.position[1], b.position[2], b.quaternion));
  function computeBoneWorld(locals) {
    const worlds = new Array(n);
    for (let i = 0; i < n; i++) {
      const p = bones[i].parent;
      worlds[i] = (i === 0 || p < 0 || p >= i) ? locals[i] : mat4Multiply(worlds[p], locals[i]);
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
      if (DQ.includes('ident')) { for (let i = 0; i < n; i++) { this.skinned.fill(0, i*16, i*16+16); this.skinned[i*16]=this.skinned[i*16+5]=this.skinned[i*16+10]=this.skinned[i*16+15]=1; } return; }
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
  const worlds = new Array(n);
  function computeBoneWorld(locals) {
    for (let i = 0; i < n; i++) {
      const p = bones[i].parent;
      worlds[i] = (i === 0 || p < 0 || p >= i) ? locals[i] : mat4Multiply(worlds[p], locals[i]);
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
  function samplePos(times, vals, stride, t, out) {
    const len = times.length;
    if (len <= 1 || t <= times[0]) { for (let k = 0; k < stride; k++) out[k] = vals[k]; return; }
    if (t >= times[len - 1]) { const off = (len - 1) * stride; for (let k = 0; k < stride; k++) out[k] = vals[off + k]; return; }
    let i = 0; while (i + 1 < len && times[i + 1] < t) i++;
    const u = (t - times[i]) / Math.max(1e-8, times[i + 1] - times[i]);
    for (let k = 0; k < stride; k++) out[k] = vals[i * stride + k] * (1 - u) + vals[(i + 1) * stride + k] * u;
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
  function evaluate(clipName, t) {
    const c = clips[clipName];
    if (!c) return;
    const dur = c.duration;
    const tt = ((t % dur) + dur) % dur;
    for (let i = 0; i < n; i++) {
      const b = bones[i], tr = c.tracks[i];
      let px = b.position[0], py = b.position[1], pz = b.position[2];
      let qx = b.quaternion[0], qy = b.quaternion[1], qz = b.quaternion[2], qw = b.quaternion[3];
      let q = b.quaternion;
      if (tr) {
        if (tr.positionTimes && tr.positionTimes.length > 1) {
          samplePos(tr.positionTimes, tr.positions, 3, tt, posOut);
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
      mat4FromTQ(px, py, pz, q, localMats[i]);
    }
    computeBoneWorld(localMats);
    for (let i = 0; i < n; i++) {
      mat4Multiply(worlds[i], invRest[i], tmpM);
      skinned.set(tmpM, i * 16);
    }
  }
  let activeClip = null, clipTime = 0, fade = 1;
  goatRig = {
    vao, count: sub.count, type: sub.type, bones: n, skinned, clips,
    get clip() { return activeClip; },
    get time() { return clipTime; },
    update(dt, clipName) {
      if (!clipName || !clips[clipName]) return;
      if (clipName !== activeClip) {
        prevSkinned.set(skinned);
        activeClip = clipName;
        clipTime = 0;
        fade = 0;
      }
      clipTime += dt;
      evaluate(activeClip, clipTime);
      if (fade < 1) {
        fade = Math.min(1, fade + dt / 0.12);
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

// ---------- render loop ----------
const camTarget = [0, 0, 0];
const camEye = [0, 0, 0];
const UP = [0, 1, 0];
let viewProj = null;
const _proj = new Float32Array(16), _view = new Float32Array(16), _vp = new Float32Array(16);
const _gTrans = new Float32Array(16), _gRot = new Float32Array(16), _gScale = new Float32Array(16), _gModel = new Float32Array(16), _gOut = new Float32Array(16);
const _gR2 = new Float32Array(16), _gR3 = new Float32Array(16);
const GOAT_COLOR = [1.55, 1.5, 1.42];
const lightDir = [0.35, 0.8, 0.45];
const IDENTITY4 = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);

function renderFrame(dt) {
  const w = canvas.width, h = canvas.height;
  gl.viewport(0, 0, w, h);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.disable(gl.BLEND);
  gl.clearColor(0.42, 0.58, 0.76, 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  const g = state.goat;
  const groundY = 35.8;
  if (state.viewOverride) {
    camEye[0] = state.viewOverride.eye[0]; camEye[1] = state.viewOverride.eye[1]; camEye[2] = state.viewOverride.eye[2];
    camTarget[0] = state.viewOverride.target[0]; camTarget[1] = state.viewOverride.target[1]; camTarget[2] = state.viewOverride.target[2];
  } else {
    camTarget[0] = g.x; camTarget[1] = groundY + g.y + state.camTargetYOff; camTarget[2] = g.z;
    const cp = Math.cos(state.camPitch), sp = Math.sin(state.camPitch);
    const fx = Math.sin(state.camYaw) * cp, fy = sp, fz = Math.cos(state.camYaw) * cp;
    camEye[0] = camTarget[0] - fx * state.camDist;
    camEye[1] = camTarget[1] - fy * state.camDist;
    camEye[2] = camTarget[2] - fz * state.camDist;
  }

  const proj = mat4Perspective(state.vfov, w / h, 4, 260000, _proj);
  const camUp = (state.viewOverride && state.viewOverride.up) || UP;
  const view = mat4LookAt(camEye, camTarget, camUp, _view);
  viewProj = mat4Multiply(proj, view, _vp);

  // Authentic Launchpad world: house/room, floor, speakers, props, base, BSP
  gl.useProgram(basicProg);
  gl.uniformMatrix4fv(U.basic.vp, false, viewProj);
  gl.uniformMatrix4fv(U.basic.model, false, IDENTITY4);
  gl.uniform3fv(U.basic.light, lightDir);
  gl.uniform3fv(U.basic.camPos, camEye);
  gl.uniform1i(U.basic.tex, 0);
  gl.activeTexture(gl.TEXTURE0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, textures.lm_avg);
  gl.uniform1i(U.basic.lmAvg, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, textures.lm_dir);
  gl.uniform1i(U.basic.lmDir, 2);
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
      gl.uniform1f(U.basic.alphaTest, d.masked ? 1.0 : 0.0);
      gl.uniform3fv(U.basic.specColor, d.specColor || [0, 0, 0]);
      gl.uniform1f(U.basic.specPow, d.specPow || 15.0);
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

  // Physics props from extracted UE3 meshes (4 rigid bodies, collide with floor/goat/each other)
  gl.useProgram(basicProg);
  gl.uniform3fv(U.basic.specColor, [0, 0, 0]); gl.uniform1f(U.basic.specPow, 15.0);
  gl.uniformMatrix4fv(U.basic.model, false, IDENTITY4);
  gl.uniform1f(U.basic.alphaTest, 0.0);
  gl.uniformMatrix4fv(U.basic.model, false, IDENTITY4);
  gl.uniformMatrix4fv(U.basic.vp, false, viewProj);
  gl.uniform3fv(U.basic.light, lightDir);
  gl.uniform1i(U.basic.tex, 0);
  gl.activeTexture(gl.TEXTURE0);
  for (const p of physicsProps) {
    if (!p.mesh) continue;
    mat4Translate(p.x, p.y, p.z, _gTrans);
    mat4RotateY(p.ang, _gRot);
    mat4Scale(p.scl, p.scl, p.scl, _gScale);
    mat4Multiply(_gRot, _gScale, _gR2);
    mat4Multiply(_gTrans, _gR2, _gOut);
    gl.uniformMatrix4fv(U.basic.model, false, _gOut);
    gl.uniform3fv(U.basic.color, p.color);
    gl.uniform1f(U.basic.shade, 0.55);
    gl.uniform2f(U.basic.uvScale, 1, 1);
    const sub = p.mesh.subs[0];
    if (sub) {
      if (p.tex) { gl.bindTexture(gl.TEXTURE_2D, p.tex); gl.uniform1f(U.basic.useTex, 1.0); }
      else gl.uniform1f(U.basic.useTex, 0.0);
      gl.bindVertexArray(p.mesh.subs[0].vao);
      gl.drawElements(gl.TRIANGLES, sub.count, sub.type, 0);
    }
  }

  // Authentic extracted UE3 CasualMan dancing NPC (GPU skinning, Partyboy clip)
  if (dancer) {
    dancer.update(performance.now() / 1000);
    gl.useProgram(dancerProg);
    gl.uniformMatrix4fv(U.dancer.vp, false, viewProj);
    gl.uniformMatrix4fv(U.dancer.model, false, dancer.model);
    gl.uniformMatrix4fv(U.dancer.bones, false, dancer.skinned);
    gl.uniform3fv(U.dancer.light, lightDir);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dancer.tex);
    gl.uniform1i(U.dancer.tex, 0);
    gl.bindVertexArray(dancer.vao);
    gl.drawElements(gl.TRIANGLES, dancer.count, dancer.type, 0);
    // project dancer bounds to screen for debug diagnostics
    const bb = dancer.bboxLocal;
    let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    const pw = [0,0,0,0];
    for (let ci = 0; ci < 8; ci++) {
      const bx = ci & 1 ? bb[3] : bb[0], by = ci & 2 ? bb[4] : bb[1], bz = ci & 4 ? bb[5] : bb[2];
      transformPoint(dancer.model, bx, by, bz, pw);
      const cx = viewProj[0]*pw[0] + viewProj[4]*pw[1] + viewProj[8]*pw[2] + viewProj[12];
      const cy = viewProj[1]*pw[0] + viewProj[5]*pw[1] + viewProj[9]*pw[2] + viewProj[13];
      const cw = viewProj[3]*pw[0] + viewProj[7]*pw[1] + viewProj[11]*pw[2] + viewProj[15];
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
      state.dancerScreenBBox = [x0, y0, x1 - x0, y1 - y0];
    }
  }

  // Authentic goat mesh: GPU-skinned UE3 rig with Idle/Run/Sprint gait (fallback: static mesh)
  if (goatRig || goatModel) {
    mat4Translate(g.x, groundY + g.y + 48.5, g.z, _gTrans);
    mat4RotateY(g.yaw + Math.PI, _gRot);
    if (state.ragdoll) {
      mat4RotateZ(g.roll || 0, _gR2);
      mat4Multiply(_gRot, _gR2, _gModel);
      mat4RotateX(g.pitch || 0, _gR3);
      mat4Multiply(_gModel, _gR3, _gRot);
    }
    mat4Scale(1.05, 1.05, 1.05, _gScale);
    mat4Multiply(_gRot, _gScale, _gModel);
    mat4Multiply(_gTrans, _gModel, _gOut);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, textures.goat_diff);
    if (goatRig) {
      goatRig.update(dt, state.ragdoll ? null : (g.clip || 'Idle'));
      gl.useProgram(goatProg);
      gl.uniformMatrix4fv(U.goat.vp, false, viewProj);
      gl.uniformMatrix4fv(U.goat.model, false, _gOut);
      gl.uniformMatrix4fv(U.goat.bones, false, goatRig.skinned);
      gl.uniform3fv(U.goat.color, GOAT_COLOR);
      gl.uniform1i(U.goat.tex, 0);
      gl.bindVertexArray(goatRig.vao);
      gl.drawElements(gl.TRIANGLES, goatRig.count, goatRig.type, 0);
    } else {
      gl.useProgram(basicProg);
      gl.uniformMatrix4fv(U.basic.model, false, IDENTITY4);
      gl.uniformMatrix4fv(U.basic.vp, false, viewProj);
      gl.uniform3fv(U.basic.light, lightDir);
      gl.uniform1f(U.basic.alphaTest, 0.0);
      gl.uniform1i(U.basic.tex, 0);
      gl.bindVertexArray(goatModel.subs[0].vao);
      gl.uniformMatrix4fv(U.basic.model, false, _gOut);
      gl.uniform3fv(U.basic.color, GOAT_COLOR);
      gl.uniform1f(U.basic.shade, 0.0);
      gl.uniform2f(U.basic.uvScale, 1, 1);
      gl.uniform1f(U.basic.useTex, 1.0);
      gl.drawElements(gl.TRIANGLES, goatModel.subs[0].count, goatModel.subs[0].type, 0);
    }
  }

  // 64 authentic pad keycaps, instanced (base + lit overlays) using authentic pad base/text textures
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
  const [ab, dancerData, goatRigData] = await Promise.all([
    fetch('assets/scene.bin').then(r => { if (!r.ok) throw new Error('scene.bin ' + r.status); return r.arrayBuffer(); }),
    fetch('assets/dancer.json').then(r => { if (!r.ok) throw new Error('dancer.json ' + r.status); return r.json(); }),
    fetch('assets/goat_rig.json').then(r => { if (!r.ok) throw new Error('goat_rig.json ' + r.status); return r.json(); }),
  ]);
  scene = parseScene(ab);
  // Load every material texture referenced by the authentic world in parallel,
  // plus the 64-tile pad atlas and the goat skin.
  const jobs = [
    ['pad_base', 'assets/pad_base.webp', 0.5],
    ['pad_text01', 'assets/pad_text01.webp', 0.5],
    ['pad_text02', 'assets/pad_text02.webp', 0.5],
    ['goat_diff', 'assets/goat_diff.webp', 0.5],
    ['BeachBall', 'assets/tex/BeachBall.webp', 0.0],
    ['Chairs_Table_Stereo_Thermos_Dif_01', 'assets/tex/Chairs_Table_Stereo_Thermos_Dif_01.webp', 0.0],
    ['PaperWhite_01', 'assets/tex/PaperWhite_01.webp', 0.0],
    ['PaperBoxGray_01', 'assets/tex/PaperBoxGray_01.webp', 0.0],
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
  // Authentic UE3 lightmap atlases (average + directional max component), linear data.
  const lmAtlases = await Promise.all([
    loadTexture('assets/lm_avg.webp', [0,0,0,255], 0.0, false),
    loadTexture('assets/lm_dir.webp', [0,0,0,255], 0.0, false),
  ]);
  textures.lm_avg = lmAtlases[0];
  textures.lm_dir = lmAtlases[1];
  // Keep vertex buffers and index buffers around for the instanced pad VAOs.
  setupMeshBufferRefs();
  buildPadBatches();
  setupMeshesInstancing();
  buildStaticDraws(scene);
  goatModel = scene.meshes['Goat'];
  padAtlasTex = textures.pad_atlas;
  buildDancer(dancerData);
  buildGoatRig(goatRigData);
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

  const cam = scene.header.camera || {};
  state.camYaw = (cam.yawDeg ?? -118.24) * Math.PI / 180;
  state.camPitch = -15.875 * Math.PI / 180;
  state.camDist = 495;
  state.camTargetYOff = 45;
  const hfov = (cam.hfovDeg ?? 70) * Math.PI / 180;
  state.vfov = 2 * Math.atan(Math.tan(hfov / 2) * 720 / 1280);
  state.goat.x = scene.header.spawn ? scene.header.spawn[0] : 14321.0859375;
  state.goat.z = scene.header.spawn ? scene.header.spawn[1] : 15374.7109375;
  state.spawnX = state.goat.x; state.spawnZ = state.goat.z;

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
  setupTriggerKeys();
  initPhysicsProps();
  computeViews();
  updateLitInstances();

  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  state.renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  state.version = gl.getParameter(gl.VERSION);
  window.__launchpad = state;
  window.__props = () => physicsProps.map(p => ({ x: p.x, y: p.y, z: p.z, r: p.r, ang: p.ang, hasTex: !!p.tex, mesh: Object.keys(scene.meshes).find(k => scene.meshes[k] === p.mesh) }));
  window.__setView = setView;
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
  window.__padCatalog = () => padList.map(p => ({ index: p.index, cat: p.cat, audioKey: p.audioKey }));
  window.__resetSpawn = (keepActive) => {
    state.goat.x = state.spawnX; state.goat.z = state.spawnZ; state.goat.y = 0; state.goat.vx = 0; state.goat.vz = 0; state.goat.vy = 0;
    state.ragdoll = false; state.ragdollStart = null;
    state.camYaw = (scene.header.camera.yawDeg ?? -118.24) * Math.PI / 180;
    state.camPitch = -15.875 * Math.PI / 180;
    state.camDist = 495;
    state.camTargetYOff = 45;
    state.goat.yaw = state.camYaw;
    state.goat.clip = 'Idle'; state.goat.speed = 0;
    state.active.clear();
    const sp = padGridKey.get('2,6');
    if (sp) state.active.add(sp.index);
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
    ragdollTested: state.ragdollTested,
    goatDisplacement: state.goatDisplacement,
    goatBones: goatRig ? goatRig.bones : 0,
    goatClips: goatRig ? Object.keys(goatRig.clips) : [],
    goatClip: state.goat.clip,
    goatSpeed: state.goat.speed,
  });
  window.__goatRigInfo = () => ({
    bones: goatRig ? goatRig.bones : 0,
    clips: goatRig ? Object.keys(goatRig.clips) : [],
    active: goatRig ? goatRig.clip : null,
    time: goatRig ? goatRig.time : 0,
    stateClip: state.goat.clip,
    speed: state.goat.speed,
    skinned: goatRig ? Array.from(goatRig.skinned) : [],
  });

  window.__debugGL = () => ({ bonesLoc0: gl.getUniformLocation(dancerProg,'uBones[0]'), bonesLocBase: gl.getUniformLocation(dancerProg,'uBones'), bonesLoc42: gl.getUniformLocation(dancerProg,'uBones[42]'), storedNull: U.dancer.bones===null, err: gl.getError(), dancerTex: !!(dancer && dancer.tex), vao: !!(dancer && dancer.vao), count: dancer && dancer.count });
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
    const nrmQ = m.nrm.fmt === 'i8n';
    const nrm = nrmQ ? new Int8Array(arrayBuffer, base + m.nrm.off, m.vcount * 3)
                     : new Float32Array(arrayBuffer, base + m.nrm.off, m.vcount * 3);
    // Goat and all basic-shader meshes share the V flip in basicVS now (removed the
    // earlier Goat-only UV flip workaround, which would double-flip).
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
    meshes[name] = { vcount: m.vcount, arrays, subs, posData: pos, nrmData: nrm, uvData: uv, lmUvData: lmuv, tanData: tan };
  }
  return { header, meshes };
};

init().catch(err => {
  console.error(err);
  loadingEl.textContent = 'Launchpad failed to load: ' + err.message;
  window.__launchpadError = String(err && err.stack || err);
});
