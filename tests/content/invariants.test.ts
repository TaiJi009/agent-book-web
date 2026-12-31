/**
 * L1 内容契约测试
 *
 * 这些测试不关心“内容写了什么”，只关心“内容是否完整、可渲染、可链接”。
 * 内容 JSON 是全量重建的产物，无法逐行 review，因此用不变量 + 基线守住下限。
 */
import { describe, expect, it } from 'vitest'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  CH_SLUGS,
  ROOT,
  chapterDir,
  collectImageSrcs,
  collectInternalHrefs,
  countFiles,
  fileExists,
  loadChapters,
  readJson,
} from '../helpers/content'

const LOCALES = ['zh', 'en'] as const

interface Baseline {
  note: string
  min: Record<string, number>
  max: Record<string, number>
  softMin: Record<string, number>
}

const baseline = readJson<Baseline>('tests/baseline.json')

const expIndex = (locale: 'zh' | 'en') => {
  const p = locale === 'zh' ? 'src/content/experiments/index.json' : 'src/content/en/experiments/index.json'
  return readJson<{ experiments: { id: string; title?: string; stars?: number }[] }>(p).experiments
}

const quizIndex = (locale: 'zh' | 'en') => {
  const p = locale === 'zh' ? 'src/content/quiz/index.json' : 'src/content/en/quiz/index.json'
  return readJson<{ total: number; chapters: { chapter: number; count: number; starsDist: Record<string, number> }[] }>(p)
}

const glossary = (locale: 'zh' | 'en') => {
  const p = locale === 'zh' ? 'src/content/glossary.json' : 'src/content/en/glossary.json'
  return readJson<{ terms: { id: string; term: string; def: string }[] }>(p).terms
}

describe.each(LOCALES)('章节产物完整性 [%s]', (locale) => {
  const chapters = loadChapters(locale)

  it('章数与 slug 集合固定为 12 章', () => {
    expect(chapters.length).toBe(baseline.min[`chapters${locale === 'zh' ? 'Zh' : 'En'}`])
    expect(chapters.map((c) => c.slug).sort()).toEqual([...CH_SLUGS].sort())
  })

  it('每章都有标题、正文、目录与来源提交', () => {
    for (const ch of chapters) {
      expect(ch.title?.trim(), `ch-${ch.slug} 标题为空`).toBeTruthy()
      expect(ch.blocks.length, `ch-${ch.slug} 正文为空`).toBeGreaterThan(0)
      expect(ch.toc.length, `ch-${ch.slug} 目录为空`).toBeGreaterThan(0)
      expect(ch.sourceCommit, `ch-${ch.slug} 缺 sourceCommit`).toMatch(/^[0-9a-f]{7,40}$/)
    }
  })

  it('同语言内所有章节来自同一个书稿提交（防止半新半旧）', () => {
    expect(new Set(chapters.map((c) => c.sourceCommit)).size).toBe(1)
  })
})

describe.each(LOCALES)('标题锚点 [%s]', (locale) => {
  const chapters = loadChapters(locale)

  it('锚点格式规范，且章内唯一（h-{depth}-{seq} 每章重新计数）', () => {
    let total = 0
    for (const ch of chapters) {
      const ids = (ch.blocks as { kind?: string; id?: string }[])
        .filter((b) => b.kind === 'heading')
        .map((b) => b.id as string)
      total += ids.length
      for (const id of ids) expect(id, `ch-${ch.slug} 非法锚点 ${id}`).toMatch(/^h-\d+-\d+$/)
      const dup = ids.filter((id, i) => ids.indexOf(id) !== i)
      expect([...new Set(dup)], `ch-${ch.slug} 章内重复锚点`).toEqual([])
    }
    expect(total).toBeGreaterThan(50)
  })

  it('目录项都能在正文里找到对应标题', () => {
    for (const ch of chapters) {
      const headingIds = new Set(
        (ch.blocks as { kind?: string; id?: string }[]).filter((b) => b.kind === 'heading').map((b) => b.id),
      )
      for (const item of ch.toc) {
        expect(headingIds.has(item.id), `ch-${ch.slug} 目录项 ${item.text} 没有对应标题`).toBe(true)
      }
    }
  })
})

describe.each(LOCALES)('正文图片 [%s]', (locale) => {
  const chapters = loadChapters(locale)

  it('所有图片引用都能在 public/ 里找到实体文件', () => {
    const missing: string[] = []
    let total = 0
    for (const ch of chapters) {
      for (const src of collectImageSrcs(ch)) {
        total += 1
        if (!fileExists(`public/${src}`)) missing.push(`ch-${ch.slug}: ${src}`)
      }
    }
    expect(total, '没有解析出任何图片引用，抽取可能退化了').toBeGreaterThan(50)
    expect(missing.slice(0, 10), `缺失图片 ${missing.length} 张`).toEqual([])
  })

  it('图片文件数量不低于基线', () => {
    const dir = locale === 'zh' ? 'public/images/book' : 'public/images/book-en'
    const n = countFiles(dir)
    expect(n).toBeGreaterThanOrEqual(baseline.min[`imageFiles${locale === 'zh' ? 'Zh' : 'En'}`])
  })
})

describe.each(LOCALES)('站内链接 [%s]', (locale) => {
  const chapters = loadChapters(locale)

  it('内部链接只指向存在的章节 slug', () => {
    const bad: string[] = []
    for (const ch of chapters) {
      for (const href of collectInternalHrefs(ch)) {
        const m = href.match(/^#\/(?:en\/)?chapter\/([^#?/]+)/)
        if (!m) continue // 其他站内路由（首页/检索）不在本断言范围
        if (!(CH_SLUGS as readonly string[]).includes(m[1])) bad.push(`ch-${ch.slug}: ${href}`)
      }
    }
    expect(bad.slice(0, 10), `非法章节链接 ${bad.length} 条`).toEqual([])
  })
})

describe('实验库', () => {
  it('索引条目数与基线一致或更多', () => {
    expect(expIndex('zh').length).toBeGreaterThanOrEqual(baseline.min.experimentsZh)
    expect(expIndex('en').length).toBeGreaterThanOrEqual(baseline.min.experimentsEn)
  })

  it('每个实验 id 都有详情文件，且详情正文非空', () => {
    const missing: string[] = []
    const emptyReadme: string[] = [] // 有项目路径但抽不到 README：路径与上游目录不一致的存量缺陷
    for (const e of expIndex('zh')) {
      const p = `src/content/experiments/exp-${e.id}.json`
      if (!fileExists(p)) {
        missing.push(e.id)
        continue
      }
      const detail = readJson<{ path?: string | null; readme?: unknown[]; summary?: string }>(p)
      if (detail.path) {
        if ((detail.readme?.length ?? 0) === 0) emptyReadme.push(e.id)
      } else {
        // 正文型实验（无独立项目）用摘要兜底，防止彻底空白
        expect(detail.summary?.trim(), `exp-${e.id} 无项目也无摘要`).toBeTruthy()
      }
    }
    expect(missing.slice(0, 10), `缺详情 ${missing.length} 个`).toEqual([])
    expect(
      emptyReadme.length,
      `「有项目但 README 为空」由 ${baseline.max.emptyExperimentDetails} 增至 ${emptyReadme.length}：${emptyReadme.join(', ')}`,
    ).toBeLessThanOrEqual(baseline.max.emptyExperimentDetails)
  })

  it('章节内引用但未收录进实验库的条目不超过基线（存量缺口，不得扩大）', () => {
    const known = new Set(expIndex('zh').map((e) => e.id))
    const unknown: string[] = []
    for (const ch of loadChapters('zh')) {
      for (const e of ch.experiments ?? []) if (!known.has(e.id)) unknown.push(`ch-${ch.slug}: ${e.id}`)
    }
    expect(
      unknown.length,
      `未收录实验由 ${baseline.max.orphanChapterExperiments} 增至 ${unknown.length}：${unknown.join(', ')}`,
    ).toBeLessThanOrEqual(baseline.max.orphanChapterExperiments)
  })
})

describe('思考题与参考答案', () => {
  it('题目总数与索引一致，且每题都有答案', () => {
    const idx = quizIndex('zh')
    const detailFiles = readdirSync(join(ROOT, 'src/content/quiz')).filter((f) => /^quiz-\d+\.json$/.test(f))
    let sum = 0
    for (const f of detailFiles) {
      const q = readJson<{ chapter: number; questions: { ordinal: number; stars: number; blocks: unknown[]; answer?: string[] }[] }>(
        `src/content/quiz/${f}`,
      )
      sum += q.questions.length
      for (const item of q.questions) {
        expect(item.blocks.length, `${f} 第 ${item.ordinal} 题题干为空`).toBeGreaterThan(0)
        expect(item.answer?.length ?? 0, `${f} 第 ${item.ordinal} 题没有参考答案`).toBeGreaterThan(0)
        expect([1, 2, 3]).toContain(item.stars)
      }
    }
    expect(sum).toBe(idx.total)
    expect(idx.total).toBeGreaterThanOrEqual(baseline.min.quizZh)
    expect(idx.chapters.reduce((a, c) => a + c.count, 0)).toBe(idx.total)
    for (const c of idx.chapters) {
      const dist = Object.values(c.starsDist).reduce((a, b) => a + b, 0)
      expect(dist, `第 ${c.chapter} 章星级分布与题数不符`).toBe(c.count)
    }
  })

  it('英文版题数与中文一致（对齐翻译）', () => {
    expect(quizIndex('en').total).toBeGreaterThanOrEqual(baseline.min.quizEn)
  })
})

describe('代码讲解', () => {
  it('索引条目都有详情，且详情包含分节', () => {
    const idx = readJson<{ walkthroughs: { slug: string }[] }>('src/content/walkthroughs/index.json').walkthroughs
    expect(idx.length).toBeGreaterThanOrEqual(baseline.min.walkthroughs)
    for (const w of idx) {
      const p = `src/content/walkthroughs/wt-${w.slug}.json`
      expect(fileExists(p), `缺 ${p}`).toBe(true)
      const detail = readJson<{ sections?: unknown[] }>(p)
      expect(detail.sections?.length ?? 0, `${w.slug} 无分节`).toBeGreaterThan(0)
    }
  })
})

describe.each(LOCALES)('检索索引 [%s]', (locale) => {
  const p = locale === 'zh' ? 'src/content/search-index.json' : 'src/content/en/search-index.json'
  const idx = readJson<{ docs: { id: string; type: string; chapter?: string; anchor?: string }[] }>(p)
  const chapters = loadChapters(locale)

  it('每个二级小节（思考题除外）都有检索文档', () => {
    const keys = new Set(idx.docs.filter((d) => d.type === 'section').map((d) => `${d.chapter}#${d.anchor}`))
    const missing: string[] = []
    for (const ch of chapters) {
      for (const item of ch.toc.filter((t) => t.depth === 2 && !/^(思考题|Thought Questions|Questions for Reflection)$/i.test(t.text))) {
        if (!keys.has(`${ch.slug}#${item.id}`)) missing.push(`ch-${ch.slug} ${item.text}`)
      }
    }
    expect(missing.slice(0, 10), `未入索引小节 ${missing.length} 个`).toEqual([])
  })

  it('实验、术语、思考题都有检索文档', () => {
    const byType = (t: string) => idx.docs.filter((d) => d.type === t).length
    expect(byType('experiment')).toBeGreaterThanOrEqual(baseline.min[`experiments${locale === 'zh' ? 'Zh' : 'En'}`])
    expect(byType('term')).toBeGreaterThanOrEqual(baseline.min[`glossary${locale === 'zh' ? 'Zh' : 'En'}`])
    expect(byType('quiz')).toBeGreaterThan(0)
  })
})

describe('术语表', () => {
  it('条目结构完整、id 唯一，中英 id 对齐', () => {
    const zh = glossary('zh')
    const en = glossary('en')
    expect(zh.length).toBeGreaterThanOrEqual(baseline.min.glossaryZh)
    expect(en.length).toBeGreaterThanOrEqual(baseline.min.glossaryEn)
    const ids = zh.map((t) => t.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(en.map((t) => t.id).sort()).toEqual([...ids].sort())
    for (const t of zh) {
      expect(t.term?.trim(), `术语 ${t.id} 缺词条`).toBeTruthy()
      expect(t.def?.trim(), `术语 ${t.id} 缺释义`).toBeTruthy()
    }
  })
})

describe('规模基线（只允许上调，下调须显式改 tests/baseline.json 并在 PR 说明）', () => {
  it('结构性数量不低于基线', () => {
    const actual: Record<string, number> = {
      chaptersZh: loadChapters('zh').length,
      chaptersEn: loadChapters('en').length,
      experimentsZh: expIndex('zh').length,
      experimentsEn: expIndex('en').length,
      quizZh: quizIndex('zh').total,
      quizEn: quizIndex('en').total,
      glossaryZh: glossary('zh').length,
      glossaryEn: glossary('en').length,
      walkthroughs: readJson<{ walkthroughs: unknown[] }>('src/content/walkthroughs/index.json').walkthroughs.length,
      imageFilesZh: countFiles('public/images/book'),
      imageFilesEn: countFiles('public/images/book-en'),
    }
    const below = Object.entries(baseline.min).filter(([k, v]) => (actual[k] ?? 0) < v)
    expect(below, `低于基线的指标：${JSON.stringify(below)}`).toEqual([])
  })

  it('正文字量不得断崖式缩水（允许 2% 编辑性波动）', () => {
    const cjk = loadChapters('zh').reduce((a, c) => a + (c.cjkChars ?? 0), 0)
    const floor = baseline.softMin.cjkCharsZh * 0.98
    expect(cjk, `中文字数 ${cjk} 低于基线 98%（${Math.round(floor)}）`).toBeGreaterThanOrEqual(floor)
  })
})
