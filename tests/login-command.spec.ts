/**
 * The sign-in command against fakes: route discovery, status reporting,
 * method selection, and CommandRuntime registration.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import type { CommandDefinition } from '@deepseek-ai/dsh-commands'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import { createLoginCommand, DEFAULT_LOGIN_COMMAND_NAME } from '../src/login-command.ts'
import type { DeclaredReference, LoginAuthType } from '../src/login-contract.ts'
import {
  FakeUi,
  loginInvocation,
  makeLoginHost,
  pickerLabel,
  picks,
} from './login-command-fixture.ts'
import { must } from './must.ts'

/** The registry knows the agent contract; deriving it keeps this suite free of a host dependency. */
type AgentHandle = Parameters<CommandRuntime['list']>[0]

test('asks for a provider and runs the pick through pi-ai', async () => {
  const ui = new FakeUi([pickerLabel(new FakeUi([]), 'ChatGPT (Codex)')])
  const { host, logins, stored } = makeLoginHost(ui)
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation(''),
  )
  assert.equal(result.kind, 'success')
  assert.match(
    result.kind === 'success' ? (result.text ?? '') : '',
    /Signed in to ChatGPT \(Codex\)/,
  )
  assert.deepEqual(
    logins.map((choice) => [choice.providerId, choice.authType]),
    [['openai-codex', 'oauth']],
  )
  assert.equal(stored.get('openai-codex'), 'oauth')
})

test('says when the sign-in had to declare the route, because the settings file changed for them', async () => {
  const ui = new FakeUi([pickerLabel(new FakeUi([]), 'ChatGPT (Codex)')])
  const { host } = makeLoginHost(ui, { route: 'declared' })
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation(''),
  )
  assert.match(
    result.kind === 'success' ? (result.text ?? '') : '',
    /added to the llm-pi-ai settings/,
  )
})

test('says when nothing can serve the provider instead of promising a route', async () => {
  const ui = new FakeUi([pickerLabel(new FakeUi([]), 'ChatGPT (Codex)')])
  const { host } = makeLoginHost(ui, { route: 'unavailable' })
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation(''),
  )
  assert.match(result.kind === 'success' ? (result.text ?? '') : '', /mount an llm-pi-ai service/)
})

test('disambiguates a provider that offers both a subscription and a key, naming each method once', async () => {
  const ui = new FakeUi([
    (request) => {
      const labels = (request.questions[0]?.options ?? []).map((option) => option.label)
      assert.deepEqual(labels, [
        'ChatGPT (Codex)',
        'Anthropic (Claude Pro/Max)',
        'Anthropic API key',
      ])
      return picks(request.questions[0]?.id ?? '', 'Anthropic API key')
    },
  ])
  const { host, logins } = makeLoginHost(ui)
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation(''),
  )
  assert.equal(result.kind, 'success')
  assert.deepEqual(
    logins.map((choice) => [choice.providerId, choice.authType]),
    [['anthropic', 'api_key']],
  )
})

test('skips the picker when the input names a provider, and the method word chooses', async () => {
  const ui = new FakeUi([])
  const { host, logins } = makeLoginHost(ui)
  const command = createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME)
  await command.handler(loginInvocation('anthropic key'))
  await command.handler(loginInvocation('anthropic'))
  assert.equal(ui.questions.length, 0)
  assert.deepEqual(
    logins.map((choice) => choice.authType),
    ['api_key', 'oauth'],
  )
})

test('refuses an unknown provider without starting a flow', async () => {
  const ui = new FakeUi([])
  const { host, logins } = makeLoginHost(ui)
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation('nope'),
  )
  assert.equal(result.kind, 'error')
  assert.match(result.text, /no sign-in named "nope"/)
  assert.match(result.text, /openai-codex, anthropic/)
  assert.equal(logins.length, 0)
})

test('reports what is stored per provider', async () => {
  const ui = new FakeUi([])
  const { host } = makeLoginHost(ui, {
    stored: new Map<string, LoginAuthType>([['openai-codex', 'oauth']]),
  })
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation('status'),
  )
  const text = result.kind === 'success' ? (result.text ?? '') : ''
  assert.match(text, /ChatGPT \(Codex\) — signed in \(oauth\)/)
  assert.match(text, /Anthropic — not signed in/)
})

test('reports a declared route reference as what that provider authenticates with', async () => {
  const ui = new FakeUi([])
  const { host } = makeLoginHost(ui, {
    stored: new Map<string, LoginAuthType>([['openai-codex', 'oauth']]),
    references: new Map<string, DeclaredReference>([
      ['anthropic', { ref: 'ANTHROPIC_API_KEY', source: 'file' }],
    ]),
  })
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation('status'),
  )
  const text = result.kind === 'success' ? (result.text ?? '') : ''
  assert.match(text, /Anthropic — API key ANTHROPIC_API_KEY \(set from file\)/)
  assert.match(text, /ChatGPT \(Codex\) — signed in \(oauth\)/)
})

test('names a declared route reference nothing supplies, because that route cannot authenticate', async () => {
  const ui = new FakeUi([])
  const { host } = makeLoginHost(ui, {
    references: new Map<string, DeclaredReference>([['anthropic', { ref: 'ANTHROPIC_API_KEY' }]]),
  })
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation('status'),
  )
  const text = result.kind === 'success' ? (result.text ?? '') : ''
  assert.match(text, /Anthropic — API key ANTHROPIC_API_KEY \(not set\)/)
})

test('offers no sign-in when the composition mounts none', async () => {
  const ui = new FakeUi([])
  const { host } = makeLoginHost(ui, { choices: [] })
  const result = await createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME).handler(
    loginInvocation(''),
  )
  assert.equal(result.kind, 'error')
  assert.match(result.text, /no provider with an interactive sign-in/)
})

test('keeps sign-in input out of the session log', () => {
  const ui = new FakeUi([])
  const { host } = makeLoginHost(ui)
  const definition: CommandDefinition = createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME)
  assert.equal(definition.recordInput, false)
  assert.ok(definition.description.length > 0)
})

test('registers, lists, and resolves through CommandRuntime', async () => {
  const ctx = new Context()
  const fiber = await ctx.plugin(CommandRuntime)
  try {
    const ui = new FakeUi([])
    const { host } = makeLoginHost(ui)
    const dispose = ctx.commands.register(createLoginCommand(host, DEFAULT_LOGIN_COMMAND_NAME))
    const agent = { id: 'agent-test' } as unknown as AgentHandle

    const listed = ctx.commands
      .list(agent)
      .find((descriptor) => descriptor.name === DEFAULT_LOGIN_COMMAND_NAME)
    assert.notEqual(listed, undefined)
    assert.ok(must(listed).description.length > 0)
    assert.ok((must(listed).input?.hint ?? '').length > 0)

    const found = ctx.commands.find(agent, DEFAULT_LOGIN_COMMAND_NAME)
    assert.notEqual(found, undefined)
    const result = await must(found).handler(loginInvocation('openai-codex'))
    assert.equal(result.kind, 'success')

    dispose()
    assert.equal(ctx.commands.find(agent, DEFAULT_LOGIN_COMMAND_NAME), undefined)
  } finally {
    await fiber.dispose()
  }
})
