// Wyvern Me Crazy (formerly POLDERGEIST) game rules shared by the game and the game server: items, loot, prices, levels, quests.
// The server keeps a copy as poldergeist-server/rules.mjs (it must be byte-for-byte the same file).
// Raise RULES_V when a rule changes; the game only lets the server keep its hero when both versions match.
// No DOM, no three.js: every random roll takes a random function R so the caller decides where dice come from.
export const RULES_V = 3;
export const MAXLV = 30, BAG_N = 24, STASH_N = 24;
export const xpNeed = lvl => Math.round(100 * Math.pow(lvl, 1.5) + 60);
export const ri = (R, a, b) => a + Math.floor(R() * (b - a + 1));

export const BASES = [
  { n: 'Hunting Spade', slot: 'weapon', g: '/', imp: { dmg: [4, 7] } },
  { n: 'Woodcutter\'s Axe', slot: 'weapon', g: '\\', imp: { dmg: [5, 9] } },
  { n: 'Iron Flail', slot: 'weapon', g: '%', imp: { dmg: [6, 10] } },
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
  { k: 'dmg', pre: 'Fierce', min: 3, max: 9 },
  { k: 'dmgPct', pre: 'Vicious', min: 8, max: 25 },
  { k: 'fire', pre: 'Inferno', min: 8, max: 25 },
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
// Class sets: 3 per class (tier 1, 2, 3), 7 pieces each (the Stroper 6: he holds his crossbow with both hands), worn only by that class from level 1, 10 or 20.
// Set pieces carry cs: 1, t (tier), cls, req and set. Bonuses for 2, 4 and 6 pieces.
export const SET_TIERS = [{ req: 1, m: 1 }, { req: 10, m: 2 }, { req: 20, m: 3 }];
// hard limits on what gear and talents can add: total critical chance and extra movement speed, in %
export const CRIT_CAP = 60, SPEED_CAP = 50;
export const SET_PRICE = [40, 350, 1200];
export const CSET_SLOTS = ['head', 'chest', 'legs', 'hands', 'feet', 'weapon', 'offhand'];
const CS = {
  turf: { names: ['Squire\'s Gear', 'Knight\'s Plate', 'Champion\'s Gear'], pre: ['Squire\'s', 'Knight\'s', 'Champion\'s'],
    noun: { head: 'Helm', chest: 'Cuirass', legs: 'Greaves', hands: 'Gauntlets', feet: 'Boots', weapon: ['Axe', 'Battle-Axe', 'Claymore'], offhand: 'Buckler' },
    g: { weapon: '/', offhand: ']' },
    base: { head: { armor: 4, hp: 6 }, chest: { armor: 8, hp: 12 }, legs: { armor: 6, hp: 8 }, hands: { armor: 3, dmg: 1 }, feet: { armor: 3, speed: 2 }, weapon: { dmg: 5 }, offhand: { armor: 6 } },
    bonus: { 2: { hp: 15 }, 4: { armor: 10 }, 6: { dmgPct: 10 } } },
  herb: { names: ['Greenwood Garb', 'Moonwhisper Vestments', 'Emperor\'s Raiment'], pre: ['Greenwood', 'Moonwhisper', 'Emperor\'s'],
    noun: { head: 'Hood', chest: 'Robe', legs: 'Skirt', hands: 'Gloves', feet: 'Sandals', weapon: 'Staff', offhand: 'Lantern' },
    g: { weapon: '|', offhand: 'ò' },
    base: { head: { armor: 2, mp: 8 }, chest: { armor: 4, mp: 10, fire: 4 }, legs: { armor: 3, mp: 6 }, hands: { fire: 4 }, feet: { armor: 2, speed: 3 }, weapon: { dmg: 3, fire: 8 }, offhand: { fire: 6, mp: 5 } },
    bonus: { 2: { mp: 15 }, 4: { fire: 10 }, 6: { regen: 2 } } },
  poach: { names: ['Hunter\'s Garb', 'Stalker\'s Vestments', 'Master Hunter\'s Raiment'], pre: ['Hunter\'s', 'Stalker\'s', 'Master Hunter\'s'],
    noun: { head: 'Cowl', chest: 'Tunic', legs: 'Breeks', hands: 'Gloves', feet: 'Boots', weapon: 'Crossbow' },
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
export function classSetPiece(R, cls, t, slot, id) {
  const S = CLASS_SETS.find(S => S.cls === cls && S.t === t), P = S && (slot ? S.pieces.find(P => P.slot === slot) : R && S.pieces[Math.floor(R() * S.pieces.length)]);
  if (!P) return null;
  const stats = {}; for (const k in P.stats) stats[k] = Math.max(1, Math.round(P.stats[k] * (R ? .9 + R() * .2 : 1)));
  return { id, name: P.n, slot: P.slot, g: P.g, rar: 4, ilvl: S.req, stats, set: S.id, cs: 1, t, cls, req: S.req };
}
export const setTierFor = lv => lv >= 20 ? 3 : lv >= 10 ? 2 : 1;
export const classSetDrop = (R, cls, lv, id) => classSetPiece(R, cls, setTierFor(lv), null, id);
// null when this hero may wear it, else the reason
export const wearBlock = (it, cls, lvl) => it.cls && it.cls !== cls ? 'class' : it.req && lvl < it.req ? 'level' : null;
// what others see of your gear: the class-set tier (0 = none) of head, chest, legs, hands, feet, weapon, offhand
export const gearCode = gear => CSET_SLOTS.map(s => gear[s] && gear[s].cs ? gear[s].t : 0).join('');
export const ilvlScale = ilvl => .55 + ilvl * .075;
// one item of rarity rar (0 common, 1 magic, 2 rare, 3 legendary, 4 set) at item level ilvl, with this id
export function makeItem(R, rar, ilvl, id) {
  const sc = ilvlScale(ilvl);
  if (rar === 4) { const S1 = SETS[Math.floor(R() * SETS.length)], P = S1.pieces[Math.floor(R() * S1.pieces.length)], stats = {}; for (const k in P.stats) stats[k] = Math.max(1, Math.round(P.stats[k] * Math.max(.7, sc))); return { id, name: P.n, slot: P.slot, g: P.g, rar, ilvl, stats, set: S1.id }; }
  if (rar === 3) { const L = LEGENDARIES[Math.floor(R() * LEGENDARIES.length)], stats = {}; for (const k in L.stats) stats[k] = FLAGS.includes(k) ? 1 : Math.max(1, Math.round(L.stats[k] * Math.max(.7, sc))); return { id, name: L.n, slot: L.slot, g: L.g, rar, ilvl, stats }; }
  const B = BASES[Math.floor(R() * BASES.length)], stats = {};
  for (const k in B.imp) stats[k] = Math.max(1, Math.round(ri(R, ...B.imp[k]) * sc));
  const n = rar === 0 ? 0 : rar === 1 ? ri(R, 1, 2) : ri(R, 3, 4), pool = AFFIX.slice().sort(() => R() - .5).slice(0, n);
  for (const a of pool) stats[a.k] = (stats[a.k] || 0) + Math.max(1, Math.round(ri(R, a.min, a.max) * sc));
  let name = B.n;
  if (rar === 1) name = `${pool[0].pre} ${B.n}${pool[1] ? ' ' + SUFFIX[pool[1].k] : ''}`;
  if (rar === 2) { const A = ['Majestic', 'Ancient', 'Forgotten', 'Dark', 'Legendary', 'Noble', 'Mighty', 'Heroic'], Z = ['Strike', 'Blade', 'Fury', 'Wrath', 'Doom', 'Bane', 'Reckoning', 'Vengeance']; name = `${A[ri(R, 0, 7)]} ${Z[ri(R, 0, 7)]} ${B.n}`; }
  return { id, name, slot: B.slot, g: B.g, rar, ilvl, stats };
}
// Old item names (before Wyvern Me Crazy), so items in old saves get their new names when they are loaded.
// Class-set pieces are rebuilt from CLASS_SETS instead. A new name never contains an old one, so renaming twice changes nothing.
export const LEGACY_NAMES = {"Old Harm's Spade":"Thorne's Axe","Old Harm's Hood":"Thorne's Cowl","Old Harm's Clogs":"Thorne's Greaves","White Woman's Shawl":"Maiden's Cloak","White Woman's Lantern":"Maiden's Torch","White Woman's Ring":"Maiden's Brooch","Bell-Ringer's Rope":"Bellkeeper's Chain","Bell-Ringer's Coat":"Bellkeeper's Coat","Bell-Ringer's Boots":"Bellkeeper's Boots","De Veenkoning's Crown":"King's Crown","Lantern of the Last Dyke":"Lantern of Light","Witte Wief's Veil":"White Lady's Mantle","Spade of the First Cut":"Hero's Sword","Peat Spade":"Hunting Spade","Turf Cutter":"Woodcutter's Axe","Dyke Shield":"Kite Shield","Wool Hood":"Woolen Hood","Oilskin Coat":"Leather Tunic","Peat-cutter's Smock":"Hunter's Doublet","Clogs":"Boots","Bone Charm":"Bone Amulet","Moonwort Ring":"Moonstone Ring","Rowan Staff":"Oak Staff","Old Crossbow":"Crossbow","of Breaking":"of Destruction","of the Wisp":"of the Inferno","of the Dyke":"of Vitality","of Whispers":"of Mysticism","of the Peat":"of Defense","of the Heron":"of Lethality","of the Wind":"of Quickness","of Moss":"of Rejuvenation","of the Drowned":"of Drainage","of Greed":"of Wealth","Brutal":"Fierce","Savage":"Vicious","Wisp-lit":"Inferno","Sturdy":"Brawny","Whispering":"Mystic","Peat-bound":"Plated","Keen":"Deadly","Mossy":"Restorative","Drowned":"Draining","Greedy":"Wealthy","Grimbane":"Majestic Strike","Grimwhisper":"Majestic Blade","Grimcall":"Majestic Fury","Grimgrip":"Majestic Wrath","Grimsong":"Majestic Doom","Grimward":"Majestic Bane","Grimmark":"Majestic Reckoning","Grimfall":"Majestic Vengeance","Bogbane":"Ancient Strike","Bogwhisper":"Ancient Blade","Bogcall":"Ancient Fury","Boggrip":"Ancient Wrath","Bogsong":"Ancient Doom","Bogward":"Ancient Bane","Bogmark":"Ancient Reckoning","Bogfall":"Ancient Vengeance","Mistbane":"Forgotten Strike","Mistwhisper":"Forgotten Blade","Mistcall":"Forgotten Fury","Mistgrip":"Forgotten Wrath","Mistsong":"Forgotten Doom","Mistward":"Forgotten Bane","Mistmark":"Forgotten Reckoning","Mistfall":"Forgotten Vengeance","Dreadbane":"Dark Strike","Dreadwhisper":"Dark Blade","Dreadcall":"Dark Fury","Dreadgrip":"Dark Wrath","Dreadsong":"Dark Doom","Dreadward":"Dark Bane","Dreadmark":"Dark Reckoning","Dreadfall":"Dark Vengeance","Hollowbane":"Legendary Strike","Hollowwhisper":"Legendary Blade","Hollowcall":"Legendary Fury","Hollowgrip":"Legendary Wrath","Hollowsong":"Legendary Doom","Hollowward":"Legendary Bane","Hollowmark":"Legendary Reckoning","Hollowfall":"Legendary Vengeance","Nightbane":"Noble Strike","Nightwhisper":"Noble Blade","Nightcall":"Noble Fury","Nightgrip":"Noble Wrath","Nightsong":"Noble Doom","Nightward":"Noble Bane","Nightmark":"Noble Reckoning","Nightfall":"Noble Vengeance","Dykebane":"Mighty Strike","Dykewhisper":"Mighty Blade","Dykecall":"Mighty Fury","Dykegrip":"Mighty Wrath","Dykesong":"Mighty Doom","Dykeward":"Mighty Bane","Dykemark":"Mighty Reckoning","Dykefall":"Mighty Vengeance","Ghostbane":"Heroic Strike","Ghostwhisper":"Heroic Blade","Ghostcall":"Heroic Fury","Ghostgrip":"Heroic Wrath","Ghostsong":"Heroic Doom","Ghostward":"Heroic Bane","Ghostmark":"Heroic Reckoning","Ghostfall":"Heroic Vengeance"};
const LEGACY_RE = new RegExp("(^|[^\\w'-])(Lantern of the Last Dyke|Spade of the First Cut|White Woman's Lantern|De Veenkoning's Crown|White Woman's Shawl|Bell-Ringer's Boots|Peat-cutter's Smock|White Woman's Ring|Bell-Ringer's Rope|Bell-Ringer's Coat|Witte Wief's Veil|Old Harm's Spade|Old Harm's Clogs|Old Harm's Hood|of the Drowned|Moonwort Ring|Hollowwhisper|Oilskin Coat|Old Crossbow|of the Heron|Dreadwhisper|Nightwhisper|Ghostwhisper|Turf Cutter|Dyke Shield|Rowan Staff|of Breaking|of the Wisp|of the Dyke|of Whispers|of the Peat|of the Wind|Grimwhisper|Mistwhisper|Dykewhisper|Peat Spade|Bone Charm|Whispering|Peat-bound|Bogwhisper|Hollowbane|Hollowcall|Hollowgrip|Hollowsong|Hollowward|Hollowmark|Hollowfall|Wool Hood|Dreadbane|Dreadcall|Dreadgrip|Dreadsong|Dreadward|Dreadmark|Dreadfall|Nightbane|Nightcall|Nightgrip|Nightsong|Nightward|Nightmark|Nightfall|Ghostbane|Ghostcall|Ghostgrip|Ghostsong|Ghostward|Ghostmark|Ghostfall|of Greed|Wisp-lit|Grimbane|Grimcall|Grimgrip|Grimsong|Grimward|Grimmark|Grimfall|Mistbane|Mistcall|Mistgrip|Mistsong|Mistward|Mistmark|Mistfall|Dykebane|Dykecall|Dykegrip|Dykesong|Dykeward|Dykemark|Dykefall|of Moss|Drowned|Bogbane|Bogcall|Boggrip|Bogsong|Bogward|Bogmark|Bogfall|Brutal|Savage|Sturdy|Greedy|Clogs|Mossy|Keen)(?=$|[^\\w'-])", 'g');
export function renameItem(it) {
  if (!it || typeof it !== 'object') return it;
  if (it.cs) { const S = CLASS_SETS.find(S => S.id === it.set), P = S && S.pieces.find(P => P.slot === it.slot); if (P) it.name = P.n; return it; }
  if (typeof it.name === 'string') it.name = it.name.replace(LEGACY_RE, (m, a, o) => a + LEGACY_NAMES[o]);
  return it;
}
export const itemValue = it => it.cs ? Math.round(SET_PRICE[it.t - 1] / 4) : Math.round((5 + Object.entries(it.stats).reduce((a, [k, v]) => a + (FLAGS.includes(k) ? 20 : v), 0)) * [1, 2.5, 5, 12, 10][it.rar]);
export const priceOf = it => itemValue(it) * 3;
// what a slain monster drops: a list of { gold } and { rar, ilvl } (the caller makes the items).
// m: { lv, elite (true/false), boss, big, king, hero (the hero's level: class-set drops are never above the tier they can wear) }; goldPct: the hero's gold find
export function lootRoll(R, m, goldPct) {
  const out = [], gf = 1 + goldPct / 100;
  if (m.elite) { out.push({ gold: Math.floor((40 + R() * 40) * (1 + m.lv * .25) * gf) }); out.push({ rar: R() < .15 ? 4 : 2, ilvl: m.lv }); out.push({ rar: 1, ilvl: m.lv }); }
  if (m.boss && R() < .4) out.push({ rar: 4, ilvl: m.lv });
  if (!m.boss && !m.elite && R() < .004) out.push({ rar: 4, ilvl: m.lv });
  if (R() < (m.boss ? .5 : m.elite ? .2 : .03)) out.push({ cset: setTierFor(Math.min(m.lv, m.hero || m.lv)) });
  const big = m.big && !m.boss, king = m.boss, n = king ? 5 : big ? 3 : R() < .5 ? 1 : 0;
  if (R() < .65 || big || king) out.push({ gold: Math.floor(((king ? 300 : big ? 30 : 3) + R() * (king ? 200 : big ? 30 : 7)) * (1 + m.lv * .25) * gf) });
  for (let k = 0; k < n; k++) {
    const r = R(), rar = king ? (k < (m.king ? 2 : 1) ? 3 : 2) : big ? (k === 0 ? (r < .2 ? 3 : 2) : r < .5 ? 2 : 1) : r < .02 ? 3 : r < .1 ? 2 : r < .36 ? 1 : 0;
    out.push({ rar, ilvl: m.lv });
  }
  return out;
}
// experience for a kill: less when the monster is far below your level
export const killXp = (heroLvl, monLvl, monXp) => { const diff = heroLvl - monLvl; return Math.max(1, Math.round(monXp * (diff > 3 ? Math.max(.1, 1 - (diff - 3) * .2) : 1))); };

export const POTS = [
  { id: 'hp1', n: 'Minor Healing Draught', g: '!', css: '#ff6a5a', d: 'Restores 35% of your life', price: lvl => 8 + lvl * 2 },
  { id: 'hp2', n: 'Healing Draught', g: '!', css: '#ff3a4a', d: 'Restores 75% of your life', price: lvl => 25 + lvl * 5 },
  { id: 'mp', n: 'Mana Draught', g: '!', css: '#5a8aff', d: 'Restores 60% of your mana', price: lvl => 10 + lvl * 2 },
  { id: 'ret', n: 'Scroll of Return', g: '§', css: '#9fd0ff', d: 'Opens a portal home to Millbrook and back', price: () => 30 },
];
export const CLASS_START = { turf: { name: 'Gravedigger', g: '/', stats: { dmg: 2 } }, herb: { name: 'Oak Staff', g: '|', stats: { dmg: 1, fire: 8 } }, poach: { name: 'Crossbow', g: '}', stats: { dmg: 2, crit: 2 } } };
export const TALENT_IDS = ['spade', 'wide', 'hide', 'after', 'kaars', 'twin', 'well', 'wild', 'fleet', 'eye', 'gut', 'pierce'];
export const SHOP_N = 9, SHOP_TIME = 240;
export const restockItems = (R, lvl, nextId) => Array.from({ length: SHOP_N }, (_, i) => makeItem(R, i < 3 ? 0 : i < 7 ? 1 : 2, Math.max(1, lvl), nextId()));
export function bountyOffer(R, lvl) {
  const pool = lvl < 5 ? ['drowned'] : lvl < 10 ? ['drowned', 'ghost', 'ghost', ...(lvl >= 6 ? ['witte'] : [])] : ['ghost', 'giant', 'drowned', 'witte', 'veenlijk'];
  const kind = pool[Math.floor(R() * pool.length)], need = ri(R, 10, 15);
  return { kind, need, gold: 20 + lvl * 8 + need * 2, xp: Math.round(xpNeed(lvl) * .25) };
}
// a bounty turned in: half the time a magic or rare item too
export const bountyItem = R => { const r = R(); return r < .5 ? (r < .15 ? 2 : 1) : -1; };
export const STORY = [
  { t: 'Whispers in the Fog', lv: 4, kind: 'witte', need: 5, gold: 90, rar: 1,
    intro: 'Sit, child. Do you hear the voices in the fog over Fenwood? Hedge Hags: the wild women of the woods. They sing travellers off the path. Silence five of them, and I will tell you why the beasts are waking.',
    end: 'Five fewer voices in the mist. Listen, then. The Hedge Hags sing because something under the hill is calling them. It started when the diggers delved too deep.' },
  { t: 'The Black Boar\'s Lair', lv: 8, kind: 'turfgraver', need: 1, gold: 220, rar: 2,
    intro: 'Old Hob the digger dug a pit under the barrow by the west road, looking for buried gold. He found a door. He went down, and what came back up is not Hob. Go down into The Undercroft and put The Black Boar to rest.',
    end: 'So Hob sleeps at last. Did you see where his spade pointed? North. Always north, to the old ruins. The one who calls the beasts sits there: The Wyvern Lord, king of the beasts.' },
  { t: 'The Wyvern\'s Spire', lv: 12, kind: 'king', need: 1, gold: 500, rar: 3,
    intro: 'The Wyvern Lord slept under the ruins before there were castles, before there were kings. Every beast that fled the Bestiary answers to him. Go to the ruins in the north and break his crown, and Millbrook may sleep again.',
    end: 'The crown is broken. But listen... do you hear that? A bell. The old chapel sank under the eastern mere when I was a girl, and its bell rang again last night.' },
  { t: 'The Sunken Chapel', lv: 15, kind: 'klok', need: 1, gold: 700, rar: 4,
    intro: 'Under the mere by the north-east road stands what is left of our chapel. The bell-ringer stayed when the water came, and he rings for the Wolf-Men now. Go down the chapel stairs and silence The Cockatrice King.',
    end: 'The bell is quiet. With the king and his ringer gone, the strongest beasts are fighting over Millbrook: the Page Lords, beasts with names. Purple names, child, you will know them.' },
  { t: 'The Page Lords', lv: 18, kind: 'elite', need: 3, gold: 900, rar: 3,
    intro: 'Some beasts have their names written in the Bestiary, and a name makes them strong. Find three of them, anywhere in Millbrook or below it, and send them back to the pages.',
    end: 'Three names written back into the Bestiary. You have given Millbrook back its quiet, child. Stay a while. There are always more bounties on Sheriff Thomas\' board, and the beasts never stop trying.' },
];
