"""Stage 1 - pull every pick and ban, in order, out of the GRID League of Legends feeds.

The draft is all Burn List needs, so each feed line is tested for the two draft event
names before it is parsed. One small JSON file per series goes to the cache directory,
which lives outside the repository (licensed data, see .gitignore).

Usage:
  STL_DATA_DIR=../stl-hackathon-2026-grid-starter python pipeline/extract.py --cache .cache/drafts --jobs 12
"""
import argparse
import csv
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

import zstandard

DRAFT_EVENTS = ('team-picked-character', 'team-banned-character',
                'team-!picked-character', 'team-!banned-character')


def data_dir() -> Path:
    return Path(os.environ.get('STL_DATA_DIR', '../stl-hackathon-2026-grid-starter'))


def game_of(state: dict):
    """The game an event belongs to: the last game in the series state that has a clock."""
    games = state.get('games') or []
    for g in reversed(games):
        if g.get('clock') is not None:
            return g
    return games[-1] if games else None


def apply_event(actions: list, kind: str, undo: bool, team: str, champ: str) -> None:
    """Append a pick/ban, or remove the latest matching one when GRID sends a correction."""
    if not undo:
        actions.append({'team': team, 'kind': kind, 'champ': champ})
        return
    for i in range(len(actions) - 1, -1, -1):
        act = actions[i]
        if act['kind'] == kind and act['team'] == team and act['champ'] == champ:
            del actions[i]
            return


def read_drafts(path: Path, wanted: set) -> dict:
    drafts = {}
    with zstandard.open(path, 'rt', encoding='utf-8') as fh:
        for line in fh:
            if 'picked-character' not in line and 'banned-character' not in line \
                    and 'series-!started-game' not in line:
                continue
            env = json.loads(line)
            for ev in env['events']:
                etype = ev['type']
                g = game_of(ev.get('seriesState') or {})
                if g is None or g.get('id') not in wanted:
                    continue
                gid = g['id']
                if etype == 'series-!started-game':
                    drafts.pop(gid, None)  # the game was restarted: its draft starts over
                    continue
                if etype not in DRAFT_EVENTS:
                    continue
                actor = ev.get('actor') or {}
                target = ev.get('target') or {}
                apply_event(drafts.setdefault(gid, []), 'pick' if 'picked' in etype else 'ban',
                            etype.startswith('team-!'), actor.get('id'), target.get('id'))
    return drafts


def work(job):
    series_id, rel, wanted, cache = job
    out = Path(cache) / f'{series_id}.json'
    if out.exists():
        return series_id, 'cached'
    try:
        drafts = read_drafts(data_dir() / rel, wanted)
    except (OSError, ValueError, zstandard.ZstdError) as exc:
        return series_id, f'error {exc!r}'
    out.write_text(json.dumps({'series_id': series_id, 'drafts': drafts}), encoding='utf-8')
    return series_id, f'{len(drafts)} games'


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', default='.cache/drafts')
    ap.add_argument('--jobs', type=int, default=8)
    args = ap.parse_args()
    Path(args.cache).mkdir(parents=True, exist_ok=True)
    root = data_dir()
    wanted = {}
    for row in csv.DictReader(open(root / 'meta' / 'games.csv', encoding='utf-8')):
        if row['title'] == 'lol' and row['finished'] == 'True' and row['session_valid'] == 'True':
            wanted.setdefault(row['series_id'], set()).add(row['game_id'])
    jobs = [(s['series_id'], s['file'], wanted[s['series_id']], args.cache)
            for s in csv.DictReader(open(root / 'lol' / 'series.csv', encoding='utf-8'))
            if s['series_id'] in wanted]
    errors = 0
    with ProcessPoolExecutor(max_workers=args.jobs) as pool:
        for n, fut in enumerate(as_completed([pool.submit(work, j) for j in jobs]), 1):
            sid, msg = fut.result()
            errors += msg.startswith('error')
            if msg.startswith('error') or n % 100 == 0:
                print(f'{n}/{len(jobs)} {sid} {msg}', flush=True)
    print(f'finished {len(jobs)} series, {errors} errors', flush=True)
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
