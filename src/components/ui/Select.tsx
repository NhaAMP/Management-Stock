import { forwardRef, useId, type SelectHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string
  hideLabel?: boolean
  error?: string
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hideLabel, error, className, id, children, ...props },
  ref,
) {
  const autoId = useId()
  const selectId = id ?? autoId
  return (
    <div className="space-y-1">
      <label
        htmlFor={selectId}
        className={cn('block text-sm font-medium text-[#374151]', hideLabel && 'sr-only')}
      >
        {label}
      </label>
      <select
        ref={ref}
        id={selectId}
        aria-invalid={!!error}
        className={cn(
          'h-10 w-full rounded-lg border bg-[#fcfbf8] px-3 text-sm text-[#1f2937] outline-none transition-colors',
          'focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/20',
          error ? 'border-rose-600' : 'border-[#d6d1c4]',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      {error && (
        <p role="alert" className="text-sm text-rose-700">
          {error}
        </p>
      )}
    </div>
  )
})
