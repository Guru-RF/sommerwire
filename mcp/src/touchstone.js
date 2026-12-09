/* Sommerwire — Copyright (c) 2026 ON9PK Koen Van den Heuvel, Copyright (c) 2026 ON6URE Joeri Van Dooren (RF.Guru). MIT License (see LICENSE). */
// Fixed, process-local reference files. Only descriptors from the bundled catalog reach the filesystem.
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cases, lookup, verifyPair } from '../../touchstone/catalog.mjs';

const root = new URL('../../touchstone/', import.meta.url);
const unavailable = () => new Error('The qualified reference pair is unavailable.');

function readMember(descriptor, file) {
  const path = fileURLToPath(new URL(descriptor.directory + '/' + file.name, root));
  if (realpathSync(path) !== path || file.bytes > 32 * 1024) throw unavailable();
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size !== file.bytes) throw unavailable();
    const data = Buffer.alloc(file.bytes);
    let offset = 0;
    while (offset < data.length) {
      const n = readSync(fd, data, offset, data.length - offset, offset);
      if (n === 0) throw unavailable();
      offset += n;
    }
    return data;
  } finally {
    closeSync(fd);
  }
}

// A single lazy initialization, including across stateless HTTP server instances. A broken package refuses
// exports while the model tools stay available. The read-only image fixes the assets for this process.
let catalog;
async function loadCatalog() {
  const entries = new Map();
  for (const descriptor of cases) {
    const pair = descriptor.files.map(file => readMember(descriptor, file));
    await verifyPair(descriptor, pair);
    entries.set(descriptor, pair);
  }
  return entries;
}

export async function exportTouchstone(args, signal) {
  const descriptor = lookup(args);
  signal?.throwIfAborted();
  catalog ??= loadCatalog();
  const pair = (await catalog).get(descriptor);
  signal?.throwIfAborted();
  await verifyPair(descriptor, pair);
  signal?.throwIfAborted();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  return {
    ok: true, kind: 'qualified_reference_export',
    notice: 'Previously solved and qualified simulation data from the bundled reference catalog.',
    family: 'f2-parallel-free-space', separation_m: descriptor.separation_m,
    files: descriptor.files.map((file, i) => ({ name: file.name, bytes: file.bytes, sha256: file.sha256, text: decoder.decode(pair[i]) }))
  };
}
