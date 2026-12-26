// node scripts/build.mjs                         正常版 index.html
// node scripts/build.mjs --trial <文件名.html>   第 2 关试玩版
// node scripts/build.mjs --full <文件名.html>    完整试玩版
// 首次执行 npm ci --ignore-scripts 即可启用压缩。游戏本身无外部依赖。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { ROOT, GAME } from './engine.mjs';

const { values: { trial, full } } = parseArgs({
  options: { trial: { type: 'string' }, full: { type: 'string' } }
});
if (trial !== undefined && full !== undefined) throw new Error('--trial 与 --full 不能同时使用。');
const file = trial ?? full;
const target = file === undefined ? join(ROOT, 'index.html') : resolve(file);
const destination = relative(ROOT, target).replaceAll('\\', '/').toLowerCase();
if (file !== undefined && (!/\.html$/i.test(file) || /^(index\.html$|src\/|v1\/)/.test(destination))) {
  throw new Error('试玩版需要单独的 .html 文件，不能覆盖正常版、源码或旧版。');
}

const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 60 80'%3E%3Crect x='2' y='2' width='56' height='70' rx='9' fill='%232f9a70'/%3E%3Crect x='2' y='2' width='56' height='64' rx='9' fill='%23fbf6e8'/%3E%3Ctext x='30' y='50' text-anchor='middle' font-size='40' font-weight='900' fill='%23c8352b' font-family='serif'%3E中%3C/text%3E%3C/svg%3E";
const head = `<!doctype html>
<html lang="zh-CN"${trial ? ' data-trial' : full ? ' data-full' : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#1d5641">
<meta name="description" content="推推麻将：点一点、推一推的麻将消除小游戏，关卡保证有解。">
<link rel="icon" href="${ICON}">
<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{font-size:14px;line-height:1.4}img{max-width:100%}</style>
</head>
<body>
`;

// 风箭字形原稿使用千分位坐标。改用整数相对路径，并在已有 scale 内等比还原。
// M 保持绝对定位。每条 c 的三个点均相对该段起点。不能精确转换的字形原样保留。
function compactGlyph(original, sx, sy, color, path) {
  const output = [];
  let start = [0, 0], last;
  for (const part of path.split(/(?=[MCL])/)) {
    const cmd = part[0], count = cmd === 'C' ? 6 : 2;
    const values = part.slice(1).trim().split(/[ ,]+/);
    if (values.length % count || values.some(v => !/^\d{1,4}(?:\.\d{1,3})?$/.test(v))) return original;
    const points = values.map(v => Math.round(Number(v) * 1000));
    for (let i = 0; i < points.length; i += count) {
      const p = points.slice(i, i + count);
      const op = cmd === 'M' ? (i === 0 ? 'M' : 'l') : cmd.toLowerCase();
      if (op === 'M' || op !== last) output.push(op);
      output.push(...(op === 'M' ? p : p.map((v, j) => v - start[j % 2])));
      start = p.slice(-2);
      last = op;
    }
  }
  const d = output.join(' ').replace(/ ?([Mcl]) /g, '$1').replace(/ -/g, '-');
  const scale = n => '.00' + n.replace('.', '');
  return `'${scale(sx)} ${scale(sy)}',${color},'${d}'`;
}

function compactGlyphs(js) {
  return js.replace(/const HONOR_GLYPHS\s*=\s*\{[^}]*\}/, glyphs =>
    glyphs.replace(/'(\d\.\d+) (\d\.\d+)',(COL\.\w+),'(M[\d., MLC]+)'/g, compactGlyph));
}

// 保留 test-dom.mjs 和浏览器回归直接调用的接口。对象属性、DOM 标识及存档字段不改名。
const publicNames = [
  'G', 'SAVE', '$', 'startGame', 'closeOverlay', 'tilesLeft', 'stepOf', 'applyMove', 'listMoves',
  'partners', 'solve', 'generateSeed', 'generate', 'generateDaily', 'cp', 'timeMs', 'cellCenter',
  'renderSharePoster', 'DIRS', 'rngOf', 'PT', 'FX', 'SFX', 'sfx'
];

function compactStyle(style, source) {
  // HTML、SVG 或 JS 中也用到的变量保留原名。多个样式表间共享的变量同理。
  const outside = source.replace(style, '');
  const taken = new Set(source.match(/[\w-]+/g));
  const aliases = new Map();
  let serial = 0;
  for (const name of style.match(/--[\w-]{3,}(?=:)/g) || []) {
    if (aliases.has(name) || outside.includes(name)) continue;
    let short;
    do short = '--' + (serial++).toString(36); while (taken.has(short));
    aliases.set(name, short);
  }
  // 只处理名字恰好位于 animation 简写开头的私有动画。其他用法不动。
  serial = 0;
  for (const [, name] of style.matchAll(/@keyframes ([a-zA-Z][\w-]{2,})/g)) {
    if (outside.includes(name)) continue;
    if (style.replaceAll('@keyframes ' + name, '').replaceAll('animation:' + name, '').includes(name)) continue;
    let short;
    do short = 'z' + (serial++).toString(36); while (taken.has(short));
    aliases.set(name, short);
  }
  // 跳过 CSS 字符串（含内嵌 SVG），保留选择器间空格和 calc 运算符间距。
  return style.replace(/^[ \t]*\/\*.*\*\/[ \t]*\n/gm, '')
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|;\s*(?=})|([;{},:])\s+|--[\w-]+|(?<=@keyframes |animation:)[\w-]+/g,
      (token, mark) => mark ?? (token[0] === ';' ? '' : aliases.get(token) ?? token));
}

async function pack(source) {
  if (!existsSync(join(ROOT, 'node_modules/terser/package.json'))) {
    console.warn('未安装构建工具，按原文打包。运行 npm ci --ignore-scripts 后可压缩。');
    return source;
  }
  const { minify } = await import('terser');
  const script = source.match(/<script>([\s\S]*?)<\/script>/);
  if (!script) throw new Error('src/game.html 中缺少游戏脚本');
  const { code } = await minify(compactGlyphs(script[1]), {
    compress: { passes: 2, toplevel: true, top_retain: publicNames },
    mangle: { toplevel: true, reserved: publicNames },
    format: { inline_script: true }
  });
  const markup = source.slice(0, script.index)
    .replace(/<style>[\s\S]*?<\/style>/g, style => compactStyle(style, source))
    .replace(/^[ \t]+(?=<)/gm, '')
    .replace(/>\n+(?=<\/?(?:div|button|svg|g|defs|use|path|stop|linearGradient)\b)/g, '>');
  return markup + `<script>${code}</script>` + source.slice(script.index + script[0].length);
}

const source = readFileSync(GAME, 'utf8').replaceAll('\r\n', '\n');
const output = head + await pack(source) + '\n</body>\n</html>\n';
writeFileSync(target, output);
const gzBytes = gzipSync(output, { level: 9 }).length;
const brBytes = brotliCompressSync(output).length;
console.log(`已生成 ${target}，${Buffer.byteLength(output)} 字节，gzip-9 ${gzBytes}，Brotli ${brBytes}`);
