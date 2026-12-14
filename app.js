import { GAMES, emptyBoard, burnedBefore, isLegal, remainingPool, onPool, winRateAt, banPlan, stealList, pct } from './logic.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const S = { index: null, opp: null, us: null, board: emptyBoard(), game: 0, replay: null, rows: null, flags: {} };
window.__burnlist = { S, render: () => render() };

async function getJSON(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}

async function loadTeam(id) { return getJSON(`data/team_${id}.json`); }

function usLabel() { return S.replay ? S.replay.opp : S.us.name; }
function usPlayers() { return S.replay && S.replay.opp !== S.us.name ? [] : S.us.players; }

// Replay: rows are the players who actually played the series (substitutes included),
// and each pick carries the comfort flag computed from the games before it.
function replayRows(games, key) {
  const names = [];
  games.forEach(g => g[key].forEach(x => { if (!names.includes(x.p)) names.push(x.p); }));
  return names;
}

function fillReplay(rep) {
  const games = rep.games.slice(0, GAMES);
  S.rows = { opp: replayRows(games, 'picks'), us: replayRows(games, 'oppPicks') };
  S.flags = {};
  const b = emptyBoard();
  games.forEach((g, gi) => {
    for (const [side, key] of [['opp', 'picks'], ['us', 'oppPicks']]) {
      b[gi][side] = S.rows[side].map(() => null);
      g[key].forEach(x => {
        const i = S.rows[side].indexOf(x.p);
        b[gi][side][i] = x.c;
        S.flags[`${side}|${gi}|${i}`] = x.on;
      });
    }
    b[gi].bans = [...g.bans, ...g.oppBans];
  });
  for (let gi = games.length; gi < GAMES; gi++) {
    b[gi].opp = S.rows.opp.map(() => null);
    b[gi].us = S.rows.us.map(() => null);
  }
  return b;
}

function isOff(side, gi, i, champ) {
  if (S.replay) return S.flags[`${side}|${gi}|${i}`] === false;
  const pl = (side === 'opp' ? S.opp.players : usPlayers())[i];
  return Boolean(pl && !onPool(pl, champ));
}

function offCount(side, gi) {
  return S.board[gi][side].reduce((n, c, i) => n + (c && isOff(side, gi, i, c) ? 1 : 0), 0);
}

function render() {
  renderBoard(); renderPools(); renderFuel(); renderLive(); renderPlan(); renderSteal(); renderHabits(); renderNote();
}

function renderBoard() {
  const g = S.game;
  const head = Array.from({ length: GAMES }, (_, i) => {
    const res = S.replay && S.replay.games[i] ? `<span class="res">${S.replay.games[i].win ? 'W' : 'L'} · ${esc(S.replay.games[i].side)}</span>` : '<span class="res">&nbsp;</span>';
    return `<th class="g${i === g ? ' on' : ''}" data-g="${i}">G${i + 1}${res}</th>`;
  }).join('');
  const row = (name, side, idx) => {
    const cells = Array.from({ length: GAMES }, (_, gi) => {
      const c = S.board[gi][side][idx];
      if (!c) return `<td class="cell${gi === g ? ' on' : ''}"></td>`;
      const off = isOff(side, gi, idx, c);
      return `<td class="cell${gi === g ? ' on' : ''}"><span class="pick${off ? ' off' : ''}" title="${off ? 'off-pool pick' : 'comfort pick'}">${esc(c)}</span></td>`;
    }).join('');
    return `<tr><td>${esc(name)}</td>${cells}</tr>`;
  };
  const oppNames = S.replay ? S.rows.opp : S.opp.players.map(p => p.name);
  const usNames = S.replay ? S.rows.us : S.us.players.map(p => p.name);
  const rows = [
    `<tr class="group"><td colspan="${GAMES + 1}">${esc(S.opp.name.toUpperCase())}</td></tr>`,
    ...oppNames.map((n, i) => row(n, 'opp', i)),
    `<tr class="group us"><td colspan="${GAMES + 1}">${esc(usLabel().toUpperCase())}</td></tr>`,
    ...usNames.map((n, i) => row(n, 'us', i)),
  ].join('');
  const bans = S.board[g].bans;
  $('board').innerHTML = `<h2>Series board · solid = comfort pick · dashed = off-pool</h2>
    <table><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table>
    <div class="bans">Bans in game ${g + 1}: ${bans.length ? bans.map(b => `<b>${esc(b)}</b>`).join(', ') : 'none yet'}</div>`;
  $('board').querySelectorAll('th.g').forEach(th => th.addEventListener('click', () => { S.game = +th.dataset.g; render(); }));
}

function chipsFor(pl, side, idx) {
  const burned = burnedBefore(S.board, S.game);
  const bans = S.board[S.game].bans;
  const ours = new Set(usPlayers().flatMap(p => p.pool.map(x => x.c)));
  return pl.pool.map(p => {
    if (burned.has(p.c)) return `<span class="chip gone">${esc(p.c)}<small>burned G${burned.get(p.c)}</small></span>`;
    if (bans.includes(p.c)) return `<span class="chip gone">${esc(p.c)}<small>banned</small></span>`;
    const shared = side === 'opp' && ours.has(p.c);
    return `<span class="chip${shared ? ' shared' : ''}" data-side="${side}" data-i="${idx}" data-c="${esc(p.c)}">${esc(p.c)}<small>${p.n}</small></span>`;
  }).join('');
}

function renderPools() {
  const prow = (pl, side, i) => `<div class="prow"><div class="who">${esc(pl.name)}</div><div class="chips">${chipsFor(pl, side, i)}</div></div>`;
  const usP = usPlayers();
  const how = S.replay ? 'replay, read-only' : 'click to lock';
  $('pools').innerHTML = `<h2>Game ${S.game + 1} · comfort picks still available (games in last 40) · ${how}</h2>
    ${S.opp.players.map((p, i) => prow(p, 'opp', i)).join('')}
    ${usP.length ? `<h2 style="margin-top:12px">${esc(S.us.name)}</h2>${usP.map((p, i) => prow(p, 'us', i)).join('')}` : ''}`;
  $('pools').querySelectorAll('.chip[data-c]').forEach(ch => ch.addEventListener('click', () => {
    const { side, i, c } = ch.dataset;
    if (S.replay || !isLegal(S.board, S.game, c)) return;
    S.board[S.game][side][+i] = c;
    render();
  }));
}

function renderFuel() {
  const burned = burnedBefore(S.board, S.game);
  const bans = S.board[S.game].bans;
  const rows = S.opp.players.map(p => {
    const left = remainingPool(p.pool, burned, bans).length;
    const w = p.pool.length ? Math.round((100 * left) / p.pool.length) : 0;
    return `<div class="fuel-row"><span>${esc(p.name)}</span><div class="bar"><i style="width:${w}%"></i></div><span class="n">${left}/${p.pool.length}</span></div>`;
  }).join('');
  $('fuel').innerHTML = `<h2>Fuel left before game ${S.game + 1} · ${esc(S.opp.name)}</h2>${rows}`;
}

function renderLive() {
  const table = S.index.league.offPool;
  const g = S.board[S.game];
  const offThem = offCount('opp', S.game);
  const offUs = S.replay || usPlayers().length ? offCount('us', S.game) : null;
  const picked = g.opp.filter(Boolean).length;
  const wr = winRateAt(table, offThem);
  const max = Math.max(...table.map(r => r.win / r.n));
  const bars = table.map(r => {
    const h = Math.round((100 * (r.win / r.n)) / max);
    const cls = [r.off === Math.min(offThem, 3) ? 'now' : '', offUs !== null && r.off === Math.min(offUs, 3) ? 'us' : ''].join(' ');
    return `<div class="${cls}" style="height:${h}%"><span>${pct(r.win, r.n)}</span></div>`;
  }).join('');
  const xs = table.map(r => `<span>${r.off === 3 ? '3+' : r.off} off · n=${r.n}</span>`).join('');
  $('live').innerHTML = `<h2>Live read · game ${S.game + 1}</h2>
    <div class="big">${esc(S.opp.name)}: <em>${offThem}</em> off-pool of ${picked} picks</div>
    <div>${wr ? `Teams fielding ${wr.off === 3 ? '3 or more' : wr.off} off-pool players won <b>${wr.pct}%</b> (${wr.win}/${wr.n}) of pro games in this data.` : ''}
    ${offUs !== null ? ` ${esc(usLabel())} now: ${offUs} off-pool (outlined bar).` : ''}</div>
    <div class="wr">${bars}</div><div class="wr-x">${xs}</div>`;
}

function renderPlan() {
  const burned = burnedBefore(S.board, S.game);
  const plan = banPlan(S.opp.players, burned, S.board[S.game].bans, 5);
  $('plan').innerHTML = `<h2>Ban plan · game ${S.game + 1} (click to ban)</h2><ol class="list">${plan.map(p =>
    `<li data-c="${esc(p.c)}"><b>${esc(p.c)}</b> → ${esc(p.player)} <small>${p.share}% of the remaining comfort games · ${p.after} comfort ${p.after === 1 ? 'pick' : 'picks'} left after</small></li>`).join('')}</ol>`;
  $('plan').querySelectorAll('li').forEach(li => li.addEventListener('click', () => {
    const bans = S.board[S.game].bans;
    if (!S.replay && bans.length < 10 && isLegal(S.board, S.game, li.dataset.c)) { bans.push(li.dataset.c); render(); }
  }));
}

function renderSteal() {
  const burned = burnedBefore(S.board, S.game);
  const list = stealList(S.opp.players, S.us.players, burned, S.board[S.game].bans, 5);
  $('steal').innerHTML = `<h2>Steal-burn · pick it first, it is gone for them all series</h2>${list.length ? `<ol class="list">${list.map(x =>
    `<li><b>${esc(x.c)}</b> <small>${esc(x.us)} ${x.usN} games · ${esc(x.them)} ${x.themN} games</small></li>`).join('')}</ol>` : '<p>No shared comfort champion left.</p>'}`;
}

function topLine(block) {
  if (!block || !block.top.length) return '-';
  return block.top.slice(0, 4).map(x => `${esc(x.c)} ${x.n}/${block.n}`).join(' · ');
}

function renderHabits() {
  const t = S.opp;
  const lg = S.index.league.byGame;
  const off = b => (t.offByGame[b] && t.offByGame[b].avg !== null ? `${t.offByGame[b].avg} (n=${t.offByGame[b].n})` : '-');
  $('habits').innerHTML = `<h2>${esc(t.name)} habits · ${esc(t.from)} to ${esc(t.to)}, ${t.games} games</h2>
    <div class="habit"><b>Game 1 bans</b>${topLine(t.bans['1'])}</div>
    <div class="habit"><b>Game 3+ bans</b>${topLine(t.bans['3+'])}</div>
    <div class="habit"><b>First pick G1</b>${topLine(t.firstPick['1'])}</div>
    <div class="habit"><b>First pick G3+</b>${topLine(t.firstPick['3+'])}</div>
    <div class="habit"><b>Off-pool / game</b>G1 ${off('1')} · G2 ${off('2')} · G3+ ${off('3+')} | league ${lg.map(x => `G${x.g} ${x.avg}`).join(' · ')}</div>`;
}

function renderNote() {
  const L = S.index.league;
  const r = S.index.rules;
  $('note').textContent = `Official GRID data: ${L.games.toLocaleString('en')} pro games in ${L.series} series, ${L.from} to ${L.to}. ${L.fearless} of ${L.multiGame} multi-game series follow Fearless (no champion picked twice). Comfort pick = the player had played the champion at least ${r.poolMin} times in their previous ${r.window} games. Win rates count only games where all five players had ${r.minHistory}+ earlier games.`;
}

function fillSeriesSelect() {
  const sel = $('series');
  sel.innerHTML = `<option value="">Plan a new series</option>` + S.opp.replays.map((r, i) =>
    `<option value="${i}">${esc(r.date)} vs ${esc(r.opp)} (${esc(r.score)})</option>`).join('');
}

async function setOpponent(id) {
  S.opp = await loadTeam(id);
  S.replay = null; S.board = emptyBoard(); S.game = 0;
  fillSeriesSelect(); render();
}

async function init() {
  S.index = await getJSON('data/index.json');
  S.us = await loadTeam(S.index.cloud9);
  const opp = $('opp');
  opp.innerHTML = S.index.teams.filter(t => t.id !== S.index.cloud9).map(t =>
    `<option value="${esc(t.id)}">${esc(t.name)} (${t.games} games)</option>`).join('');
  opp.value = S.index.defaultOpp;
  opp.addEventListener('change', () => setOpponent(opp.value));
  $('series').addEventListener('change', e => {
    const v = e.target.value;
    S.replay = v === '' ? null : S.opp.replays[+v];
    S.board = S.replay ? fillReplay(S.replay) : emptyBoard();
    S.game = 0; render();
  });
  $('clear').addEventListener('click', () => { S.replay = null; S.board = emptyBoard(); S.game = 0; $('series').value = ''; render(); });
  await setOpponent(S.index.defaultOpp);
}

init().catch(err => { document.body.insertAdjacentHTML('beforeend', `<pre>${esc(err.message)}</pre>`); });
