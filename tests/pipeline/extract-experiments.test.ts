/**
 * L2 管线回归：extract-experiments 的路径解析与同 id 覆盖问题
 *
 * 上游实验清单表有两种坑：
 *   1. 链接指向 README 的小节锚点（`attention_visualization/README.md#status-bar-comparison`），
 *      以前会被当成目录 → 详情页空白（线上实验 2-8 就是空白）
 *   2. 同一个实验 id 在“外部基准对照表”里再出现若干行，旧逻辑让后出现的行覆盖主项目
 *      → 实验 7-2 详情指向不存在的 `chapter7/android_world`
 */
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { buildExperimentFixture } from './helpers/fixture'

const ROOT = resolve(import.meta.dirname, '../..')

function runExtractExperiments(fx: ReturnType<typeof buildExperimentFixture>) {
  return spawnSync('node', ['scripts/extract-experiments.mjs'], {
    cwd: ROOT,
    env: { ...process.env, ABW_BOOK_DIR: fx.bookDir, ABW_OUT_ROOT: fx.outRoot, ABW_SOURCE_COMMIT: 'testcommit' },
    encoding: 'utf8',
    timeout: 180_000,
  })
}

describe('extract-experiments 路径解析', () => {
  it('README 小节锚点链接归一成项目目录，详情可抽出', () => {
    const fx = buildExperimentFixture()
    try {
      const res = runExtractExperiments(fx)
      expect(res.status, `脚本失败：${res.stderr?.slice(-800)}`).toBe(0)
      const indexPath = join(fx.outRoot, 'src/content/experiments/index.json')
      expect(existsSync(indexPath)).toBe(true)
      const idx = JSON.parse(readFileSync(indexPath, 'utf8')) as { experiments: { id: string; path?: string | null }[] }
      const e28 = idx.experiments.find((e) => e.id === '2-8')
      expect(e28?.path).toBe('chapter2/attention_visualization')
      const detail = JSON.parse(
        readFileSync(join(fx.outRoot, 'src/content/experiments/exp-2-8.json'), 'utf8'),
      ) as { readme: unknown[] }
      expect(detail.readme.length).toBeGreaterThan(0)
    } finally {
      fx.cleanup()
    }
  })

  it('同 id 多行时保留首行主项目，不被后面的对照行覆盖', () => {
    const fx = buildExperimentFixture()
    try {
      const res = runExtractExperiments(fx)
      expect(res.status).toBe(0)
      const idx = JSON.parse(
        readFileSync(join(fx.outRoot, 'src/content/experiments/index.json'), 'utf8'),
      ) as { experiments: { id: string; path?: string | null; name?: string }[] }
      const e29 = idx.experiments.find((e) => e.id === '2-9')
      expect(e29?.path).toBe('chapter2/real-proj')
      const detail = JSON.parse(
        readFileSync(join(fx.outRoot, 'src/content/experiments/exp-2-9.json'), 'utf8'),
      ) as { readme: unknown[]; codeFiles: { path: string }[] }
      expect(detail.readme.length).toBeGreaterThan(0)
      expect(detail.codeFiles.map((c) => c.path)).toContain('main.py')
    } finally {
      fx.cleanup()
    }
  })
})

describe('extract-experiments 跨文件 .md 链接', () => {
  it('指向书稿章节的 .md 锚点 → 站内章节路由；项目内 .md → 上游深链', () => {
    const fx = buildExperimentFixture()
    try {
      // 章节 JSON 由 extract-book 先产出，这里预置一个最小版本供锚点反查
      const chaptersDir = join(fx.outRoot, 'src/content/chapters')
      mkdirSync(chaptersDir, { recursive: true })
      writeFileSync(
        join(chaptersDir, 'ch-2.json'),
        JSON.stringify({
          slug: '2',
          blocks: [
            { kind: 'heading', depth: 2, id: 'h-2-1', text: '第一章标题' },
            { kind: 'heading', depth: 2, id: 'h-2-2', text: '状态栏对比' },
          ],
        }),
      )
      // 在夹具 README 里追加两类跨文件链接
      const readme = join(fx.bookDir, 'chapter2/real-proj/README.md')
      writeFileSync(
        readme,
        '# 主项目\n\n[回章节](../../book/chapter2.md#状态栏对比) [训练报告](TRAINING_REPORT.md#cond-step)\n',
      )
      const res = runExtractExperiments(fx)
      expect(res.status, `脚本失败：${res.stderr?.slice(-800)}`).toBe(0)
      const detail = JSON.parse(
        readFileSync(join(fx.outRoot, 'src/content/experiments/exp-2-9.json'), 'utf8'),
      ) as { readme: { c?: { t?: string; href?: string; ext?: boolean }[] }[] }
      const links = detail.readme.flatMap((b) => b.c ?? []).filter((n) => n.t === 'a')
      const chapter = links.find((l) => (l.href ?? '').startsWith('#/chapter/'))
      expect(chapter?.href).toBe('#/chapter/2#h-2-2')
      expect(chapter?.ext).toBe(false)
      const upstream = links.find((l) => (l.href ?? '').includes('TRAINING_REPORT.md'))
      expect(upstream?.href).toBe(
        'https://github.com/bojieli/ai-agent-book/blob/main/chapter2/real-proj/TRAINING_REPORT.md#cond-step',
      )
      expect(upstream?.ext).toBe(true)
    } finally {
      fx.cleanup()
    }
  })
})
