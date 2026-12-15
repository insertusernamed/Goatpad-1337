// Off-main-thread static world geometry merge. Receives a copy of scene.bin,
// returns transferable bucket arrays to the main thread for GL upload.
importScripts('static-build-core.js');
// Signal script readiness so the main thread can issue the texture request
// burst only after the worker scripts have entered the HTTP queue.
self.postMessage({ ready: true });
self.onmessage = function(e) {
  try {
    const t0 = performance.now();
    const scene = self.StaticBuildCore.parseBuildScene(e.data.ab);
    const parseMs = performance.now() - t0;
    const t1 = performance.now();
    const buckets = self.StaticBuildCore.buildStaticBuckets(scene, new Set(e.data.props || []));
    const buildMs = performance.now() - t1;
    const transfer = [];
    for (const b of buckets) {
      for (const k of ['pos', 'nrm', 'uv', 'lmu', 'ls0', 'ls1', 'tan', 'cell', 'shu', 'shcell', 'idx']) transfer.push(b[k].buffer);
    }
    self.postMessage({ buckets, parseMs, buildMs, selfMs: parseMs + buildMs }, transfer);
  } catch (err) {
    self.postMessage({ error: String(err && err.stack || err) });
  }
};
