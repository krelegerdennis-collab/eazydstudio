// Outbreak: rank points + tiers (shared by server and client). Written by Claude (AI), 6 Dec; points rule 7 Dec.
// 7 Dec (Dennis: "aan het eind wint iedereen als iedereen in hetzelfde team eindigt" -> chose "plek van startras"):
// your points follow the PLACE of the race you STARTED in (1 = wins, then by how long the race lasted), plus:
//   +STAY when you are still in your start race at the end, +CONV_WIN when you were converted and your new race wins,
//   +1 per real player you took down (max KILL_CAP), +1 per cocoon rescue (max RESCUE_CAP).
// Anti-farm (approved 6 Dec): only kills on REAL players count, only PUBLIC matches count. Leaving early: LEAVE.
// Points never go below 0.
export const RANK = { PLACE: [25, 10, 0, -5, -10], STAY: 5, CONV_WIN: 3, KILL: 1, KILL_CAP: 5, RESCUE: 1, RESCUE_CAP: 3, LEAVE: -15 };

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
 * @param {{place:number, stayed:boolean, win:boolean, humanKills:number, rescues:number, left:boolean}} r
 *   place = 1..5 of your START race, stayed = still in your start race at the end, win = you ended in a winning race
 * @returns {number} delta (before the floor at 0)
 */
export function matchDelta(r) {
  if (r.left) return RANK.LEAVE;
  const P = RANK.PLACE, place = Math.max(1, Math.min(P.length, r.place | 0 || P.length));
  const k = Math.min(RANK.KILL_CAP, Math.max(0, r.humanKills | 0)) * RANK.KILL;
  const res = Math.min(RANK.RESCUE_CAP, Math.max(0, r.rescues | 0)) * RANK.RESCUE;
  const bonus = r.stayed ? RANK.STAY : r.win ? RANK.CONV_WIN : 0;
  return P[place - 1] + bonus + k + res;
}

/** Short breakdown for the result screen: [[label, points], ...] (same rule as matchDelta). */
export function matchBreakdown(r) {
  if (r.left) return [['Left early', RANK.LEAVE]];
  const P = RANK.PLACE, place = Math.max(1, Math.min(P.length, r.place | 0 || P.length));
  const out = [[`Your start race: place ${place}`, P[place - 1]]];
  if (r.stayed) out.push(['Stayed in your start race', RANK.STAY]);
  else if (r.win) out.push(['Your new race won', RANK.CONV_WIN]);
  const k = Math.min(RANK.KILL_CAP, Math.max(0, r.humanKills | 0)), res = Math.min(RANK.RESCUE_CAP, Math.max(0, r.rescues | 0));
  if (k) out.push([`Players taken down (${k})`, k * RANK.KILL]);
  if (res) out.push([`Rescues (${res})`, res * RANK.RESCUE]);
  return out;
}

// ---- 8 Dec ranked (Dennis: "akkoord" on placement matches, rank badge and seasons; matchmaking later) ----
// Every season starts with SEASON.placement placement matches. Until then you are Unranked (no badge, not on the
// leaderboard); your points do count. After the last placement match your points become at least
// placementSeed(hidden MMR), so a strong player does not have to climb from Bronze. A new season halves your points
// (softReset), pulls the hidden MMR a quarter back to the start and asks for new placement matches.
// Season 0 -> 1 (the first season) keeps all points: nobody loses what they earned in the test weeks.
export const SEASON = { id: 1, name: 'Season 1', placement: 5, softReset: 0.5, mmrPull: 0.25, mmrStart: 1000 };
export const UNRANKED = -2;   // tier value for an account still in placement (-1 = guest, no account)
export const UNRANKED_INFO = { name: 'Unranked', min: 0, color: '#8b88a8' };

/** Display info for a tier value (UNRANKED and unknown values give the grey Unranked badge). */
export function tierInfo(t) { return TIERS[t] || UNRANKED_INFO; }

/** Points you get at least after your last placement match, from the hidden MMR (1000 = 0, 1150 = 300, max 600). */
export function placementSeed(mmr) {
  return Math.max(0, Math.min(600, Math.round(((mmr || 0) - SEASON.mmrStart) * 2 / 10) * 10));
}

/** True once an account finished its placement matches in the current season. */
export function isPlaced(row, season = SEASON) { return !!row && row.season === season.id && (row.pm | 0) >= season.placement; }

/** Tier shown for an account row ({points, season, pm}): UNRANKED during placement. */
export function tierFor(row, season = SEASON) { return isPlaced(row, season) ? tierOf(row.points | 0) : UNRANKED; }

/**
 * New values for an account that last played in an older season ({points, mmr, season}), or null when it is current.
 * @returns {{points:number, mmr:number, pm:number, season:number}|null}
 */
export function seasonRoll(row, season = SEASON) {
  if (!row || row.season === season.id) return null;
  const fromReal = (row.season | 0) >= 1;
  const mmr = row.mmr ?? season.mmrStart;
  return {
    points: fromReal ? Math.floor((row.points | 0) * season.softReset) : row.points | 0,
    mmr: fromReal ? mmr + (season.mmrStart - mmr) * season.mmrPull : mmr,
    pm: 0, season: season.id,
  };
}
