# 测试

## 四层

| 层 | 位置 | 说明 |
| --- | --- | --- |
| L1 内容契约 | `tests/content/` | 校验 `src/content/**` 的完整性：锚点唯一、图片可达、链接合法、题答配对、检索覆盖、规模基线 |
| L2 管线回归 | `tests/pipeline/` | 用 `fixtures/` 小样本验证 `scripts/*.mjs`：插图递归复制、路径改写、未知节点 fail-fast |
| L3 组件渲染 | `tests/ui/` | 关键组件与页面的渲染行为（jsdom） |
| L4 构建冒烟 | `tests/smoke/` | 直接检查 `dist/`：资源与图片是否真进了产物、章节分包是否齐 |

## 命令

- `npm run test` — 跑全部 vitest 用例
- `npm run smoke` — 构建产物冒烟（需先 `npm run build`）
- `npm run verify` — 门禁全流程：测试 → 类型检查与构建 → 冒烟

## 门禁

`git config core.hooksPath .githooks` 启用 pre-push 钩子，推送前自动跑 `npm run verify`；CI 同样跑这套。

内容规模在 `tests/baseline.json`：只允许上调，下调必须显式改基线并在 PR 描述里说明原因——这是防止“重跑管线悄悄丢内容”的唯一闸门。
