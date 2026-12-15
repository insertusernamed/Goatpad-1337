/* Self-contained goat PhysX ragdoll solver and GGGoat rule controller. */
window.RagdollLib = (() => {
const THREE = (() => {
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.isVector3 = true; this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    clone() { return new Vector3(this.x, this.y, this.z); }
    add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
    sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
    addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
    multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
    divideScalar(s) { const i = 1 / s; this.x *= i; this.y *= i; this.z *= i; return this; }
    negate() { this.x = -this.x; this.y = -this.y; this.z = -this.z; return this; }
    dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
    lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
    length() { return Math.sqrt(this.lengthSq()); }
    normalize() { const l = this.length(); return l > 0 ? this.divideScalar(l) : this; }
    distanceToSquared(v) { const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z; return dx * dx + dy * dy + dz * dz; }
    distanceTo(v) { return Math.sqrt(this.distanceToSquared(v)); }
    cross(v) { return this.crossVectors(this, v); }
    crossVectors(a, b) {
      const ax = a.x, ay = a.y, az = a.z, bx = b.x, by = b.y, bz = b.z;
      this.x = ay * bz - az * by; this.y = az * bx - ax * bz; this.z = ax * by - ay * bx; return this;
    }
    min(v) { this.x = Math.min(this.x, v.x); this.y = Math.min(this.y, v.y); this.z = Math.min(this.z, v.z); return this; }
    max(v) { this.x = Math.max(this.x, v.x); this.y = Math.max(this.y, v.y); this.z = Math.max(this.z, v.z); return this; }
    lerp(v, t) { this.x += (v.x - this.x) * t; this.y += (v.y - this.y) * t; this.z += (v.z - this.z) * t; return this; }
    applyQuaternion(q) {
      const x = this.x, y = this.y, z = this.z, qx = q.x, qy = q.y, qz = q.z, qw = q.w;
      const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z,
        iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
      this.x = ix * qw + iw * -qx + iy * -qz - iz * -qy;
      this.y = iy * qw + iw * -qy + iz * -qx - ix * -qz;
      this.z = iz * qw + iw * -qz + ix * -qy - iy * -qx;
      return this;
    }
    applyMatrix3(m) {
      const e = m.elements, x = this.x, y = this.y, z = this.z;
      this.x = e[0] * x + e[3] * y + e[6] * z;
      this.y = e[1] * x + e[4] * y + e[7] * z;
      this.z = e[2] * x + e[5] * y + e[8] * z;
      return this;
    }
    toArray() { return [this.x, this.y, this.z]; }
  }
  class Quaternion {
    constructor(x = 0, y = 0, z = 0, w = 1) { this.isQuaternion = true; this.x = x; this.y = y; this.z = z; this.w = w; }
    set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; }
    copy(q) { this.x = q.x; this.y = q.y; this.z = q.z; this.w = q.w; return this; }
    clone() { return new Quaternion(this.x, this.y, this.z, this.w); }
    identity() { this.x = 0; this.y = 0; this.z = 0; this.w = 1; return this; }
    invert() { this.x = -this.x; this.y = -this.y; this.z = -this.z; return this; }
    normalize() { const l = Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w); if (l > 0) { const i = 1 / l; this.x *= i; this.y *= i; this.z *= i; this.w *= i; } return this; }
    setFromAxisAngle(axis, angle) {
      const h = angle / 2, s = Math.sin(h);
      this.x = axis.x * s; this.y = axis.y * s; this.z = axis.z * s; this.w = Math.cos(h); return this;
    }
    setFromRotationMatrix(m) {
      const te = m.elements, m11 = te[0], m12 = te[4], m13 = te[8],
        m21 = te[1], m22 = te[5], m23 = te[9], m31 = te[2], m32 = te[6], m33 = te[10];
      const trace = m11 + m22 + m33;
      if (trace > 0) {
        const s = 0.5 / Math.sqrt(trace + 1.0);
        this.w = 0.25 / s; this.x = (m32 - m23) * s; this.y = (m13 - m31) * s; this.z = (m21 - m12) * s;
      } else if (m11 > m22 && m11 > m33) {
        const s = 2.0 * Math.sqrt(1.0 + m11 - m22 - m33);
        this.w = (m32 - m23) / s; this.x = 0.25 * s; this.y = (m12 + m21) / s; this.z = (m13 + m31) / s;
      } else if (m22 > m33) {
        const s = 2.0 * Math.sqrt(1.0 + m22 - m11 - m33);
        this.w = (m13 - m31) / s; this.x = (m12 + m21) / s; this.y = 0.25 * s; this.z = (m23 + m32) / s;
      } else {
        const s = 2.0 * Math.sqrt(1.0 + m33 - m11 - m22);
        this.w = (m21 - m12) / s; this.x = (m13 + m31) / s; this.y = (m23 + m32) / s; this.z = 0.25 * s;
      }
      return this;
    }
    multiply(q) { return this.multiplyQuaternions(this, q); }
    premultiply(q) { return this.multiplyQuaternions(q, this); }
    multiplyQuaternions(a, b) {
      const qax = a.x, qay = a.y, qaz = a.z, qaw = a.w, qbx = b.x, qby = b.y, qbz = b.z, qbw = b.w;
      this.x = qax * qbw + qaw * qbx + qay * qbz - qaz * qby;
      this.y = qay * qbw + qaw * qby + qaz * qbx - qax * qbz;
      this.z = qaz * qbw + qaw * qbz + qax * qby - qay * qbx;
      this.w = qaw * qbw - qax * qbx - qay * qby - qaz * qbz;
      return this;
    }
    slerp(qb, t) {
      if (t === 0) return this; if (t === 1) return this.copy(qb);
      let x = this.x, y = this.y, z = this.z, w = this.w;
      let cosHalfTheta = w * qb.w + x * qb.x + y * qb.y + z * qb.z;
      let qbx = qb.x, qby = qb.y, qbz = qb.z, qbw = qb.w;
      if (cosHalfTheta < 0) { cosHalfTheta = -cosHalfTheta; qbx = -qbx; qby = -qby; qbz = -qbz; qbw = -qbw; }
      if (cosHalfTheta >= 1.0) { this.w = w; this.x = x; this.y = y; this.z = z; return this; }
      const sqrSinHalfTheta = 1.0 - cosHalfTheta * cosHalfTheta;
      if (sqrSinHalfTheta <= Number.EPSILON) {
        const s = 1 - t;
        this.w = s * w + t * qbw; this.x = s * x + t * qbx; this.y = s * y + t * qby; this.z = s * z + t * qbz;
        return this.normalize();
      }
      const sinHalfTheta = Math.sqrt(sqrSinHalfTheta), halfTheta = Math.atan2(sinHalfTheta, cosHalfTheta);
      const ratioA = Math.sin((1 - t) * halfTheta) / sinHalfTheta, ratioB = Math.sin(t * halfTheta) / sinHalfTheta;
      this.w = w * ratioA + qbw * ratioB; this.x = x * ratioA + qbx * ratioB;
      this.y = y * ratioA + qby * ratioB; this.z = z * ratioA + qbz * ratioB;
      return this;
    }
  }
  class Matrix3 {
    constructor() { this.isMatrix3 = true; this.elements = new Float32Array([1,0,0, 0,1,0, 0,0,1]); }
    set(n11,n12,n13,n21,n22,n23,n31,n32,n33) {
      const e = this.elements;
      e[0]=n11; e[3]=n12; e[6]=n13; e[1]=n21; e[4]=n22; e[7]=n23; e[2]=n31; e[5]=n32; e[8]=n33;
      return this;
    }
    copy(m) { const e = this.elements, me = m.elements; for (let i = 0; i < 9; i++) e[i] = me[i]; return this; }
    clone() { return new Matrix3().copy(this); }
    transpose() { const e = this.elements; let t; t=e[1];e[1]=e[3];e[3]=t; t=e[2];e[2]=e[6];e[6]=t; t=e[5];e[5]=e[7];e[7]=t; return this; }
    determinant() {
      const e = this.elements, a=e[0],b=e[1],c=e[2],d=e[3],f=e[4],g=e[5],h=e[6],i=e[7],j=e[8];
      return a*f*j - a*g*i - b*d*j + b*g*h + c*d*i - c*f*h;
    }
    invert() {
      const e = this.elements, n11=e[0],n21=e[1],n31=e[2],n12=e[3],n22=e[4],n32=e[5],n13=e[6],n23=e[7],n33=e[8];
      const t11 = n33*n22 - n32*n23, t12 = n32*n13 - n33*n12, t13 = n23*n12 - n22*n13;
      const det = n11*t11 + n21*t12 + n31*t13;
      if (det === 0) return this.set(0,0,0,0,0,0,0,0,0);
      const d = 1 / det;
      e[0]=t11*d; e[1]=(n31*n23-n33*n21)*d; e[2]=(n32*n21-n31*n22)*d;
      e[3]=t12*d; e[4]=(n33*n11-n31*n13)*d; e[5]=(n31*n12-n32*n11)*d;
      e[6]=t13*d; e[7]=(n21*n13-n23*n11)*d; e[8]=(n22*n11-n21*n12)*d;
      return this;
    }
    multiply(m) { return this.multiplyMatrices(this, m); }
    premultiply(m) { return this.multiplyMatrices(m, this); }
    multiplyMatrices(a, b) {
      const ae = a.elements, be = b.elements, te = this.elements;
      const a11=ae[0],a12=ae[3],a13=ae[6],a21=ae[1],a22=ae[4],a23=ae[7],a31=ae[2],a32=ae[5],a33=ae[8];
      const b11=be[0],b12=be[3],b13=be[6],b21=be[1],b22=be[4],b23=be[7],b31=be[2],b32=be[5],b33=be[8];
      const o=[a11*b11+a12*b21+a13*b31, a21*b11+a22*b21+a23*b31, a31*b11+a32*b21+a33*b31,
        a11*b12+a12*b22+a13*b32, a21*b12+a22*b22+a23*b32, a31*b12+a32*b22+a33*b32,
        a11*b13+a12*b23+a13*b33, a21*b13+a22*b23+a23*b33, a31*b13+a32*b23+a33*b33];
      for (let i=0;i<9;i++) te[i]=o[i];
      return this;
    }
  }
  class Matrix4 {
    constructor() { this.isMatrix4 = true; this.elements = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]); }
    copy(m) { const e = this.elements, me = m.elements; for (let i = 0; i < 16; i++) e[i] = me[i]; return this; }
    clone() { return new Matrix4().copy(this); }
    set(n11,n12,n13,n14,n21,n22,n23,n24,n31,n32,n33,n34,n41,n42,n43,n44) {
      const e = this.elements;
      e[0]=n11;e[4]=n12;e[8]=n13;e[12]=n14; e[1]=n21;e[5]=n22;e[9]=n23;e[13]=n24;
      e[2]=n31;e[6]=n32;e[10]=n33;e[14]=n34; e[3]=n41;e[7]=n42;e[11]=n43;e[15]=n44;
      return this;
    }
    makeBasis(xAxis, yAxis, zAxis) {
      return this.set(xAxis.x,yAxis.x,zAxis.x,0, xAxis.y,yAxis.y,zAxis.y,0, xAxis.z,yAxis.z,zAxis.z,0, 0,0,0,1);
    }
    multiply(m) { return this.multiplyMatrices(this, m); }
    premultiply(m) { return this.multiplyMatrices(m, this); }
    multiplyMatrices(a, b) {
      const ae = a.elements, be = b.elements, te = this.elements;
      const out = new Array(16);
      for (let c = 0; c < 4; c++) {
        const b0 = be[c*4], b1 = be[c*4+1], b2 = be[c*4+2], b3 = be[c*4+3];
        out[c*4]   = ae[0]*b0 + ae[4]*b1 + ae[8]*b2 + ae[12]*b3;
        out[c*4+1] = ae[1]*b0 + ae[5]*b1 + ae[9]*b2 + ae[13]*b3;
        out[c*4+2] = ae[2]*b0 + ae[6]*b1 + ae[10]*b2 + ae[14]*b3;
        out[c*4+3] = ae[3]*b0 + ae[7]*b1 + ae[11]*b2 + ae[15]*b3;
      }
      for (let i = 0; i < 16; i++) te[i] = out[i];
      return this;
    }
    compose(position, quaternion, scale) {
      const te = this.elements, x = quaternion.x, y = quaternion.y, z = quaternion.z, w = quaternion.w;
      const x2 = x + x, y2 = y + y, z2 = z + z;
      const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
      const wx = w * x2, wy = w * y2, wz = w * z2, sx = scale.x, sy = scale.y, sz = scale.z;
      te[0] = (1 - (yy + zz)) * sx; te[1] = (xy + wz) * sx; te[2] = (xz - wy) * sx; te[3] = 0;
      te[4] = (xy - wz) * sy; te[5] = (1 - (xx + zz)) * sy; te[6] = (yz + wx) * sy; te[7] = 0;
      te[8] = (xz + wy) * sz; te[9] = (yz - wx) * sz; te[10] = (1 - (xx + yy)) * sz; te[11] = 0;
      te[12] = position.x; te[13] = position.y; te[14] = position.z; te[15] = 1;
      return this;
    }
    decompose(position, quaternion, scale) {
      const te = this.elements;
      let sx = Math.hypot(te[0], te[1], te[2]); const sy = Math.hypot(te[4], te[5], te[6]), sz = Math.hypot(te[8], te[9], te[10]);
      if (this.determinant() < 0) sx = -sx;
      position.x = te[12]; position.y = te[13]; position.z = te[14];
      const m = invertRotationScale(te, sx, sy, sz);
      quaternion.setFromRotationMatrix(m);
      scale.x = sx; scale.y = sy; scale.z = sz;
      return this;
    }
    determinant() {
      const te = this.elements, n11=te[0],n12=te[4],n13=te[8],n14=te[12],n21=te[1],n22=te[5],n23=te[9],n24=te[13],n31=te[2],n32=te[6],n33=te[10],n34=te[14],n41=te[3],n42=te[7],n43=te[11],n44=te[15];
      return n41*((n14*n23*n32)-(n13*n24*n32)-(n14*n22*n33)+(n12*n24*n33)+(n13*n22*n34)-(n12*n23*n34))
        - n42*((n14*n23*n31)-(n13*n24*n31)-(n14*n21*n33)+(n11*n24*n33)+(n13*n21*n34)-(n11*n23*n34))
        + n43*((n14*n22*n31)-(n12*n24*n31)-(n14*n21*n32)+(n11*n24*n32)+(n12*n21*n34)-(n11*n22*n34))
        - n44*((n13*n22*n31)-(n12*n23*n31)-(n13*n21*n32)+(n11*n23*n32)+(n12*n21*n33)-(n11*n22*n33));
    }
    invert() {
      const te = this.elements, n11=te[0],n21=te[1],n31=te[2],n41=te[3],n12=te[4],n22=te[5],n32=te[6],n42=te[7],n13=te[8],n23=te[9],n33=te[10],n43=te[11],n14=te[12],n24=te[13],n34=te[14],n44=te[15];
      const t11 = n23*n34*n42 - n24*n33*n42 + n24*n32*n43 - n22*n34*n43 - n23*n32*n44 + n22*n33*n44;
      const t12 = n14*n33*n42 - n13*n34*n42 - n14*n32*n43 + n12*n34*n43 + n13*n32*n44 - n12*n33*n44;
      const t13 = n13*n24*n42 - n14*n23*n42 + n14*n22*n43 - n12*n24*n43 - n13*n22*n44 + n12*n23*n44;
      const t14 = n14*n23*n32 - n13*n24*n32 - n14*n22*n33 + n12*n24*n33 + n13*n22*n34 - n12*n23*n34;
      const det = n11*t11 + n21*t12 + n31*t13 + n41*t14;
      if (det === 0) return this.set(0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0);
      const d = 1 / det;
      te[0]=t11*d; te[4]=t12*d; te[8]=t13*d; te[12]=t14*d;
      te[1]=(n24*n33*n41 - n23*n34*n41 - n24*n31*n43 + n21*n34*n43 + n23*n31*n44 - n21*n33*n44)*d;
      te[5]=(n13*n34*n41 - n14*n33*n41 + n14*n31*n43 - n11*n34*n43 - n13*n31*n44 + n11*n33*n44)*d;
      te[9]=(n14*n23*n41 - n13*n24*n41 - n14*n21*n43 + n11*n24*n43 + n13*n21*n44 - n11*n23*n44)*d;
      te[13]=(n13*n24*n31 - n14*n23*n31 + n14*n21*n33 - n11*n24*n33 - n13*n21*n34 + n11*n23*n34)*d;
      te[2]=(n22*n34*n41 - n24*n32*n41 + n24*n31*n42 - n21*n34*n42 - n22*n31*n44 + n21*n32*n44)*d;
      te[6]=(n14*n32*n41 - n12*n34*n41 - n14*n31*n42 + n11*n34*n42 + n12*n31*n44 - n11*n32*n44)*d;
      te[10]=(n12*n24*n41 - n14*n22*n41 + n14*n21*n42 - n11*n24*n42 - n12*n21*n44 + n11*n22*n44)*d;
      te[14]=(n14*n22*n31 - n12*n24*n31 - n14*n21*n32 + n11*n24*n32 + n12*n21*n34 - n11*n22*n34)*d;
      te[3]=(n23*n32*n41 - n22*n33*n41 - n23*n31*n42 + n21*n33*n42 + n22*n31*n43 - n21*n32*n43)*d;
      te[7]=(n12*n33*n41 - n13*n32*n41 + n13*n31*n42 - n11*n33*n42 - n12*n31*n43 + n11*n32*n43)*d;
      te[11]=(n13*n22*n41 - n12*n23*n41 - n13*n21*n42 + n11*n23*n42 + n12*n21*n43 - n11*n22*n43)*d;
      te[15]=(n12*n23*n31 - n13*n22*n31 + n13*n21*n32 - n11*n23*n32 - n12*n21*n33 + n11*n22*n33)*d;
      return this;
    }
  }
  function invertRotationScale(te, sx, sy, sz) {
    const m = new Matrix4();
    const ix = 1 / sx, iy = 1 / sy, iz = 1 / sz;
    m.set(te[0]*ix, te[4]*ix, te[8]*ix, 0, te[1]*iy, te[5]*iy, te[9]*iy, 0, te[2]*iz, te[6]*iz, te[10]*iz, 0, 0, 0, 0, 1);
    return m;
  }
  return { Vector3, Quaternion, Matrix3, Matrix4, MathUtils: { degToRad: d => d * Math.PI / 180 } };
})();

// Deterministic rigid-body ragdoll solver for the playable goat.
//
// Why a solver of our own rather than an engine: the level already ships a
// cooked collision world (`WorldCollision` in `player-collision.js`: 443 convex
// hulls, 458 brush triangles and a spatial grid) and the goat's collision shapes
// are the cooked `RB_BodySetup` capsules and spheres (`3d/goat-ragdoll.json`).
// The simulation has to run inside the renderer's fixed 1/120 s step next to the
// pawn, stay frame-rate independent, and replay identically for identical input.
// A general-purpose engine would need its own copy of the level, its own broad
// phase and a WASM payload, and the brush geometry would still have to be
// converted before it could be handed over. This solver instead consumes the
// committed collision world through a caller-supplied query and is small enough
// to test exhaustively.
//
// Method: sequential impulses with a split position pass - the scheme Bullet
// (`useSplitImpulse`), Box2D (`solveVelocityConstraints` +
// `solvePositionConstraints`) and PhysX all use. Every substep runs four
// phases in a fixed order:
//
//   1. integrate velocities: `v += g * h`, then damping;
//   2. velocity iterations: for each joint and each contact, apply an impulse
//      that removes the *relative velocity* along the constrained axis, using
//      the generalised inverse mass
//
//        K = mA^-1 + mB^-1 + (rA x n) . IA^-1 (rA x n) + (rB x n) . IB^-1 (rB x n)
//        impulse = -Cdot / K,  dvA = -impulse mA^-1 n,  dwA = -impulse IA^-1 (rA x n)
//
//      Contacts additionally get the Baumgarte bias `beta/h * max(0, depth - slop)`
//      and Coulomb friction;
//   3. integrate positions: `x += v h`, `q <- exp(w h) q`;
//   4. position iterations: project the remaining joint error and penetration
//      *positionally*, without feeding anything back into the velocities. Eligible
//      non-jointed rigid-body pairs also receive capsule/sphere self contacts.
//
// Why the split matters, and why the earlier XPBD read-back was replaced: with
// `v = (x - xPrev) / h` taken after the position solve, every unit of
// positional correction becomes velocity. That is harmless while the
// corrections are sub-unit, but a landing projects a whole chain of bodies out
// of the floor at once, and on the goat's lightest bodies the rotational part
// of the projection (`dtheta = I^-1 (r x n) lambda`) reached 18-144 degrees in a
// single 1/480 s substep. Read back, that is thousands of units/s of injected
// energy, the joints lose their anchors and the ragdoll never settles. Keeping
// the position pass out of the velocity state removes the injection entirely,
// which is exactly why the production engines do it this way.
//
// Every loop runs over fixed-length arrays in a fixed order and there is no
// randomness, so a run replays bit-for-bit.
//
// Scope, stated plainly: this is not PhysX. The cooked asset's shapes are
// reproduced (sphere / sphyl), the joint frames and every authored swing/twist
// limit are reproduced, and the pawn's authored friction and restitution are
// reproduced. Per-body mass is distributed by shape volume rather than read from
// the asset (which serializes no per-body mass), the contact skin width
// (`PhysSkinWidth`) is not modelled, capsule contacts use the same sphere-sample
// approximation as the world query, and self-contact is solved between eligible
// non-jointed body pairs while authored bNoRBCollision shapes remain excluded.

/**
 * Legacy speed threshold used by the simpler prop-body sleeper. Ragdolls use
 * UE3/PhysX's mass-normalized kinetic-energy threshold below.
 */
const REST_SPEED_SQUARED = 225;
/**
 * Mass-normalized resting energy budget for a single body.
 * `UnPhysAsset.cpp:866` hands PhysX `BodyDesc.sleepEnergyThreshold = 0.5` for
 * the `SF_Normal` family (every `RB_BodySetup` in this asset), so that is the
 * authored value; the solver evaluates the same `0.5 * (m v^2 + w I w)` with
 * lengths divided by the level's 50 units per metre.
 */
const SLEEP_ENERGY_THRESHOLD = 0.5;
/** Substep-iterations all bodies must rest before the ragdoll sleeps. */
const SLEEP_STEPS = 120;
/** Level units per metre, i.e. the scale PhysX receives positions in. */
const LEVEL_UNITS_PER_METRE = 50;
const EPSILON = 1e-9;

const rotationScratch = new THREE.Matrix3();
const transposeScratch = new THREE.Matrix3();
const vectorScratchA = new THREE.Vector3();
const vectorScratchB = new THREE.Vector3();
const vectorScratchC = new THREE.Vector3();
const vectorScratchD = new THREE.Vector3();
const quaternionScratch = new THREE.Quaternion();
const limitScratchQuatA = new THREE.Quaternion();
const limitScratchQuatB = new THREE.Quaternion();
const limitScratchQuatC = new THREE.Quaternion();
const limitScratchQuatD = new THREE.Quaternion();
const twistScratchQuat = new THREE.Quaternion();
const axisX = new THREE.Vector3(1, 0, 0);
const axisZ = new THREE.Vector3(0, 0, 1);
/** The three world axes a ball joint's velocity constraint is solved along. */
const unitAxes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
/** Quaternion used by the clamped rotation integrator. */
const clampedRotationQuat = new THREE.Quaternion();
const clampedRotationAxis = new THREE.Vector3();
/** The world axis the current limit violation rotates about; see `limitViolation`. */
const limitWorldAxis = new THREE.Vector3();
/** Scratch for the angular-weight helper, which is called from inner loops. */
const angularWeightScratch = new THREE.Vector3();

// The XPBD inner loops touch a lot of intermediate vectors at once, and sharing
// one small global set makes aliasing bugs almost invisible. Each routine
// therefore owns a slot set of its own; nothing is shared across routines.
const contactScratch = [new THREE.Vector3(), new THREE.Vector3()];
const velocityScratch = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const jointScratch = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(),
  new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const limitScratch = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(),
  new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
// The velocity-level joint solve: two anchor points, two levers, two `r x e`
// products, two `I^-1 (r x e)` products and the two anchor velocities.
const jointVelocityScratch = [
  new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(),
  new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(),
];
// The velocity-level contact solve: contact point, lever, point velocity,
// tangent, `r x n`, `I^-1 (r x n)` and the friction pair.
const contactVelocityScratch = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(),
  new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
// Self-contact segment endpoints/centres and closest points, kept distinct so
// the Ericson closest-segment routine can safely write its outputs in place.
const selfContactScratch = Array.from({ length: 11 }, () => new THREE.Vector3());
const selfContactAxis = new THREE.Vector3(0, 0, 1);
const selfContactAxisA = new THREE.Vector3();
const selfContactAxisB = new THREE.Vector3();
const selfSegmentResult = { s: 0, t: 0 };
const bodyIds = new WeakMap();
let nextBodyId = 1;
function bodyPairKey(a, b) {
  if (!bodyIds.has(a)) bodyIds.set(a, nextBodyId++);
  if (!bodyIds.has(b)) bodyIds.set(b, nextBodyId++);
  const idA = bodyIds.get(a), idB = bodyIds.get(b);
  return idA < idB ? `${idA}:${idB}` : `${idB}:${idA}`;
}

/**
 * Penetration handling. A body may sit `CONTACT_SLOP` units inside a surface
 * without being pushed (PhysX's skin width, Box2D's `linearSlop`), and the
 * remaining overlap is removed by the **position pass only**, `CONTACT_BIAS` of
 * what is left per iteration.
 *
 * That last word matters. The obvious alternative - a Baumgarte term in the
 * velocity solve, `beta/h * overlap` - was tried first and produced a permanent
 * trampoline: a body that had settled a few units deep (which the position pass
 * had not finished clearing) was given an outgoing velocity of `96 * overlap`
 * units/s, so anything resting 3-4 units inside the floor buzzed at 300-600
 * units/s forever and nothing ever slept. Bullet's split-impulse solver and
 * Box2D's Box2D-style position solver avoid this by putting the whole
 * penetration recovery in a pseudo-velocity/pseudo-position pass that never
 * touches the real velocity state; this solver gets the same property for free
 * because its position pass is already independent of `velocity`.
 */
const CONTACT_SLOP = 0.25;
/** Share of the remaining overlap the position pass removes per iteration. */
const CONTACT_BIAS = 0.1;
/**
 * How far past the contact slop a sample may still be and the body still count
 * as at rest.
 *
 * The browser approximates each cooked capsule manifold with sphere samples.
 * Those samples can retain one bounded position-correction step of overlap at
 * rest even though their kinetic energy is below PhysX's authored threshold.
 * Accepting up to that correction keeps the energy sleeper authoritative;
 * deeper overlaps still keep the island awake for penetration recovery.
 */
const SLEEP_PENETRATION_SLOP = 3;
/**
 * The position pass is a *drift* corrector, not the main constraint solver, so
 * every correction it applies is bounded: at most `MAX_JOINT_ROTATION` radians
 * of reorientation per iteration (a joint whose anchors have drifted apart is
 * closed over several iterations instead of snapping), and at most
 * `MAX_PENETRATION_CORRECTION` units of translation. Without the clamp a single
 * deep node would still rotate a light body by tens of degrees in one
 * substep - harmless to the energy budget now, but visible as a twitch.
 */
const MAX_JOINT_ROTATION = 0.2;
/** Largest anchor error one position iteration may close, in world units. */
const MAX_JOINT_CORRECTION = 4;
/**
 * Ceiling on the angular speed the limit bias may ask for, in radians per
 * second. Box2D targets the whole violation in one step (`C * inv_dt`) and
 * relies on its accumulated-impulse clamp to keep that honest; here the
 * per-body `MAX_ANGULAR_VELOCITY` clamp is the same kind of safety net, and
 * this bound keeps the request itself sane when a joint is a long way out
 * (a fully inverted tongue reads as ~pi radians of violation, which without a
 * cap would ask for 1500 rad/s and be answered by a single hard clamp).
 * At the cap a joint unwinds ~38 rad/s, i.e. any achievable violation is
 * cleared in a few tens of milliseconds.
 */
const MAX_LIMIT_ROTATION = 0.03;
const MAX_PENETRATION_CORRECTION = 3;
/**
 * Hard ceiling on `|omega|`, in radians per second, applied after every
 * substep's velocity phase. UE3 never fills in `NxBodyDesc::maxAngularVelocity`
 * for a physics-asset body (`UnPhysAsset.cpp` sets only the damping, the sleep
 * parameters and the density), so PhysX's own default - 7.0 rad/s - is what the
 * shipped goat actually ran under.
 *
 * It is load-bearing here rather than cosmetic. `goat_Physics` has no per-body
 * mass: PhysX derives it from `density * shape volume` (`UnPhysAsset.cpp:1878`)
 * and UE3 then rescales it to `mass^0.75`, which preserves the *inertia per
 * unit mass* but leaves the naturally huge spread untouched. On this rig the
 * volumes run from the pelvis down to the tongue tips, and the two tongue
 * bodies come out at ~2 g with a ~2.5e-4 inertia. A single landing contact
 * impulse at a one-unit lever then asks for a 600 rad/s spin; unclamped, that
 * one body drags the whole chain through the joint solver and nothing ever
 * settles. Clamping to the authored 7 rad/s removes the amplification at its
 * source and costs nothing visually - 7 rad/s is already 400 degrees per
 * second, faster than any limb moves in the shipped animations.
 */
const MAX_ANGULAR_VELOCITY = 7;

/**
 * Ceiling on a body's linear speed, in units per second.
 *
 * `MAX_ANGULAR_VELOCITY`'s linear counterpart, and it exists for the same
 * reason: a small fixed number of Gauss-Seidel sweeps does not converge a
 * 26-joint chain carrying long levers and very light limbs, and a landing can leave a transient
 * overshoot on the toes and the tongue instead of the contact's own velocity.
 * Measured on the spawn fall (): the lightest
 * bodies left the velocity pass at 5,000-38,000 u/s - a metre-scale teleport in
 * one 1/120 s tick - while the whole ragdoll went on to settle and sleep. The
 * game's PhysX bodies are bounded by `NxBodyDesc::maxLinearVelocity`; this is the
 * same ceiling for a solver that cannot converge to PhysX's answer.
 *
 * 5,000 u/s is above every authored speed in the level: the pad launches at
 * 2,200, a free fall from `PlayerStart_2` tops out near 4,000, and a body under
 * the level's own gravity would need to fall 16,600 units to reach it. It only
 * ever cuts the overshoot.
 */
const MAX_LINEAR_VELOCITY = 5000;
/** Below this approach speed restitution is suppressed (Box2D `velocityThreshold`). */
const RESTITUTION_THRESHOLD = 20;
/** Rotation vector applied by `integrateRotation`; never shared with callers. */
const integrationScratch = new THREE.Vector3();

/** Rotation matrix of a quaternion, written into `target`. */
function rotationMatrix(quaternion, target) {
  const { x, y, z, w } = quaternion;
  return target.set(
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y));
}

/** World-space `I^-1` of `body`, written into `body.inverseInertiaWorld`. */
function updateInverseInertiaWorld(body) {
  rotationMatrix(body.quaternion, rotationScratch);
  transposeScratch.copy(rotationScratch).transpose();
  body.inverseInertiaWorld.copy(rotationScratch)
    .multiply(body.inverseInertiaLocal)
    .multiply(transposeScratch);
  return body.inverseInertiaWorld;
}

/** Rotation vector (axis * radians) of the world-space rotation `q`. */
function rotationVector(q, target) {
  const sign = q.w < 0 ? -1 : 1;
  const x = q.x * sign, y = q.y * sign, z = q.z * sign, w = q.w * sign;
  const length = Math.hypot(x, y, z);
  const angle = 2 * Math.atan2(length, w);
  if (length < EPSILON) return target.set(0, 0, 0);
  return target.set(x / length, y / length, z / length).multiplyScalar(angle);
}

/** Quaternion for the rotation vector `axis * angle` in `target`. */
function quaternionFromRotationVector(rotation, target) {
  const angle = rotation.length();
  if (angle < EPSILON) return target.set(0, 0, 0, 1);
  return target.setFromAxisAngle(vectorScratchD.copy(rotation).divideScalar(angle), angle);
}

/** Rotate `quaternion` in place by the world-space rotation vector `delta`. */
function integrateRotation(quaternion, delta) {
  const angle = delta.length();
  if (angle < EPSILON) return quaternion;
  quaternionScratch.setFromAxisAngle(integrationScratch.copy(delta).divideScalar(angle), angle);
  return quaternion.premultiply(quaternionScratch).normalize();
}

/**
 * `integrateRotation` with the applied angle clamped to `maxAngle`. The position
 * pass uses it so a deep node can never reorient a body by tens of degrees in
 * one substep; the leftover is picked up by the following iterations.
 */
function integrateRotationClamped(quaternion, delta, maxAngle) {
  const angle = delta.length();
  if (angle < EPSILON) return quaternion;
  const applied = angle > maxAngle ? maxAngle : angle;
  clampedRotationQuat.setFromAxisAngle(clampedRotationAxis.copy(delta).divideScalar(angle), applied);
  return quaternion.premultiply(clampedRotationQuat).normalize();
}

/** Closest points between two segments (Ericson, Real-Time Collision Detection). */
function closestPointsBetweenSegments(p1, q1, p2, q2, outA, outB, result = null) {
  const d1 = vectorScratchA.copy(q1).sub(p1);
  const d2 = vectorScratchB.copy(q2).sub(p2);
  const r = vectorScratchC.copy(p1).sub(p2);
  const a = d1.lengthSq(), e = d2.lengthSq(), f = d2.dot(r);
  let s, t;
  if (a <= EPSILON && e <= EPSILON) {
    outA.copy(p1); outB.copy(p2);
    if (result) { result.s = 0; result.t = 0; return result; }
    return { s: 0, t: 0 };
  }
  if (a <= EPSILON) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
  else {
    const c = d1.dot(r);
    if (e <= EPSILON) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
    else {
      const b = d1.dot(d2);
      const denominator = a * e - b * b;
      s = denominator > EPSILON ? Math.min(1, Math.max(0, (b * f - c * e) / denominator)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
      else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  outA.copy(d1).multiplyScalar(s).add(p1);
  outB.copy(d2).multiplyScalar(t).add(p2);
  if (result) { result.s = s; result.t = t; return result; }
  return { s, t };
}

/**
 * One cooked shape element: a sphere, or a sphyl (capsule) whose `halfLength`
 * is half of the authored centre-to-centre segment length along `localAxis`.
 * `samples` are the body-frame sphere centres the contact query walks; their
 * count follows the authored length so a long capsule is never represented by
 * two end spheres alone.
 */
function makeShape({ kind, localPosition, localQuaternion, radius, halfLength = 0, spacing = 4,
  noRBCollision = false }) {
  const position = localPosition.clone();
  const axis = axisZ.clone().applyQuaternion(localQuaternion).normalize();
  const samples = [];
  if (halfLength > 0) {
    const count = Math.max(2, Math.round((halfLength * 2) / spacing) + 1);
    for (let index = 0; index < count; index++) {
      const offset = count === 1 ? 0 : -halfLength + (2 * halfLength * index) / (count - 1);
      samples.push(position.clone().addScaledVector(axis, offset));
    }
  } else {
    samples.push(position.clone());
  }
  return { kind, localPosition: position, localAxis: axis, localQuaternion: localQuaternion.clone(),
    radius, halfLength, noRBCollision, samples, volume: shapeVolume(kind, radius, halfLength) };
}

/** Cooked shape volume: sphere `4/3 pi r^3`; sphyl cylinder + two hemispheres. */
function shapeVolume(kind, radius, halfLength) {
  const sphere = (4 / 3) * Math.PI * radius ** 3;
  if (halfLength <= 0) return sphere;
  return Math.PI * radius * radius * (2 * halfLength) + sphere;
}

/**
 * A rigid body whose `position` is its **centre of mass** and whose `quaternion`
 * orients it. Keeping the COM at the origin of the state removes every
 * off-centre-gravity term: gravity applies at the centre of mass by
 * construction, and all angular corrections are already about it. The bone
 * origin the mesh binds to is `position - quaternion * centerOfMassLocal`.
 */
class RagdollBody {
  /**
   * `origin` is the *bone* origin in world space and `shapes` are expressed in
   * that same bone frame; the body's own state is then the centre of mass,
   * which the constructor derives. Passing the COM up front instead would make
   * every caller repeat the same volume-weighted sum.
   */
  constructor({ name, bone, shapes, mass, origin, quaternion }) {
    this.name = name;
    this.bone = bone;
    this.shapes = shapes;
    this.simulationCollisionEnabled = true;
    this.selfCollisionEnabled = true;
    this.quaternion = quaternion.clone();
    const frame = new THREE.Vector3();
    for (const shape of shapes) {
      frame.addScaledVector(shape.localPosition, shapeVolume(shape.kind, shape.radius, shape.halfLength));
    }
    const volume = shapes.reduce((sum, shape) => sum + shapeVolume(shape.kind, shape.radius, shape.halfLength), 0);
    if (volume > 0) frame.divideScalar(volume);
    this.position = frame.applyQuaternion(this.quaternion).add(origin.clone());
    this.previousPosition = this.position.clone();
    this.previousQuaternion = this.quaternion.clone();
    this.velocity = new THREE.Vector3();
    this.angularVelocity = new THREE.Vector3();
    this.fixed = !(mass > 0);
    this.mass = this.fixed ? 0 : mass;
    this.inverseMass = this.fixed ? 0 : 1 / this.mass;
    this.inverseInertiaLocal = new THREE.Matrix3();
    this.inverseInertiaWorld = new THREE.Matrix3();
    this.centerOfMassLocal = new THREE.Vector3();
    this.scratch = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this.sleeping = false;
    this.restSteps = 0;
    /**
     * Deepest unresolved level penetration the last substep's position pass
     * measured for this body; see `SLEEP_PENETRATION_SLOP`.
     */
    this.contactPenetration = 0;
    this.setMassProperties();
    this.boundingRadius = shapes.reduce((radius, shape) =>
      Math.max(radius, shape.localPosition.distanceTo(this.centerOfMassLocal) + shape.halfLength + shape.radius), 0);
    // Samples expressed relative to the centre of mass.
    this.localSamples = shapes.map(shape => shape.samples.map(sample =>
      sample.clone().sub(this.centerOfMassLocal)));
    this.boneOrigin = origin.clone();
    this.sampleCount = this.localSamples.reduce((total, list) => total + list.length, 0);
  }

  /**
   * Distribute the body's mass over its shapes by volume, place the centre of
   * mass at the volume centroid, and build `I` about that centroid with the
   * parallel-axis theorem. A sphyl is treated as a cylinder with two
   * hemispherical caps, which is the shape the cooked element describes.
   */
  setMassProperties() {
    const inertia = new THREE.Matrix3().set(0, 0, 0, 0, 0, 0, 0, 0, 0);
    const totalVolume = this.shapes.reduce((sum, shape) => sum + shape.volume, 0);
    const add = (matrix, scale) => {
      for (let index = 0; index < 9; index++) inertia.elements[index] += matrix.elements[index] * scale;
    };
    this.centerOfMassLocal.set(0, 0, 0);
    if (!(totalVolume > 0)) return;
    for (const shape of this.shapes) {
      this.centerOfMassLocal.addScaledVector(shape.localPosition, shape.volume / totalVolume);
    }
    for (const shape of this.shapes) {
      const share = shape.volume / totalVolume;
      const shapeMass = this.mass * share;
      const radius = shape.radius, length = shape.halfLength * 2;
      const sphereVolume = (4 / 3) * Math.PI * radius ** 3;
      const cylinderVolume = Math.PI * radius * radius * length;
      const sphereMass = shapeMass * (sphereVolume / (sphereVolume + cylinderVolume));
      const cylinderMass = shapeMass - sphereMass;
      // Shape frame: +Z is the capsule axis, so `axial` is the Z moment.
      const axial = cylinderMass * radius * radius / 2 + sphereMass * (2 / 5) * radius * radius;
      // The two hemispherical caps have centroidal transverse inertia
      // I = (2/5 - (3/8)^2) m r^2; their centroids sit at +/- (L/2+3r/8).
      // Shift each cap to the capsule COM rather than treating it as a full
      // sphere located beyond the cylinder end.
      const capCentroidOffset = length / 2 + 3 * radius / 8;
      const hemisphereCentroidalRadial = (2 / 5) * radius * radius - (3 * radius / 8) ** 2;
      const radial = cylinderMass * (length * length / 12 + radius * radius / 4) +
        sphereMass * (hemisphereCentroidalRadial + capCentroidOffset ** 2);
      const local = new THREE.Matrix3().set(radial, 0, 0, 0, radial, 0, 0, 0, axial);
      rotationMatrix(shape.localQuaternion, rotationScratch);
      transposeScratch.copy(rotationScratch).transpose();
      const rotated = local.clone().premultiply(rotationScratch).multiply(transposeScratch);
      // Parallel axis from the shape centre to the body's centre of mass.
      const offset = vectorScratchA.copy(shape.localPosition).sub(this.centerOfMassLocal);
      const distanceSquared = offset.lengthSq();
      const shift = new THREE.Matrix3().set(
        distanceSquared - offset.x * offset.x, -offset.x * offset.y, -offset.x * offset.z,
        -offset.x * offset.y, distanceSquared - offset.y * offset.y, -offset.y * offset.z,
        -offset.x * offset.z, -offset.y * offset.z, distanceSquared - offset.z * offset.z);
      add(rotated, 1);
      add(shift, shapeMass);
    }
    const determinant = inertia.determinant();
    if (Math.abs(determinant) > 1e-12) this.inverseInertiaLocal.copy(inertia).invert();
    else this.inverseInertiaLocal.set(0, 0, 0, 0, 0, 0, 0, 0, 0);
    this.inertiaLocal = inertia;
  }

  /** World position of the body-frame origin the mesh binds to. */
  origin(target) {
    return target.copy(this.centerOfMassLocal).applyQuaternion(this.quaternion).negate().add(this.position);
  }

  /** World position of `local` (body frame, relative to the centre of mass). */
  worldPoint(local, target) {
    return target.copy(local).applyQuaternion(this.quaternion).add(this.position);
  }

  /** World centre of shape sample `sample` of `shape`. */
  worldSample(shape, sample, target) {
    return target.copy(this.localSamples[shape][sample]).applyQuaternion(this.quaternion).add(this.position);
  }

  /**
   * Velocity of the world point `point`: `v + w x r`. The order matters -
   * `r x w` would be the negative of the angular contribution, and the
   * constraint solver's impulses assume the correct sign, so a flipped cross
   * product there injects energy instead of removing it.
   */
  velocityAt(point, target) {
    return target.copy(this.angularVelocity).cross(vectorScratchB.copy(point).sub(this.position))
      .add(this.velocity);
  }

  /**
   * One position-pass step out of a surface: a body may rest `CONTACT_SLOP`
   * units inside it and only `CONTACT_BIAS` of the remaining overlap is
   * removed, clamped so a single iteration can never teleport the sample.
   * Nothing here touches `velocity`/`angularVelocity`, which is what keeps a
   * landing from injecting energy.
   */
  applyCorrection(point, normal, depth) {
    if (this.fixed) return 0;
    if (!(depth > CONTACT_SLOP)) return 0;
    const overlap = Math.min((depth - CONTACT_SLOP) * CONTACT_BIAS, MAX_PENETRATION_CORRECTION);
    // **Translation only.** The mass-weighted rotation that a two-sided
    // projection would apply (rotating about the centre of mass so the sample
    // travels the remaining distance along the normal) is correct on paper and
    // was tried first, but on this asset it is not a projection at all: the
    // smallest bodies have `m / I ~ 5`, so `theta = I^-1 (r x n) delta` runs
    // into the clamp on essentially every contact of the tongue, jaw and toes,
    // and the body is then reoriented by a full clamp step per iteration with
    // no angular velocity behind it. Nothing brings the orientation back, so
    // the limb tumbles through 180 degrees in a fraction of a second and the
    // joint limits are permanently violated. Translating the whole body along
    // the normal moves the sample out by exactly the same amount - the sample
    // is rigidly attached to the body - so the penetration still closes to the
    // slop, and the rotational half of the response is left to the velocity
    // solve, which applies it as a genuine angular impulse pair.
    this.position.addScaledVector(normal, overlap);
    return overlap;
  }

  /**
   * PhysX's `NxBody::getKineticEnergy()`: `0.5 * (m v^2 + w . I w)`, in joules.
   * Both the linear and the angular term are evaluated in SI (the level's 50
   * units per metre applied to the velocity and to the inertia), because that
   * is the unit system `density` and `sleepEnergyThreshold` are authored in.
   */
  kineticEnergy() {
    if (this.fixed) return 0;
    const scale = 1 / LEVEL_UNITS_PER_METRE;
    const velocity = this.velocity.lengthSq() * scale * scale;
    const w = this.angularVelocity;
    const e = this.inertiaLocal.elements;
    const inertia = w.x * w.x * e[0] + w.y * w.y * e[4] + w.z * w.z * e[8];
    return 0.5 * (this.mass * velocity + inertia * scale * scale);
  }

  /** World-space effective mass of a contact at `point` along `normal`. */
  contactEffectiveMass(point, normal) {
    if (this.fixed) return 0;
    const [lever, torque, , cross] = this.scratch;
    lever.copy(point).sub(this.position);
    cross.copy(lever).cross(normal);
    torque.copy(cross).applyMatrix3(this.inverseInertiaWorld);
    return this.inverseMass + torque.dot(cross);
  }

  /** World-space effective mass `n . I^-1 n` of a unit angular axis. */
  angularEffectiveInertia(axis) {
    if (this.fixed) return 0;
    return angularWeightScratch.copy(axis).applyMatrix3(this.inverseInertiaWorld).dot(axis);
  }

  wake() { this.sleeping = false; this.restSteps = 0; }
}

/** One cooked ball joint plus its authored swing/twist limits. */
class RagdollJoint {
  constructor({ name, bodyA, bodyB, anchorA, anchorB, frameA, frameB, swingY, swingZ, twist }) {
    this.name = name;
    this.bodyA = bodyA;
    this.bodyB = bodyB;
    this.anchorA = anchorA.clone();
    this.anchorB = anchorB.clone();
    this.frameA = frameA.clone();   // the cooked joint frame in body A's (bone1) space
    this.frameB = frameB.clone();   // ... and in body B's (bone2) space
    this.swingY = swingY;           // radians, swing limit about the frame's Y (secondary)
    this.swingZ = swingZ;           // radians, swing limit about the frame's Z (primary x secondary)
    this.twist = twist;             // radians, symmetric twist limit about the frame's X (primary)
  }
}

/**
 * The ragdoll solver. Bodies and joints are registered once; `step(dt, query)`
 * advances one fixed step. `query(body, samplePoint, radius, sink)` fills `sink`
 * with the level contacts for one shape sample; the sink is reused between
 * calls so the contact build allocates nothing.
 */
class RagdollSolver {
  constructor({
    gravity = new THREE.Vector3(0, -750, 0),
    substeps = 4,
    velocityIterations = 6,
    positionIterations = 3,
    iterations = null,
    linearDamping = 0.05,
    angularDamping = 0.3,
    friction = 0.6,
    restitution = 0,
    sleepSteps = SLEEP_STEPS,
    sleepSpeedSquared = REST_SPEED_SQUARED,
    sleepEnergyThreshold = SLEEP_ENERGY_THRESHOLD,
    maxAngularVelocity = MAX_ANGULAR_VELOCITY,
    maxLinearVelocity = MAX_LINEAR_VELOCITY,
  } = {}) {
    this.gravity = gravity.clone();
    this.substeps = substeps;
    // `iterations` is kept as an alias for callers that only set one number.
    this.velocityIterations = iterations ?? velocityIterations;
    this.positionIterations = iterations ?? positionIterations;
    this.linearDamping = linearDamping;
    this.angularDamping = angularDamping;
    this.friction = friction;
    this.restitution = restitution;
    this.sleepSteps = sleepSteps;
    this.sleepSpeedSquared = sleepSpeedSquared;
    this.sleepEnergyThreshold = sleepEnergyThreshold;
    this.maxAngularVelocity = maxAngularVelocity;
    this.maxLinearVelocity = maxLinearVelocity;
    this.bodies = [];
    this.joints = [];
    this.contacts = [];
    this.contactPool = [];
    this.sink = this.createSink();
    this.sampleScratch = new THREE.Vector3();
    this.contactCapacity = 12;
    this.stats = { steps: 0, substeps: 0, contacts: 0, selfContacts: 0, maxContacts: 0, joints: 0 };
    this.jointPairs = new Set();
    this.selfContactPool = [];
    this.selfContacts = [];
    this.selfVelocityScratch = Array.from({ length: 8 }, () => new THREE.Vector3());
  }

  addBody(body) { this.bodies.push(body); return body; }

  addJoint(joint) {
    this.joints.push(joint);
    this.jointPairs.add(bodyPairKey(joint.bodyA, joint.bodyB));
    return joint;
  }

  clearJoints() {
    this.joints.length = 0;
    this.jointPairs.clear();
  }

  /** Contact sink handed to `query`: fixed-capacity, allocation-free. */
  createSink(capacity = 8) {
    const slots = [];
    for (let index = 0; index < capacity; index++) {
      slots.push({ normal: new THREE.Vector3(), point: new THREE.Vector3(), depth: 0 });
    }
    return { count: 0, capacity, slots };
  }

  wake() { for (const body of this.bodies) body.wake(); }

  /** Are all movable bodies asleep? */
  get asleep() { return this.bodies.every(body => body.fixed || body.sleeping); }

  /** Total kinetic energy proxy used by the recovery rules and the tests. */
  speedSquared() {
    let total = 0;
    for (const body of this.bodies) if (!body.fixed) total += body.velocity.lengthSq();
    return total;
  }

  step(dt, queryContacts) {
    if (!(dt > 0)) return;
    const h = dt / this.substeps;
    this.stats.steps++;
    for (let index = 0; index < this.substeps; index++) this.substep(h, queryContacts);
  }

  substep(h, queryContacts) {
    this.stats.substeps++;
    // Phase 1: gravity and damping; velocities are integrated state, never a
    // difference of positions.
    for (const body of this.bodies) {
      if (body.fixed || body.sleeping) continue;
      body.velocity.addScaledVector(this.gravity, h);
      body.velocity.multiplyScalar(1 / (1 + this.linearDamping * h));
      body.angularVelocity.multiplyScalar(1 / (1 + this.angularDamping * h));
      updateInverseInertiaWorld(body);
    }
    // World and self contacts are built from the start-of-substep pose, exactly
    // as Box2D builds its manifolds before integrating.
    if (queryContacts) this.buildContacts(queryContacts);
    this.buildSelfContacts();
    this.stats.selfContacts += this.selfContacts.length;
    // Phase 2: velocity constraints.
    for (let iteration = 0; iteration < this.velocityIterations; iteration++) {
      for (const joint of this.joints) this.solveJointVelocity(joint);
      for (const joint of this.joints) this.solveJointLimitsVelocity(joint, h);
      if (this.contacts.length) this.solveContactVelocity(h);
      for (const contact of this.selfContacts) this.solveSelfContactVelocity(contact);
    }
    // Velocity post-pass: the speed ceilings described on `MAX_ANGULAR_VELOCITY`
    // and `MAX_LINEAR_VELOCITY`. They are applied to the solved velocity, before
    // it is turned into a pose, so a clamped body still gets the full contact
    // response of whatever it just hit — only the non-convergent overshoot a
    // Gauss-Seidel sweep can leave on a light limb is cut. A `PhysX` body is
    // bounded the same way (`NxBodyDesc::maxLinearVelocity` /
    // `maxAngularVelocity`); these are the same two ceilings spelled out for a
    // solver that reaches its answer in a few sweeps instead of a hundred.
    for (const body of this.bodies) {
      if (body.fixed || body.sleeping) continue;
      const angularSpeed = body.angularVelocity.length();
      if (angularSpeed > this.maxAngularVelocity) {
        body.angularVelocity.multiplyScalar(this.maxAngularVelocity / angularSpeed);
      }
      const speed = body.velocity.length();
      if (speed > this.maxLinearVelocity) {
        body.velocity.multiplyScalar(this.maxLinearVelocity / speed);
      }
    }
    // Phase 3: integrate the positions with the solved velocities.
    for (const body of this.bodies) {
      if (body.fixed || body.sleeping) continue;
      body.position.addScaledVector(body.velocity, h);
      integrateRotation(body.quaternion, vectorScratchA.copy(body.angularVelocity).multiplyScalar(h));
      updateInverseInertiaWorld(body);
    }
    // Refresh self contacts after integration as well: two bodies can cross
    // during this short substep even when they did not overlap at its start.
    this.buildSelfContacts();
    // Phase 4: positional drift and penetration only.
    for (const body of this.bodies) body.contactPenetration = 0;
    for (let iteration = 0; iteration < this.positionIterations; iteration++) {
      for (const body of this.bodies) if (!body.fixed && !body.sleeping) updateInverseInertiaWorld(body);
      for (const joint of this.joints) this.solveJointPosition(joint);
      this.solveContacts();
      this.solveSelfContacts();
    }
    // Phase 5: the residual joint-limit violation, projected **once** per
    // substep rather than once per position iteration. See
    // `solveJointLimitsPosition` for why the sweep count matters.
    for (const body of this.bodies) if (!body.fixed && !body.sleeping) updateInverseInertiaWorld(body);
    for (const joint of this.joints) this.solveJointLimitsPosition(joint);
    this.updateSleep();
  }

  /**
   * Level contacts for every collision-enabled shape sample of every awake body,
   * built once per substep before integration. `sample`/`depth` are captured so
   * later passes can measure how far the sample has moved along the normal.
   */
  buildContacts(queryContacts) {
    this.contacts.length = 0;
    const sample = this.sampleScratch;
    for (const body of this.bodies) {
      if (body.fixed || body.sleeping || !body.simulationCollisionEnabled) continue;
      for (let shapeIndex = 0; shapeIndex < body.shapes.length; shapeIndex++) {
        const shape = body.shapes[shapeIndex];
        for (let sampleIndex = 0; sampleIndex < shape.samples.length; sampleIndex++) {
          body.worldSample(shapeIndex, sampleIndex, sample);
          this.sink.count = 0;
          queryContacts(body, sample, shape.radius, this.sink);
          for (let hit = 0; hit < this.sink.count; hit++) {
            const slot = this.sink.slots[hit];
            const contact = this.contactSlot(this.contacts.length);
            contact.body = body;
            contact.shape = shapeIndex;
            contact.sample = sampleIndex;
            contact.normal.copy(slot.normal);
            contact.point.copy(slot.point);
            contact.depth = slot.depth;
            contact.buildSample.copy(sample);
            contact.buildDepth = slot.depth;
            // Accumulated normal impulse for this substep's friction bound.
            contact.normalImpulse = 0;
            this.contacts.push(contact);
          }
        }
      }
    }
    this.stats.contacts += this.contacts.length;
    this.stats.maxContacts = Math.max(this.stats.maxContacts, this.contacts.length);
  }

  /** Rigid-body self contacts; direct constraint neighbors stay excluded. */
  buildSelfContacts() {
    this.selfContacts.length = 0;
    const [p1, q1, p2, q2, closestA, closestB, centerA, centerB, offsetA, offsetB, normal] = selfContactScratch;
    for (let bodyIndexA = 0; bodyIndexA < this.bodies.length; bodyIndexA++) {
      const bodyA = this.bodies[bodyIndexA];
      if (bodyA.fixed || !bodyA.simulationCollisionEnabled || !bodyA.selfCollisionEnabled || bodyA.sleeping) continue;
      for (let bodyIndexB = bodyIndexA + 1; bodyIndexB < this.bodies.length; bodyIndexB++) {
        const bodyB = this.bodies[bodyIndexB];
        if (bodyB.fixed || !bodyB.simulationCollisionEnabled || !bodyB.selfCollisionEnabled || bodyB.sleeping ||
          this.jointPairs.has(bodyPairKey(bodyA, bodyB))) continue;
        const reach = bodyA.boundingRadius + bodyB.boundingRadius;
        if (bodyA.position.distanceToSquared(bodyB.position) >= reach * reach) continue;
        for (let shapeA = 0; shapeA < bodyA.shapes.length; shapeA++) {
          const elementA = bodyA.shapes[shapeA];
          if (elementA.noRBCollision) continue;
          offsetA.copy(elementA.localPosition).sub(bodyA.centerOfMassLocal);
          centerA.copy(offsetA).applyQuaternion(bodyA.quaternion).add(bodyA.position);
          selfContactAxisA.copy(selfContactAxis).applyQuaternion(elementA.localQuaternion)
            .applyQuaternion(bodyA.quaternion).normalize();
          const halfA = elementA.kind === 'sphyl' ? elementA.halfLength : 0;
          p1.copy(centerA).addScaledVector(selfContactAxisA, -halfA);
          q1.copy(centerA).addScaledVector(selfContactAxisA, halfA);
          for (let shapeB = 0; shapeB < bodyB.shapes.length; shapeB++) {
            const elementB = bodyB.shapes[shapeB];
            if (elementB.noRBCollision) continue;
            offsetB.copy(elementB.localPosition).sub(bodyB.centerOfMassLocal);
            centerB.copy(offsetB).applyQuaternion(bodyB.quaternion).add(bodyB.position);
            const halfB = elementB.kind === 'sphyl' ? elementB.halfLength : 0;
            const bound = elementA.radius + halfA + elementB.radius + halfB;
            if (centerA.distanceToSquared(centerB) >= bound * bound) continue;
            selfContactAxisB.copy(selfContactAxis).applyQuaternion(elementB.localQuaternion)
              .applyQuaternion(bodyB.quaternion).normalize();
            p2.copy(centerB).addScaledVector(selfContactAxisB, -halfB);
            q2.copy(centerB).addScaledVector(selfContactAxisB, halfB);
            closestPointsBetweenSegments(p1, q1, p2, q2, closestA, closestB, selfSegmentResult);
            normal.copy(closestB).sub(closestA);
            const distance = normal.length();
            const radiusSum = elementA.radius + elementB.radius;
            if (distance >= radiusSum) continue;
            if (distance > EPSILON) normal.multiplyScalar(1 / distance);
            else {
              normal.copy(centerB).sub(centerA);
              if (normal.lengthSq() <= EPSILON) normal.set(1, 0, 0);
              else normal.normalize();
            }
            const contact = this.selfContactSlot(this.selfContacts.length);
            contact.bodyA = bodyA;
            contact.bodyB = bodyB;
            contact.shapeA = shapeA;
            contact.shapeB = shapeB;
            contact.normal.copy(normal);
            contact.point.copy(closestA).addScaledVector(normal, elementA.radius - (radiusSum - distance) * 0.5);
            contact.buildDepth = radiusSum - distance;
            contact.normalImpulse = 0;
            this.selfContacts.push(contact);
          }
        }
      }
    }
  }

  selfContactSlot(index) {
    if (!this.selfContactPool[index]) this.selfContactPool[index] = {
      bodyA: null, bodyB: null, shapeA: 0, shapeB: 0,
      normal: new THREE.Vector3(), point: new THREE.Vector3(), buildDepth: 0, normalImpulse: 0,
    };
    return this.selfContactPool[index];
  }

  selfContactGeometry(contact) {
    const bodyA = contact.bodyA, bodyB = contact.bodyB;
    const shapeA = bodyA.shapes[contact.shapeA], shapeB = bodyB.shapes[contact.shapeB];
    const [p1, q1, p2, q2, closestA, closestB, centerA, centerB, offsetA, offsetB] = selfContactScratch;
    offsetA.copy(shapeA.localPosition).sub(bodyA.centerOfMassLocal);
    offsetB.copy(shapeB.localPosition).sub(bodyB.centerOfMassLocal);
    centerA.copy(offsetA).applyQuaternion(bodyA.quaternion).add(bodyA.position);
    centerB.copy(offsetB).applyQuaternion(bodyB.quaternion).add(bodyB.position);
    selfContactAxisA.copy(selfContactAxis).applyQuaternion(shapeA.localQuaternion)
      .applyQuaternion(bodyA.quaternion).normalize();
    selfContactAxisB.copy(selfContactAxis).applyQuaternion(shapeB.localQuaternion)
      .applyQuaternion(bodyB.quaternion).normalize();
    const halfA = shapeA.kind === 'sphyl' ? shapeA.halfLength : 0;
    const halfB = shapeB.kind === 'sphyl' ? shapeB.halfLength : 0;
    p1.copy(centerA).addScaledVector(selfContactAxisA, -halfA);
    q1.copy(centerA).addScaledVector(selfContactAxisA, halfA);
    p2.copy(centerB).addScaledVector(selfContactAxisB, -halfB);
    q2.copy(centerB).addScaledVector(selfContactAxisB, halfB);
    closestPointsBetweenSegments(p1, q1, p2, q2, closestA, closestB);
    const sum = shapeA.radius + shapeB.radius;
    const normal = selfContactScratch[10].copy(closestB).sub(closestA);
    const distance = normal.length();
    if (distance >= sum) return 0;
    if (distance > EPSILON) normal.multiplyScalar(1 / distance);
    else {
      normal.copy(centerB).sub(centerA);
      if (normal.lengthSq() <= EPSILON) normal.set(1, 0, 0);
      else normal.normalize();
    }
    contact.normal.copy(normal);
    contact.point.copy(closestA).addScaledVector(normal, shapeA.radius - (sum - distance) * 0.5);
    return sum - distance;
  }

  solveSelfContactVelocity(contact) {
    const scratch = this.selfVelocityScratch;
    const { bodyA: a, bodyB: b } = contact;
    if ((!a.fixed && a.sleeping) || (!b.fixed && b.sleeping)) return;
    if (!(this.selfContactGeometry(contact) > 0)) return;
    const normalImpulse = this.solvePairNormalImpulse(a, b, contact.point, contact.normal,
      this.restitution, impulse => { contact.normalImpulse += impulse; }, scratch);
    if (!(normalImpulse > 0)) return;
    this.solvePairFrictionImpulse(a, b, contact.point, contact.normal,
      this.friction * contact.normalImpulse, scratch);
  }

  solvePairNormalImpulse(a, b, point, axis, restitution, accumulate = null, scratch = null) {
    const [leverA, leverB, velocityA, velocityB, torqueA, torqueB, , normal] = scratch;
    const impulseAxis = axis;
    const activeA = !a.fixed && !a.sleeping, activeB = !b.fixed && !b.sleeping;
    if (!activeA && !activeB) return 0;
    leverA.copy(point).sub(a.position);
    leverB.copy(point).sub(b.position);
    a.velocityAt(point, velocityA);
    b.velocityAt(point, velocityB);
    const approach = velocityA.sub(velocityB).dot(impulseAxis);
    if (!(approach > 0)) return 0;
    let weight = 0;
    if (activeA) {
      normal.copy(leverA).cross(impulseAxis);
      torqueA.copy(normal).applyMatrix3(a.inverseInertiaWorld);
      weight += a.inverseMass + torqueA.dot(normal);
    }
    if (activeB) {
      normal.copy(leverB).cross(impulseAxis);
      torqueB.copy(normal).applyMatrix3(b.inverseInertiaWorld);
      weight += b.inverseMass + torqueB.dot(normal);
    }
    if (!(weight > EPSILON)) return 0;
    const bounce = approach > RESTITUTION_THRESHOLD ? restitution * approach : 0;
    const impulse = (approach + bounce) / weight;
    if (activeA) {
      a.velocity.addScaledVector(impulseAxis, -impulse * a.inverseMass);
      a.angularVelocity.addScaledVector(torqueA, -impulse);
    }
    if (activeB) {
      b.velocity.addScaledVector(impulseAxis, impulse * b.inverseMass);
      b.angularVelocity.addScaledVector(torqueB, impulse);
    }
    accumulate?.(impulse);
    return impulse;
  }

  solvePairFrictionImpulse(a, b, point, axis, maxFriction, scratch = null) {
    const [leverA, leverB, velocityA, velocityB, torqueA, torqueB, tangent, normal] = scratch;
    const frictionAxis = axis;
    const activeA = !a.fixed && !a.sleeping, activeB = !b.fixed && !b.sleeping;
    if (!activeA && !activeB) return;
    leverA.copy(point).sub(a.position);
    leverB.copy(point).sub(b.position);
    a.velocityAt(point, velocityA);
    b.velocityAt(point, velocityB);
    tangent.copy(velocityA).sub(velocityB);
    tangent.addScaledVector(frictionAxis, -tangent.dot(frictionAxis));
    const speed = tangent.length();
    if (speed < 1e-6) return;
    tangent.divideScalar(speed);
    let weight = 0;
    if (activeA) {
      normal.copy(leverA).cross(tangent);
      torqueA.copy(normal).applyMatrix3(a.inverseInertiaWorld);
      weight += a.inverseMass + torqueA.dot(normal);
    }
    if (activeB) {
      normal.copy(leverB).cross(tangent);
      torqueB.copy(normal).applyMatrix3(b.inverseInertiaWorld);
      weight += b.inverseMass + torqueB.dot(normal);
    }
    if (!(weight > EPSILON)) return;
    const impulse = Math.min(speed / weight, maxFriction);
    if (activeA) {
      a.velocity.addScaledVector(tangent, -impulse * a.inverseMass);
      a.angularVelocity.addScaledVector(torqueA, -impulse);
    }
    if (activeB) {
      b.velocity.addScaledVector(tangent, impulse * b.inverseMass);
      b.angularVelocity.addScaledVector(torqueB, impulse);
    }
  }

  solveSelfContacts() {
    const offsetA = selfContactScratch[8], offsetB = selfContactScratch[9], correctionScratch = selfContactScratch[10];
    for (const contact of this.selfContacts) {
      const { bodyA: a, bodyB: b } = contact;
      if ((!a.fixed && a.sleeping) || (!b.fixed && b.sleeping)) continue;
      const depth = this.selfContactGeometry(contact);
      if (!(depth > 0)) continue;
      const overlap = depth - CONTACT_SLOP;
      if (!(overlap > 0)) continue;
      const correction = Math.min(overlap * CONTACT_BIAS, MAX_PENETRATION_CORRECTION);
      const weightA = a.fixed || a.sleeping ? 0 : a.inverseMass;
      const weightB = b.fixed || b.sleeping ? 0 : b.inverseMass;
      const total = weightA + weightB;
      if (!(total > EPSILON)) continue;
      offsetA.copy(contact.normal).multiplyScalar(-correction * weightA / total);
      correctionScratch.copy(contact.normal).multiplyScalar(correction * weightB / total);
      a.position.add(offsetA);
      b.position.add(correctionScratch);
    }
  }

  contactSlot(index) {
    if (!this.contactPool[index]) {
      this.contactPool[index] = {
        body: null, shape: 0, sample: 0,
        normal: new THREE.Vector3(), point: new THREE.Vector3(), depth: 0,
        buildSample: new THREE.Vector3(), buildDepth: 0, normalImpulse: 0,
      };
    }
    return this.contactPool[index];
  }

  /** Non-penetration: push each sample out of the surface it is behind. */
  solveContacts() {
    const [point, offset] = contactScratch;
    for (const contact of this.contacts) {
      const body = contact.body;
      if (body.fixed || body.sleeping) continue;
      body.worldSample(contact.shape, contact.sample, point);
      // Depth measured along the normal is invariant for a planar surface, so
      // the captured depth only has to be corrected by how far the sample has
      // already travelled along the normal since the contact was built.
      const depth = contact.buildDepth - contact.normal.dot(offset.copy(point).sub(contact.buildSample));
      if (depth > body.contactPenetration) body.contactPenetration = depth;
      if (!(depth > 0)) continue;
      body.applyCorrection(point, contact.normal, depth);
    }
  }

  /**
   * Velocity-level contact solve: drive the normal velocity of the contact
   * point to the Baumgarte target (plus restitution above the authored
   * threshold) and apply Coulomb friction with the authored coefficient against
   * the normal impulse actually applied.
   */
  solveContactVelocity(h) {
    const [point, lever, pointVelocity, tangent, torque, angular, frictionAngular] =
      contactVelocityScratch;
    for (const contact of this.contacts) {
      const body = contact.body;
      if (body.fixed || body.sleeping) continue;
      const normal = contact.normal;
      body.worldSample(contact.shape, contact.sample, point);
      lever.copy(point).sub(body.position);
      pointVelocity.copy(body.angularVelocity).cross(lever).add(body.velocity);
      const normalSpeed = pointVelocity.dot(normal);
      // The velocity solve only removes approach velocity (and adds the
      // authored bounce above the restitution threshold); penetration is
      // recovered entirely by the position pass, which cannot inject energy.
      const bias = normalSpeed < -RESTITUTION_THRESHOLD ? -this.restitution * normalSpeed : 0;
      const target = bias;
      const deltaNormalSpeed = target - normalSpeed;
      if (!(deltaNormalSpeed > 0)) continue;
      torque.copy(lever).cross(normal);
      angular.copy(torque).applyMatrix3(body.inverseInertiaWorld);
      const weight = body.inverseMass + angular.dot(torque);
      if (!(weight > EPSILON)) continue;
      const impulse = deltaNormalSpeed / weight;
      contact.normalImpulse += impulse;
      body.velocity.addScaledVector(normal, impulse * body.inverseMass);
      body.angularVelocity.addScaledVector(angular, impulse);
      // Coulomb friction on whatever tangential velocity is left, with the
      // authored goat physical material's friction coefficient.
      tangent.copy(body.angularVelocity).cross(lever).add(body.velocity);
      tangent.addScaledVector(normal, -tangent.dot(normal));
      const tangentSpeed = tangent.length();
      if (tangentSpeed < 1e-6) continue;
      const direction = tangent.divideScalar(tangentSpeed);
      // `torque` is free again now that the normal impulse has been applied.
      torque.copy(lever).cross(direction);
      frictionAngular.copy(torque).applyMatrix3(body.inverseInertiaWorld);
      const frictionWeight = body.inverseMass + frictionAngular.dot(torque);
      if (!(frictionWeight > EPSILON)) continue;
      const slide = Math.min(tangentSpeed / frictionWeight, this.friction * contact.normalImpulse);
      body.velocity.addScaledVector(direction, -slide * body.inverseMass);
      body.angularVelocity.addScaledVector(frictionAngular, -slide);
    }
  }

  /**
   * Velocity half of a ball constraint: remove the relative velocity of the
   * two joint anchors along each world axis, so the constraint holds without
   * ever reading a position back into the velocity state. Solving the three
   * axes independently is exact for a ball joint and needs no direction, which
   * matters because the direction between two coincident anchors is undefined.
   */
  solveJointVelocity(joint) {
    const a = joint.bodyA, b = joint.bodyB;
    const activeA = !a.fixed && !a.sleeping;
    const activeB = !b.fixed && !b.sleeping;
    if (!activeA && !activeB) return;
    if (a.sleeping && !b.fixed && !b.sleeping) a.wake();
    if (b.sleeping && !a.fixed && !a.sleeping) b.wake();
    const [pointA, pointB, leverA, leverB, crossA, crossB, torqueA, torqueB, velocityA, velocityB] =
      jointVelocityScratch;
    a.worldPoint(joint.anchorA, pointA);
    b.worldPoint(joint.anchorB, pointB);
    leverA.copy(pointA).sub(a.position);
    leverB.copy(pointB).sub(b.position);
    for (let axisIndex = 0; axisIndex < 3; axisIndex++) {
      const axis = unitAxes[axisIndex];
      // The anchor velocities change with every axis solved, so they are
      // refreshed rather than cached across the loop.
      a.velocityAt(pointA, velocityA);
      b.velocityAt(pointB, velocityB);
      const separationSpeed = velocityB.dot(axis) - velocityA.dot(axis);
      if (separationSpeed === 0) continue;
      let weight = 0;
      if (activeA) {
        crossA.copy(leverA).cross(axis);
        torqueA.copy(crossA).applyMatrix3(a.inverseInertiaWorld);
        weight += a.inverseMass + torqueA.dot(crossA);
      }
      if (activeB) {
        crossB.copy(leverB).cross(axis);
        torqueB.copy(crossB).applyMatrix3(b.inverseInertiaWorld);
        weight += b.inverseMass + torqueB.dot(crossB);
      }
      if (!(weight > EPSILON)) continue;
      const impulse = -separationSpeed / weight;
      if (activeA) {
        a.velocity.addScaledVector(axis, -impulse * a.inverseMass);
        a.angularVelocity.addScaledVector(torqueA, -impulse);
      }
      if (activeB) {
        b.velocity.addScaledVector(axis, impulse * b.inverseMass);
        b.angularVelocity.addScaledVector(torqueB, impulse);
      }
    }
  }

  /**
   * Position half of a ball constraint: close whatever drift the velocity solve
   * left behind, by **translation only**.
   *
   * Both alternatives were tried on the goat and both failed. Closing the error
   * along the single current `pB - pA` direction leaves the perpendicular error
   * unresolved, and the leftover `I^-1 (r x n) lambda` rotation turns that
   * error into free spin. Closing it along all three axes and rotating with it
   * is correct on paper but diverges here: the goat's levers are long relative
   * to its limbs (an anchor half a unit off centre already asks for six degrees
   * of reorientation), so the rotation clamp below binds on every iteration,
   * the projection can then never close the error, and the body spins by the
   * full clamp amount every iteration until the joint passes 180 degrees.
   *
   * Translating only is the drift corrector's job and nothing more: the anchor
   * is rigidly attached to the body, so a pure translation of each body along
   * the error always closes it, and it cannot add spin. All of the angular
   * response comes from the velocity half of the ball constraint (an angular
   * impulse pair, which cannot add energy) and from the joint limits.
   */
  solveJointPosition(joint) {
    const a = joint.bodyA, b = joint.bodyB;
    const activeA = !a.fixed && !a.sleeping;
    const activeB = !b.fixed && !b.sleeping;
    if (!activeA && !activeB) return;
    const [pointA, pointB, offset] = jointScratch;
    const weight = (activeA ? a.inverseMass : 0) + (activeB ? b.inverseMass : 0);
    if (!(weight > EPSILON)) return;
    a.worldPoint(joint.anchorA, pointA);
    b.worldPoint(joint.anchorB, pointB);
    offset.copy(pointB).sub(pointA);
    const distance = offset.length();
    if (distance > 1e-7) {
      const correction = Math.min(distance, MAX_JOINT_CORRECTION) / weight;
      offset.divideScalar(distance);
      if (activeA) a.position.addScaledVector(offset, correction * a.inverseMass);
      if (activeB) b.position.addScaledVector(offset, -correction * b.inverseMass);
    }
  }

  /**
   * The authored swing/twist violation of `joint`, evaluated in the convention
   * `UnPhysConstraint.cpp` uses when it builds the PhysX D6 joint:
   *
   *   * the joint frame's **X** (`primary`) is the twist axis and the twist is
   *     clamped symmetrically to `+/-TwistLimitAngle`;
   *   * the frame's Y (`secondary`) and Z (`primary x secondary`) carry the two
   *     swing limits. UE3 swaps them before handing them to PhysX ("Novodex
   *     swing directions are different from Unreal's"), so `Swing1LimitAngle`
   *     is the Z limit and `Swing2LimitAngle` the Y limit. The two are combined
   *     into the authored ellipse `(sY/aY)^2 + (sZ/aZ)^2 = 1`, so a swing about
   *     either axis alone reaches that axis' own authored angle exactly.
   *     (PhysX 2.8's own swing envelope is a cone/box; the ellipse is the
   *     documented middle ground between them.)
   *
   * The deviation is measured in **body B's** joint frame, which is where UE3
   * keeps its limits - PhysX keeps them in body A's frame, which is why the
   * source swaps the bodies and the two swing angles.
   *
   * Returns the violation magnitude in radians and leaves the world-space unit
   * axis that *reduces* it in `limitWorldAxis`. Returns 0 when the joint is
   * inside its envelope, and also for a swing at almost exactly 180 degrees,
   * where the swing axis is not unique and any rotation would be arbitrary.
   */
  limitViolation(joint) {
    const a = joint.bodyA, b = joint.bodyB;
    const frameARotation = limitScratchQuatA.copy(a.quaternion).multiply(joint.frameA);
    const frameBRotation = limitScratchQuatB.copy(b.quaternion).multiply(joint.frameB);
    // Body A's joint frame as seen from body B's frame: identity at the rest pose.
    const relative = limitScratchQuatC.copy(frameBRotation).invert().multiply(frameARotation);
    // Body A's twist axis in body B's frame. The swing is the shortest rotation
    // carrying the frame's X onto it, so its axis lies in the frame's Y/Z plane.
    const x = limitScratch[0].copy(axisX).applyQuaternion(relative);
    const swingAngle = Math.acos(Math.min(1, Math.max(-1, x.x)));
    let swingAxis = null;
    if (swingAngle > 1e-4) {
      const y = x.y, z = x.z;
      swingAxis = x.set(0, -z, y);
      if (swingAxis.lengthSq() < 1e-12) swingAxis = null;
      else swingAxis.normalize();
    }
    // A full 180 degree swing has no unique axis: leave it to the ball
    // constraint for this substep rather than picking an arbitrary one.
    if (swingAxis === null && swingAngle > 1e-4) return 0;
    const correction = limitScratch[1].set(0, 0, 0);
    if (swingAxis) {
      const limitY = Math.max(joint.swingY, 1e-4);
      const limitZ = Math.max(joint.swingZ, 1e-4);
      // Rotation vector of the swing restricted to the frame's Y/Z plane,
      // clamped onto the authored ellipse.
      const sY = swingAngle * swingAxis.y;
      const sZ = swingAngle * swingAxis.z;
      const ratio = Math.hypot(sY / limitY, sZ / limitZ);
      if (ratio > 1) correction.addScaledVector(swingAxis, swingAngle * (1 - 1 / ratio));
    }
    // Twist: the residual rotation about the frame's X axis once the swing is
    // removed, clamped symmetrically to the authored TwistLimitAngle.
    if (relative.w !== 0 || relative.x !== 0) {
      const twistRotation = twistScratchQuat.copy(relative);
      if (swingAxis) {
        limitScratchQuatD.setFromAxisAngle(swingAxis, swingAngle);
        twistRotation.premultiply(limitScratchQuatD.invert());
      }
      let twist = 2 * Math.atan2(twistRotation.x, Math.abs(twistRotation.w)) *
        (twistRotation.w < 0 ? -1 : 1);
      if (twist > Math.PI) twist -= 2 * Math.PI;
      if (twist < -Math.PI) twist += 2 * Math.PI;
      if (Math.abs(twist) > joint.twist) {
        // Same convention as the swing above: `correction` is the *excess*,
        // pointing along the deviation, and the application below rotates it
        // away. The sign here used to be inverted, which drove every joint with
        // any twist error further out of its envelope until it saturated at a
        // 180 degree relative rotation - where the swing/twist split degenerates
        // and there is no unique axis left to correct about.
        correction.x += twist - Math.sign(twist) * joint.twist;
      }
    }
    const magnitude = correction.length();
    if (!(magnitude > 1e-7)) return 0;
    limitWorldAxis.copy(correction).divideScalar(magnitude).applyQuaternion(frameBRotation);
    return magnitude;
  }

  /**
   * The joint limit, solved entirely at the velocity level.
   *
   * `limitViolation` returns `limitWorldAxis`, the world axis that *reduces*
   * the violation, and the angle still to unwind. The constraint is one-sided
   * about that axis and carries a Baumgarte bias: the relative angular speed
   * about it is driven to `+bias`, where `bias = min(violation, MAX_LIMIT_BIAS)/h`.
   * While the joint sits inside its envelope there is no violation, the bias is
   * zero and the constraint is inactive - so it cannot act as a trampoline the
   * way a biased *contact* does (a resting body always overlaps by the slop,
   * a joint at rest never violates). When the joint is out, the bias winds it
   * back in at a bounded rate.
   *
   * This is the whole limit: there is deliberately no positional limit pass.
   * Box2D's revolute limit is written the same way (a bias, clamped by the
   * accumulated impulse) and for the same reason. A positional limit rotates a
   * body about its joint pivot with nothing behind it in the velocity state, so
   * the orientation diverges from the motion that produced it; with 26 joints
   * swept per iteration the rig accumulated tens of degrees of phantom rotation
   * per substep, the joint angles saturated near 180 degrees (exactly where
   * the swing/twist split degenerates) and the ragdoll tumbled forever. With
   * the bias in the velocity pass the same envelope is enforced, but every
   * reorientation is an angular impulse pair with a matching angular velocity,
   * so it dissipates and the pose settles.
   */
  solveJointLimitsVelocity(joint, h) {
    const a = joint.bodyA, b = joint.bodyB;
    const activeA = !a.fixed && !a.sleeping;
    const activeB = !b.fixed && !b.sleeping;
    if (!activeA && !activeB) return;
    const magnitude = this.limitViolation(joint);
    if (!(magnitude > 1e-6)) return;
    let weight = 0;
    if (activeA) weight += a.angularEffectiveInertia(limitWorldAxis);
    if (activeB) weight += b.angularEffectiveInertia(limitWorldAxis);
    if (!(weight > EPSILON)) return;
    const relativeSpeed = limitScratch[3].copy(a.angularVelocity).sub(b.angularVelocity)
      .dot(limitWorldAxis);
    // Purely dissipative hard stop: limitWorldAxis points along increasing
    // violation (excess), so relativeSpeed > 0 means body A is spinning further
    // PAST the authored swing/twist limit relative to B and must be stopped;
    // relativeSpeed <= 0 means the joint is already returning inside its envelope.
    if (!(relativeSpeed > 0)) return;
    const lambda = relativeSpeed / weight;
    if (activeA) {
      a.angularVelocity.addScaledVector(limitScratch[4].copy(limitWorldAxis)
        .applyMatrix3(a.inverseInertiaWorld), -lambda);
    }
    if (activeB) {
      b.angularVelocity.addScaledVector(limitScratch[5].copy(limitWorldAxis)
        .applyMatrix3(b.inverseInertiaWorld), lambda);
    }
  }

  /**
   * Position half of a joint limit: rotate the offending body about the **joint
   * pivot** (re-anchoring after the rotation, so the ball constraint is not
   * disturbed) by a fraction of the remaining violation.
   *
   * This pass is deliberately driven *once per substep*, not inside the
   * position-iteration loop. The rotation it applies is not backed by an
   * angular velocity - it exists to re-seat a limb that a hard stop could not
   * prevent from drifting - and running it four times per substep against a
   * chain whose lightest link has `m / I ~ 5` reoriented the rig faster than
   * the velocity solver could justify, so the two halves of the solve fought
   * each other every iteration and the joints saturated near 180 degrees.
   * Once per substep, bounded by both the violation and an absolute ceiling,
   * it is a slow trim: at the simulation's 480 substeps a second even the
   * ceiling is 4.8 rad/s of unwind.
   */
  solveJointLimitsPosition(joint) {
    const a = joint.bodyA, b = joint.bodyB;
    const activeA = !a.fixed && !a.sleeping;
    const activeB = !b.fixed && !b.sleeping;
    if (!activeA && !activeB) return;
    const magnitude = this.limitViolation(joint);
    if (!(magnitude > 1e-6)) return;
    let weight = 0;
    if (activeA) weight += a.angularEffectiveInertia(limitWorldAxis);
    if (activeB) weight += b.angularEffectiveInertia(limitWorldAxis);
    if (!(weight > EPSILON)) return;
    const lambda = magnitude / weight;
    const maxAngle = Math.min(MAX_LIMIT_ROTATION, magnitude);
    const [before, after, delta] = [limitScratch[4], limitScratch[5], limitScratch[6]];
    if (activeA) {
      a.worldPoint(joint.anchorA, before);
      integrateRotationClamped(a.quaternion,
        delta.copy(limitWorldAxis).multiplyScalar(-lambda).applyMatrix3(a.inverseInertiaWorld),
        maxAngle);
      a.worldPoint(joint.anchorA, after);
      a.position.add(before).sub(after);
    }
    if (activeB) {
      b.worldPoint(joint.anchorB, before);
      integrateRotationClamped(b.quaternion,
        delta.copy(limitWorldAxis).multiplyScalar(lambda).applyMatrix3(b.inverseInertiaWorld),
        maxAngle);
      b.worldPoint(joint.anchorB, after);
      b.position.add(before).sub(after);
    }
  }

  /**
   * Per-island sleep with hysteresis.
   *
   * Each body advances toward sleep while its mass-normalized kinetic energy is
   * under UE3's authored `SF_Normal` threshold. A four-times hysteresis band
   * prevents one light tongue body at the numerical chatter floor from resetting
   * the whole island for a single substep.
   *
   * The ragdoll is a single jointed island, so it sleeps and wakes as a unit:
   * `solveJointVelocity` wakes a sleeping body the moment a partner moves, so
   * per-body sleep would only ever wake the whole island anyway, one substep
   * later and with the neighbours' state half integrated.
   */
  updateSleep() {
    let allResting = true;
    for (const body of this.bodies) {
      if (body.fixed || body.sleeping) continue;
      // NxBodyDesc::sleepEnergyThreshold is mass-normalized. Using the body's
      // SI kinetic energy here is important for this asset: its 11 g tongue
      // bodies may chatter faster than the torso while still carrying less
      // than the authored 0.5 J/kg budget.
      const normalizedEnergy = body.kineticEnergy() / body.mass;
      const tolerance = this.sleepEnergyThreshold;
      // A body still buried in the level is not resting, it is stuck, and
      // freezing it there is what left limbs inside props. Clearing the counter
      // while that is true keeps the position pass working on the limb, and it
      // starts counting down to sleep as soon as it is out; see
      // `SLEEP_PENETRATION_SLOP`.
      const buried = body.contactPenetration > CONTACT_SLOP + SLEEP_PENETRATION_SLOP;
      if (buried) body.restSteps = 0;
      else if (normalizedEnergy < tolerance) body.restSteps++;
      else if (normalizedEnergy > 4 * tolerance) body.restSteps = 0;
      if (body.restSteps < this.sleepSteps) allResting = false;
    }
    if (!allResting) return;
    for (const body of this.bodies) {
      if (body.fixed) continue;
      body.sleeping = true;
      body.velocity.set(0, 0, 0);
      body.angularVelocity.set(0, 0, 0);
    }
  }
}

const ueToThree = p => new THREE.Vector3(p[0], p[2], -p[1]);
const threeToUe = v => [v.x, -v.z, v.y];
const KILL_Z = -50000;
// Goat ragdoll: GGGoat rules driving a deterministic rigid-body simulation of
// the cooked 27-body / 26-joint goat PhysicsAsset.
//
// Responsibilities:
//   * build bodies, shapes and joints from goat_ragdoll.json;
//   * bind bodies to the live rig so entering starts from the current pose and
//     every step writes back into the animation skeleton via setMount;
//   * apply authored entry/exit rules (StandUp gates, yaw handoff, PhysicsWeight
//     blend back to animation) and ragdoll controls (jump, water boost).
//
// Level contacts come from WorldCollision.sphereContacts in unmirrored app
// world space; only the final bone write-back crosses back.




/** Ragdoll lifecycle, mirroring `GGGoat.mIsRagdoll`/`mTerminatingRagdoll`. */
const RAGDOLL_STATE = { OFF: 'off', ACTIVE: 'active', TERMINATING: 'terminating' };

const ONE = new THREE.Vector3(1, 1, 1);

/** The controller's own fixed clock, for the water-only force impulse. */
const WATER_BOOST_DEFAULT_STEP = 1 / 120;

/**
 * `GGGoat.CollectAirInfo`'s downward trace, in the units the source writes it
 * in: the share of the pawn's collision radius the trace box uses, how far the
 * trace starts above the pawn, the march granularity, and where the march gives
 * up. The source sweeps 100000 units in one `Trace`; this march only has to be
 * exact around `mIsInAirThreshold` (50), so it stops at a distance that is
 * already unambiguously "in the air".
 */
const GROUND_TRACE_EXTENT = 0.75;
const GROUND_TRACE_OFFSET = 10;
const GROUND_TRACE_STEP = 6;
const GROUND_TRACE_LIMIT = 300;

/** UE3 bone-local position/vector -> collision space (a pure rotation). */
function boneLocalToThree(vector) {
  return new THREE.Vector3(vector[0], vector[2], -vector[1]);
}

/**
 * Renderer world -> collision space. The whole level lives inside `sceneRoot`,
 * whose `scale.x = -1` mirrors it, so a bone's renderer matrix is `M = S * U`
 * with `S = diag(-1, 1, 1)` and `U` its unmirrored (collision-space) transform.
 * Recovering `U` means left-multiplying by `S`, i.e. negating the matrix's first
 * **row** — `elements` is column-major, so that is `e[0]`, `e[4]`, `e[8]` and
 * the translation `e[12]`. Negating the first *column* instead would return the
 * conjugated `S * U * S`, which is only equal to `U` for points on the mirror
 * plane: it keeps a positive determinant (so `decompose()` still yields a
 * quaternion) but hands the solver a reflection of every bone frame. The two
 * agree on the translation, which is why only the rotations were corrupted.
 *
 * Bone-local matrices are unaffected by the mirror (it is an outer transform),
 * which is what lets the write-back reuse the same locals.
 */
function rendererToCollision(matrix) {
  const e = matrix.elements;
  e[0] = -e[0]; e[4] = -e[4]; e[8] = -e[8]; e[12] = -e[12];
  return matrix;
}

/** Rotation of a cooked element's `FMatrix` rows, in collision space. */
function elementQuaternion(axes) {
  const x = boneLocalToThree(axes[0]).normalize();
  const y = boneLocalToThree(axes[1]).normalize();
  const z = boneLocalToThree(axes[2]).normalize();
  const basis = new THREE.Matrix4().makeBasis(x, y, z);
  return new THREE.Quaternion().setFromRotationMatrix(basis);
}

/** Rotation of a cooked constraint frame (`primary` = X, `secondary` = Y). */
function frameQuaternion(frame) {
  const x = boneLocalToThree(frame.primary).normalize();
  const y = boneLocalToThree(frame.secondary).normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  // The cooked basis is orthonormal to float noise; re-derive Y so the matrix
  // stays a pure rotation and `setFromRotationMatrix` cannot skew.
  const yOrtho = new THREE.Vector3().crossVectors(z, x).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(x, yOrtho, z));
}

/** `FVector::operator|` on plain arrays, as the cooked rules use it. */
function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** `UE3 NoZDot(A, B)` (`UnMath.h`): the XY dot, with neither side re-normalised. */
function noZDot(a, b) {
  return a[0] * b[0] + a[1] * b[1];
}

/** `VSizeSq` in UE3 axes. */
function sizeSq(v) {
  return v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
}

/**
 * `GGGoat.ShouldRagdollOnWorldImpact( maxSpeed )`:
 *
 *   mCanRagdollByVelocityOrImpact && VSizeSq(Velocity) > maxSpeed * maxSpeed
 *
 * `velocity` is the pawn's velocity *at* the contact, i.e. the vector carried
 * into the move and not the one left over after the collision response - a
 * vertical fall that has just landed would otherwise read zero. The comparison
 * is on the whole 3D speed, so a fast horizontal landing answers the same as a
 * fast vertical one.
 */
function shouldRagdollOnWorldImpact(rules, velocity, maxSpeed) {
  if (rules?.canRagdollByVelocityOrImpact !== true) return false;
  return sizeSq(velocity) > maxSpeed * maxSpeed;
}

/**
 * `GGGoat.CanLandWithCurrentRotation( floorNormal )` - may the goat land still
 * animated? Two tests, in the source's order:
 *
 *   1. `upDot = vecZ dot floorNormal`; below `mAllowedGroundImpactUpDot` the
 *      landing is refused, but *only* while `Rotation.Pitch != 0`. A pawn that
 *      is not pitched has its `vecZ` on the world up axis, so a pitched pawn is
 *      what this clause is about; the shipped goat only pitches in the manual
 *      and flying modes.
 *   2. `fwdDot = NoZDot(Normal(vecX), camFwd)`; landing more than 60 degrees away
 *      from the camera while still carrying more than 700 units/s of horizontal
 *      speed is refused, so sliding backwards into the ground ragdolls.
 *
 * `axes` is `{ x, z }` from `APawn::GetAxes`, `pitch`
 * is `Rotation.Pitch` in radians, `viewForward` is `vector(PlayerCamera.Rotation)`
 * and `velocity`/`pitch` come from the impact event the pawn emits.
 */
function canLandWithCurrentRotation(floorNormal, impact, allowedGroundImpactUpDot = 0.95) {
  const up = impact.axes?.z ?? [0, 0, 1];
  const upDot = dot(up, floorNormal);
  if (upDot < allowedGroundImpactUpDot && impact.pitch !== 0) return false;
  const forward = impact.axes?.x;
  const view = impact.viewForward;
  if (forward && view && impact.horizontalSpeed > 700) {
    const length = Math.hypot(forward[0], forward[1]);
    if (length > 1e-6) return noZDot([forward[0] / length, forward[1] / length, 0], view) >= 0.5;
  }
  return true;
}

/**
 * `GGGoat.Landed`, as the source orders it:
 *
 *   if( !CanLandWithCurrentRotation( hitNormal ) ) SetRagdoll( true );
 *   if( !mIsRagdoll && mIsRagdollAllowed && ShouldRagdollOnWorldImpact( mRagdollLandSpeed ) )
 *   {
 *     if( mTriedPerfectLanding && CompletedPerfectLanding() ) mCompletedPerfectLanding = true;
 *     else SetRagdoll( true );
 *   }
 *
 * `ragdollAllowed` is `mIsRagdollAllowed`: true from `Default__GGPawn`, set false
 * for 0.1 s by `TerminateRagdoll`'s `AllowRagdoll` timer and by `Respawn`, and
 * re-armed by `PostBounce`. The renderer reads it back off the ragdoll
 * controller's own cooldown, so the timer has one owner.
 *
 * Returns the verdict plus the rule that produced it so callers can inspect
 * which branch fired.
 */
function shouldRagdollOnLanding(rules, impact, { ragdollAllowed = true } = {}) {
  if (!canLandWithCurrentRotation(impact.normal, impact, rules.allowedGroundImpactUpDot)) {
    return { ragdoll: true, reason: 'orientation' };
  }
  if (!ragdollAllowed) return { ragdoll: false, reason: 'not-allowed' };
  if (!shouldRagdollOnWorldImpact(rules, impact.velocity, rules.ragdollLandSpeed)) {
    return { ragdoll: false, reason: 'speed' };
  }
  const perfect = impact.perfectLandingAttempt &&
    impact.secondsSinceJumpAttempt < rules.perfectLandingJumpTime;
  return perfect ? { ragdoll: false, reason: 'perfect-landing' } : { ragdoll: true, reason: 'speed' };
}

/**
 * `GGGoat.HitWall`, whose three branches are mutually exclusive exactly as the
 * source's `if / else if / else if` chain is:
 *
 *   if( CanCauseGoatToTrip( Wall ) )                     -> at mRagdollCollisionSpeed
 *   else if( IsVulnerable() )                            -> always
 *   else if( Physics == PHYS_Flying )                    -> walkable hit at
 *                                                           mRagdollLandSpeed,
 *                                                           otherwise the
 *                                                           mRagdollCollisionDotWhenFlying
 *                                                           facing test
 *
 * Two of the three inputs stay unmodelled in this port: `IsVulnerable` needs the
 * damage/crown states and the pawn has no `PHYS_Flying`. The trip flag is
 * resolved from the cooked level: the renderer passes `tripsGoat` for a contact
 * with a placed, trip-enabled, above-`KillZ` actor. A wall that is not a trip
 * actor still answers `{ragdoll:false, reason:'no-trip-input'}`, and the wall
 * event is measured and carried either way.
 */
function shouldRagdollOnWall(rules, impact, options = {}) {
  const trips = options.tripsGoat === true;
  const vulnerable = options.vulnerable === true;
  const flying = options.physicsFlying === true;
  if (trips) {
    return {
      ragdoll: shouldRagdollOnWorldImpact(rules, impact.velocity, rules.ragdollCollisionSpeed),
      reason: 'trip-actor',
    };
  }
  if (vulnerable) return { ragdoll: true, reason: 'vulnerable' };
  if (flying) {
    if (impact.normal[2] > rules.walkableFloorZ) {
      return {
        ragdoll: shouldRagdollOnWorldImpact(rules, impact.velocity, rules.ragdollLandSpeed),
        reason: 'flying-ground',
      };
    }
    const speed = Math.sqrt(sizeSq(impact.velocity));
    const facing = speed > 0 ? dot([impact.velocity[0] / speed, impact.velocity[1] / speed,
      impact.velocity[2] / speed], impact.normal) : 0;
    return { ragdoll: facing < rules.ragdollCollisionDotWhenFlying, reason: 'flying-facing' };
  }
  return { ragdoll: false, reason: 'no-trip-input' };
}

/**
 * Build the ragdoll from the cooked asset data and the current rig pose.
 *
 * `skeleton.bones` is the live bone array (each entry a `THREE.Bone` whose
 * `matrixWorld` is current). `collision` is the renderer's `WorldCollision`.
 */
function createRagdollController({ data, skeleton, collision, options = {} }) {
  if (!data || data.format !== 'goatpad/goat-ragdoll/1') {
    throw new Error(`Unsupported goat ragdoll artifact ${data?.format}`);
  }
  const bones = skeleton?.bones;
  if (!Array.isArray(bones) || bones.length === 0) throw new Error('The ragdoll needs the rig bone hierarchy');
  const rules = data.rules;
  /** `GGGoat.mRagdollJumpZ` (650) and `GGGoat.mWaterAccelRate` (13). */
  const ragdollJumpZ = rules.ragdollJumpZ ?? 650;
  const resetBelowKillZ = options.resetBelowKillZ ?? true;
  const waterAccelRate = rules.waterAccelRate ?? 13;
  const boneIndexByName = new Map();
  bones.forEach((bone, index) => {
    if (!boneIndexByName.has(bone.name)) boneIndexByName.set(bone.name, index);
  });
  const parentIndex = bones.map(bone => bones.indexOf(bone.parent));
  // Parents before children, so a bone's world matrix is always available when
  // its children are written back.
  const hierarchyOrder = [];
  {
    const visited = new Set();
    const visit = index => {
      if (visited.has(index)) return;
      visited.add(index);
      const parent = parentIndex[index];
      if (parent >= 0 && parent !== index) visit(parent);
      hierarchyOrder.push(index);
    };
    bones.forEach((_, index) => visit(index));
  }

  const solver = new RagdollSolver({
    gravity: new THREE.Vector3(0, options.gravityY ?? -750, 0),
    substeps: options.substeps ?? 2,
    // the 26-joint chain is solved Gauss-Seidel, so each sweep carries
    // information roughly one link. position projection is a separate pass;
    // velocity iterations follow PhysX's authored solverIterationCount (8).
    velocityIterations: options.velocityIterations ?? options.iterations ?? (data.pawn.solverIterations ?? 8),
    positionIterations: options.positionIterations ?? options.iterations ?? 5,
    linearDamping: options.linearDamping ?? (data.pawn.linearDamping ?? 0.01),
    angularDamping: options.angularDamping ?? (data.pawn.angularDamping ?? 0),
    // `FindPhysMaterialIndex` selects `NX_CM_MULTIPLY`: the goat's authored 5
    // is multiplied by the contacted material. The browser collision query
    // represents BSP/deck contacts, which use DefaultPhysMaterial's 0.7, so
    // their exact pair is 3.5. Callers that identify another authored surface
    // can supply its coefficient through `surfaceFriction`.
    friction: (data.pawn.friction ?? 1) *
      (options.surfaceFriction ?? data.pawn.defaultSurfaceFriction ?? 0.7) *
      (options.frictionScale ?? 1),
    restitution: data.pawn.restitution ?? 0,
    sleepSteps: options.sleepSteps ?? 90,
  });
  const contactSink = solver.createSink(options.maxContactsPerSample ?? 8);

  // Scratch, never reallocated after construction.
  const boneWorld = bones.map(() => new THREE.Matrix4());
  const localMatrix = new THREE.Matrix4();
  const scratchPosition = new THREE.Vector3();
  const scratchQuaternion = new THREE.Quaternion();
  const scratchScale = new THREE.Vector3();
  const scratchVector = new THREE.Vector3();
  const anchorScratchA = new THREE.Vector3();
  const anchorScratchB = new THREE.Vector3();
  const groundTraceHalf = new THREE.Vector3();
  const groundTraceProbe = new THREE.Vector3();

  // The transform the bone hierarchy hangs from, in collision space: the
  // renderer's `mesh` world matrix with the `sceneRoot` mirror removed (i.e.
  // `goatRig.actor * assetTransform`). `writePose` writes *bone-local*
  // transforms, so the solved world matrices have to be expressed relative to
  // this mount. It stays identity for a bare CPU rig whose bone roots sit in
  // collision space directly. The renderer refreshes it every frame through
  // `setMount`, which keeps the rendered pose equal to the solved world pose
  // even while the follow camera keeps moving the actor.
  const mountMatrix = new THREE.Matrix4();
  const mountInverse = new THREE.Matrix4();

  // `FRB_ConstraintSetup::Pos1/Pos2` are stored in PhysX units: `UnPhysConstraint.cpp`
  // computes them in the editor as `U2PScale * (bone-local offset)` and feeds
  // `Pos * Scale` straight to PhysX's `localAnchor`. The extraction verified the
  // scale against the shipped rig for all 26 joints (`Pos2 * 50` reproduces the
  // vector from the parent bone's origin to the child's origin to within a
  // 0.0002 degree direction error), which is also what proves the pivot is the
  // bone1 origin `Pos1` names. Both anchors are constants of the asset, exactly
  // as PhysX receives them, so the rig is never consulted for the geometry.
  const positionScale = data.conventions?.constraintPositionScale ?? 50;

  /**
   * Authored rest offset of every bone inside its parent, in Three axes. The
   * renderer's rig is animating by the time a ragdoll starts, so its live
   * `bone.position` values are no longer the rest pose; the cooked-anchor proof
   * below is a statement about the asset, so it is taken from the cooked rig
   * (the renderer passes it as `options.restBonePositions`) and falls back to
   * the live locals for a bind-pose CPU rig.
   */
  const restPositions = (options.restBonePositions ?? bones.map(bone => bone.position))
    .map(value => (value.isVector3 ? value.clone() : new THREE.Vector3(value[0], value[1], value[2])));

  /**
   * `FRB_ConstraintSetup` stores the parent-side anchor in **PhysX units**
   * (`UnPhysConstraint.cpp` writes `U2PScale * bone-local offset`), so scaling
   * it back has to land on the child bone's own origin. The body's centre of
   * mass cancels out of the difference, so this is a pure property of the
   * cooked package: it is evaluated once, here, instead of per ragdoll entry.
   */
  function jointAnchorResidual(record) {
    const rest = restPositions[boneIndexByName.get(record.bone1)];
    if (!rest) return Infinity;
    return boneLocalToThree(record.frame2.position).multiplyScalar(positionScale).sub(rest).length();
  }
  let maxJointAnchorResidual = data.constraints.reduce((worst, record) =>
    Math.max(worst, jointAnchorResidual(record)), 0);
  if (!(maxJointAnchorResidual <= (options.anchorTolerance ?? 0.25))) {
    throw new Error(`goat ragdoll: the cooked constraint anchors sit up to ` +
      `${maxJointAnchorResidual.toFixed(4)} units from their bone origins`);
  }

  let state = RAGDOLL_STATE.OFF;
  let bodies = [];
  let bodyByBone = new Map();
  let joints = [];
  let physicsWeight = 0;
  let elapsed = 0;
  let ragdollCount = 0;
  let standUpRequested = false;
  let standUpLocation = null;
  let allowRagdollIn = 0;
  let handoffSnapshot = null;
  let msPerStep = 0;
  let groundDistance = null;
  let groundCheckedAt = -Infinity;
  const counters = { entries: 0, steps: 0, contacts: 0, standUps: 0, aborts: 0 };

  /**
   * Set the bone roots' parent transform (collision space). Callers pass the
   * mesh's world matrix through `rendererToCollision`; see `mountMatrix`.
   */
  function setMount(matrix) {
    mountMatrix.copy(matrix);
    mountInverse.copy(mountMatrix).invert();
  }
  if (options.mount instanceof THREE.Matrix4) setMount(options.mount);

  /** Current world matrices of every bone, in solver/world space.
   *  When options.mirroredX is false (unmirrored right-handed WebGL renderer),
   *  bone world matrices already have positive determinant and must NOT be
   *  reflected by rendererToCollision (which would flip det < 0, snap yaw by
   *  ~180-210 deg, and invert every joint frame). */
  const mirroredX = options.mirroredX !== false;
  function captureBoneWorld() {
    for (let index = 0; index < bones.length; index++) {
      boneWorld[index].copy(bones[index].matrixWorld);
      if (mirroredX) rendererToCollision(boneWorld[index]);
    }
  }

  /**
   * Cooked shapes (`SphereElems` / `SphylElems`) in the bone frame the rig uses.
   * Capsules are sampled by spheres spread along the authored segment, so a long
   * sphyl is never represented by its two end spheres alone.
   */
  function buildShapes(record) {
    return record.elements.map(element => makeShape({
      kind: element.type === 'sphyl' ? 'sphyl' : 'sphere',
      noRBCollision: element.noRBCollision === true,
      localPosition: boneLocalToThree(element.translation),
      localQuaternion: elementQuaternion(element.axes),
      radius: element.radius,
      halfLength: element.type === 'sphyl' ? (element.length ?? 0) / 2 : 0,
      spacing: options.sampleSpacing ?? 4,
    }));
  }

  /**
   * Instantiate the whole ragdoll at the rig's current pose. `GGGoat`'s rigid
   * body is created from the mesh at the moment the player ragdolls, so this is
   * the entry pose, not the bind pose — the transition is seamless because the
   * bodies *are* the pose that was on screen.
   */
  function createBodies() {
    captureBoneWorld();
    const ragdollMass = data.pawn.ragdollMass ??
      data.bodies.reduce((sum, body) => sum + (body.mass ?? 0), 0);
    bodies = [];
    bodyByBone = new Map();
    for (const record of data.bodies) {
      const index = boneIndexByName.get(record.bone);
      if (index === undefined) throw new Error(`Ragdoll body ${record.name} targets missing bone ${record.bone}`);
      boneWorld[index].decompose(scratchPosition, scratchQuaternion, scratchScale);
      const mass = options.equalMass ? ragdollMass / data.bodies.length : record.mass;
      if (!(mass > 0)) throw new Error(`Ragdoll body ${record.name} has no PhysX-derived mass`);
      const body = new RagdollBody({
        name: record.name,
        bone: index,
        shapes: buildShapes(record),
        mass,
        origin: scratchPosition,
        quaternion: scratchQuaternion,
      });
      body.record = record;
      // RB_BodySetup.bNoCollision disables the whole body's collision. The
      // body remains animated by its constraint joints but gets neither world
      // nor self contacts. Shape-level bNoRBCollision is carried by makeShape().
      body.simulationCollisionEnabled = record.noCollision !== true;
      body.selfCollisionEnabled = body.simulationCollisionEnabled;
      bodies.push(body);
      bodyByBone.set(index, body);
      solver.addBody(body);
    }
    solver.clearJoints();
    joints = [];
    for (const record of data.constraints) {
      const childIndex = boneIndexByName.get(record.bone1);
      const bodyA = bodyByBone.get(childIndex);
      const bodyB = bodyByBone.get(boneIndexByName.get(record.bone2));
      if (!bodyA || !bodyB) throw new Error(`Ragdoll joint ${record.name} targets a bone without a body`);
      const joint = new RagdollJoint({
        name: record.joint,
        bodyA,
        bodyB,
        // The two constant anchors PhysX is handed, in each body's own bone frame.
        anchorA: anchorScratchA.copy(boneLocalToThree(record.frame1.position))
          .multiplyScalar(positionScale).sub(bodyA.centerOfMassLocal),
        anchorB: anchorScratchB.copy(boneLocalToThree(record.frame2.position))
          .multiplyScalar(positionScale).sub(bodyB.centerOfMassLocal),
        frameA: frameQuaternion(record.frame1),
        frameB: frameQuaternion(record.frame2),
        // UE3 stores Swing1LimitAngle/Swing2LimitAngle and PhysX swaps them
        // ("Novodex swing directions are different from Unreal's"), so UE3's
        // Swing1 is the joint frame's Z limit and its Swing2 the Y limit.
        // `TwistLimitAngle` is symmetric about the frame's X axis.
        swingY: THREE.MathUtils.degToRad(record.swing2LimitDegrees ?? 0),
        swingZ: THREE.MathUtils.degToRad(record.swing1LimitDegrees ?? 0),
        twist: THREE.MathUtils.degToRad(record.twistLimitDegrees ?? 0),
      });
      joints.push(joint);
      solver.addJoint(joint);
    }
    return bodies;
  }

  /** Level contacts for one shape sample (Three/collision space). */
  function queryContacts(body, sample, radius, out) {
    collision.sphereContacts(sample, radius, out);
  }

  /** `mStandUpBoneName`'s body, i.e. the leaf the stand-up rules are stated on. */
  function standUpBody() {
    const index = boneIndexByName.get(rules.standUpBone);
    return index === undefined ? null : bodyByBone.get(index) ?? null;
  }

  function rootBody() {
    return bodies.find(body => body.record.setAsRootBody === true) ?? bodies[0] ?? null;
  }

  /**
   * `GGGoat.CollectAirInfo`'s downward trace, reduced to what `StandUp` reads:
   * `mDistanceToGround` from the pawn's collision volume, and `mIsInAir` once
   * that distance passes `mIsInAirThreshold`.
   *
   * The trace extent is `AActor::GetCollisionExtent() * 0.75` with every axis
   * forced to the X component (`traceExtent.Y = traceExtent.X; traceExtent.Z =
   * traceExtent.X`), it starts `traceExtent.Z + 10` above `Location`, it runs
   * 100000 units down, and it takes **any** hit: the ground, a wall, a chosen
   * prop. That last word is the whole point of the rule it feeds. `mIsInAir` is
   * `StandUp`'s gate, and `StandUp` is the player's only way back up while the
   * rigid body is live, so the answer has to be the same for a goat lying
   * against a wall as for one lying on the deck. Accepting walkable floors only
   * - which this used to do - left a ragdoll resting on a wall or wedged in a
   * building reading "far above the ground" forever: `mIsInAir` stayed true,
   * every stand-up press was refused, and the goat was stuck in the ragdoll
   * with the keyboard dead (the freeze this fixes).
   *
   * `mDistanceToGround = FMax(VSize(traceStart - hitLocation) -
   * GetCollisionHeight() - traceOffsetZ, 0)`, which measures from
   * `GetCollisionHeight()` *below* the pawn's collision bottom.
   * `WorldCollision.contactAt` is an overlap test rather than a sweep, so the
   * first probe that reports a contact sits one trace half-extent short of the
   * swept hit and that leading distance is added back; at the shipped extents
   * the two agree exactly - a goat resting on a floor reads 0 in both.
   */
  function measureGround(deltaSeconds = 1 / 120) {
    if (groundDistance !== null && elapsed - groundCheckedAt < 4 * deltaSeconds) return groundDistance;
    const root = rootBody();
    groundCheckedAt = elapsed;
    if (!root) return (groundDistance = Infinity);
    // Trace from the solved root body centre (the pawn Location synced by
    // syncPawn), not the rotated bind-pose body-frame origin(): on cushion
    // edges the origin() offset (centerOfMassLocal rotated) lands outside the
    // support shape and reads 300/inAir, refusing StandUp while the goat rests
    // visibly on the sofa. Fixed to match pawn Location semantics.
    const position = root.position;
    // `GetCollisionExtent() * 0.75`, every axis set to X.
    const extent = GROUND_TRACE_EXTENT * (options.playerRadius ?? 25);
    const offsetZ = extent + GROUND_TRACE_OFFSET;
    const half = groundTraceHalf.set(extent, extent, extent);
    const collisionHeight = 2 * (options.playerHalfHeight ?? 30);
    for (let travelled = 0; travelled <= GROUND_TRACE_LIMIT; travelled += GROUND_TRACE_STEP) {
      const probe = groundTraceProbe.set(position.x, position.y + offsetZ - travelled, position.z);
      const contact = collision.contactAt(probe, half);
      if (!contact) continue;
      // `contact.depth` is how far this probe already sits inside the surface,
      // so the sweep would have registered the same hit `depth` units earlier.
      // Without it the measured distance would be quantized by the march step,
      // and `mIsInAirThreshold` sits close enough to the values this reports
      // that a step-sized error flips the gate.
      const hitTravel = Math.max(0, travelled - contact.depth);
      return (groundDistance = Math.max(0, (hitTravel + extent) - collisionHeight - offsetZ));
    }
    return (groundDistance = GROUND_TRACE_LIMIT);
  }

  function inAir(deltaSeconds) {
    return measureGround(deltaSeconds) > (rules.inAirThreshold ?? 50);
  }

  /**
   * `GGGoat.StandUp`'s "try to fit the cylinder into the location": trace up
   * from the ragdoll's location (extent * 1.25) and take the first place the
   * pawn's collision cylinder clears the world. Returns the UE3 location, or
   * `null` when nothing within the band is clear.
   */
  function resolveStandUpLocation() {
    const root = rootBody();
    if (!root) return null;
    const origin = root.position;
    const radius = options.playerRadius ?? 25;
    const halfHeight = options.playerHalfHeight ?? 46;
    const half = new THREE.Vector3(radius, halfHeight, radius);
    const probe = origin.clone();
    const band = halfHeight * 2 * 1.25;
    for (let lift = 0; lift <= band; lift += 4) {
      probe.set(origin.x, origin.y + lift, origin.z);
      if (!collision.contactAt(probe, half)) return threeToUeArray(probe);
    }
    probe.set(origin.x, origin.y + band, origin.z);
    return threeToUeArray(probe);
  }

  function threeToUeArray(vector) {
    return [vector.x, -vector.z, vector.y];
  }

  /** `GGGoat.mStandUpBoneName`'s X axis as yaw. */
  function standUpYaw() {
    const body = standUpBody() ?? rootBody();
    if (!body) return null;
    const axis = scratchVector.set(1, 0, 0).applyQuaternion(body.quaternion);
    if (!mirroredX) {
      // Unmirrored app world: +X of Spine_01 points forward toward the head;
      // app yaw 0 faces +Z, yaw +PI/2 faces +X -> atan2(ax, az).
      return Math.atan2(axis.x, axis.z);
    }
    // `rotator(mesh.GetBoneAxis(Bone, AXIS_X)).Yaw`: UE3 yaw 0 is +X, yaw grows
    // towards +Y, and the collision-space Y-up basis carries Z as -Y_ue.
    const ue = threeToUeArray(axis);
    return Math.atan2(ue[1], ue[0]);
  }

  /**
   * `GGGoat.DoRagdollJump`: the whole rigid body keeps its current velocity and
   * gets `mRagdollJumpZ` (650) on the world up axis. The source reaches it only
   * while `mIsInWater && Physics == PHYS_RigidBody` — a ragdoll jump out of
   * water — and the renderer gates on `isInWater()` the same way.
   */
  function ragdollJumpUE() {
    if (state !== RAGDOLL_STATE.ACTIVE) return false;
    const root = rootBody();
    if (!root) return false;
    const up = ueToThree([0, 0, 1]);
    root.velocity.addScaledVector(up, ragdollJumpZ - root.velocity.dot(up));
    solver.wake();
    return true;
  }

  /**
   * `GGGoat.GiveWaterBoost`: `Mesh.AddForce(Normal2D(Acceleration) *
   * mWaterAccelRate * GetMass())`, applied from the tick while `mIsInWater &&
   * VSizeSq(Acceleration) > 0`. This is the player's ragdoll steering in the
   * game: `GGPlayerControllerGame.PlayerWalking` keeps feeding
   * `Pawn.Acceleration` from the movement keys even while the pawn is
   * `PHYS_RigidBody`, and on land that acceleration is consumed by nothing, so
   * the body is only nudged while floating. `accelerationUE` is the pawn's
   * `Acceleration` (the camera-relative move input in UE3 axes) and the force
   * is integrated over one controller step.
   */
  function waterBoostUE(accelerationUE, deltaSeconds = WATER_BOOST_DEFAULT_STEP) {
    if (state !== RAGDOLL_STATE.ACTIVE) return false;
    const strength = Math.hypot(accelerationUE[0], accelerationUE[1]);
    if (!(strength > 0)) return false;
    const root = rootBody();
    if (!root) return false;
    // `Normal2D` normalizes the direction; `F = mWaterAccelRate * GetMass()`.
    // `GetMass()` sums the live PhysicsAssetInstance bodies while ragdolled;
    // Pawn.Mass (45) is only the non-ragdoll answer.
    const forceUE = waterAccelRate * (data.pawn.ragdollMass ??
      bodies.reduce((total, body) => total + body.mass, 0));
    const impulse = ueToThree([
      accelerationUE[0] / strength * forceUE,
      accelerationUE[1] / strength * forceUE,
      0,
    ]).multiplyScalar(deltaSeconds);
    root.velocity.addScaledVector(impulse, 1 / Math.max(root.mass, 1e-6));
    solver.wake();
    return true;
  }

  function start(velocityUE = [0, 0, 0]) {
    if (state !== RAGDOLL_STATE.OFF) return false;
    if (allowRagdollIn > 0) return false;
    if (!(data.pawn.mass > 0)) throw new Error('goat ragdoll has no mass');
    createBodies();
    // `PlayerStartRagdoll` -> `SetRagdoll(true)`: the rigid body inherits the
    // pawn's linear velocity. `URB_BodyInstance::InitBody` writes the owner's
    // Velocity into every NxBodyDesc; it does not synthesize an angular velocity
    // from the actor's changing yaw.
    const velocity = ueToThree(velocityUE);
    for (const body of bodies) {
      body.velocity.copy(velocity);
      body.angularVelocity.set(0, 0, 0);
    }
    solver.wake();
    state = RAGDOLL_STATE.ACTIVE;
    physicsWeight = 1;
    elapsed = 0;
    standUpLocation = null;
    groundDistance = null;
    ragdollCount++;
    counters.entries++;
    return true;
  }

  /**
   * `GGGoat.TerminateRagdoll`: the pawn is placed and rotated *first*, then the
   * mesh's `PhysicsWeight` is interpolated back to the animation tree while the
   * rigid body keeps simulating. The snapshot is taken here, at the moment the
   * source reads `Location` and `mesh.GetBoneAxis(mStandUpBoneName, AXIS_X)`.
   */
  function beginTermination(location) {
    state = RAGDOLL_STATE.TERMINATING;
    standUpLocation = location;
    const root = rootBody();
    handoffSnapshot = {
      location,
      yaw: standUpYaw(),
      velocity: root ? threeToUeArray(root.velocity) : [0, 0, 0],
    };
    counters.standUps++;
  }

  /**
   * `GGGoat.StandUp`'s gate, in the order the source tests it: the minimum
   * ragdoll time, the in-air test, and the velocity threshold. The pawn
   * cylinder has to fit too (the source traces for it and only then commits).
   */
  function tryStandUp() {
    if (state !== RAGDOLL_STATE.ACTIVE) return false;
    if (!standUpRequested) return false;
    // Consumed either way. Every player path reaches `GGGoat.StandUp` as one
    // call per input press (`exec Jump` / `ToggleRagdoll`), and the gate
    // refuses without side effects, so a press made while airborne or too fast
    // costs exactly one attempt — the game never latches the request across
    // ticks, and neither does this.
    standUpRequested = false;
    if (elapsed < (rules.minRagdollTimeSeconds ?? 0)) return false;
    if (inAir()) return false;
    const root = rootBody();
    if (!root) return false;
    if (root.velocity.lengthSq() >= (rules.standUpThresholdVelocity ?? 0) ** 2) return false;
    const location = resolveStandUpLocation();
    if (!location) return false;
    beginTermination(location);
    return true;
  }

  /**
   * One fixed step of ragdoll simulation. The pawn is not moved here: the
   * renderer keeps the fixed-step paath and reads the ragdoll's state back
   * through `syncPawn`/`handoff`.
   */
  function step(deltaSeconds) {
    if (state === RAGDOLL_STATE.OFF) {
      // `TerminateRagdoll` / `Respawn` leave an `AllowRagdoll` timer behind, and
      // the fixed clock keeps running while the ragdoll is off (the renderer
      // drives `step` every tick, not only while the body is live), so the
      // timer can actually expire and the next `Q` can start a new ragdoll.
      if (allowRagdollIn > 0) allowRagdollIn = Math.max(0, allowRagdollIn - deltaSeconds);
      return;
    }
    const started = typeof performance !== 'undefined' ? performance.now() : 0;
    solver.step(deltaSeconds, queryContacts);
    elapsed += deltaSeconds;
    counters.steps++;
    if (state === RAGDOLL_STATE.ACTIVE) tryStandUp();
    else if (state === RAGDOLL_STATE.TERMINATING) {
      // `FInterpTo(PhysicsWeight, 0, dt, 7)`: a clamped linear rate, and the
      // mesh switches fully to animation once it is below 0.01.
      physicsWeight -= 7 * deltaSeconds;
      if (physicsWeight < 0.01) {
        physicsWeight = 0;
        finishTermination();
      }
    }
    if (allowRagdollIn > 0) allowRagdollIn = Math.max(0, allowRagdollIn - deltaSeconds);
    if (typeof performance !== 'undefined') msPerStep = performance.now() - started;
  }

  /** `TerminateRagdoll`'s tail: hand back to the pawn, then a 0.1 s cooldown. */
  function finishTermination() {
    state = RAGDOLL_STATE.OFF;
    bodies = [];
    bodyByBone = new Map();
    solver.bodies.length = 0;
    solver.clearJoints();
    joints = [];
    allowRagdollIn = rules.allowRagdollDelaySeconds ?? 0.1;
  }

  /**
   * The placed pawn snapshot, returned once. The renderer consumes it the first
   * time it sees `state === 'terminating'`, exactly once per stand-up.
   */
  function takeHandoff() {
    const value = handoffSnapshot;
    handoffSnapshot = null;
    return value;
  }

  /** A pad launch (`SetVelocity`) hits the whole rigid body, not just the pawn. */
  function launch(velocityUE) {
    if (state === RAGDOLL_STATE.OFF) return false;
    const velocity = ueToThree(velocityUE);
    for (const body of bodies) body.velocity.copy(velocity);
    solver.wake();
    return true;
  }

  /** Leave the ragdoll instantly (KillZ, mode switch, scene reset). */
  function abort() {
    if (state === RAGDOLL_STATE.OFF) return;
    counters.aborts++;
    finishTermination();
    physicsWeight = 0;
    standUpRequested = false;
  }

  /**
   * Write the simulated pose back into the rig. The physics pose and the
   * animation pose are blended by `physicsWeight`, exactly as the mesh's
   * `PhysicsWeight` blends the two while the ragdoll terminates; bones without
   * a cooked body simply keep the animation's local transform and follow their
   * parent, which is what keeps the tongue tip and the toes attached.
   */
  function writePose() {
    if (state === RAGDOLL_STATE.OFF) return;
    const weight = physicsWeight;
    for (const body of bodies) {
      bodyWorldSet(body, boneWorld[body.bone]);
    }
    for (const index of hierarchyOrder) {
      const body = bodyByBone.get(index);
      const parent = parentIndex[index];
      if (body) {
        if (parent >= 0) localMatrix.copy(boneWorld[parent]).invert().multiply(boneWorld[index]);
        else localMatrix.copy(mountInverse).multiply(boneWorld[index]);
        localMatrix.decompose(scratchPosition, scratchQuaternion, scratchScale);
        const bone = bones[index];
        bone.position.lerp(scratchPosition, weight);
        bone.quaternion.slerp(scratchQuaternion, weight);
      } else {
        localMatrix.compose(bones[index].position, bones[index].quaternion, ONE);
        if (parent >= 0) boneWorld[index].multiplyMatrices(boneWorld[parent], localMatrix);
        else boneWorld[index].multiplyMatrices(mountMatrix, localMatrix);
      }
    }
  }

  function bodyWorldSet(body, target) {
    body.origin(scratchPosition);
    target.compose(scratchPosition, body.quaternion, ONE);
    return target;
  }

  /**
   * Enter or leave ragdoll, mirroring `GGPlayerInputGame.ToggleRagdoll`: while
   * ragdolling the key stands the goat up, otherwise it starts the ragdoll.
   */
  function toggle(velocityUE = [0, 0, 0]) {
    if (state === RAGDOLL_STATE.OFF) return start(velocityUE);
    standUpRequested = true;
    return tryStandUp();
  }

  /**
   * `GGPlayerInputGame.Jump` while the goat ragdolls on land: the press *is*
   * `goat.StandUp()` — one gated attempt, not a latch. A press made while the
   * gates still refuse (minimum ragdoll time, ground contact, stand-up speed)
   * is spent, and a later press stands the goat up the moment they pass. The
   * renderer routes the jump input here whenever the rigid body is live and
   * `isInWater()` is false.
   */
  function requestStandUpAttempt() {
    if (state !== RAGDOLL_STATE.ACTIVE) return false;
    standUpRequested = true;
    return tryStandUp();
  }

  return {
    get state() { return state; },
    get active() { return state !== RAGDOLL_STATE.OFF; },
    get physicsWeight() { return physicsWeight; },
    get bodies() { return bodies; },
    get joints() { return joints; },
    get elapsed() { return elapsed; },
    get msPerStep() { return msPerStep; },
    /**
     * Largest gap between a cooked parent-side anchor (scaled back out of PhysX
     * units) and the child bone's authored rest origin, over all 26 joints.
     */
    get maxJointAnchorResidual() { return maxJointAnchorResidual; },
    /** The rest offsets the anchor proof was evaluated against. */
    get restPositions() { return restPositions; },
    get ragdollCount() { return ragdollCount; },
    get allowRagdollIn() { return allowRagdollIn; },
    get standUpLocation() { return standUpLocation; },
    get counters() { return { ...counters }; },
    get solver() { return solver; },
    get data() { return data; },
    get rules() { return rules; },
    start, step, writePose, toggle, launch, abort, setMount,
    get mount() { return mountMatrix; },
    requestStandUp() { standUpRequested = true; return tryStandUp(); },
    /**
     * One `GGPlayerInputGame.Jump` press on land: `goat.StandUp()` itself.
     * Unlike `requestStandUp` this consumes the request even when the gates
     * refuse, because the game's gate refuses per press without latching.
     */
    requestStandUpAttempt,
    get standUpRequested() { return standUpRequested; },
    /** `GGGoat.DoRagdollJump`: 650 units/s of world up on the whole body. */
    ragdollJumpUE,
    /** `GGGoat.GiveWaterBoost`: the swim steering while the ragdoll floats. */
    waterBoostUE,
    /**
     * `GGGoat.mIsInWater`: this port has no water volumes yet, so the ragdoll
     * is never floating and every jump press on land stands the goat up.
     */
    isInWater() { return false; },
    distanceToGround(deltaSeconds) { return measureGround(deltaSeconds); },
    inAir,
    rootBody,
    takeHandoff,
    /** Blocks re-entry for `seconds`, as `AllowRagdoll`'s timer does. */
    blockAllowRagdoll(seconds) { allowRagdollIn = Math.max(allowRagdollIn, seconds); },
    /**
     * The pawn side of the ragdoll: `AGoat`'s `Location`/`Velocity` follow the
     * rigid body while `PHYS_RigidBody` drives it, so the camera, the trigger
     * volumes and the KillZ respawn keep working unchanged.
     */
    syncPawn(pawn) {
      // Only the live ragdoll drives the pawn. Once `StandUp` has run, `GGGoat`
      // has already placed and faced it, so writing the rigid body back here
      // would undo the handoff the renderer is applying.
      if (state !== RAGDOLL_STATE.ACTIVE) return false;
      const root = rootBody();
      if (!root) return false;
      const origin = root.origin(scratchVector);
      const ue = threeToUeArray(origin);
      if (resetBelowKillZ && ue[2] < KILL_Z) {
        // `FellOutOfWorld`: the pawn respawns and the ragdoll is dropped with
        // it rather than being simulated 10000 units below the level.
        abort();
        pawn.reset();
        pawn.grounded = false;
        return true;
      }
      pawn.position = ue;
      pawn.grounded = false;
      // Volume touches still fire while ragdolling (`Touch` is on the pawn), so
      // a bounce pad under the body runs `onTouch` and launches the rigid body.
      // The pawn's own velocity is then re-read from the body, so it never
      // keeps a stale pad velocity into the next stand-up.
      pawn.finalizeContacts();
      pawn.velocity = threeToUeArray(root.velocity);
      return true;
    },
    /** Flat, JSON-friendly snapshot of the live simulation. */
    diagnostics() {
      return {
        state,
        physicsWeight: +physicsWeight.toFixed(4),
        elapsed: +elapsed.toFixed(4),
        ragdollCount,
        allowRagdollIn: +allowRagdollIn.toFixed(4),
        lockBonesProbability: rules.ragdollLockBonesProbability ?? null,
        distanceToGround: groundDistance === null ? null : +groundDistance.toFixed(2),
        inAir: groundDistance === null ? null : groundDistance > rules.inAirThreshold,
        standUpLocation,
        msPerStep: +msPerStep.toFixed(3),
        maxJointAnchorResidual: +maxJointAnchorResidual.toFixed(4),
        contacts: solver.contacts.length,
        selfContacts: solver.selfContacts.length,
        counters: { ...counters, selfContacts: solver.stats.selfContacts },
        bones: bodies.map(body => ({
          name: body.name,
          bone: body.record?.bone ?? null,
          mass: +body.mass.toFixed(4),
          position: [+body.position.x.toFixed(4), +body.position.y.toFixed(4), +body.position.z.toFixed(4)],
          velocity: [+body.velocity.x.toFixed(4), +body.velocity.y.toFixed(4), +body.velocity.z.toFixed(4)],
          angularVelocity: [+body.angularVelocity.x.toFixed(4), +body.angularVelocity.y.toFixed(4),
            +body.angularVelocity.z.toFixed(4)],
          sleeping: body.sleeping,
        })),
      };
    },
  };
}

return { createRagdollController, RAGDOLL_STATE, THREE };
})();
