// Outbreak render: DOM overlay (name labels, popups) and the F3 frametime overlay. Written by Claude (AI), 5 Dec 2026.

const CSS = `
.twbo-layer{position:fixed;pointer-events:none;overflow:hidden;z-index:5;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
.twbo-label{position:absolute;left:0;top:0;white-space:nowrap;font-size:13px;font-weight:700;color:#fff;
  text-shadow:0 1px 3px #000,0 0 2px #000;will-change:transform;display:none}
.twbo-pop{position:absolute;left:0;top:0;white-space:nowrap;font-size:30px;font-weight:900;letter-spacing:1px;
  text-shadow:0 3px 8px #000,0 0 3px #000;will-change:transform,opacity;display:none}
.twbo-pop.dmg{font-size:19px;font-weight:900;letter-spacing:0}
.twbo-f3{position:fixed;left:8px;top:8px;z-index:20;background:rgba(7,6,26,.78);border:1px solid #ffffff30;border-radius:6px;
  font:12px/1.35 ui-monospace,Consolas,monospace;color:#cfe;padding:6px;pointer-events:none;display:none}
`;

export function createOverlay(canvas) {
  if (!document.getElementById('twbo-css')) {
    const st = document.createElement('style'); st.id = 'twbo-css'; st.textContent = CSS; document.head.appendChild(st);
  }
  const layer = document.createElement('div');
  layer.className = 'twbo-layer';
  document.body.appendChild(layer);
  const place = () => {
    const r = canvas.getBoundingClientRect();
    layer.style.left = r.left + 'px'; layer.style.top = r.top + 'px';
    layer.style.width = r.width + 'px'; layer.style.height = r.height + 'px';
  };
  place();

  // ---- labels ----
  const labels = new Map();      // id -> {el, x, y, shown, text}
  function label(id) {
    let l = labels.get(id);
    if (!l) {
      const el = document.createElement('div'); el.className = 'twbo-label'; layer.appendChild(el);
      l = { el, x: -1e4, y: -1e4, shown: false, text: '', color: '' };
      labels.set(id, l);
    }
    return l;
  }
  function showLabel(id, text, color, x, y) {
    const l = label(id);
    if (l.text !== text) { l.text = text; l.el.textContent = text; }
    if (l.color !== color) { l.color = color; l.el.style.color = color; }
    if (!l.shown) { l.shown = true; l.el.style.display = 'block'; }
    if (Math.abs(l.x - x) > 0.4 || Math.abs(l.y - y) > 0.4) {
      l.x = x; l.y = y;
      l.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
    }
  }
  function hideLabel(id) {
    const l = labels.get(id);
    if (l && l.shown) { l.shown = false; l.el.style.display = 'none'; }
  }
  function removeLabel(id) {
    const l = labels.get(id);
    if (l) { l.el.remove(); labels.delete(id); }
  }

  // ---- popups (pool) ----
  const pops = [];
  for (let i = 0; i < 18; i++) {
    const el = document.createElement('div'); el.className = 'twbo-pop'; layer.appendChild(el);
    pops.push({ el, t: -1, dur: 0.7, p: [0, 0, 0], active: false, jx: 0, rise: 40 });
  }
  /** kind 'dmg' = small damage number with a random sideways drift (levendiger, 6 Dec). */
  function popup(text, worldP, color = '#fff', dur = 0.7, kind = '') {
    let best = pops[0];
    for (const p of pops) { if (!p.active) { best = p; break; } if (p.t > best.t) best = p; }
    best.active = true; best.t = 0; best.dur = dur;
    best.el.className = kind === 'dmg' ? 'twbo-pop dmg' : 'twbo-pop';
    best.jx = kind === 'dmg' ? (Math.random() - 0.5) * 50 : 0; best.rise = kind === 'dmg' ? 55 : 40;
    best.p[0] = worldP[0]; best.p[1] = worldP[1]; best.p[2] = worldP[2];
    best.el.textContent = text; best.el.style.color = color; best.el.style.display = 'block';
  }
  /** project(p, out) -> visible:boolean, out = {x,y} CSS px. */
  function updatePops(dt, project, out) {
    for (const p of pops) {
      if (!p.active) continue;
      p.t += dt;
      if (p.t >= p.dur || !project(p.p, out)) { p.active = false; p.el.style.display = 'none'; continue; }
      const k = p.t / p.dur;
      const s = k < 0.15 ? 0.6 + k / 0.15 * 0.6 : 1.2 - Math.min(0.2, (k - 0.15) * 0.6);
      p.el.style.opacity = k < 0.6 ? '1' : String(1 - (k - 0.6) / 0.4);
      p.el.style.transform = `translate(${(out.x + p.jx * k).toFixed(1)}px,${(out.y - p.rise * k).toFixed(1)}px) translate(-50%,-100%) scale(${s.toFixed(3)})`;
    }
  }

  // ---- F3 stats overlay ----
  const f3 = document.createElement('div'); f3.className = 'twbo-f3';
  const f3text = document.createElement('div');
  const graph = document.createElement('canvas'); graph.width = 240; graph.height = 70;
  graph.style.display = 'block'; graph.style.marginTop = '4px';
  f3.append(f3text, graph); document.body.appendChild(f3);
  const g2 = graph.getContext('2d');
  let f3on = false;
  function drawF3(ring, head, count, statsObj, extra) {
    if (!f3on) return;
    f3text.textContent = `${statsObj.fps.toFixed(0)} fps avg  ${statsObj.low1.toFixed(0)} 1%-low  ${statsObj.frameMs.toFixed(2)} ms${extra ? '  ' + extra : ''}`;
    const W = graph.width, H = graph.height;
    g2.clearRect(0, 0, W, H);
    // guide lines at 16.7 ms (60 fps) and 33.3 ms (30 fps); scale: 40 ms = full height
    g2.fillStyle = '#ffffff22'; g2.fillRect(0, H - H * 16.7 / 40, W, 1); g2.fillRect(0, H - H * 33.3 / 40, W, 1);
    const n = Math.min(count, W);
    for (let i = 0; i < n; i++) {
      const dt = ring[(head - 1 - i + ring.length) % ring.length];
      const h = Math.min(H, H * dt / 40);
      g2.fillStyle = dt > 33.4 ? '#ff6b5e' : dt > 17.5 ? '#ffd24c' : '#6be08a';
      g2.fillRect(W - 1 - i, H - h, 1, h);
    }
  }

  return {
    layer, place, showLabel, hideLabel, removeLabel, popup, updatePops, drawF3,
    get f3() { return f3on; },
    set f3(v) { f3on = !!v; f3.style.display = f3on ? 'block' : 'none'; },
    dispose() { layer.remove(); f3.remove(); },
  };
}
