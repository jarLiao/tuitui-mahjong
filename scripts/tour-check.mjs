// 仅供离线回归。seal-paths 是逐关找到的正常通关路线，不随游戏打包。
// 爽玩每手是点击格号。挑战的 [起点, 对子, 方向?, 格数?] 省略方向表示直消。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { game } from './test-dom.mjs';

const paths = JSON.parse(readFileSync(new URL('./seal-paths.json', import.meta.url), 'utf8'));
const g = game(), { G } = g;
const seen = new Set();
function explore(b) {
  const state = b.c.join() + '/' + b.fz.join();
  if (seen.has(state)) return;
  seen.add(state);
  const moves = g.listMoves(b, false);
  if (g.tilesLeft(b)) assert.ok(moves.length, '首关存在死路 ' + state);
  for (const m of moves) explore(g.applyMove(b, m));
}
g.start('challenge', 1);
const first = G.b;
explore(first);
g.start('casual', 1);
assert.deepEqual(first, G.b);
console.log('山水首关穷举', seen.size, '种不同盘面，均可继续至清盘');

function act(move) {
  if (typeof move === 'number') {
    g.tap(move);
    if (G.demo?.confirmAt === move) g.tap(move);
  } else {
    const [a, b, d, k] = move;
    if (k) {
      const [dx, dy] = g.DIRS[d];
      g.down(a); g.tick(80);
      g.move(dx * G.cw * k, dy * G.ch * k); g.tick(20); g.up();
    } else g.tap(a);
    if (G.pending || G.sel >= 0) g.tap(b);
  }
  g.tick(3600); // 每手之间故意停顿，排除靠计时连消误拿印章。
}
for (const [mode, level, goal, moves] of paths) {
  const label = mode + ' ' + level;
  g.start(mode, level);
  assert.equal(G.seal, goal, label);
  const before = g.save[mode].seals;
  let peak = 0;
  for (const m of moves) {
    const left = g.tilesLeft(G.b);
    assert.equal(g.save[mode].seals, before, label);
    act(m);
    assert.ok(g.tilesLeft(G.b) < left && (!G.busy || !G.active), label + ' ' + m);
    peak = Math.max(peak, (left - g.tilesLeft(G.b)) / 2);
    if (mode === 'casual') assert.equal(G.peak, peak, label);
  }
  assert.equal(g.tilesLeft(G.b), 0, label);
  assert.equal(G.steps, moves.length, label + ' 路线夹杂洗牌或多余操作');
  const badge = mode === 'casual' ? '一手消' + peak + '对' : '一推开' + G.opened + '路';
  assert.equal(G.lastWin.seal, badge, label);
  g.renderSharePoster();
  assert.ok(g.drawn.includes(badge + ' · 印章达成'));
  assert.equal(G.used, 0, label);
  assert.equal(g.save[mode].seals, (1 << (level / 5)) - 1, label);
  assert.match(g.$('winText').textContent, /新获印章/);
  if (level === 60) assert.equal(G.next, 1);
  g.$('btnWinHome').onclick();
}
for (const mode of ['challenge','casual']) {
  const restored = game(JSON.parse(g.records.get('tuitui-mahjong-v2')));
  assert.equal(restored.save[mode].seals, 4095);
  restored.selectMode(mode);
  assert.match(restored.$('range').textContent, /12\/12/);
  restored.$('book').onclick();
  assert.equal(restored.save[mode].seals, undefined);
}
console.log('山水篇 24 条集印路线，全部通过真实游戏脚本的手势与结算回放');
