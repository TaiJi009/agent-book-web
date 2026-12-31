#!/usr/bin/env node
/**
 * content-preflight.mjs — 内容管线的环境自检
 *
 * 「重跑内容」这条链路依赖两样仓库外的东西：
 *   1. 书稿仓库（默认 ../Book/AI-Agents-in-Depth，可用 ABW_BOOK_DIR 覆盖）—— 缺了内容一步都跑不了
 *   2. Harness-Research/Reference 下的策展仓库 —— 只影响 build-reference，不影响正文
 *
 * 历史问题：两者混在 `npm run content` 里，Reference 缺失会让整条命令在最后一步炸掉，
 * 前面几分钟的抽取成果白跑。这里把两类依赖分级：书稿缺失 → 直接失败；参考仓库缺失 → 警告并给出跳过命令。
 *
 * 退出码：0 可继续（可能带警告）；1 书稿缺失，必须处理。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const BOOK = process.env.ABW_BOOK_DIR ? resolve(process.env.ABW_BOOK_DIR) : resolve(ROOT, '../Book/AI-Agents-in-Depth')
const REFERENCE = resolve(ROOT, '../Reference')

const ok = (s) => console.log(`✓ ${s}`)
const warn = (s) => console.log(`! ${s}`)
const fail = (s) => console.log(`✗ ${s}`)

const blockers = []
const warnings = []

/* ── 1. 书稿仓库 ── */
if (!existsSync(BOOK)) {
  blockers.push(`书稿目录不存在：${BOOK}`)
  fail(`书稿目录不存在：${BOOK}`)
} else {
  const missing = ['book', 'book-en'].filter((d) => !existsSync(join(BOOK, d)))
  if (missing.length) {
    blockers.push(`书稿目录缺少 ${missing.join(' / ')}（结构不对？）`)
    fail(`书稿目录缺少 ${missing.join(' / ')}`)
  } else {
    const zhChapters = ['chapter1.md', 'chapter2.md'].filter((f) => existsSync(join(BOOK, 'book', f)))
    ok(`书稿目录：${BOOK}（book/ + book-en/ 就绪，章节样例 ${zhChapters.length}/2）`)
  }
}

/* ── 2. 参考仓库（只影响 build-reference） ── */
const required = ['deepseek-harness', 'openclaw', 'pycore']
const missingRefs = required.filter((d) => !existsSync(join(REFERENCE, d)))
if (missingRefs.length) {
  warnings.push(`参考仓库缺失：${missingRefs.join(' / ')} → 跳过 npm run content:reference`)
  warn(`参考仓库缺失：${missingRefs.join(', ')}（${REFERENCE}）`)
  warn('  正文/实验/测验/索引不受影响，仅「参考项目」页不更新；如需更新请先补齐上述目录')
} else {
  ok(`参考仓库：${REFERENCE}（${required.join(' / ')} 就绪）`)
}

/* ── 3. 输出目录可写性（存在性足够，写入由各脚本自行 mkdir） ── */
const outDirs = ['src/content', 'public/images']
const missingOut = outDirs.filter((d) => !existsSync(join(ROOT, d)))
if (missingOut.length) warn(`输出目录缺失（脚本会自建）：${missingOut.join(', ')}`)
else ok('输出目录：src/content、public/images 就绪')

/* ── 4. 版本提示：给人看的“这次内容来自哪一版” ── */
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
ok(`管线入口：npm run content:core（${pkg.scripts['content:core'] ? '已定义' : '缺失'}）`)

console.log('')
if (blockers.length) {
  console.log(`✗ preflight 失败（${blockers.length} 项阻塞）：`)
  for (const b of blockers) console.log(`  - ${b}`)
  console.log('\n提示：用 ABW_BOOK_DIR=/path/to/ai-agent-book 指定书稿目录，或先 git clone 书稿仓库到 ../Book/。')
  process.exit(1)
}
if (warnings.length) console.log(`! preflight 通过，但有 ${warnings.length} 项提醒（见上）。`)
else console.log('✓ preflight 通过。')
process.exit(0)
