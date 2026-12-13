import { useEffect } from 'react';
import {
  ArrowLeft,
  BarChart3,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Users,
  X,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import type { AppRoute } from '../../types';

interface AdminSidebarProps {
  currentPage: Extract<AppRoute, { area: 'admin' }>['page'];
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  onNavigate: (route: AppRoute) => void;
}

const ADMIN_NAV_ITEMS: Array<{
  page: Extract<AppRoute, { area: 'admin' }>['page'];
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { page: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
  { page: 'projects', label: 'Dự án', icon: FolderKanban },
  { page: 'results-feedback', label: 'Kết quả và góp ý', icon: BarChart3 },
  { page: 'members', label: 'Thành viên', icon: Users },
];

export function AdminSidebar({
  currentPage,
  isMobileOpen,
  onCloseMobile,
  onNavigate,
}: AdminSidebarProps) {
  const { user, adminRecord, signOutAdmin } = useFirebase();

  useEffect(() => {
    if (!isMobileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileOpen, onCloseMobile]);

  const handleSelect = (route: AppRoute) => {
    onNavigate(route);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#FFFDF9]/86 backdrop-blur-md border-r border-[#E2DDD0]/90">
      <div className="h-16 px-6 flex items-center justify-between border-b border-[#E2DDD0]">
        <button
          type="button"
          onClick={() => handleSelect({ area: 'admin', page: 'overview' })}
          className="text-left cursor-pointer"
        >
          <span className="block text-[15px] font-semibold text-[#232924] whitespace-nowrap">
            Bình chọn thiết kế
          </span>
          <span className="block text-xs text-[#5F665D] mt-0.5">
            Khu vực quản trị
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Đóng thanh điều hướng"
          className="lg:hidden min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-lg text-[#5F665D] hover:text-[#232924] hover:bg-[#F7F5EE] cursor-pointer"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      <nav aria-label="Điều hướng quản trị" className="flex-1 p-4 space-y-1">
        {ADMIN_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = currentPage === item.page;
          return (
            <button
              key={item.page}
              type="button"
              onClick={() =>
                handleSelect({ area: 'admin', page: item.page })
              }
              aria-current={isActive ? 'page' : undefined}
              className={[
                'w-full min-h-[44px] px-3.5 py-2.5 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap',
                isActive
                  ? 'bg-[#EAF3EE] text-[#1D4A3A]'
                  : 'text-[#5F665D] hover:text-[#232924] hover:bg-[#F7F5EE]',
              ].join(' ')}
            >
              <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-[#E2DDD0] space-y-3">
        <div className="px-1">
          <div className="text-xs font-medium text-[#232924] truncate">
            {adminRecord?.displayName || user?.displayName || 'Quản trị viên'}
          </div>
          <div className="text-[11px] text-[#5F665D] truncate">
            {user?.email || adminRecord?.email}
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleSelect({ area: 'member', page: 'projects' })}
          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-[#E2DDD0] bg-[#F7F5EE] hover:border-[#C8C0AE] text-sm font-medium text-[#232924] flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4 text-[#5F665D] shrink-0" aria-hidden="true" />
          <span>Về khu vực thành viên</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            void signOutAdmin();
          }}
          className="w-full min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-medium text-[#5F665D] hover:text-[#232924] hover:bg-[#F7F5EE] flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Đăng xuất quản trị</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[260px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {isMobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex bg-[#232924]/40 backdrop-blur-[2px]"
          onClick={onCloseMobile}
        >
          <aside
            className="w-[280px] max-w-[85vw] h-full"
            onClick={(event) => event.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
