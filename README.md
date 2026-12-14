# Burn List

**Fearless series planner for Cloud9 draft prep.** Category 2 (League of Legends) entry for the Cloud9 x JetBrains "Sky's The Limit" Hackathon 2026.

Fearless Draft burns every champion a team locks: it cannot be picked again, by either team, for the rest of the series. Burn List shows how fast an opponent's comfort pool runs dry over a Bo5, which bans thin it fastest, and which picks take a comfort champion away from both rosters at once.

## What is on the screen

| Panel | What it answers |
|---|---|
| Series board | Five games, ten players. Solid chip = comfort pick, dashed = off-pool. Click a column to plan that game. |
| Comfort pools | Every player's comfort champions for the selected game, with games in the last 40. Burned and banned champions are struck through. Click to lock. |
| Fuel left | Comfort champions each opponent still has before the selected game. |
| Live read | Off-pool picks in the selected game and the league win rate at that count, with n. |
| Ban plan | Bans ranked by the share of a player's remaining comfort games they remove. Click to ban. |
| Steal-burn | Champions in both rosters' comfort pools. Picking one first plays a comfort champion and burns it for the opponent. |
| Habits | Bans and first picks by game number, and off-pool players per game, with counts. |
| Series replay | The opponent's last six Fearless series with three or more games. Each pick is marked comfort or off-pool as of that day. |

## The numbers behind it (official GRID data, 2025-01-15 to 2026-10-13)

- 1,697 games in 728 series. 551 of 556 multi-game series follow Fearless.
- Off-pool players per team: 1.27 in game 1, 1.63, 2.09, 2.47, 3.17 in game 5.
- Win rate by off-pool players: 0 → 57% (211/372), 1 → 53% (367/688), 2 → 53% (327/616), 3+ → 50% (260/516). Correlation across teams of different strength, shown as context.
- The same shape holds with other comfort rules (3 in 40, 2 in 20, 2 in 80): see [docs/sensitivity.md](docs/sensitivity.md).

## Definitions

- **Comfort pick:** the player had played the champion at least 2 times in their previous 40 games.
- **Off-pool pick:** any other pick.
- **Burned:** picked by either team in an earlier game of the same series.
- **Win-rate sample:** team-games where all five players already had 15+ earlier games.

## How it works

1. `pipeline/extract.py` streams the GRID League of Legends feeds (`.jsonl.zst`) in a process pool and keeps only the draft: picks and bans in order, with GRID's correction events applied.
2. `pipeline/build.py` walks every game in time order, judges each pick against the player's history *before* that game, and writes `web/data/index.json` plus one file per team (39 teams with at least 12 games).
3. `web/` is one static page: plain JavaScript modules, no framework, no build step. Every rule is a pure function in `web/logic.js`.

## Run it

```bash
pip install -r requirements.txt
export STL_DATA_DIR=../stl-hackathon-2026-grid-starter   # the official hackathon data, not in this repo
python pipeline/extract.py --cache .cache/drafts --jobs 12
python pipeline/build.py --cache .cache/drafts --out web/data
python -m http.server 8000 --directory web               # open http://localhost:8000
```

## Tests

```bash
node --test tests/test_logic.mjs   # 8 tests: burn rule, legality, pools, off-pool count, win-rate bucket, ban plan, steal list, pool exhaustion
python -m pytest tests             # 5 tests: comfort window, window forgetting, buckets, draft corrections, game lookup
```

## Keep the data out

The GRID data is licensed for this hackathon only. Raw feeds and the `.cache/` extract are ignored by git and excluded in the IDEA module. `web/data/` holds counts and draft lists only.

## JetBrains tools

IntelliJ IDEA 2025.3 project, command-line formatter and command-line inspections. See [docs/jetbrains.md](docs/jetbrains.md).

## License

MIT, see [LICENSE](LICENSE).
