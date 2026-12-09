// Fixed identities of the four qualified simulated gap-terminal networks.
function reference(separation_m, directory, networkBytes, networkHash, sidecarBytes, sidecarHash) {
  const files = Object.freeze([
    Object.freeze({ name: 'antenna.s2p', bytes: networkBytes, sha256: networkHash }),
    Object.freeze({ name: 'antenna.json', bytes: sidecarBytes, sha256: sidecarHash })
  ]);
  return Object.freeze({ separation_m, directory, files });
}

export const cases = Object.freeze([
  reference(1, '1m',
    7338, '056cf4f8a01de0ef8db0ae34f2ffb38a69c1c414e89d3b5ace0afcccac1f03ed',
    28651, 'a4e9137a9f10c6aceaaf792f69f33ed8efe82ec0948da5e0d1fa11771791b3e2'),
  reference(1.5, '1p5m',
    7342, 'e5f0fcf422cc4641506180dc0a1646d4041742566bfbea82e62421e924253219',
    28663, '249307dc0ea4037b1a1f01778968ed983a94962f3d07a450d245e539af57b191'),
  reference(1.75, 'holdout-1p75m',
    7344, 'd65cdde47c169bccae0a76a4fb1bbe3fddce24427f31b6993cbb0aa45b5c3162',
    28622, '4712dde18f18b56693718108b1f6cb2db3bf991353045bd806d252e9a3fdf330'),
  reference(2, '2m',
    7344, '8899c2c186e536fb2cc4a3775583593644f37901217122fc82a12d7c9c15dd04',
    28635, 'f938fbe364b893df341d121461bd54322d6f0a81201ef77bf545ee819771fcd6')
]);

export function lookup(args) {
  if (args && typeof args === 'object' && !Array.isArray(args) &&
      Object.hasOwn(args, 'separation_m') && Reflect.ownKeys(args).length === 1) {
    const descriptor = cases.find(entry => entry.separation_m === args.separation_m);
    if (descriptor) return descriptor;
  }
  throw new Error('Select one of the four reference separations.');
}

export async function verifyPair(descriptor, pair) {
  const unavailable = () => new Error('Reference pair unavailable.');
  if (!cases.includes(descriptor) || !Array.isArray(pair) || pair.length !== 2) throw unavailable();
  for (const [i, file] of descriptor.files.entries()) {
    const bytes = pair[i];
    if (!(bytes instanceof Uint8Array) || bytes.byteLength !== file.bytes) throw unavailable();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (hex !== file.sha256) throw unavailable();
  }
  // The sidecar names the physical model and binds its network by digest.
  // Both full-file hashes also cover every port, raw matrix row and policy field.
  const sidecar = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(pair[1]));
  if (sidecar.separation_m !== descriptor.separation_m || sidecar.text_sha256 !== descriptor.files[0].sha256) {
    throw unavailable();
  }
}
