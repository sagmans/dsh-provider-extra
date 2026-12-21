/** Browser plugin entry composing the service-tier command and provider sign-in card. */

import type { Context } from '@deepseek-ai/cordis'
import { applyProviderSignIn } from './auth-card.ts'
import { TIER_DEFAULT } from './tier-contract.ts'
import { applyTierMenu } from './tier-menu.ts'

export { TIER_DEFAULT }

/** Register both Web-only client extensions on the restricted browser context. */
export function apply(ctx: Context): void {
  applyTierMenu(ctx)
  applyProviderSignIn(ctx)
}
