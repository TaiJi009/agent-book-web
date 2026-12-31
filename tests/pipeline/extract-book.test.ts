/**
 * L2 管线回归：用夹具书稿驱动 scripts/extract-book.mjs
 *
 * 复现并锁死 v3.0 升级踩到的三个坑：
 *   1. 插图改到 images/revised/ 子目录后，扁平 readdir 触发 EISDIR 崩溃
 *   2. 图片路径改写必须保留子目录（images/revised/x → images/book/revised/x）
 *   3. 图片引用缺失时必须 fail-fast，而不是产出断链产物
 */
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { buildFixture, type FixtureVariant } from './helpers/fixture'

const ROOT = resolve(import.meta.dirname, '../..')

function runExtract(env: Record<string, string>) {
  return spawnSync('node', ['scripts/extract-book.mjs'], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 180_000,
  })
}

function withFixture(variant: FixtureVariant, fn: (fx: ReturnType<typeof buildFixture>, res: ReturnType<typeof runExtract>) => void) {
  const fx = buildFixture(variant)
  try {
    const res = runExtract({
      ABW_BOOK_DIR: fx.bookDir,
      ABW_OUT_ROOT: fx.outRoot,
      ABW_SOURCE_COMMIT: 'testcommit',
    })
    fn(fx, res)
  } finally {
    fx.cleanup()
  }
}

describe('extract-book 插图目录（v3.0 images/revised/）', () => {
  it('递归复制：扁平原图与子目录图都落到 public/，且不因目录报错', () => {
    withFixture('ok', (fx, res) => {
      expect(res.status, `脚本失败：${res.stderr?.slice(-800)}`).toBe(0)
      expect(existsSync(join(fx.outRoot, 'public/images/book/fig-flat.svg'))).toBe(true)
      expect(existsSync(join(fx.outRoot, 'public/images/book/revised/fig-revised.svg'))).toBe(true)
    })
  })

  it('路径改写保留子目录层级', () => {
    withFixture('ok', (fx, res) => {
      expect(res.status).toBe(0)
      const ch1 = JSON.parse(readFileSync(join(fx.outRoot, 'src/content/chapters/ch-1.json'), 'utf8')) as {
        blocks: { kind: string; src?: string }[]
      }
      const srcs = ch1.blocks.filter((b) => b.kind === 'figure').map((b) => b.src)
      expect(srcs).toContain('images/book/fig-flat.svg')
      expect(srcs).toContain('images/book/revised/fig-revised.svg')
    })
  })

  it('重复执行是幂等的（第二次不再复制）', () => {
    const fx = buildFixture('ok')
    try {
      const env = { ABW_BOOK_DIR: fx.bookDir, ABW_OUT_ROOT: fx.outRoot, ABW_SOURCE_COMMIT: 'testcommit' }
      const first = runExtract(env)
      expect(first.status, `首次失败：${first.stderr?.slice(-500)}`).toBe(0)
      const second = runExtract(env)
      expect(second.status, `二次失败：${second.stderr?.slice(-500)}`).toBe(0)
      expect(second.stdout).toContain('复制 0 张')
    } finally {
      fx.cleanup()
    }
  })

  it('图片引用缺失时 fail-fast（不产出断链产物）', () => {
    withFixture('missing-image', (_fx, res) => {
      expect(res.status).not.toBe(0)
      expect(`${res.stdout}${res.stderr}`).toContain('图片审计失败')
    })
  })
})

describe('extract-book 审计', () => {
  it('未识别节点依然 fail-fast（PLAN §4）', () => {
    withFixture('unknown-node', (_fx, res) => {
      expect(res.status).not.toBe(0)
      expect(`${res.stdout}${res.stderr}`).toContain('未识别节点')
    })
  })

  it('产物记录夹具指定的源提交号', () => {
    withFixture('ok', (fx, res) => {
      expect(res.status).toBe(0)
      const ch1 = JSON.parse(readFileSync(join(fx.outRoot, 'src/content/chapters/ch-1.json'), 'utf8')) as {
        sourceCommit: string
      }
      expect(ch1.sourceCommit).toBe('testcommit')
    })
  })
})
