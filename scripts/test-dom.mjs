// 只替换测试所需的浏览器接口。游戏脚本原样执行，时间由测试推进，不测真实绘制或音频。
import { readFileSync } from 'node:fs';
import { GAME } from './engine.mjs';

const html = readFileSync(process.env.GAME_HTML || GAME, 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
if (!script) throw new Error('找不到内嵌游戏脚本，请检查 GAME_HTML 路径');
const run = new Function('env', [
  'const {document,window,navigator,localStorage,performance,matchMedia,Math,',
  '  setTimeout,clearTimeout,setInterval,clearInterval,requestAnimationFrame,cancelAnimationFrame,',
  '  addEventListener,innerWidth,innerHeight,devicePixelRatio}=env;',
  'Math.random = rngOf(729);', // 仅覆盖测试环境的 Math，固定洗牌与粒子随机数。
  script,
  'return { G, FX, SFX, get save(){return SAVE}, $, startGame, closeOverlay, tilesLeft, stepOf, applyMove,',
  '         listMoves, partners, solve, generateSeed, generate, generateDaily, cp, timeMs, cellCenter, renderSharePoster, DIRS };'
].join('\n'));

function clock() {
  const jobs = new Map();
  let now = 10000, serial = 0;
  function schedule(fn, delay = 0, interval = 0) {
    const id = ++serial;
    jobs.set(id, { at: now + delay, fn, interval });
    return id;
  }
  function tick(ms) {
    const until = now + ms;
    for (let calls = 0; ; calls++) {
      if (calls > 10000) throw new Error('测试时钟可能有循环定时器');
      let next;
      for (const [id, job] of jobs) {
        if (job.at <= until && (!next || job.at < next.at)) next = { id, ...job };
      }
      if (!next) break;
      now = next.at;
      if (next.interval) jobs.get(next.id).at += next.interval;
      else jobs.delete(next.id);
      next.fn();
    }
    now = until;
  }
  return {
    tick, performance: { now: () => now },
    setTimeout: (fn, ms) => schedule(fn, ms), clearTimeout: id => jobs.delete(id),
    setInterval: (fn, ms) => schedule(fn, ms, ms), clearInterval: id => jobs.delete(id),
    requestAnimationFrame: fn => schedule(() => fn(now), 16),
    cancelAnimationFrame: id => jobs.delete(id)
  };
}

const noop = () => {};
export function game(save, { trial = false, full = false, configure } = {}) {
  const time = clock(), ids = new Map(), drawn = [];
  const context = new Proxy({
    fillText: text => drawn.push(text),
    createRadialGradient: () => ({ addColorStop: noop }),
    createLinearGradient: () => ({ addColorStop: noop })
  }, { get: (obj, key) => obj[key] ?? noop });
  function element() {
    const attrs = new Map(), classes = new Set(), listeners = new Map(), animations = new Set();
    return {
      dataset: {}, children: [], style: { setProperty: noop, removeProperty: noop },
      classList: {
        add: (...names) => names.forEach(n => classes.add(n)),
        remove: (...names) => names.forEach(n => classes.delete(n)),
        contains: n => classes.has(n),
        toggle(n, on = !classes.has(n)) { if (on) classes.add(n); else classes.delete(n); return on; }
      },
      set className(value) { classes.clear(); this.classList.add(...value.split(/\s+/)); },
      get className() { return [...classes].join(' '); },
      htmlWrites: 0,
      set innerHTML(value) { this.htmlWrites++; this.children = []; this.markup = value; },
      get innerHTML() { return this.markup || ''; },
      insertAdjacentHTML(position, value) {
        if (position !== 'beforeend') throw new Error('测试尚不支持 ' + position);
        this.markup = this.innerHTML + value;
      },
      setAttribute: (k, v) => attrs.set(k, v), hasAttribute: k => attrs.has(k),
      getAttribute: k => attrs.get(k), removeAttribute: k => attrs.delete(k),
      appendChild(child) {
        if (child.fragment) {
          for (const item of child.children) this.appendChild(item);
          child.children = [];
          return child;
        }
        this.children.push(child); child.parentNode = this; return child; },
      remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(c => c !== this); },
      closest(sel) { return this.classList.contains(sel.slice(1)) ? this : null; },
      querySelectorAll(sel) { return this.children.filter(c => c.closest(sel)); },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      addEventListener(name, fn) { listeners.set(name, fn); },
      emit(name, event) { listeners.get(name)(event); },
      setPointerCapture: noop, releasePointerCapture: noop,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 680, bottom: 680 }),
      getContext: () => context, toDataURL: () => 'data:image/png;base64,',
      getAnimations: () => [...animations],
      animate(_, options) {
        let timer;
        const anim = { cancel() { animations.delete(anim); time.clearTimeout(timer); } };
        animations.add(anim);
        const duration = typeof options === 'number' ? options : options.duration;
        if (options.iterations !== Infinity) timer = time.setTimeout(() => {
          animations.delete(anim); anim.onfinish?.();
        }, duration || 0);
        return anim;
      }
    };
  }
  for (const [tag, id] of html.matchAll(/<[^>]+\sid="([^"]+)"[^>]*>/g)) {
    const el = element();
    el.id = id; el.hidden = /\shidden\b/.test(tag);
    ids.set(id, el);
  }
  ids.get('stars').children = [element(), element(), element()];
  const modes = Array.from(html.matchAll(/<button\b[^>]*\bdata-mode="([^"]+)"/g), ([, mode]) => {
    const el = element();
    el.dataset.mode = mode;
    return el;
  });
  const document = {
    ...element(), body: element(), documentElement: element(), hidden: false,
    getElementById: id => ids.get(id), createElement: element, createElementNS: element,
    createDocumentFragment: () => Object.assign(element(), { fragment:true }), querySelector: () => null, querySelectorAll: s => s === '.mode' ? modes : []
  };
  // 仅入口隔离用例设置试玩标记，其他用例统一验证正常闯关模式。
  if (trial) document.documentElement.setAttribute('data-trial', '');
  if (full) document.documentElement.setAttribute('data-full', '');
  const records = new Map();
  if (save !== undefined) records.set('tuitui-mahjong-v2', JSON.stringify(save));
  const env = {
    ...time, document, navigator: {}, Math: Object.create(Math),
    localStorage: { getItem: k => records.get(k) ?? null, setItem: (k, v) => records.set(k, v) },
    matchMedia: () => ({ matches: false }), addEventListener: noop,
    devicePixelRatio: 2, innerWidth: 390, innerHeight: 844
  };
  env.window = env;
  configure?.(env);
  const api = run(env);
  const { $, G } = api;
  const pointers = new Map();
  function send(name, id, dx = 0, dy = 0) {
    const p = pointers.get(id);
    $('board').emit('pointer' + name, {
      target: p.target, pointerId: id, isPrimary: id === 1, pointerType: 'touch',
      clientX: p.x + dx, clientY: p.y + dy, timeStamp: time.performance.now(), preventDefault: noop
    });
  }
  function down(i, id = 1) {
    const target = G.els[G.ids[i]];
    if (!target) throw new Error('空位不能按下 ' + i);
    pointers.set(id, { target, ...api.cellCenter(i) });
    send('down', id);
  }
  function move(dx, dy, id = 1) {
    Object.assign(pointers.get(id), { dx, dy });
    send('move', id, dx, dy);
  }
  function up(id = 1, cancel = false) {
    const p = pointers.get(id);
    send(cancel ? 'cancel' : 'up', id, p.dx, p.dy);
    pointers.delete(id);
  }
  return Object.assign(api, {
    tick: time.tick, down, move, up, tap(i) { down(i); up(); }, drawn, records,
    selectMode(mode) { modes.find(el => el.dataset.mode === mode).onclick(); },
    hide(hidden) { document.hidden = hidden; document.emit('visibilitychange'); },
    start(mode, level) { api.closeOverlay('home'); api.startGame(mode, level); }
  });
}
