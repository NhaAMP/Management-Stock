import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/cn'

const LANGS = [
  { code: 'en', label: 'EN' },
  { code: 'km', label: 'ខ្មែរ' },
] as const

export function LanguageSwitcher() {
  const { i18n, t } = useTranslation()

  return (
    <div
      role="group"
      aria-label={t('app.language')}
      className="inline-flex rounded-lg border border-[#d6d1c4] bg-[#fcfbf8] p-0.5"
    >
      {LANGS.map(({ code, label }) => (
        <button
          key={code}
          type="button"
          onClick={() => i18n.changeLanguage(code)}
          aria-pressed={i18n.language === code}
          className={cn(
            'rounded-md px-3 py-1 text-sm font-medium transition-colors',
            i18n.language === code
              ? 'bg-[#0f766e] text-white'
              : 'text-[#374151] hover:bg-[#f0eee6]',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
