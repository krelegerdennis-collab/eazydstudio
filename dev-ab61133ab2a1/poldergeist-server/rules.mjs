// POLDERGEIST game rules shared by the game and the game server: items, loot, prices, levels, quests.
// The server keeps a copy as poldergeist-server/rules.mjs (it must be byte-for-byte the same file).
// Raise RULES_V when a rule changes; the game only lets the server keep its hero when both versions match.
// No DOM, no three.js: every random roll takes a random function R so the caller decides where dice come from.
export const RULES_V = 1;
export const MAXLV = 30, BAG_N = 24, STASH_N = 24;
export const xpNeed = lvl => Math.round(100 * Math.pow(lvl, 1.5) + 60);
export const ri = (R, a, b) => a + Math.floor(R() * (b - a + 1));

export const BASES = [
  { n: 'Peat Spade', slot: 'weapon', g: '/', imp: { dmg: [4, 7] } },
  { n: 'Turf Cutter', slot: 'weapon', g: '\\', imp: { dmg: [5, 9] } },
  { n: 'Iron Flail', slot: 'weapon', g: '%', imp: { dmg: [6, 10] } },
  { n: 'Lantern', slot: 'offhand', g: 'ò', imp: { fire: [6, 12] } },
  { n: 'Dyke Shield', slot: 'offhand', g: ']', imp: { armor: [6, 12] } },
  { n: 'Wool Hood', slot: 'head', g: '^', imp: { armor: [3, 6] } },
  { n: 'Iron Kettle Hat', slot: 'head', g: 'n', imp: { armor: [5, 9] } },
  { n: 'Oilskin Coat', slot: 'chest', g: '[', imp: { armor: [6, 11] } },
  { n: 'Peat-cutter\'s Smock', slot: 'chest', g: '#', imp: { hp: [10, 18] } },
  { n: 'Clogs', slot: 'feet', g: 'u', imp: { speed: [3, 6] } },
  { n: 'Bone Charm', slot: 'amulet', g: '"', imp: { mp: [8, 15] } },
  { n: 'Moonwort Ring', slot: 'ring', g: 'o', imp: { crit: [2, 4] } },
];
export const AFFIX = [
  { k: 'dmg', pre: 'Brutal', min: 3, max: 9 },
  { k: 'dmgPct', pre: 'Savage', min: 8, max: 25 },
  { k: 'fire', pre: 'Wisp-lit', min: 8, max: 25 },
  { k: 'hp', pre: 'Sturdy', min: 10, max: 35 },
  { k: 'mp', pre: 'Whispering', min: 8, max: 25 },
  { k: 'armor', pre: 'Peat-bound', min: 4, max: 14 },
  { k: 'crit', pre: 'Keen', min: 2, max: 8 },
  { k: 'speed', pre: 'Swift', min: 4, max: 12 },
  { k: 'regen', pre: 'Mossy', min: 1, max: 4 },
  { k: 'leech', pre: 'Drowned', min: 1, max: 4 },
  { k: 'gold', pre: 'Greedy', min: 10, max: 40 },
];
export const SUFFIX = { dmg: 'of Breaking', dmgPct: 'of Slaughter', fire: 'of the Wisp', hp: 'of the Dyke', mp: 'of Whispers', armor: 'of the Peat', crit: 'of the Heron', speed: 'of the Wind', regen: 'of Moss', leech: 'of the Drowned', gold: 'of Greed' };
export const LEGENDARIES = [
  { n: 'De Veenkoning\'s Crown', slot: 'head', g: 'W', stats: { armor: 14, hp: 40, crit: 6, nova: 1 } },
  { n: 'Lantern of the Last Dyke', slot: 'offhand', g: 'ò', stats: { fire: 45, mp: 20, burn: 1 } },
  { n: 'Witte Wief\'s Veil', slot: 'chest', g: '[', stats: { armor: 16, speed: 12, regen: 4, thorns: 1 } },
  { n: 'Spade of the First Cut', slot: 'weapon', g: '/', stats: { dmg: 14, dmgPct: 30, leech: 4 } },
];
export const FLAGS = ['burn', 'nova', 'thorns'];
export const STAT_KEYS = ['dmg', 'dmgPct', 'fire', 'hp', 'mp', 'armor', 'crit', 'speed', 'regen', 'leech', 'gold', ...FLAGS];
export const SLOT_KEYS = ['weapon', 'offhand', 'head', 'chest', 'feet', 'amulet', 'ring'];
export const SETS = [
  { id: 'harm', n: 'Old Harm\'s Tools', pieces: [{ n: 'Old Harm\'s Spade', slot: 'weapon', g: '/', stats: { dmg: 8, hp: 15 } }, { n: 'Old Harm\'s Hood', slot: 'head', g: '^', stats: { armor: 8, regen: 2 } }, { n: 'Old Harm\'s Clogs', slot: 'feet', g: 'u', stats: { speed: 8, armor: 5 } }], bonus: { 2: { dmgPct: 15 }, 3: { leech: 3, hp: 40 } } },
  { id: 'wief', n: 'Garb of the White Woman', pieces: [{ n: 'White Woman\'s Shawl', slot: 'chest', g: '[', stats: { armor: 10, mp: 20 } }, { n: 'White Woman\'s Lantern', slot: 'offhand', g: 'ò', stats: { fire: 25 } }, { n: 'White Woman\'s Ring', slot: 'ring', g: 'o', stats: { crit: 4, mp: 15 } }], bonus: { 2: { fire: 20 }, 3: { burn: 1, crit: 6 } } },
  { id: 'klok', n: 'The Bell-Ringer\'s Vigil', pieces: [{ n: 'Bell-Ringer\'s Rope', slot: 'amulet', g: '"', stats: { hp: 25, regen: 2 } }, { n: 'Bell-Ringer\'s Coat', slot: 'chest', g: '#', stats: { armor: 14, hp: 20 } }, { n: 'Bell-Ringer\'s Boots', slot: 'feet', g: 'u', stats: { speed: 10 } }], bonus: { 2: { armor: 20 }, 3: { thorns: 1, speed: 8 } } },
];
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
  if (rar === 2) { const A = ['Grim', 'Bog', 'Mist', 'Dread', 'Hollow', 'Night', 'Dyke', 'Ghost'], Z = ['bane', 'whisper', 'call', 'grip', 'song', 'ward', 'mark', 'fall']; name = `${A[ri(R, 0, 7)]}${Z[ri(R, 0, 7)]} ${B.n}`; }
  return { id, name, slot: B.slot, g: B.g, rar, ilvl, stats };
}
export const itemValue = it => Math.round((5 + Object.entries(it.stats).reduce((a, [k, v]) => a + (FLAGS.includes(k) ? 20 : v), 0)) * [1, 2.5, 5, 12, 10][it.rar]);
export const priceOf = it => itemValue(it) * 3;
// what a slain monster drops: a list of { gold } and { rar, ilvl } (the caller makes the items).
// m: { lv, elite (true/false), boss, big, king }; goldPct: the hero's gold find
export function lootRoll(R, m, goldPct) {
  const out = [], gf = 1 + goldPct / 100;
  if (m.elite) { out.push({ gold: Math.floor((40 + R() * 40) * (1 + m.lv * .25) * gf) }); out.push({ rar: R() < .15 ? 4 : 2, ilvl: m.lv }); out.push({ rar: 1, ilvl: m.lv }); }
  if (m.boss && R() < .4) out.push({ rar: 4, ilvl: m.lv });
  if (!m.boss && !m.elite && R() < .004) out.push({ rar: 4, ilvl: m.lv });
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
  { id: 'ret', n: 'Scroll of Return', g: '§', css: '#9fd0ff', d: 'Opens a portal home to Zwartveen and back', price: () => 30 },
];
export const CLASS_START = { turf: { name: 'Peat Spade', g: '/', stats: { dmg: 2 } }, herb: { name: 'Rowan Staff', g: '|', stats: { dmg: 1, fire: 8 } }, poach: { name: 'Old Crossbow', g: '}', stats: { dmg: 2, crit: 2 } } };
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
  { t: 'Pale Lights', lv: 4, kind: 'witte', need: 5, gold: 90, rar: 1,
    intro: 'Sit, child. Do you see the pale lights over Het Spookveen? Witte Wieven: the white women of the mist. They sing travellers into the bog. Silence five of them, and I will tell you why the dead are waking.',
    end: 'Five fewer voices in the mist. Listen, then. The Witte Wieven sing because something under the peat is calling them. It started when the turf-cutters dug too deep.' },
  { t: 'The Turf Pit', lv: 8, kind: 'turfgraver', need: 1, gold: 220, rar: 2,
    intro: 'Old Harm the turf-cutter dug a pit under the hunebed by the west road, looking for black gold. He found a door. He went down, and what came back up is not Harm. Go down into De Turfkuil and put De Turfgraver to rest.',
    end: 'So Harm sleeps at last. Did you see where his spade pointed? North. Always north, to the old ruins. The one who calls the dead sits there: De Veenkoning, king of the bog.' },
  { t: 'The Bog King', lv: 12, kind: 'king', need: 1, gold: 500, rar: 3,
    intro: 'The Veenkoning was buried in the peat before there were dykes, before there were names. Every soul the polder swallowed is his. Go to the ruins in the north and break his crown, and Zwartveen may sleep again.',
    end: 'The crown is broken. But listen... do you hear that? A bell. The old church drowned under the eastern mere when I was a girl, and its bell rang again last night.' },
  { t: 'The Drowned Church', lv: 15, kind: 'klok', need: 1, gold: 700, rar: 4,
    intro: 'Under the mere by the north-east road stands what is left of our church. The bell-ringer stayed when the water came, and he rings for the Nekkers now. Go down the chapel stairs and silence De Klokkenluider.',
    end: 'The bell is quiet. With the king and his ringer gone, the old powers of the bog are fighting over the polder: the Bog Lords, dead with names. Purple names, child, you will know them.' },
  { t: 'Bog Lords', lv: 18, kind: 'elite', need: 3, gold: 900, rar: 3,
    intro: 'Some of the dead remember their names, and a name makes them strong. Find three of them, anywhere in the polder or below it, and send them back to the peat.',
    end: 'Three names returned to the peat. You have given this polder back its quiet, child. Stay a while. There are always more bounties on Jelte\'s board, and the dead never stop trying.' },
];
