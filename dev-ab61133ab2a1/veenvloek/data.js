/* VEENVLOEK: game data (classes, skills, monsters, items, sprites, world). */
window.VV = (() => {

// ---------- sprites ----------
// Each frame is a list of [chars, colorKeys] rows, drawn facing right.
// A space in colorKeys is transparent. `ax` is the column that stands on the tile.
const SPR = {
  turfsteker: { ax: 1, pal: { h: '#7a5a34', s: '#f0c9a0', b: '#9a6a34', l: '#5a4630', w: '#b8a888', x: '#d8d8d0', e: '#ffcf7a' },
    idle: [[[' ▄▄  ', ' hh  '], [' ●  │', ' s  w'], ['/█\\ │', 'bbb w'], ['/ \\ ▀', 'l l x']]],
    walk: [[[' ▄▄  ', ' hh  '], [' ●  │', ' s  w'], ['/█\\ │', 'bbb w'], ['/ | ▀', 'l l x']],
           [[' ▄▄  ', ' hh  '], [' ● │ ', ' s w '], ['/█\\│ ', 'bbbw '], ['| \\▀ ', 'l lx ']]],
    attack: [[[' ▄▄   ', ' hh   '], [' ●    ', ' s    '], ['/█━━━▬', 'bbwwwx'], ['/ \\   ', 'l l   ']]],
    cast: [[[' ▄▄ ▄ ', ' hh x '], [' ● ╱  ', ' s w  '], ['/█╱   ', 'bbw   '], ['/ \\   ', 'l l   ']]] },
  kruidenvrouw: { ax: 1, pal: { h: '#3a3a5a', s: '#f0d0b0', b: '#4a6a4a', w: '#8a6a44', x: '#a8ffcf', g: '#6a8a5a' },
    idle: [[[' ▲  °', ' h  x'], ['▄●▄ │', 'hsh w'], ['/▓\\ │', 'bbb w'], ['/▓\\ │', 'bgb w']]],
    walk: [[[' ▲  °', ' h  x'], ['▄●▄ │', 'hsh w'], ['/▓\\ │', 'bbb w'], ['/▓\\ │', 'bgb w']],
           [[' ▲ ° ', ' h x '], ['▄●▄│ ', 'hshw '], ['/▓\\│ ', 'bbbw '], ['(▓)│ ', 'bgbw ']]],
    attack: [[[' ▲    ', ' h    '], ['▄●▄   ', 'hsh   '], ['/▓━━━°', 'bbwwwx'], ['/▓\\   ', 'bgb   ']]],
    cast: [[[' ▲   °', ' h   x'], ['▄●▄ ╱ ', 'hsh w '], ['/▓━╱  ', 'bbw   '], ['/▓\\   ', 'bgb   ']]] },
  stroper: { ax: 1, pal: { h: '#4a5a3a', s: '#e8c4a0', b: '#5a6a44', l: '#3e3424', w: '#8a6a44', x: '#c8c8c0' },
    idle: [[[' ◢▄ ', ' hh '], [' ●  ', ' s  '], ['/█╤═', 'bbwx'], ['/ \\ ', 'l l ']]],
    walk: [[[' ◢▄ ', ' hh '], [' ●  ', ' s  '], ['/█╤═', 'bbwx'], ['/ | ', 'l l ']],
           [[' ◢▄ ', ' hh '], [' ●  ', ' s  '], ['/█╤═', 'bbwx'], ['| \\ ', 'l l ']]],
    attack: [[[' ◢▄  ', ' hh  '], [' ●   ', ' s   '], ['=█╤══', 'bbwxx'], ['/ \\  ', 'l l  ']]],
    cast: [[[' ◢▄ ', ' hh '], [' ● ╱', ' s x'], ['/█╱ ', 'bbw '], ['/ \\ ', 'l l ']]] },

  rat: { ax: 2, pal: { t: '#8a6a4a', b: '#a07850', e: '#ff5040' },
    walk: [[['~▄▄◦', 'tbbe']], [['~▀▀◦', 'tbbe']]], attack: [[[' ~▄▄◦', ' tbbe']]] },
  drowned: { ax: 1, pal: { s: '#a8c8a8', b: '#5a8a6a', l: '#3a5a4a', d: '#3f8f86' },
    walk: [[[' ● ', ' s '], ['╱║╲', 'bbb'], ['/ \\', 'l l']], [[' ● ', ' s '], ['╱║╲', 'bbb'], [' |,', ' ld']]],
    attack: [[[' ●  ', ' s  '], ['╱║━━', 'bbss'], ['/ \\ ', 'l l ']]] },
  wief: { ax: 1, pal: { h: '#ffffff', s: '#d8e4ff', g: '#c8d8ff', f: '#8aa0d0' },
    walk: [[[' ◠ ', ' h '], ['(●)', 'hsh'], ['/▒\\', 'ggg'], ['▒▒▒', 'fgf']], [[' ◠ ', ' h '], ['(●)', 'hsh'], ['/▒\\', 'ggg'], ['░▒░', 'fgf']]],
    attack: [[[' ◠  ', ' h  '], ['(●) ', 'hsh '], ['/▒━*', 'gggh'], ['▒▒▒ ', 'fgf ']]] },
  kobold: { ax: 1, pal: { m: '#6fbf4a', s: '#a8b878', b: '#5a8a3a', e: '#ffe080' },
    walk: [[[' ♣ ', ' m '], ['<●>', 'mem'], ['/▒\\', 'bbb']], [[' ♣ ', ' m '], ['<●>', 'mem'], ['\\▒/', 'bbb']]],
    attack: [[[' ♣  ', ' m  '], ['<●> ', 'mem '], ['/▒━†', 'bbss']]] },
  hound: { ax: 2, pal: { t: '#5a4a3a', b: '#6a5440', h: '#7a6450', e: '#ff7040', l: '#4a3a2a' },
    walk: [[['~▄▄▄▙', 'tbbbh'], [' ╯ ╯ ', ' l l ']], [['~▄▄▄▙', 'tbbbh'], [' ╰ ╰ ', ' l l ']]],
    attack: [[[' ~▄▄▄▙◦', ' tbbbhe'], ['  ╯ ╯  ', '  l l  ']]] },
  giant: { ax: 2, pal: { h: '#8a8a7a', s: '#a4a090', e: '#ffd060', b: '#7a786a', l: '#5a584c', m: '#5a7a3a' },
    walk: [[['  ▄▄  ', '  mm  '], [' ▐●●▌ ', ' seeh '], ['█▓▓▓▓█', 'bbbbbb'], [' ▐▓▓▌ ', ' bbbb '], [' ▀▘▝▀ ', ' llll ']],
           [['  ▄▄  ', '  mm  '], [' ▐●●▌ ', ' seeh '], ['█▓▓▓▓█', 'bbbbbb'], [' ▐▓▓▌ ', ' bbbb '], ['▀▘  ▝▀', 'll  ll']]],
    attack: [[['█ ▄▄ █', 'b mm b'], ['▐▐●●▌▌', 'bseehb'], [' ▓▓▓▓ ', ' bbbb '], [' ▐▓▓▌ ', ' bbbb '], [' ▀▘▝▀ ', ' llll ']]] },
  veenlijk: { ax: 1, pal: { s: '#7a5a3a', b: '#5a3e28', l: '#4a3220', g: '#8aff6a' },
    walk: [[[' ● ', ' s '], ['/█\\', 'bbb'], ['| |', 'l l']], [[' ● ', ' s '], ['/█\\', 'bbb'], ['/ |', 'l l']]],
    attack: [[[' ●  ', ' s  '], ['/█━━', 'bbss'], ['| | ', 'l l ']]] },
  mare: { ax: 1, pal: { h: '#3a2a4a', e: '#ff3a6a', b: '#2a1e3a', g: '#5a3a7a' },
    walk: [[['▲ ▲', 'h h'], ['(◉)', 'heh'], ['▒▒▒', 'gbg']], [['▲ ▲', 'h h'], ['(◉)', 'heh'], ['░▒░', 'gbg']]],
    attack: [[['▲ ▲ ', 'h h '], ['(◉)>', 'hehe'], ['▒▒▒ ', 'gbg ']]] },
  boss: { ax: 3, scale: 1.35, pal: { c: '#c6ff6a', b: '#3e5a2e', e: '#ffef6a', g: '#2a3a20', w: '#3f8f86', s: '#6a8a4a' },
    walk: [[['ψ  Ψ  ψ', 'c  c  c'], [' ▐◉ ◉▌ ', ' beseb '], ['╱▓▓▓▓▓╲', 'bbbbbbb'], ['║▓▒▒▒▓║', 'bbgggbb'], [' ▓▒▒▒▓ ', ' bgggb '], ['≈≈≈≈≈≈≈', 'wwwwwww']],
           [['ψ  Ψ  ψ', 'c  c  c'], [' ▐◉ ◉▌ ', ' beseb '], ['╱▓▓▓▓▓╲', 'bbbbbbb'], ['║▓▒▒▒▓║', 'bbgggbb'], [' ▓▒▒▒▓ ', ' bgggb '], ['~≈~≈~≈~', 'wwwwwww']]],
    attack: [[['ψ  Ψ  ψ', 'c  c  c'], ['╲▐◉ ◉▌╱', 'bbeseb'.padEnd(7,'b')], [' ▓▓▓▓▓ ', ' bbbbb '], ['║▓▒▒▒▓║', 'bbgggbb'], [' ▓▒▒▒▓ ', ' bgggb '], ['≈≈≈≈≈≈≈', 'wwwwwww']]] },

  smid: { ax: 1, pal: { s: '#f0c0a0', h: '#3a2a1a', b: '#6a4a3a', a: '#8a7a6a', w: '#c8c8c0', l: '#3a2a1a' },
    idle: [[[' ▄  ', ' h  '], [' ● ┬', ' s w'], ['/█\\│', 'babw'], ['/ \\ ', 'l l ']]] },
  aaltje: { ax: 1, pal: { h: '#5a2a4a', s: '#e8c8b0', b: '#6a3a5a', w: '#8a6a44', x: '#ff9ad0', g: '#4a2a3a' },
    idle: [[[' ▲  ✦', ' h  x'], ['▄●▄ │', 'hsh w'], ['/▓\\ │', 'bbb w'], ['/▓\\ │', 'bgb w']]] },
  wubbe: { ax: 2, pal: { h: '#4a4a5a', s: '#f0c8a8', b: '#5a5a8a', c: '#e8d070', l: '#3a3a4a' },
    idle: [[[' ▄█▄ ', ' hhh '], ['  ●  ', '  s  '], [' /█\\ ', ' bbb '], [' ╵¤╵ ', ' bcb '], [' / \\ ', ' l l ']]] },
};

// ---------- classes & skills ----------
const CLASSES = {
  turfsteker: { name: 'Turfsteker', title: 'the Peat-Cutter', spr: 'turfsteker', col: '#ffcf7a',
    desc: 'Grew up cutting peat on the moor. Tough as bog-oak and hits hardest up close.',
    attrs: { str: 22, dex: 12, spi: 8 }, main: 'str', wtype: 'spade', ranged: false,
    skills: ['spitslag', 'zwaai', 'dijkbreuk', 'koppig'] },
  kruidenvrouw: { name: 'Kruidenvrouw', title: 'the Herb Witch', spr: 'kruidenvrouw', col: '#a8ffcf',
    desc: 'Knows which lights to follow. Fragile, but bends bog-fire and the dead to her will.',
    attrs: { str: 8, dex: 12, spi: 24 }, main: 'spi', wtype: 'staff', ranged: false,
    skills: ['dwaallicht', 'moerasgas', 'lijkkaars', 'kruidendrank'] },
  stroper: { name: 'Stroper', title: 'the Poacher', spr: 'stroper', col: '#c8e07a',
    desc: 'Hunts where hunting is forbidden. Fast, deadly at range, and lays iron in the reeds.',
    attrs: { str: 10, dex: 24, spi: 10 }, main: 'dex', wtype: 'bow', ranged: true,
    skills: ['raakschot', 'waaier', 'wolfijzer', 'sprong'] },
};

const SKILLS = {
  spitslag: { name: 'Spitslag', icon: '▼', lvl: 1, cost: 5, cd: 450, kind: 'strike', mult: 2.0, per: 0.35, stun: 700, col: '#ffcf7a',
    desc: r => `Crushing spade blow for ${pct(2.0 + .35 * (r - 1))} weapon damage. Stuns.` },
  zwaai: { name: 'Spade Sweep', icon: '◎', lvl: 2, cost: 12, cd: 2500, kind: 'aoe', r: 2.6, mult: 1.4, per: 0.25, knock: true, col: '#ffcf7a',
    desc: r => `Spin and hit everything around you for ${pct(1.4 + .25 * (r - 1))} weapon damage.` },
  dijkbreuk: { name: 'Dijkbreuk', icon: '⇑', lvl: 4, cost: 18, cd: 6000, kind: 'leap', range: 6, r: 2.2, mult: 1.8, per: 0.3, slow: 2500, col: '#c8a060',
    desc: r => `Leap at a target and smash the ground for ${pct(1.8 + .3 * (r - 1))}. Slows survivors.` },
  koppig: { name: 'Koppig', icon: '▣', lvl: 6, cost: 20, cd: 16000, kind: 'buff', dur: 8000, col: '#ff9a5a',
    stats: r => ({ armor: 20 + 8 * (r - 1), dmgPct: 25 + 8 * (r - 1) }),
    desc: r => `Pure stubbornness: +${20 + 8 * (r - 1)} armor and +${25 + 8 * (r - 1)}% damage for 8s.` },

  dwaallicht: { name: 'Dwaallicht', icon: '°', lvl: 1, cost: 3, cd: 350, kind: 'proj', n: 1, speed: 12, homing: true, mult: 1.25, per: 0.2, ch: '°', col: '#a8ffcf',
    desc: r => `Loose a will-o'-wisp that seeks the nearest enemy for ${pct(1.25 + .2 * (r - 1))}.` },
  moerasgas: { name: 'Moerasgas', icon: '≈', lvl: 2, cost: 14, cd: 3000, kind: 'cloud', r: 2.2, dur: 4000, mult: 0.7, per: 0.15, col: '#8aff6a',
    desc: r => `Ignite bog gas at the target: poison cloud dealing ${pct(.7 + .15 * (r - 1))} per second for 4s.` },
  lijkkaars: { name: 'Lijkkaars', icon: '♦', lvl: 4, cost: 22, cd: 9000, kind: 'summon', dur: 20000, mult: 0.8, per: 0.2, max: 2, col: '#7dd8ff',
    desc: r => `Call a corpse-candle that fights beside you for 20s (${pct(.8 + .2 * (r - 1))} per bolt). Max 2.` },
  kruidendrank: { name: 'Kruidendrank', icon: '♥', lvl: 6, cost: 15, cd: 18000, kind: 'heal', pct: 0.4, per: 0.08, dur: 4000, col: '#ff9ad0',
    desc: r => `Drink a brew: heal ${Math.round((.4 + .08 * (r - 1)) * 100)}% of life over 4s.` },

  raakschot: { name: 'Raakschot', icon: '→', lvl: 1, cost: 4, cd: 500, kind: 'proj', n: 1, speed: 22, pierce: 3, mult: 1.6, per: 0.25, ch: '═', col: '#e8e8d0',
    desc: r => `A heavy bolt that pierces up to 3 enemies for ${pct(1.6 + .25 * (r - 1))}.` },
  waaier: { name: 'Waaierschot', icon: '⋔', lvl: 2, cost: 12, cd: 2200, kind: 'proj', n: 5, spread: 0.7, speed: 18, mult: 0.9, per: 0.15, ch: '-', col: '#e8e8d0',
    desc: r => `Fire a fan of five bolts, each for ${pct(.9 + .15 * (r - 1))}.` },
  wolfijzer: { name: 'Wolfijzer', icon: '¤', lvl: 4, cost: 10, cd: 2500, kind: 'trap', mult: 2.5, per: 0.4, root: 3000, max: 3, col: '#c8c8c0',
    desc: r => `Set a steel trap. It snaps on the first enemy for ${pct(2.5 + .4 * (r - 1))} and roots it 3s. Max 3.` },
  sprong: { name: 'Sprong', icon: '↶', lvl: 6, cost: 10, cd: 5000, kind: 'dash', dist: 4, slow: 2500, r: 2, col: '#c8e07a',
    desc: r => `Vault away from the nearest enemy, leaving smoke that slows for ${(2.5 + .3 * (r - 1)).toFixed(1)}s.` },
};
function pct(m) { return Math.round(m * 100) + '%'; }

// ---------- monsters ----------
const ENEMIES = {
  rat: { name: 'Veenrat', spr: 'rat', col: '#b08a5a', hp: 10, dmg: [2, 4], moveMs: 230, atkMs: 650, xp: 5, pack: 2 },
  drowned: { name: 'Drowned One', spr: 'drowned', col: '#8fb89a', hp: 26, dmg: [4, 7], moveMs: 540, atkMs: 950, xp: 10 },
  wief: { name: 'Witte Wief', spr: 'wief', col: '#e6efff', hp: 18, dmg: [4, 7], moveMs: 480, atkMs: 1700, xp: 12, ranged: { ch: '*', col: '#bfe0ff', speed: 8, range: 7, slow: 1200 } },
  kobold: { name: 'Moss Kobold', spr: 'kobold', col: '#7fd14f', hp: 14, dmg: [3, 6], moveMs: 290, atkMs: 750, xp: 9, pack: 2 },
  hound: { name: 'Veenhond', spr: 'hound', col: '#8a7058', hp: 24, dmg: [5, 9], moveMs: 200, atkMs: 800, xp: 14, pack: 1 },
  giant: { name: 'Hunebed Giant', spr: 'giant', col: '#b4b09a', hp: 80, dmg: [9, 14], moveMs: 760, atkMs: 1500, xp: 30, slam: { r: 1.7, windup: 750, every: 4500 } },
  veenlijk: { name: 'Veenlijk', spr: 'veenlijk', col: '#8a6a48', hp: 30, dmg: [5, 9], moveMs: 600, atkMs: 1100, xp: 16, deathCloud: true },
  mare: { name: 'Nachtmerrie', spr: 'mare', col: '#9a6aca', hp: 28, dmg: [6, 10], moveMs: 420, atkMs: 900, xp: 18, blink: true },
  boss: { name: 'De Veenkoning', spr: 'boss', col: '#c6ff6a', hp: 1300, dmg: [14, 22], moveMs: 640, atkMs: 1200, xp: 600, boss: true, slam: { r: 2.6, windup: 900, every: 6500 } },
};
const CHAMP = {
  fast: { name: 'Fast', col: '#7ad0ff' }, vamp: { name: 'Vampiric', col: '#ff4a6a' },
  poison: { name: 'Poisonous', col: '#8aff6a' }, explode: { name: 'Explosive', col: '#ffa040' },
};
const UNIQUE_FIRST = ['Grietje', 'Klaas', 'Fokke', 'Jantje', 'Geesje', 'Roelof', 'Trijntje', 'Lammert', 'Hilje', 'Eppie'];
const UNIQUE_LAST = ['Kromhals', 'the Bloated', 'Zwartmond', 'Scheefbek', 'Natvoet', 'the Hollow', 'Moddermuil', 'Rotgebit'];

// ---------- items ----------
const ITEMS = {
  weapon: { label: 'weapon', types: {
    spade: { ch: ')', bases: ['Turf Spade', 'Rusty Scythe', 'Dyke Pike', 'Pitchfork', "Ferryman's Oar"], spd: 430 },
    staff: { ch: '|', bases: ['Hazel Staff', 'Willow Wand', 'Rowan Staff', 'Bog-Oak Staff', 'Staff of Lights'], spd: 520 },
    bow: { ch: '}', bases: ['Reed Bow', 'Hand Crossbow', "Poacher's Crossbow", 'Longbow', 'Heavy Crossbow'], spd: 560 } } },
  helm: { label: 'helm', ch: '^', bases: ['Wool Cap', 'Leather Hood', 'Kettle Hat', 'Bog-Iron Helm'] },
  armor: { label: 'armor', ch: '[', bases: ['Wool Smock', 'Peat-Leather Coat', 'Oilskin', 'Bog-Iron Mail'] },
  boots: { label: 'boots', ch: '¬', bases: ['Klompen', 'Wading Boots', 'Eelskin Boots', 'Iron-Shod Boots'] },
  amulet: { label: 'amulet', ch: '"', bases: ['Amber Charm', 'Bone Amulet', 'Witch Knot', 'Holed Stone'] },
  ring: { label: 'ring', ch: 'o', bases: ['Copper Ring', 'Wedding Ring', 'Iron Band', 'Moonstone Ring'] },
};
const SLOTS = ['weapon', 'helm', 'armor', 'boots', 'amulet', 'ring'];
const RARITY = [{ name: 'Common', col: '#d9d4c3' }, { name: 'Magic', col: '#6f9dff' }, { name: 'Rare', col: '#f2d24a' }, { name: 'Legendary', col: '#ff8a2a' }, { name: 'Quest', col: '#c6ff6a' }];
const AFFIX = {
  dmgPct: { label: v => `+${v}% damage`, roll: il => 6 + il * 3, names: ['Sharpened', 'of the Cut'] },
  str: { label: v => `+${v} Strength`, roll: il => 2 + il * 2, names: ['Stout', 'of the Ox'] },
  dex: { label: v => `+${v} Dexterity`, roll: il => 2 + il * 2, names: ['Nimble', 'of the Eel'] },
  spi: { label: v => `+${v} Spirit`, roll: il => 2 + il * 2, names: ['Wise', 'of the Wisp'] },
  maxHp: { label: v => `+${v} life`, roll: il => 8 + il * 7, names: ['Hale', 'of the Polder'] },
  crit: { label: v => `+${v}% crit chance`, roll: () => 3 + 3, names: ['Cruel', 'of the Heron'] },
  atkSpd: { label: v => `+${v}% attack speed`, roll: () => 12, names: ['Quick', 'of the Ferry'] },
  lifesteal: { label: v => `${v}% life leech`, roll: () => 4, names: ['Drinking', 'of the Leech'] },
  armor: { label: v => `+${v} armor`, roll: il => 3 + il * 3, names: ['Tarred', 'of the Dyke'] },
  mpRegen: { label: v => `+${v} spirit/s`, roll: il => 1 + Math.ceil(il / 2), names: ['Murmuring', 'of the Mist'] },
};
const RARE_WORDS = [['Grief', 'Mire', 'Ash', 'Hollow', 'Drowned', 'Grey', 'Moor', 'Peat', 'Reed'], ['Mark', 'Bite', 'Song', 'Root', 'Moon', 'Thorn', 'Wake', 'Ward', 'Knot']];
const LEGENDARIES = [
  { name: 'The Last Dyke', slot: 'armor', power: 'thorns', desc: 'Reflects 40% of melee damage taken' },
  { name: "Tollund's Smile", slot: 'amulet', power: 'rage', desc: 'Kills restore 4% of your life' },
  { name: 'Lantern of Nine Wives', slot: 'amulet', power: 'cheap', desc: 'Skills cost 30% less spirit' },
  { name: 'Klompenkrijger', slot: 'boots', power: 'swift', desc: 'You move 20% faster' },
  { name: "Grandmother's Heirloom", slot: 'weapon', power: 'echo', desc: '20% chance a skill skips its cooldown' },
  { name: 'Ring of the Drowned Bride', slot: 'ring', power: 'chill', desc: 'Your hits slow enemies' },
  { name: 'Crown of Reeds', slot: 'helm', power: 'wisp', desc: 'A wisp orbits you and burns nearby enemies' },
];

// ---------- world ----------
const WALLSETS = {
  reeds: { ch: ['♣', '♠', '♣', '♠', '"', '▒', 'τ'], cols: ['#3f6a33', '#5a7a3a', '#6a5233'], floor: '#8a805c', fl: ['.', '.', '.', ',', ',', "'", '`', '"'] },
  stones: { ch: ['▓', '▒', '█', '♠', '♣', '▓'], cols: ['#8a8a7a', '#6b6b5f', '#3f6a33'], floor: '#7d7a5a', fl: ['.', '.', ',', "'", '·'] },
  peat: { ch: ['▓', '▒', '♠', '▓', '░'], cols: ['#5a4030', '#4a3424', '#6a4a36'], floor: '#6e5e48', fl: ['.', '.', ',', '·', '`'] },
  church: { box: true, cols: ['#8a8478', '#6a655c'], floor: '#807c72', fl: ['·', '·', '.', '+', '·'] },
  town: { ch: ['♣', '♠', '♣', '♣', '♠'], cols: ['#3f6a33', '#2f5a2a', '#4a7a3a'], floor: '#7a8a5a', fl: [',', ',', '.', '"', "'", ','] },
};
const DEPTHS = [
  { name: 'Zwartveen', town: true },
  { name: 'The Drowned Moor', gen: 'cave', walls: 'reeds', pools: 10, foes: ['rat', 'rat', 'drowned', 'wief'] },
  { name: 'Mill of the Drowned', gen: 'cave', walls: 'reeds', pools: 15, foes: ['rat', 'drowned', 'drowned', 'wief', 'kobold'] },
  { name: 'Hunebed Fields', gen: 'cave', walls: 'stones', pools: 5, foes: ['kobold', 'kobold', 'wief', 'giant', 'hound'] },
  { name: 'The Black Peat', gen: 'cave', walls: 'peat', pools: 8, foes: ['hound', 'giant', 'veenlijk', 'mare', 'drowned'] },
  { name: 'The Sunken Church', gen: 'rooms', walls: 'church', pools: 12, foes: ['veenlijk', 'mare', 'wief', 'giant', 'hound'] },
  { name: 'Throne of the Veenkoning', gen: 'arena', walls: 'peat', pools: 3, boss: true },
];

const QUESTS = {
  main: { giver: 'wubbe', name: 'The Bog King', steps: [
    'Descend through the sinkhole and find what woke the moor.',
    'Defeat De Veenkoning in his throne below the Sunken Church.',
    'Return to Burgemeester Wubbe.' ] },
  miller: { giver: 'wubbe', name: 'The Drowned Miller', steps: [
    'Molenaar Hendrik drowned in his own millpond. Put him to rest on the second floor.',
    'Return to Burgemeester Wubbe for your reward.' ] },
  moonwort: { giver: 'aaltje', name: 'Moonwort', steps: [
    'Find the glowing Moonwort on the Hunebed Fields (floor 3).',
    'Bring the Moonwort to Moeder Aaltje.' ] },
};

return { SPR, CLASSES, SKILLS, ENEMIES, CHAMP, UNIQUE_FIRST, UNIQUE_LAST, ITEMS, SLOTS, RARITY, AFFIX, RARE_WORDS, LEGENDARIES, WALLSETS, DEPTHS, QUESTS };
})();
