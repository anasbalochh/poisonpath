#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { analyze, LEVELS } = require('../src/analyzer.js');
const sarif = require('./sarif.js');

const HELP = `poisonpath: follow one poisoned message through an n8n workflow

  poisonpath <file or folder> [...]   check workflow JSON files ("-" reads from stdin)

  --fail-on <level>   exit 1 at this level or above: ${LEVELS.join(', ')} or none (default high)
  --json              print the results as JSON
  --sarif             print the results as SARIF, for GitHub code scanning
  --help              show this text

Exit codes: 0 nothing at that level, 1 found something, 2 could not read the input`;

// Node names come from the file, so keep control characters out of the terminal.
const clean = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');

function files(target) {
  if (target === '-' || !fs.statSync(target).isDirectory()) return [target];
  return fs.readdirSync(target, { withFileTypes: true })
    .filter((entry) => entry.name !== 'node_modules' && !entry.name.startsWith('.'))
    .flatMap((entry) => entry.isDirectory() ? files(path.join(target, entry.name))
      : entry.name.endsWith('.json') ? [path.join(target, entry.name)] : []);
}

function main(argv) {
  const args = [...argv];
  let failOn = 'high';
  const at = args.indexOf('--fail-on');
  if (at >= 0) failOn = args.splice(at, 2)[1];
  const json = args.includes('--json');
  const asSarif = args.includes('--sarif');
  const targets = args.filter((arg) => arg === '-' || !arg.startsWith('-'));
  const unknown = args.find((arg) => arg !== '-' && arg.startsWith('-') && !['--json', '--sarif', '--help', '-h'].includes(arg));
  if (args.includes('--help') || args.includes('-h')) { console.log(HELP); return 0; }
  if (unknown || !targets.length || (json && asSarif) || ![...LEVELS, 'none'].includes(failOn)) {
    console.error(unknown ? `Unknown option: ${unknown}\n\n${HELP}` : HELP);
    return 2;
  }

  const results = [];
  let unreadable = false;
  for (const file of targets.flatMap((target) => { try { return files(target); } catch (e) { console.error(`${target}: ${e.message}`); unreadable = true; return []; } })) {
    try {
      const text = fs.readFileSync(file === '-' ? 0 : file, 'utf8');
      results.push({ file, text, ...analyze(text) });
    }
    catch (error) { console.error(`${clean(file)}: ${error.message}`); unreadable = true; }
  }

  if (asSarif) console.log(JSON.stringify(sarif(results), null, 2));
  else if (json) console.log(JSON.stringify(results.map(({ file, name, count, findings }) => ({ file, name, count, findings })), null, 2));
  else for (const result of results) {
    console.log(`\n${clean(result.name)} (${clean(result.file)})`);
    if (!result.findings.length) console.log('  No route found from an outside message through an AI node to an action.');
    for (const f of result.findings) {
      console.log(`\n  ${f.level.toUpperCase().padEnd(8)} ${clean(f.path.join(' -> '))}`);
      console.log(`           ${clean(f.sink)} ${f.does}. Way in: ${f.who.toLowerCase()}.`);
      console.log(`           Fix: ${f.fix}`);
    }
  }
  if (unreadable) return 2;
  const bar = failOn === 'none' ? Infinity : LEVELS.indexOf(failOn);
  return results.some((r) => r.findings.some((f) => LEVELS.indexOf(f.level) >= bar)) ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
