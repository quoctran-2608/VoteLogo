import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import { Button } from './Button';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="bg-[#FFFFFF] border border-[#E5E2DA] rounded-xl px-6 py-14 text-center flex flex-col items-center justify-center">
      <div className="w-12 h-12 rounded-xl bg-[#FAF9F6] border border-[#E5E2DA] flex items-center justify-center text-[#73736D]">
        {icon ?? <Inbox className="w-5 h-5" aria-hidden="true" />}
      </div>
      <h3 className="mt-4 text-base font-semibold text-[#262626]">{title}</h3>
      <p className="mt-1.5 text-sm text-[#73736D] max-w-md leading-relaxed">
        {description}
      </p>
      {actionLabel && onAction && (
        <div className="mt-5">
          <Button variant="secondary" size="md" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
