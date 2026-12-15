import { forwardRef, useId, type InputHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  error?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, className, id, ...props },
  ref,
) {
  const autoId = useId()
  const inputId = id ?? autoId

  return (
    <div className="space-y-1">
      <label htmlFor={inputId} className="block text-sm font-medium text-[#374151]">
        {label}
      </label>
      <input
        ref={ref}
        id={inputId}
        aria-invalid={!!error}
        aria-describedby={error ? `${inputId}-error` : undefined}
        className={cn(
          'h-10 w-full rounded-lg border bg-[#fcfbf8] px-3 text-sm text-[#1f2937] outline-none transition-colors',
          'focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/20',
          error ? 'border-rose-600' : 'border-[#d6d1c4]',
          className,
        )}
        {...props}
      />
      {error && (
        <p id={`${inputId}-error`} role="alert" className="text-sm text-rose-700">
          {error}
        </p>
      )}
    </div>
  )
})
