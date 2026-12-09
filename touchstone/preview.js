import { cases, lookup, verifyPair } from './catalog.mjs';

// A stored ZIP with ASCII member names, fixed timestamps and no extra fields.
function pairZip(files, contents) {
  const local = [], central = [];
  let offset = 0, centralSize = 0;
  for (const [index, file] of files.entries()) {
    const data = contents[index];
    const name = new TextEncoder().encode(file.name);
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;

    const header = new Uint8Array(30 + name.length);
    const h = new DataView(header.buffer);
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(12, 0x21, true); // 1980-01-01 at midnight
    h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true);
    h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true);
    header.set(name, 30);
    local.push(header, data);

    const record = new Uint8Array(46 + name.length);
    const c = new DataView(record.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    record.set(header.subarray(4, 30), 6);
    c.setUint32(42, offset, true);
    record.set(name, 46);
    central.push(record);
    offset += header.length + data.length;
    centralSize += record.length;
  }
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, centralSize, true);
  e.setUint32(16, offset, true);
  return new Blob([...local, ...central, end], { type: 'application/zip' });
}

async function readFile(row, file, signal) {
  const res = await fetch(row.directory + '/' + file.name, { signal, mode: 'same-origin',
    credentials: 'omit', redirect: 'error', cache: 'no-store' });
  if (!res.ok || !res.body) throw new Error();
  const data = new Uint8Array(file.bytes);
  const reader = res.body.getReader();
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.length > data.length - at) throw new Error();
    data.set(value, at);
    at += value.length;
  }
  if (at !== data.length) throw new Error();
  return data;
}

const spacing = document.getElementById('spacing');
const button = document.getElementById('download');
const status = document.getElementById('status');
const drawing = document.querySelector('.wires');
const options = new Map();
for (const row of cases) {
  const option = new Option(row.separation_m + ' m', row.directory);
  options.set(option, row);
  spacing.add(option);
}
spacing.disabled = false;
function selected() {
  const option = spacing.selectedOptions[0], row = options.get(option);
  if (!row || option.value !== row.directory || option.text !== row.separation_m + ' m') return null;
  return lookup({ separation_m: row.separation_m });
}

let generation = 0, active;
function reset() {
  generation++;
  active?.abort();
  active = null;
  const row = selected();
  button.disabled = !row;
  drawing.style.setProperty('--spacing', row?.separation_m ?? 1);
  status.textContent = row ? '' : 'Select one of the four catalog spacings.';
}
spacing.addEventListener('input', reset);
spacing.addEventListener('change', reset);
window.addEventListener('pagehide', reset);
reset();

button.addEventListener('click', async event => {
  if (event.detail > 1 || active) return;
  const row = selected();
  if (!row) { reset(); return; }
  const owner = ++generation;
  active = new AbortController();
  const signal = active.signal;
  const current = () => owner === generation && selected() === row;
  button.disabled = true;
  status.textContent = 'Checking both files for the ' + row.separation_m + ' m pair…';
  const timer = setTimeout(() => {
    if (owner !== generation) return;
    reset();
    status.textContent = 'The file check timed out. Select a spacing and try again.';
  }, 8000);
  try {
    const contents = await Promise.all(row.files.map(file => readFile(row, file, signal)));
    await verifyPair(row, contents);
    if (!current()) return;
    const url = URL.createObjectURL(pairZip(row.files, contents));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sommerwire-20m-' + row.directory + '.zip';
    try { link.click(); }
    finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    status.textContent = 'Verified the ' + row.separation_m + ' m pair. Download started.';
  } catch {
    if (current()) status.textContent = 'The two files could not be verified. Try the download again.';
  } finally {
    clearTimeout(timer);
    if (owner === generation) {
      active.abort();
      active = null;
      if (selected() === row) button.disabled = false;
      else reset();
    }
  }
});
