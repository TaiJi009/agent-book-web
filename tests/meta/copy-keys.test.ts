/**
 * L3 文案字典：新增键必须在 zh / en 两侧同时存在（TS 之外的运行时兜底）
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '../..')
const src = readFileSync(resolve(ROOT, 'src/lib/copy.ts'), 'utf8')

/** 从 `const xxx = {` 起按花括号配对取出对象字面量 */
function objectAfter(marker: string): string {
  const start = src.indexOf(marker)
  expect(start, `找不到 ${marker}`).toBeGreaterThan(-1)
  let depth = 0
  let begun = false
  for (let i = start; i < src.length; i++) {
    const ch = src[i]
    if (ch === '{') {
      depth++
      begun = true
    } else if (ch === '}') {
      depth--
      if (begun && depth === 0) return src.slice(start, i + 1)
    }
  }
  throw new Error(`${marker} 花括号未闭合`)
}

const keysOf = (obj: string) => [...obj.matchAll(/^\s{2}([A-Za-z][A-Za-z0-9]*):/gm)].map((m) => m[1]).sort()

describe('copy 文案字典', () => {
  it('zh 与 en 键集一致，且页脚内容锚点文案两侧都在', () => {
    const zh = keysOf(objectAfter('const zh = {'))
    const en = keysOf(objectAfter('const en:'))
    expect(zh.length).toBeGreaterThan(50)
    expect(en).toEqual(zh)
    for (const k of ['footerContentAnchor', 'footerContentAnchorTip', 'footerEdition']) {
      expect(zh).toContain(k)
      expect(en).toContain(k)
    }
  })
})
