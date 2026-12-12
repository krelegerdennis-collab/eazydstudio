// Outbreak input v2 (0.3, shoulder camera): keyboard+mouse (pointer lock), gamepad, (touch stub) -> cmd in WORLD directions.
// Written by Claude (AI), 5 Dec 2026. DOM-only module, no three.js dependency.
//
//   const input = createInput(canvas);
//   const frame = view.cameraFrame(input.pointer);   // view pulls the look deltas (input.pointer.takeLook) and fills the frame
//   const cmd = input.sample(frame, team);           // { move, aim, pitch, aimDist, fire, dash, jump, seq, outOfRange }
//   v5: with `team` the shot is gravity-compensated (bots.solveAim, low arc) so a lobbed projectile lands on the
//   point under the crosshair; outOfRange = true when that point cannot be reached (lifetime or +-pitchMax).
//
// cameraFrame (v2) = { up:[x,y,z] planet normal at the player, forward:[x,y,z] camera yaw (tangent), right:[x,y,z],
//   camPitch (rad), radius R, muzzleWorld:[x,y,z], muzzleOffset (u), pitchMax (rad),
//   crosshairTarget:[x,y,z] | null (3D point under the screen centre within ~40 u), playerScreen:{x,y},
//   lift (u, own jump height), eyeHeight (u) }
//
// v4 convergence (docs/sim-api.md "v4: fysica en wapens"): the crosshair hit point is turned into surface coordinates
// around the own position: arc = geodesic distance to its foot point, dh = hit height - (eyeHeight + jump height);
// aimDist = hypot(arc, dh), pitch = atan2(dh, arc) (clamped), aim = tangent toward the foot point. The sim then flies the
// projectile from the muzzle (right of the body) through that point. The view gives a virtual point on the ray at
// ~projectile range when the ray hits nothing (sky); without any target: aimDist 90 and the camera pitch (contract).
//
// Mouse: first click on the canvas locks the pointer (that click never fires). Esc releases (browser).
// Mouse movement only turns the camera while locked.
import { get as getSetting, set as setSetting } from './render/settings.js';
import { CONFIG } from './config.js';
import { weaponFor } from './sim.js';
import { solveAim } from './bots.js';      // v5: same gravity compensation as the bots (DOM-free, read-only use)

export const DEFAULT_BINDINGS = Object.freeze({
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  fire: ['Mouse0', 'KeyJ'],          // 'MouseN' = mouse button N
  dash: ['ShiftLeft', 'ShiftRight'],
  od: ['KeyQ'],                      // 10 Dec K1 overdrive
  padOd: [3],                        // Y
  skill: ['KeyE'],                   // 10 Dec C3 race skill
  padSkill: [2],                     // X
  padPerk: [14, 12, 15],             // 10 Dec K3: d-pad left / up / right = perk 1 / 2 / 3
  perk1: ['Digit1'], perk2: ['Digit2'], perk3: ['Digit3'],   // 10 Dec K3 perk choice
  jump: ['Space'],                   // BESLISSING Dennis 5 dec: jump on Space, dash on Shift
  // gamepad (standard mapping button indices)
  padFire: [7, 5],                   // RT, R1
  padZoom: [6],                      // LT: 9 Dec S2 light zoom (Mouse2 = right mouse button on pc)
  padDash: [4, 1],                   // LB, B
  padJump: [0],                      // A
  padMoveDeadzone: 0.2,
  padAimDeadzone: 0.15,              // right stick (camera look)
});

/** 11 Dec mobile: a touch screen without a fine pointer (phones, tablets). */
export const IS_TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && (navigator.maxTouchPoints || 0) > 0;

export const LOOK = {
  radPerPx: 0.0022,       // mouse: radians per pixel at sensitivity 1
  padRadPerSec: 3.0,      // right stick full tilt: radians per second at sensitivity 1
  padPitchFactor: 0.7,    // vertical stick speed relative to horizontal
  maxEventPx: 300,        // ignore single mouse events larger than this (browser lock glitches)
};

const SETTINGS_KEY = 'bindings';
/** v4: convergence distance (u) when the crosshair ray hits nothing (contract: 90 = the sim's maximum). */
export const AIM_FAR = 90;

function mergeBindings(b) {
  const out = {};
  for (const k of Object.keys(DEFAULT_BINDINGS)) {
    const v = b && b[k] !== undefined ? b[k] : DEFAULT_BINDINGS[k];
    out[k] = Array.isArray(v) ? v.slice() : v;
  }
  return out;
}

function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

/** Project v onto the tangent plane of unit normal n, normalise into out. Returns false if ~0. */
function tangentInto(out, n, v) {
  const d = dot3(n, v);
  const x = v[0] - n[0] * d, y = v[1] - n[1] * d, z = v[2] - n[2] * d;
  const l = Math.hypot(x, y, z);
  if (l < 1e-6) return false;
  out[0] = x / l; out[1] = y / l; out[2] = z / l;
  return true;
}

/** Radial deadzone with rescale so the output starts at 0 just outside the zone. Writes into out, returns false in the zone. */
function deadzone(x, y, dz, out) {
  const m = Math.hypot(x, y);
  if (m < dz) return false;
  const k = Math.min(1, (m - dz) / (1 - dz)) / m;
  out[0] = x * k; out[1] = y * k;
  return true;
}

export function createInput(canvas) {
  let bindings = mergeBindings(getSetting(SETTINGS_KEY, null));
  let sens = +getSetting('mouseSens', 1) || 1;
  let invertY = !!getSetting('invertY', false);
  const held = new Set();          // KeyboardEvent.code values and 'MouseN'
  let lookX = 0, lookY = 0;        // accumulated mouse px since the last takeLook
  let lastLookAt = 0;
  let lockEnabled = true;
  let swallowUp = -1;              // mouse button whose release belongs to the lock click
  const look = { yaw: 0, pitch: 0 };
  const touchAssist = { on: false, yaw: 0, pitch: 0 };          // 12 Dec mobile aim help (see takeLook)
  const TOUCH_ASSIST = { pull: 5, pitchShare: 0.6 };            // pull = 1/s toward the target, pitch pulled a bit softer
  const stick = [0, 0];

  const pointer = {
    x: 0, y: 0, inside: false,     // canvas-relative CSS px (only meaningful when not locked)
    locked: false,
    /** Called by view.cameraFrame once per frame: radians to turn since the last call (yaw + = right, pitch + = up). */
    takeLook() {
      const now = performance.now();
      const dt = lastLookAt ? Math.min(0.1, (now - lastLookAt) / 1000) : 0;
      lastLookAt = now;
      look.yaw = lookX * LOOK.radPerPx * sens * lookScale;   // 9 Dec S2: slower while zoomed in
      look.pitch = -lookY * LOOK.radPerPx * sens * lookScale * (invertY ? -1 : 1);
      lookX = lookY = 0;
      // 12 Dec mobile (Dennis: 'mikken en lopen tegelijk maakt het onspeelbaar'): touch aim help pulls the camera
      // toward the enemy nearest the crosshair (set by main.js from view.crosshairInfo each frame)
      if (touch.enabled && touchAssist.on && dt > 0) {
        const k = Math.min(1, TOUCH_ASSIST.pull * dt);
        look.yaw += touchAssist.yaw * k;
        look.pitch += touchAssist.pitch * k * TOUCH_ASSIST.pitchShare;
      }
      const pad = readPad();
      if (pad && deadzone(pad.axes[2] || 0, pad.axes[3] || 0, bindings.padAimDeadzone, stick)) {
        mode = 'pad';
        // slight response curve: precise small movements, fast turns at full tilt
        const cx = stick[0] * Math.abs(stick[0]), cy = stick[1] * Math.abs(stick[1]);
        look.yaw += cx * LOOK.padRadPerSec * sens * lookScale * dt;
        look.pitch += -cy * LOOK.padRadPerSec * LOOK.padPitchFactor * sens * lookScale * dt * (invertY ? -1 : 1);
      }
      return look;
    },
  };
  let mode = 'kbm';
  let seq = 0;
  // 9 Dec S2 light zoom: right mouse button (tracked with mousedown/up: a second button pressed while the first is
  // held fires no pointerdown) or LT; lookScale (set by main from the current zoom) slows the look while zoomed in
  let zoomMouse = false, lookScale = 1;
  const onZoomDown = (e) => { if (e.button === 2) { zoomMouse = true; e.preventDefault(); } };
  const onZoomUp = (e) => { if (e.button === 2) zoomMouse = false; };
  canvas.addEventListener('mousedown', onZoomDown);
  addEventListener('mouseup', onZoomUp);
  let padIndex = -1;
  let padIgnoreUntil = 0;          // ms; ignore pad buttons that were held during blur

  const anyHeld = (action) => { for (const c of bindings[action]) if (held.has(c)) return true; return false; };
  const gameCodes = () => new Set([...bindings.up, ...bindings.down, ...bindings.left, ...bindings.right, ...bindings.fire, ...bindings.dash, ...bindings.jump, ...bindings.od, ...bindings.skill, ...bindings.perk1, ...bindings.perk2, ...bindings.perk3]);
  let codes = gameCodes();

  const isLocked = () => document.pointerLockElement === canvas;
  function requestLock() {
    if (!canvas.requestPointerLock || isLocked()) return;
    // every promise is caught: a refused lock (embeds, too soon after Esc) must not log 'Uncaught (in promise)'
    const plain = () => {
      try { const p2 = canvas.requestPointerLock(); if (p2 && p2.catch) p2.catch(() => onLockError()); } catch (e) { onLockError(); }
    };
    try {
      const p = canvas.requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(plain);            // unadjustedMovement unsupported -> retry without options
    } catch (e) { plain(); }
  }

  function onKeyDown(e) {
    if (e.repeat) return;
    if (codes.has(e.code)) {
      held.add(e.code); mode = 'kbm';
      // keep the page from scrolling / buttons from activating on space and arrows
      if (e.target === document.body || e.target === canvas || e.target === document.documentElement) e.preventDefault();
    }
  }
  function onKeyUp(e) { held.delete(e.code); }
  function updatePointer(e) {
    const r = canvas.getBoundingClientRect();
    pointer.x = e.clientX - r.left; pointer.y = e.clientY - r.top;
    pointer.inside = pointer.x >= 0 && pointer.y >= 0 && pointer.x <= r.width && pointer.y <= r.height;
  }
  // fallback when the browser refuses pointer lock (e.g. some embeds, or a relock too soon after Esc):
  // then clicks fire normally and moving the mouse with a button held turns the camera (lead fix 0.3)
  let lockFailedAt = -1e9;
  const lockUnavailable = () => !canvas.requestPointerLock || performance.now() - lockFailedAt < 3000;
  function onLockError() { lockFailedAt = performance.now(); swallowUp = -1; }
  function onMouseMove(e) {
    if (!pointer.locked && lockUnavailable() && e.buttons) {
      lookX += e.movementX || 0; lookY += e.movementY || 0; mode = 'kbm';
    }
    if (pointer.locked) {
      const dx = e.movementX || 0, dy = e.movementY || 0;
      if (Math.abs(dx) > LOOK.maxEventPx || Math.abs(dy) > LOOK.maxEventPx) return;
      lookX += dx; lookY += dy; mode = 'kbm';
    } else updatePointer(e);
  }
  function onPointerDown(e) {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    mode = 'kbm';
    if (!pointer.locked) {
      updatePointer(e);
      if (lockEnabled && !lockUnavailable()) { requestLock(); swallowUp = e.button; e.preventDefault(); return; }   // the lock click never fires
    }
    held.add('Mouse' + e.button);
  }
  function onPointerUp(e) {
    if (e.button === swallowUp) { swallowUp = -1; return; }
    held.delete('Mouse' + e.button);
  }
  function onLockChange() {
    pointer.locked = isLocked();
    lookX = lookY = 0;
    if (!pointer.locked) { for (const c of [...held]) if (c.startsWith('Mouse')) held.delete(c); }
  }
  function onContextMenu(e) { e.preventDefault(); }
  function clearAll() {
    held.clear(); zoomMouse = false;
    lookX = lookY = 0;
    padIgnoreUntil = performance.now() + 150;
  }
  function onVisibility() { if (document.hidden) clearAll(); }

  addEventListener('keydown', onKeyDown);
  addEventListener('keyup', onKeyUp);
  addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('pointerdown', onPointerDown);
  addEventListener('pointerup', onPointerUp);
  addEventListener('pointercancel', clearAll);
  canvas.addEventListener('contextmenu', onContextMenu);
  addEventListener('blur', clearAll);
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('pointerlockchange', onLockChange);
  document.addEventListener('pointerlockerror', onLockError);

  // ---- gamepad ----
  function readPad() {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    if (padIndex >= 0 && pads[padIndex] && pads[padIndex].connected) return pads[padIndex];
    for (let i = 0; i < pads.length; i++) if (pads[i] && pads[i].connected) { padIndex = i; return pads[i]; }
    padIndex = -1;
    return null;
  }
  const btn = (pad, i) => { const b = pad.buttons[i]; return !!b && (b.pressed || b.value > 0.5); };

  // ---- touch (11 Dec mobile version, Dennis: 'Er moet een mobile version komen voor de jam') ----
  // Left half: a floating move stick (appears where the thumb lands). Right half: drag to look. Buttons on the
  // right: FIRE (hold = keep firing, dragging from it also turns the camera), JUMP, DASH, Q (overdrive), E (skill),
  // ZOOM (hold). Portrait shows a 'turn your phone' card. All DOM lives in this module (own <style>), so main only
  // calls touch.setActive(inGame).
  const touch = createTouch();
  function createTouch() {
    const api = { supported: IS_TOUCH, enabled: false, move: [0, 0], held: new Set(), setActive() {}, showPerks() {} };
    if (!IS_TOUCH || typeof document === 'undefined') return api;
    document.documentElement.classList.add('twb-touch');
    const st = document.createElement('style');
    st.textContent = `
.tc-root { position: fixed; inset: 0; z-index: 40; pointer-events: none; user-select: none; -webkit-user-select: none; touch-action: none; }
.tc-root.off .tc-ctl { display: none; }
.tc-zone { position: absolute; top: 0; bottom: 0; pointer-events: auto; touch-action: none; }
.tc-zl { left: 0; width: 45%; } .tc-zr { right: 0; width: 55%; }
.tc-base { position: absolute; width: 120px; height: 120px; margin: -60px 0 0 -60px; border-radius: 50%; border: 2px solid #ffffff55; background: #0004; display: none; }
.tc-knob { position: absolute; left: 50%; top: 50%; width: 52px; height: 52px; margin: -26px 0 0 -26px; border-radius: 50%; background: #ffffffaa; }
.tc-btn { position: absolute; pointer-events: auto; touch-action: none; border-radius: 50%; display: flex; align-items: center; justify-content: center;
  font: 900 14px/1 system-ui, sans-serif; color: #fff; background: #0007; border: 2px solid #ffffff88; text-shadow: 0 1px 2px #000; }
.tc-btn.on { background: #ffffff55; transform: scale(.94); }
.tc-fire { width: 92px; height: 92px; right: max(24px, env(safe-area-inset-right)); bottom: 34px; font-size: 16px; border-color: #ff8a65; background: #ff57224d; }
.tc-jump { width: 64px; height: 64px; right: calc(max(24px, env(safe-area-inset-right)) + 104px); bottom: 22px; }
.tc-dash { width: 60px; height: 60px; right: calc(max(24px, env(safe-area-inset-right)) + 14px); bottom: 140px; }
.tc-od   { width: 52px; height: 52px; right: calc(max(24px, env(safe-area-inset-right)) + 92px); bottom: 108px; font-size: 16px; border-color: #ffd54f; }
.tc-sk   { width: 52px; height: 52px; right: calc(max(24px, env(safe-area-inset-right)) + 170px); bottom: 92px; font-size: 16px; border-color: #80deea; }
.tc-perk { width: 64px; height: 64px; top: 38%; font-size: 15px; border-color: #b388ff; background: #4a148c88; display: none; }
.tc-root.perks .tc-perk { display: flex; }
.tc-p1 { left: calc(50% - 110px); } .tc-p2 { left: calc(50% - 32px); } .tc-p3 { left: calc(50% + 46px); }
.tc-btn .tc-ic { width: 66%; height: 66%; pointer-events: none; filter: drop-shadow(0 1px 2px #000); }
.tc-btn.has-ic { font-size: 0 !important; }
.tc-zoom { width: 52px; height: 52px; right: calc(max(24px, env(safe-area-inset-right)) + 4px); bottom: 214px; font-size: 12px; }
.tc-rot { position: absolute; inset: 0; z-index: 5; display: none; align-items: center; justify-content: center; flex-direction: column; gap: 14px;
  background: #0b1020ee; color: #fff; font: 800 20px/1.3 system-ui, sans-serif; text-align: center; pointer-events: auto; padding: 24px; }
.tc-rot b { font-size: 54px; display: block; transform: rotate(90deg); }
@media (orientation: portrait) { .tc-rot { display: flex; } }`;
    document.head.appendChild(st);
    const root = document.createElement('div'); root.className = 'tc-root off';
    const mk = (cls, txt, parent = root) => { const e = document.createElement('div'); e.className = cls; if (txt) e.textContent = txt; parent.appendChild(e); return e; };
    const zl = mk('tc-zone tc-zl tc-ctl'), zr = mk('tc-zone tc-zr tc-ctl');
    const base = mk('tc-base', '', zl), knob = mk('tc-knob', '', base);
    const BTN = [['fire', 'tc-fire', 'FIRE'], ['jump', 'tc-jump', 'JUMP'], ['dash', 'tc-dash', 'DASH'], ['od', 'tc-od', 'Q'], ['skill', 'tc-sk', 'E'], ['zoom', 'tc-zoom', 'ZOOM'], ['perk1', 'tc-perk tc-p1', '1'], ['perk2', 'tc-perk tc-p2', '2'], ['perk3', 'tc-perk tc-p3', '3']];   // 12 Dec: perk choice by tap
    const rot = mk('tc-rot');
    mk('', '\u{1F4F1}', rot).outerHTML = '<b>\u{1F4F1}</b>';
    mk('', 'Turn your phone sideways to play', rot);
    document.body.appendChild(root);

    let moveId = -1, mx0 = 0, my0 = 0;
    const R = 50;   // stick radius in px
    const MIN_PRESS = 150;   // ms
    zl.addEventListener('pointerdown', (e) => {
      if (moveId !== -1) return;
      moveId = e.pointerId; mx0 = e.clientX; my0 = e.clientY;
      base.style.left = mx0 + 'px'; base.style.top = my0 + 'px'; base.style.display = 'block';
      knob.style.transform = ''; api.move[0] = api.move[1] = 0; mode = 'touch';
      try { zl.setPointerCapture(e.pointerId); } catch (_) { /* old browsers */ }
      e.preventDefault();
    });
    zl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== moveId) return;
      let dx = e.clientX - mx0, dy = e.clientY - my0;
      const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const k = Math.hypot(dx, dy) / R < 0.12 ? 0 : 1;   // small deadzone
      api.move[0] = k * dx / R; api.move[1] = k * -dy / R;
    });
    const endMove = (e) => { if (e.pointerId !== moveId) return; moveId = -1; api.move[0] = api.move[1] = 0; base.style.display = 'none'; };
    zl.addEventListener('pointerup', endMove); zl.addEventListener('pointercancel', endMove);

    // look: any number of fingers on the right zone or on FIRE; each finger turns by its own movement
    const lookIds = new Map();   // pointerId -> [lastX, lastY]
    const TOUCH_LOOK = 2.0;      // touch px are bigger than mouse px: turn faster per px
    const lookDown = (e) => { lookIds.set(e.pointerId, [e.clientX, e.clientY]); mode = 'touch'; };
    const lookMove = (e) => {
      const p = lookIds.get(e.pointerId); if (!p) return;
      lookX += (e.clientX - p[0]) * TOUCH_LOOK; lookY += (e.clientY - p[1]) * TOUCH_LOOK;
      p[0] = e.clientX; p[1] = e.clientY;
    };
    const lookUp = (e) => { lookIds.delete(e.pointerId); };
    zr.addEventListener('pointerdown', (e) => { lookDown(e); try { zr.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault(); });
    zr.addEventListener('pointermove', lookMove); zr.addEventListener('pointerup', lookUp); zr.addEventListener('pointercancel', lookUp);

    // 12 Dec: icons from assets/ui (Nano Banana) when tools/ui_server.py listed them in index.json; the text stays as fallback
    const IC = { fire: 'touch_fire', jump: 'touch_jump', dash: 'touch_dash', od: 'touch_overdrive', skill: 'touch_skill', zoom: 'touch_zoom', perk1: 'perk_dmg', perk2: 'perk_fire', perk3: 'perk_hp' };
    const icBase = new URL('../assets/ui/', import.meta.url).href;
    const icList = fetch(icBase + 'index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
    for (const [act, cls, txt] of BTN) {
      const b = mk('tc-btn tc-ctl ' + cls, txt);
      b.setAttribute('aria-label', txt);
      icList.then((have) => {
        if (!have.includes(IC[act])) return;
        const i = document.createElement('img'); i.className = 'tc-ic'; i.alt = ''; i.draggable = false;
        i.onload = () => b.classList.add('has-ic'); i.src = icBase + IC[act] + '.webp'; b.appendChild(i);
      });
      const ids = new Set();
      b.addEventListener('pointerdown', (e) => {
        ids.add(e.pointerId); api.held.add(act); b.classList.add('on'); mode = 'touch';
        if (act === 'fire') lookDown(e);
        try { b.setPointerCapture(e.pointerId); } catch (_) {}
        e.preventDefault();
      });
      if (act === 'fire') b.addEventListener('pointermove', lookMove);
      // a quick tap can fall between two 30 Hz samples: keep every press for at least MIN_PRESS ms
      let downAt = 0;
      b.addEventListener('pointerdown', () => { downAt = performance.now(); });
      const release = () => { if (!ids.size) { api.held.delete(act); b.classList.remove('on'); } };
      const up = (e) => {
        if (!ids.delete(e.pointerId)) return;
        if (act === 'fire') lookUp(e);
        const left = MIN_PRESS - (performance.now() - downAt);
        if (left > 0) setTimeout(release, left); else release();
      };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    }
    // no browser gestures (pinch zoom, double-tap zoom, pull to refresh) while playing
    root.addEventListener('touchstart', (e) => { if (api.enabled) e.preventDefault(); }, { passive: false });

    api.setActive = (on) => {
      on = !!on;
      if (api.enabled === on) return;
      api.enabled = on; root.classList.toggle('off', !on);
      if (!on) { root.classList.remove('perks'); api.held.clear(); api.move[0] = api.move[1] = 0; moveId = -1; lookIds.clear(); base.style.display = 'none'; for (const b of root.querySelectorAll('.tc-btn')) b.classList.remove('on'); }
    };
    /** 12 Dec: show the three perk buttons while a perk offer is open (main calls this with hud.perkOffer). */
    api.showPerks = (on) => { root.classList.toggle('perks', !!on); if (!on) for (const k of ['perk1', 'perk2', 'perk3']) api.held.delete(k); };
    return api;
  }

  const lm = [0, 0];
  /**
   * sample(cameraFrame) -> cmd. Call once per client tick; seq increases by 1 each call.
   * Returns a fresh object (safe to store for reconciliation / send over the wire).
   */
  function sample(f, team = -1) {
    const up = f.up, fw = f.forward, rt = f.right;
    let mx = 0, my = 0;   // x = right, y = forward (camera yaw)
    if (anyHeld('right')) mx += 1;
    if (anyHeld('left')) mx -= 1;
    if (anyHeld('up')) my += 1;
    if (anyHeld('down')) my -= 1;
    let fire = anyHeld('fire'), dash = anyHeld('dash'), jump = anyHeld('jump'), od = anyHeld('od'), skill = anyHeld('skill');
    let perk = anyHeld('perk1') ? 1 : anyHeld('perk2') ? 2 : anyHeld('perk3') ? 3 : 0;

    if (touch.enabled) {   // 11 Dec mobile: stick + buttons
      mx += touch.move[0]; my += touch.move[1];
      const h = touch.held;
      fire = fire || h.has('fire'); dash = dash || h.has('dash'); jump = jump || h.has('jump');
      od = od || h.has('od'); skill = skill || h.has('skill');
      if (!perk) perk = h.has('perk1') ? 1 : h.has('perk2') ? 2 : h.has('perk3') ? 3 : 0;
    }
    const pad = readPad();
    if (pad) {
      const hasMove = deadzone(pad.axes[0] || 0, pad.axes[1] || 0, bindings.padMoveDeadzone, lm);
      const padBtns = performance.now() > padIgnoreUntil;
      const pFire = padBtns && bindings.padFire.some((i) => btn(pad, i));
      const pDash = padBtns && bindings.padDash.some((i) => btn(pad, i));
      const pJump = padBtns && bindings.padJump.some((i) => btn(pad, i));
      if (hasMove || pFire || pDash || pJump) mode = 'pad';
      if (hasMove) { mx += lm[0]; my -= lm[1]; }
      fire = fire || pFire; dash = dash || pDash; jump = jump || pJump;
      od = od || (padBtns && bindings.padOd.some((i) => btn(pad, i)));
      skill = skill || (padBtns && bindings.padSkill.some((i) => btn(pad, i)));
      if (!perk && padBtns) { const pp = bindings.padPerk || []; for (let i = 0; i < pp.length && i < 3; i++) if (btn(pad, pp[i])) { perk = i + 1; break; } }
    }

    // move: world direction from the camera yaw, length <= 1 (W = where you look)
    let move = [rt[0] * mx + fw[0] * my, rt[1] * mx + fw[1] * my, rt[2] * mx + fw[2] * my];
    const ml = Math.hypot(move[0], move[1], move[2]);
    if (ml < 1e-6) move = [0, 0, 0];
    else if (ml > 1) move = [move[0] / ml, move[1] / ml, move[2] / ml];

    // v4 convergence: aim, pitch and aimDist toward the 3D point under the crosshair (see header)
    const aim = [fw[0], fw[1], fw[2]];
    const pMax = f.pitchMax != null ? f.pitchMax : 0.6;
    let pitch = f.camPitch || 0, aimDist = AIM_FAR, outOfRange = false;
    const T = f.crosshairTarget, R = f.radius;
    if (T && R > 0) {
      const lT = Math.hypot(T[0], T[1], T[2]);
      const c = Math.max(-1, Math.min(1, dot3(up, T) / lT));
      const arc = R * Math.acos(c);
      const dh = (lT - R) - ((f.eyeHeight != null ? f.eyeHeight : 1.25) + (f.lift || 0));
      if (arc > 1e-3 && tangentInto(aim, up, T) && aim[0] * fw[0] + aim[1] * fw[1] + aim[2] * fw[2] > 0.5) {
        aimDist = Math.hypot(arc, dh);
        pitch = Math.atan2(dh, arc);
        // v5: gravity compensation (lead decision: option 1). Raise the aim point so the arc lands on T.
        const W = team >= 0 ? weaponFor(team, CONFIG) : null;
        if (W && W.gravity > 0) {
          const lift = f.lift || 0, P = CONFIG.player;
          const eyeH = (f.eyeHeight != null ? f.eyeHeight : P.eyeHeight) + lift, muzzleH = P.muzzleHeight + lift;
          const hd = Math.max(0.3, Math.hypot(arc - (P.muzzleForward || 0), P.muzzleRight || 0));   // muzzle -> target (horizontal)
          const sol = solveAim(W, hd, lT - R, muzzleH, eyeH);
          // the raised aim point (height t2 at hd from the muzzle), expressed from pl.p at the full arc (sim frame)
          const t2 = eyeH + sol.aimDist * Math.sin(sol.pitch);
          const p2 = Math.atan2(t2 - eyeH, arc);
          if (p2 === p2) { pitch = p2; aimDist = Math.hypot(arc, t2 - eyeH); }
          outOfRange = !f.crosshairSky && (!(sol.tof <= W.lifetime) || Math.abs(pitch) > pMax || !(p2 === p2));
        }
      } else if (arc > 1e-3) {
        // the point under the crosshair lies beside or behind the body (camera offset, steep look down, own shoulder):
        // never turn the character toward the camera; keep facing where the camera looks (fix after Dennis' report)
        aim[0] = fw[0]; aim[1] = fw[1]; aim[2] = fw[2];
        aimDist = Math.max(1, Math.hypot(arc, dh)); pitch = Math.atan2(dh, Math.max(arc, 1));
      } else { aim[0] = fw[0]; aim[1] = fw[1]; aim[2] = fw[2]; aimDist = Math.max(1, Math.abs(dh)); pitch = dh < 0 ? -pMax : pMax; }
    }
    if (!(pitch === pitch)) pitch = 0;   // NaN guard: a NaN pitch invalidates the whole cmd on the server
    if (!(aimDist === aimDist)) aimDist = AIM_FAR;
    pitch = Math.max(-pMax, Math.min(pMax, pitch));
    aimDist = Math.max(1, Math.min(AIM_FAR, aimDist));

    return { move, aim, pitch, aimDist, fire, dash, jump, od, skill, perk, seq: ++seq, outOfRange };
  }

  return {
    sample,
    pointer,
    get mode() { return mode; },
    get locked() { return pointer.locked; },
    /** Allow/deny locking on canvas click (e.g. false while a menu is open). Turning it off releases the lock. */
    get lockEnabled() { return lockEnabled; },
    set lockEnabled(v) { lockEnabled = !!v; if (!lockEnabled && pointer.locked) document.exitPointerLock(); },
    requestLock,
    unlock() { if (pointer.locked) document.exitPointerLock(); },
    /** 9 Dec S2: zoom button held (right mouse button or the pad's LT). */
    get zoomHeld() {
      if (zoomMouse) return true;
      if (touch.enabled && touch.held.has('zoom')) return true;
      const pad = readPad();
      return !!pad && performance.now() > padIgnoreUntil && bindings.padZoom.some((i) => btn(pad, i));
    },
    /** 9 Dec S2: look speed multiplier (1 = normal); main sets 1 / zoom so the aim moves the same on screen. */
    setLookScale(k) { lookScale = Math.max(0.2, Math.min(1, +k || 1)); },
    get sensitivity() { return sens; },
    setSensitivity(v) { sens = Math.min(5, Math.max(0.1, +v || 1)); setSetting('mouseSens', sens); },
    get invertY() { return invertY; },
    setInvertY(v) { invertY = !!v; setSetting('invertY', invertY); },
    get bindings() { return mergeBindings(bindings); },
    /** setBindings(partial): merge, persist via settings, re-index keys. */
    setBindings(obj) {
      bindings = mergeBindings({ ...bindings, ...(obj || {}) });
      codes = gameCodes();
      setSetting(SETTINGS_KEY, bindings);
      held.clear();
    },
    resetBindings() { bindings = mergeBindings(null); codes = gameCodes(); setSetting(SETTINGS_KEY, null); },
    clear: clearAll,
    touch,
    /** 12 Dec mobile: aim-help target from view.crosshairInfo (assistOn, assistYaw/assistPitch in rad); touch only. */
    setTouchAssist(ci) { touchAssist.on = !!(ci && ci.assistOn); if (touchAssist.on) { touchAssist.yaw = ci.assistYaw; touchAssist.pitch = ci.assistPitch; } },
    dispose() {
      removeEventListener('keydown', onKeyDown);
      removeEventListener('keyup', onKeyUp);
      removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      removeEventListener('pointerup', onPointerUp);
      removeEventListener('pointercancel', clearAll);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('mousedown', onZoomDown); removeEventListener('mouseup', onZoomUp);
      removeEventListener('blur', clearAll);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('pointerlockchange', onLockChange);
      document.removeEventListener('pointerlockerror', onLockError);
      if (pointer.locked) document.exitPointerLock();
      held.clear();
    },
  };
}
