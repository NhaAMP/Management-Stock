import { forwardRef, useId, type TextareaHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string
  error?: string
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, error, className, id, ...props },
  ref,
) {
  const autoId = useId()
  const areaId = id ?? autoId
  return (
    <div className="space-y-1">
      <label htmlFor={areaId} className="block text-sm font-medium text-[#374151]">
        {label}
      </label>
      <textarea
        ref={ref}
        id={areaId}
        rows={3}
        aria-invalid={!!error}
        className={cn(
          'w-full rounded-lg border bg-[#fcfbf8] px-3 py-2 text-sm text-[#1f2937] outline-none transition-colors',
          'focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/20',
          error ? 'border-rose-600' : 'border-[#d6d1c4]',
          className,
        )}
        {...props}
      />
      {error && (
        <p role="alert" className="text-sm text-rose-700">
          {error}
        </p>
      )}
    </div>
  )
})
