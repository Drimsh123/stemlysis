/**
 * Credit estimate mirror of services/common/stemlysis_common/domain.py.
 * Credits are an internal unit, not a money price. Rates are
 * provisional until processing cost per minute is measured, and no
 * price is published from these numbers.
 */
export const CREDIT_RATES = {
  "two-stem": 10,
  "four-stem": 16,
} as const;

export type CreditMode = keyof typeof CREDIT_RATES;

export function creditCost(durationSeconds: number, mode: CreditMode): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error("Duration must be a positive number of seconds");
  }
  const minutes = Math.max(1, Math.ceil(durationSeconds / 60));
  return minutes * CREDIT_RATES[mode];
}
