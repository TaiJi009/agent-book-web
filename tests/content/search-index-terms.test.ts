/**
 * L1 内容契约：搜索索引里的术语标题必须等于术语表当前用词
 *
 * 搜索索引（build-search-index.mjs）的术语条目是**生成物**，标题取自 glossary.json。
 * 但内容 PR 与术语 PR 常分开提交：术语更正了、索引没重建时，搜索框里仍会命中旧词。
 * 这里把「索引术语标题 === 术语表术语」钉成契约，避免下次再漏。
 */
import { describe, expect, it } from 'vitest'
import { readJson } from '../helpers/content'

interface Term { id: string; term: string }
interface Doc { id: string; type: string; title?: string }

const locales = [
  { locale: 'zh', glossary: 'src/content/glossary.json', index: 'src/content/search-index.json' },
  { locale: 'en', glossary: 'src/content/en/glossary.json', index: 'src/content/en/search-index.json' },
] as const

describe.each(locales)('搜索索引术语与术语表一致（$locale）', ({ locale, glossary, index }) => {
  const terms = readJson<{ terms: Term[] }>(glossary).terms
  const docs = readJson<{ docs: Doc[] }>(index).docs.filter((d) => d.type === 'term')

  it('每条术语都在索引里有对应文档', () => {
    const missing = terms.filter((t) => !docs.some((d) => d.id === `term-${t.id}`)).map((t) => t.id)
    expect(missing, `${locale} 索引缺失术语文档`).toEqual([])
  })

  it('索引里的术语标题与术语表当前用词完全相同', () => {
    const mismatched = terms
      .map((t) => {
        const doc = docs.find((d) => d.id === `term-${t.id}`)
        return doc && doc.title !== t.term ? `${t.id}: 索引「${doc.title}」≠ 术语表「${t.term}」` : null
      })
      .filter(Boolean)
    expect(mismatched, `${locale} 索引术语标题过期，请重跑 build-search-index.mjs`).toEqual([])
  })

  it('索引里不残留 v3.0 之前的旧术语', () => {
    const blob = JSON.stringify(docs)
    const legacy = locale === 'zh' ? ['观察空间', '静态前缀'] : ['Static Prefix']
    for (const bad of legacy) {
      expect(blob.includes(bad), `${locale} 索引仍含旧术语「${bad}」`).toBe(false)
    }
  })
})
