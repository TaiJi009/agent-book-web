/**
 * 书稿夹具：在临时目录里造一个“最小可用”的书稿仓库，
 * 用来驱动 scripts/extract-book.mjs，不依赖真实的私有书稿。
 *
 * 结构对齐上游：book/{introduction,chapter1..10,afterword}.md + book/images/**。
 * v3.0 起上游把插图放进 images/revised/ 子目录，所以夹具默认同时放一张扁平图和一张子目录图，
 * 这正是回归 `EISDIR` 崩溃的最小复现场景。
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

export type FixtureVariant = 'ok' | 'missing-image' | 'unknown-node'

export interface Fixture {
  bookDir: string
  outRoot: string
  cleanup: () => void
}

const CHAPTER_1 = (variant: FixtureVariant) => {
  const revisedRef =
    variant === 'missing-image' ? 'images/revised/not-there.svg' : 'images/revised/fig-revised.svg'
  const unknown = variant === 'unknown-node' ? '\n<div>原始 HTML 块</div>\n' : ''
  return `# 第 1 章 测试章

一段正文，用来确认段落能正常抽取。

![扁平插图](images/fig-flat.svg)

![修订插图](${revisedRef})

> **实验 1-1 ★★：示例实验**
> **实验目标**：验证夹具可被抽取。

## 第一节

小节正文，用来确认 toc 与锚点生成。
${unknown}`
}

const SIMPLE_CHAPTER = (n: number) => `# 第 ${n} 章 测试章 ${n}

正文段落 ${n}。
`

export function buildFixture(variant: FixtureVariant = 'ok'): Fixture {
  const bookDir = mkdtempSync(join(tmpdir(), 'abw-book-'))
  const outRoot = mkdtempSync(join(tmpdir(), 'abw-out-'))
  const md = join(bookDir, 'book')
  const images = join(md, 'images')
  mkdirSync(join(images, 'revised'), { recursive: true })

  writeFileSync(join(md, 'introduction.md'), '# 前言\n\n前言正文。\n')
  writeFileSync(join(md, 'afterword.md'), '# 后记\n\n后记正文。\n')
  for (let n = 1; n <= 10; n += 1) {
    writeFileSync(join(md, `chapter${n}.md`), n === 1 ? CHAPTER_1(variant) : SIMPLE_CHAPTER(n))
  }

  writeFileSync(join(images, 'fig-flat.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>')
  writeFileSync(
    join(images, 'revised', 'fig-revised.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>',
  )

  return {
    bookDir,
    outRoot,
    cleanup: () => {
      rmSync(bookDir, { recursive: true, force: true })
      rmSync(outRoot, { recursive: true, force: true })
    },
  }
}

/**
 * 实验库夹具：只造实验清单需要的结构
 *   chapter2/README.md（含三种路径写法：`dir/`、`dir/README.md#anchor`、同 id 多行）
 *   chapter2/real-proj/README.md + main.py
 *   chapter2/attention_visualization/README.md
 */
export function buildExperimentFixture(): Fixture {
  const bookDir = mkdtempSync(join(tmpdir(), 'abw-exp-book-'))
  const outRoot = mkdtempSync(join(tmpdir(), 'abw-exp-out-'))
  const ch2 = join(bookDir, 'chapter2')
  mkdirSync(join(ch2, 'real-proj'), { recursive: true })
  mkdirSync(join(ch2, 'attention_visualization'), { recursive: true })

  writeFileSync(
    join(ch2, 'README.md'),
    [
      '| 实验 | 项目 | 类型 | 摘要 |',
      '| --- | --- | --- | --- |',
      '| 2-8 | [状态栏注意力对照](attention_visualization/README.md#status-bar-comparison) | ✅ | 同一个 id 指向 README 小节锚点 |',
      '| 2-9 | [主项目](real-proj/) | ✅ | 主项目行 |',
      '| 2-9 | `对照表/` | 📖 | 同 id 的第二行，不应覆盖主项目 |',
      '',
    ].join('\n'),
  )
  writeFileSync(join(ch2, 'real-proj', 'README.md'), '# 主项目\n\n这是主项目的 README 正文。\n')
  writeFileSync(join(ch2, 'real-proj', 'main.py'), 'print("hello")\n')
  writeFileSync(join(ch2, 'attention_visualization', 'README.md'), '# 注意力\n\n## 状态栏\n\n锚点所在小节。\n')

  return {
    bookDir,
    outRoot,
    cleanup: () => {
      rmSync(bookDir, { recursive: true, force: true })
      rmSync(outRoot, { recursive: true, force: true })
    },
  }
}
