/**
 * Terminal Codex login behavior: rendering OAuth events, answering prompts,
 * and conducting pi-ai's login conversation without ever printing a secret.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Credential } from '@earendil-works/pi-ai'
import { CODEX_CATALOG_ID } from '../src/codex.ts'
import type { LoginModels, LoginTerminal } from '../src/codex-login.ts'
import { answerPrompt, renderEvent, renderPrompt, runCodexLogin } from '../src/codex-login.ts'

/** One fresh OAuth grant, as pi-ai's login would produce it. */
function grant(): Credential {
  return {
    type: 'oauth',
    access: 'access-token',
    refresh: 'refresh-token',
    expires: Date.now() + 3600_000,
    accountId: 'account-1',
  }
}

/** A terminal the test can read back after the login printed and asked. */
type ScriptedTerminal = LoginTerminal & { printed: string[]; asked: string[] }

/** A scripted terminal answering every question from a queue. */
function scriptedTerminal(answers: string[]): ScriptedTerminal {
  const printed: string[] = []
  const asked: string[] = []
  const queue = [...answers]
  return {
    printed,
    asked,
    question: (prompt) => {
      asked.push(prompt)
      const answer = queue.shift()
      assert.notEqual(answer, undefined, `terminal ran out of scripted answers for: ${prompt}`)
      return Promise.resolve(answer as string)
    },
    print: (line) => {
      printed.push(line)
    },
    signal: new AbortController().signal,
  }
}

describe('terminal login', () => {
  it('renders every pi-ai event with its URL and code, never a secret', () => {
    assert.deepEqual(renderEvent({ type: 'progress', message: 'Exchanging the code' }), [
      'Exchanging the code',
    ])
    assert.deepEqual(
      renderEvent({
        type: 'auth_url',
        url: 'https://auth.example/start',
        instructions: 'Approve in the tab',
      }),
      ['Approve in the tab', 'https://auth.example/start'],
    )
    assert.deepEqual(renderEvent({ type: 'auth_url', url: 'https://auth.example/plain' }), [
      'Open this page to continue signing in:',
      'https://auth.example/plain',
    ])
    const device = renderEvent({
      type: 'device_code',
      userCode: 'WXYZ-1234',
      verificationUri: 'https://device.example',
    })
    assert.ok(device.some((line) => line.includes('https://device.example')))
    assert.ok(device.some((line) => line.includes('WXYZ-1234')))
    assert.deepEqual(
      renderEvent({ type: 'info', message: 'Read this', links: [{ url: 'https://help.example' }] }),
      ['Read this https://help.example'],
    )
    assert.deepEqual(renderEvent({ type: 'info', message: 'Plain' }), ['Plain'])
  })

  it('answers a select by id, whether the human typed the number or the id', async () => {
    const methodPrompt = {
      type: 'select' as const,
      message: 'Select method:',
      options: [
        { id: 'browser', label: 'Browser login' },
        { id: 'device_code', label: 'Device code' },
      ],
    }
    const prompt = renderPrompt(methodPrompt)
    assert.ok(prompt.options !== undefined)
    await assert.equal(await answerPrompt(scriptedTerminal(['2']), methodPrompt), 'device_code')
    await assert.equal(await answerPrompt(scriptedTerminal(['browser']), methodPrompt), 'browser')
    await assert.rejects(
      () =>
        answerPrompt(scriptedTerminal(['7']), {
          type: 'select',
          message: 'Select method:',
          options: [{ id: 'browser', label: 'Browser login' }],
        }),
      /answer the prompt/,
    )
  })
})

describe('terminal login conversation', () => {
  it('passes text answers through with their placeholder hint', async () => {
    const terminal = scriptedTerminal(['pasted-code'])
    const answer = await answerPrompt(terminal, {
      type: 'manual_code',
      message: 'Paste the code',
      placeholder: 'http://localhost:1455/auth/callback',
    })
    assert.equal(answer, 'pasted-code')
    assert.ok(terminal.asked[0].includes('http://localhost:1455/auth/callback'))
  })

  it('conducts the login against pi-ai’s own conversation and prints no secret', async () => {
    const seen: { providerId?: string; type?: string } = {}
    const terminal = scriptedTerminal(['2'])
    const models: LoginModels = {
      setProvider: () => {},
      login: async (providerId, type, interaction) => {
        seen.providerId = providerId
        seen.type = type
        const choice = await interaction.prompt({
          type: 'select',
          message: 'Select OpenAI Codex login method:',
          options: [
            { id: 'browser', label: 'Browser' },
            { id: 'device_code', label: 'Device' },
          ],
        })
        assert.equal(choice, 'device_code')
        interaction.notify({
          type: 'device_code',
          userCode: 'WXYZ-1234',
          verificationUri: 'https://device.example',
        })
        return grant()
      },
    }
    await runCodexLogin(models, { id: CODEX_CATALOG_ID }, terminal)
    assert.deepEqual(seen, { providerId: CODEX_CATALOG_ID, type: 'oauth' })
    assert.ok(terminal.printed.some((line) => line.includes('WXYZ-1234')))
    assert.ok(terminal.printed.some((line) => line.includes('Signed in')))
    for (const line of terminal.printed) {
      assert.ok(!line.includes('access-token'), 'output must never carry the access token')
      assert.ok(!line.includes('refresh-token'), 'output must never carry the refresh token')
    }
  })
})
