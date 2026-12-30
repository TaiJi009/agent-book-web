/**
 * L2 管线回归：content-preflight 的依赖分级
 *
 * 背景：`npm run content` 过去把「书稿仓库」和「Reference 策展仓库」两类依赖混在一起，
 * Reference 缺失会让整条命令在最后一步 fail，前面几分钟的抽取白跑。
 * 现在 preflight 必须做到：书稿缺失 → 直接失败；参考仓库缺失 → 只警告、放行。
 */
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '../..')

const runPreflight = (bookDir: string) =>
  spawnSync('node', ['scripts/content-preflight.mjs'], {
    cwd: ROOT,
    env: { ...process.env, ABW_BOOK_DIR: bookDir },
    encoding: 'utf8',
    timeout: 60_000,
  })

describe('content-preflight', () => {
  it('书稿目录缺失时非零退出并说明原因', () => {
    const ghost = join(tmpdir(), `abw-no-such-book-${Date.now()}`)
    const res = runPreflight(ghost)
    expect(res.status).toBe(1)
    expect(res.stdout).toContain('书稿目录不存在')
    expect(res.stdout).toContain('ABW_BOOK_DIR')
  })

  it('书稿就绪但参考仓库缺失时只警告、放行', () => {
    const book = mkdtempSync(join(tmpdir(), 'abw-preflight-book-'))
    mkdirSync(join(book, 'book'))
    mkdirSync(join(book, 'book-en'))
    writeFileSync(join(book, 'book', 'chapter1.md'), '# c1\n')
    writeFileSync(join(book, 'book', 'chapter2.md'), '# c2\n')
    try {
      const res = runPreflight(book)
      expect(res.status).toBe(0)
      expect(res.stdout).toContain('✓ 书稿目录')
      // 当前工作环境里 Reference/ 为空，应给出提醒而不是失败
      expect(res.stdout).toMatch(/参考仓库|✓ 参考仓库/)
    } finally {
      rmSync(book, { recursive: true, force: true })
    }
  })

  it('package.json 里管线入口拆分完整', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    expect(pkg.scripts['content:preflight']).toBeTruthy()
    expect(pkg.scripts['content:core']).toContain('extract-book.mjs')
    expect(pkg.scripts['content:core']).not.toContain('build-reference.mjs')
    expect(pkg.scripts['content:reference']).toContain('build-reference.mjs')
    expect(pkg.scripts['content']).toContain('content:preflight')
  })
})
