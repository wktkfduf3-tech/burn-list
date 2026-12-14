// Burn List - pure rules, no DOM. Every function here is covered by tests/test_logic.mjs.

export const GAMES = 5;

export function emptyBoard() {
  return Array.from({ length: GAMES }, () => ({ opp: Array(5).fill(null), us: Array(5).fill(null), bans: [] }));
}

// Fearless: every champion picked in an earlier game of the series is gone for both teams.
export function burnedBefore(board, gameIdx) {
  const out = new Map();
  for (let g = 0; g < gameIdx; g++) {
    for (const c of [...board[g].opp, ...board[g].us]) {
      if (c && !out.has(c)) out.set(c, g + 1);
    }
  }
  return out; // champion -> game number where it burned
}

export function isLegal(board, gameIdx, champ) {
  if (burnedBefore(board, gameIdx).has(champ)) return false;
  const g = board[gameIdx];
  return !g.bans.includes(champ) && !g.opp.includes(champ) && !g.us.includes(champ);
}

export function remainingPool(pool, burned, bans = []) {
  return pool.filter(p => !burned.has(p.c) && !bans.includes(p.c));
}

export function onPool(player, champ) {
  return player.pool.some(p => p.c === champ);
}

export function offPoolCount(picks, players) {
  let off = 0;
  picks.forEach((c, i) => { if (c && players[i] && !onPool(players[i], c)) off += 1; });
  return off;
}

export function winRateAt(table, off) {
  const row = table.find(r => r.off === Math.min(off, 3));
  if (!row || !row.n) return null;
  return { off: row.off, win: row.win, n: row.n, pct: Math.round((100 * row.win) / row.n) };
}

// Ban plan: a ban is worth the share of that player's remaining comfort games it removes.
// Thin pools score high: one ban on a 2-champion pool takes away about half of that fuel,
// the same ban on a 9-champion pool barely matters.
export function banPlan(players, burned, bans, k = 5) {
  const cand = [];
  players.forEach(pl => {
    const left = remainingPool(pl.pool, burned, bans);
    const fuel = left.reduce((s, p) => s + p.n, 0);
    left.forEach(p => cand.push({ c: p.c, player: pl.name, n: p.n, left: left.length, share: Math.round((100 * p.n) / fuel), score: p.n / fuel }));
  });
  cand.sort((a, b) => b.score - a.score || b.n - a.n || a.c.localeCompare(b.c));
  const seen = new Set();
  return cand.filter(x => (seen.has(x.c) ? false : seen.add(x.c))).slice(0, k)
    .map(x => ({ ...x, after: x.left - 1 }));
}

// Steal-burn: a champion in both teams' remaining comfort pools. Picking it first gives us
// a comfort pick and takes it from them for the rest of the series.
export function stealList(oppPlayers, usPlayers, burned, bans, k = 5) {
  const ours = new Map();
  usPlayers.forEach(pl => remainingPool(pl.pool, burned, bans).forEach(p => {
    if (!ours.has(p.c) || ours.get(p.c).n < p.n) ours.set(p.c, { player: pl.name, n: p.n });
  }));
  const out = [];
  oppPlayers.forEach(pl => remainingPool(pl.pool, burned, bans).forEach(p => {
    if (ours.has(p.c)) out.push({ c: p.c, them: pl.name, themN: p.n, us: ours.get(p.c).player, usN: ours.get(p.c).n });
  }));
  out.sort((a, b) => (b.themN + b.usN) - (a.themN + a.usN) || a.c.localeCompare(b.c));
  return out.slice(0, k);
}

// The game at which a player's comfort pool runs dry if the player uses one comfort pick per game
// and the given number of the player's comfort picks is banned or stolen each game.
export function dryGame(poolSize, takenPerGame) {
  let left = poolSize;
  for (let g = 1; g <= GAMES; g++) {
    left -= 1 + takenPerGame;
    if (left <= 0) return g + 1 <= GAMES ? g + 1 : null;
  }
  return null;
}

export function pct(win, n) {
  return n ? `${Math.round((100 * win) / n)}%` : '-';
}
