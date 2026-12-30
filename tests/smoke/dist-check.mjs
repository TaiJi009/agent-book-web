#!/usr/bin/env node
/**
 * L4 构建冒烟：直接检查 dist 产物，不依赖起服务器。
 *
 * 检查项：
 *  1. dist/index.html 与其引用的 JS/CSS 资源都存在
 *  2. src/content 里引用的每张图片，在 dist 下都能找到（图片断链是内容升级最容易漏的一类回归）
 *  3. 章节 chunk 数量与章节数一致（懒加载分包没丢）
 *
 * 失败以退出码 1 结束，供 `npm run verify` 与 CI 使用。
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '../..')
const DIST = join(ROOT, 'dist')
const problems = []

const fail = (msg) => problems.push(msg)

if (!existsSync(join(DIST, 'index.html'))) fail('dist/index.html 不存在（先跑 vite build）')

const html = existsSync(join(DIST, 'index.html')) ? readFileSync(join(DIST, 'index.html'), 'utf8') : ''
const assets = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)].map((m) => m[1])
if (assets.length === 0) fail('index.html 里没有解析到任何 ./assets/* 资源引用')
for (const a of assets) if (!existsSync(join(DIST, a))) fail(`index.html 引用的资源缺失：${a}`)

// 收集内容里的图片引用
const contentDir = join(ROOT, 'src/content')
const jsonFiles = []
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith('.json')) jsonFiles.push(p)
  }
}
if (existsSync(contentDir)) walk(contentDir)

const imgSrcs = new Set()
const collect = (node) => {
  if (Array.isArray(node)) node.forEach(collect)
  else if (node && typeof node === 'object') {
    if (typeof node.src === 'string' && node.src.startsWith('images/')) imgSrcs.add(node.src)
    Object.values(node).forEach(collect)
  }
}
for (const f of jsonFiles) {
  try {
    collect(JSON.parse(readFileSync(f, 'utf8')))
  } catch (e) {
    fail(`内容 JSON 解析失败：${f}（${e.message}）`)
  }
}

let missingImgs = 0
for (const src of imgSrcs) {
  if (!existsSync(join(DIST, src))) {
    missingImgs += 1
    if (missingImgs <= 10) fail(`图片未进入构建产物：${src}`)
  }
}
if (missingImgs > 10) fail(`…… 共 ${missingImgs} 张图片未进入构建产物`)

// 章节分包数量
const chapterChunks = existsSync(join(DIST, 'assets'))
  ? readdirSync(join(DIST, 'assets')).filter((f) => /^ch-(intro|\d+|outro)-.*\.js$/.test(f))
  : []
if (chapterChunks.length < 12) fail(`章节分包只有 ${chapterChunks.length} 个（期望 ≥12）`)

if (problems.length) {
  console.error(`✗ 构建冒烟失败（${problems.length} 项）`)
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}
console.log(`✓ 构建冒烟通过：资源 ${assets.length} 个 · 图片 ${imgSrcs.size} 张可达 · 章节分包 ${chapterChunks.length} 个`)
