import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Always float centered in the viewport on both mobile and desktop */
  centered?: boolean;
  /** Prevent closing via backdrop/Escape/X while an async action is in flight */
  disableClose?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}

const SIZE_CLASSES = {
  sm: 'max-w-[410px]',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  size = 'md',
  centered = false,
  disableClose = false,
  footer,
  children,
}: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const disableCloseRef = useRef(disableClose);
  onCloseRef.current = onClose;
  disableCloseRef.current = disableClose;

  useEffect(() => {
    if (!isOpen) return;

    const previousActiveElement =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const savedScrollY = window.scrollY;
    const previousOverflow = document.body.style.overflow;
    const previousOverscroll = document.body.style.overscrollBehavior;

    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !disableCloseRef.current) {
        event.preventDefault();
        onCloseRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    // Move focus into the dialog cleanly without shifting background scroll
    const focusRaf = window.requestAnimationFrame(() => {
      dialogRef.current?.focus({ preventScroll: true });
    });

    return () => {
      window.cancelAnimationFrame(focusRaf);
      document.body.style.overflow = previousOverflow;
      document.body.style.overscrollBehavior = previousOverscroll;
      window.removeEventListener('keydown', handleKeyDown);

      // Restore exact scroll position and trigger focus on close
      window.requestAnimationFrame(() => {
        if (Math.abs(window.scrollY - savedScrollY) > 1) {
          window.scrollTo({ top: savedScrollY, behavior: 'auto' });
        }
        if (previousActiveElement && document.contains(previousActiveElement)) {
          previousActiveElement.focus({ preventScroll: true });
        }
      });
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleRequestClose = () => {
    if (!disableClose) {
      onClose();
    }
  };

  return (
    <div
      className={[
        'fixed inset-0 z-50 flex justify-center bg-[#232924]/48 backdrop-blur-[2px]',
        centered
          ? 'items-center p-4 sm:p-6'
          : 'items-end sm:items-center p-0 sm:p-6',
      ].join(' ')}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={handleRequestClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={[
          'w-full bg-[#FFFFFF] border border-[#E2DDD0] shadow-[0_24px_60px_-20px_rgba(35,41,36,0.32)]',
          centered
            ? 'rounded-2xl max-h-[min(90dvh,90vh)]'
            : 'rounded-t-2xl sm:rounded-xl max-h-[92vh]',
          'flex flex-col overflow-hidden focus:outline-none',
          SIZE_CLASSES[size],
        ].join(' ')}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 sm:px-6 sm:py-5 border-b border-[#E2DDD0]">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-lg font-semibold text-[#232924] leading-snug"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="mt-1 text-sm text-[#5F665D]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            disabled={disableClose}
            onClick={handleRequestClose}
            aria-label="Đóng cửa sổ"
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-1 flex items-center justify-center rounded-lg text-[#5F665D] hover:text-[#232924] hover:bg-[#F7F5EE] transition-colors cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-5 sm:px-6 sm:py-6 flex-1">
          {children}
        </div>

        {footer && (
          <div className="px-5 py-4 sm:px-6 border-t border-[#E2DDD0] bg-[#F7F5EE]/70 flex flex-wrap items-center justify-end gap-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
