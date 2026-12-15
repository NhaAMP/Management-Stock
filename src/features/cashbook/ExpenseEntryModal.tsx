import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { useExpenseCodes } from '@/features/codes/api'
import type { Currency } from '@/lib/currency'
import { todayPhnomPenh } from '@/lib/dates'
import { emptyToNull, errorKey } from '@/lib/errors'
import { localName } from '@/lib/localized'
import { minorToAmount, parseMinor } from '@/lib/money'
import { useRecordExpense, type CashbookAccount, type CashbookMode } from './api'

interface Props {
  open: boolean
  onClose: () => void
  onCreated: () => void
}

const ACCOUNTS: CashbookAccount[] = ['cash_usd', 'cash_khr', 'aba_bank']
const MODES: CashbookMode[] = ['cash', 'transfer', 'qr', 'cheque']

export function ExpenseEntryModal({ open, onClose, onCreated }: Props) {
  const { t } = useTranslation()
  return (
    <Modal open={open} onClose={onClose} title={t('cashbook.newExpenseTitle')}>
      {open && <ExpenseEntryForm onClose={onClose} onCreated={onCreated} />}
    </Modal>
  )
}

function ExpenseEntryForm({ onClose, onCreated }: Omit<Props, 'open'>) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const codesQuery = useExpenseCodes()
  const activeCodes = (codesQuery.data?.codes ?? []).filter((c) => c.is_active)
  const record = useRecordExpense()

  const [entryDate, setEntryDate] = useState(() => todayPhnomPenh())
  const [typeAccount, setTypeAccount] = useState<CashbookAccount>('cash_usd')
  const [codeInvoice, setCodeInvoice] = useState('')
  const [expenseCode, setExpenseCode] = useState('')
  const [payeePayer, setPayeePayer] = useState('')
  const [noted, setNoted] = useState('')
  const [currency, setCurrency] = useState<Currency>('USD')
  const [cashOut, setCashOut] = useState('')
  const [cashIn, setCashIn] = useState('')
  const [mode, setMode] = useState<CashbookMode>('cash')
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [error, setError] = useState<string | null>(null)

  const selectedExpenseCode = expenseCode || activeCodes[0]?.code || '101'

  const handleCurrencyChange = (next: Currency) => {
    setCurrency(next)
    if (next === 'KHR') setTypeAccount('cash_khr')
    else if (typeAccount === 'cash_khr') setTypeAccount('cash_usd')
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedExpenseCode) {
      setError('cashbook.codeRequired')
      return
    }
    const outMinor = cashOut.trim() === '' ? 0 : parseMinor(cashOut, currency)
    const inMinor = cashIn.trim() === '' ? 0 : parseMinor(cashIn, currency)
    if (outMinor === null || inMinor === null || (outMinor === 0 && inMinor === 0)) {
      setError('cashbook.expenseAmountInvalid')
      return
    }
    setError(null)
    record.mutate(
      {
        entryDate,
        typeAccount,
        codeInvoice: emptyToNull(codeInvoice),
        expenseCode: selectedExpenseCode,
        noted: emptyToNull(noted),
        cashIn: minorToAmount(inMinor, currency),
        cashOut: minorToAmount(outMinor, currency),
        currency,
        mode,
        payeePayer: emptyToNull(payeePayer),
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

  const selectedCode = activeCodes.find((c) => c.code === selectedExpenseCode)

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
          value={selectedExpenseCode}
          onChange={(e) => setExpenseCode(e.target.value)}
          required
        >
          {activeCodes.map((c) => (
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

      {selectedCode?.admin_only && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {t('cashbook.adminApprovalNote')}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t('cashbook.cols.currency')}
          value={currency}
          onChange={(e) => handleCurrencyChange(e.target.value as Currency)}
        >
          <option value="USD">USD ($)</option>
          <option value="KHR">KHR (៛)</option>
        </Select>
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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={`${t('cashbook.cols.cashOut')} (${currency})`}
          inputMode={currency === 'KHR' ? 'numeric' : 'decimal'}
          placeholder={currency === 'KHR' ? '0' : '0.00'}
          value={cashOut}
          onChange={(e) => setCashOut(e.target.value)}
        />
        <Input
          label={`${t('cashbook.cols.cashIn')} (${currency})`}
          inputMode={currency === 'KHR' ? 'numeric' : 'decimal'}
          placeholder={currency === 'KHR' ? '0' : '0.00'}
          value={cashIn}
          onChange={(e) => setCashIn(e.target.value)}
        />
      </div>
      <p className="text-xs text-slate-500">{t('cashbook.cashInRefundHint')}</p>

      <Input
        label={t('cashbook.cols.payeePayer')}
        placeholder={t('cashbook.payeePlaceholder')}
        value={payeePayer}
        onChange={(e) => setPayeePayer(e.target.value)}
        maxLength={200}
      />

      <Textarea
        label={t('cashbook.cols.noted')}
        placeholder={t('cashbook.notedPlaceholder')}
        value={noted}
        onChange={(e) => setNoted(e.target.value)}
        maxLength={500}
        rows={2}
      />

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
