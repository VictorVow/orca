import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { providerDisabledUsageSnapshot } from './disabled-usage-snapshot'
import { hasKnownProvenanceChange } from './service-result-policy'
import {
  settleSiblingProviderFetch,
  settleSiblingProviderResult,
  type SettledProviderResult
} from './service-sibling-provider-result'

/** Providers read through a CLI's own login, with no Orca-held credential to resolve first. */
export type LocalLoginUsageProvider = 'copilot' | 'devin'

export type LocalLoginUsageHost = {
  provider: LocalLoginUsageProvider
  fetch: (signal: AbortSignal) => Promise<ProviderRateLimits>
  isEnabled: () => boolean
  providerSignal: () => AbortSignal
  getCurrent: () => ProviderRateLimits | null
  setCurrent: (reading: ProviderRateLimits | null) => void
  withFetchingStatus: (previous: ProviderRateLimits | null) => ProviderRateLimits
  applyStalePolicy: (
    fresh: ProviderRateLimits,
    previous: ProviderRateLimits | null
  ) => ProviderRateLimits
  trackFailureStreak: (reading: ProviderRateLimits) => void
}

type LocalLoginUsageFetchTask = {
  promise: Promise<SettledProviderResult>
  abort: () => void
  resolve: (settled: SettledProviderResult) => ProviderRateLimits | null
}

function startLocalLoginUsageFetch(
  host: LocalLoginUsageHost,
  signal: AbortSignal
): LocalLoginUsageFetchTask {
  const enabledAtStart = host.isEnabled()
  const providerSignal = host.providerSignal()
  const previous = host.getCurrent()
  const cycle = new AbortController()
  const fetchSignal = AbortSignal.any([signal, providerSignal, cycle.signal])
  const beforeFetch = enabledAtStart
    ? host.withFetchingStatus(previous)
    : providerDisabledUsageSnapshot(host.provider)
  if (beforeFetch !== previous) {
    host.setCurrent(beforeFetch)
  }
  const promise = settleSiblingProviderFetch(
    enabledAtStart ? host.fetch(fetchSignal) : Promise.resolve(beforeFetch)
  )
  return {
    promise,
    abort: () => cycle.abort(),
    resolve: (settled) => {
      const enabledNow = host.isEnabled()
      const shouldApply = enabledAtStart && enabledNow && !providerSignal.aborted
      const reading = settleSiblingProviderResult(host.provider, settled)
      if (shouldApply) {
        host.trackFailureStreak(reading)
      }
      if (!enabledNow) {
        return providerDisabledUsageSnapshot(host.provider)
      }
      if (!shouldApply) {
        return host.getCurrent()
      }
      return hasKnownProvenanceChange(previous, reading)
        ? reading
        : host.applyStalePolicy(reading, previous)
    }
  }
}

/** Starts each host's fetch; `resolve` returns their slots to merge into the published state. */
export function startLocalLoginUsageFetches(
  hosts: readonly LocalLoginUsageHost[],
  signal: AbortSignal
): {
  promise: Promise<SettledProviderResult[]>
  abort: () => void
  resolve: (
    settled: readonly SettledProviderResult[]
  ) => Partial<Record<LocalLoginUsageProvider, ProviderRateLimits | null>>
} {
  const tasks = hosts.map((host) => startLocalLoginUsageFetch(host, signal))
  return {
    promise: Promise.all(tasks.map((task) => task.promise)),
    abort: () => tasks.forEach((task) => task.abort()),
    resolve: (settled) =>
      Object.fromEntries(hosts.map(({ provider }, i) => [provider, tasks[i].resolve(settled[i])]))
  }
}

export async function runLocalLoginOnlyUsageCycle(
  host: LocalLoginUsageHost,
  signal: AbortSignal,
  options?: { force?: boolean }
): Promise<void> {
  if (signal.aborted || (!options?.force && !host.isEnabled())) {
    return
  }
  const providerSignal = host.providerSignal()
  const fetchSignal = options?.force ? signal : AbortSignal.any([signal, providerSignal])
  const previous = host.getCurrent()
  host.setCurrent(host.withFetchingStatus(previous))
  const reading = await host.fetch(fetchSignal).catch((err): ProviderRateLimits => ({
    provider: host.provider,
    session: null,
    weekly: null,
    monthly: null,
    buckets: [],
    updatedAt: Date.now(),
    error: err instanceof Error ? err.message : 'Unknown error',
    status: 'error'
  }))
  if (signal.aborted || (!options?.force && (providerSignal.aborted || !host.isEnabled()))) {
    return
  }
  host.trackFailureStreak(reading)
  host.setCurrent(
    hasKnownProvenanceChange(previous, reading) ? reading : host.applyStalePolicy(reading, previous)
  )
}
