import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Archive, BookOpen, Building2, Coins, Plus, RotateCcw } from 'lucide-react'
import {
  BackupRestoreSection,
  SystemResetCardsSection,
} from '@/features/admin/SystemResetSection'
import CodesPage from '@/pages/CodesPage'
import { cn } from '@/lib/cn'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { Textarea } from '@/components/ui/Textarea'
import {
  useAddExchangeRate,
  useExchangeRates,
  useFullCompanySettings,
  useUpdateCompanySettings,
  type FullCompanySettings,
} from '@/features/admin/api'
import type { Currency } from '@/lib/currency'
import { formatDate, formatDateTime, todayPhnomPenh } from '@/lib/dates'
import { emptyToNull, errorKey } from '@/lib/errors'

const SETTINGS_NAV = [
  { to: '/settings/general', labelKey: 'settings.nav.general', icon: Building2 },
  { to: '/settings/currency', labelKey: 'settings.nav.currency', icon: Coins },
  { to: '/settings/codes', labelKey: 'settings.nav.codes', icon: BookOpen },
  { to: '/settings/backups', labelKey: 'settings.nav.backups', icon: Archive },
  { to: '/settings/system-reset', labelKey: 'settings.nav.systemReset', icon: RotateCcw, danger: true },
]

export default function SettingsPage() {
  const { t } = useTranslation()

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1f2937]">{t('settings.title')}</h1>
        <p className="text-sm text-[#6b7280]">{t('settings.subtitle')}</p>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <nav
          aria-label={t('settings.title')}
          className="flex shrink-0 gap-1.5 overflow-x-auto rounded-xl border border-[#e6e2d8] bg-[#fcfbf8] p-1.5 lg:w-60 lg:flex-col lg:p-2"
        >
          {SETTINGS_NAV.map(({ to, labelKey, icon: Icon, danger }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isActive
                    ? danger
                      ? 'bg-rose-700 text-white shadow-sm'
                      : 'bg-[#0f766e] text-white shadow-sm'
                    : danger
                      ? 'text-rose-800 hover:bg-rose-50'
                      : 'text-[#374151] hover:bg-[#f0eee6]',
                )
              }
            >
              <Icon className="size-4 shrink-0" />
              <span className="whitespace-nowrap">{t(labelKey)}</span>
            </NavLink>
          ))}
        </nav>

        <div className="min-w-0 flex-1">
          <Outlet />
        </div>
      </div>
    </div>
  )
}

function GeneralSettingsPage() {
  const { t } = useTranslation()
  const settings = useFullCompanySettings()

  return (
    <div className="space-y-6">
      {settings.isPending && (
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      )}

      {settings.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-red-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void settings.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}

      {settings.data && <CompanySettingsForm key={settings.data.company_name} initial={settings.data} />}
    </div>
  )
}

function CurrencySettingsPage() {
  return <ExchangeRateSection />
}

function CodesSettingsPage() {
  return <CodesPage />
}

function BackupsSettingsPage() {
  return <BackupRestoreSection />
}

function SystemResetSettingsPage() {
  return <SystemResetCardsSection />
}

SettingsPage.General = GeneralSettingsPage
SettingsPage.Currency = CurrencySettingsPage
SettingsPage.Codes = CodesSettingsPage
SettingsPage.Backups = BackupsSettingsPage
SettingsPage.SystemReset = SystemResetSettingsPage

function CompanySettingsForm({ initial }: { initial: FullCompanySettings }) {
  const { t } = useTranslation()
  const update = useUpdateCompanySettings()

  const [companyName, setCompanyName] = useState(initial.company_name)
  const [companyNameKm, setCompanyNameKm] = useState(initial.company_name_km ?? '')
  const [phone, setPhone] = useState(initial.phone ?? '')
  const [email, setEmail] = useState(initial.email ?? '')
  const [taxId, setTaxId] = useState(initial.tax_id ?? '')
  const [address, setAddress] = useState(initial.address ?? '')
  const [invoiceFooter, setInvoiceFooter] = useState(initial.invoice_footer ?? '')
  const [defaultCurrency, setDefaultCurrency] = useState<Currency>(initial.default_currency)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!companyName.trim()) {
      setError('settings.companyNameRequired')
      return
    }
    setError(null)
    setSaved(false)
    update.mutate(
      {
        company_name: companyName.trim(),
        company_name_km: emptyToNull(companyNameKm),
        phone: emptyToNull(phone),
        email: emptyToNull(email),
        tax_id: emptyToNull(taxId),
        address: emptyToNull(address),
        invoice_footer: emptyToNull(invoiceFooter),
        default_currency: defaultCurrency,
      },
      {
        onSuccess: () => setSaved(true),
        onError: (err) => setError(errorKey(err)),
      },
    )
  }

  return (
    <Card title={t('settings.companyTitle')}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={t('settings.companyName')}
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            required
          />
          <Input
            label={t('settings.companyNameKm')}
            value={companyNameKm}
            onChange={(e) => setCompanyNameKm(e.target.value)}
          />
          <Input
            label={t('settings.phone')}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <Input
            label={t('settings.email')}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Input
            label={t('settings.taxId')}
            value={taxId}
            onChange={(e) => setTaxId(e.target.value)}
          />
          <Select
            label={t('settings.defaultCurrency')}
            value={defaultCurrency}
            onChange={(e) => setDefaultCurrency(e.target.value as Currency)}
          >
            <option value="USD">USD ($)</option>
            <option value="KHR">KHR (៛)</option>
          </Select>
        </div>

        <Textarea
          label={t('settings.address')}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          rows={2}
        />

        <Textarea
          label={t('settings.invoiceFooter')}
          value={invoiceFooter}
          onChange={(e) => setInvoiceFooter(e.target.value)}
          rows={2}
        />

        {saved && (
          <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">
            {t('settings.saved')}
          </p>
        )}
        {error && <p className="text-sm text-red-700">{t(error)}</p>}

        <div className="flex justify-end">
          <Button type="submit" disabled={update.isPending}>
            {update.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

function ExchangeRateSection() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const rates = useExchangeRates()
  const addRate = useAddExchangeRate()

  const [rateDate, setRateDate] = useState(() => todayPhnomPenh())
  const [khrPerUsd, setKhrPerUsd] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const val = Number(khrPerUsd)
    if (!Number.isFinite(val) || val <= 0) {
      setError('settings.rateInvalid')
      return
    }
    setError(null)
    setSaved(false)
    addRate.mutate(
      { rate_date: rateDate, khr_per_usd: Math.round(val * 100) / 100 },
      {
        onSuccess: () => {
          setKhrPerUsd('')
          setSaved(true)
        },
        onError: (err) => setError(errorKey(err)),
      },
    )
  }

  return (
    <Card title={t('settings.ratesTitle')}>
      <form onSubmit={submit} className="mb-5 grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
        <Input
          type="date"
          label={t('settings.rateDate')}
          value={rateDate}
          onChange={(e) => setRateDate(e.target.value)}
          required
        />
        <Input
          label={t('settings.khrPerUsd')}
          inputMode="decimal"
          placeholder="4100"
          value={khrPerUsd}
          onChange={(e) => setKhrPerUsd(e.target.value)}
          required
        />
        <Button type="submit" disabled={addRate.isPending}>
          <Plus className="size-4" />
          {addRate.isPending ? t('common.saving') : t('settings.addRate')}
        </Button>
      </form>

      {saved && (
        <p role="status" className="mb-3 rounded-lg bg-green-50 p-3 text-sm text-green-800">
          {t('settings.rateSaved')}
        </p>
      )}
      {error && <p className="mb-3 text-sm text-red-700">{t(error)}</p>}

      {rates.isPending && (
        <div className="flex justify-center py-4">
          <Spinner />
        </div>
      )}

      {rates.data && (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#e6e2d8] text-sm">
            <thead className="bg-[#efede6] text-left text-xs font-semibold uppercase text-[#4b5563]">
              <tr>
                <th className="px-3 py-2">{t('settings.rateDate')}</th>
                <th className="px-3 py-2 text-right">{t('settings.khrPerUsd')}</th>
                <th className="px-3 py-2 text-right">{t('settings.recordedAt')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edeae2]">
              {rates.data.map((r, idx) => (
                <tr key={r.id} className={idx === 0 ? 'bg-teal-50/50 font-semibold' : ''}>
                  <td className="px-3 py-2">
                    {formatDate(r.rate_date, lang)}
                    {idx === 0 && (
                      <span className="ml-2 text-xs text-[#0f766e]">({t('settings.current')})</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {r.khr_per_usd.toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-right text-xs text-slate-500">
                    {formatDateTime(r.created_at, lang)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
