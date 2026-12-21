/** Isolated catalog verification runtime for clone-only development setup. */
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const CORE = '@deepseek-ai/dsh-llm'
/**
 * Value every credential reference resolves to inside the verification runtime only.
 * Harness 0.2.1 lists a route's models only once its key resolves, so listing is
 * checked against this placeholder; it never leaves that runtime, no provider
 * request is made with it, and the operator's real credentials are never read.
 */
const VERIFY_PLACEHOLDER_KEY = 'catalog-setup-placeholder'

/** A tiny isolated runtime verifies catalog APIs without real credentials, apps, or provider requests. */
export async function verifyCatalog(host, pluginFile, config) {
  const { Context } = await import(pathToFileURL(host.require.resolve('@deepseek-ai/cordis')).href)
  const { default: LlmRuntime } = await import(pathToFileURL(host.require.resolve(CORE)).href)
  const plugin = await import(pathToFileURL(pluginFile).href)
  const snapshot = plugin.compileCatalog(config.catalog)
  if (!snapshot) throw new Error('catalog input must explicitly contain catalog')
  const ctx = new Context()
  const runtime = await ctx.plugin(LlmRuntime)
  const resolvePlaceholder = async () => ({ value: VERIFY_PLACEHOLDER_KEY })
  const credentials = await ctx.plugin((owner) =>
    owner.provide('credentials', { resolve: resolvePlaceholder }),
  )
  let mounted
  try {
    mounted = await ctx.plugin(plugin, config)
    const providers = config.catalog.providers
    assert.deepEqual(
      ctx.llm.listProviders().map((provider) => provider.id),
      providers.map((provider) => provider.id),
    )
    assert.deepEqual(ctx.llm.listConfigurableProviders(), [])
    let count = 0
    for (const provider of providers) {
      assert.deepEqual(
        (await ctx.llm.listModels(provider.id)).map((model) => model.id),
        provider.models.map((model) => model.id),
      )
      count += provider.models.length
    }
    if (snapshot.selection === null) {
      assert.throws(() => ctx.get('agentDefaultModel').currentSelection(), {
        code: 'NO_DEFAULT_MODEL',
      })
    } else {
      assert.deepEqual(ctx.get('agentDefaultModel').currentSelection(), snapshot.selection)
    }
    return count
  } finally {
    if (mounted) await mounted.dispose()
    await credentials.dispose()
    await runtime.dispose()
  }
}
