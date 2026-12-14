import { ArrowLeft, Eye, User } from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import type { AppRoute } from '../../types';

interface MemberHeaderProps {
  currentRoute: Extract<AppRoute, { area: 'member' }>;
  onNavigate: (route: AppRoute) => void;
}

export function MemberHeader({ currentRoute, onNavigate }: MemberHeaderProps) {
  const { selectedMember, guestExhibitionMode } = useFirebase();

  const hasMemberAccess = Boolean(selectedMember) || guestExhibitionMode;

  const showBackToProjects =
    currentRoute.page === 'gallery' ||
    currentRoute.page === 'results' ||
    (currentRoute.page === 'select-name' && hasMemberAccess);

  const showMemberSwitch =
    Boolean(selectedMember) && currentRoute.page !== 'select-name';

  const showGuestSwitch =
    !selectedMember &&
    guestExhibitionMode &&
    currentRoute.page !== 'select-name';

  return (
    <header className="sticky top-0 z-30 bg-[#FFFDF9]/80 backdrop-blur-md border-b border-[#E2DDD0]/80">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4">
        {/* Left: Contextual Back or Brand Title */}
        <div className="min-w-0 flex items-center">
          {showBackToProjects ? (
            <button
              type="button"
              onClick={() => onNavigate({ area: 'member', page: 'projects' })}
              className="inline-flex items-center gap-2 text-sm font-medium text-[#232924] hover:text-[#2E6B55] min-h-[44px] -ml-1 px-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {currentRoute.page === 'select-name' ? 'Quay lại' : 'Dự án'}
              </span>
            </button>
          ) : (
            <span className="text-base font-semibold tracking-tight text-[#232924] whitespace-nowrap truncate">
              Bình chọn logo
            </span>
          )}
        </div>

        {/* Right: Current Member Name or Guest Exhibition Indicator */}
        {showMemberSwitch && selectedMember && (
          <button
            type="button"
            onClick={() => onNavigate({ area: 'member', page: 'select-name' })}
            aria-label={`Đổi tên thành viên (${selectedMember.displayName})`}
            className="inline-flex items-center gap-2 min-h-[44px] px-3 -mr-2 rounded-xl text-sm text-[#232924] hover:bg-[#EAF3EE]/85 transition-colors cursor-pointer max-w-[65%]"
          >
            <User className="w-4 h-4 text-[#5F665D] shrink-0" aria-hidden="true" />
            <span className="font-medium truncate">
              {selectedMember.displayName}
            </span>
            <span className="text-xs font-medium text-[#2E6B55] whitespace-nowrap shrink-0">
              Đổi tên
            </span>
          </button>
        )}

        {showGuestSwitch && (
          <button
            type="button"
            onClick={() => onNavigate({ area: 'member', page: 'select-name' })}
            aria-label="Đang xem triển lãm — Chọn tên để bình chọn"
            className="inline-flex items-center gap-2 min-h-[44px] px-3 -mr-2 rounded-xl text-sm text-[#232924] hover:bg-[#EAF3EE]/85 transition-colors cursor-pointer max-w-[68%]"
          >
            <Eye className="w-4 h-4 text-[#7A541C] shrink-0" aria-hidden="true" />
            <span className="font-medium truncate text-[#5F665D]">
              Thưởng lãm
            </span>
            <span className="text-xs font-medium text-[#2E6B55] whitespace-nowrap shrink-0">
              Chọn tên
            </span>
          </button>
        )}
      </div>
    </header>
  );
}
