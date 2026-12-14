import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyBoard, burnedBefore, isLegal, remainingPool, offPoolCount, winRateAt, banPlan, stealList, dryGame, pct } from '../web/logic.js';

const pl = (name, champs) => ({ name, pool: champs.map(([c, n]) => ({ c, n })) });

test('picks burn for both teams in later games only', () => {
  const b = emptyBoard();
  b[0].opp[0] = 'Rumble'; b[0].us[2] = 'Ahri'; b[1].opp[1] = 'Vi';
  assert.deepEqual([...burnedBefore(b, 0).keys()], []);
  assert.deepEqual([...burnedBefore(b, 1).entries()], [['Rumble', 1], ['Ahri', 1]]);
  assert.equal(burnedBefore(b, 2).get('Vi'), 2);
});

test('a burned, banned or already picked champion is illegal', () => {
  const b = emptyBoard();
  b[0].us[0] = 'Rumble'; b[1].bans.push('Vi'); b[1].opp[0] = 'Ezreal';
  assert.equal(isLegal(b, 1, 'Rumble'), false);
  assert.equal(isLegal(b, 1, 'Vi'), false);
  assert.equal(isLegal(b, 1, 'Ezreal'), false);
  assert.equal(isLegal(b, 1, 'Azir'), true);
  assert.equal(isLegal(b, 0, 'Rumble'), false);
});

test('remaining pool drops burned and banned champions', () => {
  const p = pl('Top', [['Rumble', 8], ['Sion', 6], ['Jayce', 6]]);
  assert.deepEqual(remainingPool(p.pool, new Map([['Sion', 1]]), ['Jayce']).map(x => x.c), ['Rumble']);
});

test('off-pool counts picks outside the picking player pool', () => {
  const players = [pl('A', [['Rumble', 3]]), pl('B', [['Vi', 2]])];
  assert.equal(offPoolCount(['Rumble', 'Sejuani'], players), 1);
  assert.equal(offPoolCount([null, 'Vi'], players), 0);
});

test('win rate bucket caps at 3+', () => {
  const t = [{ off: 0, win: 211, n: 372 }, { off: 3, win: 260, n: 516 }];
  assert.equal(winRateAt(t, 5).pct, 50);
  assert.equal(winRateAt(t, 0).pct, 57);
  assert.equal(winRateAt(t, 1), null);
  assert.equal(pct(0, 0), '-');
});

test('ban plan targets the thinnest pool first and never repeats a champion', () => {
  const thin = pl('Thin', [['Azir', 3], ['Ahri', 2]]);
  const deep = pl('Deep', [['Vi', 9], ['Lee Sin', 5], ['Xin Zhao', 4], ['Nocturne', 4], ['Azir', 2]]);
  const plan = banPlan([thin, deep], new Map(), [], 3);
  assert.equal(plan[0].c, 'Azir');
  assert.equal(plan[0].player, 'Thin');
  assert.equal(plan[0].after, 1);
  assert.equal(new Set(plan.map(x => x.c)).size, plan.length);
});

test('steal list keeps only champions both teams still have', () => {
  const them = [pl('Gakgos', [['Rumble', 8], ['Sion', 6]])];
  const us = [pl('Thanatos', [['Rumble', 7], ['Gnar', 4]])];
  assert.deepEqual(stealList(them, us, new Map(), []).map(x => x.c), ['Rumble']);
  assert.deepEqual(stealList(them, us, new Map([['Rumble', 1]]), []), []);
});

test('dry game: a 4-champion pool with one ban per game runs dry before game 3', () => {
  assert.equal(dryGame(4, 1), 3);
  assert.equal(dryGame(12, 0), null);
});
