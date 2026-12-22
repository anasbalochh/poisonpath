// Draws the workflow and plays the route. All text from the file goes in as text, never as HTML.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const W = 168, H = 56;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let result, boxes, view, run = 0, current = null;

  function svg(tag, attrs, parent, text) {
    const el = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (text !== undefined) el.textContent = text;
    parent.append(el);
    return el;
  }
  function html(tag, className, text, parent) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    parent.append(el);
    return el;
  }
  const short = (text, max) => text.length > max ? text.slice(0, max - 1) + '…' : text;
  const kindOf = (node) => node.approval ? 'Person approves' : node.type.split('.').pop()
    .replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/^./, (c) => c.toUpperCase());

  function curve(a, b, wire) {
    if (wire) {
      const [x1, y1, x2, y2] = [a.x + W / 2, a.y, b.x + W / 2, b.y + H];
      const mid = (y1 + y2) / 2;
      return `M${x1},${y1} C${x1},${mid} ${x2},${mid} ${x2},${y2}`;
    }
    const [x1, y1, x2, y2] = [a.x + W, a.y + H / 2, b.x, b.y + H / 2];
    const bend = Math.max(40, Math.abs(x2 - x1) / 2);
    return `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`;
  }

  function draw() {
    $('edges').replaceChildren();
    $('nodes').replaceChildren();
    boxes = new Map();
    for (const node of result.nodes) {
      const className = ['node', node.ai && 'ai', node.approval && 'approval', node.disabled && 'off'].filter(Boolean).join(' ');
      const g = svg('g', { class: className, transform: `translate(${node.x},${node.y})` }, $('nodes'));
      svg('title', {}, g, node.name);
      svg('rect', { width: W, height: H, rx: 10 }, g);
      svg('text', { x: 14, y: 24 }, g, short(node.name, 20));
      svg('text', { x: 14, y: 42, class: 'kind' }, g, short(kindOf(node), 24));
      boxes.set(node.name, { x: node.x, y: node.y, g });
    }
    for (const edge of result.edges) {
      const wire = edge.kind !== 'main';
      svg('path', { class: wire ? 'edge wire' : 'edge', d: curve(boxes.get(edge.from), boxes.get(edge.to), wire) }, $('edges'));
    }
    fit();
  }

  function fit() {
    const xs = result.nodes.map((n) => n.x), ys = result.nodes.map((n) => n.y);
    if (!xs.length) return;
    const left = xs.reduce((a, b) => Math.min(a, b)), top = ys.reduce((a, b) => Math.min(a, b));
    const right = xs.reduce((a, b) => Math.max(a, b)) + W, bottom = ys.reduce((a, b) => Math.max(a, b)) + H;
    view = { x: left - 40, y: top - 40, w: right - left + 80, h: bottom - top + 80 };
    show();
  }
  const show = () => $('map').setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  function zoom(by, px = 0.5, py = 0.5) {
    view = { x: view.x + view.w * (1 - by) * px, y: view.y + view.h * (1 - by) * py, w: view.w * by, h: view.h * by };
    show();
  }

  function clear() {
    run++;
    $('edges').querySelectorAll('.flow').forEach((el) => el.remove());
    boxes.forEach((box) => box.g.classList.remove('hit', 'end'));
    $('drop').setAttribute('hidden', '');
  }

  const wait = (ms) => new Promise((done) => setTimeout(done, calm.matches ? 0 : ms));

  function travel(from, to, mine) {
    const forward = result.edges.find((e) => e.from === from && e.to === to);
    const edge = forward || result.edges.find((e) => e.from === to && e.to === from);
    const path = svg('path', { class: 'flow', d: curve(boxes.get(edge.from), boxes.get(edge.to), edge.kind !== 'main') }, $('edges'));
    if (calm.matches) return Promise.resolve();
    const length = path.getTotalLength(), time = Math.min(1100, 450 + length);
    path.style.strokeDasharray = length;
    path.style.strokeDashoffset = forward ? length : -length;
    $('drop').removeAttribute('hidden');
    return new Promise((done) => {
      let began;
      requestAnimationFrame(function frame(now) {
        if (mine !== run) return done();
        began ??= now;
        const p = Math.min(1, (now - began) / time), eased = p * p * (3 - 2 * p);
        const spot = path.getPointAtLength(length * (forward ? eased : 1 - eased));
        path.style.strokeDashoffset = length * (1 - eased) * (forward ? 1 : -1);
        $('drop').setAttribute('cx', spot.x);
        $('drop').setAttribute('cy', spot.y);
        if (p < 1) requestAnimationFrame(frame); else done();
      });
    });
  }

  async function play(finding) {
    clear();
    const mine = run;
    const nodes = new Map(result.nodes.map((n) => [n.name, n]));
    const last = finding.path.length - 1;
    for (let i = 0; i <= last; i++) {
      const name = finding.path[i];
      if (i) await travel(finding.path[i - 1], name, mine);
      if (mine !== run) return;
      boxes.get(name).g.classList.add('hit');
      if (i === last) boxes.get(name).g.classList.add('end');
      $('step').textContent = `Step ${i + 1} of ${last + 1}`;
      $('line').textContent = i === 0 ? `${finding.who} can put text into "${name}".`
        : i === last ? `"${name}" ${finding.does}.`
          : nodes.get(name).ai ? `"${name}" reads the text and can mistake it for an order.` : `"${name}" passes the text on.`;
      await wait(i === last ? 0 : 900);
      if (mine !== run) return;
    }
    $('drop').setAttribute('hidden', '');
  }

  function select(finding) {
    current = finding;
    for (const item of $('routes').children) {
      const mine = item.finding === finding;
      item.querySelector('button').setAttribute('aria-pressed', mine);
      item.querySelector('.detail').hidden = !mine;
    }
    play(finding);
  }

  function load(data) {
    result = PoisonPath.analyze(data);
    current = null;
    draw();
    clear();
    const { findings } = result;
    $('routes').replaceChildren();
    $('replay').hidden = !findings.length;
    $('step').textContent = result.name;
    if (!findings.length) {
      $('verdict').textContent = 'The poison gets nowhere';
      $('explain').textContent = result.approvals.length
        ? `A person has to approve at "${result.approvals.join('", "')}" before anything happens. Check that a "no" really stops the workflow.`
        : !result.hasAI ? 'No AI node was found, so there is nothing here to talk into misbehaving.'
          : !result.hasSource ? 'No node was found that takes in text from outside.'
            : 'No route was found from outside text, through an AI node, to an action.';
      $('line').textContent = 'No route found. That is a good sign, not a guarantee.';
      return;
    }
    $('verdict').textContent = `${findings.length} ${findings.length === 1 ? 'route' : 'routes'} for the poison`;
    $('explain').textContent = 'Each one runs from outside text, through an AI node, to something that acts.';
    for (const finding of findings) {
      const item = html('li', '', '', $('routes'));
      item.finding = finding;
      const button = html('button', 'route', '', item);
      button.type = 'button';
      html('span', `level ${finding.level}`, finding.level[0].toUpperCase() + finding.level.slice(1), button);
      html('strong', '', `"${finding.sink}" ${finding.does}`, button);
      html('span', 'who', `Way in: ${finding.source}`, button);
      button.onclick = () => select(finding);
      const detail = html('div', 'detail', '', item);
      const message = html('p', '', 'A message could say: ', detail);
      html('q', '', finding.example, message);
      const fix = html('p', '', '', detail);
      html('b', '', 'Fix: ', fix);
      fix.append(finding.fix);
      for (const reason of finding.reasons) html('p', 'who', reason, detail);
    }
    select(findings[0]);
  }

  function check(text) {
    try { load(text); $('problem').textContent = ''; $('dialog').close(); $('example').selectedIndex = -1; }
    catch (error) { $('problem').textContent = error.message; }
  }

  PoisonPathExamples.forEach((example, i) => { html('option', '', example.name, $('example')).value = i; });
  $('example').onchange = () => load(PoisonPathExamples[$('example').value]);
  $('replay').onclick = () => current && play(current);
  $('open').onclick = () => { $('problem').textContent = ''; $('dialog').showModal(); $('input').focus(); };
  $('cancel').onclick = () => $('dialog').close();
  $('check').onclick = () => check($('input').value);
  $('file').onchange = async () => { const [file] = $('file').files; if (file) check(await file.text()); $('file').value = ''; };
  $('in').onclick = () => zoom(0.8);
  $('out').onclick = () => zoom(1.25);
  $('fit').onclick = fit;
  $('map').addEventListener('wheel', (event) => {
    event.preventDefault();
    const box = $('map').getBoundingClientRect();
    zoom(event.deltaY > 0 ? 1.1 : 0.9, (event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
  }, { passive: false });
  $('map').addEventListener('pointerdown', (event) => {
    $('map').setPointerCapture(event.pointerId);
    const scale = $('map').getScreenCTM().a;
    const from = { ...view }, x = event.clientX, y = event.clientY;
    const move = (e) => { view.x = from.x - (e.clientX - x) / scale; view.y = from.y - (e.clientY - y) / scale; show(); };
    $('map').addEventListener('pointermove', move);
    const stop = () => $('map').removeEventListener('pointermove', move);
    $('map').addEventListener('pointerup', stop, { once: true });
    $('map').addEventListener('pointercancel', stop, { once: true });
  });
  load(PoisonPathExamples[0]);
})();
