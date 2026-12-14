# Does the comfort threshold change the answer?

The app calls a pick *comfort* when the player had played the champion at least 2 times in their previous 40 games. We re-ran `pipeline/build.py` with three other rules (set `POOL_MIN` and `WINDOW` at the top of the file).

Win rate by off-pool players per team-game (only team-games where all five players had 15+ earlier games):

| Comfort rule | 0 off-pool | 1 | 2 | 3 or more | Off-pool players, game 1 → game 5 |
|---|---|---|---|---|---|
| **2 in 40 (app)** | 57% (211/372) | 53% (367/688) | 53% (327/616) | 50% (260/516) | 1.27 → 3.17 |
| 3 in 40 | 56% (67/119) | 55% (219/397) | 54% (343/634) | 51% (536/1042) | 2.03 → 3.89 |
| 2 in 20 | 57% (69/121) | 51% (186/366) | 57% (355/626) | 51% (555/1079) | 1.97 → 3.92 |
| 2 in 80 | 56% (326/577) | 53% (383/723) | 53% (272/517) | 49% (184/375) | 1.08 → 2.66 |

The ends of the table move little: 56-57% with no off-pool player, 49-51% with three or more. The middle rows are noisy. Off-pool players rise from game 1 to game 5 under every rule. These are correlations across teams of different strength; the app shows them as context with their counts.
