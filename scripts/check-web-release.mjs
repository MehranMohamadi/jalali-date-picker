import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const [input, flag] = process.argv.slice(2)
if (!input || (flag && flag !== '--static')) {
  throw new Error('Usage: node scripts/check-web-release.mjs <web origin> [--static]')
}
const { origin, protocol } = new URL(input)
assert.ok(protocol === 'https:' || protocol === 'http:')

async function get(path, redirect = 'manual') {
  const response = await fetch(new URL(path, origin), {
    redirect,
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  })
  return response
}

async function json(path, statuses = [200]) {
  const response = await get(path)
  assert.ok(statuses.includes(response.status), `${path}: unexpected HTTP ${response.status}`)
  assert.match(response.headers.get('content-type') ?? '', /application\/json/i, `${path}: expected JSON`)
  return response.json()
}

const version = await json('/version.json')
const shell = await json('/application-shell.json')
assert.ok(version.buildId && version.version)
assert.equal(shell.buildId, version.buildId)
assert.equal(shell.version, version.version)

for (const [file, text] of [
  ['/index.html', 'جیب‌طلا'],
  ['/settings/index.html', 'دربارهٔ جیب‌طلا'],
  ['/privacy/index.html', 'حریم خصوصی جیب‌طلا'],
  ['/terms/index.html', 'شرایط استفاده از نسخهٔ آزمایشی'],
  ['/support/index.html', 'گزارش خطا'],
]) {
  const asset = shell.manifest.find(({ url }) => url === file)
  assert.ok(asset?.sha256, `missing update asset ${file}`)
  const response = await get(file, 'follow')
  assert.equal(new URL(response.url).origin, origin, file)
  assert.equal(response.status, 200, file)
  const bytes = Buffer.from(await response.arrayBuffer())
  assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256, `content hash mismatch at ${file}`)
  assert.ok(bytes.toString('utf8').includes(text), `expected content missing at ${file}`)
}

if (flag !== '--static') {
  const page = await get('/')
  assert.match(page.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/)
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff')
  const metadata = await get('/version.json')
  assert.match(metadata.headers.get('cache-control') ?? '', /no-store/i)
  const unknown = await get('/api/budgetyar-route-that-does-not-exist')
  assert.equal(unknown.status, 404, 'unknown API path must not use the app shell fallback')
  await json('/api/account', [200, 401, 503])
  await json('/api/billing', [404])
  await json('/api/financial-advice', [404])
}
console.log(`PASS: release ${version.version} build ${version.buildId}${flag ? ' (static assets)' : ' (assets and beta API gates)'}`)
