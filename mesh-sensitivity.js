/* Compare antenna-terminal impedances at one frequency using the upstream wire solver. */
(function (root) {
  'use strict';
  const MAX_SEGMENTS = 4096, MAX_UNKNOWNS = 512, MAX_BYTES = 64 * 1024 * 1024;
  const MAX_MS = 15000;
  const positionTolerance = 1e-5; // metres; buildMesh joins points on this grid
  const nodeKey = point => point.map(x => Math.round(x / positionTolerance)).join(',');
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function finerModel(model) {
    const seg = { dm1: 400, dm2: 40, sc: 2, ...model.seg };
    if (![seg.dm1, seg.dm2, seg.sc].every(v => Number.isFinite(v) && v > 0) ||
        !Number.isFinite(2 * Math.max(seg.dm1, seg.dm2))) throw new Error('Invalid segment density.');
    if (model.wires.length + (model.loads || []).length + (model.sources || []).length + 2 * (model.tls || []).length > MAX_SEGMENTS)
      throw new Error('Model exceeds the ' + MAX_SEGMENTS + '-row mesh budget.');
    const wires = model.wires.map(w => {
      if (![w.x1, w.y1, w.z1, w.x2, w.y2, w.z2, w.r].every(Number.isFinite)) throw new Error('Non-finite wire geometry.');
      // The solver interprets Seg as a signed integer. Check fixed requests before doubling or conversion.
      if (w.seg > MAX_SEGMENTS) throw new Error('Requested mesh exceeds the segment budget.');
      if (w.seg != null && (!Number.isInteger(w.seg) || w.seg < -2147483648)) throw new Error('Invalid wire segment mode.');
      return w.seg > 0 ? { ...w, seg: w.seg * 2 } : w;
    });
    return { ...model, wires, seg: { ...seg, dm1: 2 * seg.dm1, dm2: 2 * seg.dm2 } };
  }

  function groundModel(model, mesh) {
    const g = model.ground || {};
    if (!mesh.hasGround) return 'Free space';
    if (g.type !== 2) return 'Perfect ground';
    if (mesh.nodes.some(n => n.ground)) return 'Real ground, perfect mirror at wire contact';
    if (g.nf === 'complex') return MM.complexDepth(+g.eps || 13,
      Number.isFinite(+g.sigma) && g.sigma !== '' ? +g.sigma : 0.005, mesh.lambda) ?
      'Real ground, complex image' : 'Real ground, no reflected image';
    if (g.nf === 'somm-pec-test') return 'Sommerfeld (perfect-conductor test)';
    return !g.nf || g.nf === 'sommerfeld' ? 'Real ground, Sommerfeld' : 'Real ground, perfect mirror';
  }

  function matrixBytes(mesh, model, used, ground) {
    const n = mesh.bases.length;
    const portHalves = new Set();
    for (const t of model.tls || []) for (const pos of [t.p1, t.p2]) {
      const loc = MM.locate(mesh, pos);
      if (loc && used.has(loc.half)) portHalves.add(loc.half);
    }
    const p = portHalves.size;
    // Complex impedance matrix, line-network matrices and port vectors, load/source vectors.
    let bytes = 16 * n * n + 32 * p * p + 24 * p * n + 8 * n * ((model.loads || []).length + (model.sources || []).length);
    if (ground.includes('Sommerfeld') && mesh.nodes.length) {
      bytes += 16 * used.size * used.size;
      // Upper bound for SOMM.table's radial rows (log spacing, then 24 per wavelength).
      // Widely separated, fixed-count wires can need a large table even with very few unknowns.
      const bounds = [0, 1, 2].map(i => {
        const coords = mesh.nodes.map(node => node.p[i]);
        return [Math.min(...coords), Math.max(...coords)];
      });
      const [[x0, x1], [y0, y1], [z0, z1]] = bounds;
      const far = Math.hypot(x1 - x0, y1 - y0, 2 * z1) + 1e-6, near = Math.max(2 * z0, 1e-4);
      const rows = Math.ceil(8 + 10 * Math.log(Math.max(1, far / near)) + 32 * far / mesh.lambda);
      bytes += rows * 19 * 8 * Float64Array.BYTES_PER_ELEMENT;
    }
    return bytes;
  }

  function describe(mesh, model, density) {
    const used = new Set();
    for (const b of mesh.bases) { used.add(b.a.half); if (b.b) used.add(b.b.half); }
    const ground = groundModel(model, mesh);
    const level = { density, segments: mesh.segs.length, unknowns: mesh.bases.length,
      wireSegments: mesh.wireSegs.map(list => list.length), ground,
      matrixBytes: matrixBytes(mesh, model, used, ground), warnings: mesh.warnings.slice() };
    return { level, used };
  }

  // Ignore only ordinary two-sided interior nodes. Keep the physical site and every incident wire arm.
  function connections(mesh, model, used) {
    const junctions = [], contacts = [], aliases = new Map();
    const arms = mesh.nodes.map(nd => nd.inc.map(e => (e.isEnd ? '-' : '+') + (mesh.segs[e.seg].wire + 1)).sort().join(','));
    for (const [i, nd] of mesh.nodes.entries()) {
      if (!nd.ground && nd.inc.length === 2 && mesh.segs[nd.inc[0].seg].wire === mesh.segs[nd.inc[1].seg].wire) continue;
      junctions.push([nodeKey(nd.p), arms[i], nd.ground].join('/'));
    }
    function contact(kind, spec) {
      const loc = MM.locate(mesh, spec);
      if (!loc || !used.has(loc.half)) throw new Error(kind + ' ' + spec + ' has no active wire contact.');
      const s = mesh.segs[loc.seg], side = loc.half % 2, node = side ? s.n1 : s.n0;
      if (!aliases.has(loc.half)) aliases.set(loc.half, contacts.length);
      const c = { kind, spec, point: mesh.nodes[node].p, arms: arms[node], ground: mesh.nodes[node].ground, side, alias: aliases.get(loc.half) };
      contacts.push(c);
      return c;
    }
    for (const s of model.sources || []) contact('Source', s.pos);
    for (const l of model.loads || []) contact('Load', l.pos);
    for (const [i, t] of (model.tls || []).entries()) {
      const a = contact('Line ' + (i + 1), t.p1), b = contact('Line ' + (i + 1), t.p2);
      if (a.alias === b.alias || (!(+t.len > 0) && same(a.point, b.point))) throw new Error('Line ' + (i + 1) + ' has coincident contacts.');
    }
    return { junctions: junctions.sort(), contacts };
  }

  function checkConnections(a, b) {
    if (!same(a.junctions, b.junctions)) throw new Error('Wire junctions or ground contacts change between meshes.');
    for (const [i, p] of a.contacts.entries()) {
      const q = b.contacts[i];
      if (!q || p.alias !== q.alias || p.side !== q.side || p.arms !== q.arms || p.ground !== q.ground ||
          nodeKey(p.point) !== nodeKey(q.point) ||
          Math.hypot(...p.point.map((x, k) => x - q.point[k])) > positionTolerance)
        throw new Error(p.kind + ' ' + p.spec + ' moves or changes electrical contact between meshes.');
    }
  }

  function compare(model, f, options = {}) {
    const report = { frequencyMHz: f, referencePlane: 'Antenna terminals, before the balun, feed line and tuner',
      levels: [], differences: null, reason: null };
    const deadline = Date.now() + MAX_MS;
    function checkTime() { if (Date.now() >= deadline) throw new Error('Mesh comparison exceeded 15 seconds.'); }
    let stage = '';
    try {
      if (!(f > 0 && Number.isFinite(f) && Number.isFinite(MM.lambdaOf(f)))) throw new Error('Choose a finite, positive frequency.');
      const models = [model, finerModel(model)], plans = [];
      const maxBytes = Math.min(MAX_BYTES, options.maxMatrixBytes ?? MAX_BYTES);
      if (!(maxBytes > 0)) throw new Error('Invalid matrix memory budget.');
      for (const [i, m] of models.entries()) {
        stage = i ? 'Finer mesh' : 'Entered mesh';
        checkTime();
        const mesh = MM.requestedMesh(m, f, MAX_SEGMENTS);
        const { level, used } = describe(mesh, m, i + 1);
        report.levels.push(level);
        if (level.unknowns > MAX_UNKNOWNS)
          throw new Error(level.unknowns + ' requested unknowns exceed the limit of ' + MAX_UNKNOWNS + '.');
        if (!(level.matrixBytes <= maxBytes)) throw new Error('Estimated matrix and table memory exceeds the ' + maxBytes + '-byte budget.');
        if (mesh.segs.some(s => s.n0 === s.n1)) throw new Error('A segment collapses onto a single mesh node.');
        plans.push(connections(mesh, m, used));
      }
      const [a, b] = report.levels;
      if (a.ground !== b.ground) throw new Error('Ground model changes on refinement.');
      checkConnections(plans[0], plans[1]);
      if (b.unknowns <= a.unknowns || b.segments <= a.segments || b.wireSegments.some((n, i) => n < a.wireSegments[i]))
        throw new Error('No effective refinement of the requested mesh.');
      let enteredGround;
      for (const [i, m] of models.entries()) {
        stage = i ? 'Finer solve' : 'Entered solve';
        checkTime();
        const res = MM.solve(m, f), level = report.levels[i];
        level.warnings = res.warnings.slice();
        const actual = describe(res.mesh, m, i + 1);
        if (res.N !== level.unknowns || actual.level.segments !== level.segments ||
            actual.level.ground !== level.ground || !same(actual.level.wireSegments, level.wireSegments))
          throw new Error('Solved mesh differs from the requested mesh (including possible passive-wire coarsening).');
        const solvedGround = [res.mirrorMix, !!res.mesh.sommPoints, res.earthed];
        if (i && !same(solvedGround, enteredGround)) throw new Error('The solves used different ground images or earthed wires.');
        enteredGround = solvedGround;
        checkConnections(plans[i], connections(res.mesh, m, actual.used));
        if (!same(res.sources.map(s => s.spec), (m.sources || []).map(s => s.pos))) throw new Error('The solve did not accept the requested sources.');
        if (!res.sources.every(s => Number.isFinite(s.Rant) && Number.isFinite(s.Xant))) throw new Error('Non-finite antenna impedance.');
        level.sources = res.sources.map(({ spec, Rant, Xant }) => ({ spec, Rant, Xant }));
      }
      checkTime();
      const differences = b.sources.map((s, j) => ({ spec: s.spec, dR: s.Rant - a.sources[j].Rant, dX: s.Xant - a.sources[j].Xant }));
      if (!differences.every(d => Number.isFinite(d.dR) && Number.isFinite(d.dX))) throw new Error('Non-finite impedance difference.');
      report.differences = differences;
    } catch (e) { report.reason = (stage ? stage + ': ' : '') + e.message; }
    return report;
  }

  root.SWMeshSensitivity = { compare };
})(globalThis);
