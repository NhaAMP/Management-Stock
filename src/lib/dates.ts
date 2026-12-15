const PHNOM_PENH_OFFSET = '+07:00'

/** Converts two YYYY-MM-DD strings (Cambodia dates) into an ISO range [start, end). */
export function dayRangeIso(from: string, to: string): { start: string | null; end: string | null } {
  const start = from ? new Date(`${from}T00:00:00${PHNOM_PENH_OFFSET}`).toISOString() : null
  let end: string | null = null
  if (to) {
    const d = new Date(`${to}T00:00:00${PHNOM_PENH_OFFSET}`)
    d.setTime(d.getTime() + 24 * 60 * 60 * 1000)
    end = d.toISOString()
  }
  return { start, end }
}

export function formatDateTime(iso: string, lang: 'en' | 'km'): string {
  return new Intl.DateTimeFormat(lang === 'km' ? 'km-KH' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Phnom_Penh',
  }).format(new Date(iso))
}

/** Today's date in Cambodia as YYYY-MM-DD. */
export function todayPhnomPenh(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh' }).format(new Date())
}

export function formatDate(isoDate: string, lang: 'en' | 'km'): string {
  return new Intl.DateTimeFormat(lang === 'km' ? 'km-KH' : 'en-GB', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(`${isoDate}T00:00:00Z`))
}
