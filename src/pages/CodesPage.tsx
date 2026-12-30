import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/features/auth/useAuth'
import { ExpenseCodeModal, IncomeCodeModal } from '@/features/codes/CodeModals'
import {
  useCategoryMap,
  useDeleteUnusedIncomeCode,
  useExpenseCodes,
  useIncomeCodes,
  type ExpenseCode,
  type IncomeCode,
} from '@/features/codes/api'
import { db } from '@/lib/db'
import { errorKey } from '@/lib/errors'
import { localName } from '@/lib/localized'
import { cn } from '@/lib/cn'

type Tab = 'income' | 'expense'

export default function CodesPage() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>('income')

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{t('codes.title')}</h1>
        <p className="text-sm text-slate-600">{t('codes.subtitle')}</p>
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
            {t(`codes.tabs.${id}`)}
          </button>
        ))}
      </div>

      {tab === 'income' ? <IncomeTab /> : <ExpenseTab />}
    </div>
  )
}

function LoadState({
  isPending,
  isError,
  retry,
}: {
  isPending: boolean
  isError: boolean
  retry: () => void
}) {
  const { t } = useTranslation()
  if (isPending)
    return (
      <div className="flex justify-center py-8">
        <Spinner />
      </div>
    )
  if (isError)
    return (
      <div className="space-y-3 py-4 text-center text-sm">
        <p className="text-red-700">{t('common.loadError')}</p>
        <Button variant="secondary" size="sm" onClick={retry}>
          {t('common.retry')}
        </Button>
      </div>
    )
  return null
}

function IncomeTab() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const codes = useIncomeCodes()
  const deleteCode = useDeleteUnusedIncomeCode()
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<IncomeCode | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<IncomeCode | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)

  return (
    <div className="space-y-4">
      {flash && (
        <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
          {flash}
        </p>
      )}
      <Card
        title={
          <div className="flex items-center justify-between gap-2">
            <span>{t('codes.incomeTitle')}</span>
            <Button
              size="sm"
              onClick={() => {
                setEditing(null)
                setModalOpen(true)
              }}
            >
              <Plus className="size-4" />
              {t('codes.addIncome')}
            </Button>
          </div>
        }
      >
        <LoadState
          isPending={codes.isPending}
          isError={codes.isError}
          retry={() => void codes.refetch()}
        />
        {codes.data && (
          <ul className="divide-y divide-[#edeae2]">
            {codes.data.map((c) => (
              <li
                key={c.code}
                className={cn(
                  'flex items-center justify-between gap-3 py-2.5',
                  !c.is_active && 'opacity-55',
                )}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="font-mono text-sm font-semibold text-[#0f766e]">{c.code}</span>
                  <div className="min-w-0">
                    <div className="truncate text-sm">{localName(c.name, c.name_km, lang)}</div>
                    {c.note && <div className="truncate text-xs text-[#6b7280]">{c.note}</div>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {!c.is_active && <Badge tone="slate">{t('common.inactive')}</Badge>}
                  <Badge tone={c.posting === 'sales' ? 'green' : 'amber'}>
                    {t(c.posting === 'sales' ? 'codes.autoPost' : 'codes.manualPost')}
                  </Badge>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('common.edit')}
                    onClick={() => {
                      setEditing(c)
                      setModalOpen(true)
                    }}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  {isAdmin && c.code !== '0008' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('codes.deleteUnused')}
                      title={t('codes.deleteUnused')}
                      onClick={() => {
                        setDeleteError(null)
                        setFlash(null)
                        setDeleteTarget(c)
                      }}
                    >
                      <Trash2 className="size-4 text-rose-700" />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <CategoryMapping codes={codes.data ?? []} />

      <IncomeCodeModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        editing={editing}
      />

      <Modal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title={t('codes.deleteConfirmTitle')}
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="rounded-lg bg-[#efede6] p-3 text-sm">
              <span className="font-mono font-semibold text-[#0f766e]">{deleteTarget.code}</span>
              {' · '}
              <span className="font-medium text-[#1f2937]">
                {localName(deleteTarget.name, deleteTarget.name_km, lang)}
              </span>
            </div>
            <p className="text-sm text-[#4b5563]">{t('codes.deleteConfirmBody')}</p>
            {deleteError && (
              <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
                {t(deleteError)}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                loading={deleteCode.isPending}
                onClick={() => {
                  setDeleteError(null)
                  deleteCode.mutate(deleteTarget.code, {
                    onSuccess: () => {
                      setDeleteTarget(null)
                      setFlash(t('codes.deleted'))
                    },
                    onError: (err) => setDeleteError(errorKey(err)),
                  })
                }}
              >
                {t('codes.deleteUnused')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function CategoryMapping({ codes }: { codes: IncomeCode[] }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const queryClient = useQueryClient()
  const cats = useCategoryMap()
  const [message, setMessage] = useState<string | null>(null)

  const update = useMutation({
    mutationFn: async ({ id, code }: { id: string; code: string }) => {
      const { error } = await db
        .from('categories')
        .update({ income_code: code || null })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      setMessage(null)
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
    },
    onError: (err) => setMessage(errorKey(err)),
  })

  const salesCodes = codes.filter((c) => c.posting === 'sales' && c.is_active)
  const unmapped = (cats.data ?? []).filter((c) => c.is_active && !c.income_code).length

  return (
    <Card title={t('codes.mappingTitle')}>
      <p className="mb-3 text-sm text-slate-600">{t('codes.mappingHint')}</p>

      {unmapped > 0 && (
        <p role="status" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          {t('codes.unmapped', { count: unmapped })}
        </p>
      )}
      {message && (
        <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {t(message)}
        </p>
      )}

      <LoadState
        isPending={cats.isPending}
        isError={cats.isError}
        retry={() => void cats.refetch()}
      />
      {cats.data && cats.data.length === 0 && (
        <p className="py-4 text-center text-sm text-slate-500">{t('catalog.empty')}</p>
      )}

      {cats.data && cats.data.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {cats.data.map((c) => (
            <li key={c.id} className="grid items-center gap-2 py-2.5 sm:grid-cols-2">
              <div className="flex items-center gap-2 text-sm font-medium">
                <span className="truncate">{localName(c.name, c.name_km, lang)}</span>
                {!c.is_active && <Badge tone="slate">{t('common.inactive')}</Badge>}
              </div>
              <Select
                label={localName(c.name, c.name_km, lang)}
                hideLabel
                value={c.income_code ?? ''}
                disabled={update.isPending && update.variables?.id === c.id}
                onChange={(e) => update.mutate({ id: c.id, code: e.target.value })}
              >
                <option value="">{t('codes.noCode')}</option>
                {salesCodes.map((code) => (
                  <option key={code.code} value={code.code}>
                    {code.code} · {localName(code.name, code.name_km, lang)}
                  </option>
                ))}
              </Select>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function ExpenseTab() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const data = useExpenseCodes()
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<ExpenseCode | null>(null)

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          size="sm"
          disabled={!data.data}
          onClick={() => {
            setEditing(null)
            setModalOpen(true)
          }}
        >
          <Plus className="size-4" />
          {t('codes.addExpense')}
        </Button>
      </div>

      <LoadState
        isPending={data.isPending}
        isError={data.isError}
        retry={() => void data.refetch()}
      />
      {data.data?.groups.map((g) => {
        const rows = data.data.codes.filter((c) => c.group_code === g.code)
        if (rows.length === 0) return null
        return (
          <Card
            key={g.code}
            title={
              <span>
                {g.code} · {localName(g.name, g.name_km, lang)}
              </span>
            }
          >
            <ul className="divide-y divide-[#edeae2]">
              {rows.map((c) => (
                <li
                  key={c.code}
                  className={cn(
                    'flex items-start justify-between gap-3 py-2.5',
                    !c.is_active && 'opacity-55',
                  )}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="font-mono text-sm font-semibold text-[#0f766e]">{c.code}</span>
                    <div className="min-w-0">
                      <div className="text-sm">{localName(c.name, c.name_km, lang)}</div>
                      {c.description && (
                        <div className="text-xs text-[#6b7280]">{c.description}</div>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <div className="flex flex-col items-end gap-1">
                      {!c.is_active && <Badge tone="slate">{t('common.inactive')}</Badge>}
                      {c.kind !== 'expense' && (
                        <Badge tone="amber">{t(`codes.kinds.${c.kind}`)}</Badge>
                      )}
                      {c.admin_only && <Badge tone="red">{t('codes.adminOnly')}</Badge>}
                      {c.petty_cash && <Badge tone="blue">{t('codes.pettyCash')}</Badge>}
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('common.edit')}
                      onClick={() => {
                        setEditing(c)
                        setModalOpen(true)
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )
      })}

      <ExpenseCodeModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        editing={editing}
        groups={data.data?.groups ?? []}
      />
    </div>
  )
}
