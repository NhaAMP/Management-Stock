import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { StockHistory } from '@/features/stock/StockHistory'
import { StockMovementForm } from '@/features/stock/StockMovementForm'
import { StockOutApprovals } from '@/features/stock/StockOutApprovals'
import { useAuth } from '@/features/auth/useAuth'
import { can } from '@/config/permissions'
import { cn } from '@/lib/cn'

type Tab = 'in' | 'out' | 'approvals' | 'history'

export default function StockPage() {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const canRecord = can(profile?.role, 'recordStockAndSales')
  const canOpening = can(profile?.role, 'recordOpeningStock')

  const tabs: Tab[] = canRecord ? ['in', 'out', 'approvals', 'history'] : ['approvals', 'history']
  const [tab, setTab] = useState<Tab>(canRecord ? 'in' : 'approvals')

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{t('stock.title')}</h1>
        <p className="text-sm text-slate-600">{t('stock.subtitle')}</p>
      </div>

      {tabs.length > 1 && (
        <div role="tablist" className="inline-flex rounded-lg border border-[#d6d1c4] bg-[#fcfbf8] p-0.5">
          {tabs.map((id) => (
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
              {t(`stock.tabs.${id}`)}
            </button>
          ))}
        </div>
      )}

      {tab === 'history' ? (
        <StockHistory />
      ) : tab === 'approvals' ? (
        <StockOutApprovals />
      ) : (
        <StockMovementForm key={tab} mode={tab} canOpening={canOpening} />
      )}
    </div>
  )
}
