#!/usr/bin/env node
/**
 * 《微光巡林》零依赖单文件构建脚本
 * 输出：
 * 1) dist/index.html  — 双端自适应版（手机自动竖屏，电脑自动横屏，且支持界面内一键切换）
 * 2) dist/pc.html     — 电脑版专用入口（默认横屏宽视野 + 键鼠/瞄准/快捷键）
 * 3) dist/mobile.html — 手机版专用入口（默认 9:16 竖屏单手触控摇杆）
 * 4) dist/game.json   — 233/小游戏清单
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');

const htmlRaw = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const cssRaw = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');

const orderedModules = [
  'src/platform/sdk233.js',
  'src/data/gameData.js',
  'src/audio/soundEngine.js',
  'src/game/engine.js',
  'src/game/renderer.js',
  'src/main.js',
];

function stripModuleSyntax(code) {
  let out = code.replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
  out = out.replace(/^\s*export\s+(?=(const|let|var|function|class)\b)/gm, '');
  return out;
}

const bundledJs = [
  '(function () {',
  "  'use strict';",
  ...orderedModules.map((relPath) => {
    const content = fs.readFileSync(path.join(root, relPath), 'utf8');
    return `\n/* ===== ${relPath} ===== */\n${stripModuleSyntax(content)}`;
  }),
  '})();',
].join('\n');

const baseSingleHtml = htmlRaw
  .replace(
    /<link\s+rel="stylesheet"\s+href="\.\/src\/styles\.css"\s*\/?>/,
    `<style>\n${cssRaw}\n</style>`
  )
  .replace(
    /<script\s+type="module"\s+src="\.\/src\/main\.js"><\/script>/,
    `<script>\n${bundledJs}\n</script>`
  );

function buildVariant(mode, titleText) {
  return baseSingleHtml
    .replace(/data-default-mode="[^"]*"/, `data-default-mode="${mode}"`)
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${titleText}</title>`);
}

fs.mkdirSync(distDir, { recursive: true });

const variants = [
  { file: 'index.html', mode: 'auto', title: '微光巡林 · 双端自适应小游戏' },
  { file: 'pc.html', mode: 'pc', title: '微光巡林（电脑版）· 治愈探索射击' },
  { file: 'mobile.html', mode: 'mobile', title: '微光巡林（手机版）· 治愈探索射击' },
];

for (const v of variants) {
  const out = buildVariant(v.mode, v.title);
  fs.writeFileSync(path.join(distDir, v.file), out, 'utf8');
  const sizeKb = (Buffer.byteLength(out, 'utf8') / 1024).toFixed(1);
  console.log(`[bundle] Built dist/${v.file} (${sizeKb} KB, mode=${v.mode})`);
}

fs.copyFileSync(path.join(root, 'game.json'), path.join(distDir, 'game.json'));
console.log('[bundle] Copied dist/game.json');
