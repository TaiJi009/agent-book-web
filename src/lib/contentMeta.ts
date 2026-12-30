/**
 * 内容版本信息：站点展示的“这份教材来自书稿的哪个提交”
 *
 * 内容 JSON 由 scripts/extract-book.mjs 生成，每章都带 sourceCommit；
 * 取任意一章即可（同一次构建里全部一致）。这里不写死版本号，
 * 而是把锚点提交暴露出来，并给出与书稿 main 的 compare 链接，
 * 让读者自己能判断这份内容离最新版有多远。
 */
import chIntro from '../content/chapters/ch-intro.json'

const BOOK_REPO = 'https://github.com/bojieli/ai-agent-book'

/** 书稿提交短哈希（7 位），如 2531d2b5 */
export const contentCommit: string = (chIntro as { sourceCommit?: string }).sourceCommit ?? 'unknown'

/** 内容锚点的可点击链接：直接看“这份内容和书稿 main 的差异” */
export const contentCompareUrl = `${BOOK_REPO}/compare/${contentCommit}...main`

/** 书稿仓库主页（许可证、Issue 都在这） */
export const bookRepoUrl = BOOK_REPO
