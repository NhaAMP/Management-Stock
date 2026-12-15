import { CURRENCY_DECIMALS, type Currency } from '@/lib/currency'

/**
 * Parse a typed amount into integer minor units (cents for USD, riel for KHR).
 * Returns null if the text is not a valid amount for that currency.
 */
export function parseMinor(input: string, currency: Currency, maxIntDigits = 10): number | null {
  const s = input.trim()
  const decimals = CURRENCY_DECIMALS[currency]
  const re =
    decimals === 0
      ? new RegExp(`^\\d{1,${maxIntDigits}}$`)
      : new RegExp(`^\\d{1,${maxIntDigits}}(\\.\\d{1,${decimals}})?$`)
  if (!re.test(s)) return null
  const [whole, frac = ''] = s.split('.')
  return Number(whole) * 10 ** decimals + (frac ? Number(frac.padEnd(decimals, '0')) : 0)
}

export function minorToAmount(minor: number, currency: Currency): number {
  return minor / 10 ** CURRENCY_DECIMALS[currency]
}
