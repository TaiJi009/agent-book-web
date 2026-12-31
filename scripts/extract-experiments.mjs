#!/usr/bin/env node
/**
 * extract-experiments.mjs — 实验库抽取（PLAN.md §4）
 *
 * 用法：node scripts/extract-experiments.mjs [--locale=en]
 * 输入：各章 README(.en).md 实验清单表 + EXPERIMENT_LEDGER.md 台账 + chapter JSON（星级/标题）
 * 输出 zh：src/content/experiments/index.json + exp-<id>.json（详情：README 块 + 白名单代码 Shiki 预着色）
 * 输出 en：src/content/en/experiments/index.json 仅索引——实验详情上游无英文，英文站复用 zh 详情 JSON
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execSync } from 'node:child_process'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import katex from 'katex'
import { createHighlighter } from 'shiki'

const ROOT = resolve(import.meta.dirname, '..')
// ABW_BOOK_DIR / ABW_OUT_ROOT 供夹具驱动（真实书稿为私有仓库，CI 不可达）
const BOOK = process.env.ABW_BOOK_DIR ? resolve(process.env.ABW_BOOK_DIR) : resolve(ROOT, '../Book/AI-Agents-in-Depth')
const OUT_ROOT = process.env.ABW_OUT_ROOT ? resolve(process.env.ABW_OUT_ROOT) : ROOT
const LOCALE = process.argv.find((a) => a.startsWith('--locale='))?.split('=')[1] === 'en' ? 'en' : 'zh'
const OUT = LOCALE === 'en' ? join(OUT_ROOT, 'src/content/en/experiments') : join(OUT_ROOT, 'src/content/experiments')
const CHAPTERS_SRC = LOCALE === 'en' ? 'src/content/en/chapters' : 'src/content/chapters'
const README_NAME = LOCALE === 'en' ? 'README.en.md' : 'README.md'
const TYPE_LABEL = LOCALE === 'en'
  ? { runnable: 'Runnable', repro: 'Repro', design: 'Design' }
  : { runnable: '可运行', repro: '复现', design: '设计' }

const mdast = unified().use(remarkParse).use(remarkGfm).use(remarkMath)
const SHIKI_LANGS = ['python', 'javascript', 'typescript', 'json', 'jsonc', 'ini', 'bash', 'yaml', 'text', 'html', 'css', 'tsx']
const LANG_ALIAS = { env: 'ini' }

const stripAttrs = (s) => s.replace(/\s*\{[^}]*\}\s*$/g, '').trim()

/**
 * 表格里的项目路径形态不统一，需要归一成“项目目录”：
 *   `proj/` → proj
 *   `proj/README.md#anchor` → proj   （上游 2-8 就是这种指向小节锚点的写法）
 *   `proj/README.md` → proj
 */
const normalizeProjectPath = (raw) =>
  raw
    ?.replace(/#.*$/, '')
    .replace(/\/README\.md$/i, '')
    .replace(/\/$/, '')
    .trim() || undefined
const textOf = (n) => (n.type === 'text' || n.type === 'inlineCode' ? n.value : n.children ? n.children.map(textOf).join('') : '')

function inline(node) {
  switch (node.type) {
    case 'text': return { t: 'text', v: node.value }
    case 'strong': return { t: 'strong', c: node.children.map(inline) }
    case 'emphasis': return { t: 'em', c: node.children.map(inline) }
    case 'inlineCode': return { t: 'code', v: node.value }
    case 'inlineMath': return { t: 'math', v: node.value, display: false, html: katexHTML(node.value, false) }
    case 'link': return { t: 'a', href: node.url, ext: /^https?:/.test(node.url), c: node.children.map(inline) }
    case 'image': return { t: 'img', src: node.url, alt: stripAttrs(node.alt || '') }
    case 'break': return { t: 'br' }
    default: return { t: 'text', v: textOf(node) }
  }
}

/* ── 内链改写：GitHub 风格 slug / 上游 html 锚点 → rh-id；相对 .md → 文档内锚点；代码/数据/目录 → 上游深链 ── */
const GITHUB_REPO = 'https://github.com/bojieli/ai-agent-book'
const EXT_PATH_RE = /\.[A-Za-z0-9]+$/
const HTML_TAG_A_RE = /<a\b[^>]*>/gi
const HTML_ANCHOR_ATTR_RE = /\b(?:id|name)\s*=\s*["']?([^"'\s>]+)/i

/** GitHub slugify：空白→-，小写；中文/字母/数字/组合符/-/_ 保留，其余标点与 emoji 丢弃 */
function githubSlug(text) {
  let out = ''
  for (const ch of text) {
    if (/\s/u.test(ch)) out += '-'
    else if (/[\p{L}\p{N}\p{M}_-]/u.test(ch)) out += ch.toLowerCase()
  }
  return out
}

const decodeAnchor = (s) => { try { return decodeURIComponent(s) } catch { return s } }

/** 相对链接 → 上游 GitHub 深链（baseSegs 为该 README 所在目录的仓库根相对段） */
function upstreamDeepLink(raw, baseSegs) {
  const isDir = raw.endsWith('/') || !EXT_PATH_RE.test(raw.replace(/\/+$/, ''))
  let rel = raw.replace(/^\.\/+/, '')
  let segs
  if (/^chapter\d+\//.test(rel)) {
    segs = rel.split('/') /* 已是仓库根相对：直接拼 */
  } else if (rel.startsWith('../')) {
    segs = [...baseSegs]
    while (rel.startsWith('../')) { rel = rel.slice(3); if (segs.length) segs.pop() }
    segs.push(...rel.split('/'))
  } else {
    segs = [...baseSegs, ...rel.split('/')]
  }
  const path = segs.filter((s) => s && s !== '.').join('/')
  return `${GITHUB_REPO}/${isDir ? 'tree' : 'blob'}/main/${path}`
}

/** 仓库根相对路径 → 消解 . 与 ..（用于跨文件 .md 链接定位） */
function resolveSegs(baseSegs, raw) {
  const segs = [...baseSegs]
  for (const s of raw.split('/')) {
    if (!s || s === '.') continue
    if (s === '..') segs.pop()
    else segs.push(s)
  }
  return segs
}

/** 章节页锚点：用已生成章节 JSON 的 heading 文本反查 h-{depth}-{seq}（与 extract-book 同源，避免重复推导序号） */
const chapterAnchorCache = new Map()
function chapterAnchorId(num, anchorName) {
  if (!chapterAnchorCache.has(num)) {
    const file = join(OUT_ROOT, `${CHAPTERS_SRC}/ch-${num}.json`)
    const map = new Map()
    if (existsSync(file)) {
      const doc = JSON.parse(readFileSync(file, 'utf8'))
      for (const b of doc.blocks ?? []) {
        if (b.kind === 'heading' && b.id) map.set(githubSlug(b.text ?? ''), b.id)
      }
    }
    chapterAnchorCache.set(num, map)
  }
  const map = chapterAnchorCache.get(num)
  const want = anchorName.replace(/[^\p{L}\p{N}]/gu, '')
  const hit = map.get(anchorName) ?? [...map].find(([k]) => k.replace(/[^\p{L}\p{N}]/gu, '') === want)?.[1]
  return hit ?? null
}

/** 遍历 readme 块树，就地把 t:'a' 的 href 改写为可路由形式 */
function rewriteReadmeLinks(blocks, slugMap, htmlAnchors, baseSegs, expId, warnings) {
  const stripNonWord = (s) => s.replace(/[^\p{L}\p{N}]/gu, '')
  const resolveRh = (name) => {
    const direct = htmlAnchors.get(name) ?? slugMap.get(name)
    if (direct) return direct
    /* GitHub slug 保留 emoji 变体符/连字符，上游个别链接与其 slug 不完全一致（如 ⚠️ 标题）：按字母数字投影兜底 */
    const want = stripNonWord(name)
    if (!want) return null
    for (const [k, rh] of htmlAnchors) if (stripNonWord(k) === want) return rh
    for (const [k, rh] of slugMap) if (stripNonWord(k) === want) return rh
    return null
  }
  const rewrite = (n) => {
    const href = n.href
    if (/^(https?:|mailto:)/i.test(href) || href.startsWith('#/')) return /* 外链 / 站内路由：不动 */
    if (href.startsWith('#')) {
      const rh = resolveRh(decodeAnchor(href.slice(1)))
      if (rh) { n.ext = false; n.href = `#${rh}`; return }
      warnings.push(`${expId}: 未解析锚点 ${href}（保留原样）`)
      return
    }
    /* 相对路径 */
    const hashAt = href.indexOf('#')
    const rawPath = hashAt === -1 ? href : href.slice(0, hashAt)
    const rawHash = hashAt === -1 ? null : decodeAnchor(href.slice(hashAt + 1))
    if (/\.md$/i.test(rawPath)) {
      const segs = resolveSegs(baseSegs, rawPath)
      const chapterFile = /^chapter(\d+)\.md$/i.exec(segs[segs.length - 1] ?? '')
      /* 指向书稿正文（如 ../../book/chapter5.md#某小节）→ 站内章节路由，锚点按章节 JSON 反查 */
      if (chapterFile) {
        const num = Number(chapterFile[1])
        const rh = rawHash ? chapterAnchorId(num, rawHash) : null
        if (rawHash && !rh) warnings.push(`${expId}: 章节锚点未解析 ${href} → #/chapter/${num}`)
        n.ext = false
        n.href = rh ? `#/chapter/${num}#${rh}` : `#/chapter/${num}`
        return
      }
      /* 项目内其他 .md（如 TRAINING_REPORT.md）→ 上游 GitHub 深链，锚点原样保留 */
      n.ext = true
      n.href = `${GITHUB_REPO}/blob/main/${segs.join('/')}${rawHash ? `#${rawHash}` : ''}`
      return
    }
    n.ext = true /* 代码/数据文件/目录 → 上游 GitHub 深链，新窗口打开 */
    n.href = upstreamDeepLink(rawPath, baseSegs)
  }
  const walk = (n) => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (!n || typeof n !== 'object') return
    if (n.t === 'a' && typeof n.href === 'string') return rewrite(n)
    for (const k of Object.keys(n)) walk(n[k])
  }
  blocks.forEach(walk)
}

function katexHTML(tex, display) {
  try {
    return katex.renderToString(tex, { displayMode: display, throwOnError: true, output: 'html', strict: false })
  } catch { return null }
}

/** README 级 markdown → blocks（返回数组式 walk，杜绝 undefined 混入）+ 锚点映射（每个 README 独立作用域） */
function toBlocks(md) {
  const tree = mdast.parse(md)
  let hSeq = 0
  const slugSeen = new Map() /* slug → 已出现次数（GitHub 去重：重复加 -1/-2 后缀） */
  const slugMap = new Map() /* GitHub slug → rh-id */
  const htmlAnchors = new Map() /* 上游 <a id="x"></a> 锚点 → 其后第一个 heading 的 rh-id */
  let pendingAnchors = []
  const collectAnchors = (value) => {
    for (const tag of value.matchAll(HTML_TAG_A_RE)) {
      const m = HTML_ANCHOR_ATTR_RE.exec(tag[0])
      if (m) pendingAnchors.push(m[1])
    }
  }
  const walk = (node) => {
    switch (node.type) {
      case 'heading': {
        hSeq++
        const id = `rh-${hSeq}`
        const text = stripAttrs(node.children.map(textOf).join(''))
        const base = githubSlug(text)
        if (node.depth >= 2 && base) {
          const seen = slugSeen.get(base) ?? 0
          slugSeen.set(base, seen + 1)
          slugMap.set(seen === 0 ? base : `${base}-${seen}`, id)
        }
        if (pendingAnchors.length) {
          for (const a of pendingAnchors) htmlAnchors.set(a, id)
          pendingAnchors = []
        }
        return [{ kind: 'heading', depth: Math.min(node.depth + 1, 4), text, id }]
      }
      case 'paragraph': {
        for (const child of node.children) {
          if (child.type === 'html') collectAnchors(child.value) /* 行内 <a id>：CommonMark 中为段落内联 html */
        }
        const imgs = node.children.filter((n) => n.type === 'image')
        if (imgs.length && node.children.every((n) => n.type === 'image' || textOf(n).trim() === '')) {
          return imgs.map((img) => ({ kind: 'figure', src: img.url, alt: stripAttrs(img.alt || '') }))
        }
        return [{ kind: 'p', c: node.children.map(inline) }]
      }
      case 'blockquote':
        return [{ kind: 'quote', c: node.children.flatMap(walk) }]
      case 'code':
        return [{ kind: 'code', lang: node.lang || 'text', value: node.value }]
      case 'math':
        return [{ kind: 'math', display: true, v: node.value, html: katexHTML(node.value, true) }]
      case 'table': {
        const [head, ...rows] = node.children
        return [{
          kind: 'table',
          align: node.align || [],
          header: head.children.map((c) => c.children.map(inline)),
          rows: rows.map((r) => r.children.map((c) => c.children.map(inline))),
        }]
      }
      case 'list':
        return [{
          kind: 'list', ordered: node.ordered ?? false,
          items: node.children.map((li) => li.children.flatMap(walk)),
        }]
      case 'thematicBreak':
        return [{ kind: 'hr' }]
      default: {
        /* html：上游 <a id/name> 锚点块 → 记入映射待挂到其后第一个 heading，渲染仍跳过；其余（GitHub 徽章等）安全跳过 */
        if (node.type === 'html') collectAnchors(node.value)
        return []
      }
    }
  }
  return { blocks: tree.children.flatMap(walk), slugMap, htmlAnchors }
}

const CODE_PRIORITY = [/^main\.py$/, /^(agent|experiment|runtime|flow)\.py$/, /^demo\.py$/, /^quickstart\.py$/, /^run_.*\.py$/, /^app\.py$/]

function pickCodeFiles(dir) {
  if (!existsSync(dir)) return []
  let files = readdirSync(dir).filter((f) => /\.(py|ts|js|tsx|jsx|mjs)$/.test(f) && !/^test_|conftest|\.test\.|setup/.test(f))
  const picked = []
  for (const re of CODE_PRIORITY) {
    const hit = files.find((f) => re.test(f))
    if (hit) { picked.push(hit); files = files.filter((f) => f !== hit) }
    if (picked.length >= 3) break
  }
  for (const f of files) {
    if (picked.length >= 3) break
    picked.push(f)
  }
  return picked
    .map((f) => {
      const value = readFileSync(join(dir, f), 'utf8')
      const lines = value.split('\n').slice(0, 400)
      return { path: f, value: lines.join('\n'), truncated: value.split('\n').length > 400 }
    })
}

/* ── 1. 章节星级与标题（来自当前语言的正文抽取产物） ── */
const starsById = new Map()
const titleById = new Map()
for (let n = 1; n <= 10; n++) {
  try {
    const ch = JSON.parse(readFileSync(join(ROOT, `${CHAPTERS_SRC}/ch-${n}.json`), 'utf8'))
    for (const e of ch.experiments) { starsById.set(e.id, e.stars); if (e.title) titleById.set(e.id, e.title) }
  } catch { /* 章节缺失则跳过 */ }
}

/* ── 2. 章 README 实验表 ── */
const TYPE_MAP = { '✅': 'runnable', '📖': 'repro', '🚧': 'design' }
const experiments = new Map() // primaryId → record

for (let n = 1; n <= 10; n++) {
  const readmePath = join(BOOK, `chapter${n}`, README_NAME)
  if (!existsSync(readmePath)) continue
  const md = readFileSync(readmePath, 'utf8')
  const rows = md.split('\n').filter((l) => /^\|/.test(l) && /\|\s*(✅|📖|🚧)\s*\|/.test(l))
  for (const row of rows) {
    const cells = row.split('|').map((c) => c.trim()).filter((_, i, a) => i > 0 && i < a.length - 1)
    if (cells.length < 3) continue
    const idCell = cells[0]
    const ids = (idCell.match(/\d+-\d+/g) || []).map((s) => s.replace(/[^0-9-]/g, ''))
    if (!ids.length) continue
    const typeIcon = (row.match(/✅|📖|🚧/) || [])[0]
    const type = TYPE_MAP[typeIcon] ?? 'runnable'
    // 摘要纯文本化：卡片直接渲染 summary，markdown 链接/强调/代码标记必须剥掉
    const summary = (cells[3] ?? '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\*\*([^*]*)\*\*/g, '$1')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/^一一/, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
    // 项目链接：[name](path/) 或 `path/`
    const link = idCell !== undefined ? cells[1] : ''
    const projMatch = cells[1]?.match(/\[([^\]]+)\]\(([^)]+)\)/)
    let name = projMatch?.[1]
    let relPath = normalizeProjectPath(projMatch?.[2])
    if (!relPath) {
      const bt = cells[1]?.match(/`([^`]+)`/)
      if (bt) { relPath = normalizeProjectPath(bt[1]); name = relPath }
    }
    const primaryId = ids[0]
    const rec = {
      id: primaryId,
      altIds: ids.slice(1),
      // 章号取 id 本身（7-1 → 7），而非首次引用它的 README 所在章
      chapter: Number(primaryId.split('-')[0]),
      name: name ?? primaryId,
      title: titleById.get(primaryId) ?? null,
      type, typeLabel: TYPE_LABEL[type],
      stars: starsById.get(primaryId) ?? 0,
      summary,
      path: relPath ? `chapter${n}/${relPath}` : null,
      external: false,
      status: null,
      statusNote: null,
    }
    // 同 id 出现多行（主项目 + 外部基准对照表）时，首行是主项目：只补 altId，不覆盖
    const exist = experiments.get(primaryId)
    if (exist) {
      for (const id of ids) if (id !== primaryId && !exist.altIds.includes(id)) exist.altIds.push(id)
      continue
    }
    experiments.set(primaryId, rec)
  }
}

/* ── 3. 台账状态 ── */
for (let n = 1; n <= 10; n++) {
  const ledgerPath = join(BOOK, `chapter${n}`, 'EXPERIMENT_LEDGER.md')
  if (!existsSync(ledgerPath)) continue
  const md = readFileSync(ledgerPath, 'utf8')
  for (const line of md.split('\n')) {
    if (!/^\|\s*\d+-\d+\s*\|/.test(line)) continue
    const cells = line.split('|').map((c) => c.trim())
    const id = cells[1]
    const rec = experiments.get(id)
    if (!rec) continue
    rec.status = cells[3]?.replace(/\s+/g, ' ').slice(0, 120) ?? null
    rec.statusNote = (cells[4] ?? '').replace(/`/g, '').slice(0, 400) || null
  }
}

/* ── 4. 详情文件（README 块 + 代码白名单；en 模式跳过——英文站复用 zh 详情 JSON） ── */
mkdirSync(OUT, { recursive: true })
const highlighter = LOCALE === 'en' ? null : await createHighlighter({ themes: ['vitesse-light', 'vitesse-dark'], langs: SHIKI_LANGS })
let detailCount = 0
const linkWarnings = []

/** rec.path（chapterN/...）→ 仓库根相对段（消解内嵌 ../） */
const baseSegsOf = (p) => {
  const segs = []
  for (const s of p.split('/')) {
    if (s === '..') segs.pop()
    else if (s && s !== '.') segs.push(s)
  }
  return segs
}

for (const rec of LOCALE === 'en' ? [] : experiments.values()) {
  const detail = { ...rec, readme: [], codeFiles: [] }
  if (rec.path) {
    const dir = join(BOOK, rec.path)
    const readmeFile = existsSync(join(dir, 'README.md')) ? join(dir, 'README.md') : null
    if (readmeFile) {
      const { blocks, slugMap, htmlAnchors } = toBlocks(readFileSync(readmeFile, 'utf8'))
      // 空 p（纯空行/仅锚点残留）渲染为悬空空隙 → 丢弃
      // 仅含链接/图片的段落也是有效内容，不能当空行丢弃
      const hasText = (b) =>
        b.kind !== 'p' ||
        (b.c ?? []).some(
          (x) => (typeof x.v === 'string' && x.v.trim()) || x.t === 'a' || x.t === 'img',
        )
      detail.readme = blocks.slice(0, 80).filter(hasText) // 外部大仓 README 截断
      rewriteReadmeLinks(detail.readme, slugMap, htmlAnchors, baseSegsOf(rec.path), rec.id, linkWarnings)
      for (const b of detail.readme) {
        if (b.kind === 'code') {
          const lang = SHIKI_LANGS.includes(b.lang) ? b.lang : LANG_ALIAS[b.lang] ?? 'text'
          b.html = highlighter.codeToHtml(b.value, { lang, themes: { light: 'vitesse-light', dark: 'vitesse-dark' }, defaultColor: false })
          delete b.value
        }
      }
    }
    if (rec.type === 'runnable') {
      detail.codeFiles = pickCodeFiles(dir).map((f) => ({
        ...f,
        html: highlighter.codeToHtml(f.value, {
          lang: f.path.endsWith('.py') ? 'python' : f.path.endsWith('.ts') ? 'typescript' : f.path.endsWith('.tsx') ? 'tsx' : 'text',
          themes: { light: 'vitesse-light', dark: 'vitesse-dark' },
          defaultColor: false,
        }),
      }))
    }
  }
  writeFileSync(join(OUT, `exp-${rec.id}.json`), JSON.stringify(detail))
  detailCount++
}

/* ── 5. 轻量索引（书稿章序稳定排序，跨章引用归到首次出现章） ── */
const byBookOrder = (a, b) =>
  a.chapter - b.chapter ||
  Number(a.id.split('-')[1]) - Number(b.id.split('-')[1])
const index = [...experiments.values()]
  .sort(byBookOrder)
  .map(({ readme, codeFiles, statusNote, ...meta }) => meta)
writeFileSync(join(OUT, 'index.json'), JSON.stringify({ experiments: index }))

// 夹具目录不是 git 仓库时回退到环境变量/占位符（测试用）
const sourceCommit = (() => {
  try {
    return execSync(`git -C "${BOOK}" rev-parse --short HEAD`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return process.env.ABW_SOURCE_COMMIT ?? 'fixture'
  }
})()
const detailNote = LOCALE === 'en' ? '（en 仅索引，详情复用 zh exp-*.json）' : ''
console.log(`✓ 实验库[${LOCALE}]：索引 ${index.length} 项 · 详情 ${detailCount} 个 ${detailNote}· 源 commit ${sourceCommit}`)
console.log(`  类型分布:`, index.reduce((m, e) => ((m[e.typeLabel] = (m[e.typeLabel] || 0) + 1), m), {}))
if (linkWarnings.length) {
  console.warn(`⚠ 未解析内链 ${linkWarnings.length} 条（保留原样/回退文档开头）：`)
  for (const w of linkWarnings) console.warn(`  - ${w}`)
}
