import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'./tests/e2e',
  timeout:30_000,
  expect:{timeout:10_000},
  retries:process.env.CI?1:0,
  reporter:process.env.CI?'github':'list',
  use:{launchOptions:process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{},baseURL:'http://127.0.0.1:5173',trace:'retain-on-failure',
    ...devices['Desktop Chrome']},
  webServer:[
    {command:'python -m backend.app',cwd:'..',
      url:'http://127.0.0.1:5000/api/health',reuseExistingServer:!process.env.CI,
      timeout:120_000},
    {command:'npm run dev',cwd:'.',url:'http://127.0.0.1:5173',
      reuseExistingServer:!process.env.CI,timeout:120_000}
  ]
});