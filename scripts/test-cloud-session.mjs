// Run against build:app output with Playwright installed (or BUDGETYAR_PLAYWRIGHT).
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const { chromium } = await import(process.env.BUDGETYAR_PLAYWRIGHT ? pathToFileURL(process.env.BUDGETYAR_PLAYWRIGHT).href : 'playwright')
const root = fileURLToPath(new URL('../playground/.output/public/', import.meta.url))
const types = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' }
const server = createServer(async (request, response) => {
  let path = new URL(request.url, 'http://localhost').pathname
  if (!extname(path)) path = path.replace(/\/$/, '') + '/index.html'
  const file = resolve(root, '.' + path)
  if (!file.startsWith(resolve(root) + sep)) { response.writeHead(403); response.end(); return }
  try {
    response.setHeader('Content-Type', types[extname(path)] || 'application/octet-stream')
    response.end(await readFile(file))
  } catch { response.writeHead(404); response.end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const channel = process.argv.find((arg) => arg.startsWith('--browser='))?.slice(10) || process.env.BUDGETYAR_TEST_BROWSER
const browser = await chromium.launch({ channel: channel || undefined, headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', acceptDownloads: true })
  context.setDefaultTimeout(15000)
  const origin = `http://127.0.0.1:${server.address().port}`
  const user = { id: 'test-account', username: 'test-user', fullName: 'Test User', createdAt: '2026-01-01' }
  const keys = { config: 'budgetyar-cloud-settings-v1', transactions: 'budgetyar-transactions-v1' }
  const local = [{ id: 1, type: 'expense', title: 'Local expense retained', amount: 25, date: '1405/01/01', category: 'other' }]
  const cloud = [{ id: 2, type: 'expense', title: 'Cloud expense', amount: 80, date: '1405/01/01', category: 'other' }]
  await context.addInitScript(({ keys, local, userId }) => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
    if (sessionStorage.getItem('cloud-test-fixture')) return
    localStorage.setItem(keys.config, JSON.stringify({ storageMode: 'local', version: 0, accountId: userId }))
    localStorage.setItem(keys.transactions, JSON.stringify(local))
    sessionStorage.setItem('cloud-test-fixture', '1')
  }, { keys, local, userId: user.id })
  let status = 200
  let authenticated = true
  let accountRequests = 0
  let uploads = 0
  let downloadRequests = 0
  await context.route('**/api/account', async route => {
    accountRequests++
    await route.fulfill({ status, json: status === 200 ? { authenticated, ...(authenticated ? { user } : {}) } : { error: 'Test connection unavailable' } })
  })
  await context.route('**/api/cloud-sync', async route => {
    if (route.request().method() === 'PUT') {
      uploads++
      const payload = route.request().postDataJSON()
      assert.equal(payload.expectedVersion, 0)
      assert.deepEqual(payload.data.transactions, local)
      await route.fulfill({ status: 409, json: { error: 'Conflict' } })
    } else {
      downloadRequests++
      await route.fulfill({ status: 200, json: { version: 5, data: {
        app: 'budgetyar', version: 1, transactions: cloud, categories: [{ key: 'other', label: 'Other', icon: 'x', color: '#fff' }], budgets: [],
      } } })
    }
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const storedTransactions = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), keys.transactions)
  await page.goto(origin + '/settings')
  await page.locator('.sidebar-user-card').waitFor()
  assert.equal(accountRequests, 1, 'Account UI and cloud startup must share one request')
  const selectLocal = page.getByRole('button', { name: /فقط این دستگاه/ })
  const selectCloud = page.getByRole('button', { name: /فضای ابری.*انتقال دلخواه/ })
  const send = page.getByRole('button', { name: /ارسال اطلاعات این دستگاه/ })
  await selectCloud.click()
  await send.click()
  await page.getByText('تعارض نسخهٔ ابری', { exact: false }).first().waitFor()
  assert.equal(await send.isDisabled(), true)
  assert.deepEqual(await storedTransactions(), local)

  await page.reload()
  await page.getByText('تعارض نسخهٔ ابری', { exact: false }).first().waitFor()
  assert.equal(await send.isDisabled(), true)
  assert.equal(uploads, 1)
  assert.equal(downloadRequests, 0, 'reload must not download over local data while a conflict is unresolved')
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: /پشتیبان نسخهٔ این دستگاه/ }).click()
  const stream = await (await pending).createReadStream()
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString()).transactions, local)
  await page.getByRole('button', { name: /دریافت اطلاعات ابری/ }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: /جایگزینی داده‌های فعلی/ }).click()
  await page.waitForFunction(({ key, id }) => JSON.parse(localStorage.getItem(key))?.[0]?.id === id, { key: keys.transactions, id: 2 })
  await send.waitFor()
  assert.equal(await send.isDisabled(), false)
  assert.deepEqual(await storedTransactions(), cloud)
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('budgetyar-backup-recovery-v1:test-account')).transactions), local)

  status = 503
  await selectLocal.click()
  await selectCloud.click()
  const retry = page.getByRole('button', { name: /تلاش دوباره برای اتصال/ })
  await retry.waitFor()
  assert.equal(await page.locator('.sidebar-user-card').count(), 1)
  assert.equal(await page.getByRole('link', { name: /ورود یا ساخت حساب/ }).count(), 0)
  status = 200
  authenticated = false
  await retry.click()
  await page.getByRole('link', { name: /ورود یا ساخت حساب/ }).waitFor()
  assert.equal(await page.locator('.sidebar-user-card').count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS: shared session, preserved conflict and backup, explicit download, offline and expired session states')
} finally {
  await browser.close()
  await new Promise(resolve => server.close(resolve))
}
