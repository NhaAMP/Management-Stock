import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { useIncomeCodes } from '@/features/codes/api'
import type { Currency } from '@/lib/currency'
import { todayPhnomPenh } from '@/lib/dates'
import { emptyToNull, errorKey } from '@/lib/errors'
import { localName } from '@/lib/localized'
import { minorToAmount, parseMinor } from '@/lib/money'
import { useRecordIncome, type CashbookAccount, type CashbookMode } from './api'

interface Props {
  open: boolean
  onClose: () => void
  onCreated: () => void
}

const ACCOUNTS: CashbookAccount[] = ['cash_usd', 'cash_khr', 'aba_bank']
const MODES: CashbookMode[] = ['cash', 'transfer', 'qr', 'cheque']

export function IncomeEntryModal({ open, onClose, onCreated }: Props) {
  const { t } = useTranslation()
  return (
    <Modal open={open} onClose={onClose} title={t('cashbook.newIncomeTitle')}>
      {open && <IncomeEntryForm onClose={onClose} onCreated={onCreated} />}
    </Modal>
  )
}

function IncomeEntryForm({ onClose, onCreated }: Omit<Props, 'open'>) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const codesQuery = useIncomeCodes()
  const manualCodes = (codesQuery.data ?? []).filter((c) => c.posting === 'manual' && c.is_active)
  const record = useRecordIncome()

  const [entryDate, setEntryDate] = useState(() => todayPhnomPenh())
  const [typeAccount, setTypeAccount] = useState<CashbookAccount>('cash_usd')
  const [codeInvoice, setCodeInvoice] = useState('')
  const [incomeCode, setIncomeCode] = useState('')
  const [noted, setNoted] = useState('')
  const [currency, setCurrency] = useState<Currency>('USD')
  const [cashIn, setCashIn] = useState('')
  const [mode, setMode] = useState<CashbookMode>('cash')
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [error, setError] = useState<string | null>(null)

  const selectedCode = incomeCode || manualCodes[0]?.code || '0009'

  const handleCurrencyChange = (next: Currency) => {
    setCurrency(next)
    if (next === 'KHR') setTypeAccount('cash_khr')
    else if (typeAccount === 'cash_khr') setTypeAccount('cash_usd')
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedCode) {
      setError('cashbook.codeRequired')
      return
    }
    const minor = parseMinor(cashIn, currency)
    if (minor === null || minor <= 0) {
      setError('cashbook.amountInvalid')
      return
    }
    setError(null)
    record.mutate(
      {
        entryDate,
        typeAccount,
        codeInvoice: emptyToNull(codeInvoice),
        incomeCode: selectedCode,
        noted: emptyToNull(noted),
        cashIn: minorToAmount(minor, currency),
        currency,
        mode,
        idempotencyKey,
      },
      {
        onSuccess: () => {
          onCreated()
          onClose()
        },
        onError: (err) => setError(errorKey(err)),
      },
    )
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="date"
          label={t('cashbook.cols.date')}
          value={entryDate}
          max={todayPhnomPenh()}
          onChange={(e) => setEntryDate(e.target.value)}
          required
        />
        <Select
          label={t('cashbook.cols.typeAccount')}
          value={typeAccount}
          onChange={(e) => setTypeAccount(e.target.value as CashbookAccount)}
        >
          {ACCOUNTS.map((a) => (
            <option key={a} value={a}>
              {t(`cashbook.accounts.${a}`)}
            </option>
          ))}
        </Select>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t('cashbook.cols.code')}
          value={selectedCode}
          onChange={(e) => setIncomeCode(e.target.value)}
          required
        >
          {manualCodes.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} — {localName(c.name, c.name_km, lang)}
            </option>
          ))}
        </Select>
        <Input
          label={t('cashbook.cols.codeInvoice')}
          placeholder={t('cashbook.invoicePlaceholder')}
          value={codeInvoice}
          onChange={(e) => setCodeInvoice(e.target.value)}
          maxLength={100}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Select
          label={t('cashbook.cols.currency')}
          value={currency}
          onChange={(e) => handleCurrencyChange(e.target.value as Currency)}
        >
          <option value="USD">USD ($)</option>
          <option value="KHR">KHR (៛)</option>
        </Select>
        <Input
          label={`${t('cashbook.cols.cashIn')} (${currency})`}
          inputMode={currency === 'KHR' ? 'numeric' : 'decimal'}
          placeholder={currency === 'KHR' ? '0' : '0.00'}
          value={cashIn}
          onChange={(e) => setCashIn(e.target.value)}
          required
        />
        <Select
          label={t('cashbook.cols.mode')}
          value={mode}
          onChange={(e) => setMode(e.target.value as CashbookMode)}
        >
          {MODES.map((m) => (
            <option key={m} value={m}>
              {t(`cashbook.modes.${m}`)}
            </option>
          ))}
        </Select>
      </div>

      <Textarea
        label={t('cashbook.cols.noted')}
        placeholder={t('cashbook.notedPlaceholder')}
        value={noted}
        onChange={(e) => setNoted(e.target.value)}
        maxLength={500}
        rows={2}
      />

      <p className="text-xs text-slate-500">{t('cashbook.incomeAutoHint')}</p>

      {error && <p className="text-sm text-red-700">{t(error)}</p>}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose} disabled={record.isPending}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={record.isPending}>
          {record.isPending ? t('common.saving') : t('cashbook.saveEntry')}
        </Button>
      </div>
    </form>
  )
}
