// Tiny World Builder: Outbreak - all gameplay numbers live here (no magic numbers elsewhere).
// Units: world units (u), seconds (s), angles in radians. Speeds are u/s along the planet surface.
// Values are GDD v1 proposals; the balance sim (tools/bot.js) may tune them.

/** Recursively freeze so no module can mutate the config at runtime. */
function deepFreeze(o) {
  for (const k of Object.keys(o)) {
    if (o[k] && typeof o[k] === 'object') deepFreeze(o[k]);
  }
  return Object.freeze(o);
}

// v4 (blok G): one weapon schema per race; BLASTER = the classic weapon (base of the race weapons below).
// CONFIG.weapons[team] wins over CONFIG.weapon.
const BLASTER = {
  damage: 12.5,          // per projectile hit (players and objects)
  fireCooldown: 0.32,    // s from trigger to the next trigger (a burst must fit in it)
  projectileSpeed: 20,   // u/s (3D speed at the muzzle)
  lifetime: 1.2,         // s
  gravity: 0.5,          // u/s^2 pulling vh down every tick (0 = straight)
  spreadBase: 0.004,     // rad, standing still on the ground (bot sim: 0.008 gave first-conversion wins 35.2%, 0.004 32.1%)
  spreadMove: 0.012,     // rad extra at full walk speed (or dashing)
  spreadAir: 0.03,       // rad extra while airborne
  spreadPerShot: 0.006,  // rad added per shot ...
  spreadMax: 0.05,       // ... up to this (rad)
  spreadRecover: 0.08,   // rad/s back down to the current base
  burst: 1,              // shots per trigger pull (1 = normal)
  burstGap: 0,           // s between burst shots
  pellets: 1,            // projectiles per shot (1 = normal)
  splashRadius: 0,       // u; 0 = no splash
  splashDamage: 0,       // damage at the impact point, falling linearly to 0 at splashRadius
  recoilPitch: 0.02,     // rad camera kick per shot (client only; the sim ignores it)
};

export const CONFIG = deepFreeze({
  // ---- Timing ----
  tickRate: 30,            // sim ticks per second (server + client sim)
  snapshotRate: 20,        // server snapshots per second to each client. 8 Dec (Dennis: 'doe jouw advies'): 20 Hz for all (~7 KB/s per player), was 15

  // ---- Planet ----
  planet: {
    radius: 64,            // sphere radius (u). BESLISSING Dennis 5 dec (0.3): much bigger world (was 14)
    obstacleCount: 365,    // nature cover objects (kinds per region below); v3: 395 (was 420); 6 Dec: 365, rivers take ~9% of the land
    buildingCount: 8,      // v3: neutral buildings in the wilderness (was 28 random); towns bring ~45 more (see town)
    obstacleRadiusMin: 0.8, // smallest obstacle footprint radius (u)
    obstacleRadiusMax: 1.6, // largest obstacle footprint radius (u)
    obstacleMinGap: 2.5,   // min free space between two obstacles (u), keeps paths open
    spawnClearRadius: 3.5, // no obstacles within this distance of a team spawn point (u); v3: the plaza (town.plazaRadius) is larger
    // v3 regions: nature uses the region's own mix within biomeRadius of the region centre, fades to the
    // wilderness mix over biomeFade, and is pure wilderness beyond (the borders between the regions).
    biomeRadius: 34,       // u from the region centre (pole-equator border is ~50 u away)
    biomeFade: 10,         // u
  },

  // ---- 6 Dec terrain (js/terrain.js; Dennis: "heuveltjes, rivieren"): hills, rivers, lakes per biome. Heights in u.
  terrain: {
    enabled: true,
    res: 112,              // grid cells per cube face (bake ~0.1 s per seed)
    blend: 0.3,            // rad: soft change of hill style between regions
    hillScale: 17,         // u: size of the hills
    riverScale: 46,        // u: size of the river network
    riverWidth: 0.042,     // noise units: half width of a river core
    bank: 2.8,             // banks (flattened ground) = riverWidth x bank
    level: -0.3,           // liquid surface
    bed: -0.85,            // river bottom (water is ~0.55 deep: knee high)
    speed: { water: 0.65, lava: 0.75, ice: 1.2 },  // movement multiplier in water, in lava, on ice
    lavaDps: 10,           // HP/s while standing in lava (never below 1 HP: it burns, it does not KO)
    biomes: {
      moss:   { amp: 3.0, river: 1 },
      ice:    { amp: 1.8, river: 1, wide: 1.9 },     // wide frozen lakes
      lava:   { amp: 2.6, river: 0.9, rough: 1 },
      desert: { amp: 2.2, river: 0, dune: 0.75 },
      meadow: { amp: 0.7, river: 0.7 },
    },
  },

  // ---- v3 towns (BESLISSING Dennis 5 dec: one town per race, each team starts on its own plaza) ----
  town: {
    enabled: true,         // false = no towns (tests with an empty world)
    plazaRadius: 6,        // u; free square around the region centre, the team spawns here
    huts: [6, 9],          // huts of the race per town (inclusive range)
    innerRing: [9.5, 11],  // u from the centre: first ring of huts (about 60% of them)
    outerRing: [14.5, 16.5], // u: second ring, at the angles between the inner huts (streets in between)
    bigBuildings: [1, 2],  // big buildings per town (kinds from regions[t].buildings)
    bigRing: [19, 22],     // u from the centre
    hutJitter: 0.18,       // rad of random angle jitter per hut
  },

  // ---- Destructible world objects (0.3). r = footprint radius range (u), h = height range (u), hp = hit points.
  // weight = share of the nature obstacles; buildings are placed separately (planet.buildingCount).
  objects: {
    tree:         { weight: 0.34, r: [0.5, 0.9], h: [3.0, 4.5], hp: 60 },
    rock:         { weight: 0.22, r: [0.7, 1.4], h: [0.9, 1.6], hp: 150 },
    ice_crystal:  { weight: 0.12, r: [0.5, 1.0], h: [1.5, 2.5], hp: 40 },
    mushroom:     { weight: 0.14, r: [0.6, 1.1], h: [1.2, 2.2], hp: 30 },
    desert_plant: { weight: 0.10, r: [0.4, 0.7], h: [1.0, 1.6], hp: 25 },
    lava_rock:    { weight: 0.08, r: [0.6, 1.0], h: [1.3, 2.0], hp: 120 },
    // buildings (TRELLIS models from the art dashboard)
    house:          { weight: 0.40, r: [2.0, 2.4], h: [4.5, 5.4], hp: 300 },
    tower:          { weight: 0.20, r: [1.2, 1.5], h: [5.5, 6.5], hp: 400 },
    farm:           { weight: 0.20, r: [2.4, 2.8], h: [1.9, 2.2], hp: 150 },
    rival_building: { weight: 0.20, r: [1.8, 2.2], h: [3.6, 4.4], hp: 300 },
    // v3 race huts (town houses, smaller than house). New keys go AT THE END (kindIndex = key order).
    hut_mossling:   { weight: 0, r: [1.5, 1.8], h: [2.4, 2.8], hp: 200 },
    hut_frostkin:   { weight: 0, r: [1.4, 1.7], h: [2.5, 2.8], hp: 200 },
    hut_emberfolk:  { weight: 0, r: [1.5, 1.8], h: [2.2, 2.6], hp: 200 },
    hut_drifters:   { weight: 0, r: [1.5, 1.8], h: [2.2, 2.5], hp: 200 },
    hut_tinies:     { weight: 0, r: [1.4, 1.6], h: [2.2, 2.5], hp: 200 },
    // ---- Voorstel C (0.8, Dennis 6 dec). inv = indestructible (bullets stop, no damage); flat = no collision,
    // bullets fly over (pads, pickups). hp of inv objects is a fixed big number (never changes, fits u16).
    base_mossling:  { weight: 0, r: [2.0, 2.0], h: [4.6, 4.6], hp: 60000, inv: true },  // faction base on the plaza
    base_frostkin:  { weight: 0, r: [2.0, 2.0], h: [4.6, 4.6], hp: 60000, inv: true },
    base_emberfolk: { weight: 0, r: [2.0, 2.0], h: [4.6, 4.6], hp: 60000, inv: true },
    base_drifters:  { weight: 0, r: [2.0, 2.0], h: [4.6, 4.6], hp: 60000, inv: true },
    base_tinies:    { weight: 0, r: [2.0, 2.0], h: [4.6, 4.6], hp: 60000, inv: true },
    bulwark:        { weight: 0, r: [0.8, 1.2], h: [1.3, 1.8], hp: 60000, inv: true },  // low stone wall (cover)
    jump_pad:       { weight: 0, r: [1.0, 1.0], h: [0.15, 0.15], hp: 60000, inv: true, flat: true, pad: true },
    pu_shield:      { weight: 0, r: [0.7, 0.7], h: [0.9, 0.9], hp: 1, inv: true, flat: true, pickup: 'shield' },
    pu_rapid:       { weight: 0, r: [0.7, 0.7], h: [0.9, 0.9], hp: 1, inv: true, flat: true, pickup: 'rapid' },
    pu_heal:        { weight: 0, r: [0.7, 0.7], h: [0.9, 0.9], hp: 1, inv: true, flat: true, pickup: 'heal' },
    pu_ufo:         { weight: 0, r: [0.9, 0.9], h: [1.1, 1.1], hp: 1, inv: true, flat: true, pickup: 'ufo' },   // 6 Dec: mid-match UFO supply crate (once)
    beacon:         { weight: 0, r: [1.3, 1.3], h: [6.5, 6.5], hp: 65000, inv: true, beacon: true }, // capturable tower; hp = state code
  },
  baseKinds: ['base_mossling', 'base_frostkin', 'base_emberfolk', 'base_drifters', 'base_tinies'], // base kind per team index

  // ---- Voorstel C (0.8): faction base, cover, jump pads, power-ups, capturable beacon (docs/sim-api.md v7) ----
  base: { enabled: true, walls: 4, wallDist: 5.2, spawnRing: 3.3 }, // base on the plaza centre + low walls; spawn ring u
  cover: { count: 14 },                                   // indestructible bulwarks in the wilderness
  pads: { perTown: 1, townDist: 7.6, wild: 6, duration: 1.3, peakHeight: 5.0, speedMult: 2.3 },
  pickups: { spots: 6, respawn: 25, shieldT: 8, shieldMult: 0.5, rapidT: 8, rapidMult: 0.7, heal: 50,
    ufoAt: 0.5, ufoT: 12 },   // 6 Dec: a UFO drops one crate at ufoAt x match length: full heal + shield + rapid for ufoT s
  beacon: { enabled: true, radius: 6, captureTime: 10, decay: 0.5, damageBonus: 0.1, clear: 9 },
  buildingKinds: ['house', 'tower', 'farm', 'rival_building'],
  natureKinds: ['tree', 'rock', 'ice_crystal', 'mushroom', 'desert_plant', 'lava_rock'],
  townKinds: ['hut_mossling', 'hut_frostkin', 'hut_emberfolk', 'hut_drifters', 'hut_tinies'], // hut kind per team index

  // ---- v3 regions per team index (js/regions.js): biome, nature mix {kind: weight}, town buildings.
  // scale (optional) multiplies r and h of that region's nature (Tinies: small meadow).
  regions: [
    { biome: 'moss',   nature: { tree: 0.45, mushroom: 0.30, rock: 0.25 }, buildings: ['farm', 'house'] },
    { biome: 'ice',    nature: { ice_crystal: 0.65, rock: 0.35 }, buildings: ['tower', 'house'] },
    { biome: 'lava',   nature: { lava_rock: 0.65, rock: 0.35 }, buildings: ['tower', 'rival_building'] },
    { biome: 'desert', nature: { desert_plant: 0.60, rock: 0.40 }, buildings: ['rival_building', 'farm'] },
    { biome: 'meadow', nature: { tree: 0.35, mushroom: 0.45, rock: 0.20 }, buildings: ['house', 'farm'], scale: 0.8 },
  ],
  // Neutral wilderness between the regions: mixed nature + the planet.buildingCount neutral buildings.
  wilderness: {
    nature: { tree: 0.34, rock: 0.22, ice_crystal: 0.12, mushroom: 0.14, desert_plant: 0.10, lava_rock: 0.08 },
    buildings: ['house', 'tower', 'farm', 'rival_building'],
  },

  // ---- Players ----
  maxPlayers: 20,          // total slots per match (humans + bots)
  teams: 5,                // number of teams
  teamSize: 4,             // starting players per team
  player: {
    radius: 0.5,           // collision/hit radius (u)
    moveSpeed: 7.0,        // base walk speed (u/s); 0.3: bigger world (was 6.0), half the planet (~201 u) in ~29 s
    height: 1.4,           // body height for 3D hits (u) (sim agent proposal: jump shots forgive a bit more), from the surface (plus jump height)
    muzzleHeight: 0.8,     // projectiles leave at this height above the feet (u)
    muzzleRight: 0.35,     // v4: muzzle offset to the right of face (right = cross(face, up)) (u)
    muzzleForward: 0.45,   // v4: muzzle offset along face (u)
    eyeHeight: 1.25,       // v4: eye/camera-ray origin height above the feet for convergence (u)
    hp: 100,               // hit points at (re)spawn
    spawnSpread: 1.6,      // distance between teammates at team spawn (u)
  },

  // ---- Snowball brakes ----
  balance: {
    idealTeamSize: 4,      // reference team size for the speed modifier
    speedPerPlayerDiff: 0.08, // patch D (was 0.025)
    // speed change per player below/above ideal size (2.5%)
    speedMultMin: 0.6,     // patch D (was 0.88)
       // slowest allowed multiplier (very large team)
    speedMultMax: 1.2,     // patch D (was 1.10)
       // fastest allowed multiplier (very small team)
    // multiplier = clamp(1 + speedPerPlayerDiff * (idealTeamSize - teamSize), min, max)
    minMatchTime: 60,      // one-colour win cannot trigger before this (s); no early finish
    lastTeamBonusHp: 0,    // extra HP for a team of 1-2 (0 = off; balance sim may enable)
    // v2.1 early-calm rules (Gameplay, 5 dec): bot sim 400 mixed: team wiped <= 60 s 61.5% -> ~10%.
    earlyDamageMult: 0.5,  // weapon damage on players x0.5 at play start, rising linearly to x1 ...
    earlyDamageTime: 80,   // ... at this play time (s). 0 = off. v5: 80 (was 60): race weapons wiped a team <= 60 s in 25.8% -> 20.8%
    lastStandSize: 2,      // a conversion that leaves a team with 1..N members triggers 'last stand' (0 = off)
    lastStandInvuln: 6,    // s invulnerable + full hp for that team's alive members
    lastStandUntil: 0,     // last stand only before this play time (s); 0 = whole match
    graceTime: 30,         // s of play in which a KO never converts (auto-rescue in own team); 0 = off. 8 Dec Dennis akkoord: 30 (team wiped <= 60 s 65% -> 29%)
    // v5: a cocoon is rescued by this much teammate weapon damage (0 = old rule: infection.cocoonHitsToRescue
    // hits). 25 = about one trigger pull of every race weapon (Frost 1 hit, Spore 2, Ember 1 burst, Dune ~1
    // volley, Petal 6 hits). Without it the Frost team could hardly rescue (3 hits x 1.2 s) and won 3.5%.
    cocoonRescueDamage: 25,
    // Voorstel B (Dennis 5 dec): slow HP regen inside your own town when you were not hit for a while
    homeRegen: { hps: 4, delay: 3, radius: 22 },   // HP/s, s since last hit, u from your team's plaza
  },

  // ---- Weapon (one projectile blaster) ----
  weapon: {
    damage: 12.5,          // damage per hit (8 hits to KO). Balance patch D 5 dec (was 25): fewer instant KOs, more rescues
    fireCooldown: 0.32,    // seconds between shots (min KO time ~0.96 s)
    projectileSpeed: 20,   // u/s; 0.3 (was 16)
    projectileLifetime: 1.2, // s; range 24 u (was 17.6); horizon seen from the shoulder camera ~20 u
    pitchMax: 0.6,         // max aim up/down (rad); projectiles fly straight in 3D (no gravity)
    projectileRadius: 0.2, // hit radius of a projectile (u)
    // Voorstel A (Dennis 5 dec: "schieten moet makkelijker aanvoelen"): projectiles hit players a bit more generously
    // (extra radius + extra height), and curve gently toward an enemy that is already almost on the line.
    // 6 Dec (bot balance, 1000 matches): single-shot weapons get a bigger bonus (wp.hitBonus), spray weapons none
    playerHitBonus: 0.25,  // u extra on the player hit radius (and above/below the body) for projectiles only
    magnet: { cone: 0.12, range: 32, turn: 0.9, maxGravity: 2, // rad half-angle, u, rad/s; vertical only if gravity <= maxGravity
      // C1 (8 Dec, Dennis go): per-weapon aim-assist strength (weapons[t].assistScale, default 1) on top of magnetScale.
      // false = old behaviour (every weapon full magnet). Frost Rifle 0.5: precise rifle + full magnet killed ~50% faster.
      perWeapon: true },
    muzzleOffset: 0.7,     // v2 only (unused since v4: projectiles start at the muzzle, see player.muzzle*)
    defaultAimDist: 30,    // v4: convergence distance (u) when a cmd has no aimDist
    // c1 (7 Dec, "raak op je scherm = raak op de server"): a human's shot is hit-tested against where the other
    // players were on HIS screen (server rewinds them by cmd.lag ticks: interp delay + ping), capped here.
    lagComp: { maxSecs: 0.35 },   // = 0.12 s interp + up to ~230 ms ping; more lag only gets partial help
  },

  // ---- v4 weapons per race (index = team; the sim uses weapons[pl.team]) ----
  // v5 (blok H, BESLISSING Dennis): every race weapon feels different, time-to-kill within +-10%.
  // tools/ttk.js: TTK on a standing target, mean of 5 u and 15 u (where 89% of bot hits happen):
  // Spore 2.67 s, Frost 2.73, Ember 3.05, Dune 2.69, Petal 3.08 (all within +-8.4% of the mean).
  // Bot sim 1000 mixed: wins per race 17.2 / 18.5 / 23.2 / 18.4 / 22.7 %.
  // Effective fire interval = ceil(fireCooldown * tickRate) ticks.
  // c2 (7 Dec, tools/bot.js 2000 mixed matches): Spore 24/16 -> 22/11, Frost 45 -> 44, Ember 9.7 -> 11.3 and range
  // 16.5 -> 20 u, Dune 3.8 -> 4.2 and 15 -> 17 u, Petal 5.0 -> 5.2. Wins per race 27.5/21.9/15.0/17.3/18.3% ->
  // ~22/17/19/24/19%; average place of the start race 2.46..3.41 -> 2.63..3.27.
  weapons: [
    // Thallans: spore lobber. Slow, clear arc (gravity 9: lobs over low cover), splash. Range ~24 u (lob).
    // 8 Dec tune (Dennis: go): Spore 22->21, Frost 44->46, Dune 4.2->4.1; 1000 bots: win per race 21.5/15.5/19.8/22.4/20.8 (was 19.7/14.6/17.0/29.7/19.0)
    // J (8 Dec eve, Dennis: 'doe J'): Spore 21->20.5, Frost cooldown 1.2->1.0, Dune 4.1->3.7. 1000 bots mixed: win per race
    // 21.5/15.5/19.8/22.4/20.8 -> 21.1/21.2/19.8/19.3/18.6; normal 17.4/11.0/23.0/28.1/20.5 -> 18.9/16.3/25.3/22.4/17.1.
    { ...BLASTER, name: 'Spore Lobber', ideal: [0, 16], damage: 19,   /* 12 Dec launch tune (all switches on): was 20.5 */ hitBonus: 0.4, fireCooldown: 0.48, projectileSpeed: 28, lifetime: 1.1, gravity: 18,
      spreadBase: 0.01, spreadMove: 0.015, spreadPerShot: 0.004, spreadMax: 0.04, splashRadius: 2.5, splashDamage: 11, recoilPitch: 0.03 },
    // Glacians: frost rifle. Precise (no base spread), slow fire, 3 hits KO, fast bolt. Range ~31.5 u.
    // C1 (8 Dec): assistScale 0.5 = half the aim-assist magnet (weapon.magnet.perWeapon); mikhulp stays on by default.
    { ...BLASTER, name: 'Frost Rifle', ideal: [10, 26], falloffMin: 0.5, pierce: true, damage: 46, hitBonus: 0.4, assistScale: 0.5, fireCooldown: 1.0, projectileSpeed: 75, lifetime: 0.42, gravity: 0.3,
      spreadBase: 0, spreadMove: 0.02, spreadAir: 0.03, spreadPerShot: 0.02, spreadMax: 0.05, spreadRecover: 0.12, recoilPitch: 0.06 },
    // Pyrrhi: ember burst. 3 shots per trigger (0.07 s apart), short life. Range ~16.5 u.
    { ...BLASTER, name: 'Ember Burst', ideal: [0, 15], damage: 11.3, fireCooldown: 0.9, hitBonus: 0, magnetScale: 0.3, burst: 3, burstGap: 0.07, projectileSpeed: 50, lifetime: 0.4,
      spreadBase: 0.01, spreadPerShot: 0.008, recoilPitch: 0.025 },
    // Driftani: dune scatter. 6 pellets with spread, short range (~17 u), strong up close (5 volleys KO since 8 Dec: 4.1 x 6 x 4 = 98.4;
    // at 4.17+ (4 volleys KO) bots gave Driftani 26-27% wins).
    // 8 Dec (A1/A2/C1/B1): 3.7 -> 3.8; with the four mechanics Driftani fell to 15.7% (mixed), 3.8 gives 17.1%.
    // 8 Dec dash elements: 3.8 -> 4.15 (still 5 volleys KO: 4.15 x 6 x 4 = 99.6). With the fields Driftani won ~12%; with this
    // and the tailwind speed 16.9% (mixed, 1000 matches).
    { ...BLASTER, name: 'Dune Scatter', ideal: [0, 12], damage: 4.4,   /* 12 Dec launch tune: was 4.15 */ fireCooldown: 0.6, pellets: 6, projectileSpeed: 50, lifetime: 0.34, hitBonus: 0, magnetScale: 0.2,
      spreadBase: 0.065, spreadMove: 0.02, spreadPerShot: 0, spreadMax: 0.12, recoilPitch: 0.07 },
    // Tinies: petal buzzer. Very fast fire (every 4 ticks), low damage (21 hits), light spread. Range 24 u.
    { ...BLASTER, name: 'Petal Buzzer', ideal: [0, 14], damage: 5.2, hitBonus: 0, magnetScale: 0.3, fireCooldown: 0.11, projectileSpeed: 55, lifetime: 0.44,
      spreadBase: 0.012, spreadMove: 0.015, spreadPerShot: 0.003, spreadMax: 0.04, spreadRecover: 0.1, recoilPitch: 0.01 },
  ],

  // ---- 10 Dec end-game rule 'Final Clash' (Dennis: "Go Final Clash"). With 2 races left you were rescued
  // for ever. The rule goes on when only `atTeams` races are left OR at `atTime` s of play, and stays on.
  // Every part has its own switch.
  finalClash: {
    enabled: false,  // 11 Dec Dennis: 'Clash uit voor jam' (it was on from 10 Dec; Glacians won ~40% of bot matches, see GDD)
    atTeams: 2, atTime: 225,
    // cocoon wear: from the start of Final Clash a player can be rescued only maxRescues more times (also
    // counts a rescue because his killer went down); after that he always stands up as a clone.
    wear: { enabled: true, maxRescues: 2 },
    // softer brakes: no last stand, minInfectionGap 10 -> 4 s, team speed clamp 0.6..1.2 -> 0.8..1.1
    soften: { enabled: true, lastStand: false, minInfectionGap: 4, speedMultMin: 0.8, speedMultMax: 1.1 },
    countdown: { enabled: true, secs: 3.5 },   // cocoon countdown (infection.countdown is 5)
    // 10 Dec Glacians fix: damage factor per race weapon while Final Clash is on (Spore, Frost, Ember, Dune, Petal)
    weaponNerf: { enabled: true, mult: [0.85, 0.85, 1, 1, 1] },
    noUfo: true,                               // the UFO abduction (A1) does not start any more
  },

  // ---- 10 Dec after-jam package (Dennis: "doe alles wat we hebben laten liggen nu"). 12 Dec Dennis: 'dit moet allemaal
  // aan staan voor de lanceren': perks, raceSkill, patientZero, homeBiome, infection.bigTeam and jump.glide are ON (cloneRemnant stays off).
  // K3 perks (OFF): every `every` s of play each player picks 1 of 3: +dmg damage, +fire fire rate, +hp max HP
  // (at most `max` rounds). A player who is converted loses his perks.
  perks: { enabled: true, every: 60, max: 4, dmg: 0.10, fire: 0.10, hp: 20 },
  // C3 race skill on E (OFF): one per race, `cooldown` s apart; follows the player's current race.
  raceSkill: { enabled: true, cooldown: 12,
    wall: { dist: 2.5, width: 2.2, radius: 0.8, height: 2.2, life: 1.2 },   // 12 Dec: was width 5, life 4 (Thallans won ~32%)   // 0 Thallans spore wall: stops enemy bullets
    slide: { dist: 7 },                                                  // 1 Glacians ice slide
    heat: { radius: 3.5, push: 3.5, damage: 8 },                         // 2 Pyrrhi heat burst
    cloud: { radius: 4, life: 5 },                                       // 3 Driftani sand cloud: no aim assist onto anyone inside
    swarm: { dist: 3, gap: 0.25 },                                       // 4 Tinies swarm dash: two short dashes
  },
  // Mode Patient Zero (OFF; private rooms with a code only): 1 player starts as the only infected race, the other 19
  // are one team of survivors. Infected never turn back; when the time is up the survivors win.
  // zeroHp = extra HP of patient zero at the start, zeroInvuln = s invulnerable at the start.
  patientZero: { enabled: true, zeroHp: 100, zeroInvuln: 5 },
  // B2 clone remnant (OFF, client only, cosmetic): a converted player keeps a trace of his first race.
  cloneRemnant: { enabled: false },
  // C2 home biome: in the region of your own (current) race you walk speedMult faster.
  homeBiome: { enabled: true, speedMult: 1.08 },

  // ---- 10 Dec skills (Dennis: "go skills").
  // K2 evolution for small teams: at each `at` s of play every race with 1..maxTeam players gains a level:
  // +dmg damage and fires `fire` faster per level (the level belongs to the race; new clones share it).
  evolve: { enabled: true, at: [120, 210], maxTeam: 3, dmg: 0.10, fire: 0.10 },
  // K1 overdrive (Q / gamepad Y): a bar per player that fills in chargeTime s while alive (teams of <= smallTeam
  // players x smallMult), +rescueCharge per cocoon rescued, nothing for KOs. Full + Q = duration s of
  // x damageMult damage. The charge stays with the player when he is converted.
  overdrive: { enabled: true, chargeTime: 75, rescueCharge: 0.15, smallTeam: 3, smallMult: 1.3, duration: 5, damageMult: 1.25 },

  // ---- 9 Dec shooting (Dennis: S3-S6). Each block has its own switch; per-weapon numbers are in weapons[]. ----
  // S3 head hits: a direct hit in the top `zone` u of the body (player.height 1.4) does x mult (or wp.headMult).
  // maxHit caps a head hit that would exceed it (the Frost Rifle, 46: 2 head hits must NOT KO -> 49 x 2 = 98).
  // 10 Dec (Dennis: 'Bijstellen'): mult 1.5 -> 1.25. With 1.5 the largest team at 60% won 76.2 / 78.2% (limit 75%).
  headshot: { enabled: true, zone: 0.3, mult: 1.25, maxHit: 49 },
  // S4 range falloff: inside wp.ideal = [near, far] u full damage; closer than near it falls linearly to `min`
  // at 0 u, beyond far linearly to `min` at the maximum range (wp.falloffMin overrides min per weapon).
  falloff: { enabled: true, min: 0.7 },
  // S5 suppression: an enemy bullet within `radius` u gives +perShot rad spread (max `max`), recovering at
  // `recover` rad/s. Event 'suppress' at most once per eventGap s per player.
  suppression: { enabled: true, radius: 1.0, perShot: 0.008, max: 0.03, recover: 0.05, eventGap: 0.4 },
  // S6 pierce: weapons with pierce: true go through ONE nature object with r <= maxR (no building, base or
  // wall); after that the bullet does x damageMult.
  pierce: { enabled: true, maxR: 0.8, damageMult: 0.5 },

  // ---- 8 Dec mechanics (Dennis go: A1/A2/C1/B1). Each block has its own switch. ----
  // A2 'swarm in sight + bounty': the largest race is the swarm when it has at least `lead` players more than the
  // second largest. Swarm members glow and always show on the HUD radar; KO a swarm member = +bountyHp (max full hp);
  // bots prefer swarm targets (botWeight = u of distance a swarm target is 'closer' in their target score).
  swarm: { enabled: true, lead: 2, bountyHp: 30, botWeight: 6 },
  // A1 'UFO abduction': once per match at about `at` x match length (+-jitter, from the seed) the HUD warns `warn` s
  // ahead ("UFO INCOMING"), then a UFO hovers `hover` s over the largest race and beams `count` (2..3 from the seed)
  // of its clones (team != origTeam) home: they rejoin their start race on its plaza, invulnerable for `invuln` s.
  // No clones in the largest race = the UFO leaves empty. A wiped-out race comes back this way.
  ufo: { enabled: true, at: 0.65, jitter: 0.03, warn: 10, hover: 3, count: [2, 3], invuln: 3 },
  // B1 'SAVED blast': a cocoon rescued by teammates (or by downing its killer) bursts open: alive enemies within
  // `radius` u take `damage` and are shoved away `push` u (dash physics: dashDir/dashT at dash.speed) with a small hop.
  savedBlast: { enabled: true, radius: 3, damage: 10, push: 3.5, hop: true },
  // 8 Dec 'dash elements' (Dennis go): an own dash leaves a field in the race colour: a capsule from dash start to dash
  // end, `radius` u, `life` s, 1 per player (a new dash replaces it), fields never stack. Inside it teammates (maker
  // included) get the race's buff, enemies its debuff (both last `linger` s after leaving). Invulnerable enemies are
  // immune; cocoons are not touched; element damage never KOs (min 1 HP, like lava). Race = team index:
  //  0 Thallans moss mantle (dmgTakenMult) | spores in the eyes (+sporeSpread rad, no aim magnet)
  //  1 Glacians ice glide (speedBuff)       | frost (slowMult on walking)
  //  2 Pyrrhi ember glow (fireRateBuff)     | burn (burnDps, min 1 HP)
  //  3 Driftani tailwind (dashCdMult, tailwindSpeed) | sand vortex (pulled up to `push` u toward the field centre, once per field per enemy;
  //                                           pull: false = blown away instead. Pull since the first 1000-match run: away hurt the
  //                                           short-range Dune Scatter, Driftani 12% wins)
  //  4 Tinies nectar (healHps)              | pollen (fireRateDebuff: fire rate x)
  dashElement: { enabled: true, radius: 2, life: 3, linger: 0.5,
    dmgTakenMult: 0.85, sporeSpread: 0.03, sporeNoAssist: true,
    speedBuff: 1.2, slowMult: 0.65,
    fireRateBuff: 1.2, burnDps: 6,
    dashCdMult: 0.5, tailwindSpeed: 1.25, push: 2.5, pull: true,   // tailwind also walks 25% faster (bots: Driftani fell to ~12% without it)
    healHps: 5, fireRateDebuff: 0.75,
    botUse: [1, 1, 1, 1, 1],   // bots: how eagerly each race dashes for its field (x the level's tries per second)
    botAvoid: true,            // bots: steer around enemy fields
    races: [1, 1, 1, 1, 1] },  // per race: 0 = this race leaves no field (balance tests)

  // ---- Infection ----
  infection: {
    countdown: 5.0,        // s from KO until the clone stands up. Balance patch D (was 3.0): time for rescues
    cocoonHeight: 1.0,     // 3D height of the cocoon target (u)
    cocoonRadius: 0.8,     // hit radius of the cocoon (u), larger than a player
    cocoonHitsToRescue: 3, // teammate hits on the cocoon to cancel the infection
    // A3 (10 Dec, OFF): +perPlayer s of countdown per player above `above` in the killer's team (not in Final Clash)
    bigTeam: { enabled: true, above: 4, perPlayer: 0.3 },
    killerKillRescues: true, // killing the killer during the countdown rescues the victim
    invulnAfterRespawn: 1.5, // s invulnerable after standing up as a clone
    respawnHp: 100,        // HP of the clone
    minInfectionGap: 10.0, // patch D (was 4.0)
     // s a player cannot be infected again after respawn/rescue (anti-chain)
    rescueInvuln: 1.0,     // s invulnerable after a successful rescue
  },

  // ---- Spawn ----
  spawn: {
    invuln: 2.0,           // s invulnerable at match start
    freezeCountdown: 3,    // s of "3-2-1" before play begins (no input)
  },

  // ---- Match ----
  match: {
    length: 300,           // match length (s) = 5 min
    tieBreak: 'hp',        // time-out tie: 'hp' = highest total HP wins, else shared win
    endScreenTime: 8,      // s of results screen before returning to lobby
  },

  // ---- Lobby ----
  lobby: {
    waitTime: 30,          // s to wait for players before filling with bots
    startAtFull: true,     // start immediately at maxPlayers humans
    minHumans: 1,          // matches can start with a single human + bots
    reconnectGrace: 10,    // s a dropped human keeps his slot before a bot takes over
    nameMaxLength: 16,     // max characters in a nickname
  },

  // ---- Teams (Okabe-Ito based, colour-blind-friendlier) ----
  teamColors: ['#009E73', '#56B4E9', '#D55E00', '#CC79A7', '#F0E442'], // moss, frost, ember, drift, tiny
  teamNames: ['Thallans', 'Glacians', 'Pyrrhi', 'Driftani', 'Tinies'], // race names (BESLISSING Dennis 5 dec)
  teamModels: ['folk_mossling', 'folk_frostkin', 'folk_emberfolk', 'folk_drifters', 'folk_tinies'], // models/<id>.glb from the art dashboard (placeholder shape if missing)
  weaponModels: ['weapon_spore', 'weapon_frost', 'weapon_ember', 'weapon_dune', 'weapon_petal'], // held gun per race (TRELLIS); code gun if missing
  fxModels: ['ship', 'rival_ship', 'moon', 'gift'], // 6 Dec look upgrade: UFOs, moon, UFO crate (js/render/atmos.js, world.js alias)
  weaponFlip: [false, false, false, false, false], // per race: true if the auto-detected muzzle end is wrong
  // held gun per race (client look only, the sim muzzle does not move). scale: x the base size; x/y/z: u offset from the
  // hand (rigged: end of the right arm bone; else the sim muzzle point), +x = left, +y = up, +z = forward;
  // yaw: rad extra turn; grip: share of the gun length behind the muzzle where the hand holds it; reach: u along the arm.
  // Tune live on anim-test.html (?focus=<race>&tune). Lead, 5 Dec 2026.
  weaponHold: [
    { scale: 1.3, x: -0.04, y: 0.36, z: 0.12, yaw: -0.1, grip: 0.48, reach: 0.07 }, // Thallans: tuned by Dennis 5 Dec
    { scale: 3.0, x: -0.22, y: 0.35, z: 0.1, yaw: 0.1, grip: 0.72, reach: 0.18 }, // Glacians: tuned by Dennis 5 Dec
    { scale: 1.3, x: -0.2, y: 0.31, z: -0.01, yaw: -0.12, grip: 0.72, reach: 0.01 }, // Pyrrhi: tuned by Dennis 5 Dec
    { scale: 2.05, x: -0.17, y: 0.23, z: 0.04, yaw: -0.02, grip: 0.68, reach: 0.0 }, // Driftani: tuned by Dennis 5 Dec
    { scale: 1.2, x: -0.11, y: 0.44, z: 0.23, yaw: 0.1, grip: 0.42, reach: 0.0 }, // Tinies: tuned by Dennis 5 Dec
  ],

  // ---- Dash (PROPOSAL, disabled by default) ----
  dash: {
    enabled: true,         // BESLISSING Dennis 5 dec: dash on (Shift; Space = jump)
    speed: 14,             // u/s during dash
    duration: 0.18,        // s (covers ~2.5 u)
    cooldown: 2.0,         // s between dashes
  },

  // ---- Jump (BESLISSING Dennis 5 dec: jump on, Space) ----
  jump: {
    enabled: true,         // jumping allowed
    // 9 Dec F1 (Dennis: "iets minder gravity"): ONE planet gravity. The air time of a jump and of a jump pad
    // follows from it (js/jumparc.js): duration = sqrt(8 * peakHeight / gravity) -> 0.68 s here, pad 1.29 s.
    // gravity 0 = the old fixed parabola (duration + peakHeight below, pads.duration).
    gravity: 24,           // u/s^2 (was ~34 for the jump and ~24 for the pad)
    duration: 0.55,        // s from takeoff to landing; ONLY used when gravity is 0
    peakHeight: 1.4,       // u above the surface at the top of the jump (was 1.3); with hold on: see hold.maxHeight
    cooldown: 1.0,         // s from takeoff until the next jump is allowed (was 0.9; the jump is longer now)
    // 9 Dec F2: hang at the top. Rise at gravity * riseMult (fast), stand still for `time` s, fall at
    // gravity * fallMult (slower). Also applies to jump pads.
    hang: { enabled: true, time: 0.1, riseMult: 1.25, fallMult: 0.85 },
    // 9 Dec F3: hold the button = higher. A tap gives minHeight, holding until the top gives maxHeight;
    // letting go in between lands in between. Off = always peakHeight.
    hold: { enabled: true, minHeight: 0.9, maxHeight: 1.6 },
    // F4 (10 Dec, OFF): holding jump during the fall after a jump pad = glide (fall gravity x fallMult)
    glide: { enabled: true, fallMult: 0.5 },
    airborneDodgeHeight: 0.6, // u; above this height projectiles pass under the player
    canShootInAir: true,   // firing allowed while airborne
    sameMoveSpeed: true,   // walk speed unchanged in the air (obstacles still block)
  },

  // ---- Bots (3 levels; same input API as humans) ----
  bots: {
    easy:   { reactionTime: 0.60, aimError: 0.25, fireChance: 0.45, fleeHp: 0.20, rescueChance: 0.30, leadTarget: false, dodgeChance: 0.15 },
    normal: { reactionTime: 0.35, aimError: 0.12, fireChance: 0.70, fleeHp: 0.30, rescueChance: 0.60, leadTarget: true, dodgeChance: 0.35 },
    hard:   { reactionTime: 0.18, aimError: 0.04, fireChance: 0.90, fleeHp: 0.40, rescueChance: 0.90, leadTarget: true, dodgeChance: 0.6 },
    // reactionTime: s delay before reacting to a new target; aimError: max aim deviation (rad);
    // fireChance: chance per tick-window to shoot when aimed; fleeHp: HP fraction below which it flees;
    // rescueChance: chance to go help an infected teammate; leadTarget: aims ahead of moving targets
    defaultLevel: 'normal',
    sightRange: 26,        // u; bots notice enemies within this distance (0.3: was 18)
    retargetInterval: 0.5, // s between target re-evaluations
    maxPerHuman: 2,        // B (0.7): at most this many bots chase one human (soft cap)
    soloEase: { react: 1.3, aim: 1.2 }, // B (0.7): with exactly 1 human, bot reactionTime/aimError multipliers
  },

  // ---- Network limits (server validates; client has no authority) ----
  net: {
    maxMoveSpeedTolerance: 1.15, // server accepts up to this x max speed before clamping
    maxInputsPerSecond: 60,     // message rate limit per client
    maxMessageBytes: 512,       // max incoming message size
    interpDelay: 0.10,          // s render delay for interpolating other players: 2 snapshots at 20 Hz (was 0.12 at 15 Hz)
  },
});
