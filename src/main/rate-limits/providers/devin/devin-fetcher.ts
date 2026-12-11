import { createHash } from 'node:crypto'
import type {
  ProviderRateLimits,
  UsageRateLimitFailureKind
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { readFetchResponseJsonWithinLimit } from '../../../../shared/network/fetch-response-body'
import { getMainHttpClient } from '../../../network/http-client'
import { parseUsageRetryAfterMs } from '../usage-retry-after'
import { readDevinCredentials } from './devin-credentials'
import { parseDevinUserStatus } from './devin-usage-response'

const USER_STATUS_PATH = '/exa.seat_management_pb.SeatManagementService/GetUserStatus'
const REQUEST_TIMEOUT_MS = 15_000
// The response also lists every model the account can use.
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024
// The server rejects requests without a client identity.
const CLIENT_METADATA = {
  ideName: 'orca',
  ideVersion: '1.0.0',
  extensionName: 'orca',
  extensionVersion: '1.0.0'
} as const

function failure(
  error: string,
  failureKind: UsageRateLimitFailureKind,
  extra: {
    status?: 'error' | 'unavailable'
    authProvenance?: string
    credentialSource?: string
    retryAtMs?: number
  } = {}
): ProviderRateLimits {
  const { status = 'error', ...metadata } = extra
  return {
    provider: 'devin',
    session: null,
    weekly: null,
    monthly: null,
    updatedAt: Date.now(),
    error,
    status,
    usageMetadata: { source: 'web', failureKind, ...metadata }
  }
}

export async function fetchDevinRateLimits(signal?: AbortSignal): Promise<ProviderRateLimits> {
  const read = await readDevinCredentials()
  if (read.status === 'missing') {
    return failure(
      'Devin usage is unavailable. Sign in with `devin auth login`, then refresh usage.',
      'missing-credentials',
      { status: 'unavailable' }
    )
  }
  if (read.status === 'error') {
    // Never the previous account's provenance, so its reading cannot stand in for this one.
    return failure('Devin credentials could not be read.', 'parse', {
      authProvenance: 'unreadable'
    })
  }
  const { apiKey, apiServerUrl } = read.credentials
  const authProvenance = createHash('sha256').update(apiKey).digest('hex').slice(0, 16)
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout
  let response: Response
  try {
    response = await getMainHttpClient().fetch(apiServerUrl + USER_STATUS_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1' },
      body: JSON.stringify({ metadata: { apiKey, ...CLIENT_METADATA } }),
      redirect: 'error',
      credentials: 'omit',
      signal: requestSignal
    })
  } catch {
    return failure(
      timeout.aborted ? 'Devin usage request timed out' : 'Devin usage request failed',
      'network',
      { authProvenance }
    )
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    if (response.status === 401 || response.status === 403) {
      return failure('Devin rejected the saved login.', 'stale-token', {
        authProvenance,
        credentialSource: read.managed ? 'managed' : 'cli'
      })
    }
    if (response.status === 429) {
      const retryAfterMs = parseUsageRetryAfterMs(response.headers.get('retry-after'))
      return failure('Devin usage request was rate-limited', 'rate-limited', {
        authProvenance,
        ...(retryAfterMs ? { retryAtMs: Date.now() + retryAfterMs } : {})
      })
    }
    return failure(`Devin usage service returned HTTP ${response.status}`, 'server', {
      authProvenance
    })
  }
  let payload: unknown
  try {
    payload = await readFetchResponseJsonWithinLimit<unknown>(response, MAX_RESPONSE_BYTES)
  } catch {
    return requestSignal.aborted
      ? failure('Devin usage request timed out', 'network', { authProvenance })
      : failure('Devin returned an unrecognized usage response', 'parse', { authProvenance })
  }
  const usage = parseDevinUserStatus(payload)
  if (!usage) {
    return failure('Devin returned an unrecognized usage response', 'parse', { authProvenance })
  }
  if (!usage.session && !usage.weekly && !usage.monthly) {
    return failure('Devin reported no usage quota for this account.', 'usage-unavailable', {
      status: 'unavailable',
      authProvenance
    })
  }
  return {
    provider: 'devin',
    ...usage,
    updatedAt: Date.now(),
    error: null,
    status: 'ok',
    usageMetadata: { source: 'web', lastSuccessfulSource: 'web', authProvenance }
  }
}
