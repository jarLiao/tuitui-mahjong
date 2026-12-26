// node scripts/interaction-check.mjs
// 可选设置 GAME_HTML 指向项目构建的可信 HTML，直接在打包脚本上运行同一套测试。
// 运行时不写真实存档。脚本提取和环境隔离见 test-dom.mjs。
import assert from 'node:assert/strict';
import test from 'node:test';
import { game } from './test-dom.mjs';

function board(b) {
  return { c: [...b.c], fz: [...b.fz] };
}
function firstRemoval(g, before) {
  // 等到第一对被消掉，避开后续自动连消。
  for (let n = 0; n < 50 && g.tilesLeft(g.G.b) === before; n++) g.tick(10);
}
// 同一组手势在两篇中独立回放，山水篇同时覆盖无存档的首次启动。
function bothBooks(title, verify) {
  for (const classic of [false, true]) {
    const create = () => classic ? game({ classic }) : game();
    test((classic ? '经典篇 · ' : '山水篇 · ') + title, t => verify(create, classic, t));
  }
}
function opening(g) {
  return g.save.classic ? [13, 24, 6] : [5, 8, 24];
}
function firstLevel(g, hint = false) {
  g.$('btnPlay').onclick();
  if (hint) g.$('tHint').onclick();
  for (const i of opening(g)) { g.tap(i); g.tick(1250); }
  assert.equal(g.tilesLeft(g.G.b), 0);
}

bothBooks('爽玩首关全部 6 对连消即可三星', (create) => {
  const g = create();
  firstLevel(g);
  g.tick(1000);
  assert.equal(g.G.maxCombo, 6);
  assert.equal(g.G.lastWin.stars, 3);
  assert.equal(g.save.casual.stars[1], 3);
});

bothBooks('爽玩首关中断连消后四连得二星，下一目标为六连', (create) => {
  const g = create();
  g.$('btnPlay').onclick();
  const [a, b, c] = opening(g);
  g.tap(a); g.tick(500); g.tap(b); g.tick(4000); g.tap(c); g.tick(2000);
  assert.equal(g.G.maxCombo, 4);
  assert.equal(g.G.lastWin.stars, 2);
  assert.match(g.$('winText').textContent, /×6/);
});

bothBooks('使用过提示的爽玩战绩图不写零道具', (create) => {
  const g = create();
  firstLevel(g, true);
  g.tick(1000);
  g.renderSharePoster();
  assert.ok(g.drawn.includes('推推麻将'));
  assert.doesNotMatch(g.drawn.join(' '), /零道具/);
});

bothBooks('清盘后结算动画尚未结束就进入每日，旧回调不能给新局发奖或覆盖旧纪录', (create) => {
  const g = create();
  firstLevel(g);
  g.$('btnHome').onclick(); g.tick(100); g.$('btnDaily').onclick(); g.tick(20);
  assert.equal(g.G.mode, 'daily');
  const initial = board(g.G.b);
  g.tick(1500);
  assert.deepEqual(board(g.G.b), initial);
  assert.equal(g.G.steps, 0);
  assert.equal(g.G.active, true);
  assert.equal(g.$('win').hidden, true);
  assert.equal(g.save.casual.unlocked, 2);
  assert.equal(g.save.daily.totalDays, 0);
  assert.deepEqual(JSON.parse(g.records.get('tuitui-mahjong-v2')).daily.records, {});
});

bothBooks('自动推的 185ms 回调不能删除重新开局后的牌', (create) => {
  const g = create();
  g.$('btnPlay').onclick();
  const initial = board(g.G.b);
  const [a, b] = opening(g);
  g.tap(a); g.tick(500); g.tap(b); g.tick(40);
  g.$('btnHome').onclick(); g.tick(90); g.$('btnPlay').onclick(); g.tick(1000);
  assert.deepEqual(board(g.G.b), initial);
  assert.equal(g.G.steps, 0);
  assert.equal(g.G.levelScore, 0);
});

bothBooks('挑战手推的 145ms 回调不能修改切换后的新局', (create) => {
  const g = create();
  g.start('challenge', 2);
  const initial = board(g.G.b);
  g.down(4); g.tick(60); g.move(-g.G.cw, 0); g.up();
  assert.equal(g.G.busy, true);
  g.tick(45); g.$('btnHome').onclick(); g.tick(30); g.start('challenge', 2);
  g.tick(1000);
  assert.deepEqual(board(g.G.b), initial);
  assert.equal(g.G.steps, 0);
});

bothBooks('100 次交叉切局，旧局的手势、自动推、连消和结算互不干扰', (create) => {
  // 每个时间窗取样 20 次，包括回调触发时刻和前后 1ms。
  const windows = { 拖动中: 500, 手动推: 145, 自动推: 185, 连消中: 265, 结算前: 560 };
  for (const [scene, duration] of Object.entries(windows)) {
    for (let i = 0; i < 20; i++) {
      const g = create(), manual = scene === '拖动中' || scene === '手动推';
      if (manual) {
        g.start('challenge', 2);
        g.down(4); g.tick(60); g.move(-g.G.cw, 0);
        if (scene === '手动推') g.up();
      } else {
        g.start('casual', 1);
        const [a, b, c] = opening(g);
        g.tap(a); g.tick(400); g.tap(b);
        if (scene !== '自动推') {
          g.tick(400); g.tap(c);
          g.tick(185); // 自动推完成，进入连消。
          assert.ok(g.G.casT);
          if (scene === '结算前') {
            g.tick(3 * 265);
            assert.equal(g.tilesLeft(g.G.b), 0);
          }
        }
      }
      const delay = i < 17 ? Math.round(duration * i / 17) : duration + i - 18;
      const context = scene + ' 离局延迟 ' + delay + 'ms';
      g.tick(delay);
      if (scene !== '拖动中' && delay < duration) assert.equal(g.G.busy, true, context);
      g.$(g.$('win').hidden ? 'btnHome' : 'btnWinHome').onclick();
      g.tick([0, 25, 650, 0][i % 4]); // 交替覆盖回调原定于首页期间或新局内触发。
      g.start(manual ? 'casual' : 'challenge', 1 + i % 4);
      const initial = board(g.G.b), ids = [...g.G.ids], saved = JSON.stringify(g.save);
      if (scene === '拖动中') g.up();
      g.tick(1500);
      assert.deepEqual(board(g.G.b), initial, context);
      assert.deepEqual([...g.G.ids], ids, context);
      assert.deepEqual([g.G.steps, g.G.hist.length, g.G.levelScore], [0, 0, 0], context);
      assert.ok(g.G.active && !g.G.busy && !g.G.lastWin && g.$('win').hidden, context);
      assert.equal(JSON.stringify(g.save), saved, context);
    }
  }
});

test('挑战第 2 关连续 60 次同向移动，落点不变时两层引导各写入一次', t => {
  const g = game();
  g.start('challenge', 2);
  const { gBack, gFront, cw } = g.G;
  g.down(4);
  const initial = [gBack.htmlWrites, gFront.htmlWrites];
  const writes = () => [gBack.htmlWrites - initial[0], gFront.htmlWrites - initial[1]];
  for (let n = 0; n < 60; n++) {
    g.tick(16);
    g.move(-(8 + (cw - 8) * n / 59), 0);
  }
  t.diagnostic('60 次 pointermove，背景层与前景层 innerHTML 写入次数 ' + writes().join(' / '));
  assert.deepEqual(writes(), [1, 1]);
  assert.match(gBack.innerHTML, /g-ghost/);
  assert.match(gFront.innerHTML, /g-line/);
  // 换向后仍须刷新有效的引导，不能通过停画来满足写入次数。
  const previous = gFront.innerHTML;
  g.move(0, g.G.ch);
  assert.deepEqual(writes(), [2, 2]);
  assert.notEqual(gFront.innerHTML, previous);
  g.up(1, true);
  assert.equal(g.G.steps, 0);
});

test('存档子字段损坏时能进首页并保留有效进度', () => {
  const g = game({ mode: 'casual', casual: { unlocked: 3, stars: { 1: 2 } }, daily: { records: null } });
  assert.equal(g.save.casual.unlocked, 3);
  assert.equal(g.save.casual.stars[1], 2);
  assert.deepEqual(g.save.daily.records, {});
  g.$('btnPlay').onclick();
  assert.equal(g.G.level, 3);
});

test('旧版扁平存档的解锁、星级和纪录迁移到挑战并可回存', () => {
  const old = { unlocked: 4, stars: { 1: 3 }, records: { 1: { ms: 24080 } } };
  const g = game(old);
  g.$('btnPlay').onclick();
  assert.deepEqual([g.G.mode, g.G.level], ['challenge', 4]);
  g.$('btnSound').onclick();
  const saved = JSON.parse(g.records.get('tuitui-mahjong-v2'));
  assert.deepEqual(saved.challenge, old);
  assert.equal(saved.casual.unlocked, 1);
});

test('挑战前三次提示免费，之后每次加时 20 秒', () => {
  const g = game();
  g.start('challenge', 2);
  for (let n = 1; n <= 5; n++) {
    g.$('tHint').onclick();
    assert.equal(g.G.tools.hint, Math.max(0, 3 - n));
    assert.equal(g.timeMs(), Math.max(0, n - 3) * 20000);
  }
});

test('切到后台暂停计时并取消拖动，回来后松手不出牌', () => {
  const g = game();
  g.start('challenge', 2);
  const initial = board(g.G.b);
  g.down(4); g.tick(100); g.move(-g.G.cw, 0);
  g.hide(true); g.tick(5000);
  assert.equal(g.timeMs(), 100);
  g.hide(false); g.up(); g.tick(500);
  assert.equal(g.timeMs(), 600);
  assert.deepEqual(board(g.G.b), initial);
  assert.equal(g.G.steps, 0);
});

bothBooks('第二指不能接管第一指的点消，取消手势也不出牌', (create, classic) => {
  const g = create();
  g.start('casual', 1);
  const initial = board(g.G.b);
  const [a, b, c] = opening(g);
  g.down(a); g.down(c, 2); g.up(2); g.tick(300);
  assert.deepEqual(board(g.G.b), initial);
  g.up(); g.tick(300);
  assert.equal(g.tilesLeft(g.G.b), 10);
  g.down(b); g.move((classic ? -1 : 1) * g.G.cw, 0); g.up(1, true); g.tick(500);
  assert.equal(g.G.steps, 1);
  assert.equal(g.tilesLeft(g.G.b), 10);
});

bothBooks('爽玩 60 个开局的提示与点击后第一步一致', (create) => {
  const failures = [];
  for (let l = 1; l <= 60; l++) {
    const g = create();
    g.start('casual', l);
    g.$('tHint').onclick();
    const m = g.G.demo;
    assert.ok(m, '没有显示提示，关卡 ' + l);
    const before = g.tilesLeft(g.G.b), expected = board(g.applyMove(g.G.b, m));
    const id = g.G.ids[m.a];
    g.tap(m.a);
    // 第 59 关直消与图示推牌终盘相同，额外确认推牌动画开始时的落点。
    const moved = !m.t || g.G.ids[m.a + g.stepOf(g.G.b, m.d) * m.k] === id;
    firstRemoval(g, before);
    if (!moved || JSON.stringify(expected) !== JSON.stringify(board(g.G.b))) failures.push(l);
  }
  assert.deepEqual(failures, []);
});

bothBooks('自动推不能把推后落点的原牌当作配对牌，点九万不应静默消掉七条', (create, classic, t) => {
  const failures = [];
  let checked = 0;
  for (let l = 1; l <= 60; l++) {
    const g = create();
    g.start('casual', l);
    const b = g.G.b;
    // 枚举推后配对位置在推前被另一种牌占用、且原牌没有直消对象的所有候选。
    // 原版 60 关有 119 个这样的点击位置，覆盖全部 91 个实际错消。
    const positions = new Set(g.listMoves(b, false)
      .filter(m => m.t && b.c[m.b] >= 0 && b.c[m.a] !== b.c[m.b] && !g.partners(b, m.b).length)
      .map(m => m.b));
    for (const i of positions) {
      const trial = create();
      trial.start('casual', l);
      const id = trial.G.ids[i], before = trial.tilesLeft(trial.G.b);
      trial.tap(i); firstRemoval(trial, before);
      if (trial.tilesLeft(trial.G.b) < before && trial.G.ids.includes(id)) failures.push([l, i]);
      checked++;
    }
  }
  t.diagnostic('逐一检查 ' + checked + ' 个有位置冲突的点击');
  assert.ok(checked >= (classic ? 91 : 1));
  assert.equal(failures.length, 0, '错消 ' + failures.length + ' 处，前 5 例 [关,下标] ' + JSON.stringify(failures.slice(0, 5)));
});

bothBooks('爽玩第 3 关点九万先预览，第二次点击才执行整排推动', (create) => {
  const g = create();
  g.start('casual', 3);
  const initial = board(g.G.b);
  g.tap(2); g.tick(300);
  assert.deepEqual(board(g.G.b), initial);
  assert.equal(g.G.demo?.confirmAt, 2);
  assert.equal(g.G.steps, 0);
  const expected = board(g.applyMove(g.G.b, g.G.demo));
  g.tap(2); firstRemoval(g, g.G.total);
  assert.deepEqual(board(g.G.b), expected);
  assert.equal(g.G.steps, 1);
});

function play(g, m, settle = true) {
  const { G } = g;
  const before = g.tilesLeft(G.b), expected = board(g.applyMove(G.b, m));
  if (!m.t) g.tap(m.a);
  else {
    const [dx, dy] = g.DIRS[m.d];
    g.down(m.a); g.tick(80);
    g.move(dx * G.cw * m.k, dy * G.ch * m.k); g.tick(20); g.up();
  }
  if (G.pending || G.sel >= 0) g.tap(m.b);
  if (m.t && g.G.busy) g.tick(145);
  assert.deepEqual(board(G.b), expected, '手势未执行合法动作 ' + JSON.stringify(m));
  assert.equal(g.tilesLeft(G.b), before - 2);
  if (settle) g.tick(400);
}

bothBooks('挑战第 3 关无路弹窗 540ms 前离局或弹出后重开都不污染新盘', (create) => {
  // 固定的合法手推路线，最后剩下互相阻挡的两对牌。
  const path = [[1,2,1,6],[14,0,1,9],[12,3,2,2],[19,0,1,8],[23,1,2,27],[20,0,3,17],
    [37,0,1,36],[41,3,1,47],[39,1,3,30],[11,1,4,13],[31,2,1,40],[44,0,2,34],
    [32,0,3,29],[19,3,2,6],[18,0,1,23],[16,0,1,47]];
  for (const delay of [539, 540, 541]) {
    const g = create();
    g.start('challenge', 3);
    const initial = board(g.G.b);
    for (const [a, d, k, b] of path) play(g, { t: 1, a, d, k, b }, false);
    assert.equal(g.listMoves(g.G.b, false).length, 0);
    g.tick(delay);
    assert.equal(g.$('stuck').hidden, delay < 540);
    if (delay < 540) { g.$('btnHome').onclick(); g.start('challenge', 3); }
    else g.$('sRestart').onclick();
    g.tick(1000);
    assert.equal(g.$('stuck').hidden, true);
    assert.deepEqual(board(g.G.b), initial);
  }
});

test('每日同题完整回放，闰日和跨年连签，同日再玩不重复打卡', () => {
  const g = game();
  for (const [date, streak] of [['2024-02-28',1], ['2024-02-29',2], ['2024-03-01',3],
    ['2026-12-31',1], ['2027-01-01',2], ['2027-01-01',2]]) {
    g.start('daily', date);
    for (const m of g.G.ops) play(g, m);
    assert.equal(g.G.lastWin.date, date);
    assert.equal(g.save.daily.streak, streak);
    g.tick(1000); g.$('btnWinHome').onclick();
  }
  assert.equal(g.save.daily.totalDays, 5);
  assert.equal(g.save.daily.records['2027-01-01'].clears, 2);
});

function openGate(g) {
  g.start('challenge', 2); g.tick(1200);
  const m = { t: 1, a: 4, d: 1, k: 1, b: 9 };
  assert.equal(g.G.b.c[m.a], 11);
  play(g, m);
  const solution = g.solve(g.G.b, 3500);
  assert.equal(solution.ok, true);
  return solution.path;
}

test('离线试玩开局直达挑战第 2 关，存档与正式版隔离', () => {
  const original = { mode: 'casual', casual: { unlocked: 52, stars: {} } };
  const g = game(original, { trial: true });
  assert.equal(g.G.mode, 'challenge');
  assert.equal(g.G.level, 2);
  assert.equal(g.$('home').hidden, true);
  g.$('btnSound').onclick();
  assert.deepEqual(JSON.parse(g.records.get('tuitui-mahjong-v2')), original);
  assert.equal(JSON.parse(g.records.get('tuitui-mahjong-trial-2')).muted, true);
});

bothBooks('挑战第 2 关左推打开四路，撤回恢复教学，也可以自由点消开局', (create) => {
  const g = create();
  g.start('challenge', 2);
  const initial = board(g.G.b);
  assert.equal(g.G.teaching, true);
  assert.equal(g.G.tools.hint, 3);
  play(g, { t: 1, a: 4, d: 1, k: 1, b: 9 });
  assert.equal(g.G.opened, 4);
  assert.equal(g.tilesLeft(g.G.b), 22);
  assert.equal(g.G.teaching, false);
  g.$('tUndo').onclick(); g.tick(500);
  assert.deepEqual(board(g.G.b), initial);
  assert.equal(g.G.opened, 0);
  assert.equal(g.G.teaching, true);
  play(g, { t: 0, a: 32, b: 33 });
  assert.equal(g.G.steps, 1);
  assert.equal(g.G.tools.hint, 3);
  assert.equal(g.G.teaching, false);
});

bothBooks('推三条时预览四路，拉回起点不出牌，再次推到位的实际结果与预览一致', (create) => {
  const g = create();
  g.start('challenge', 2);
  const original = board(g.G.b);
  g.down(4); g.move(-g.G.cw, 0);
  assert.match(g.$('tip').textContent, /开 4 路/);
  g.move(0, 0); g.up(); g.tick(500);
  assert.deepEqual(board(g.G.b), original);
  assert.equal(g.G.steps, 0);
  assert.equal(g.G.teaching, true);
  g.down(4); g.move(-g.G.cw, 0); g.up(); g.tick(145);
  assert.equal(g.G.opened, 4);
  assert.equal(g.G.steps, 1);
});

bothBooks('挑战第 2 关初始提示左推三条，按提示走后可手动清盘', (create) => {
  const g = create();
  g.start('challenge', 2); g.tick(1200); g.$('tHint').onclick();
  const m = g.G.demo;
  assert.deepEqual([m.t, m.a, m.d, m.k, m.b], [1, 4, 1, 1, 9]);
  play(g, m);
  for (const step of g.solve(g.G.b, 3500).path) play(g, step);
  g.tick(1200);
  assert.equal(g.tilesLeft(g.G.b), 0);
  assert.equal(g.save.challenge.unlocked, 3);
});

bothBooks('挑战第 2 关保留旧解，左推发财起手也能手动清盘', (create) => {
  const g = create();
  g.start('challenge', 2);
  const { ops } = g.generateSeed(2, 4, 'challenge', true), m = ops[0];
  assert.deepEqual([m.t, m.a, m.d, m.k, m.b], [1, 32, 1, 1, 33]);
  for (const step of ops) play(g, step);
  g.tick(1000);
  assert.equal(g.tilesLeft(g.G.b), 0);
  assert.equal(g.save.challenge.unlocked, 3);
});

bothBooks('挑战第 2 关三格残局，停手不误吸，同距离快速甩动能吸附', (create) => {
  const g = create(), path = openGate(g);
  const last = path.pop();
  for (const step of path) play(g, step);
  assert.equal(last.k, 3);
  const before = board(g.G.b);
  const [dx, dy] = g.DIRS[last.d];
  function flick(hold) {
    g.down(last.a); g.tick(30); g.move(dx * g.G.cw * .6, dy * g.G.ch * .6);
    g.tick(hold); g.up(); g.tick(500);
  }
  flick(280); assert.deepEqual(board(g.G.b), before);
  flick(0); assert.equal(g.tilesLeft(g.G.b), 0);
});

bothBooks('挑战洗牌能解，撤回后牌面、石化标记、牌 ID 和得分一致', (create) => {
  const g = create();
  g.start('challenge', 4);
  const before = board(g.G.b), ids = [...g.G.ids];
  g.$('tShuffle').onclick(); g.tick(800);
  assert.equal(g.G.tools.shuffle, 1);
  assert.equal(g.solve(g.G.b, 20000, 6).ok, true);
  g.$('tUndo').onclick(); g.tick(800);
  assert.equal(g.G.tools.undo, 4);
  assert.deepEqual(board(g.G.b), before);
  assert.deepEqual([...g.G.ids], ids);
  assert.equal(g.G.levelScore, 0);
});

test('全关试玩首页三页均可选关，初始进度和正式版存档保持独立', () => {
  const original = { mode: 'challenge', challenge: { unlocked: 35 } };
  for (const mode of ['casual', 'challenge']) for (const classic of [false, true]) {
    const g = game(original, { full: true });
    assert.equal(g.$('home').hidden, false);
    if (classic) g.$('book').onclick();
    assert.equal(g.save.classic, classic);
    g.selectMode(mode);
    const numbers = [];
    for (let page = 0; page < 3; page++) {
      if (page) g.$('pNext').onclick();
      const buttons = g.$('levels').children;
      assert.equal(buttons.length, 20);
      for (const button of buttons) {
        assert.ok(!button.disabled && typeof button.onclick === 'function');
        numbers.push(Number(button.getAttribute('aria-label').match(/\d+/)[0]));
      }
    }
    assert.deepEqual(numbers, Array.from({ length: 60 }, (_, i) => i + 1));
    g.$('levels').children[19].onclick();
    assert.deepEqual([g.G.mode, g.G.level], [mode, 60]);
    const saved = JSON.parse(g.records.get('tuitui-mahjong-jade'));
    assert.deepEqual([saved.challenge.unlocked, saved.casual.unlocked], [1, 1]);
    assert.deepEqual(JSON.parse(g.records.get('tuitui-mahjong-v2')), original);
  }
});

bothBooks('120 个闯关初局及每日同题同步剩余对数、进度和目标，仅挑战 2 引导开四路', (create) => {
  const g = create();
  for (const mode of ['casual', 'challenge', 'daily']) {
    const levels = mode === 'daily' ? ['2026-12-26'] : Array.from({ length: 60 }, (_, i) => i + 1);
    for (const level of levels) {
      g.start(mode, level);
      const featured = mode === 'challenge' && level === 2, tag = mode + ' ' + level;
      assert.equal(Number(g.$('pairs').textContent), g.tilesLeft(g.G.b) / 2, tag);
      assert.equal(g.$('clock').hidden, mode === 'casual', tag);
      assert.equal(g.$('prog').style.transform, 'scaleX(0)', tag);
      assert.equal(Boolean(g.G.teaching), featured, tag);
      const goal = g.$('feat').textContent;
      if (featured) assert.equal(goal, '一推开四路');
      else { assert.match(goal, /星|★/, tag); assert.doesNotMatch(goal, /四路/, tag); }
    }
  }
});

bothBooks('三种模式均能预览，稳定拖动不反复画线，拉回起点后不出牌', (create) => {
  for (const [mode, level] of [['casual', 3], ['challenge', 3], ['daily', '2026-12-26']]) {
    const g = create();
    g.start(mode, level);
    const { G } = g, before = board(G.b);
    const m = g.listMoves(G.b, false).find(m => m.t && m.k === 1);
    const [dx, dy] = g.DIRS[m.d], writes = () => G.gBack.htmlWrites + G.gFront.htmlWrites;
    g.down(m.a); g.move(dx * G.cw, dy * G.ch);
    assert.match(g.$('tip').textContent, /松手/);
    assert.match(G.gFront.innerHTML, /g-line/);
    const first = writes();
    for (let n = 1; n <= 20; n++) g.move(dx * (G.cw + n), dy * (G.ch + n));
    assert.equal(writes(), first);
    g.move(0, 0); g.up(); g.tick(400);
    assert.deepEqual(board(G.b), before);
    assert.equal(G.gBack.innerHTML + G.gFront.innerHTML, '');
    assert.equal(G.steps, 0);
  }
});

bothBooks('爽玩第 3 关区分推开的路数和实际连消，离局清除提示', (create) => {
  for (const [a, d, k, b, routes] of [[6, 2, 1, 16, 3], [17, 1, 2, 3, 2]]) {
    const g = create();
    g.start('casual', 3);
    play(g, { t: 1, a, d, k, b }, false);
    const label = '一推开 ' + routes + ' 路';
    assert.equal(Number(g.$('pairs').textContent), g.G.total / 2 - 1);
    assert.equal(g.$('combo').textContent, label);
    for (let n = 2; n <= routes + 1; n++) {
      g.tick(265);
      assert.equal((g.G.total - g.tilesLeft(g.G.b)) / 2, n);
      assert.equal(Number(g.$('pairs').textContent), g.G.total / 2 - n);
      assert.equal(g.$('combo').textContent, label + ' · ' + n + ' 连消');
    }
    g.$('btnHome').onclick(); g.start('challenge', 3); g.tick(1200);
    assert.equal(g.$('combo').textContent, '');
    assert.equal(g.G.combo, 0);
    assert.equal(g.$('feat').classList.contains('achieved'), false);
  }
});

test('点消新开的两路不记成推牌', () => {
  // 这两个固定的点消样本取自经典篇。
  for (const [mode, level, index] of [['casual', 40, 19], ['challenge', 16, 12]]) {
    const g = game({ classic: true });
    g.start(mode, level); g.tap(index);
    assert.equal(g.$('combo').textContent, '新开 2 路');
  }
});

test('每日选题可取消、切关与跨日失效，同日重进不沿用残局', t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 26, 12).getTime() });
  const g = game(), daily = () => g.$('btnDaily').onclick();
  daily();
  assert.equal(g.$('dailyBtnTxt').textContent, '取消');
  daily(); g.tick(500);
  assert.ok(!g.G.draw && !g.G.active && !g.$('home').hidden);
  daily(); g.$('btnPlay').onclick(); g.tick(500);
  assert.equal(g.G.mode, 'casual');
  assert.equal(g.G.level, 1);
  g.$('btnHome').onclick(); daily();
  t.mock.timers.setTime(new Date(2026, 11, 27, 12).getTime());
  g.tick(500);
  assert.ok(!g.G.draw && !g.G.active && !g.$('home').hidden);
  daily(); g.tick(20);
  assert.equal(g.G.dailyDate, '2026-12-27');
  const fresh = game();
  fresh.start('daily', '2026-12-27');
  assert.deepEqual(board(g.G.b), board(fresh.G.b));
  const previous = g.G.b;
  play(g, g.G.ops[0]);
  g.$('btnHome').onclick(); daily();
  assert.ok(g.G.active && !g.G.draw);
  assert.equal(g.G.steps, 0);
  assert.notEqual(g.G.b, previous);
  assert.deepEqual(board(g.G.b), board(fresh.G.b));
  assert.deepEqual(g.G.ops, fresh.G.ops);
  assert.equal(g.save.daily.totalDays, 0);
});

test('旧网站超过 60 关的记录在切篇、重载后可继续，选关星数只算前 60 关', () => {
  const old = { mode:'challenge', casual:{unlocked:62,stars:{61:2}},
    challenge:{unlocked:63,stars:{60:3,61:3,62:1},records:{61:{ms:9800,score:2600}}} };
  const g = game(old);
  assert.equal(g.G.suggested,63);
  assert.equal(g.$('range').textContent,'★ 3/180');
  assert.doesNotMatch(g.$('levels').dataset.last,/undefined/);
  g.$('book').onclick();
  const resumed = game(JSON.parse(g.records.get('tuitui-mahjong-v2')));
  assert.equal(resumed.G.suggested,1);
  resumed.$('book').onclick();
  assert.deepEqual(resumed.save.challenge,old.challenge);
  assert.deepEqual(resumed.save.casual,old.casual);
  resumed.$('btnPlay').onclick();
  assert.equal(resumed.G.level,63);
  assert.equal(resumed.$('chapter').textContent,'经典续关');
  resumed.$('btnHome').onclick();
  resumed.selectMode('casual');
  resumed.$('btnPlay').onclick();
  assert.equal(resumed.G.level,62);
});

test('经典挑战从第 60 关连续清盘，下一关与首页继续都能进入续关', () => {
  const g = game({mode:'challenge',challenge:{unlocked:60}});
  g.$('btnPlay').onclick();
  for (const level of [60,61]) {
    assert.equal(g.G.level,level);
    for (const m of g.G.ops) play(g,m);
    g.tick(1000);
    assert.equal(g.save.challenge.unlocked,level+1);
    assert.equal(g.$('btnNext').textContent,'下一关');
    g.$('btnNext').onclick();
  }
  assert.equal(g.G.level,62);
  g.$('btnHome').onclick();
  assert.equal(g.G.suggested,62);
});

test('老档留在经典篇，切换闯关后各自回存，确认重置才清空两篇', () => {
  const old = { muted: true, theme: 'walnut', casual: { unlocked: 8, stars: { 1: 2 } },
    challenge: { unlocked: 2, records: { 1: { ms: 4321 } } } };
  const g = game(old);
  assert.equal(g.save.classic, true);
  g.$('book').onclick();
  assert.equal(g.save.classic, false);
  firstLevel(g); g.tick(1000); g.$('btnWinHome').onclick();
  const read = app => JSON.parse(app.records.get('tuitui-mahjong-v2'));
  const resumed = game(read(g));
  assert.equal(resumed.save.classic, false);
  assert.equal(resumed.save.casual.stars[1], 3);
  resumed.$('book').onclick();
  assert.deepEqual(resumed.save.casual, old.casual);
  assert.deepEqual(resumed.save.challenge.records, old.challenge.records);
  const saved = read(resumed);
  resumed.$('btnReset').onclick(); resumed.$('cNo').onclick();
  assert.deepEqual(read(resumed), saved);
  resumed.$('btnReset').onclick(); resumed.$('cYes').onclick();
  const reset = read(resumed);
  for (const part of [reset, reset.other]) {
    assert.deepEqual(part.casual, { unlocked: 1, stars: {} });
    assert.deepEqual(part.challenge, { unlocked: 1, stars: {}, records: {} });
  }
  assert.equal(reset.muted, true);
  assert.equal(reset.theme, 'walnut');
});

test('经典 31 关难盘分片提示，撤回、切局和进后台均不扣道具，搜索触顶不误报无解', () => {
  const g = game({classic:true});
  const setup = () => {
    g.start('challenge', 31);
    for (const [a,b,d] of [[85,75,1],[2,3,1],[4,15,2],[78,68,3],[64,56,0],[20,12,3],[6,16,0],[34,43,3]]) {
      play(g,{t:1,a,b,d,k:1});
    }
    g.$('tHint').onclick();
    assert.equal(g.G.tools.hint,3);
    assert.equal(g.G.demo,null);
  };
  setup(); g.$('tUndo').onclick(); g.tick(400);
  assert.equal(g.G.tools.hint,3);
  assert.equal(g.G.demo,null);
  setup(); g.hide(true); g.tick(400); g.hide(false);
  assert.equal(g.G.tools.hint,3);
  setup(); g.$('btnHome').onclick(); g.start('challenge', 10); g.tick(400);
  assert.equal(g.G.tools.hint,3);
  assert.equal(g.G.demo,null);
  setup(); g.tick(400);
  assert.equal(g.G.tools.hint,2);
  assert.ok(g.G.demo);
});

test('山水篇收印条件撤回后取消，退局不入册', () => {
  const g = game();
  g.start('casual',5);
  g.tap(52);g.tick(2000);
  assert.equal(g.G.peak,4);
  assert.equal(g.$('feat').classList.contains('achieved'),true);
  g.$('tUndo').onclick();g.tick(600);
  assert.equal(g.G.peak,0);
  assert.equal(g.$('feat').classList.contains('achieved'),false);
  g.tap(52);g.tick(2000);
  g.$('btnHome').onclick();
  assert.match(g.$('range').textContent,/印 0\/12/);
});

test('山水篇通关后优先回到漏关，再补印、补星，全部收齐可继续重玩', () => {
  const stars=Object.fromEntries(Array.from({length:60},(_,i)=>[i+1,3]));
  stars[6]=1;
  for(const [miss,seals,goal] of [[23,0,23],[0,1,10],[0,4095,6],[0,4095,60]]) {
    if(goal===60)stars[6]=3;
    const g=game({classic:false,casual:{unlocked:60,stars:miss?{...stars,[miss]:0}:stars,seals}});
    g.$('btnPlay').onclick();
    assert.equal(g.G.level,goal);
  }
});
