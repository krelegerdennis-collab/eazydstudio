"""Turns the camps on the map tiles into the wyvern brood: Wildmen and Mirewights become Wyrmlings, Barghests become Fen Wyverns.
Then the Wyvern Herald's cult moves in: on every tile up to 15% of the monsters become his followers (see cult()).

It changes poldergeist/tiles/<id>/tile.json and the same file under poldergeist/play/ (the two must be the same before and after).
Places, levels and camp sizes stay the same. A tile whose villager asks for Wildmen, Mirewights or Barghests keeps the half of
those camps nearest to the villager (marked old: <that kind>), so the task can still be done; the rest of such a camp turns too. Boss camps are never touched.
Millbrook's own camps are turned in game3d.js. Running it again changes nothing. Afterwards run tools/world-dump.js and redeploy.

    python tools/respawn_mix.py [--dry]
"""
import json, math, os, re, sys

MIX = {'drowned': 'wyrmling', 'ghost': 'wyrmling', 'veenlijk': 'fenwyvern'}
CULT, CULT_SHARE = {'nekker': 'cultist', 'witte': 'flamecaller'}, .15  # a Wolf-Man becomes a Wyvern Cultist, a Hedge Hag a Flamecaller (the same strength)
BROOD = ('wyrmling', 'fenwyvern', 'wyvern')
SITE = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
DIRS = [d for d in (os.path.join(SITE, 'dev-ab61133ab2a1', 'poldergeist', 'tiles'), os.path.join(SITE, 'poldergeist', 'play', 'tiles')) if os.path.isdir(d)]
dump = lambda T: json.dumps(T, separators=(',', ':'), ensure_ascii=False)  # the way the tiles are published


def mix(T):
    """Returns True if the tile changed."""
    camps, dirty = T.get('camps') or [], False
    for n in T.get('npcs') or []:
        q = n.get('quest') or {}
        if q.get('kind') not in MIX:
            continue
        has = [c for c in camps if not c.get('boss') and q['kind'] in c['kinds']]
        if any(c.get('old') == q['kind'] for c in has):
            continue  # this tile already kept its half
        has.sort(key=lambda c: math.hypot(c['x'] - n['x'], c['z'] - n['z']))
        for c in has[:math.ceil(len(has) / 2)]:
            if not c.get('old'):
                c['old'], dirty = q['kind'], True
    for c in camps:
        if c.get('boss'):
            continue
        ks = [k if k == c.get('old') else MIX.get(k, k) for k in c['kinds']]
        if ks != c['kinds']:
            c['kinds'], dirty = ks, True
    return dirty


def cult(T):
    """The Herald's followers take whole camps of Wolf-Men and Hedge Hags (their wyverns stay with them) until CULT_SHARE of the
    tile's monsters follow him (fewer if the tile has too few such camps). Camps holding a kind a villager of the tile asks for, kept halves (old) and boss camps stay as they are.
    Biggest camps first, then west to east, so a run always picks the same camps. Returns True if the tile changed."""
    camps = [c for c in T.get('camps') or [] if not c.get('boss')]
    asked = {(n.get('quest') or {}).get('kind') for n in T.get('npcs') or []}
    need = round(CULT_SHARE * sum(len(c['kinds']) for c in camps)) - sum(k in CULT.values() for c in camps for k in c['kinds'])
    free = [c for c in camps if not c.get('old') and any(k in CULT for k in c['kinds']) and all(k in CULT or k in BROOD for k in c['kinds']) and not asked & set(c['kinds'])]
    free.sort(key=lambda c: (-sum(k in CULT for k in c['kinds']), c['x'], c['z']))
    dirty = False
    for c in free:
        if need <= 0:
            break
        need -= sum(k in CULT for k in c['kinds'])
        c['kinds'], dirty = [CULT.get(k, k) for k in c['kinds']], True
    return dirty


def main():
    dry, count, changed = '--dry' in sys.argv, {}, 0
    ids = sorted(d for d in os.listdir(DIRS[0]) if re.fullmatch(r'-?\d{1,2}_-?\d{1,2}', d) and os.path.isfile(os.path.join(DIRS[0], d, 'tile.json')))
    for id_ in ids:
        src = open(os.path.join(DIRS[0], id_, 'tile.json'), encoding='utf-8').read()
        for d in DIRS[1:]:
            if open(os.path.join(d, id_, 'tile.json'), encoding='utf-8').read() != src:
                sys.exit(f'tile {id_}: the two copies differ')
        T = json.loads(src)
        assert dump(T) == src, f'tile {id_} would change in more than its camps'
        if mix(T) | cult(T):
            T['rev'] = T.get('rev', 0) + 1
            changed += 1
            if not dry:
                for d in DIRS:
                    with open(os.path.join(d, id_, 'tile.json'), 'w', encoding='utf-8', newline='') as f:
                        f.write(dump(T))
            print(id_, 'rev', T['rev'], ' '.join(('*' if c.get('old') else '') + '+'.join(c['kinds']) for c in T.get('camps') or []))
        for c in T.get('camps') or []:
            for k in c['kinds']:
                count[k] = count.get(k, 0) + 1
    n = sum(count.values())
    wy = sum(count.get(k, 0) for k in ('wyrmling', 'fenwyvern', 'wyvern'))
    fo = sum(count.get(k, 0) for k in ('cultist', 'flamecaller', 'poacher'))
    print('(dry run) ' if dry else '', 'tiles changed', changed, '| monsters on the tiles', n, '| wyvern brood', wy, f'{100 * wy / n:.1f}%', '| followers', fo, f'{100 * fo / n:.1f}%')


if __name__ == '__main__':
    main()
