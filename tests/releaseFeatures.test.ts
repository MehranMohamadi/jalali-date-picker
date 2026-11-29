import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import adviceHandler from '../api/financial-advice'
import { handleAccountRequest } from '../src/server/accountApi'
import { handleBillingRequest } from '../src/server/billingApi'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('release feature gates', () => {
  it('blocks direct AI, billing and MCP requests before forwarding anything when flags are off', async () => {
    vi.stubEnv('BUDGETYAR_ENABLE_AI_ADVICE', '')
    vi.stubEnv('BUDGETYAR_ENABLE_PRO', '')
    vi.stubEnv('BUDGETYAR_ENABLE_MCP', '')
    vi.stubEnv('BUDGETYAR_BACKEND_URL', 'https://backend.example.test')
    vi.stubEnv('BUDGETYAR_API_TOKEN', 'a'.repeat(32))
    vi.stubEnv('GAPGPT_API_KEY', 'configured')
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const request = {
      method: 'POST', origin: 'https://app.example.test', host: 'app.example.test',
      secure: true, cookie: `budgetyar_account_session=${'b'.repeat(64)}`,
    }
    const response = { statusCode: 200, setHeader: vi.fn(), end: vi.fn() }
    await adviceHandler({ method: 'POST' } as IncomingMessage, response as unknown as ServerResponse)
    expect(response.statusCode).toBe(404)
    expect((await handleBillingRequest({ ...request, body: '{}' })).status).toBe(404)
    expect((await handleAccountRequest({ ...request, body: '{"action":"mcp_tokens_list"}' })).status).toBe(404)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('blocks payment writes in Vercel production even when the Pro flag is on', async () => {
    vi.stubEnv('BUDGETYAR_ENABLE_PRO', '1')
    vi.stubEnv('VERCEL_ENV', 'production')
    expect((await handleBillingRequest({ method: 'POST', body: '{"action":"start-test"}' })).status).toBe(404)
  })
})
