// node scripts/feedback-check.mjs，或设置 GAME_HTML 对离线包执行同一套检查。
// 记录真实游戏安排的播放/停止时刻，不合成声音，不依赖声卡、浏览器或振动硬件。
import assert from 'node:assert/strict';
import test from 'node:test';
import { game } from './test-dom.mjs';

function setup() {
  const started = [], vibrations = [];
  let motionChanged;
  const g = game(undefined, { configure(env) {
    env.navigator.vibrate = pattern => { vibrations.push(pattern); return true; };
    env.matchMedia = () => ({
      matches: false,
      addEventListener(type, fn) { if (type === 'change') motionChanged = fn; }
    });
    const param = { setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} };
    const node = { connect(next) { return next; } };
    const source = () => ({
      ...node, frequency: param,
      start() { started.push(this); },
      stop(at) { this.until = at; }
    });
    env.AudioContext = class {
      sampleRate = 48000;
      destination = {};
      get currentTime() { return env.performance.now() / 1000; }
      createGain() { return { ...node, gain: param }; }
      createBiquadFilter() { return { ...node, frequency: param, Q: {} }; }
      createOscillator() { return source(); }
      createBufferSource() { return source(); }
      createBuffer(channels, length) {
        const data = new Float32Array(channels * length);
        return { getChannelData: () => data };
      }
    };
  } });
  return { g, started, vibrations, reduce: matches => motionChanged({ matches }) };
}

function noEffects(g) {
  assert.equal(g.FX.ps.length + g.FX.rings.length, 0);
  assert.ok(!g.FX.run);
}

test('静音仍可振动，关闭振动仍可出声，两项偏好独立保存', () => {
  const { g, started, vibrations } = setup();
  g.$('btnSound2').onclick();
  g.start('casual', 1);
  g.tap(5);
  assert.equal(started.length, 0);
  assert.ok(vibrations.some(Boolean));
  g.$('btnHome').onclick();
  g.$('haptic').onclick();
  g.$('btnSound2').onclick();
  const before = started.length, pulses = vibrations.length;
  g.start('casual', 1);
  g.tap(5);
  assert.ok(started.length > before);
  assert.equal(vibrations.length, pulses);
  g.$('btnSound').onclick();
  assert.equal(g.SFX.voices.length, 0);
  const saved = JSON.parse(g.records.get('tuitui-mahjong-v2'));
  assert.equal(saved.muted, true);
  assert.equal(saved.noBuzz, true);
});

for (const action of ['切局', '隐藏']) {
  test(action + '会淡出旧声、停止振动并清空画布特效', () => {
    const { g, started, vibrations } = setup();
    g.start('casual', 1);
    g.tap(5); g.tick(100);
    const now = g.SFX.ctx.currentTime, old = started.filter(v => v.until > now);
    assert.ok(old.length && g.FX.ps.length && g.FX.run);
    if (action === '切局') g.start('challenge', 2);
    else g.hide(true);
    assert.ok(old.every(v => v.until <= now + .01));
    assert.equal(g.SFX.voices.length, 0);
    assert.equal(vibrations.at(-1), 0);
    noEffects(g);
    g.tick(1000);
    noEffects(g);
  });
}

test('挑战第 2 关保持同一吸附目标时只响、振一次', () => {
  const { g, started, vibrations } = setup();
  g.start('challenge', 2);
  g.down(4);
  const before = started.length;
  for (let n = 0; n < 30; n++) {
    g.tick(16);
    g.move(-g.G.cw + n % 3, 0);
  }
  assert.equal(started.length - before, 1);
  assert.equal(vibrations.filter(Boolean).length, 1);
  g.up(); g.tick(250);
  assert.equal(g.G.steps, 1);
});

test('运行中开启减少动效立即清场，继续计分，关闭后恢复粒子', () => {
  const { g, reduce } = setup();
  g.start('casual', 1);
  g.tap(5); g.tick(100);
  assert.ok(g.FX.ps.length && g.FX.rings.length);
  reduce(true);
  noEffects(g);
  g.tap(8); g.tick(400);
  noEffects(g);
  assert.equal(g.G.levelScore, 30);
  reduce(false);
  g.tap(24); g.tick(400);
  assert.ok(g.FX.ps.length);
});

test('设备没有音频和振动接口，或接口拒绝调用时仍然可以消牌', () => {
  const fail = () => { throw new Error('设备不允许'); };
  for (const configure of [() => {}, env => {
    env.navigator.vibrate = fail;
    env.AudioContext = class { constructor() { fail(); } };
  }]) {
    const g = game(undefined, { configure });
    g.start('casual', 1);
    g.tap(5); g.tick(300);
    assert.equal(g.G.levelScore, 10);
    assert.equal(g.SFX.voices.length, 0);
  }
});

test('连续按下并取消不能突破 14 声源，过期名额可复用', () => {
  const { g, started } = setup();
  g.start('casual', 1);
  for (let n = 0; n < 30; n++) { g.down(5); g.up(1, true); }
  assert.ok(started.length > 0 && started.length <= 14);
  const count = started.length;
  g.tick(300); g.down(5); g.up(1, true);
  assert.ok(started.length > count);
  assert.equal(g.G.steps, 0);
});

test('爽玩首关 3 手 6 连不超声源、粒子预算，结算 240 分三星', () => {
  const { g, started } = setup();
  g.start('casual', 1);
  let peak = 0;
  for (const i of [5, 8, 24]) {
    g.tap(i);
    // 前两手间隔 250 ms，最后一手持续采样至自动续消和礼花全部触发。
    const wait = i === 24 ? 3000 : 250;
    for (let t = 0; t < wait; t += 10) {
      g.tick(10);
      assert.ok(g.SFX.voices.length <= 14);
      peak = Math.max(peak, g.FX.ps.length);
    }
  }
  assert.ok(peak > 0 && peak <= 156);
  assert.ok(started.length > 14);
  const { steps, maxCombo, score, stars } = g.G.lastWin;
  assert.deepEqual([steps, maxCombo, score, stars], [3, 6, 240, 3]);
  g.tick(4000);
  noEffects(g);
});
