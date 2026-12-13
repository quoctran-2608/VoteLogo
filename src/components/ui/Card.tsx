import type { HTMLAttributes, ReactNode } from 'react';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
  interactive?: boolean;
  children: ReactNode;
}

const PADDING_CLASSES = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

export function Card({
  padding = 'md',
  interactive = false,
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={[
        'bg-[#FFFDF9]/86 backdrop-blur-md border border-[#E2DDD0]/90 rounded-2xl shadow-[0_12px_32px_-16px_rgba(44,40,30,0.11)]',
        interactive
          ? 'transition-all duration-150 hover:border-[#C8C0AE] hover:bg-[#FFFDF9]/94 hover:shadow-[0_16px_38px_-14px_rgba(44,40,30,0.15)]'
          : '',
        PADDING_CLASSES[padding],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {children}
    </div>
  );
}
