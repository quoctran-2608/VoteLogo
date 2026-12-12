import { Menu } from 'lucide-react';
import type { AppRoute } from '../../types';
import { Button } from '../ui/Button';

interface AdminHeaderProps {
  sectionTitle: string;
  onOpenMobileMenu: () => void;
  onNavigate: (route: AppRoute) => void;
}

export function AdminHeader({
  sectionTitle,
  onOpenMobileMenu,
  onNavigate,
}: AdminHeaderProps) {
  return (
    <header className="sticky top-0 z-20 h-16 bg-[#FAF9F6]/95 backdrop-blur-sm border-b border-[#E5E2DA] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Mở menu quản trị"
          className="lg:hidden min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-lg text-[#262626] hover:bg-[#FFFFFF] border border-transparent hover:border-[#E5E2DA] transition-colors cursor-pointer shrink-0"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="text-[#73736D] hidden sm:inline whitespace-nowrap">
            Quản trị
          </span>
          <span className="text-[#CFCAC0] hidden sm:inline" aria-hidden="true">
            /
          </span>
          <span className="font-semibold text-[#262626] truncate">
            {sectionTitle}
          </span>
        </div>
      </div>

      <div className="shrink-0">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onNavigate({ area: 'member', page: 'projects' })}
        >
          Xem giao diện thành viên
        </Button>
      </div>
    </header>
  );
}
