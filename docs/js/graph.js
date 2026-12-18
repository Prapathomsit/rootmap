// Radial neighbourhood graph rendered as SVG, with pan + zoom.
// data = { center: node, groups: [{ node, children: [node] }] }
// node = { id, kind: 'word'|'unit', label, sub, lv, out, href, lat, center }
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};
const textWidth = (s, lat, size) => [...s].reduce((w, c) => w + (lat ? (/[A-Z]/.test(c) ? .68 : .56) : /[\u3000-\u9fff\uff00-\uffef]/.test(c) ? 1 : .6) * size, 0);

export function renderGraph(svg, data, go) {
  if (!svg) return;
  svg.innerHTML = '';
  const nodes = [];
  const edges = [];
  const groups = data.groups.filter(Boolean);
  const weight = groups.map((g) => Math.max(1, g.children.length * 0.9));
  const total = weight.reduce((a, b) => a + b, 0) || 1;
  const n1 = groups.length;
  const R1 = n1 <= 1 ? 120 : Math.max(115, Math.min(210, 50 + n1 * 15));
  const nc = groups.reduce((a, g) => a + g.children.length, 0);
  const R2 = R1 + Math.max(105, Math.min(180, 70 + nc * 3));

  const c = { ...data.center, x: 0, y: 0 };
  nodes.push(c);
  let a0 = -Math.PI / 2 - (weight[0] / total) * Math.PI;
  groups.forEach((g, gi) => {
    const span = (weight[gi] / total) * Math.PI * 2;
    const mid = a0 + span / 2;
    const gn = { ...g.node, x: Math.cos(mid) * R1, y: Math.sin(mid) * R1 };
    nodes.push(gn);
    edges.push([c, gn, true]);
    const k = g.children.length;
    g.children.forEach((ch, i) => {
      const t = k === 1 ? mid : a0 + span * (0.12 + 0.76 * (i / (k - 1)));
      const r = R2 + (k > 4 && i % 2 ? 40 : 0);
      const cn = { ...ch, x: Math.cos(t) * r, y: Math.sin(t) * r };
      nodes.push(cn);
      edges.push([gn, cn, false]);
    });
    a0 += span;
  });

  const root = el('g', {}, svg);
  const eg = el('g', {}, root);
  const ng = el('g', {}, root);
  for (const [a, b, strong] of edges) {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const bend = 0.12;
    const qx = mx - (b.y - a.y) * bend, qy = my + (b.x - a.x) * bend;
    el('path', { d: `M${a.x},${a.y} Q${qx},${qy} ${b.x},${b.y}`, class: 'edge' + (strong ? ' strong' : '') }, eg);
  }
  for (const n of nodes) {
    const isWord = n.kind === 'word';
    const size = n.center ? (n.lat ? 22 : 30) : isWord ? (n.lat ? 14 : 19) : (n.lat ? 14 : 24);
    const g = el('g', {
      class: `node ${isWord ? 'word' : 'unit'} ${n.center ? 'center' : ''} ${n.out ? 'out' : ''} lvc-${n.lv ? Math.min(n.lv, 7) : 0}`,
      transform: `translate(${n.x},${n.y})`, tabindex: n.center ? -1 : 0, role: 'link', 'aria-label': `${n.label} ${n.sub || ''}`,
    }, ng);
    let h;
    if (isWord || n.lat) {
      const w = Math.max(n.center ? 70 : 44, textWidth(n.label, n.lat, size) + (n.center ? 34 : 22));
      h = size + (n.center ? 26 : 16);
      el('rect', { x: -w / 2, y: -h / 2, width: w, height: h, rx: isWord ? 10 : h / 2 }, g);
    } else {
      h = size + 22;
      el('circle', { r: h / 2 }, g);
    }
    const t = el('text', { 'font-size': size, style: n.lat ? 'font-family:var(--font-lat);font-weight:600' : '' }, g);
    t.textContent = n.label;
    if (n.sub && !n.center) {
      const s = el('text', { class: 'sub', y: h / 2 + 12 }, g);
      s.textContent = n.sub;
    }
    if (!n.center && n.href) {
      g.addEventListener('click', (e) => { if (!moved) go(n.href); });
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(n.href); } });
    }
  }

  // fit + pan/zoom via viewBox
  const pad = 36;
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  let vb = { x: Math.min(...xs) - pad - 24, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2 + 48, h: Math.max(...ys) - Math.min(...ys) + pad * 2 };
  const fit = () => {
    const r = svg.getBoundingClientRect();
    const ar = r.width / Math.max(1, r.height);
    if (vb.w / vb.h < ar) { const nw = vb.h * ar; vb.x -= (nw - vb.w) / 2; vb.w = nw; } else { const nh = vb.w / ar; vb.y -= (nh - vb.h) / 2; vb.h = nh; }
  };
  fit();
  const apply = () => svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  apply();

  let drag = null, moved = false;
  const pts = new Map();
  svg.onpointerdown = (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag = { x: e.clientX, y: e.clientY, vx: vb.x, vy: vb.y };
    moved = false;
  };
  svg.onpointermove = (e) => {
    if (!drag || !pts.has(e.pointerId)) return;
    const r = svg.getBoundingClientRect();
    if (pts.size === 2) {
      const [p1, p2] = [...pts.values()];
      const d0 = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const [q1, q2] = [...pts.values()];
      const d1 = Math.hypot(q1.x - q2.x, q1.y - q2.y);
      if (d0 > 0) zoom(d0 / d1, (q1.x + q2.x) / 2 - r.left, (q1.y + q2.y) / 2 - r.top);
      moved = true;
      return;
    }
    const dx = (e.clientX - drag.x) * (vb.w / r.width), dy = (e.clientY - drag.y) * (vb.h / r.height);
    if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) {
      if (!moved) svg.setPointerCapture(e.pointerId);
      moved = true;
    }
    if (moved) { vb.x = drag.vx - dx; vb.y = drag.vy - dy; apply(); }
  };
  const up = (e) => { pts.delete(e.pointerId); if (!pts.size) drag = null; };
  svg.onpointerup = up;
  svg.onpointercancel = up;
  function zoom(f, px, py) {
    const r = svg.getBoundingClientRect();
    const mx = vb.x + (px / r.width) * vb.w, my = vb.y + (py / r.height) * vb.h;
    const nw = Math.max(200, Math.min(6000, vb.w * f));
    const k = nw / vb.w;
    vb = { x: mx - (mx - vb.x) * k, y: my - (my - vb.y) * k, w: vb.w * k, h: vb.h * k };
    apply();
  }
  svg.onwheel = (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    zoom(Math.exp(e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  };
}
