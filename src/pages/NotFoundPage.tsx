import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

export default function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <div className="py-16 text-center">
      <h1 className="text-2xl font-bold">{t('common.notFound')}</h1>
      <Link to="/" className="mt-4 inline-block text-[#0f766e] hover:underline">
        {t('common.backHome')}
      </Link>
    </div>
  )
}
