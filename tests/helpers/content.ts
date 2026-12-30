/**
 * 内容产物读取工具：所有测试都从 src/content 的 JSON 出发，
 * 不依赖书稿仓库（书稿是私有仓库，CI 拿不到）。
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { join, resolve, relative } from 'node:path'

export const ROOT = resolve(import.meta.dirname, '../..')

export const readJson = <T = unknown>(p: string): T =>
  JSON.parse(readFileSync(join(ROOT, p), 'utf8')) as T

export const fileExists = (p: string) => existsSync(join(ROOT, p))

export const CH_SLUGS = ['intro', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'outro'] as const

export type Block = Record<string, unknown> & { kind?: string }

export interface Chapter {
  slug: string
  title: string
  sourceCommit?: string
  blocks: Block[]
  toc: { id: string; depth: number; text: string }[]
  experiments: { id: string; title?: string; stars?: number }[]
  questions?: Block[]
  cjkChars?: number
}

export const chapterDir = (locale: 'zh' | 'en') =>
  locale === 'zh' ? 'src/content/chapters' : 'src/content/en/chapters'

export function loadChapters(locale: 'zh' | 'en'): Chapter[] {
  const dir = chapterDir(locale)
  const files = readdirSync(join(ROOT, dir)).filter((f) => f.endsWith('.json'))
  return files.map((f) => readJson<Chapter>(join(dir, f)))
}

/** 深度遍历任意 JSON 结构，收集指定谓词命中的节点 */
export function collect(node: unknown, hit: (n: Record<string, unknown>) => boolean, out: Record<string, unknown>[] = []) {
  if (Array.isArray(node)) {
    for (const v of node) collect(v, hit, out)
  } else if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown>
    if (hit(obj)) out.push(obj)
    for (const v of Object.values(obj)) collect(v, hit, out)
  }
  return out
}

/** 章节 JSON 里所有图片的 src（figure 块与行内 image 节点） */
export function collectImageSrcs(ch: Chapter): string[] {
  return collect(ch, (n) => typeof n.src === 'string' && (n.src as string).startsWith('images/')).map(
    (n) => n.src as string,
  )
}

/** 章节 JSON 里所有站内链接的 href */
export function collectInternalHrefs(ch: Chapter): string[] {
  return collect(ch, (n) => typeof n.href === 'string' && (n.href as string).startsWith('#/')).map(
    (n) => n.href as string,
  )
}

export function countFiles(dir: string): number {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return 0
  let n = 0
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    const p = join(abs, entry.name)
    if (entry.isDirectory()) n += countFiles(relative(ROOT, p))
    else if (statSync(p).isFile()) n += 1
  }
  return n
}
