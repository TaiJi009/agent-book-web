/**
 * L1 内容契约：术语表术语必须与书稿 v3.x 的用词一致
 *
 * v3.0 的术语校订把「观察空间」统一为「观测空间」（第 6 章标题也从“观察”改成“观测”），
 * 上下文构成模型也从“静态前缀 + 轨迹”改述为“相对稳定的前缀 + 累积消息历史”。
 * 术语表是人工维护、不随管线生成，所以用测试把这几条钉住，避免重新混入旧词。
 */
import { describe, expect, it } from 'vitest'
import { readJson } from '../helpers/content'

interface Term { id: string; term: string; en: string; def: string }

const zh = readJson<{ terms: Term[] }>('src/content/glossary.json').terms
const en = readJson<{ terms: Term[] }>('src/content/en/glossary.json').terms

const DEPRECATED_ZH = ['观察空间', '静态前缀']
const DEPRECATED_EN = ['Static Prefix', 'Observation Space is']

describe('术语表与 v3.x 用词一致', () => {
  it('中文术语不含已废弃表述', () => {
    for (const t of zh) {
      const blob = `${t.term}${t.def}`
      for (const bad of DEPRECATED_ZH) {
        expect(blob.includes(bad), `术语 ${t.id} 仍在使用旧表述「${bad}」`).toBe(false)
      }
    }
  })

  it('观测空间与动作空间成对出现', () => {
    const f = zh.find((t) => t.id === 'agent-formula')
    expect(f?.def).toContain('观测空间')
    expect(f?.def).toContain('动作空间')
  })

  it('ReAct 的三步用「观测」而不是「观察」', () => {
    const r = zh.find((t) => t.id === 'react')
    expect(r?.def).toContain('观测（Observing）')
    expect(r?.def).not.toContain('观察')
  })

  it('上下文构成模型用 v3.x 表述，中英同步', () => {
    const p = zh.find((t) => t.id === 'prefix-trajectory')
    const pe = en.find((t) => t.id === 'prefix-trajectory')
    expect(p?.term).toContain('相对稳定的前缀')
    expect(p?.def).toContain('累积的消息历史')
    expect(pe?.term).toContain('Stable Prefix')
    expect(pe?.term.toLowerCase()).not.toContain('static')
  })
})
