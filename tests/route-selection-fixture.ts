/** Shared exact-selection edge assertions across additive provider profiles. */

import assert from 'node:assert/strict'
import { LlmError } from '@deepseek-ai/dsh-llm'
import type { ResolvedPiAiProviderProfile } from '@deepseek-ai/dsh-llm-pi-ai'
import { must } from './must.ts'

export interface SelectionTestExtra {
  id: string
  template: string
}

/** Assert repeated, empty, unknown-id, and broken-template selection invariants for one route builder. */
export function assertRouteSelectionEdgeCases(options: {
  build: (override: {
    models?: readonly string[]
    extraModels?: { id: string; name?: string; template?: string }[]
  }) => ResolvedPiAiProviderProfile
  providerId: string
  catalogModelId: string
  extraId: string
}): void {
  const served = (override: Parameters<typeof options.build>[0]) =>
    must(options.build(override).piProvider)
      .getModels()
      .map((model) => model.id)

  assert.deepEqual(served({ models: [options.catalogModelId, options.catalogModelId] }), [
    options.catalogModelId,
  ])
  // A composition entry never reaches this state: its schema materializes an
  // undeclared array as an empty one, and the wiring reads an empty
  // declaration as no selection at all.
  assert.deepEqual(served({ models: [] }), [])
  assert.throws(
    () => options.build({ models: [options.catalogModelId, 'no-such-model'] }),
    (error: unknown) =>
      error instanceof LlmError &&
      /UNKNOWN_MODEL/.test(error.code) &&
      error.message.includes(options.providerId) &&
      error.message.includes('no-such-model'),
  )
  assert.throws(
    () =>
      options.build({
        models: [options.extraId],
        extraModels: [{ id: options.extraId, template: 'no-such-model' }],
      }),
    (error: unknown) => error instanceof LlmError && error.message.includes(options.extraId),
  )
}
