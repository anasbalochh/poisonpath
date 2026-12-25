'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { version } = require('../package.json');

const HOME = 'https://github.com/anasbalochh/poisonpath';
// GitHub shows security-severity as a badge: 9 and up is critical, 7 high, 4 medium.
const SEVERITY = { critical: ['error', '9.5'], high: ['error', '8.0'], medium: ['warning', '5.0'], low: ['note', '3.0'] };

// GitHub matches results to files by their path from the folder the command runs in.
function uri(file) {
  if (file === '-') return 'stdin';
  const relative = path.relative(process.cwd(), file);
  if (path.isAbsolute(relative) || relative.startsWith('..')) return pathToFileURL(file).href;
  return relative.split(path.sep).map(encodeURIComponent).join('/');
}

// The line where a node is named, so the alert points at the node and not at the top of the file.
function lineOf(text, node) {
  const name = JSON.stringify(node).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp(`"name"\\s*:\\s*${name}`).exec(text);
  return found ? text.slice(0, found.index).split('\n').length : 1;
}

/** Results as SARIF 2.1.0, the format GitHub code scanning reads. */
module.exports = function sarif(results) {
  const rules = new Map();
  const alerts = [];
  for (const { file, text, findings } of results) {
    for (const f of findings) {
      const [level, severity] = SEVERITY[f.level];
      // The level depends on the route, and SARIF keeps the severity on the rule.
      const id = `${f.kind}/${f.level}`;
      rules.set(id, {
        id,
        shortDescription: { text: `An outside message can reach a step that ${f.does}` },
        help: { text: f.fix },
        helpUri: `${HOME}#how-it-decides`,
        properties: { tags: ['security', 'prompt-injection'], 'security-severity': severity },
      });
      alerts.push({
        ruleId: id,
        level,
        message: { text: `${f.path.join(' -> ')}\n${f.sink} ${f.does}. Way in: ${f.who.toLowerCase()}.\nFix: ${f.fix}` },
        locations: [{ physicalLocation: { artifactLocation: { uri: uri(file) }, region: { startLine: lineOf(text, f.sink) } } }],
      });
    }
  }
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{ tool: { driver: { name: 'poisonpath', version, informationUri: HOME, rules: [...rules.values()] } }, results: alerts }],
  };
};
