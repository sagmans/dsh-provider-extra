/** Codec, stock gateway Remote facade, and browser VM bundle isolation checks. */

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { type TestContext, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'
import type { Context } from '@deepseek-ai/cordis'
import { apply } from '../src/client/index.ts'
import { TIER_CONTRIBUTION, TIER_DEFAULT } from '../src/client/tier-contract.ts'
import { must } from './must.ts'
import {
  CLIENT_CHOICES,
  CLIENT_ROUTE,
  CLIENT_SESSION,
  type ClientCommand,
  settle,
} from './tier-client-fixture.ts'

const ROOT = new URL('../', import.meta.url)
/** Gateway export subpath whose browser bundle is the stock Remote facade. */
const GATEWAY_CLIENT_EXPORT = './client'

interface GatewayCall {
  endpoint: string
  args: Record<string, unknown>
  signal: AbortSignal
}

/** Load the host gateway browser bundle in an isolated VM context. */
async function loadGatewayHost() {
  const local = createRequire(import.meta.url)
  const cli = createRequire(local.resolve('@deepseek-ai/dsh/package.json'))
  const host = createRequire(cli.resolve('@deepseek-ai/dsh-web-app'))
  const cordis = await import(pathToFileURL(host.resolve('@deepseek-ai/cordis')).href)
  const { default: Registry } = await import(
    pathToFileURL(host.resolve('@deepseek-ai/dsh-typert-registry')).href
  )
  let gateway:
    | {
        factory(require: (id: string) => unknown): {
          inject: string[]
          apply: (ctx: Context) => void
        }
      }
    | undefined
  // The browser bundle is the facade a restricted client loads. Since 0.2.1 the
  // client export also carries a node condition, which a Node resolve would pick,
  // so the browser target is read from the package's own export map.
  const gatewayManifest = host.resolve('@deepseek-ai/dsh-api-gateway/package.json')
  const { exports: gatewayExports } = JSON.parse(readFileSync(gatewayManifest, 'utf8')) as {
    exports: Record<string, { browser: string }>
  }
  const artifact = readFileSync(
    new URL(gatewayExports[GATEWAY_CLIENT_EXPORT].browser, pathToFileURL(gatewayManifest)),
    'utf8',
  )
  runInNewContext(artifact, {
    AbortController,
    AbortSignal,
    console,
    crypto,
    window: {
      __ModuleLoader__: {
        load(value: typeof gateway) {
          gateway = value
        },
      },
    },
  })
  const runtime = must(gateway).factory((id) => {
    assert.equal(id, '@deepseek-ai/cordis')
    return cordis
  })
  return { cordis, Registry, runtime }
}

/** Compose the host registry, Remote gateway facade, and mocked shell services. */
async function mountGatewayContext(t: TestContext) {
  const { cordis, Registry, runtime } = await loadGatewayHost()
  const ctx: Context = new cordis.Context()
  const calls: GatewayCall[] = []
  let command: ClientCommand | undefined
  const directory = {
    async load() {
      return { current: CLIENT_ROUTE, routable: true }
    },
    store: {
      getSnapshot: () => ({ current: CLIENT_ROUTE, routable: true }),
      subscribe: () => () => {},
    },
  }
  ctx.provide('connection', {
    registerGenerationSource: () => () => {},
    start: () => ({ stop() {} }),
    rpc: {
      open() {},
      async call(
        _path: string,
        endpoint: string,
        payload: { args: Record<string, unknown> },
        signal: AbortSignal,
      ) {
        calls.push({ endpoint, args: { ...payload.args }, signal })
        return {
          ok: true,
          value: endpoint.endsWith('/describe') ? { choices: CLIENT_CHOICES } : undefined,
        }
      },
    },
  } as never)
  ctx.provide('commandUi', {
    register(value: ClientCommand) {
      command = value
      return () => {
        command = undefined
      }
    },
    dismiss() {},
  } as never)
  ctx.provide('modelDirectories', { directoryFor: () => directory } as never)
  ctx.provide('sessions', { subagentAddress: () => undefined } as never)
  const registry = await ctx.plugin(Registry)
  const facade = await ctx.plugin(runtime)
  // A root-context call bypasses Cordis dependency checks and cannot catch browser regressions.
  const client = await ctx.plugin(apply)
  t.after(async () => {
    await facade.dispose()
    await registry.dispose()
  })
  await settle()
  return { ctx, calls, client, getCommand: () => command }
}

test('strict codecs reject malformed arguments and response fields', () => {
  const [describe, select] = TIER_CONTRIBUTION.descriptors
  for (const value of [undefined, null, '', '   ', 7, {}, []])
    assert.throws(() => describe.parameters[0].codec.create().parse(value))
  for (const value of [null, 3, '', 'fast', {}])
    assert.throws(() => select.parameters[2].codec.create().parse(value))
  assert.equal(select.parameters[2].codec.create().parse(undefined), undefined)
  for (const value of [
    null,
    [],
    {},
    { choices: [], secret: true },
    { choices: [{ id: 'priority', name: 'Fast' }] },
    { choices: CLIENT_CHOICES, current: 'fast' },
    { choices: [], current: 'priority' },
    { choices: [...CLIENT_CHOICES, CLIENT_CHOICES[0]] },
  ]) {
    assert.throws(() => describe.result.create().parse(value))
  }
  assert.deepEqual(
    describe.result.create().parse({ choices: CLIENT_CHOICES, current: 'priority' }),
    {
      choices: CLIENT_CHOICES,
      current: 'priority',
    },
  )
  assert.throws(() => select.result.create().parse({ saved: true }))
})

test('stock npm Remote facade permits popup calls from a restricted plugin context', async (t) => {
  const host = await mountGatewayContext(t)
  let client = host.client
  t.after(async () => {
    await client.dispose()
  })
  const initialCommand = host.getCommand()
  assert.ok(initialCommand, 'mount contribution before registering the command')
  const options = await initialCommand.ui.options(CLIENT_SESSION, new AbortController().signal)
  await initialCommand.ui.onSelect(options[3], CLIENT_SESSION)
  assert.deepEqual(
    host.calls.map(({ endpoint, args }) => ({ endpoint, args })),
    [
      {
        endpoint: 'providerExtraTiers/describe',
        args: { provider: CLIENT_ROUTE.provider, model: CLIENT_ROUTE.model },
      },
      {
        endpoint: 'providerExtraTiers/select',
        args: { provider: CLIENT_ROUTE.provider, model: CLIENT_ROUTE.model, tier: 'priority' },
      },
    ],
  )
  assert.equal(
    host.calls.every((call) => call.signal instanceof AbortSignal),
    true,
  )
  await client.dispose()
  assert.equal(Boolean(host.getCommand()), false)
  assert.equal(host.ctx.get('remote.providerExtraTiers'), undefined)
  client = host.ctx.plugin(apply)
  await client
  await settle()
  const nextCommand = must(host.getCommand())
  const reopened = await nextCommand.ui.options(CLIENT_SESSION, new AbortController().signal)
  await nextCommand.ui.onSelect(reopened[0], CLIENT_SESSION)
  assert.deepEqual(must(host.calls.at(-1)).args, {
    provider: CLIENT_ROUTE.provider,
    model: CLIENT_ROUTE.model,
  })
})

test('published artifact VM-loads without runtime imports or Node globals', () => {
  execFileSync(process.execPath, ['tools/build-client.mjs'], { cwd: ROOT })
  const artifact = readFileSync(new URL('dist/client.js', ROOT), 'utf8')
  let loaded:
    | { id: string; factory(require: (id: string) => never): Record<string, unknown> }
    | undefined
  runInNewContext(artifact, {
    window: {
      __ModuleLoader__: {
        load(value: typeof loaded) {
          loaded = value
        },
      },
    },
  })
  assert.equal(must(loaded).id, '@sagmans/dsh-provider-extra')
  const exports = must(loaded).factory((id) => {
    throw new Error(`Unexpected runtime dependency: ${id}`)
  })
  assert.equal(typeof exports.apply, 'function')
  assert.equal(exports.TIER_DEFAULT, TIER_DEFAULT)
  assert.doesNotMatch(artifact, /\b(?:process|Buffer|__dirname|__filename)\b/)
})
