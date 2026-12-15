export type Currency = 'USD' | 'KHR'

/** USD has cents; KHR (riel) is whole numbers. */
export const CURRENCY_DECIMALS: Record<Currency, number> = {
  USD: 2,
  KHR: 0,
}

/** Round to the correct number of decimals for the currency. */
export function roundMoney(amount: number, currency: Currency): number {
  const factor = 10 ** CURRENCY_DECIMALS[currency]
  // Number.EPSILON reduces floating-point errors such as 1.005 -> 1.00
  return Math.round((amount + Number.EPSILON) * factor) / factor
}

/**
 * Convert between currencies.
 * `rateKhrPerUsd` = how many riel for 1 USD (e.g. 4100).
 */
export function convertMoney(
  amount: number,
  from: Currency,
  to: Currency,
  rateKhrPerUsd: number,
): number {
  if (!Number.isFinite(rateKhrPerUsd) || rateKhrPerUsd <= 0) {
    throw new Error('Invalid exchange rate')
  }
  if (from === to) return roundMoney(amount, to)
  const converted =
    from === 'USD' ? amount * rateKhrPerUsd : amount / rateKhrPerUsd
  return roundMoney(converted, to)
}

/** Display-only formatting. Never use formatted strings for calculations. */
export function formatMoney(
  amount: number,
  currency: Currency,
  language: 'en' | 'km' = 'en',
): string {
  const decimals = CURRENCY_DECIMALS[currency]
  return new Intl.NumberFormat(language === 'km' ? 'km-KH' : 'en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(amount)
}
