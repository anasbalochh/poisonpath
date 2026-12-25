'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { analyze } = require('../src/analyzer.js');
const buildExamples = require('../scripts/build-examples.js');

const root = path.join(__dirname, '..');
const cli = (args, input) => spawnSync(process.execPath, [path.join(root, 'bin/poisonpath.js'), ...args], { input, encoding: 'utf8', cwd: root });
const example = (name) => fs.readFileSync(path.join(root, 'examples', name), 'utf8');

const base = (type) => `n8n-nodes-base.${type}`;
const lang = (type) => `@n8n/n8n-nodes-langchain.${type}`;
const X = '={{ $json.text }}';
// flow([['A', type, params], ...], ['A>B', 'Tool~Agent']) where ~ is an AI tool wire
function flow(nodes, wires) {
  const connections = {};
  for (const wire of wires) {
    const kind = wire.includes('~') ? 'ai_tool' : 'main';
    const [from, to] = wire.split(/[~>]/);
    ((connections[from] ??= {})[kind] ??= [[]])[0].push({ node: to, type: kind, index: 0 });
  }
  return { nodes: nodes.map(([name, type, parameters = {}, more = {}]) => ({ name, type, parameters, position: [0, 0], ...more })), connections };
}
const routes = (w) => analyze(w).findings.map((f) => `${f.level} ${f.path.join('>')}`);
const hook = ['In', base('webhook')];
const agent = ['AI', lang('agent')];

test('outside text through an AI node to an action is reported', () => {
  assert.deepEqual(routes(flow([hook, agent, ['Run', base('executeCommand'), { command: X }]], ['In>AI', 'AI>Run'])), ['critical In>AI>Run']);
});

test('no AI node, no outside text or no action means no finding', () => {
  const run = ['Run', base('executeCommand'), { command: X }];
  assert.deepEqual(routes(flow([hook, run], ['In>Run'])), []);
  assert.deepEqual(routes(flow([['In', base('manualTrigger')], agent, run], ['In>AI', 'AI>Run'])), []);
  assert.deepEqual(routes(flow([['In', base('scheduleTrigger')], agent, run], ['In>AI', 'AI>Run'])), []);
  assert.deepEqual(routes(flow([hook, agent, ['Set', base('set')]], ['In>AI', 'AI>Set'])), []);
  assert.deepEqual(routes(flow([hook, run, agent], ['In>Run', 'Run>AI'])), [], 'an action before the AI is not steered by it');
});

test('tools are followed from the agent, against the direction of the wire', () => {
  const send = ['Mail', base('gmailTool'), { sendTo: "={{ $fromAI('to') }}" }];
  assert.deepEqual(routes(flow([hook, agent, send], ['In>AI', 'Mail~AI'])), ['high In>AI>Mail']);
  const fixed = ['Mail', base('gmailTool'), { sendTo: 'me@example.com' }];
  assert.deepEqual(routes(flow([hook, agent, fixed], ['In>AI', 'Mail~AI'])), ['medium In>AI>Mail']);
});

test('a tool that reads outside text is also a way in', () => {
  const read = ['Inbox', base('gmailTool'), { operation: 'getAll' }];
  const write = ['DB', base('postgresTool'), { operation: 'executeQuery', query: "={{ $fromAI('q') }}" }];
  assert.deepEqual(routes(flow([['In', base('scheduleTrigger')], agent, read, write], ['In>AI', 'Inbox~AI', 'DB~AI'])), ['critical Inbox>AI>DB']);
});

test('an approval step ends the route, a plain wait does not', () => {
  const pay = ['Pay', base('httpRequest'), { method: 'POST', body: X }];
  const through = (type, params) => routes(flow([hook, agent, ['Stop', type, params], pay], ['In>AI', 'AI>Stop', 'Stop>Pay']));
  assert.deepEqual(through(base('slack'), { operation: 'sendAndWait' }), []);
  assert.deepEqual(through(base('wait'), { resume: 'form' }), []);
  assert.deepEqual(through(base('wait'), { amount: 5 }), ['high In>AI>Stop>Pay']);
  const guarded = flow([hook, agent, ['OK', base('slackHitlTool')], ['Mail', base('gmailTool'), { to: '={{ $fromAI("to") }}' }]], ['In>AI', 'OK~AI', 'Mail~OK']);
  assert.deepEqual(routes(guarded), []);
});

test('an approval on one branch does not hide another branch', () => {
  const pay = ['Pay', base('httpRequest'), { method: 'POST', body: X }];
  const w = flow([hook, agent, ['Ask', base('slack'), { operation: 'sendAndWait' }], pay], ['In>AI', 'AI>Ask', 'Ask>Pay', 'AI>Pay']);
  assert.deepEqual(routes(w), ['high In>AI>Pay']);
});

test('a longer way around the guardrail still counts as unguarded', () => {
  const nodes = [hook, ['G', lang('guardrails')], ['If', base('if')], ['Set', base('set')], agent, ['Run', base('executeCommand'), { command: X }]];
  const wires = ['In>G', 'G>AI', 'In>If', 'If>Set', 'Set>AI', 'AI>Run'];
  assert.deepEqual(routes(flow(nodes, wires)), ['critical In>If>Set>AI>Run']);
});

test('login on the webhook and a guardrail each lower the level', () => {
  const run = ['Run', base('ssh'), { command: X }];
  assert.deepEqual(routes(flow([['In', base('webhook'), { authentication: 'headerAuth' }], agent, run], ['In>AI', 'AI>Run'])), ['high In>AI>Run']);
  assert.deepEqual(routes(flow([hook, ['G', lang('guardrails')], agent, run], ['In>G', 'G>AI', 'AI>Run'])), ['high In>G>AI>Run']);
});

test('replying on the same channel is lower than messaging someone else', () => {
  const chat = ['In', base('telegramTrigger')];
  assert.deepEqual(routes(flow([chat, agent, ['Out', base('telegram'), { text: X }]], ['In>AI', 'AI>Out'])), ['medium In>AI>Out']);
  assert.deepEqual(routes(flow([chat, agent, ['Out', base('slack'), { text: X }]], ['In>AI', 'AI>Out'])), ['high In>AI>Out']);
});

test('disabled nodes do not act, but pass data on', () => {
  const run = ['Run', base('ssh'), { command: X }];
  assert.deepEqual(routes(flow([hook, agent, [...run, { disabled: true }]], ['In>AI', 'AI>Run'])), []);
  assert.deepEqual(routes(flow([hook, agent, ['Off', base('set'), {}, { disabled: true }], run], ['In>AI', 'AI>Off', 'Off>Run'])), ['critical In>AI>Off>Run']);
});

test('reading data and fixed settings are not actions', () => {
  for (const node of [['N', base('googleSheets')], ['N', base('postgres'), { operation: 'select' }], ['N', base('slack'), { text: 'done' }]]) {
    assert.deepEqual(routes(flow([hook, agent, node], ['In>AI', 'AI>N'])), []);
  }
});

test('one person reaching one action twice is reported once, from the trigger', () => {
  const w = flow([['In', base('gmailTrigger')], ['Get', base('gmail'), { operation: 'get' }], agent, ['Run', base('ssh'), { command: X }]], ['In>Get', 'Get>AI', 'AI>Run']);
  assert.deepEqual(routes(w), ['critical In>Get>AI>Run']);
});

test('a hand-written query with parameters is not the same as a query the AI writes', () => {
  const query = (sql) => routes(flow([hook, agent, ['DB', base('postgres'), { operation: 'executeQuery', query: sql, options: { queryReplacement: X } }]], ['In>AI', 'AI>DB']));
  assert.deepEqual(query('SELECT * FROM orders WHERE id = $1'), []);
  assert.deepEqual(query('INSERT INTO notes VALUES ($1)'), ['high In>AI>DB']);
  assert.deepEqual(query("=SELECT * FROM orders WHERE id = '{{ $json.id }}'"), ['critical In>AI>DB']);
});

test('loops end and odd names are safe', () => {
  const w = flow([hook, agent, ['__proto__', base('ssh'), { command: X }], ['S', base('set')]], ['In>AI', 'AI>S', 'S>AI']);
  w.connections.S.main[0].push({ node: '__proto__' }, null, { node: 'missing' });
  assert.deepEqual(routes(w), ['critical In>AI>S>__proto__']);
});

test('accepts every shape n8n exports and explains bad input', () => {
  const w = flow([hook], []);
  for (const shape of [w, [w], { workflow: w }, { workflow: { workflow: w } },
    { workflow: { nodes: [{ name: 'summary' }, { name: 'only' }], workflow: w } }, JSON.stringify(w), '\uFEFF' + JSON.stringify(w)]) {
    assert.equal(analyze(shape).nodes.length, 1);
  }
  assert.throws(() => analyze('{oops'), /not valid JSON/);
  for (const bad of ['{}', 'null', '[]', '3', '{"nodes":5}']) assert.throws(() => analyze(bad), /not an n8n workflow/);
  assert.equal(analyze({ nodes: [null, {}, { name: 'a' }], connections: { a: null, b: { main: null } } }).nodes.length, 1);
});

test('examples', () => {
  assert.deepEqual(analyze(example('1-support-inbox.json')).count, { low: 0, medium: 1, high: 2, critical: 1 });
  assert.equal(analyze(example('2-devops-helper.json')).findings[0].kind, 'shell');
  const safe = analyze(example('3-refund-with-approval.json'));
  assert.deepEqual([safe.findings.length, safe.approvals], [0, ['Ask a person']]);
  assert.equal(fs.readFileSync(path.join(root, 'src/examples.js'), 'utf8'), buildExamples(), 'run: npm run examples');
});

test('command line exit codes', () => {
  assert.equal(cli(['examples/3-refund-with-approval.json']).status, 0);
  assert.equal(cli(['examples']).status, 1);
  assert.equal(cli(['examples', '--fail-on', 'none']).status, 0);
  assert.equal(cli(['package.json']).status, 2);
  assert.equal(cli(['missing.json']).status, 2);
  assert.equal(cli([]).status, 2);
  assert.equal(cli(['examples', '--fail-on', 'huge']).status, 2);
  assert.equal(cli(['examples', '--jsn']).status, 2);
  const piped = cli(['-', '--json'], example('2-devops-helper.json'));
  assert.equal(piped.status, 1);
  assert.equal(JSON.parse(piped.stdout)[0].findings[0].level, 'critical');
});

test('SARIF output points at the node that acts', () => {
  const run = cli(['examples', '--sarif']);
  assert.equal(run.status, 1);
  const { version, runs: [{ tool, results }] } = JSON.parse(run.stdout);
  assert.equal(version, '2.1.0');
  const rules = new Map(tool.driver.rules.map((rule) => [rule.id, rule]));
  assert.ok(results.length > 1);
  for (const result of results) {
    assert.ok(rules.has(result.ruleId));
    const { artifactLocation, region } = result.locations[0].physicalLocation;
    assert.match(artifactLocation.uri, /^examples\/[^\\]+\.json$/);
    const line = fs.readFileSync(path.join(root, artifactLocation.uri), 'utf8').split('\n')[region.startLine - 1];
    const sink = result.message.text.split('\n')[0].split(' -> ').at(-1);
    assert.ok(line.includes(JSON.stringify(sink)), `${sink} is not on: ${line}`);
  }
  const severity = (level) => [...rules.values()].find((rule) => rule.id.endsWith(`/${level}`)).properties['security-severity'];
  assert.ok(severity('critical') >= 9 && severity('high') >= 7 && severity('high') < 9 && severity('medium') < 7);
});

test('SARIF without a finding is still a valid, empty run', () => {
  const run = cli(['examples/3-refund-with-approval.json', '--sarif']);
  assert.equal(run.status, 0);
  assert.deepEqual(JSON.parse(run.stdout).runs[0].results, []);
  assert.equal(cli(['examples', '--sarif', '--json']).status, 2);
});

test('control characters in a node name do not reach the terminal', () => {
  const w = flow([['\u001b[2JIn', base('webhook')], agent, ['Run', base('ssh'), { command: X }]], ['\u001b[2JIn>AI', 'AI>Run']);
  assert.doesNotMatch(cli(['-'], JSON.stringify(w)).stdout, /\u001b/);
});
