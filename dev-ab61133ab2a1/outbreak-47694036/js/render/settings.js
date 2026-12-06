// Outbreak client settings: tiny get/set store. Written by Claude (AI), 5 Dec 2026.
// localStorage when it works, an in-memory map otherwise (private mode, file://, Electron without storage).
// Swap the backend later (e.g. Electron/Steam cloud) by replacing load/save only.

const PREFIX = 'twbo.';
const mem = new Map();

function load(key) {
  try {
    const raw = globalThis.localStorage && globalThis.localStorage.getItem(PREFIX + key);
    if (raw != null) return JSON.parse(raw);
  } catch (e) { /* storage blocked or bad JSON: fall through */ }
  return mem.has(key) ? mem.get(key) : undefined;
}

function save(key, value) {
  mem.set(key, value);
  try { globalThis.localStorage && globalThis.localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch (e) { /* ignore */ }
}

/** get(key, fallback): stored value or fallback. */
export function get(key, fallback) {
  const v = load(key);
  return v === undefined ? fallback : v;
}

/** set(key, value): store a JSON-serialisable value. */
export function set(key, value) { save(key, value); }

/** remove(key): forget a stored value (blok C: legacy duplicate keys). */
export function remove(key) {
  mem.delete(key);
  try { globalThis.localStorage && globalThis.localStorage.removeItem(PREFIX + key); } catch (e) { /* ignore */ }
}

export const settings = { get, set, remove };
