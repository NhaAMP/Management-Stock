import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Plus, Ban } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Checkbox } from '@/components/ui/Checkbox'
import { Input } from '@/components/ui/Input'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/features/auth/useAuth'
import {
  CASHBOOK_PAGE_SIZE,
  useApproveExpense,
  useExpenseEntries,
  useIncomeEntries,
  type ApprovalStatus,
  type ExpenseEntryRow,
  type IncomeEntryRow,
} from '@/features/cashbook/api'
import { ExpenseEntryModal } from '@/features/cashbook/ExpenseEntryModal'
import { IncomeEntryModal } from '@/features/cashbook/IncomeEntryModal'
import { VoidEntryModal } from '@/features/cashbook/VoidEntryModal'
import { useExpenseCodes, useIncomeCodes } from '@/features/codes/api'
import { cn } from '@/lib/cn'
import { formatMoney } from '@/lib/currency'
import { formatDate } from '@/lib/dates'
import { errorKey } from '@/lib/errors'
import { localName } from '@/lib/localized'

type Tab = 'income' | 'expense'

export default function CashbookPage() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>('income')

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{t('cashbook.title')}</h1>
        <p className="text-sm text-slate-600">{t('cashbook.subtitle')}</p>
      </div>

      <div role="tablist" className="inline-flex rounded-lg border border-[#d6d1c4] bg-[#fcfbf8] p-0.5">
        {(['income', 'expense'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              'rounded-md px-4 py-1.5 text-sm font-medium transition-colors',
              tab === id ? 'bg-[#0f766e] text-white' : 'text-[#374151] hover:bg-[#f0eee6]',
            )}
          >
            {t(`cashbook.tabs.${id}`)}
          </button>
        ))}
      </div>

      {tab === 'income' ? <IncomeSheet /> : <ExpenseSheet />}
    </div>
  )
}

function IncomeSheet() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const { profile } = useAuth()
  const isManagerUp = profile?.role === 'admin' || profile?.role === 'manager'

  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [code, setCode] = useState('')
  const [includeVoid, setIncludeVoid] = useState(false)
  const [page, setPage] = useState(1)
  const [modalOpen, setModalOpen] = useState(false)
  const [flash, setFlash] = useState<string | null>(null)
  const [voidTarget, setVoidTarget] = useState<IncomeEntryRow | null>(null)

  const codes = useIncomeCodes()
  const entries = useIncomeEntries({ from, to, code, includeVoid, page })
  const rows = entries.data?.rows ?? []

  const canVoid = (r: IncomeEntryRow) =>
    r.status === 'completed' && !r.sale_id && (isManagerUp || r.created_by === profile?.id)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">{t('cashbook.incomeSubtitle')}</p>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="size-4" />
          {t('cashbook.newIncome')}
        </Button>
      </div>

      {flash && (
        <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">
          {flash}
        </p>
      )}

      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Input
            type="date"
            label={t('cashbook.filters.from')}
            value={from}
            onChange={(e) => {
              setFrom(e.target.value)
              setPage(1)
            }}
          />
          <Input
            type="date"
            label={t('cashbook.filters.to')}
            value={to}
            onChange={(e) => {
              setTo(e.target.value)
              setPage(1)
            }}
          />
          <Select
            label={t('cashbook.cols.code')}
            value={code}
            onChange={(e) => {
              setCode(e.target.value)
              setPage(1)
            }}
          >
            <option value="">{t('common.all')}</option>
            {(codes.data ?? []).map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {localName(c.name, c.name_km, lang)}
              </option>
            ))}
          </Select>
          <div className="flex items-end pb-2">
            <Checkbox
              label={t('cashbook.filters.showVoided')}
              checked={includeVoid}
              onChange={(e) => {
                setIncludeVoid(e.target.checked)
                setPage(1)
              }}
            />
          </div>
        </div>
      </Card>

      {entries.isPending && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}
      {entries.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-red-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void entries.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}
      {entries.isSuccess && rows.length === 0 && (
        <Card>
          <p className="py-6 text-center text-sm text-slate-500">{t('cashbook.emptyIncome')}</p>
        </Card>
      )}

      {rows.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-xl border border-[#e6e2d8] bg-[#fcfbf8] shadow-sm">
            <table className="min-w-full divide-y divide-[#e6e2d8] text-sm">
              <thead className="bg-[#efede6] text-left text-xs font-semibold uppercase tracking-wide text-[#4b5563]">
                <tr>
                  <th className="px-3 py-2.5">{t('cashbook.cols.date')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.typeAccount')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.codeInvoice')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.code')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.noted')}</th>
                  <th className="px-3 py-2.5 text-right">{t('cashbook.cols.cashIn')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.currency')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.mode')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.enteredBy')}</th>
                  <th className="px-3 py-2.5 text-right">{t('cashbook.cols.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const isVoid = r.status === 'void'
                  return (
                    <tr key={r.id} className={cn(isVoid && 'bg-slate-50 text-slate-400 line-through')}>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {formatDate(r.entry_date, lang)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {t(`cashbook.accounts.${r.type_account}`)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs">
                        {r.code_invoice ?? '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="font-mono font-semibold text-[#0f766e]">
                          {r.income_code}
                        </span>{' '}
                        <span className="text-xs text-slate-600">
                          {localName(r.code_name, r.code_name_km, lang)}
                        </span>
                      </td>
                      <td className="max-w-xs px-3 py-2.5">
                        <div className="truncate">{r.noted ?? '—'}</div>
                        {isVoid && r.void_reason && (
                          <div className="mt-0.5 text-xs text-red-600 no-underline">
                            {t('cashbook.voidedReason', { reason: r.void_reason })}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                        {formatMoney(r.cash_in, r.currency, lang)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">{r.currency}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {t(`cashbook.modes.${r.mode}`)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                        {r.created_by_name ?? '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        {isVoid ? (
                          <Badge tone="slate">{t('cashbook.voided')}</Badge>
                        ) : canVoid(r) ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setVoidTarget(r)}
                            title={t('cashbook.voidAction')}
                          >
                            <Ban className="size-3.5 text-red-600" />
                            <span className="text-red-700">{t('cashbook.voidAction')}</span>
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            pageSize={CASHBOOK_PAGE_SIZE}
            total={entries.data?.total ?? 0}
            onChange={setPage}
          />
        </>
      )}

      <IncomeEntryModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={() => setFlash(t('cashbook.incomeSaved'))}
      />

      <VoidEntryModal
        kind="income"
        entryId={voidTarget?.id ?? null}
        summary={
          voidTarget
            ? `${formatDate(voidTarget.entry_date, lang)} · ${voidTarget.income_code} · ${formatMoney(voidTarget.cash_in, voidTarget.currency, lang)}`
            : ''
        }
        onClose={() => setVoidTarget(null)}
      />
    </div>
  )
}

function ExpenseSheet() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const isManagerUp = isAdmin || profile?.role === 'manager'

  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [code, setCode] = useState('')
  const [approvalStatus, setApprovalStatus] = useState<ApprovalStatus | ''>('')
  const [includeVoid, setIncludeVoid] = useState(false)
  const [page, setPage] = useState(1)
  const [modalOpen, setModalOpen] = useState(false)
  const [flash, setFlash] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [voidTarget, setVoidTarget] = useState<ExpenseEntryRow | null>(null)

  const codes = useExpenseCodes()
  const entries = useExpenseEntries({
    from,
    to,
    code,
    approvalStatus,
    includeVoid,
    page,
  })
  const approve = useApproveExpense()
  const rows = entries.data?.rows ?? []

  const canApprove = (r: ExpenseEntryRow) => {
    if (r.status !== 'completed' || r.approval_status !== 'pending') return false
    if (!isManagerUp) return false
    if (r.created_by === profile?.id) return false
    if (r.admin_only && !isAdmin) return false
    return true
  }

  const canVoid = (r: ExpenseEntryRow) => {
    if (r.status !== 'completed') return false
    if (isManagerUp) return true
    return r.created_by === profile?.id && r.approval_status === 'pending'
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">{t('cashbook.expenseSubtitle')}</p>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="size-4" />
          {t('cashbook.newExpense')}
        </Button>
      </div>

      {flash && (
        <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">
          {flash}
        </p>
      )}
      {actionError && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {t(actionError)}
        </p>
      )}

      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
          <Input
            type="date"
            label={t('cashbook.filters.from')}
            value={from}
            onChange={(e) => {
              setFrom(e.target.value)
              setPage(1)
            }}
          />
          <Input
            type="date"
            label={t('cashbook.filters.to')}
            value={to}
            onChange={(e) => {
              setTo(e.target.value)
              setPage(1)
            }}
          />
          <Select
            label={t('cashbook.cols.code')}
            value={code}
            onChange={(e) => {
              setCode(e.target.value)
              setPage(1)
            }}
          >
            <option value="">{t('common.all')}</option>
            {(codes.data?.codes ?? []).map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {localName(c.name, c.name_km, lang)}
              </option>
            ))}
          </Select>
          <Select
            label={t('cashbook.cols.whoApproval')}
            value={approvalStatus}
            onChange={(e) => {
              setApprovalStatus(e.target.value as ApprovalStatus | '')
              setPage(1)
            }}
          >
            <option value="">{t('common.all')}</option>
            <option value="pending">{t('cashbook.pending')}</option>
            <option value="approved">{t('cashbook.approved')}</option>
          </Select>
          <div className="flex items-end pb-2">
            <Checkbox
              label={t('cashbook.filters.showVoided')}
              checked={includeVoid}
              onChange={(e) => {
                setIncludeVoid(e.target.checked)
                setPage(1)
              }}
            />
          </div>
        </div>
      </Card>

      {entries.isPending && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}
      {entries.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-red-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void entries.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}
      {entries.isSuccess && rows.length === 0 && (
        <Card>
          <p className="py-6 text-center text-sm text-slate-500">{t('cashbook.emptyExpense')}</p>
        </Card>
      )}

      {rows.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-xl border border-[#e6e2d8] bg-[#fcfbf8] shadow-sm">
            <table className="min-w-full divide-y divide-[#e6e2d8] text-sm">
              <thead className="bg-[#efede6] text-left text-xs font-semibold uppercase tracking-wide text-[#4b5563]">
                <tr>
                  <th className="px-3 py-2.5">{t('cashbook.cols.date')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.typeAccount')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.codeInvoice')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.code')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.noted')}</th>
                  <th className="px-3 py-2.5 text-right">{t('cashbook.cols.cashIn')}</th>
                  <th className="px-3 py-2.5 text-right">{t('cashbook.cols.cashOut')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.currency')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.mode')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.payeePayer')}</th>
                  <th className="px-3 py-2.5">{t('cashbook.cols.whoApproval')}</th>
                  <th className="px-3 py-2.5 text-right">{t('cashbook.cols.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const isVoid = r.status === 'void'
                  return (
                    <tr key={r.id} className={cn(isVoid && 'bg-slate-50 text-slate-400 line-through')}>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {formatDate(r.entry_date, lang)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {t(`cashbook.accounts.${r.type_account}`)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs">
                        {r.code_invoice ?? '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="font-mono font-semibold text-[#0f766e]">
                          {r.expense_code}
                        </span>{' '}
                        <span className="text-xs text-slate-600">
                          {localName(r.code_name, r.code_name_km, lang)}
                        </span>
                      </td>
                      <td className="max-w-xs px-3 py-2.5">
                        <div className="truncate">{r.noted ?? '—'}</div>
                        {isVoid && r.void_reason && (
                          <div className="mt-0.5 text-xs text-red-600 no-underline">
                            {t('cashbook.voidedReason', { reason: r.void_reason })}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        {r.cash_in > 0 ? formatMoney(r.cash_in, r.currency, lang) : '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                        {r.cash_out > 0 ? formatMoney(r.cash_out, r.currency, lang) : '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">{r.currency}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {t(`cashbook.modes.${r.mode}`)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">{r.payee_payer ?? '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {r.approval_status === 'approved' ? (
                          <Badge tone="green">{r.approved_by_name ?? t('cashbook.approved')}</Badge>
                        ) : (
                          <Badge tone="amber">{t('cashbook.pending')}</Badge>
                        )}
                        <div className="mt-0.5 text-xs text-slate-500">
                          {t('cashbook.byUser', { name: r.created_by_name ?? '—' })}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        {isVoid ? (
                          <Badge tone="slate">{t('cashbook.voided')}</Badge>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            {canApprove(r) && (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={approve.isPending}
                                onClick={() => {
                                  setActionError(null)
                                  approve.mutate(r.id, {
                                    onError: (err) => setActionError(errorKey(err)),
                                  })
                                }}
                              >
                                <Check className="size-3.5 text-green-700" />
                                {t('cashbook.approve')}
                              </Button>
                            )}
                            {canVoid(r) && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setVoidTarget(r)}
                                title={t('cashbook.voidAction')}
                              >
                                <Ban className="size-3.5 text-red-600" />
                                <span className="text-red-700">{t('cashbook.voidAction')}</span>
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            pageSize={CASHBOOK_PAGE_SIZE}
            total={entries.data?.total ?? 0}
            onChange={setPage}
          />
        </>
      )}

      <ExpenseEntryModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={() => setFlash(t('cashbook.expenseSaved'))}
      />

      <VoidEntryModal
        kind="expense"
        entryId={voidTarget?.id ?? null}
        summary={
          voidTarget
            ? `${formatDate(voidTarget.entry_date, lang)} · ${voidTarget.expense_code} · ${formatMoney(voidTarget.cash_out || voidTarget.cash_in, voidTarget.currency, lang)}`
            : ''
        }
        onClose={() => setVoidTarget(null)}
      />
    </div>
  )
}
