/** Tests use the npm command contribution boundary, never a model-popup extension. */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { apply } from '../src/client/index.ts'
import { TIER_DEFAULT } from '../src/client/tier-contract.ts'
import { must } from './must.ts'
import {
  CLIENT_CHOICES,
  CLIENT_PRIVATE_FAILURE,
  CLIENT_READ_FAILURE,
  CLIENT_ROUTE,
  CLIENT_SAVE_FAILURE,
  CLIENT_SESSION,
  createTierClientFixture,
  deferred,
  settle,
} from './tier-client-fixture.ts'

test('local service-tier popup uses the current alias and preserves model and effort', async (t) => {
  const f = await createTierClientFixture(t)
  assert.equal(f.command().ui.kind, 'popupSelect')
  assert.equal(f.command().available(CLIENT_SESSION), true)
  const options = await f.open()
  assert.deepEqual(
    options.map((row) => row.label),
    ['Provider default', 'Auto', 'Standard', 'Fast'],
  )
  assert.equal(options.find((row) => row.active)?.id, TIER_DEFAULT)
  assert.match(must(options[3].detail), /cost.*account/i)
  await f.pick(options[3])
  const reopened = await f.open()
  assert.equal(reopened.find((row) => row.active)?.id, 'priority')
  await f.pick(reopened[0])
  assert.deepEqual(
    f.writes.map((args) => args.slice(0, 3)),
    [
      [CLIENT_ROUTE.provider, CLIENT_ROUTE.model, 'priority'],
      [CLIENT_ROUTE.provider, CLIENT_ROUTE.model, undefined],
    ],
  )
  assert.deepEqual(f.directory.store.getSnapshot().current, CLIENT_ROUTE)
  assert.deepEqual([...f.commands.keys()], ['service-tier'])
})

test('unsupported routes have no selectable tiers; absent and addressed routes hide the command', async (t) => {
  const f = await createTierClientFixture(t)
  f.setView({ choices: [] })
  assert.equal(f.command().available(CLIENT_SESSION), true)
  assert.deepEqual(await f.open(), [])
  assert.match(f.command().ui.searchLabels().empty, /unavailable/i)
  for (const state of ['missing', 'unroutable', 'addressed'] as const) {
    f.setRoute(state === 'missing' ? null : CLIENT_ROUTE, state !== 'unroutable')
    f.setAddressed(state === 'addressed')
    assert.equal(f.command().available(CLIENT_SESSION), false)
    assert.deepEqual(await f.open(), [])
  }
  assert.equal(f.reads.length, 1)
  assert.deepEqual(f.writes, [])
})

test('session scope replacement and addressed-session changes reject previous options', async (t) => {
  const f = await createTierClientFixture(t)
  const options = await f.open()
  f.setAddressed(true)
  await assert.rejects(f.pick(options[3]), /Model changed/)
  f.setAddressed(false)
  const fresh = await f.open()
  f.replaceSessionScope()
  await assert.rejects(f.pick(fresh[3]), /Model changed/)
  assert.equal(f.writes.length, 0)
})

test('a failed write retries in the same popup without changing the displayed choice', async (t) => {
  const f = await createTierClientFixture(t)
  f.setView({ choices: CLIENT_CHOICES, current: 'default' })
  const options = await f.open()
  const original = f.remote.providerExtraTiers.select
  f.remote.providerExtraTiers.select = async () => {
    throw new Error(CLIENT_PRIVATE_FAILURE)
  }
  await assert.rejects(f.pick(options[1]), { message: CLIENT_SAVE_FAILURE })
  assert.equal(options.find((row) => row.active)?.id, 'default')
  f.remote.providerExtraTiers.select = original
  await f.pick(options[1])
  assert.equal(f.listeners.size, 0)
  assert.equal((await f.open()).find((row) => row.active)?.id, 'auto')
  assert.deepEqual(
    f.writes.map((args) => args.slice(0, 3)),
    [[CLIENT_ROUTE.provider, CLIENT_ROUTE.model, 'auto']],
  )
})

test('a route changed during description cannot publish tiers even after switching back', async (t) => {
  const f = await createTierClientFixture(t)
  const response = deferred<unknown>()
  const started = deferred<void>()
  let readSignal: AbortSignal | undefined
  f.remote.providerExtraTiers.describe = async (...args) => {
    readSignal = args[2] as AbortSignal
    started.resolve()
    return response.promise
  }
  const pending = f.open()
  await started.promise
  f.setRoute({ ...CLIENT_ROUTE, model: 'example-other' })
  f.setRoute(CLIENT_ROUTE)
  response.resolve({ ok: true, value: { choices: CLIENT_CHOICES } })
  await assert.rejects(pending, /Model changed/)
  assert.equal(readSignal?.aborted, true)
  assert.equal(f.listeners.size, 0)
  assert.deepEqual(f.writes, [])
})

test('selection rejects foreign options, another session, and a changed route', async (t) => {
  const f = await createTierClientFixture(t)
  const options = await f.open()
  await assert.rejects(f.pick({ id: 'fast', label: 'Fast' }), /Invalid service tier/)
  await assert.rejects(
    f.pick(options[3], { sessionId: 'example-other-session' }),
    /Invalid service tier/,
  )
  f.setRoute({ ...CLIENT_ROUTE, provider: 'example-other' })
  f.setRoute(CLIENT_ROUTE)
  await assert.rejects(f.pick(options[3]), /Model changed/)
  assert.deepEqual(f.writes, [])
})

for (const phase of ['read', 'write'] as const)
  test(`closing a pending ${phase} aborts transport and suppresses stale settlement`, async (t) => {
    const f = await createTierClientFixture(t)
    const response = deferred<unknown>()
    const started = deferred<void>()
    let requestSignal: AbortSignal | undefined
    const delayed = async (...args: unknown[]) => {
      requestSignal = args[phase === 'read' ? 2 : 3] as AbortSignal
      started.resolve()
      return response.promise
    }
    let pending: Promise<unknown>
    if (phase === 'read') {
      f.remote.providerExtraTiers.describe = delayed
      pending = f.open()
    } else {
      const options = await f.open()
      f.remote.providerExtraTiers.select = delayed
      pending = f.pick(options[3])
    }
    await started.promise
    f.signal.abort()
    response.resolve({
      ok: true,
      value: phase === 'read' ? { choices: CLIENT_CHOICES } : undefined,
    })
    await assert.rejects(pending, { name: 'AbortError' })
    assert.equal(requestSignal?.aborted, true)
    assert.equal(f.listeners.size, 0)
  })

for (const phase of ['read', 'write'] as const)
  for (const failure of ['reject', 'envelope', 'malformed'] as const) {
    test(`${phase} ${failure} stays sanitized and recovers on reopen`, async (t) => {
      const f = await createTierClientFixture(t)
      const method = phase === 'read' ? 'describe' : 'select'
      const original = f.remote.providerExtraTiers[method]
      const options = phase === 'write' ? await f.open() : []
      f.remote.providerExtraTiers[method] = async () => {
        if (failure === 'reject') throw new Error(CLIENT_PRIVATE_FAILURE)
        if (failure === 'envelope') return { ok: false, error: { message: CLIENT_PRIVATE_FAILURE } }
        return { ok: true, value: { private: CLIENT_PRIVATE_FAILURE } }
      }
      await assert.rejects(phase === 'read' ? f.open() : f.pick(options[3]), {
        message: phase === 'read' ? CLIENT_READ_FAILURE : CLIENT_SAVE_FAILURE,
      })
      assert.equal(f.writes.length, 0)
      f.remote.providerExtraTiers[method] = original
      f.setView({ choices: CLIENT_CHOICES, current: 'default' })
      const reopened = await f.open()
      assert.equal(reopened.find((row) => row.active)?.id, 'default')
      await f.pick(reopened[3])
      assert.deepEqual(
        f.writes.map((args) => args.slice(0, 3)),
        [[CLIENT_ROUTE.provider, CLIENT_ROUTE.model, 'priority']],
      )
    })
  }

test('a save already accepted may commit, but route changes cannot report stale success', async (t) => {
  const f = await createTierClientFixture(t)
  const options = await f.open()
  const response = deferred<void>()
  const committed: unknown[] = []
  f.remote.providerExtraTiers.select = async (...args) => {
    await response.promise
    committed.push(args[2])
    return { ok: true, value: undefined }
  }
  const pending = f.pick(options[3])
  f.setRoute({ ...CLIENT_ROUTE, model: 'example-other' })
  response.resolve()
  await assert.rejects(pending, /Model changed/)
  assert.deepEqual(committed, ['priority'])
})

for (const outcome of ['resolve', 'reject'] as const)
  test(`HMR replacement survives an old save that will ${outcome}`, async (t) => {
    const f = await createTierClientFixture(t)
    const options = await f.open()
    const response = deferred<unknown>()
    f.remote.providerExtraTiers.select = async () => response.promise
    const pending = f.pick(options[3])
    const rejected = assert.rejects(pending, { name: 'AbortError' })
    await f.fork.dispose()
    assert.equal(f.mounts(), 0)
    assert.equal(f.commands.size, 0)
    assert.equal(f.listeners.size, 0)
    assert.deepEqual(f.dismissed, ['service-tier'])
    const replacement = f.ctx.plugin(apply)
    t.after(() => replacement.dispose())
    await settle()
    f.remote.providerExtraTiers.select = async (...args) => {
      f.writes.push(args)
      return { ok: true, value: undefined }
    }
    const fresh = await f.open()
    await f.pick(fresh[2])
    if (outcome === 'resolve') response.resolve({ ok: true, value: undefined })
    else response.reject(new Error(CLIENT_PRIVATE_FAILURE))
    await rejected
    assert.equal(f.mounts(), 1)
    assert.equal(f.commands.size, 1)
    assert.deepEqual(
      f.writes.map((args) => args.slice(0, 3)),
      [[CLIENT_ROUTE.provider, CLIENT_ROUTE.model, 'default']],
    )
  })

test('optional services stay inert and a late mount withdraws after disposal', async () => {
  const ctx = new Context()
  const fork = ctx.plugin(apply)
  await settle()
  const mounted = deferred<() => Promise<void>>()
  let disposed = 0
  ctx.provide('remote', { $mount: () => mounted.promise } as never)
  ctx.provide('sessions', {} as never)
  ctx.provide('modelDirectories', {} as never)
  ctx.provide('commandUi', {
    register() {
      assert.fail('late mount must not register')
    },
  } as never)
  await settle()
  const disposing = fork.dispose()
  mounted.resolve(async () => {
    disposed++
  })
  await disposing
  await settle()
  assert.equal(disposed, 1)
})
