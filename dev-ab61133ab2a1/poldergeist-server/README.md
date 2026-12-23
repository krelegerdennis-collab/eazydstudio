# POLDERGEIST server

One small Node process for the game:

- **`/mqtt`**: an MQTT-over-WebSocket relay. The game uses it for player presence, chat, parties and
  shared monsters. Only `poldergeist/v1/…` topics are allowed, with size and rate limits.
- **`/save/<code>`**: cloud saves (GET / PUT / DELETE; the game's Settings has a "Delete my hero from the server" button). Each character has a secret code; it is shown in the
  game under Settings ⚙ and can be pasted on the start screen of another device.
- **The shared world** (`world.js`): the server runs every monster, so all players see the same ones.
  Camps wake up when a player comes near and sleep when everyone has left. The server moves the monsters, picks
  their targets, hits players, keeps their HP, rolls elites and respawns camps. Players only send the damage they
  deal (checked for distance and rate); monster messages from players are refused. `WORLD=off` turns this off,
  and players then share monsters among themselves as before.
- **Heroes** (`hero.js`): the server keeps every online hero (level, XP, gold, bag, gear, chest, potions,
  talents, quests) in `DATA/saves/<code>.json`, marked `srv: 1`. Kills give XP, quest progress and personal loot
  (each player who hit the monster, and their party nearby, gets their own roll). Every change the game makes
  (equip, sell, buy, chest, talents, potions, quests, picking up) is sent as an `act` and checked; the game then
  gets the hero back. A server hero can't be overwritten with PUT (409). Until `IMPORT_UNTIL` (default
  17 December 2026) an existing hero moves over once, as the game has it, and so does an old cloud save. After
  that a hero the server did not keep (a browser or cloud save with progress) is left alone: the server answers
  `offline` and the game lets the player keep it offline or start a new level-1 hero in the realm. A PUT may
  never carry `srv` (`saveguard.js`).
- **Class sets** (rules v2): 3 sets per class (level 1 / 10 / 20; the Stroper's have 6 pieces, the others 7). The server only lets a hero
  wear pieces of their own class and level, sells them only at the class shop of that class on Millbrook's plaza (`buyset`, rules v23) and drops them (3%, elites 20%, bosses 50%).
- **Skills** (rules v4): Digging, Foraging and Trapping at gathering spots (`nodes` in world.json), Smithing and Brewing in town.
  `gather` checks that you stand by the spot, have the level, waited the work time and that the spot is not used up (per hero);
  the server rolls what you get and answers `got`. `craft` and `upgrade` (class-set pieces +1..+3) take materials from the pouch.
- **Duels** (`duel.js`, rules v11): two heroes the server keeps, at most `DUEL.LV` levels apart, challenge each other
  (`dq`, then `da`). The server keeps a duel HP pool for both (`duelHp`: full HP from class, level, gear and Hide) and checks
  every hit (`pd`: kind, class, range, rate, at most `duelMax` = half the hero's `hitMax` with the duel crit, and all hits
  together at most `duelBudget` per second; a hit over it is cut down, and `ph` says what landed). Real HP is not touched:
  whoever drops to 1 duel HP loses (`de`). Whoever leaves or changes area loses too, and so does whoever leaves the duel ring
  (`DUEL.FAR` across, around where the duel started, or the Tourney Field ring both heroes stand in (`DUEL_RINGS`), sent in `ds`; 1.5 m slack). The game draws the ring and keeps
  you inside: a Scroll of Return, dungeon stairs, gates and the portal do not work during a duel (and the scroll stops when a challenge goes out or is accepted). After `DUEL.T` seconds it is a draw. The hitter's crit flag comes back in `ph.c`, only for the colour. A hero challenges
  the same hero at most once per `DUEL.ASK` s, not at all for `DUEL.NO` s after a "No thanks" (`dn`), and hears why a
  challenge did not go out (`herr`). `dI`, `ds`, `ph` and `de` only come from the server.
- **The Wild Marches and embers** (rules v13): the tiles in `WILD.AREAS` (3_-2, 3_-1, 4_-1, 4_-2). `wildAt(area, x)` gives the
  Wild level from the world X (`360 * i + x`): 1 at `WILD.X0` (900) up to `WILD.MAX` (45) at `X0 + SPAN` (1620); 0 outside the Marches.
  Every kill the server credits there gives each credited hero `emberDrop(wild)` = 1 + floor(wild / 10) Brimstone Embers in
  `mats.ember` (up to `MAT_MAX`; the `kill` message carries `em`). Carried embers are a plain material. The Reeve (a tile person with
  `shop: 'embers'`, in world.json `areas[a].npcs`; never inside the Marches, check.mjs checks that) keeps them: `reeve` moves all carried
  embers into `h.embers` (stored, up to `EMBER_MAX`), and `buyember {k}` buys a piece of `EMBER_ITEMS` for its `cost` in stored embers
  (bag space, weapons only for their class; rarity 5, stats scaled to the buyer's level like `makeItem`, plus `pvpDef` / `pvpDmg`, which
  do nothing yet). Both only within `REEVE_R` m of a Reeve of your area, never in a wild area. Embers and ember gear are never imported from a
  save that the server did not keep (`cleanHero` sets them to 0 / drops them).
- **`rules.mjs`**: the game's `poldergeist/play/rules.js`, byte for byte. The game and the server both use it for
  items, loot, prices, levels and quests. Copy it again after changing it, raise `RULES_V`, and redeploy.
- **Messages**: players publish to `poldergeist/v1/srv` (only the server reads it) and get answers on
  `poldergeist/v1/u/<their id>` (only they can read it). Messages a player may not send are dropped quietly.
- **`/health`**: `{ ok, online, world, rules, heroes, players, camps, monsters, duels }`.

### world.json

The server's copy of the map: camps, monster kinds, round obstacles, the dungeon walls, gathering spots and the tile
people the server needs (`npcs`: those with a task, and the Reeves with `shop: 'embers'`). It comes from the
game itself. After changing camps, monster stats or obstacles in `game3d.js`, run `tools/world-dump.js` (see the
top of that file) and redeploy. Until then the game sees that the fingerprints differ and falls back to sharing
monsters among the players.

## Run locally

```
npm install
npm start              # http://localhost:8080, ws://localhost:8080/mqtt
```

Open the game with `?srv=http://localhost:8080` to use it.

## Deploy on fly.io

```
cd poldergeist-server
fly launch --copy-config --no-deploy      # pick a free app name if "poldergeist" is taken
fly volumes create pg_data --size 1 --region ams
fly deploy
```

Then point the game at it: in `poldergeist/index.html` set

```html
<script>window.PG_SERVER = 'https://<your-app>.fly.dev';</script>
```

Without `PG_SERVER` the game falls back to the public EMQX broker (no cloud saves).

The save API only answers pages from `ALLOWED_ORIGINS` / `ALLOWED_SUFFIXES` (and localhost), keeps at most
`MAX_SAVES` saves, and allows each IP `NEW_SAVES_PER_IP_DAY` new saves and `WRITES_PER_IP_MIN` writes per minute.
Live at https://poldergeist.fly.dev.

**Developers' test tools.** `DEV_KEYS` (a Fly secret, comma-separated, 16-64 letters, digits, `_` or `-`; never in the
repo) are keys for playtesting. Open the game once with `?dev=<key>` (it stays in that browser; `?dev=off` forgets it).
A hero played with a valid key gets the DEV mark over its name and the dev panel (F9, the DEV button or `/dev`): level,
gold, items, skills, supplies, respawn here, travel, and god mode. Every use is in the server log (`dev <name> <what>`).
Set them with `flyctl secrets set -a poldergeist DEV_KEYS=<key1>,<key2>`. The first `?dev=` visit puts the key in the web
host's log and the browser history: share a key only with its owner, and set a new one when it may have leaked.
The app keeps one small machine running (`min_machines_running = 1`) so the world stays online.
