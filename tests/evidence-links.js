// Historical evidence linked by the Pages site is read at the last main revision before the catalog PR.
const fs = require('node:fs');
const path = require('node:path');
const prefix = 'https://github.com/Guru-RF/sommerwire/blob/24889655981b72931a61b065402b0bb7c26d42e6/';

function evidenceLink(file) {
  return prefix + file;
}

function evidenceFileExists(url) {
  return url.startsWith(prefix) && fs.existsSync(path.join(__dirname, '..', url.slice(prefix.length)));
}

module.exports = { evidenceLink, evidenceFileExists };
