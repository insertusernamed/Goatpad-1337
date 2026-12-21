// Shared pure-CPU static geometry merge, usable on the main thread (fallback)
// and inside static-build-worker.js. No DOM/GL/texture references.
(function(scope) {
function parseBuildScene(arrayBuffer) {
  const dv = new DataView(arrayBuffer);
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
    const subs = m.subs.map(sm => {
      const view = sm.type === 'u16'
        ? new Uint16Array(arrayBuffer, base + sm.off, sm.count)
        : new Uint32Array(arrayBuffer, base + sm.off, sm.count);
      return { mat: sm.mat, count: sm.count, indices: view };
    });
    meshes[name] = { vcount: m.vcount, subs, posData: pos, nrmData: nrm, uvData: uv, lmUvData: lmuv, tanData: tan };
  }
  return { header, meshes, buf: arrayBuffer, base };
}
// Merge all placed world actors into per-material buckets (pos/nrm/uv transformed
// into world space) so the HD 530 draws the whole room in ~43 calls instead of 249.
function buildStaticBuckets(scene, propSet) {
  const LED_Z = [19214.7, 18578.8, 17931.0, 17292.6, 16654.2, 16015.9, 15372.8, 14729.7];
  const buckets = new Map();
  // Work list: each actor plus, when authored, its cooked LOD1 variant draw.
  // LOD selection follows UE3 CULL_DISTANCE_TO_BOUNDS (ue3-lod.js).
  const work = [];
  const specs = [];
  for (let actorIdx = 0; actorIdx < scene.header.actors.length; actorIdx++) {
    const a = scene.header.actors[actorIdx];
    if (a.mesh === 'CasualMan_01_Skeletal') continue;
    if (propSet && propSet.has(actorIdx)) continue;
    if (!scene.meshes[a.mesh]) continue;
    work.push({ a, actorIdx, owner: a.lod ? actorIdx : -1, level: 0 });
    if (a.lod && scene.meshes[a.lod.mesh]) work.push({ a, actorIdx, owner: actorIdx, level: 1 });
  }
  const readVertexLightmapSlice = (meta) => {
    if (!meta || !meta.vlm || !scene.buf) return null;
    const bytes = new Uint8Array(scene.buf, scene.base + meta.vlm.off, meta.vlm.count * 7);
    return { A: bytes.subarray(0, meta.vlm.count * 3), B: bytes.subarray(meta.vlm.count * 3, meta.vlm.count * 6), S: bytes.subarray(meta.vlm.count * 6, meta.vlm.count * 7), count: meta.vlm.count };
  };
  for (const item of work) {
    const a = item.a;
    const actorIdx = item.actorIdx;
    const level = item.level;
    const meshName = level === 1 ? a.lod.mesh : a.mesh;
    const mesh = scene.meshes[meshName];
    if (!mesh) continue;
    const vlmData = readVertexLightmapSlice(level === 1 ? (a.lod ? a.lod : null) : a);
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
      // The 8 header indicators along the GoatPad edge are Thermos_02 actors in the
      // cooked map: 7 Bass base actors (baked lightmap) plus 8 BassLit overlay actors
      // (no lightmap, revealed in sequence by the 0.87 s SeqAct_Delay chain: overlay
      // order descending world z = gridV columns 0..7).
      let ledOverlayIndex = -1;
      let ledTexOverride = false;
      if ((a.mesh === 'Thermos_02' && Math.abs(M[12] - 10452.5) < 30) || (a.mesh === 'SM_Kitchen_CeilingLamp' && Math.abs(M[12] - 10500) < 120)) {
        const lz = M[14];
        const overlay = a.isLedLit ? true : (a.isLedBase ? false : !(a.lm || a.subLm));
        if (a.mesh === 'SM_Kitchen_CeilingLamp') {
          color = overlay ? [0.75, 1.0, 0.25] : [0.035, 0.11, 0.03];
          ledTexOverride = true;
        } else {
          color = overlay ? [12.8, 24.9, 4.1] : [1.12, 2.6, 0.68];
        }
        if (overlay) {
          let best = 1e9;
          for (let ci = 0; ci < LED_Z.length; ci++) {
            const d = Math.abs(lz - LED_Z[ci]);
            if (d < best) { best = d; ledOverlayIndex = ci; }
          }
        }
      }
      // GoatPad_Base rim/side walls (material 5) are lit warm-silver plastic around the
      // board edge in the real game; the extracted material slot stores only a black base colour.
      if (a.mesh === 'GoatPad_Base' && sm.mat === 5) color = [0.62, 0.60, 0.58];
      const uvScale = m.uvs || [1, 1];
      const specColor = m.sc ? [m.sc[0], m.sc[1], m.sc[2]] : [0, 0, 0];
      const specPow = m.sp !== undefined ? m.sp : 15.0;
      const emissive = m.em ? [m.em[0], m.em[1], m.em[2]] : [0, 0, 0];
      const normalScale = m.nuv || [1, 1];
      const detailScale = m.duv || [3, 3];
      const additive = m.blend === 'BLEND_Additive';
      const masked = m.blend === 'BLEND_Masked' && (['beech_03','beech_01_beech_a','Bush_01','Bush_02','Grass_02'].includes(a.mesh) || a.mesh.startsWith('SM_Bush_') || a.mesh.startsWith('SM_Tree_') || a.mesh.startsWith('SM_Hedge_'));
      const twoSided = !!m.twoSided || masked;
      // Authentic UE3 BLEND_Translucent (house window + Hotel_Glass_APEX panes):
      // material opacity and authored reflection cubemap atlas.
      const translucent = m.blend === 'BLEND_Translucent';
      const opacity = translucent ? (m.opacity !== undefined ? m.opacity : 1.0) : 1.0;
      const reflName = translucent && m.refl ? m.refl : null;
      const reflScale = reflName ? (m.rs || [0.5, 0.5, 0.5]) : [0, 0, 0];
      const shade = (translucent || ledTexOverride) ? 0.0 : 1.0;
      const env = (a.src !== undefined && scene.header.env) ? (scene.header.env[String(a.src)] || null) : null;
      const receivesSun = (env && !additive && !translucent) ? 1.0 : 0.0;
      const envKey = env ? (env.dom + '|' + env.up.join(',') + '|' + env.lo.join(',') + '|' + (env.dir ? env.dir.join(',') : '') + '|' + (env.rad ? env.rad.join(',') : '')) : '';
      const subLm = level === 1 ? (a.lod.lm || null) : (a.subLm && a.subLm[si] ? a.subLm[si] : a.lm);
      const atlas = scene.header.lmAtlas;
      const cell = subLm && atlas ? atlas.cells[subLm.avg] : null;
      const useLm = !!(cell && shade > 0.5 && !additive);
      const shName = subLm ? subLm.sh : null;
      const shCell = shName && atlas ? atlas.cells[shName] : null;
      const useSh = !!(shCell && shade > 0.5 && !additive && !vlmData);
      const SW = (atlas && atlas.shadowW) || 1, SH = (atlas && atlas.shadowH) || 1;
      const sunRel = vlmData ? (a.sunRel !== undefined ? a.sunRel : 1) : (subLm && subLm.sun !== undefined ? subLm.sun : (a.sunRel !== undefined ? a.sunRel : 1));
      const key = (item.owner >= 0 ? 'lod' + item.owner + '_' + level + '|' : '') + (vlmData ? 'vlm|' : '') + (useSh ? 'sh|' : '') + 'sr' + sunRel + '|' + (translucent ? 'tr' + actorIdx + '|' : '') + (ledOverlayIndex >= 0 ? 'ledov' + ledOverlayIndex + '|' : '') + (ledTexOverride ? '' : (m.tex || '')) + '|' + color.join(',') + '|' + uvScale[0] + ',' + uvScale[1] + '|' + additive + '|' + masked + '|' + twoSided + '|' + shade + '|' + opacity + '|' + (reflName || '') + '|' + specColor.join(',') + '|' + specPow + '|' + emissive.join(',') + '|' + (m.ntex || '') + '|' + (m.dtex || '') + '|' + normalScale.join(',') + '|' + detailScale.join(',') + '|' + receivesSun + '|' + envKey;
      let b = buckets.get(key);
      if (!b) { b = { texName: ledTexOverride ? null : (m.tex || null), color, uvScale, additive, masked, twoSided, translucent, opacity, reflName, reflScale, shade, specColor, specPow, emissive, normalTexName: m.ntex || null, detailTexName: m.dtex || null, normalScale, detailScale, receivesSun, env, ledOverlayIndex, lodOwner: item.owner, lodLevel: level, vlm: !!vlmData, hasShadow: useSh, sunRel, pos: new Float32Array(0), nrm: new Float32Array(0), uv: new Float32Array(0), lmu: new Float32Array(0), ls0: new Float32Array(0), ls1: new Float32Array(0), tan: new Float32Array(0), cell: new Float32Array(0), shu: new Float32Array(0), shcell: new Float32Array(0), idx: new Uint32Array(0), vc: 0, ic: 0, cx: 0, cy: 0, cz: 0 }; buckets.set(key, b); }
      const vc = mesh.vcount;
      // Pass 1: size the bucket exactly so pass 2 writes into final-sized
      // typed arrays (no doubling reallocations / slack memory / transfers).
      b.vc += vc;
      b.ic += sm.count;
      specs.push({ b, mesh, sm, M, mDetSign, vlmData, useLm, useSh, subLm, cell, shCell, SW, SH });
    }
  }
  for (const b of buckets.values()) {
    b.pos = new Float32Array(b.vc * 3); b.nrm = new Float32Array(b.vc * 3); b.uv = new Float32Array(b.vc * 2);
    b.lmu = new Float32Array(b.vc * 2); b.ls0 = new Float32Array(b.vc * 3); b.ls1 = new Float32Array(b.vc * 3);
    b.tan = new Float32Array(b.vc * 4); b.cell = new Float32Array(b.vc * 4);
    b.shu = new Float32Array(b.vc * 2); b.shcell = new Float32Array(b.vc * 4);
    b.idx = new Uint32Array(b.ic);
    b.vc = 0; b.ic = 0;
  }
  for (const sp of specs) {
    const { b, mesh, sm, M, mDetSign, vlmData, useLm, useSh, subLm, cell, shCell, SW, SH } = sp;
    const pos = mesh.posData, nrm = mesh.nrmData, uv = mesh.uvData, lmuv = mesh.lmUvData || uv, tans = mesh.tanData;
    const nScale = nrm instanceof Int8Array ? 1 / 127 : 1;
    const tScale = tans instanceof Int8Array ? 1 / 127 : 1;
    const vc = mesh.vcount;
    const base = b.vc;
    const newV = base + vc, newI = b.ic + sm.count;
    const AW = scene.header.lmAtlas ? scene.header.lmAtlas.w : 1, AH = scene.header.lmAtlas ? scene.header.lmAtlas.h : 1;
    const csx = subLm ? subLm.cs[0] : 1, csy = subLm ? subLm.cs[1] : 1;
    const cbx = subLm ? subLm.cb[0] : 0, cby = subLm ? subLm.cb[1] : 0;
    const s0 = subLm ? subLm.s0 : [0,0,0], s1 = subLm ? subLm.s1 : [0,0,0];
    for (let i = 0; i < vc; i++) {
        const vi = base + i, v3 = vi * 3, v2 = vi * 2, v4 = vi * 4;
        const x = pos[i*3], y = pos[i*3+1], z = pos[i*3+2];
        const wx = M[0]*x + M[4]*y + M[8]*z + M[12];
        const wy = M[1]*x + M[5]*y + M[9]*z + M[13];
        const wz = M[2]*x + M[6]*y + M[10]*z + M[14];
        b.pos[v3] = wx; b.pos[v3+1] = wy; b.pos[v3+2] = wz;
        if (b.translucent) { b.cx += wx; b.cy += wy; b.cz += wz; }
        const nx = nrm[i*3] * nScale, ny = nrm[i*3+1] * nScale, nz = nrm[i*3+2] * nScale;
        b.nrm[v3] = M[0]*nx + M[4]*ny + M[8]*nz;
        b.nrm[v3+1] = M[1]*nx + M[5]*ny + M[9]*nz;
        b.nrm[v3+2] = M[2]*nx + M[6]*ny + M[10]*nz;
        b.uv[v2] = uv[i*2]; b.uv[v2+1] = uv[i*2+1];
        const tx = tans[i*4] * tScale, ty = tans[i*4+1] * tScale, tz = tans[i*4+2] * tScale, tw = tans[i*4+3] * tScale * mDetSign;
        b.tan[v4] = M[0]*tx + M[4]*ty + M[8]*tz;
        b.tan[v4+1] = M[1]*tx + M[5]*ty + M[9]*tz;
        b.tan[v4+2] = M[2]*tx + M[6]*ty + M[10]*tz;
        b.tan[v4+3] = tw;
        if (vlmData) {
          b.lmu[v2] = 0; b.lmu[v2+1] = 0;
          b.ls0[v3] = vlmData.A[i*3] / 255; b.ls0[v3+1] = vlmData.A[i*3+1] / 255; b.ls0[v3+2] = vlmData.A[i*3+2] / 255;
          b.ls1[v3] = vlmData.B[i*3] / 255; b.ls1[v3+1] = vlmData.B[i*3+1] / 255; b.ls1[v3+2] = vlmData.B[i*3+2] / 255;
          b.cell[v4] = vlmData.S[i] / 255; b.cell[v4+1] = 0; b.cell[v4+2] = 0; b.cell[v4+3] = 0;
        } else if (useLm) {
          const au = lmuv[i*2], av = lmuv[i*2+1];
          let lx = au * csx + cbx;
          let ly = csy * (1.0 - av) + cby;
          lx = lx < 0 ? 0 : (lx > 1 ? 1 : lx);
          ly = ly < 0 ? 0 : (ly > 1 ? 1 : ly);
          b.lmu[v2] = (cell[0] + lx * cell[2]) / AW; b.lmu[v2+1] = (cell[1] + ly * cell[3]) / AH;
          b.ls0[v3] = s0[0]; b.ls0[v3+1] = s0[1]; b.ls0[v3+2] = s0[2];
          b.ls1[v3] = s1[0]; b.ls1[v3+1] = s1[1]; b.ls1[v3+2] = s1[2];
          b.cell[v4] = cell[0] / AW; b.cell[v4+1] = cell[1] / AH;
          b.cell[v4+2] = (cell[0] + cell[2]) / AW; b.cell[v4+3] = (cell[1] + cell[3]) / AH;
        } else {
          b.lmu[v2] = 0; b.lmu[v2+1] = 0;
          b.ls0[v3] = 0; b.ls0[v3+1] = 0; b.ls0[v3+2] = 0;
          b.ls1[v3] = 0; b.ls1[v3+1] = 0; b.ls1[v3+2] = 0;
          b.cell[v4] = 0; b.cell[v4+1] = 0; b.cell[v4+2] = 0; b.cell[v4+3] = 0;
        }
        if (useSh) {
          const au = lmuv[i*2], av = lmuv[i*2+1];
          const scsx = subLm.shcs ? subLm.shcs[0] : 1, scsy = subLm.shcs ? subLm.shcs[1] : 1;
          const scbx = subLm.shcb ? subLm.shcb[0] : 0, scby = subLm.shcb ? subLm.shcb[1] : 0;
          let sx = au * scsx + scbx;
          let sy = scsy * (1.0 - av) + scby;
          sx = sx < 0 ? 0 : (sx > 1 ? 1 : sx);
          sy = sy < 0 ? 0 : (sy > 1 ? 1 : sy);
          b.shu[v2] = (shCell[0] + sx * shCell[2]) / SW; b.shu[v2+1] = (shCell[1] + sy * shCell[3]) / SH;
          b.shcell[v4] = shCell[0] / SW; b.shcell[v4+1] = shCell[1] / SH;
          b.shcell[v4+2] = (shCell[0] + shCell[2]) / SW; b.shcell[v4+3] = (shCell[1] + shCell[3]) / SH;
        } else {
          b.shu[v2] = 0; b.shu[v2+1] = 0;
          b.shcell[v4] = 0; b.shcell[v4+1] = 0; b.shcell[v4+2] = 0; b.shcell[v4+3] = 0;
        }
      }
      for (let k = 0; k < sm.count; k++) b.idx[b.ic++] = sm.indices[k] + base;
      b.vc = newV;
  }
  return Array.from(buckets.values());
}


scope.StaticBuildCore = { parseBuildScene, buildStaticBuckets };
})(typeof self !== 'undefined' ? self : this);
