/** Shared SSE fetch capture helper for service-tier wire serialization specs. */

import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { zstdDecompressSync } from 'node:zlib'

const AUTH_CLAIM = 'https://api.openai.com/auth'

/** Build a synthetic JWT carrying the ChatGPT account claim required by Codex wire dispatch. */
export function mockCodexAccessToken(accountId: string): string {
  return [
    'header',
    Buffer.from(JSON.stringify({ [AUTH_CLAIM]: { chatgpt_account_id: accountId } })).toString(
      'base64url',
    ),
    'signature',
  ].join('.')
}

/** Intercept global fetch, assert auth/headers, decode optional zstd bodies, and record JSON payloads. */
export function captureTierRequests(
  t: TestContext,
  options: {
    bearer: string
    response: string
    header?: readonly [string, string]
    decompressZstd?: boolean
  },
): Record<string, unknown>[] {
  const payloads: Record<string, unknown>[] = []
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init)
    assert.equal(request.headers.get('authorization'), `Bearer ${options.bearer}`)
    if (options.header !== undefined)
      assert.equal(request.headers.get(options.header[0]), options.header[1])
    if (options.decompressZstd === true) {
      const body = Buffer.from(await request.arrayBuffer())
      const decoded =
        request.headers.get('content-encoding') === 'zstd' ? zstdDecompressSync(body) : body
      payloads.push(JSON.parse(decoded.toString()) as Record<string, unknown>)
    } else {
      payloads.push((await request.json()) as Record<string, unknown>)
    }
    return new Response(options.response, { headers: { 'content-type': 'text/event-stream' } })
  })
  return payloads
}
