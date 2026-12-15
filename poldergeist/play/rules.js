// Wyvern Me Crazy (formerly POLDERGEIST) game rules shared by the game and the game server: items, loot, prices, levels, quests.
// The server keeps a copy as poldergeist-server/rules.mjs (it must be byte-for-byte the same file).
// Raise RULES_V when a rule changes; the game only lets the server keep its hero when both versions match.
// No DOM, no three.js: every random roll takes a random function R so the caller decides where dice come from.
export const RULES_V = 37;
export const MAXLV = 50, BAG_N = 24, STASH_N = 24;
// the Storage Chest grows: buy 24 more slots up to 4 times (24 -> 120); the price of the next step is STASH_BUY[step]
export const STASH_ADD = 24, STASH_BUY = [5000, 10000, 20000, 40000];
export const stashSize = n => { const k = Math.round((Number(n) - STASH_N) / STASH_ADD); return STASH_N + STASH_ADD * (Number.isFinite(k) ? Math.max(0, Math.min(STASH_BUY.length, k)) : 0); };
// experience for the next level: from level 20 on each level costs 8% more per level above 19 (level 30 +88%, level 49 +240%)
export const xpNeed = lvl => Math.round((100 * Math.pow(lvl, 1.5) + 60) * (lvl < 20 ? 1 : 1 + (lvl - 19) * .08));
export const ri = (R, a, b) => a + Math.floor(R() * (b - a + 1));

export const BASES = [
  { n: 'Hunting Spade', slot: 'weapon', g: '/', imp: { dmg: [4, 7] } },
  { n: 'Woodcutter\'s Axe', slot: 'weapon', g: '\\', imp: { dmg: [5, 9] } },
  { n: 'Iron Spear', slot: 'weapon', g: '%', imp: { dmg: [6, 10] } },
  { n: 'Lantern', slot: 'offhand', g: 'ò', imp: { fire: [6, 12] } },
  { n: 'Kite Shield', slot: 'offhand', g: ']', imp: { armor: [6, 12] } },
  { n: 'Woolen Hood', slot: 'head', g: '^', imp: { armor: [3, 6] } },
  { n: 'Iron Kettle Hat', slot: 'head', g: 'n', imp: { armor: [5, 9] } },
  { n: 'Leather Tunic', slot: 'chest', g: '[', imp: { armor: [6, 11] } },
  { n: 'Hunter\'s Doublet', slot: 'chest', g: '#', imp: { hp: [10, 18] } },
  { n: 'Boots', slot: 'feet', g: 'u', imp: { speed: [3, 6] } },
  { n: 'Bone Amulet', slot: 'amulet', g: '"', imp: { mp: [8, 15] } },
  { n: 'Moonstone Ring', slot: 'ring', g: 'o', imp: { crit: [2, 4] } },
];
export const AFFIX = [
  { k: 'dmg', pre: 'Fierce', min: 2, max: 5 },
  { k: 'dmgPct', pre: 'Vicious', min: 4, max: 12 },
  { k: 'fire', pre: 'Inferno', min: 4, max: 12 },
  { k: 'hp', pre: 'Brawny', min: 10, max: 35 },
  { k: 'mp', pre: 'Mystic', min: 8, max: 25 },
  { k: 'armor', pre: 'Plated', min: 4, max: 14 },
  { k: 'crit', pre: 'Deadly', min: 2, max: 8 },
  { k: 'speed', pre: 'Swift', min: 4, max: 12 },
  { k: 'regen', pre: 'Restorative', min: 1, max: 4 },
  { k: 'leech', pre: 'Draining', min: 1, max: 4 },
  { k: 'gold', pre: 'Wealthy', min: 10, max: 40 },
];
export const SUFFIX = { dmg: 'of Destruction', dmgPct: 'of Slaughter', fire: 'of the Inferno', hp: 'of Vitality', mp: 'of Mysticism', armor: 'of Defense', crit: 'of Lethality', speed: 'of Quickness', regen: 'of Rejuvenation', leech: 'of Drainage', gold: 'of Wealth' };
export const LEGENDARIES = [
  { n: 'King\'s Crown', slot: 'head', g: 'W', stats: { armor: 14, hp: 40, crit: 6, nova: 1 } },
  { n: 'Lantern of Light', slot: 'offhand', g: 'ò', stats: { fire: 45, mp: 20, burn: 1 } },
  { n: 'White Lady\'s Mantle', slot: 'chest', g: '[', stats: { armor: 16, speed: 12, regen: 4, thorns: 1 } },
  { n: 'Hero\'s Sword', slot: 'weapon', g: '/', stats: { dmg: 14, dmgPct: 30, leech: 4 } },
];
export const FLAGS = ['burn', 'nova', 'thorns'];
export const STAT_KEYS = ['dmg', 'dmgPct', 'fire', 'hp', 'mp', 'armor', 'crit', 'speed', 'regen', 'leech', 'gold', ...FLAGS];
export const SLOT_KEYS = ['weapon', 'offhand', 'head', 'chest', 'legs', 'hands', 'feet', 'amulet', 'ring'];
export const SETS = [
  { id: 'harm', n: 'Thorne\'s Gear', pieces: [{ n: 'Thorne\'s Axe', slot: 'weapon', g: '/', stats: { dmg: 8, hp: 15 } }, { n: 'Thorne\'s Cowl', slot: 'head', g: '^', stats: { armor: 8, regen: 2 } }, { n: 'Thorne\'s Greaves', slot: 'feet', g: 'u', stats: { speed: 8, armor: 5 } }], bonus: { 2: { dmgPct: 15 }, 3: { leech: 3, hp: 40 } } },
  { id: 'wief', n: 'Maiden\'s Garb', pieces: [{ n: 'Maiden\'s Cloak', slot: 'chest', g: '[', stats: { armor: 10, mp: 20 } }, { n: 'Maiden\'s Torch', slot: 'offhand', g: 'ò', stats: { fire: 25 } }, { n: 'Maiden\'s Brooch', slot: 'ring', g: 'o', stats: { crit: 4, mp: 15 } }], bonus: { 2: { fire: 20 }, 3: { burn: 1, crit: 6 } } },
  { id: 'klok', n: 'Bellkeeper\'s Vigil', pieces: [{ n: 'Bellkeeper\'s Chain', slot: 'amulet', g: '"', stats: { hp: 25, regen: 2 } }, { n: 'Bellkeeper\'s Coat', slot: 'chest', g: '#', stats: { armor: 14, hp: 20 } }, { n: 'Bellkeeper\'s Boots', slot: 'feet', g: 'u', stats: { speed: 10 } }], bonus: { 2: { armor: 20 }, 3: { thorns: 1, speed: 8 } } },
];
// Class sets: 3 per class (tier 1, 2, 3), 7 pieces each (the Stroper 6: a throwing knife in each hand, so no offhand), worn only by that class from level 1, 10 or 20.
// Set pieces carry cs: 1, t (tier), cls, req and set. Bonuses for 2, 4 and 6 pieces.
export const SET_TIERS = [{ req: 1, m: 1 }, { req: 10, m: 2 }, { req: 20, m: 3 }];
// hard limits on what gear and talents can add: total critical chance and extra movement speed, in %
export const CRIT_CAP = 60, SPEED_CAP = 50;
export const SET_PRICE = [150, 1500, 5000];
// GOLD_MUL: all gold from monsters (lootRoll) and what items are worth (itemValue, so also shop prices) is scaled by it
export const GOLD_MUL = .25;
// the class shops on Millbrook's plaza: each sells all 3 set tiers of its own class. a: angle (deg) around the well, at CSET_D m;
// you buy standing within CSET_R m of the shopkeeper (his panel closes at 7 m, 1 m slack for the position the server knows); a set for another class costs CSET_OTHER times the price
export const CSET_SHOPS = [{ cls: 'turf', id: 'cs_turf', n: 'Man-at-Arms Hall', who: 'Captain Aldric', a: 113 }, { cls: 'herb', id: 'cs_herb', n: 'Alchemist\'s Workshop', who: 'Mistress Elowen', a: -65 }, { cls: 'poach', id: 'cs_poach', n: 'Poacher\'s Lodge', who: 'Old Rook', a: 165 }];
export const CSET_D = 10.6, CSET_R = 8, CSET_OTHER = 1.25;
export const csetPos = S => [Math.cos(S.a * Math.PI / 180) * CSET_D, Math.sin(S.a * Math.PI / 180) * CSET_D];
export const csetNear = (cls, x, z) => { const S = CSET_SHOPS.find(S => S.cls === cls), [sx, sz] = S ? csetPos(S) : [0, 0]; return !!S && Math.hypot(x - sx, z - sz) <= CSET_R; };
// the Market Board on Millbrook's plaza (MARKET_A deg around the well, at CSET_D m; you trade within CSET_R m of it): a hero offers up to MARKET_N
// bag items for at most MARKET_H hours, at 1 to MARKET_MAX gold. Listing costs marketFee (MARKET_FEE of the price, at least MARKET_FEE_MIN), a sale
// marketTax (MARKET_TAX of the price): both leave the game. Sold gold and items taken back or not sold wait in the seller's mailbox (at most MARKET_MAIL items)
export const MARKET_A = -105, MARKET_N = 5, MARKET_H = 48, MARKET_MAX = 1e7, MARKET_FEE = .01, MARKET_FEE_MIN = 10, MARKET_TAX = .05, MARKET_MAIL = 25;
export const marketFee = p => Math.max(MARKET_FEE_MIN, Math.ceil(p * MARKET_FEE));
export const marketTax = p => Math.ceil(p * MARKET_TAX);
export const marketNear = (x, z) => Math.hypot(x - Math.cos(MARKET_A * Math.PI / 180) * CSET_D, z - Math.sin(MARKET_A * Math.PI / 180) * CSET_D) <= CSET_R;
// what one piece of a tier-t set made for class setCls costs a hero of class heroCls
export const setPrice = (t, setCls, heroCls) => Math.round(SET_PRICE[t - 1] * (setCls === heroCls ? 1 : CSET_OTHER));
export const CSET_SLOTS = ['head', 'chest', 'legs', 'hands', 'feet', 'weapon', 'offhand'];
const CS = {
  turf: { names: ['Squire\'s Gear', 'Knight\'s Plate', 'Champion\'s Gear'], pre: ['Squire\'s', 'Knight\'s', 'Champion\'s'],
    noun: { head: 'Helm', chest: 'Cuirass', legs: 'Greaves', hands: 'Gauntlets', feet: 'Boots', weapon: ['Axe', 'Battle-Axe', 'Claymore'], offhand: 'Buckler' },
    g: { weapon: '/', offhand: ']' },
    base: { head: { armor: 4, hp: 6 }, chest: { armor: 8, hp: 12 }, legs: { armor: 6, hp: 8 }, hands: { armor: 3, dmg: 1 }, feet: { armor: 3, speed: 2 }, weapon: { dmg: 5 }, offhand: { armor: 6 } },
    bonus: { 2: { hp: 15 }, 4: { armor: 10 }, 6: { dmgPct: 10 } } },
  herb: { names: ['Greenwood Garb', 'Moonwhisper Vestments', 'Emperor\'s Raiment'], pre: ['Greenwood', 'Moonwhisper', 'Emperor\'s'],
    noun: { head: 'Tiara', chest: 'Robe', legs: 'Skirt', hands: 'Gloves', feet: 'Sandals', weapon: 'Staff', offhand: 'Lantern' },
    g: { weapon: '|', offhand: 'ò' },
    base: { head: { armor: 2, mp: 8 }, chest: { armor: 4, mp: 10, fire: 4 }, legs: { armor: 3, mp: 6 }, hands: { fire: 4 }, feet: { armor: 2, speed: 3 }, weapon: { dmg: 3, fire: 8 }, offhand: { fire: 6, mp: 5 } },
    bonus: { 2: { mp: 15 }, 4: { fire: 10 }, 6: { regen: 2 } } },
  poach: { names: ['Hunter\'s Garb', 'Stalker\'s Vestments', 'Master Hunter\'s Raiment'], pre: ['Hunter\'s', 'Stalker\'s', 'Master Hunter\'s'],
    noun: { head: 'Cowl', chest: 'Tunic', legs: 'Breeks', hands: 'Gloves', feet: 'Boots', weapon: 'Knives' },
    g: { weapon: '}' },
    base: { head: { armor: 3, crit: 1 }, chest: { armor: 6, hp: 6 }, legs: { armor: 4, speed: 2 }, hands: { armor: 2, crit: 2 }, feet: { armor: 2, speed: 4 }, weapon: { dmg: 7, crit: 3 } },
    bonus: { 2: { speed: 4 }, 4: { crit: 3 }, 6: { dmgPct: 10 } } },
};
const CS_G = { head: '^', chest: '[', legs: 'H', hands: 'w', feet: 'u' };
const scaleStats = (o, m) => { const r = {}; for (const k in o) r[k] = Math.max(1, Math.round(o[k] * m)); return r; };
export const CLASS_SETS = [];
for (const cls in CS) for (let t = 1; t <= 3; t++) {
  const C = CS[cls], m = SET_TIERS[t - 1].m;
  CLASS_SETS.push({ id: cls + t, cls, t, req: SET_TIERS[t - 1].req, n: C.names[t - 1],
    pieces: CSET_SLOTS.filter(slot => C.base[slot]).map(slot => { const nn = C.noun[slot]; return { n: `${C.pre[t - 1]} ${Array.isArray(nn) ? nn[t - 1] : nn}`, slot, g: C.g[slot] || CS_G[slot], stats: scaleStats(C.base[slot], m) }; }),
    bonus: Object.fromEntries(Object.entries(C.bonus).map(([k, b]) => [k, scaleStats(b, m)])) });
}
export const ALL_SETS = [...SETS, ...CLASS_SETS];
export const setById = id => ALL_SETS.find(S => S.id === id);
// one class-set piece. R = null gives the exact shop version; with R a drop rolls 90-110% stats.
// slot = null: a random piece of that set
// up: Forge step 0-15 (FORGE_MAX), each UPGRADE_STEP more stats and ' +n' in the name
export function classSetPiece(R, cls, t, slot, id, up = 0) {
  const S = CLASS_SETS.find(S => S.cls === cls && S.t === t), P = S && (slot ? S.pieces.find(P => P.slot === slot) : R && S.pieces[Math.floor(R() * S.pieces.length)]);
  if (!P) return null;
  up = Math.max(0, Math.min(FORGE_MAX, up | 0));
  const stats = {}; for (const k in P.stats) stats[k] = Math.max(1, Math.round(P.stats[k] * (R ? .9 + R() * .2 : 1) * (1 + up * UPGRADE_STEP)));
  const it = { id, name: P.n + (up ? ' +' + up : ''), slot: P.slot, g: P.g, rar: 4, ilvl: S.req, stats, set: S.id, cs: 1, t, cls, req: S.req };
  if (up) it.up = up;
  return it;
}
export const setTierFor = lv => lv >= 20 ? 3 : lv >= 10 ? 2 : 1;
export const classSetDrop = (R, cls, lv, id) => classSetPiece(R, cls, setTierFor(lv), null, id);
// null when this hero may wear it, else the reason
export const wearBlock = (it, cls, lvl) => it.cls && it.cls !== cls ? 'class' : it.req && lvl < it.req ? 'level' : null;
// what others see of your gear: the class-set tier (0 = none) of head, chest, legs, hands, feet, weapon, offhand
export const gearCode = gear => CSET_SLOTS.map(s => gear[s] && gear[s].cs ? gear[s].t : 0).join('');
export const ilvlScale = ilvl => .55 + ilvl * .075;
// percent stats (more damage, more fire damage) grow softer with item level than flat stats: they multiply with everything else
export const PCT_KEYS = ['dmgPct', 'fire'];
export const pctScale = ilvl => .7 + ilvl * .026;
const scaleOf = (k, ilvl, flat) => PCT_KEYS.includes(k) ? pctScale(ilvl) : flat;
// damage affixes: at most one per item, only on these slots; flat damage rolled as an affix grows on the soft scale too
export const DMG_KEYS = ['dmg', 'dmgPct', 'fire'], DMG_SLOTS = ['weapon', 'offhand', 'amulet', 'ring'];
const affixOk = (a, slot, taken) => !(DMG_KEYS.includes(a.k) && (taken || !DMG_SLOTS.includes(slot)));
const affixScale = (k, ilvl, flat) => k === 'dmg' ? pctScale(ilvl) : scaleOf(k, ilvl, flat);
// one item of rarity rar (0 common, 1 magic, 2 rare, 3 legendary, 4 set) at item level ilvl, with this id
// (rarity 5, ember, is never rolled: ember gear is only sold by the Reeve, see emberItem)
export function makeItem(R, rar, ilvl, id) {
  const sc = ilvlScale(ilvl);
  if (rar === 4) { const S1 = SETS[Math.floor(R() * SETS.length)], P = S1.pieces[Math.floor(R() * S1.pieces.length)], stats = {}; for (const k in P.stats) stats[k] = Math.max(1, Math.round(P.stats[k] * scaleOf(k, ilvl, Math.max(.7, sc)))); return { id, name: P.n, slot: P.slot, g: P.g, rar, ilvl, stats, set: S1.id }; }
  if (rar === 3) { const L = LEGENDARIES[Math.floor(R() * LEGENDARIES.length)], stats = {}; for (const k in L.stats) stats[k] = FLAGS.includes(k) ? 1 : Math.max(1, Math.round(L.stats[k] * scaleOf(k, ilvl, Math.max(.7, sc)))); return { id, name: L.n, slot: L.slot, g: L.g, rar, ilvl, stats }; }
  const B = BASES[Math.floor(R() * BASES.length)], stats = {};
  for (const k in B.imp) stats[k] = Math.max(1, Math.round(ri(R, ...B.imp[k]) * scaleOf(k, ilvl, sc)));
  const n = rar === 0 ? 0 : rar === 1 ? ri(R, 1, 2) : ri(R, 3, 4), pool = [];
  for (const a of AFFIX.slice().sort(() => R() - .5)) if (pool.length < n && affixOk(a, B.slot, pool.some(q => DMG_KEYS.includes(q.k)))) pool.push(a);
  for (const a of pool) stats[a.k] = (stats[a.k] || 0) + Math.max(1, Math.round(ri(R, a.min, a.max) * affixScale(a.k, ilvl, sc)));
  let name = B.n;
  if (rar === 1) name = `${pool[0].pre} ${B.n}${pool[1] ? ' ' + SUFFIX[pool[1].k] : ''}`;
  if (rar === 2) { const A = ['Majestic', 'Ancient', 'Forgotten', 'Dark', 'Legendary', 'Noble', 'Mighty', 'Heroic'], Z = ['Strike', 'Blade', 'Fury', 'Wrath', 'Doom', 'Bane', 'Reckoning', 'Vengeance']; name = `${A[ri(R, 0, 7)]} ${Z[ri(R, 0, 7)]} ${B.n}`; }
  return { id, name, slot: B.slot, g: B.g, rar, ilvl, stats };
}
// Old item names (before Wyvern Me Crazy), so items in old saves get their new names when they are loaded.
// Class-set pieces are rebuilt from CLASS_SETS instead. A new name never contains an old one, so renaming twice changes nothing.
export const LEGACY_NAMES = {"Iron Flail":"Iron Spear","Old Harm's Spade":"Thorne's Axe","Old Harm's Hood":"Thorne's Cowl","Old Harm's Clogs":"Thorne's Greaves","White Woman's Shawl":"Maiden's Cloak","White Woman's Lantern":"Maiden's Torch","White Woman's Ring":"Maiden's Brooch","Bell-Ringer's Rope":"Bellkeeper's Chain","Bell-Ringer's Coat":"Bellkeeper's Coat","Bell-Ringer's Boots":"Bellkeeper's Boots","De Veenkoning's Crown":"King's Crown","Lantern of the Last Dyke":"Lantern of Light","Witte Wief's Veil":"White Lady's Mantle","Spade of the First Cut":"Hero's Sword","Peat Spade":"Hunting Spade","Turf Cutter":"Woodcutter's Axe","Dyke Shield":"Kite Shield","Wool Hood":"Woolen Hood","Oilskin Coat":"Leather Tunic","Peat-cutter's Smock":"Hunter's Doublet","Clogs":"Boots","Bone Charm":"Bone Amulet","Moonwort Ring":"Moonstone Ring","Rowan Staff":"Oak Staff","Old Crossbow":"Hunting Knives","Crossbow":"Hunting Knives","of Breaking":"of Destruction","of the Wisp":"of the Inferno","of the Dyke":"of Vitality","of Whispers":"of Mysticism","of the Peat":"of Defense","of the Heron":"of Lethality","of the Wind":"of Quickness","of Moss":"of Rejuvenation","of the Drowned":"of Drainage","of Greed":"of Wealth","Brutal":"Fierce","Savage":"Vicious","Wisp-lit":"Inferno","Sturdy":"Brawny","Whispering":"Mystic","Peat-bound":"Plated","Keen":"Deadly","Mossy":"Restorative","Drowned":"Draining","Greedy":"Wealthy","Grimbane":"Majestic Strike","Grimwhisper":"Majestic Blade","Grimcall":"Majestic Fury","Grimgrip":"Majestic Wrath","Grimsong":"Majestic Doom","Grimward":"Majestic Bane","Grimmark":"Majestic Reckoning","Grimfall":"Majestic Vengeance","Bogbane":"Ancient Strike","Bogwhisper":"Ancient Blade","Bogcall":"Ancient Fury","Boggrip":"Ancient Wrath","Bogsong":"Ancient Doom","Bogward":"Ancient Bane","Bogmark":"Ancient Reckoning","Bogfall":"Ancient Vengeance","Mistbane":"Forgotten Strike","Mistwhisper":"Forgotten Blade","Mistcall":"Forgotten Fury","Mistgrip":"Forgotten Wrath","Mistsong":"Forgotten Doom","Mistward":"Forgotten Bane","Mistmark":"Forgotten Reckoning","Mistfall":"Forgotten Vengeance","Dreadbane":"Dark Strike","Dreadwhisper":"Dark Blade","Dreadcall":"Dark Fury","Dreadgrip":"Dark Wrath","Dreadsong":"Dark Doom","Dreadward":"Dark Bane","Dreadmark":"Dark Reckoning","Dreadfall":"Dark Vengeance","Hollowbane":"Legendary Strike","Hollowwhisper":"Legendary Blade","Hollowcall":"Legendary Fury","Hollowgrip":"Legendary Wrath","Hollowsong":"Legendary Doom","Hollowward":"Legendary Bane","Hollowmark":"Legendary Reckoning","Hollowfall":"Legendary Vengeance","Nightbane":"Noble Strike","Nightwhisper":"Noble Blade","Nightcall":"Noble Fury","Nightgrip":"Noble Wrath","Nightsong":"Noble Doom","Nightward":"Noble Bane","Nightmark":"Noble Reckoning","Nightfall":"Noble Vengeance","Dykebane":"Mighty Strike","Dykewhisper":"Mighty Blade","Dykecall":"Mighty Fury","Dykegrip":"Mighty Wrath","Dykesong":"Mighty Doom","Dykeward":"Mighty Bane","Dykemark":"Mighty Reckoning","Dykefall":"Mighty Vengeance","Ghostbane":"Heroic Strike","Ghostwhisper":"Heroic Blade","Ghostcall":"Heroic Fury","Ghostgrip":"Heroic Wrath","Ghostsong":"Heroic Doom","Ghostward":"Heroic Bane","Ghostmark":"Heroic Reckoning","Ghostfall":"Heroic Vengeance"};
const LEGACY_RE = new RegExp("(^|[^\\w'-])(Lantern of the Last Dyke|Spade of the First Cut|White Woman's Lantern|De Veenkoning's Crown|White Woman's Shawl|Bell-Ringer's Boots|Peat-cutter's Smock|White Woman's Ring|Bell-Ringer's Rope|Bell-Ringer's Coat|Witte Wief's Veil|Old Harm's Spade|Old Harm's Clogs|Old Harm's Hood|of the Drowned|Moonwort Ring|Hollowwhisper|Oilskin Coat|Old Crossbow|Iron Flail|Crossbow|of the Heron|Dreadwhisper|Nightwhisper|Ghostwhisper|Turf Cutter|Dyke Shield|Rowan Staff|of Breaking|of the Wisp|of the Dyke|of Whispers|of the Peat|of the Wind|Grimwhisper|Mistwhisper|Dykewhisper|Peat Spade|Bone Charm|Whispering|Peat-bound|Bogwhisper|Hollowbane|Hollowcall|Hollowgrip|Hollowsong|Hollowward|Hollowmark|Hollowfall|Wool Hood|Dreadbane|Dreadcall|Dreadgrip|Dreadsong|Dreadward|Dreadmark|Dreadfall|Nightbane|Nightcall|Nightgrip|Nightsong|Nightward|Nightmark|Nightfall|Ghostbane|Ghostcall|Ghostgrip|Ghostsong|Ghostward|Ghostmark|Ghostfall|of Greed|Wisp-lit|Grimbane|Grimcall|Grimgrip|Grimsong|Grimward|Grimmark|Grimfall|Mistbane|Mistcall|Mistgrip|Mistsong|Mistward|Mistmark|Mistfall|Dykebane|Dykecall|Dykegrip|Dykesong|Dykeward|Dykemark|Dykefall|of Moss|Drowned|Bogbane|Bogcall|Boggrip|Bogsong|Bogward|Bogmark|Bogfall|Brutal|Savage|Sturdy|Greedy|Clogs|Mossy|Keen)(?=$|[^\\w'-])", 'g');
export function renameItem(it) {
  if (!it || typeof it !== 'object') return it;
  if (it.cs) { const S = CLASS_SETS.find(S => S.id === it.set), P = S && S.pieces.find(P => P.slot === it.slot); if (P) it.name = P.n + (it.up ? ' +' + it.up : ''); return it; }
  if (typeof it.name === 'string') it.name = it.name.replace(LEGACY_RE, (m, a, o) => a + LEGACY_NAMES[o]);
  return it;
}
// the damage curve of rules 18: items made before it keep their other flat stats; percent stats and rolled flat damage drop to the new scale (never rise).
// Run once per hero (h.dmgv = 1 after); a class-set piece is rebuilt from the rules and needs nothing.
export function migrateItem(it) {
  if (!it || typeof it !== 'object' || it.cs || !it.stats) return it;
  const il = Math.max(1, Math.min(MAXLV, Math.round(it.ilvl) || 1)), sc = ilvlScale(il), ps = pctScale(il), S = it.stats;
  if (it.em) { const E = emberItem(it.em, il, it.id); if (E) for (const k of PCT_KEYS) if (Number.isFinite(S[k]) && Number.isFinite(E.stats[k])) S[k] = E.stats[k]; return it; } // ember gear: its percent stats become what the Reeve sells now
  if (it.rar >= 3) { const f = Math.min(1, ps / Math.max(.7, sc)); for (const k of PCT_KEYS) if (Number.isFinite(S[k]) && S[k] > 0) S[k] = Math.max(1, Math.round(S[k] * f)); return it; }
  const OLD_MAX = { dmg: 9, dmgPct: 25, fire: 25 }; // the old affix ranges, all on ilvlScale
  for (const k of DMG_KEYS) {
    const v = S[k]; if (!Number.isFinite(v) || v <= 0) continue;
    // the part above the best base roll of its slot was an affix: it drops to the new range and scale, and is gone off the damage slots
    const top = Math.max(0, ...BASES.filter(B => B.slot === it.slot && B.imp[k]).map(B => Math.round(B.imp[k][1] * sc))), base = Math.min(v, top), aff = v - base;
    const nb = base > 0 ? (PCT_KEYS.includes(k) ? Math.max(1, Math.round(base * Math.min(1, ps / sc))) : base) : 0;
    const na = aff > 0 && DMG_SLOTS.includes(it.slot) ? Math.max(1, Math.min(aff, Math.round(aff * AFFIX.find(a => a.k === k).max / OLD_MAX[k] * ps / sc))) : 0;
    if (nb + na > 0) S[k] = nb + na; else delete S[k];
  }
  return it;
}
// true when it changed the hero (its bag, stash and gear); a hero already on the new curve is left alone
export function migrateHero(h) {
  if (!h || h.dmgv >= 1) return false;
  for (const it of [...(h.bag || []), ...(h.stash || []), ...Object.values(h.gear || {})]) migrateItem(it);
  h.dmgv = 1; return true;
}
// a Forge step makes an item worth 10% more (an item past the Forge counts its stats before it, bs)
export const itemValue = it => Math.max(1, Math.round((it.cs ? SET_PRICE[it.t - 1] / 4 : it.em ? emberValue(it.em) : (5 + Object.entries(it.bs || it.stats).reduce((a, [k, v]) => a + (FLAGS.includes(k) ? 20 : v), 0)) * [1, 2.5, 5, 12, 10][it.rar]) * (1 + (it.up || 0) * .1) * GOLD_MUL));
export const priceOf = it => itemValue(it) * 3;
// what a slain monster drops: a list of { gold }, { rar, ilvl } and { cset } (the caller makes the items).
// m: { lv, elite (true/false), boss, big, king, hero (the hero's level: class-set drops are never above the tier they can wear) }; goldPct: the hero's gold find
// one roll on the drop table, per kill of a plain monster: set 1/250, legendary 1/150, rare 1/50, magic 1/10, common 1/3, else nothing.
// elites, big monsters and the extra boss items roll with x4 odds on everything above common and never come up empty (at least magic).
export const DROP = [[4, 1 / 250], [3, 1 / 150], [2, 1 / 50], [1, 1 / 10], [0, 1 / 3]];
function dropOne(R, m, mul) {
  let u = R();
  for (const [rar, p] of DROP) {
    const q = rar ? p * mul : p;
    if (u < q) return rar === 4 ? (R() < .5 ? { cset: setTierFor(Math.min(m.lv, m.hero || m.lv)) } : { rar: 4, ilvl: m.lv }) : { rar: mul > 1 ? Math.max(1, rar) : rar, ilvl: m.lv };
    u -= q;
  }
  return mul > 1 ? { rar: 1, ilvl: m.lv } : null;
}
export function lootRoll(R, m, goldPct) {
  const out = [], gf = (1 + goldPct / 100) * GOLD_MUL, king = m.boss, big = m.big && !king, push = d => { if (d) out.push(d); };
  if (m.elite) out.push({ gold: Math.max(1, Math.floor((40 + R() * 40) * (1 + m.lv * .25) * gf)) });
  if (R() < .65 || big || king) out.push({ gold: Math.max(1, Math.floor(((king ? 300 : big ? 30 : 3) + R() * (king ? 200 : big ? 30 : 7)) * (1 + m.lv * .25) * gf)) });
  if (king) {
    // a boss: one sure item that is legendary 1 in 3 (the Wyvern King: 1 in 2), else rare; a set piece 1 in 10; and two x4 rolls
    out.push({ rar: R() < (m.king ? 1 / 2 : 1 / 3) ? 3 : 2, ilvl: m.lv });
    if (R() < .1) out.push(R() < .5 ? { cset: setTierFor(Math.min(m.lv, m.hero || m.lv)) } : { rar: 4, ilvl: m.lv });
    push(dropOne(R, m, 4)); push(dropOne(R, m, 4));
  } else push(dropOne(R, m, m.elite || big ? 4 : 1));
  return out;
}
// experience for a kill: less when the monster is far below your level
export const killXp = (heroLvl, monLvl, monXp) => { const diff = heroLvl - monLvl; return Math.max(1, Math.round(monXp * (diff > 3 ? Math.max(.1, 1 - (diff - 3) * .2) : 1))); };

export const POTS = [
  { id: 'hp1', n: 'Minor Healing Draught', g: '!', css: '#ff6a5a', d: 'Restores 35% of your life', price: lvl => 8 + lvl * 2 },
  { id: 'hp2', n: 'Healing Draught', g: '!', css: '#ff3a4a', d: 'Restores 75% of your life', price: lvl => 25 + lvl * 5 },
  { id: 'mp', n: 'Mana Draught', g: '!', css: '#5a8aff', d: 'Restores 60% of your mana', price: lvl => 10 + lvl * 2 },
  { id: 'ret', n: 'Scroll of Return', g: '§', css: '#9fd0ff', d: 'Opens a portal home to Millbrook and back', price: lvl => 10 + 3 * lvl }, // 13 gold at level 1, 70 at 20, 160 at 50
];
export const CLASS_START = { turf: { name: 'Gravedigger', g: '/', stats: { dmg: 2 } }, herb: { name: 'Oak Staff', g: '|', stats: { dmg: 1, fire: 8 } }, poach: { name: 'Hunting Knives', g: '}', stats: { dmg: 2, crit: 2 } } };
export const TALENT_IDS = ['spade', 'wide', 'hide', 'after', 'kaars', 'twin', 'well', 'wild', 'fleet', 'eye', 'gut', 'pierce'];
export const SHOP_N = 9, SHOP_TIME = 240;
export const restockItems = (R, lvl, nextId) => Array.from({ length: SHOP_N }, (_, i) => makeItem(R, i < 3 ? 0 : i < 7 ? 1 : 2, Math.max(1, lvl), nextId()));
export function bountyOffer(R, lvl) {
  const pool = lvl < 4 ? ['wyrmling'] : lvl < 7 ? ['wyrmling', 'wyrmling', 'wyrmling', ...(lvl >= 5 ? ['witte'] : [])] : ['wyrmling', 'giant', 'fenwyvern', 'witte', 'veenlijk', ...(lvl >= 10 ? ['cultist'] : [])];
  const kind = pool[Math.floor(R() * pool.length)], need = ri(R, 10, 15);
  return { kind, need, gold: 20 + lvl * 8 + need * 2, xp: Math.round(xpNeed(lvl) * .25) };
}
// a bounty turned in: half the time a magic or rare item too
export const bountyItem = R => { const r = R(); return r < .5 ? (r < .15 ? 2 : 1) : -1; };
export const STORY = [
  { t: 'Whispers in the Fog', lv: 4, kind: 'witte', need: 5, gold: 90, rar: 1,
    intro: 'Sit, child. Do you hear the voices in the fog over Fenwood? Hedge Hags: the wild women of the woods. They sing travellers off the path. Silence five of them, and I will tell you why the beasts are waking.',
    end: 'Five fewer voices in the mist. Listen, then. The Hedge Hags sing because something under the hill is calling them. It started when the diggers delved too deep.' },
  { t: 'The Black Boar\'s Lair', lv: 7, kind: 'turfgraver', need: 1, gold: 220, rar: 2,
    intro: 'Old Hob the digger dug a pit under the barrow by the west road, looking for buried gold. He found a door. He went down, and what came back up is not Hob. Go down into The Undercroft and put The Black Boar to rest.',
    end: 'So Hob sleeps at last. Did you see where his spade pointed? North. Always north, to the old ruins. The one who calls the beasts waits there: The Wyvern Herald, and he speaks for a greater beast still.' },
  { t: 'The Wyvern Herald', lv: 9, kind: 'king', need: 1, gold: 500, rar: 3,
    intro: 'The Wyvern Herald was the first beast to tear out of the Bestiary. He calls the others in the name of his master, the Wyvern Lord, far off in the Spire of Castle Wyvernrest. Go to the ruins in the north and break the Herald\'s crown, and Millbrook may sleep again.',
    end: 'The crown is broken, and far away in his Spire the Wyvern Lord will have felt it. But listen... do you hear that? A bell. The old chapel sank under the eastern mere when I was a girl, and its bell rang again last night.' },
  { t: 'The Sunken Chapel', lv: 10, kind: 'klok', need: 1, gold: 700, rar: 4,
    intro: 'Under the mere by the north-east road stands what is left of our chapel. The bell-ringer stayed when the water came, and he rings for the Wolf-Men now. Go down the chapel stairs and silence The Cockatrice King.',
    end: 'The bell is quiet. With the king and his ringer gone, the strongest beasts are fighting over Millbrook: the Page Lords, beasts with names. Purple names, child, you will know them.' },
  { t: 'The Page Lords', lv: 11, kind: 'elite', need: 3, gold: 900, rar: 3,
    intro: 'Some beasts have their names written in the Bestiary, and a name makes them strong. Find three of them, anywhere in Millbrook or below it, and send them back to the pages.',
    end: 'Three names written back into the Bestiary. You have given Millbrook back its quiet, child. Stay a while. There are always more bounties on Sheriff Thomas\' board, and the beasts never stop trying.' },
];

// ---- Skills, RuneScape-style: three to gather out in the world, two to make in town. Every class can learn every skill;
// each class learns its own gathering skill 20% faster. Skill XP is kept as a total per skill; the level follows from it.
export const SKILLS = {
  dig: { n: 'Digging', g: '⛏', cls: 'turf', d: 'Cut peat and dig bog iron from the banks and bogs.' },
  forage: { n: 'Foraging', g: '✿', cls: 'herb', d: 'Pick herbs from the patches in the wild.' },
  trap: { n: 'Trapping', g: '◗', cls: 'poach', d: 'Set snares on the runs and trails of beasts.' },
  smith: { n: 'Smithing', g: '⚒', d: 'Forge goods, and smith any item up to +15 at the blacksmith.' },
  brew: { n: 'Brewing', g: '⚗', d: 'Brew draughts from herbs at the healer.' },
  fish: { n: 'Fishing', g: '≈', d: 'Fish the meres, ditches and pools.' },
  cook: { n: 'Cooking', g: '♨', d: 'Cook your catch at a fire. Cooked fish heals you slowly, even in a fight.' },
};
export const SKILL_IDS = Object.keys(SKILLS), SKILL_MAX = 30, CLASS_SKILL_BONUS = .2, UPGRADE_STEP = .07;
export const skillNeed = L => Math.round(30 * Math.pow(L, 1.5) + 20); // XP from level L to L+1
export function skillLv(xp) { let L = 1; xp = xp || 0; while (L < SKILL_MAX && xp >= skillNeed(L)) { xp -= skillNeed(L); L++; } return L; }
export const skillXpAt = L => { let t = 0; for (let k = 1; k < L; k++) t += skillNeed(k); return t; }; // total XP to reach level L
export const SKILL_XP_MAX = skillXpAt(SKILL_MAX);
export const skillGain = (sk, cls, xp) => Math.round(xp * (SKILLS[sk].cls === cls ? 1 + CLASS_SKILL_BONUS : 1));
// materials: they stack in the materials pouch (not in the bag)
export const MATS = {
  peat: { n: 'Peat', g: '▬', css: '#a8825a' }, iron: { n: 'Bog Iron', g: '◆', css: '#d0743a' }, blackiron: { n: 'Black Iron', g: '◆', css: '#8a9ac0' },
  marigold: { n: 'Marigold', g: '✿', css: '#ffb040' }, silverleaf: { n: 'Silverleaf', g: '✿', css: '#cfe6f2' }, nightshade: { n: 'Nightshade', g: '✿', css: '#b97aff' },
  hide: { n: 'Rabbit Hide', g: '◗', css: '#c8a070' }, pelt: { n: 'Fox Pelt', g: '◗', css: '#e8803a' }, scale: { n: 'Wyvern Scale', g: '◗', css: '#5ad0a0' },
  starmetal: { n: 'Starmetal', g: '◆', css: '#ffe27a' }, moonpetal: { n: 'Moonpetal', g: '✿', css: '#9ad8ff' }, drakehide: { n: 'Drake Hide', g: '◗', css: '#ff5a7a' },
  // dropped by monsters in the Wild Marches (WILD below); the Reeve stores them
  ember: { n: 'Brimstone Ember', g: '✦', css: '#ff7a3a' },
  ward: { n: 'Wardstone', g: '⬢', css: '#9ad0ff' }, // the Reeve sells it (WARD_COST stored embers); it keeps an item whole when a Forge attempt from +10 fails
  roach: { n: 'Raw Roach', g: '≈', css: '#b0c0c8' }, pike: { n: 'Raw Pike', g: '≈', css: '#8ab07a' }, eel: { n: 'Raw Eel', g: '≈', css: '#7a8aa0' }, sturgeon: { n: 'Raw Sturgeon', g: '≈', css: '#c8b0e0' },
  // cooked fish: eat it (pouch or the food button) to heal a share of your life over a few seconds
  c_roach: { n: 'Cooked Roach', g: '♨', css: '#e0b070', food: { hp: .2, t: 8 } }, c_pike: { n: 'Cooked Pike', g: '♨', css: '#e8a050', food: { hp: .35, t: 10 } },
  c_eel: { n: 'Cooked Eel', g: '♨', css: '#f09040', food: { hp: .5, t: 12 } }, c_sturgeon: { n: 'Cooked Sturgeon', g: '♨', css: '#ffb060', food: { hp: .75, t: 12 } },
  // draughts that make you stronger for a while (BUFF_T seconds)
  d_might: { n: 'Draught of Might', g: '⚗', css: '#ff7a4a', buff: ['might'] }, d_iron: { n: 'Ironskin Draught', g: '⚗', css: '#a0b0c8', buff: ['iron'] },
  d_swift: { n: 'Swiftness Draught', g: '⚗', css: '#7affc0', buff: ['swift'] }, d_hero: { n: "Hero's Elixir", g: '⚗', css: '#ffd84a', buff: ['might', 'iron', 'swift'] },
};
export const BUFFS = { might: { n: 'Might', d: '+25% damage', dmgPct: 25 }, iron: { n: 'Ironskin', d: '+40% armour', armorPct: 40 }, swift: { n: 'Swiftness', d: '+15% speed', speed: 15 } };
export const BUFF_IDS = Object.keys(BUFFS), BUFF_T = 300, EAT_CD = 2;
export const MAT_IDS = Object.keys(MATS), MAT_MAX = 999;
// gathering spots. get: [mat, min, max] always, [mat, chance] sometimes. uses: harvests before it must regrow (back, seconds); t: seconds of work
export const NODE_TYPES = {
  peat: { n: 'Peat Bank', sk: 'dig', lv: 1, xp: 10, t: 2.5, uses: 3, back: 120, get: [['peat', 1, 2], ['iron', .35]] },
  iron: { n: 'Iron Bog', sk: 'dig', lv: 5, xp: 25, t: 3, uses: 2, back: 150, get: [['iron', 1, 2], ['peat', .5]] },
  deep: { n: 'Deep Seam', sk: 'dig', lv: 20, xp: 50, t: 3.5, uses: 2, back: 180, get: [['blackiron', 1, 1], ['iron', .3]] },
  herb1: { n: 'Marigold Patch', sk: 'forage', lv: 1, xp: 10, t: 2, uses: 3, back: 120, get: [['marigold', 1, 2]] },
  herb2: { n: 'Silverleaf Patch', sk: 'forage', lv: 10, xp: 25, t: 2.5, uses: 2, back: 150, get: [['silverleaf', 1, 1], ['marigold', .4]] },
  herb3: { n: 'Nightshade Patch', sk: 'forage', lv: 20, xp: 50, t: 3, uses: 2, back: 180, get: [['nightshade', 1, 1], ['silverleaf', .3]] },
  snare1: { n: 'Rabbit Run', sk: 'trap', lv: 1, xp: 10, t: 2.5, uses: 3, back: 120, get: [['hide', 1, 1], ['hide', .3]] },
  snare2: { n: 'Fox Trail', sk: 'trap', lv: 10, xp: 25, t: 3, uses: 2, back: 150, get: [['pelt', 1, 1], ['hide', .4]] },
  snare3: { n: 'Wyvern Nest', sk: 'trap', lv: 20, xp: 50, t: 3.5, uses: 2, back: 180, get: [['scale', 1, 1], ['pelt', .3]] },
  star: { n: 'Starfall Crater', sk: 'dig', lv: 25, xp: 80, t: 4, uses: 2, back: 240, get: [['starmetal', 1, 1], ['blackiron', .3]] },
  herb4: { n: 'Moonpetal Glade', sk: 'forage', lv: 25, xp: 80, t: 3.5, uses: 2, back: 240, get: [['moonpetal', 1, 1], ['nightshade', .3]] },
  snare4: { n: 'Drake Den', sk: 'trap', lv: 25, xp: 80, t: 4, uses: 2, back: 240, get: [['drakehide', 1, 1], ['scale', .3]] },
  fish1: { n: 'Roach Swim', sk: 'fish', lv: 1, xp: 10, t: 3, uses: 3, back: 120, get: [['roach', 1, 1], ['roach', .3]] },
  fish2: { n: 'Pike Reeds', sk: 'fish', lv: 10, xp: 25, t: 3.5, uses: 3, back: 150, get: [['pike', 1, 1], ['roach', .4]] },
  fish3: { n: 'Eel Hole', sk: 'fish', lv: 20, xp: 50, t: 4, uses: 2, back: 180, get: [['eel', 1, 1], ['pike', .3]] },
  fish4: { n: 'Sturgeon Pool', sk: 'fish', lv: 25, xp: 80, t: 4.5, uses: 2, back: 240, get: [['sturgeon', 1, 1], ['eel', .3]] },
  // not a gathering spot: you cook at it (recipes with at: 'fire')
  fire: { n: 'Cooking Fire', sk: 'cook', lv: 1, fire: true },
};
export const isFire = type => !!(NODE_TYPES[type] && NODE_TYPES[type].fire);
export function gatherRoll(R, type) {
  const T = NODE_TYPES[type], got = {}; if (!T) return got;
  for (const [m, a, b] of T.get) { const n = b === undefined ? (R() < a ? 1 : 0) : ri(R, a, b); if (n) got[m] = (got[m] || 0) + n; }
  return got;
}
// making things in town: draughts at the healer (brew), goods for the village at the blacksmith (smith)
export const RECIPES = [
  { id: 'hp1', sk: 'brew', lv: 1, xp: 25, need: { marigold: 2 }, pot: 'hp1', n: 1 },
  { id: 'mp', sk: 'brew', lv: 5, xp: 35, need: { marigold: 3 }, pot: 'mp', n: 1 },
  { id: 'hp2', sk: 'brew', lv: 10, xp: 120, need: { silverleaf: 2, marigold: 1 }, pot: 'hp2', n: 1 },
  { id: 'hp2x', sk: 'brew', lv: 20, xp: 180, need: { nightshade: 1, silverleaf: 1 }, pot: 'hp2', n: 3 },
  { id: 'shoes', sk: 'smith', lv: 1, xp: 30, need: { peat: 2, iron: 1 }, gold: 12, name: 'Horseshoes for the stable' },
  { id: 'tools', sk: 'smith', lv: 5, xp: 100, need: { peat: 2, iron: 3 }, gold: 45, name: 'Tools for the farmers' },
  { id: 'blades', sk: 'smith', lv: 20, xp: 200, need: { peat: 3, blackiron: 2 }, gold: 120, name: 'Blades for the guard' },
  { id: 'crown', sk: 'smith', lv: 25, xp: 320, need: { peat: 3, starmetal: 2, blackiron: 1 }, gold: 300, name: 'A starmetal circlet for the reeve' },
  // draughts that make you stronger: they need something from every gathering skill
  { id: 'might', sk: 'brew', lv: 8, xp: 60, need: { marigold: 2, peat: 1, hide: 1 }, mat: 'd_might', n: 1 },
  { id: 'iron', sk: 'brew', lv: 15, xp: 120, need: { silverleaf: 2, iron: 2, pike: 1 }, mat: 'd_iron', n: 1 },
  { id: 'swift', sk: 'brew', lv: 22, xp: 200, need: { nightshade: 1, pelt: 2, eel: 1 }, mat: 'd_swift', n: 1 },
  { id: 'hero', sk: 'brew', lv: 25, xp: 300, need: { moonpetal: 1, drakehide: 1, sturgeon: 1 }, mat: 'd_hero', n: 1 },
  // cooking, at a fire: a cook can burn the fish; the higher your level above the recipe, the less often
  { id: 'c_roach', sk: 'cook', lv: 1, xp: 15, need: { roach: 1 }, mat: 'c_roach', n: 1, at: 'fire' },
  { id: 'c_pike', sk: 'cook', lv: 10, xp: 35, need: { pike: 1 }, mat: 'c_pike', n: 1, at: 'fire' },
  { id: 'c_eel', sk: 'cook', lv: 20, xp: 70, need: { eel: 1 }, mat: 'c_eel', n: 1, at: 'fire' },
  { id: 'c_sturgeon', sk: 'cook', lv: 25, xp: 110, need: { sturgeon: 1 }, mat: 'c_sturgeon', n: 1, at: 'fire' },
];
export const burnChance = (L, lv) => Math.max(0, Math.min(45, 45 - (L - lv) * 4.5)) / 100;
export const COOK_MAX = 10; // fish per click at the fire
// ---- the Forge: every item can be smithed from +1 to +15 at the blacksmith (UPGRADE_STEP more stats a step).
// FORGE[rarity]: the core ore, the extra ore (set: 1 starmetal per 3 steps, ember: 1 Brimstone Ember per 2), the Smithing level
// from +1, +6 and +11, and the XP factor. Rarity 4 is a world or class set, 5 is ember gear.
export const FORGE_MAX = 15;
export const FORGE = {
  0: { ore: 'peat', lv: [1, 8, 13], xp: 1 },
  1: { ore: 'iron', lv: [5, 12, 17], xp: 1.5 },
  2: { ore: 'blackiron', lv: [15, 20, 25], xp: 2.5 },
  3: { ore: 'starmetal', lv: [25, 28, 30], xp: 4 },
  4: { ore: 'blackiron', extra: 'starmetal', per: 3, lv: [20, 25, 28], xp: 3 },
  5: { ore: 'starmetal', extra: 'ember', per: 2, lv: [28, 30, 30], xp: 4.5 },
};
// the chance that an attempt at +n works: +1 to +5 always; from +10 a failed attempt destroys the item (unless a Wardstone guards it)
export const FORGE_CHANCE = [1, 1, 1, 1, 1, 1, .85, .75, .65, .55, .5, .45, .4, .35, .3, .25];
export const forgeChance = n => FORGE_CHANCE[n] ?? 0;
// FORGE_KEEP: stats the Forge leaves as they are (ember gear's hero-against-hero percents)
export const FORGE_KEEP = ['pvpDef', 'pvpDmg'];
export const FORGE_BREAK = 10, WARD_COST = 60; // WARD_COST: stored embers for one Wardstone at the Reeve
export const forgeRar = it => it.em ? 5 : it.cs ? 4 : Math.max(0, Math.min(4, it.rar | 0));
// what the next step (+n) of this item costs: { n, lv, need, gold, xp }, or null at +15
export function forgeNeed(it) {
  const n = (it.up || 0) + 1, F = FORGE[forgeRar(it)]; if (!F || n > FORGE_MAX) return null;
  const need = { [F.ore]: Math.ceil(1.5 * n) }; if (F.extra) need[F.extra] = (need[F.extra] || 0) + Math.ceil(n / F.per);
  return { n, lv: F.lv[n >= 11 ? 2 : n >= 6 ? 1 : 0], need, gold: Math.round(n * .1 * itemValue(it)), xp: Math.round(20 * n * F.xp) };
}
// Salvage at the smith: an item from the bag goes back into Forge ore, by forgeRar (0 common .. 3 legendary, 4 class set, 5 ember);
// a forged item also gives back SALVAGE_BACK of the core ore put into it (rounded down). Rare and up (SALVAGE_SURE) and every
// forged item need a yes first (salvageAsk). A tier-1 class-set piece (bought for SET_PRICE[0]) gives SALVAGE_SET1 instead,
// so Starmetal stays behind Digging and not behind a cheap shop buy.
export const SALVAGE = [{ peat: 1 }, { iron: 1 }, { blackiron: 2 }, { starmetal: 1 }, { starmetal: 1 }, { starmetal: 1, ember: 5 }];
export const SALVAGE_SET1 = { blackiron: 2 };
export const SALVAGE_BACK = .25, SALVAGE_SURE = 2;
export const salvageAsk = it => forgeRar(it) >= SALVAGE_SURE || (it.up | 0) > 0;
export function salvageGet(it) {
  const r = forgeRar(it), got = { ...(it.cs && it.t === 1 ? SALVAGE_SET1 : SALVAGE[r]) }, up = Math.max(0, Math.min(FORGE_MAX, it.up | 0)), ore = FORGE[r].ore;
  let put = 0; for (let n = 1; n <= up; n++) put += Math.ceil(1.5 * n);
  const back = Math.floor(put * SALVAGE_BACK); if (back) got[ore] = (got[ore] || 0) + back;
  return got;
}
// the item at +n (0-15): a class-set piece is rebuilt from the rules; any other item keeps its stats before the Forge in bs
export function upgradeItem(it, n) {
  n = Math.max(0, Math.min(FORGE_MAX, n | 0));
  if (it.cs) return classSetPiece(null, it.cls, it.t, it.slot, it.id, n);
  const bs = it.bs || { ...it.stats }, stats = {};
  for (const k in bs) stats[k] = FLAGS.includes(k) ? 1 : FORGE_KEEP.includes(k) ? bs[k] : Math.max(1, Math.round(bs[k] * (1 + n * UPGRADE_STEP)));
  const o = { ...it, name: String(it.name).replace(/ \+\d+$/, '') + (n ? ' +' + n : ''), stats, bs };
  if (n) o.up = n; else { delete o.up; delete o.bs; }
  return o;
}
// class-set pieces smithed before the Forge (+1, +2, +3 at 12% a step) become +2, +3 and +5; once per hero (forgev = 1 after)
export const FORGE_OLD = [0, 2, 3, 5];
export function forgeMigrate(h) {
  if (!h || h.forgev >= 1) return false;
  for (const L of [h.bag, h.stash]) if (Array.isArray(L)) L.forEach((it, i) => { if (it && it.cs && it.up) L[i] = upgradeItem(it, FORGE_OLD[Math.min(3, it.up)] ?? it.up); });
  for (const s in h.gear || {}) { const it = h.gear[s]; if (it && it.cs && it.up) h.gear[s] = upgradeItem(it, FORGE_OLD[Math.min(3, it.up)] ?? it.up); }
  h.forgev = 1; return true;
}
export const hasMats = (mats, need) => Object.entries(need).every(([m, n]) => (mats[m] || 0) >= n);
export const takeMats = (mats, need) => { for (const [m, n] of Object.entries(need)) if ((mats[m] -= n) <= 0) delete mats[m]; };

// ---- hits: the game rolls them, the server checks each one against the most that hit could do
// lo, hi: the base roll; fire: fire damage (fire stat) or not (Thorne's Spade talent); mul: the most the roll is multiplied by;
// crit: it can crit; flat: a fixed amount instead of a roll; n: hits on one monster per second at most; r: reach from the hero (m);
// cls: only that class has it; item: only with that item flag (gear or set bonus); co: the whole hit times this (for skills that land many times a second)
export const MELEE_MUL = { turf: 1.1, herb: .75, poach: .85 };
export const FIN_MUL = 1.6;  // the heaviest blow of the combo (Smash)
export const REND_MUL = 1.25, BLEED = .3; // Rend: a lighter third blow, then each bleed tick is this much of it (before a crit)
export const HIT = {
  melee: { lo: 12, hi: 19, mul: 'melee', crit: 1, n: 4, r: 4 }, fist: { lo: 4, hi: 7, crit: 1, n: 4, r: 4 },
  leap: { lo: 20, hi: 28, crit: 1, n: 2, r: 8, cls: 'turf' }, after: { lo: 20, hi: 31, mul: 'after', crit: 1, n: 2, r: 8, cls: 'turf' },
  sweep: { lo: 22, hi: 31, crit: 1, n: 2, r: 8, cls: 'turf' }, quake: { lo: 16, hi: 22, crit: 1, n: 4, r: 9, cls: 'turf' },
  nova: { lo: 20, hi: 28, fire: 1, crit: 1, n: 2, r: 9, cls: 'herb' }, bolt: { lo: 16, hi: 23, fire: 1, crit: 1, n: 5, r: 30, cls: 'herb', co: .5 },
  wisp: { lo: 7, hi: 10, fire: 1, crit: 1, n: 4, r: 30, cls: 'herb', co: .6 }, gnova: { lo: 10, hi: 16, crit: 1, n: 8, r: 30, item: 'nova' },
  arrow: { lo: 14, hi: 20, crit: 1, n: 14, r: 40, cls: 'poach', co: .35 }, trap: { lo: 30, hi: 40, crit: 1, n: 2, r: 40, cls: 'poach' }, rain: { lo: 8, hi: 12, crit: 1, n: 15, r: 30, cls: 'poach', co: .3 },
  thorns: { flat: 12, crit: 1, n: 3, r: 6, item: 'thorns' }, bleed: { lo: 12, hi: 19, mul: 'bleed', n: 3, r: 40, cls: 'turf' }, burn: { flat: 4, n: 3, r: 40, cls: 'herb' },
};
export const lvlMul = lvl => 1 + (lvl - 1) * .03;
export const critMul = gut => 1.5 + gut * .1;
// one roll of damage: the same sum in the game and on the server
export const dmgOf = (base, st, lvl, fire, spade) => Math.round((base + st.dmg) * (1 + st.dmgPct / 100) * lvlMul(lvl) * (fire ? 1 + st.fire / 100 : 1 + spade * .06));
// the stats a hero hits with: gear, set bonuses, draughts still working (t: seconds since 1970), the Candlelight talent
export function hitStats(h, t) {
  const st = { dmg: 0, dmgPct: 0, fire: 0 }, gear = Object.values(h.gear || {}).filter(Boolean);
  for (const it of gear) for (const k in st) st[k] += it.stats && it.stats[k] || 0;
  for (const S of ALL_SETS) { const n = gear.filter(g => g.set === S.id).length; for (const b in S.bonus) if (n >= +b) for (const k in st) st[k] += S.bonus[b][k] || 0; }
  for (const b in h.buffs || {}) if (h.buffs[b] > t && BUFFS[b]) st.dmgPct += BUFFS[b].dmgPct || 0;
  st.fire += ((h.tal || {}).kaars || 0) * 10;
  return st;
}
const hasFlag = (h, f) => { const gear = Object.values(h.gear || {}).filter(Boolean); return gear.some(it => it.stats && it.stats[f]) || ALL_SETS.some(S => { const n = gear.filter(g => g.set === S.id).length; return Object.entries(S.bonus).some(([b, B]) => n >= +b && B[f]); }); };
// can this hero deal this kind of hit at all (its class, an item flag)
export const hitAllowed = (h, k) => { const H = HIT[k]; return !!H && (!H.cls || H.cls === h.cls) && (!H.item || hasFlag(h, H.item)); };
// a player the server holds no hero for (the server copy is off, or not there yet): checked as a well-geared hero of the class and level it reports
// (world.js keeps that class for the session and lets that level rise one step at a time); no item flags: Ghost Nova and Thorns need a server hero
// the reference gear of the balance (the DPS bot uses it too): per slot the strongest of 3,000 fixed rolls of each of rarity 2-4 at item level lvl,
// weighed for that class (the Alchemist also counts fire). Rolled once per class and level, then kept.
const BEST = new Map();
export function BEST_GEAR(cls, lvl) {
  cls = Object.hasOwn(MELEE_MUL, cls) ? cls : 'turf'; lvl = Math.max(1, Math.min(MAXLV, Math.round(lvl) || 1));
  const key = cls + lvl; if (BEST.has(key)) return BEST.get(key);
  let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647, best = {};
  for (let i = 0; i < 3000; i++) for (const rar of [2, 3, 4]) { const it = makeItem(R, rar, lvl, i + 1), st = it.stats, w = (st.dmg || 0) * 3 + (st.dmgPct || 0) + (cls === 'herb' ? st.fire || 0 : 0); if (!best[it.slot] || w > best[it.slot].w) best[it.slot] = { w, it }; }
  const gear = Object.fromEntries(Object.entries(best).map(([k, v]) => [k, v.it])); BEST.set(key, gear); return gear;
}
// a player the server holds no hero for (the server copy is off, or not there yet): checked as a hero of the class and level it reports
// (world.js keeps that class for the session and lets that level rise one step at a time) in the reference gear, Might on, the damage talents full;
// no item flags: Ghost Nova and Thorns need a server hero. Such damage never pays out loot either (world.js kill).
export const looseHero = (cls, lvl) => { const r = Math.min(5, lvl - 1), G = BEST_GEAR(cls, lvl), gear = {};
  for (const k in G) { const st = { ...G[k].stats }; for (const f of FLAGS) delete st[f]; gear[k] = { ...G[k], stats: st }; }
  return { cls: Object.hasOwn(MELEE_MUL, cls) ? cls : 'turf', lvl, tal: { spade: r, gut: r, after: r, kaars: r }, buffs: { might: Infinity }, gear }; };
// the most one hit of kind k can do for this hero on a monster of level mlv (a draught that ran out in the last 5 s still counts: the clocks differ a little; 5% slack for gear or a talent the game has a moment before the server)
export const hitCo = k => HIT[k] && HIT[k].co || 1;
export function hitMax(h, k, t, mlv) {
  const H = HIT[k]; if (!H) return 0;
  const tal = h.tal || {}, lvl = h.lvl || 1, st = hitStats(h, t - 5);
  const mul = H.mul === 'melee' ? (MELEE_MUL[h.cls] || 1) * FIN_MUL : H.mul === 'after' ? (tal.after || 0) * .2 : H.mul === 'bleed' ? (MELEE_MUL[h.cls] || 1) * REND_MUL * BLEED : 1;
  const base = H.flat !== undefined ? H.flat : dmgOf(H.hi, st, lvl, H.fire, tal.spade || 0) * mul * hitCo(k);
  const gap = Number.isFinite(mlv) ? dmgOutMul(mlv - lvl) : 1; // a monster far above you takes less
  return Math.ceil(base * (H.crit ? critMul(tal.gut || 0) : 1) * gap * 1.05) + 2;
}

// ---- bosses: their life (times the level growth) is set per boss, so a solo fight in the reference gear at the boss's level lasts
// about 75 s at level 50 and proportionally less below; one hit takes at most BOSS_HIT of a boss's life. A boss kind in an ordinary camp
// (the Black Boar among other monsters) keeps x1.5.
export const BOSS_HP = { turfgraver: 5.2, king: 5.3, klok: 6.2, barrowking: 15, basiliskqueen: 29.6, wyvernlord: 30.5, morvrax: 7.8 }, BOSS_HIT = .04;
export const monHp = (hp, kind, kBoss, inBossCamp, lv) => Math.round(hp * (1 + (lv - 1) * .32) * (kBoss ? inBossCamp && BOSS_HP[kind] || 1.5 : 1));
export const bossHitCap = maxHp => Math.max(1, Math.ceil(maxHp * BOSS_HIT));

// ---- a boss's own moves (Morvrax): Charge (rush), Leap and Gust, and its rage from half its life. The numbers are in its kind
// (KINDS rush, leap, gust, rage, the same in the server's world.json); the game and the server pick, aim and move them with these.
// Each move marks the ground first (at least 1 s); each player checks whether it was hit, and a roll or dash still dodges it.
export const BOSS_GAP = 3, BOSS_LEASH = 28; // after a new move no other new move for BOSS_GAP s; a boss turns home past BOSS_LEASH m from it
// enraged, every wait of the boss is shorter
export const bossCdK = (K, e) => e.rage && K.rage ? K.rage.cd : 1;
// time to rage: once, at K.rage.at of its life
export const bossRage = (K, e) => !!K.rage && !e.rage && e.hp > 0 && e.hp <= e.maxHp * K.rage.at;
// which new move now, or null: d = distance to its target, near = the distance of every hero it can see.
// The first wait of each move starts when the fight does (a share of its own wait).
export function bossMove(K, e, now, d, near) {
  if (!K.rush && !K.leap && !K.gust) return null;
  const k = bossCdK(K, e);
  if (K.leap) e.leapT ??= now + K.leap.every * .5 * k; if (K.rush) e.rushT ??= now + K.rush.every * .4 * k; if (K.gust) e.gustT ??= now + K.gust.every * .5 * k;
  if (now < (e.newT || 0)) return null;
  if (K.leap && d > K.leap.min && now >= e.leapT) return 'leap';
  if (K.rush && d > K.rush.min && now >= e.rushT) return 'rush';
  if (K.gust && now >= e.gustT && near.some(x => x >= K.gust.min && x <= K.gust.max)) return 'gust';
  return null;
}
// a spot the boss may go to: at most BOSS_LEASH - 1 m from home (hx, hz)
export function leashPt(hx, hz, x, z) { const dx = x - hx, dz = z - hz, d = Math.hypot(dx, dz), m = BOSS_LEASH - 1; return d <= m ? [x, z] : [hx + dx / d * m, hz + dz / d * m]; }
// how far a rush from (x, z) along angle a (0 = +z, the game's face) may run: len, or less where it would leave the leash
export function rushLen(hx, hz, x, z, a, len) {
  const ux = Math.sin(a), uz = Math.cos(a), rx = x - hx, rz = z - hz, m = BOSS_LEASH - 1, b = rx * ux + rz * uz, c = rx * rx + rz * rz - m * m;
  if (c > 0) return 0; return Math.max(0, Math.min(len, -b + Math.sqrt(Math.max(0, b * b - c))));
}
// a move under way: { k: 'rush' | 'leap', t0, wd (wind-up s), u (run s), x, z (start), x1, z1 (end) }. Where the boss is at time t:
// a rush stands for its wind-up, then runs its strip in u s; a leap crouches for 45% of its wind-up, then flies to its landing spot
export function bossActPos(A, t) {
  const s = A.k === 'rush' ? A.t0 + A.wd : A.t0 + A.wd * .45, len = A.k === 'rush' ? A.u : A.wd * .55, u = Math.max(0, Math.min(1, (t - s) / len));
  return [A.x + (A.x1 - A.x) * u, A.z + (A.z1 - A.z) * u, u];
}
// is (px, pz) where the rushing boss is now: in the strip (from x, z along angle a, w wide), within his body length (RUSH_BODY m) behind the
// `done` metres he has run (so a hero who stepped out and walks back in behind him is not hit)
export const RUSH_BODY = 8;
export function inRush(o, px, pz, done) {
  const ux = Math.sin(o.a), uz = Math.cos(o.a), rx = px - o.x, rz = pz - o.z, along = rx * ux + rz * uz;
  return along >= Math.max(-1, done - RUSH_BODY) && along <= done && Math.abs(rx * uz - rz * ux) <= o.w / 2;
}

// ---- the level gap (monster level minus hero level): up to 2 levels above you nothing changes; then you hit softer and it hits harder,
// till at 10 above you do 30% and take 1.8x. Monsters below you give nothing extra (they already give less XP).
export const GAP_FREE = 2;
export const GAP_MAX = 10; // from 10 levels above you it gets no worse
const gapOf = gap => Number.isFinite(gap) ? Math.max(0, Math.min(GAP_MAX, gap) - GAP_FREE) : 0; // no level known: no gap
export const dmgOutMul = gap => 1 - gapOf(gap) * .0875;
export const dmgInMul = gap => 1 + gapOf(gap) * .1;

// ---- duels: two heroes challenge each other; the server keeps a duel HP pool for both and checks every hit.
// Your own HP is not touched: whoever drops to 1 duel HP loses, nobody dies and nobody loses anything.
// MUL: a hit on a hero does half; CRIT: a crit on a hero is x1.4; LV: at most this many levels apart; R: challenge range (m);
// GO: the countdown (s); T: the longest duel (s), then it is a draw; FAR: the duel ring across (whoever leaves it loses);
// DPS: all your hits together do at most this many times your biggest hit per second; HIT, SEC: one hit at most HIT, all hits in a second at most SEC
// of the other hero's duel HP (a hit over it is cut down); ASK: one challenge to the same hero per ASK s;
// NO: after a "No thanks" that hero can't challenge you again for NO s; OPEN: a challenge can be accepted for OPEN s
export const DUEL = { MUL: .5, CRIT: 1.4, LV: 5, R: 15, GO: 3, T: 120, FAR: 40, DPS: 1.75, HIT: .15, SEC: .2, ASK: 15, NO: 60, OPEN: 30 };
// the Tourney Field's fixed duel rings (area -> [x, z] centres, DUEL.FAR across): a duel that starts with both heroes
// inside one is fought in that ring. They must match the tile's marks with duel: true (check.mjs checks that).
// Trading between two heroes the server keeps, both in Millbrook: N bag items and gold each, within R m of each other; ASK s to answer
// an offer, IDLE s without a change ends it
export const TRADE = { N: 6, R: 8, ASK: 30, IDLE: 60 };
export const DUEL_RINGS = { '1_-2': [[36, -22], [84, -22], [36, 22], [84, 22]] };
// the arena ring both heroes stand in (1 m inside its edge), or null
export const duelRingAt = (ar, A, B) => (DUEL_RINGS[ar] || []).find(([x, z]) => [A, B].every(P => Math.hypot(P.x - x, P.z - z) <= DUEL.FAR / 2 - 1)) || null;
export const CLASS_HP = { turf: [110, 16], herb: [85, 11], poach: [95, 13] }; // HP at level 1, HP per level (the game's classes use these too)
// a hero's duel HP: its full HP from class, level, gear, set bonuses and the Hide talent (like the game's own max HP)
export function duelHp(h) {
  const C = CLASS_HP[h.cls] || CLASS_HP.turf, lvl = h.lvl || 1, gear = Object.values(h.gear || {}).filter(Boolean);
  let hp = 0; for (const it of gear) hp += it.stats && it.stats.hp || 0;
  for (const S of ALL_SETS) { const n = gear.filter(g => g.set === S.id).length; for (const b in S.bonus) if (n >= +b) hp += S.bonus[b].hp || 0; }
  return Math.round(C[0] + (lvl - 1) * C[1] + hp + ((h.tal || {}).hide || 0) * 10);
}
// the most one hit of kind k can do to another hero in a duel (no level gap between heroes; a crit is DUEL.CRIT, not the full crit)
export const duelMax = (h, k, t) => { const H = HIT[k]; return H ? Math.ceil(hitMax(h, k, t) * DUEL.MUL * (H.crit ? DUEL.CRIT / critMul((h.tal || {}).gut || 0) : 1)) : 0; };
// the most all of a hero's hits together can do in one second of a duel: DUEL.DPS times its biggest hit
export const duelBudget = (h, t) => Math.floor(DUEL.DPS * Math.max(0, ...Object.keys(HIT).filter(k => hitAllowed(h, k)).map(k => duelMax(h, k, t))));

// ---- the Wild Marches: the map tiles east of the King's Chase. How wild it is (1..MAX) follows the world X (TILE_M * i + local x):
// Wild 1 at X0 (the west edge of the Marches), Wild MAX at X0 + SPAN (the far east). Monsters slain there drop Brimstone Embers
// (emberDrop: a material in the pouch); the Reeve at the gate (a tile person with shop: 'embers', never inside the Marches,
// check.mjs checks that) keeps them as stored embers and sells ember gear for stored embers only.
// toll roads: a hero opens every area but Millbrook for good, for gold, at the toll-keeper by a gate. An area can be opened from an
// open area next to it on the map grid, from level ROAD_LV - ROAD_UNDER. ROAD_LV: the lowest monster level there (a town: 1; check.mjs
// keeps it equal to world.json). A road costs what a new hero has earned by the time it may open it (measured: about 470 gold at level 8,
// the level for the first forest roads), and grows with the level there.
export const ROAD_LV = { '-1_-2': 21, '0_-2': 20, '1_-2': 6, '2_-2': 9, '3_-2': 15, '4_-2': 33, '-2_-1': 26, '-1_-1': 25, '0_-1': 1, '1_-1': 15, '2_-1': 20, '3_-1': 15, '4_-1': 32, '-2_0': 13, '-1_0': 10, '1_0': 15, '2_0': 20, '3_0': 36, '-2_1': 16, '-1_1': 13, '0_1': 10, '1_1': 17, '2_1': 31, '3_1': 35, '-1_2': 15, '0_2': 14, '1_2': 32, '2_2': 33, '3_2': 40 };
export const ROAD_UNDER = 2, ROAD_GOLD = 150, ROAD_FIRST = 150, ROADS_MAX = 64;
export const roadCost = a => ROAD_LV[a] <= 1 ? ROAD_FIRST : Math.round(ROAD_GOLD * (1 + ROAD_LV[a] * .25) / 50) * 50;
export const roadOpen = (roads, a) => a === '0_0' || (Array.isArray(roads) && roads.includes(a));
const gridXZ = a => a.split('_').map(Number);
export const roadNext = (a, b) => { const [x, z] = gridXZ(a), [u, v] = gridXZ(b); return Math.abs(x - u) + Math.abs(z - v) === 1; };
// why a hero cannot open the road from area `from` to `to` now (null: it can)
export function roadWhyNot(roads, from, to, lvl, gold) {
  if (!Object.hasOwn(ROAD_LV, to)) return 'There is no road there';
  if (roadOpen(roads, to)) return 'That road is open to you already';
  if (!roadOpen(roads, from) || !roadNext(from, to)) return 'That road does not start here';
  if (lvl < ROAD_LV[to] - ROAD_UNDER) return `The toll-keeper lets you through from level ${ROAD_LV[to] - ROAD_UNDER}`;
  if (gold < roadCost(to)) return `The toll is ${roadCost(to)} gold`;
  return null;
}
// ---- homes: one resident in an area builds a house for a hero, HOME_MAX levels, each paid to the resident (gold and materials) while
// the road there is open. The house sends what the resident gathers to the Storehouse (the warehouse) in Millbrook, per hour by level; its
// store holds HOME_FULL hours of that. Only the server counts it, so only a hero the realm keeps has houses. h.homes[ar] = { lv, t, got }:
// t is when the counting starts (seconds), got what was waiting at t (parts of one too, so collecting often loses nothing).
// Prices: building is about an hour of play at the level of the area (measured with a bot: about 1,700 gold an hour at level 12 in the
// Greywood, about 42,500 at level 31 in the Iron Hills), each later level more.
// kind: which house the game draws (never a class or monster id: the public wiki refuses those); x, z: where the resident stands in the area; house: the middle of the house; HOME_R: how close to the resident you stand to build (m).
export const HOME_MAX = 5, HOME_FULL = 20, HOME_R = 8;
export const HOMES = {
  '-1_0': { kind: 'cottage', who: 'Mother Wenna', role: 'Herb-wife', n: 'Herb-wife\'s Cottage', x: 143, z: -1, house: [141, -7],
    lv: [{ gold: 1500, need: {}, rate: { marigold: 1 } }, { gold: 2500, need: { silverleaf: 10 }, rate: { marigold: 2 } },
      { gold: 4000, need: { silverleaf: 20 }, rate: { marigold: 2, silverleaf: 1 } }, { gold: 6000, need: { nightshade: 10 }, rate: { marigold: 2, silverleaf: 2 } },
      { gold: 9000, need: { nightshade: 20 }, rate: { marigold: 2, silverleaf: 2, nightshade: 1 } }],
    tale: ['The autumn gales took my roof, dear, and I sleep under the oaks now. Build me a cottage, and every hour I will send a basket of herbs down the road to the Storehouse in Millbrook.',
      'A roof again! The marigold dries on the beams now. Bring me silverleaf for a loft, and I can pick twice as much.',
      'The loft smells of summer. Give me a drying shed and I will send silverleaf as well: I know where it grows thickest by the brook.',
      'Silverleaf dries best in the dark, and now I have the dark for it. With a cellar of stone I could keep nightshade too. Carefully.',
      'Nightshade sulks in the light. One more room, a still for the sharp herbs, and you will have nightshade from me every hour.',
      'Look at it: a proper herb-house. The whole forest comes through my door now, and the best of it goes to you.'] },
  '2_1': { kind: 'mine', who: 'Old Brannoc', role: 'Miner', n: 'Brannoc\'s Mine', x: -141, z: -39, house: [-143, -45],
    lv: [{ gold: 40000, need: {}, rate: { iron: 2 } }, { gold: 65000, need: { blackiron: 10 }, rate: { iron: 4 } },
      { gold: 100000, need: { blackiron: 20 }, rate: { iron: 4, blackiron: 1 } }, { gold: 150000, need: { starmetal: 10 }, rate: { iron: 4, blackiron: 2 } },
      { gold: 225000, need: { starmetal: 20 }, rate: { iron: 4, blackiron: 2, starmetal: 1 } }],
    tale: ['The hill came down on my mine, and on my hut with it. Forty years I dug here. Put a roof over me and clear the mouth, and I will send ore down to the Storehouse in Millbrook, every hour.',
      'Dry again, and the mouth is open. Bog iron for now: the good seams are deeper. Bring me black iron for proper props, and I dare go further.',
      'Good timber holds the hill. Down there the black iron runs like a river. A cart on rails, and I can send you some of that too.',
      'The cart sings on the rails. If I had a furnace I could melt the black iron clean, twice as much. It wants starmetal for its belly, though.',
      'That furnace roars like a wyvern. One thing more: a winch, to reach the old star-pit at the bottom. Nobody has been down there since my father.',
      'The star-pit is ours again. Every hour a little starmetal comes up on the rope. Forty years, and I never thought I would see it shine.'] },
};
export const HOME_IDS = Object.keys(HOMES);
export const homeLv = (homes, ar) => Math.max(0, Math.min(HOME_MAX, (homes && homes[ar] && homes[ar].lv) | 0));
export const homeRate = (ar, lv) => (HOMES[ar] && lv > 0 && HOMES[ar].lv[lv - 1].rate) || {};
// what waits in the store of the house in area ar at time now (seconds): whole pieces, or with raw the parts of one too
export function homeStore(ar, home, now, raw) {
  const out = {}; if (!home) return out;
  const r = homeRate(ar, home.lv), hrs = Math.max(0, (now - home.t) / 3600);
  for (const m in r) { const v = Math.min(r[m] * HOME_FULL, ((home.got && home.got[m]) || 0) + r[m] * hrs), n = raw ? Math.floor(v * 1000) / 1000 : Math.floor(v); if (n > 0) out[m] = n; }
  return out;
}
// how full the store is (0 to 1): the fullest of its materials
export const homeFull = (ar, home, now) => { const r = homeRate(ar, home && home.lv), s = homeStore(ar, home, now, true); return Math.max(0, ...Object.keys(r).map(m => (s[m] || 0) / (r[m] * HOME_FULL))); };
export const needText = need => Object.entries(need).map(([m, n]) => `${n} ${MATS[m].n}`).join(' and ');
// why a hero cannot build (or raise) the house in area ar now (null: it can)
export function homeWhyNot(homes, roads, ar, gold, mats) {
  const H = HOMES[ar]; if (!H) return 'Nobody here builds a house';
  if (!roadOpen(roads, ar)) return 'This road is not open to you';
  const N = H.lv[homeLv(homes, ar)]; if (!N) return 'The house is as big as it gets';
  if (gold < N.gold) return `You need ${N.gold} gold`;
  if (!hasMats(mats || {}, N.need)) return `You need ${needText(N.need)}`;
  return null;
}
export const WILD = { AREAS: ['3_-2', '3_-1', '4_-1', '4_-2'], X0: 900, SPAN: 720, MAX: 45 };
export const TILE_M = 360;
// the Wild level at local x in area ar (0 = not in the Wild Marches)
export const wildAt = (ar, x) => !WILD.AREAS.includes(ar) || !Number.isFinite(x) ? 0
  : Math.max(1, Math.min(WILD.MAX, Math.round(1 + (WILD.MAX - 1) * (TILE_M * parseInt(ar, 10) + x - WILD.X0) / WILD.SPAN)));
// embers for one kill at that Wild level (each hero the kill counts for gets them); a boss (Morvrax) gives five times as many
export const emberDrop = (wild, boss) => wild > 0 ? (1 + Math.floor(wild / 10)) * (boss ? 5 : 1) : 0;
// EMBER_MAX: most stored embers; REEVE_R: how close to the Reeve you stand to deal with him (m; his panel closes at 7 m, 1 m slack for the position the server knows)
export const EMBER_MAX = 99999, REEVE_R = 8;
// Ember gear: rarity 5, sold by the Reeve for stored embers. stats scale with the buyer's level (ilvlScale, like a dropped item of that level);
// pvp stats do not scale and work only in the Wild Marches, against other heroes (not yet: fights between heroes come later).
// pvpDef: % less damage from heroes; pvpDmg: % more damage to heroes. cls: only that class wears it; cost: stored embers.
// k is the item's art key: its name in lower case with dashes (the icon atlas uses the same with underscores, like every named item).
export const EMBER_ITEMS = [
  { k: 'ember-charm', n: 'Ember Charm', slot: 'ring', g: 'o', cost: 40, stats: { hp: 12, crit: 3, regen: 1 } },
  { k: 'brimstone-lantern', n: 'Brimstone Lantern', slot: 'offhand', g: 'ò', cost: 80, stats: { fire: 22, mp: 10, armor: 4 } },
  { k: 'reeves-coat', n: 'Reeve\'s Coat', slot: 'chest', g: '[', cost: 150, stats: { armor: 12, hp: 24 }, pvp: { pvpDef: 15 } },
  { k: 'cinder-axe', n: 'Cinder Axe', slot: 'weapon', g: '/', cls: 'turf', cost: 250, stats: { dmg: 10, dmgPct: 20, hp: 10 }, pvp: { pvpDmg: 10 } },
  { k: 'cinder-staff', n: 'Cinder Staff', slot: 'weapon', g: '|', cls: 'herb', cost: 250, stats: { dmg: 5, fire: 30, mp: 15 }, pvp: { pvpDmg: 10 } },
  { k: 'cinder-knife', n: 'Cinder Knife', slot: 'weapon', g: '†', cls: 'poach', cost: 250, stats: { dmg: 9, dmgPct: 15, crit: 4 }, pvp: { pvpDmg: 10 } },
];
export const PVP_KEYS = ['pvpDef', 'pvpDmg'];
// one piece of ember gear (key k) at item level ilvl (the buyer's level), with this id; null for an unknown key
export function emberItem(k, ilvl, id) {
  const E = EMBER_ITEMS.find(E => E.k === k); if (!E) return null;
  ilvl = Math.max(1, Math.min(MAXLV, Math.round(ilvl) || 1));
  const sc = ilvlScale(ilvl), stats = {}; for (const s in E.stats) stats[s] = Math.max(1, Math.round(E.stats[s] * scaleOf(s, ilvl, sc)));
  const it = { id, name: E.n, slot: E.slot, g: E.g, rar: 5, ilvl, stats: { ...stats, ...E.pvp }, em: E.k };
  if (E.cls) it.cls = E.cls;
  return it;
}
// what a shop pays for a piece of ember gear: two gold per ember it cost
export const emberValue = k => { const E = EMBER_ITEMS.find(E => E.k === k); return E ? E.cost * 2 : 1; };
