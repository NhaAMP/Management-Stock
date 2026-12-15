import { forwardRef, type InputHTMLAttributes } from 'react'

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string
  hint?: string
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, hint, ...props },
  ref,
) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input
        ref={ref}
        type="checkbox"
        className="mt-0.5 size-5 shrink-0 rounded border-[#d6d1c4] accent-[#0f766e]"
        {...props}
      />
      <span className="text-sm">
        <span className="font-medium text-[#1f2937]">{label}</span>
        {hint && <span className="block text-[#6b7280]">{hint}</span>}
      </span>
    </label>
  )
})
