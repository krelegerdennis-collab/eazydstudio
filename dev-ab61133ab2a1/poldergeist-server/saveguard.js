// PUT /save/<code>: who may write a save file from outside (the browser's cloud save).
// A hero the server keeps (in memory, or a file marked srv) is never overwritten, and a body may never
// mark itself srv: the server trusts such a file as its own hero (level, gold, roads) when the hero logs in.
// Returns 0 when the write is allowed, else the HTTP status to refuse it with.
function saveRefused(owned, oldText, body) {
  let d; try { d = JSON.parse(body); } catch (e) { return 400; }
  if (!d || typeof d !== 'object' || Array.isArray(d) || !Number.isFinite(d.lvl)) return 400;
  if (Object.hasOwn(d, 'srv')) return 409;
  if (owned) return 409;
  if (oldText != null) { try { const o = JSON.parse(oldText); if (o && o.srv) return 409; } catch (e) {} }
  return 0;
}
module.exports = { saveRefused };
