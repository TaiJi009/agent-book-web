/**
 * L3 元信息：页脚展示的“内容锚点”必须来自真实内容，而不是写死的版本号
 */
import { describe, expect, it } from 'vitest'
import { contentCommit, contentCompareUrl, bookRepoUrl } from '../../src/lib/contentMeta'

describe('内容锚点', () => {
  it('取自章节 JSON 的 sourceCommit（7 位短哈希）', () => {
    expect(contentCommit).toMatch(/^([0-9a-f]{7,8}|unknown)$/)
  })

  it('compare 链接指向书稿 main 的差异视图', () => {
    expect(contentCompareUrl).toBe(`${bookRepoUrl}/compare/${contentCommit}...main`)
  })
})
