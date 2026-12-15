import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import {
  useSaveExpenseCode,
  useSaveIncomeCode,
  type ExpenseCode,
  type ExpenseGroup,
  type ExpenseKind,
  type IncomeCode,
} from '@/features/codes/api'
import { emptyToNull, errorKey } from '@/lib/errors'
import { localName } from '@/lib/localized'

interface IncomeModalProps {
  open: boolean
  onClose: () => void
  editing: IncomeCode | null
}

export function IncomeCodeModal({ open, onClose, editing }: IncomeModalProps) {
  const { t } = useTranslation()
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? `${editing.code} · ${editing.name}` : t('codes.addIncome')}
    >
      {open && (
        <IncomeCodeForm
          key={editing?.code ?? 'new'}
          editing={editing}
          onClose={onClose}
        />
      )}
    </Modal>
  )
}

function IncomeCodeForm({
  editing,
  onClose,
}: {
  editing: IncomeCode | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const save = useSaveIncomeCode()

  const [code, setCode] = useState(editing?.code ?? '')
  const [name, setName] = useState(editing?.name ?? '')
  const [nameKm, setNameKm] = useState(editing?.name_km ?? '')
  const [posting, setPosting] = useState<'sales' | 'manual'>(editing?.posting ?? 'sales')
  const [note, setNote] = useState(editing?.note ?? '')
  const [isActive, setIsActive] = useState(editing?.is_active ?? true)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const trimmedCode = code.trim()
    const trimmedName = name.trim()

    if (!editing && !/^\d{4}$/.test(trimmedCode)) {
      setError('codes.incomeCodeFormat')
      return
    }
    if (!trimmedName) {
      setError('codes.nameRequired')
      return
    }

    try {
      await save.mutateAsync({
        mode: editing ? 'edit' : 'create',
        code: editing ? editing.code : trimmedCode,
        name: trimmedName,
        name_km: emptyToNull(nameKm),
        note: emptyToNull(note),
        posting,
        is_active: isActive,
      })
      onClose()
    } catch (err) {
      setError(errorKey(err))
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t('codes.codeNumber')}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          disabled={!!editing}
          placeholder="0012"
          maxLength={4}
          inputMode="numeric"
        />
        <Select
          label={t('codes.postingType')}
          value={posting}
          onChange={(e) => setPosting(e.target.value as 'sales' | 'manual')}
        >
          <option value="sales">{t('codes.autoPost')}</option>
          <option value="manual">{t('codes.manualPost')}</option>
        </Select>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t('codes.nameEn')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <Input
          label={t('codes.nameKm')}
          value={nameKm}
          onChange={(e) => setNameKm(e.target.value)}
        />
      </div>

      <Textarea
        label={t('stock.note')}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
      />

      <Checkbox
        label={t('common.active')}
        checked={isActive}
        onChange={(e) => setIsActive(e.target.checked)}
      />

      {error && (
        <p role="alert" className="text-sm text-rose-700">
          {t(error)}
        </p>
      )}

      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={save.isPending}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  )
}

interface ExpenseModalProps {
  open: boolean
  onClose: () => void
  editing: ExpenseCode | null
  groups: ExpenseGroup[]
}

export function ExpenseCodeModal({ open, onClose, editing, groups }: ExpenseModalProps) {
  const { t } = useTranslation()
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? `${editing.code} · ${editing.name}` : t('codes.addExpense')}
    >
      {open && (
        <ExpenseCodeForm
          key={editing?.code ?? 'new'}
          editing={editing}
          groups={groups}
          onClose={onClose}
        />
      )}
    </Modal>
  )
}

function ExpenseCodeForm({
  editing,
  groups,
  onClose,
}: {
  editing: ExpenseCode | null
  groups: ExpenseGroup[]
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const save = useSaveExpenseCode()

  const [code, setCode] = useState(editing?.code ?? '')
  const [groupCode, setGroupCode] = useState(editing?.group_code ?? groups[0]?.code ?? '2.1')
  const [name, setName] = useState(editing?.name ?? '')
  const [nameKm, setNameKm] = useState(editing?.name_km ?? '')
  const [description, setDescription] = useState(editing?.description ?? '')
  const [kind, setKind] = useState<ExpenseKind>(editing?.kind ?? 'expense')
  const [pettyCash, setPettyCash] = useState(editing?.petty_cash ?? false)
  const [adminOnly, setAdminOnly] = useState(editing?.admin_only ?? false)
  const [isActive, setIsActive] = useState(editing?.is_active ?? true)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const trimmedCode = code.trim()
    const trimmedName = name.trim()

    if (!editing && !/^\d{3}$/.test(trimmedCode)) {
      setError('codes.expenseCodeFormat')
      return
    }
    if (!trimmedName) {
      setError('codes.nameRequired')
      return
    }

    try {
      await save.mutateAsync({
        mode: editing ? 'edit' : 'create',
        code: editing ? editing.code : trimmedCode,
        group_code: groupCode,
        name: trimmedName,
        name_km: emptyToNull(nameKm),
        description: emptyToNull(description),
        kind,
        admin_only: adminOnly,
        petty_cash: pettyCash,
        is_active: isActive,
      })
      onClose()
    } catch (err) {
      setError(errorKey(err))
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t('codes.codeNumber')}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          disabled={!!editing}
          placeholder="145"
          maxLength={3}
          inputMode="numeric"
        />
        <Select
          label={t('codes.group')}
          value={groupCode}
          onChange={(e) => setGroupCode(e.target.value)}
        >
          {groups.map((g) => (
            <option key={g.code} value={g.code}>
              {g.code} · {localName(g.name, g.name_km, lang)}
            </option>
          ))}
        </Select>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t('codes.nameEn')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <Input
          label={t('codes.nameKm')}
          value={nameKm}
          onChange={(e) => setNameKm(e.target.value)}
        />
      </div>

      <Select
        label={t('codes.kindLabel')}
        value={kind}
        onChange={(e) => setKind(e.target.value as ExpenseKind)}
      >
        <option value="expense">{t('codes.kinds.expense')}</option>
        <option value="receivable">{t('codes.kinds.receivable')}</option>
        <option value="non_cash">{t('codes.kinds.non_cash')}</option>
        <option value="debt_payment">{t('codes.kinds.debt_payment')}</option>
      </Select>

      <Textarea
        label={t('codes.description')}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={2}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Checkbox
          label={t('codes.pettyCash')}
          checked={pettyCash}
          onChange={(e) => setPettyCash(e.target.checked)}
        />
        <Checkbox
          label={t('codes.adminOnly')}
          checked={adminOnly}
          onChange={(e) => setAdminOnly(e.target.checked)}
        />
        <Checkbox
          label={t('common.active')}
          checked={isActive}
          onChange={(e) => setIsActive(e.target.checked)}
        />
      </div>

      {error && (
        <p role="alert" className="text-sm text-rose-700">
          {t(error)}
        </p>
      )}

      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={save.isPending}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  )
}
