import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import { defineConfig } from '@playwright/test'

const localEnv = new URL('./.env.smoke.local', import.meta.url)
if (existsSync(localEnv)) loadEnvFile(localEnv)
const pagesUrl = new URL(process.env.SMOKE_BASE_URL || 'https://ulianapucha.github.io/IELTSTrainer/')
pagesUrl.pathname = `${pagesUrl.pathname.replace(/\/+$/, '')}/`
// Отключает снимок дерева страницы в диагностике Playwright, включая значения полей входа.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1'

export default defineConfig({
  testDir: './smoke',
  testMatch: '**/*.smoke.js',
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 12_000 },
  reporter: [['list', { printSteps: true }], ['html', { open: 'never' }]],
  use: {
    baseURL: pagesUrl.href,
    browserName: 'chromium',
    viewport: { width: 1100, height: 900 },
    actionTimeout: 12_000,
    navigationTimeout: 25_000,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
})
