import type { UsageCopyTranslate } from './usage-copy-translate'
import type { UsageStatusCopySource } from './usage-error-copy'

/** How to repair a login only the provider's CLI can renew; null when that is not the failure. */
export function formatCliSignInExpired(
  p: UsageStatusCopySource,
  t: UsageCopyTranslate
): string | null {
  if (p.usageMetadata?.failureKind !== 'stale-token') {
    return null
  }
  if (p.provider === 'cursor') {
    return t(
      'auto.components.status.bar.tooltip.cursor.expired.message',
      'Run cursor-agent login in a terminal on the computer running Orca, then retry usage.'
    )
  }
  if (p.provider === 'devin') {
    return p.usageMetadata.credentialSource === 'managed'
      ? t(
          'auto.components.status.bar.tooltip.devin.expired.managed',
          'Devin rejected this account. Run orca account add --agent devin on the computer running Orca to add it again.'
        )
      : t(
          'auto.components.status.bar.tooltip.devin.expired.cli',
          'Run devin auth login in a terminal on the computer running Orca, then retry usage.'
        )
  }
  return null
}
