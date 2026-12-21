/**
 * Interactive login flow specs: device codes, prompt types, withdrawal races,
 * cancellation, and storage verification against a scripted UI.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLoginCommand, DEFAULT_LOGIN_COMMAND_NAME } from '../src/login-command.ts'
import {
  FakeUi,
  loginInvocation,
  makeLoginHost,
  pickerLabel,
  picks,
  types,
  waitsForWithdrawal,
} from './login-command-fixture.ts'

test('holds a device code open and withdraws the question when the flow settles', async () => {
  const seen: { aborted?: boolean } = {}
  const ui = new FakeUi([waitsForWithdrawal(seen)])
  const { host } = makeLoginHost(ui, {
    login: async (_choice, interaction) => {
      interaction.notify({
        type: 'device_code',
        userCode: 'ABCD-EFGH',
        verificationUri: 'https://example.test/device',
      })
      await new Promise((resolve) => setTimeout(resolve, 10))
    },
  })
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation('openai-codex'),
  )
  assert.equal(result.kind, 'success')
  const detail = ui.questions[0]?.detail ?? ''
  assert.match(detail, /ABCD-EFGH/)
  assert.match(detail, /https:\/\/example\.test\/device/)
  assert.equal(seen.aborted, true, 'the code question outlived the sign-in')
})

test('answers a select prompt with the option id the label names', async () => {
  const ui = new FakeUi([pickerLabel(new FakeUi([]), 'Device code')])
  const answered: string[] = []
  const { host } = makeLoginHost(ui, {
    login: async (_choice, interaction) => {
      answered.push(
        await interaction.prompt({
          type: 'select',
          message: 'How do you want to sign in?',
          options: [
            { id: 'browser', label: 'Browser' },
            { id: 'device_code', label: 'Device code' },
          ],
        }),
      )
    },
  })
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation('openai-codex'),
  )
  assert.equal(result.kind, 'success')
  assert.deepEqual(answered, ['device_code'])
})

test('returns typed text and declares a secret by its question id', async () => {
  const ui = new FakeUi([types('prompt:secret', 'sk-test-key')])
  const answered: string[] = []
  const { host } = makeLoginHost(ui, {
    login: async (_choice, interaction) => {
      answered.push(await interaction.prompt({ type: 'secret', message: 'Paste the API key' }))
    },
  })
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation('anthropic key'),
  )
  assert.equal(result.kind, 'success', result.kind === 'error' ? result.text : '')
  assert.deepEqual(answered, ['sk-test-key'])
  assert.equal(ui.questions[0]?.id, 'prompt:secret')
  assert.match(ui.questions[0]?.detail ?? '', /sent only to this provider/)
})

test('answers a plain prompt under the id that declares nothing', async () => {
  const ui = new FakeUi([types('prompt', 'a value anyone may read')])
  const answered: string[] = []
  const { host } = makeLoginHost(ui, {
    login: async (_choice, interaction) => {
      answered.push(await interaction.prompt({ type: 'text', message: 'Which workspace?' }))
    },
  })
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation('anthropic key'),
  )
  assert.equal(result.kind, 'success', result.kind === 'error' ? result.text : '')
  assert.deepEqual(answered, ['a value anyone may read'])
  assert.equal(ui.questions[0]?.id, 'prompt')
})

test('lets a browser callback win the manual-code race', async () => {
  const controller = new AbortController()
  const ui = new FakeUi([waitsForWithdrawal({})])
  const outcome: string[] = []
  const { host } = makeLoginHost(ui, {
    login: async (_choice, interaction) => {
      setTimeout(() => {
        controller.abort()
      }, 5)
      try {
        await interaction.prompt({
          type: 'manual_code',
          message: 'Paste the code',
          signal: controller.signal,
        })
        outcome.push('answered')
      } catch {
        outcome.push('withdrawn')
      }
    },
  })
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation('openai-codex'),
  )
  assert.equal(result.kind, 'success')
  assert.deepEqual(outcome, ['withdrawn'])
})

test('cancels the attempt when the human picks Cancel on the code question', async () => {
  const ui = new FakeUi([
    (request) => {
      const labels = (request.questions[0]?.options ?? []).map((option) => option.label)
      return picks(
        request.questions[0]?.id ?? '',
        labels.includes('Cancel') ? 'Cancel' : (labels[0] ?? ''),
      )
    },
  ])
  const { host } = makeLoginHost(ui, {
    login: async (_choice, interaction) => {
      interaction.notify({
        type: 'device_code',
        userCode: 'WXYZ-1234',
        verificationUri: 'https://example.test/device',
      })
      await new Promise((_, reject) => {
        interaction.signal?.addEventListener(
          'abort',
          () => {
            reject(new Error('aborted'))
          },
          { once: true },
        )
      })
    },
  })
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation('openai-codex'),
  )
  assert.equal(result.kind, 'error')
  assert.match(result.text, /was cancelled/)
})

test('reports a cancelled picker instead of starting a flow', async () => {
  const ui = new FakeUi([
    () => {
      throw new Error('ASK_ABORTED')
    },
  ])
  const { host, logins } = makeLoginHost(ui)
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation(''),
  )
  assert.equal(result.kind, 'error')
  assert.match(result.text, /no provider was picked/)
  assert.equal(logins.length, 0)
})

test('refuses to call a sign-in done when nothing was stored', async () => {
  const ui = new FakeUi([])
  const { host } = makeLoginHost(ui, { persist: false })
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation('openai-codex'),
  )
  assert.equal(result.kind, 'error')
  assert.match(result.text, /stored no credential/)
})
