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
          className="block text-sm font-medium text-[#232924]"
        >
          {label}
        </label>
      )}
      <div className="relative">
        {leftIcon && (
          <span
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5F665D]"
            aria-hidden="true"
          >
            {leftIcon}
          </span>
        )}
        <input
          id={id}
          className={[
            'w-full min-h-[44px] rounded-lg bg-[#FFFFFF] border border-[#E2DDD0] text-[15px] text-[#232924]',
            'placeholder:text-[#8C9187] transition-colors duration-150',
            'hover:border-[#C8C0AE] focus:border-[#2E6B55] focus:outline-none focus:ring-2 focus:ring-[#2E6B55]/15',
            leftIcon ? 'pl-10 pr-4' : 'px-4',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
          {...rest}
        />
      </div>
      {helperText && (
        <p className="text-xs text-[#5F665D]">{helperText}</p>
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
          className="block text-sm font-medium text-[#232924]"
        >
          {label}
        </label>
      )}
      <textarea
        id={id}
        rows={rows}
        className={[
          'w-full rounded-lg bg-[#FFFFFF] border border-[#E2DDD0] px-4 py-3 text-[15px] text-[#232924]',
          'placeholder:text-[#8C9187] transition-colors duration-150 resize-y',
          'hover:border-[#C8C0AE] focus:border-[#2E6B55] focus:outline-none focus:ring-2 focus:ring-[#2E6B55]/15',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      />
      {helperText && (
        <p className="text-xs text-[#5F665D]">{helperText}</p>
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
          className="block text-sm font-medium text-[#232924]"
        >
          {label}
        </label>
      )}
      <select
        id={id}
        className={[
          'w-full min-h-[44px] rounded-lg bg-[#FFFFFF] border border-[#E2DDD0] px-4 text-[15px] text-[#232924]',
          'transition-colors duration-150 cursor-pointer',
          'hover:border-[#C8C0AE] focus:border-[#2E6B55] focus:outline-none focus:ring-2 focus:ring-[#2E6B55]/15',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      >
        {children}
      </select>
      {helperText && (
        <p className="text-xs text-[#5F665D]">{helperText}</p>
      )}
    </div>
  );
}
