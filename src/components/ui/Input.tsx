import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  leftIcon?: ReactNode;
}

export function Input({
  label,
  helperText,
  leftIcon,
  id,
  className = '',
  ...rest
}: InputProps) {
  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label
          htmlFor={id}
          className="block text-sm font-medium text-[#262626]"
        >
          {label}
        </label>
      )}
      <div className="relative">
        {leftIcon && (
          <span
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#73736D]"
            aria-hidden="true"
          >
            {leftIcon}
          </span>
        )}
        <input
          id={id}
          className={[
            'w-full min-h-[44px] rounded-lg bg-[#FFFFFF] border border-[#E5E2DA] text-[15px] text-[#262626]',
            'placeholder:text-[#9A9890] transition-colors duration-150',
            'hover:border-[#CFCAC0] focus:border-[#536B5D] focus:outline-none focus:ring-2 focus:ring-[#536B5D]/15',
            leftIcon ? 'pl-10 pr-4' : 'px-4',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
          {...rest}
        />
      </div>
      {helperText && (
        <p className="text-xs text-[#73736D]">{helperText}</p>
      )}
    </div>
  );
}

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  helperText?: string;
}

export function Textarea({
  label,
  helperText,
  id,
  className = '',
  rows = 3,
  ...rest
}: TextareaProps) {
  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label
          htmlFor={id}
          className="block text-sm font-medium text-[#262626]"
        >
          {label}
        </label>
      )}
      <textarea
        id={id}
        rows={rows}
        className={[
          'w-full rounded-lg bg-[#FFFFFF] border border-[#E5E2DA] px-4 py-3 text-[15px] text-[#262626]',
          'placeholder:text-[#9A9890] transition-colors duration-150 resize-y',
          'hover:border-[#CFCAC0] focus:border-[#536B5D] focus:outline-none focus:ring-2 focus:ring-[#536B5D]/15',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      />
      {helperText && (
        <p className="text-xs text-[#73736D]">{helperText}</p>
      )}
    </div>
  );
}

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  helperText?: string;
  children: ReactNode;
}

export function Select({
  label,
  helperText,
  id,
  className = '',
  children,
  ...rest
}: SelectProps) {
  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label
          htmlFor={id}
          className="block text-sm font-medium text-[#262626]"
        >
          {label}
        </label>
      )}
      <select
        id={id}
        className={[
          'w-full min-h-[44px] rounded-lg bg-[#FFFFFF] border border-[#E5E2DA] px-4 text-[15px] text-[#262626]',
          'transition-colors duration-150 cursor-pointer',
          'hover:border-[#CFCAC0] focus:border-[#536B5D] focus:outline-none focus:ring-2 focus:ring-[#536B5D]/15',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      >
        {children}
      </select>
      {helperText && (
        <p className="text-xs text-[#73736D]">{helperText}</p>
      )}
    </div>
  );
}
