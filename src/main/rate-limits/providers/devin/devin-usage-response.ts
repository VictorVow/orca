import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import type {
  ExtraUsageBalance,
  RateLimitWindow
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'

const DAY_MINUTES = 1_440
const WEEK_MINUTES = 10_080
const MONTH_MINUTES = 43_200

// Protobuf JSON writes 64-bit integers as strings.
const numeric = lazyZodSchema(() =>
  z
    .union([z.number(), z.string().regex(/^-?\d+(?:\.\d+)?$/)])
    .transform(Number)
    .pipe(z.number().finite())
    .optional()
    // One unreadable field must not lose the rest; unlike an omitted zero, it is NaN.
    .catch(Number.NaN)
)

const planInfoSchema = lazyZodSchema(() =>
  z.object({
    planName: z.string().optional().catch(undefined),
    hideWeeklyQuota: z.boolean().optional().catch(undefined)
  })
)

const responseSchema = lazyZodSchema(() =>
  z.object({
    planInfo: planInfoSchema.optional(),
    userStatus: z.object({
      planStatus: z
        .object({
          planInfo: planInfoSchema.optional(),
          planEnd: z.string().optional().catch(undefined),
          dailyQuotaRemainingPercent: numeric,
          weeklyQuotaRemainingPercent: numeric,
          dailyQuotaResetAtUnix: numeric,
          weeklyQuotaResetAtUnix: numeric,
          overageBalanceMicros: numeric,
          acuConsumed: numeric,
          acuLimit: numeric
        })
        .optional()
    })
  })
)

export type DevinUsage = {
  session: RateLimitWindow | null
  weekly: RateLimitWindow | null
  monthly: RateLimitWindow | null
  extraUsage: ExtraUsageBalance | null
  planType: string | null
}

function quotaWindow(
  remainingPercent: number | undefined,
  resetAtUnix: number | undefined,
  windowMinutes: number
): RateLimitWindow | null {
  const resetsAt = resetAtUnix !== undefined && resetAtUnix > 0 ? resetAtUnix * 1000 : null
  if (Number.isNaN(remainingPercent) || (remainingPercent === undefined && resetsAt === null)) {
    return null
  }
  return {
    // Protobuf JSON omits zeros, so a quota with a reset but no percentage is used up.
    usedPercent: Math.min(100, Math.max(0, 100 - (remainingPercent ?? 0))),
    windowMinutes,
    resetsAt,
    resetDescription: null
  }
}

/** Maps `GetUserStatus`; null when the response is not that shape. */
export function parseDevinUserStatus(payload: unknown): DevinUsage | null {
  const parsed = responseSchema.safeParse(payload)
  if (!parsed.success) {
    return null
  }
  const plan = parsed.data.userStatus.planStatus
  const planInfo = plan?.planInfo ?? parsed.data.planInfo
  const acuLimit = plan?.acuLimit ?? 0
  const planEnd = plan?.planEnd ? Date.parse(plan.planEnd) : Number.NaN
  const overage = (plan?.overageBalanceMicros ?? 0) / 1_000_000
  return {
    session: quotaWindow(
      plan?.dailyQuotaRemainingPercent,
      plan?.dailyQuotaResetAtUnix,
      DAY_MINUTES
    ),
    weekly: planInfo?.hideWeeklyQuota
      ? null
      : quotaWindow(plan?.weeklyQuotaRemainingPercent, plan?.weeklyQuotaResetAtUnix, WEEK_MINUTES),
    monthly:
      acuLimit > 0 && !Number.isNaN(plan?.acuConsumed)
        ? {
            usedPercent: Math.min(100, Math.max(0, ((plan?.acuConsumed ?? 0) / acuLimit) * 100)),
            windowMinutes: MONTH_MINUTES,
            resetsAt: Number.isNaN(planEnd) ? null : planEnd,
            resetDescription: null
          }
        : null,
    extraUsage:
      overage > 0
        ? {
            unit: 'currency',
            enabled: true,
            disabledReason: null,
            resetsAt: null,
            balance: overage,
            currencyCode: 'USD',
            spent: null,
            spendLimit: null,
            spentPercent: null
          }
        : null,
    planType: planInfo?.planName || null
  }
}
