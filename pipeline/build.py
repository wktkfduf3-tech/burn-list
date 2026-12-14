"""Stage 2 - turn rosters and cached drafts into the small JSON files the page reads.

What it computes
  * comfort pool per player: champions played at least POOL_MIN times in the player's
    last WINDOW games of the release
  * off-pool picks: a pick is off-pool when, before that game, the player had played the
    champion fewer than POOL_MIN times in their previous WINDOW games
  * league table: team win rate by number of off-pool players (0, 1, 2, 3+), counted only
    for team-games where all five players already had MIN_HISTORY earlier games
  * Fearless check: in a multi-game series no champion may be picked twice
  * per team: ban and first-pick habits by game number, off-pool players by game number,
    and the most recent Fearless series for the replay board

Usage:
  STL_DATA_DIR=../stl-hackathon-2026-grid-starter python pipeline/build.py --cache .cache/drafts --out web/data
"""
import argparse
import csv
import json
import os
from collections import Counter, defaultdict, deque
from pathlib import Path

POOL_MIN = 2
WINDOW = 40
MIN_HISTORY = 15
REPLAY_SERIES = 6
CLOUD9 = 'Cloud9 Kia'


def data_dir() -> Path:
    return Path(os.environ.get('STL_DATA_DIR', '../stl-hackathon-2026-grid-starter'))


def read_csv(path: Path, title: str = 'lol') -> list:
    with open(path, encoding='utf-8') as fh:
        return [r for r in csv.DictReader(fh) if r.get('title', title) == title]


def game_bucket(number: int) -> str:
    return '1' if number == 1 else '2' if number == 2 else '3+'


def off_pool_bucket(off: int) -> int:
    return min(off, 3)


class History:
    """Rolling champion history per player (last WINDOW games)."""

    def __init__(self):
        self.games = defaultdict(lambda: deque(maxlen=WINDOW))
        self.total = Counter()

    def on_pool(self, player: str, champ: str) -> bool:
        return sum(1 for c in self.games[player] if c == champ) >= POOL_MIN

    def add(self, player: str, champ: str) -> None:
        self.games[player].append(champ)
        self.total[player] += 1

    def pool(self, player: str) -> list:
        cnt = Counter(self.games[player])
        return [{'c': c, 'n': n} for c, n in cnt.most_common() if n >= POOL_MIN]


def load(root: Path, cache: Path):
    games = {g['game_id']: g for g in read_csv(root / 'meta' / 'games.csv')
             if g['finished'] == 'True' and g['session_valid'] == 'True'}
    names = {c['character_id']: c['name'] for c in read_csv(root / 'meta' / 'characters.csv')}
    rosters = defaultdict(list)
    for r in read_csv(root / 'meta' / 'rosters.csv'):
        if r['game_id'] in games:
            rosters[r['game_id']].append(r)
    series_meta = {s['series_id']: s for s in read_csv(root / 'lol' / 'series.csv', title='')}
    drafts = {}
    for f in cache.glob('*.json'):
        for gid, actions in json.loads(f.read_text(encoding='utf-8'))['drafts'].items():
            drafts[gid] = actions
    return games, names, rosters, series_meta, drafts


def build(root: Path, cache: Path, out: Path) -> dict:
    games, names, rosters, series_meta, drafts = load(root, cache)
    ordered = sorted(games.values(), key=lambda row: row['started_at'])
    hist = History()
    league = defaultdict(lambda: [0, 0])
    league_by_game = defaultdict(list)
    team_name = {}
    team_games = defaultdict(list)
    slots = defaultdict(Counter)
    for g in ordered:
        gid = g['game_id']
        by_team = defaultdict(list)
        for r in rosters.get(gid, []):
            by_team[r['team_id']].append(r)
        number = int(g['game_number'])
        for tid, rows in by_team.items():
            team_name[tid] = rows[0]['team_name']
            if len(rows) != 5:
                continue
            for i, r in enumerate(rows):
                slots[(tid, r['player_id'])][i] += 1
            off = sum(1 for r in rows if not hist.on_pool(r['player_id'], r['character_name']))
            ready = all(hist.total[r['player_id']] >= MIN_HISTORY for r in rows)
            win = g['winner_team_id'] == tid
            if ready:
                league[off_pool_bucket(off)][0] += win
                league[off_pool_bucket(off)][1] += 1
                league_by_game[number].append(off)
            flags = {r['player_id']: hist.on_pool(r['player_id'], r['character_name']) for r in rows}
            team_games[tid].append(
                {'gid': gid, 'sid': g['series_id'], 'g': number, 'off': off, 'ready': ready, 'flags': flags,
                 'win': win, 'date': g['started_at'][:10],
                 'side': next((g[f'team{k}_side'] for k in '12' if g[f'team{k}_id'] == tid), ''),
                 'players': [(r['player_id'], r['player_name'], r['character_name']) for r in rows]})
        for r in rosters.get(gid, []):
            hist.add(r['player_id'], r['character_name'])

    # Fearless check over every multi-game series
    series_games = defaultdict(list)
    for g in ordered:
        series_games[g['series_id']].append(g['game_id'])
    multi = fearless = 0
    for sid, gids in series_games.items():
        if len(gids) < 2:
            continue
        multi += 1
        seen, repeat = set(), 0
        for gid in gids:
            picks = {r['character_name'] for r in rosters.get(gid, [])}
            repeat += len(picks & seen)
            seen |= picks
        fearless += repeat == 0

    def champ(cid):
        return names.get(cid, cid)

    out.mkdir(parents=True, exist_ok=True)
    teams_index = []
    for tid, tg in team_games.items():
        if len(tg) < 12:
            continue
        recent = tg[-10:]
        seen_players = Counter(p[0] for game in recent for p in game['players'])
        pname = {p[0]: p[1] for game in tg for p in game['players']}
        roster = [pid for pid, _ in seen_players.most_common(5)]
        roster.sort(key=lambda pid: slots[(tid, pid)].most_common(1)[0][0])
        players = [{'id': pid, 'name': pname[pid], 'games': hist.total[pid], 'pool': hist.pool(pid)} for pid in roster]
        bans = defaultdict(Counter)
        first = defaultdict(Counter)
        n_bucket = Counter()
        off_by_game = defaultdict(list)
        for game in tg:
            b = game_bucket(game['g'])
            n_bucket[b] += 1
            if game['ready']:
                off_by_game[b].append(game['off'])
            acts = drafts.get(game['gid'], [])
            for a in acts:
                if a['team'] == tid and a['kind'] == 'ban':
                    bans[b][champ(a['champ'])] += 1
            fp = next((a for a in acts if a['team'] == tid and a['kind'] == 'pick'), None)
            if fp:
                first[b][champ(fp['champ'])] += 1
        replays = []
        by_series = defaultdict(list)
        for game in tg:
            by_series[game['sid']].append(game)
        for sid in sorted(by_series, key=lambda s: by_series[s][0]['date'], reverse=True):
            sg = sorted(by_series[sid], key=lambda x: x['g'])
            if len(sg) < 3:
                continue
            gl = []
            for game in sg:
                opp_rows = [r for r in rosters.get(game['gid'], []) if r['team_id'] != tid]
                opp_game = next((x for x in team_games.get(opp_rows[0]['team_id'], []) if x['gid'] == game['gid']),
                                None) if opp_rows else None
                opp_flags = opp_game['flags'] if opp_game else {}
                acts = drafts.get(game['gid'], [])
                gl.append({'g': game['g'], 'side': game['side'], 'win': game['win'],
                           'picks': [{'p': p[1], 'c': p[2], 'on': game['flags'][p[0]]} for p in game['players']],
                           'oppPicks': [{'p': r['player_name'], 'c': r['character_name'],
                                         'on': opp_flags.get(r['player_id'])} for r in opp_rows],
                           'bans': [champ(a['champ']) for a in acts if a['kind'] == 'ban' and a['team'] == tid],
                           'oppBans': [champ(a['champ']) for a in acts if a['kind'] == 'ban' and a['team'] != tid]})
            opp = next((r['team_name'] for r in rosters.get(sg[0]['gid'], []) if r['team_id'] != tid), '?')
            meta = series_meta.get(sid, {})
            wins = sum(x['win'] for x in sg)
            replays.append({'id': sid, 'date': sg[0]['date'], 'event': meta.get('event', ''), 'opp': opp,
                            'score': f'{wins}-{len(sg) - wins}', 'games': gl})
            if len(replays) >= REPLAY_SERIES:
                break
        data = {
            'id': tid, 'name': team_name[tid], 'games': len(tg), 'from': tg[0]['date'], 'to': tg[-1]['date'],
            'players': players,
            'bans': {b: {'n': n_bucket[b], 'top': [{'c': c, 'n': n} for c, n in bans[b].most_common(6)]} for b in
                     ('1', '2', '3+')},
            'firstPick': {b: {'n': n_bucket[b], 'top': [{'c': c, 'n': n} for c, n in first[b].most_common(4)]} for b in
                          ('1', '2', '3+')},
            'offByGame': {b: {'n': len(v), 'avg': round(sum(v) / len(v), 2) if v else None} for b, v in
                          off_by_game.items()},
            'replays': replays,
        }
        (out / f'team_{tid}.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')),
                                              encoding='utf-8')
        teams_index.append({'id': tid, 'name': team_name[tid], 'games': len(tg), 'replays': len(replays)})
    teams_index.sort(key=lambda t: t['name'].lower())
    c9 = next((t['id'] for t in teams_index if t['name'] == CLOUD9), None)
    c9_opps = Counter()
    for game in team_games.get(c9, []):
        for r in rosters.get(game['gid'], []):
            if r['team_id'] != c9:
                c9_opps[r['team_id']] += 1
    default_opp = next((tid for tid, _ in c9_opps.most_common() if any(t['id'] == tid for t in teams_index)), None)
    champs = sorted({r['character_name'] for rows in rosters.values() for r in rows} | set(names.values()))
    index = {
        'rules': {'poolMin': POOL_MIN, 'window': WINDOW, 'minHistory': MIN_HISTORY},
        'league': {
            'offPool': [{'off': k, 'win': league[k][0], 'n': league[k][1]} for k in sorted(league)],
            'byGame': [{'g': k, 'n': len(v), 'avg': round(sum(v) / len(v), 2)} for k, v in
                       sorted(league_by_game.items())],
            'series': len(series_games), 'multiGame': multi, 'fearless': fearless, 'games': len(ordered),
            'from': ordered[0]['started_at'][:10], 'to': ordered[-1]['started_at'][:10], 'draftsFound': len(drafts),
        },
        'teams': teams_index, 'cloud9': c9, 'defaultOpp': default_opp, 'champions': champs,
        'note': "Derived from the official GRID data of the Sky's The Limit 2026 hackathon.",
    }
    (out / 'index.json').write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding='utf-8')
    return index


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', default='.cache/drafts')
    ap.add_argument('--out', default='web/data')
    args = ap.parse_args()
    idx = build(data_dir(), Path(args.cache), Path(args.out))
    lg = idx['league']
    print(f"{lg['games']} games, {lg['multiGame']} multi-game series ({lg['fearless']} Fearless), "
          f"{len(idx['teams'])} teams -> {args.out}")
    for row in lg['offPool']:
        print(f"off-pool {row['off']}: {row['win']}/{row['n']}")
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
