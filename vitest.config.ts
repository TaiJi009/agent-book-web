import { defineConfig } from 'vitest/config'

// 内容契约测试跑在 node 环境；组件测试在文件头用 `// @vitest-environment jsdom` 切换
export default defineConfig({
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'node',
    reporters: ['default'],
  },
})
