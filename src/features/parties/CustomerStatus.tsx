import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/Badge'
import { formatMoney } from '@/lib/currency'
import { formatDate } from '@/lib/dates'
import type { Party } from './api'

/** New / Returning badge and purchase summary. Renders nothing for suppliers. */
export function CustomerStatus({ party }: { party: Party }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  if (party.sales_count === undefined) return null

  const isNew = party.sales_count === 0

  return (
    <div className="space-y-0.5 pt-0.5">
      <Badge tone={isNew ? 'blue' : 'green'}>
        {t(isNew ? 'parties.newCustomer' : 'parties.returningCustomer')}
      </Badge>
      <div className="text-xs text-slate-500">
        {isNew || !party.last_sale_date
          ? t('parties.noPurchases')
          : t('parties.purchaseStats', {
              count: party.sales_count,
              last: formatDate(party.last_sale_date, lang),
              total: formatMoney(party.total_spent_usd ?? 0, 'USD', lang),
            })}
      </div>
    </div>
  )
}
