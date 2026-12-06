// Outbreak: rank points + tiers (shared by server and client). Written by Claude (AI), 6 Dec.
// Dennis' idea (win +30, loss -10, +1 per kill) with three anti-farm fixes he approved:
//   kills count max KILL_CAP per match, only kills on REAL players count (not bots), only PUBLIC matches count.
// Win = the race you END in wins; +START_BONUS when that is also your start race (25 + 5 = Dennis' +30).
// Leaving before the end: LEAVE. Points never go below 0.
export const RANK = { WIN: 25, START_BONUS: 5, LOSS: -10, KILL: 1, KILL_CAP: 5, LEAVE: -15 };

export const TIERS = [
  { name: 'Bronze',   min: 0,    color: '#c98a52' },
  { name: 'Silver',   min: 100,  color: '#c4d0dc' },
  { name: 'Gold',     min: 300,  color: '#ffd24a' },
  { name: 'Plague',   min: 600,  color: '#7dff6a' },
  { name: 'Outbreak', min: 1000, color: '#ff5ad1' },
];

/** Tier index for a point total. */
export function tierOf(points) {
  let t = 0;
  for (let i = 0; i < TIERS.length; i++) if (points >= TIERS[i].min) t = i;
  return t;
}

/**
 * Points for one finished match.
 * @param {{win:boolean, startRace:boolean, humanKills:number, left:boolean}} r
 * @returns {number} delta (before the floor at 0)
 */
export function matchDelta(r) {
  if (r.left) return RANK.LEAVE;
  const k = Math.min(RANK.KILL_CAP, Math.max(0, r.humanKills | 0)) * RANK.KILL;
  return r.win ? RANK.WIN + (r.startRace ? RANK.START_BONUS : 0) + k : RANK.LOSS + k;
}
