// Puts examples/*.json into one script, so index.html also works when opened as a file.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const folder = path.join(__dirname, '..', 'examples');
function build() {
  const all = fs.readdirSync(folder).filter((f) => f.endsWith('.json')).sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8')));
  return `// Made by "npm run examples" from examples/*.json. Do not edit.\nwindow.PoisonPathExamples = ${JSON.stringify(all)};\n`;
}
module.exports = build;
if (require.main === module) fs.writeFileSync(path.join(__dirname, '..', 'src', 'examples.js'), build());
