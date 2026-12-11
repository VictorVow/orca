import { describe, expect, it } from 'vitest'
import { parseDevinCredentials } from './devin-credentials'
import { parseDevinUserStatus } from './devin-usage-response'

describe('parseDevinUserStatus', () => {
  it('converts remaining quota to used, and reads int64 strings', () => {
    const usage = parseDevinUserStatus({
      userStatus: {
        planStatus: {
          planInfo: { planName: 'Pro' },
          planEnd: '2027-01-01T00:00:00Z',
          dailyQuotaRemainingPercent: 75,
          dailyQuotaResetAtUnix: '1797033600',
          weeklyQuotaRemainingPercent: 40,
          weeklyQuotaResetAtUnix: '1797120000',
          overageBalanceMicros: '12500000',
          acuConsumed: 5,
          acuLimit: 20
        }
      }
    })
    expect(usage).toMatchObject({
      session: { usedPercent: 25, windowMinutes: 1440, resetsAt: 1797033600000 },
      weekly: { usedPercent: 60, windowMinutes: 10080, resetsAt: 1797120000000 },
      monthly: { usedPercent: 25, resetsAt: Date.parse('2027-01-01T00:00:00Z') },
      extraUsage: { balance: 12.5, currencyCode: 'USD' },
      planType: 'Pro'
    })
  })

  it('treats a percentage omitted as protobuf zero as exhausted, but no quota as absent', () => {
    const usage = parseDevinUserStatus({
      userStatus: { planStatus: { dailyQuotaResetAtUnix: '1797033600' } }
    })
    expect(usage).toMatchObject({ session: { usedPercent: 100 }, weekly: null, monthly: null })
  })

  it('drops only the unreadable quota', () => {
    const usage = parseDevinUserStatus({
      userStatus: {
        planStatus: {
          dailyQuotaRemainingPercent: 'NaN',
          dailyQuotaResetAtUnix: '1797033600',
          weeklyQuotaRemainingPercent: 40,
          overageBalanceMicros: null
        }
      }
    })
    expect(usage).toMatchObject({ session: null, weekly: { usedPercent: 60 }, extraUsage: null })
  })

  it('rejects another shape', () => {
    expect(parseDevinUserStatus({ code: 'internal' })).toBeNull()
  })
})

describe('parseDevinCredentials', () => {
  it('reads the CLI login', () => {
    expect(
      parseDevinCredentials('windsurf_api_key = "k"\napi_server_url = "https://host.example/"\n')
    ).toEqual({ apiKey: 'k', apiServerUrl: 'https://host.example' })
  })

  it('never sends the key over plain HTTP', () => {
    expect(
      parseDevinCredentials('windsurf_api_key = "k"\napi_server_url = "http://host.example"\n')
    ).toBeNull()
  })
})
