import { BarChart3, FolderKanban, Images, UserCheck } from 'lucide-react';
import type { AppRoute } from '../../types';
import { DEFAULT_PROJECT_SLUG } from '../../utils/router';
import { Button } from '../ui/Button';

interface MemberHeaderProps {
  currentRoute: Extract<AppRoute, { area: 'member' }>;
  activeProjectSlug: string;
  onNavigate: (route: AppRoute) => void;
}

export function MemberHeader({
  currentRoute,
  activeProjectSlug,
  onNavigate,
}: MemberHeaderProps) {
  const gallerySlug = activeProjectSlug || DEFAULT_PROJECT_SLUG;

  const navItems: Array<{
    key: Extract<AppRoute, { area: 'member' }>['page'];
    label: string;
    route: AppRoute;
    icon: typeof FolderKanban;
  }> = [
    {
      key: 'select-name',
      label: 'Chọn tên',
      route: { area: 'member', page: 'select-name' },
      icon: UserCheck,
    },
    {
      key: 'projects',
      label: 'Dự án',
      route: { area: 'member', page: 'projects' },
      icon: FolderKanban,
    },
    {
      key: 'gallery',
      label: 'Gallery',
      route: { area: 'member', page: 'gallery', projectSlug: gallerySlug },
      icon: Images,
    },
    {
      key: 'results',
      label: 'Kết quả',
      route: { area: 'member', page: 'results', projectSlug: gallerySlug },
      icon: BarChart3,
    },
  ];

  return (
    <>
      <header className="sticky top-0 z-30 bg-[#FAF9F6]/95 backdrop-blur-sm border-b border-[#E5E2DA]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand wordmark */}
          <button
            type="button"
            onClick={() => onNavigate({ area: 'member', page: 'projects' })}
            className="text-base sm:text-[17px] font-semibold tracking-tight text-[#262626] whitespace-nowrap shrink-0 cursor-pointer hover:text-[#536B5D] transition-colors"
          >
            Bình chọn thiết kế
          </button>

          {/* Zone 2: 4 clean single-line text nav links (Desktop/Tablet) */}
          <nav
            aria-label="Điều hướng thành viên"
            className="hidden md:flex items-center gap-7"
          >
            {navItems.map((item) => {
              const isActive = currentRoute.page === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onNavigate(item.route)}
                  aria-current={isActive ? 'page' : undefined}
                  className={[
                    'relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                    isActive
                      ? 'text-[#262626]'
                      : 'text-[#73736D] hover:text-[#262626]',
                  ].join(' ')}
                >
                  {item.label}
                  {isActive && (
                    <span
                      className="absolute left-0 right-0 -bottom-[1px] h-[2px] bg-[#536B5D]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary contextual action */}
          <div className="shrink-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onNavigate({ area: 'admin', page: 'overview' })}
            >
              Quản trị
            </Button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Điều hướng di động"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#FFFFFF]/95 backdrop-blur-sm border-t border-[#E5E2DA]"
      >
        <div className="grid grid-cols-4 h-[60px]">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentRoute.page === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onNavigate(item.route)}
                aria-current={isActive ? 'page' : undefined}
                className={[
                  'flex flex-col items-center justify-center gap-1 min-h-[44px] cursor-pointer transition-colors',
                  isActive ? 'text-[#536B5D]' : 'text-[#73736D]',
                ].join(' ')}
              >
                <Icon className="w-[19px] h-[19px]" aria-hidden="true" />
                <span className="text-[11px] font-medium leading-none whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
