import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Clock, Lock, Unlock } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Spinner } from '@/components/ui/Spinner'
import { Textarea } from '@/components/ui/Textarea'
import { useAuth } from '@/features/auth/useAuth'
import { useCloseShift, useOpenShift, useShifts } from '@/features/shifts/api'
import { formatMoney } from '@/lib/currency'
import { formatDateTime } from '@/lib/dates'
import { emptyToNull, errorKey } from '@/lib/errors'
import { minorToAmount, parseMinor } from '@/lib/money'

export default function ShiftsPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const { profile } = useAuth()

  const shifts = useShifts()
  const openShift = useOpenShift()
  const closeShift = useCloseShift()

  const myOpenShift = (shifts.data ?? []).find(
    (s) => s.status === 'open' && s.cashier_id === profile?.id,
  )

  const [usdText, setUsdText] = useState('')
  const [khrText, setKhrText] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [closeSummary, setCloseSummary] = useState<{
    expected_usd: number
    expected_khr: number
    diff_usd: number
    diff_khr: number
  } | null>(null)

  const handleOpen = (e: React.FormEvent) => {
    e.preventDefault()
    const mUsd = usdText.trim() === '' ? 0 : parseMinor(usdText, 'USD')
    const mKhr = khrText.trim() === '' ? 0 : parseMinor(khrText, 'KHR')
    if (mUsd === null || mKhr === null) return setError('errors.invalidAmount')
    setError(null)
    setCloseSummary(null)
    openShift.mutate(
      {
        openingUsd: minorToAmount(mUsd, 'USD'),
        openingKhr: minorToAmount(mKhr, 'KHR'),
        note: emptyToNull(note),
      },
      {
        onSuccess: () => {
          setUsdText('')
          setKhrText('')
          setNote('')
        },
        onError: (err) => setError(errorKey(err)),
      },
    )
  }

  const handleClose = (e: React.FormEvent) => {
    e.preventDefault()
    const mUsd = usdText.trim() === '' ? 0 : parseMinor(usdText, 'USD')
    const mKhr = khrText.trim() === '' ? 0 : parseMinor(khrText, 'KHR')
    if (mUsd === null || mKhr === null) return setError('errors.invalidAmount')
    setError(null)
    closeShift.mutate(
      {
        countedUsd: minorToAmount(mUsd, 'USD'),
        countedKhr: minorToAmount(mKhr, 'KHR'),
        note: emptyToNull(note),
      },
      {
        onSuccess: (res) => {
          setUsdText('')
          setKhrText('')
          setNote('')
          setCloseSummary(res)
        },
        onError: (err) => setError(errorKey(err)),
      },
    )
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t('shifts.title')}</h1>
        <p className="text-sm text-slate-600">{t('shifts.subtitle')}</p>
      </div>

      {closeSummary && (
        <Card title={t('shifts.closedSummary')}>
          <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">{t('shifts.expectedUsd')}</div>
              <div className="font-semibold">{formatMoney(closeSummary.expected_usd, 'USD', lang)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('shifts.diffUsd')}</div>
              <div className={`font-semibold ${closeSummary.diff_usd === 0 ? 'text-green-700' : 'text-red-700'}`}>
                {formatMoney(closeSummary.diff_usd, 'USD', lang)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('shifts.expectedKhr')}</div>
              <div className="font-semibold">{formatMoney(closeSummary.expected_khr, 'KHR', lang)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('shifts.diffKhr')}</div>
              <div className={`font-semibold ${closeSummary.diff_khr === 0 ? 'text-green-700' : 'text-red-700'}`}>
                {formatMoney(closeSummary.diff_khr, 'KHR', lang)}
              </div>
            </div>
          </div>
        </Card>
      )}

      <Card
        title={myOpenShift ? t('shifts.closeShift') : t('shifts.openShift')}
      >
        {myOpenShift && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-700/20 bg-teal-50/70 p-3 text-sm text-teal-900">
            <span className="inline-flex items-center gap-2 font-medium">
              <Clock className="size-4" />
              {t('shifts.openedAt', { time: formatDateTime(myOpenShift.opened_at, lang) })}
            </span>
            <span>
              {t('shifts.openingFloat')}: {formatMoney(myOpenShift.opening_usd, 'USD', lang)} ·{' '}
              {formatMoney(myOpenShift.opening_khr, 'KHR', lang)}
            </span>
          </div>
        )}

        <form onSubmit={myOpenShift ? handleClose : handleOpen} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label={myOpenShift ? t('shifts.countedUsd') : t('shifts.openingUsd')}
              inputMode="decimal"
              placeholder="0.00"
              value={usdText}
              onChange={(e) => setUsdText(e.target.value)}
            />
            <Input
              label={myOpenShift ? t('shifts.countedKhr') : t('shifts.openingKhr')}
              inputMode="numeric"
              placeholder="0"
              value={khrText}
              onChange={(e) => setKhrText(e.target.value)}
            />
          </div>
          <Textarea
            label={t('stock.note')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={500}
          />
          {error && <p className="text-sm text-red-700">{t(error)}</p>}
          <Button type="submit" disabled={openShift.isPending || closeShift.isPending}>
            {myOpenShift ? <Lock className="size-4" /> : <Unlock className="size-4" />}
            {myOpenShift ? t('shifts.closeBtn') : t('shifts.openBtn')}
          </Button>
        </form>
      </Card>

      <Card title={t('shifts.history')}>
        {shifts.isPending && (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        )}
        {shifts.isSuccess && (shifts.data ?? []).length === 0 && (
          <p className="py-4 text-center text-sm text-slate-500">{t('shifts.empty')}</p>
        )}
        {(shifts.data ?? []).length > 0 && (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#e6e2d8] text-sm">
              <thead className="bg-[#efede6] text-left text-xs font-semibold uppercase text-[#4b5563]">
                <tr>
                  <th className="px-3 py-2">{t('shifts.cashier')}</th>
                  <th className="px-3 py-2">{t('shifts.opened')}</th>
                  <th className="px-3 py-2">{t('shifts.openingFloat')}</th>
                  <th className="px-3 py-2">{t('shifts.counted')}</th>
                  <th className="px-3 py-2">{t('shifts.variance')}</th>
                  <th className="px-3 py-2">{t('common.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(shifts.data ?? []).map((sh) => (
                  <tr key={sh.id}>
                    <td className="px-3 py-2 font-medium">{sh.cashier_name ?? '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-600">
                      {formatDateTime(sh.opened_at, lang)}
                      {sh.closed_at && (
                        <div>→ {formatDateTime(sh.closed_at, lang)}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs">
                      <div>{formatMoney(sh.opening_usd, 'USD', lang)}</div>
                      <div>{formatMoney(sh.opening_khr, 'KHR', lang)}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs">
                      {sh.counted_usd != null ? (
                        <>
                          <div>{formatMoney(sh.counted_usd, 'USD', lang)}</div>
                          <div>{formatMoney(sh.counted_khr ?? 0, 'KHR', lang)}</div>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs font-semibold">
                      {sh.diff_usd != null ? (
                        <>
                          <div className={sh.diff_usd === 0 ? 'text-green-700' : 'text-red-700'}>
                            {formatMoney(sh.diff_usd, 'USD', lang)}
                          </div>
                          <div className={(sh.diff_khr ?? 0) === 0 ? 'text-green-700' : 'text-red-700'}>
                            {formatMoney(sh.diff_khr ?? 0, 'KHR', lang)}
                          </div>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={sh.status === 'open' ? 'green' : 'slate'}>
                        {t(`shifts.status.${sh.status}`)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
