import { CheckCircle2, Clock3, Edit3 } from 'lucide-react';
import { getOptimizedCloudinaryUrl } from '../../services/cloudinaryService';
import type { DesignApprovalDecision } from '../../types';
import { APPROVAL_STATUS_META } from '../../utils/validation';
import { SpecimenImage } from '../ui/SpecimenImage';

interface ApprovalDecisionBannerProps {
  approval: DesignApprovalDecision | null;
  approvedOptionCoverUrl?: string;
  showWhenUndecided?: boolean;
}

function formatDecisionDateVi(dateStr: string): string {
  const trimmed = dateStr.trim();
  if (!trimmed) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return trimmed;
}

export function ApprovalDecisionBanner({
  approval,
  approvedOptionCoverUrl = '',
  showWhenUndecided = false,
}: ApprovalDecisionBannerProps) {
  if (!approval) {
    if (!showWhenUndecided) return null;
    return (
      <div className="bg-[#FFFDF9]/90 backdrop-blur-md border border-[#E2DDD0] rounded-2xl shadow-[0_12px_32px_-16px_rgba(44,40,30,0.12)] p-5 sm:p-6 flex items-start gap-3.5">
        <Clock3
          className="w-5 h-5 text-[#5F665D] shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <div className="space-y-1">
          <div className="text-xs text-[#5F665D]">Quyết định phê duyệt</div>
          <h3 className="text-base font-semibold text-[#232924]">
            {APPROVAL_STATUS_META.undecided.label}
          </h3>
          <p className="text-sm text-[#5F665D] leading-relaxed">
            Kết quả bình chọn chỉ mang tính tham khảo. Quyết định phê duyệt
            thiết kế chính thức của người có thẩm quyền chưa được ghi nhận cho
            vòng này.
          </p>
        </div>
      </div>
    );
  }

  const isApproved = approval.status === 'approved';
  const isRevision = approval.status === 'revision_requested';
  const isUndecided = approval.status === 'undecided';

  if (
    isUndecided &&
    !showWhenUndecided &&
    !approval.reason &&
    !approval.approverName
  ) {
    return null;
  }

  const statusMeta = APPROVAL_STATUS_META[approval.status];
  const formattedDate = formatDecisionDateVi(approval.decisionDate);
  const thumbUrl = approvedOptionCoverUrl
    ? getOptimizedCloudinaryUrl(approvedOptionCoverUrl, 240)
    : '';

  return (
    <section
      aria-label="Quyết định phê duyệt thiết kế"
      className={[
        'rounded-2xl border backdrop-blur-md p-5 sm:p-6 space-y-4 shadow-[0_12px_32px_-16px_rgba(44,40,30,0.12)]',
        isApproved
          ? 'bg-[#EAF5EF]/95 border-[#B3DBC7]'
          : isRevision
            ? 'bg-[#FBF3E4]/95 border-[#E8CFA1]'
            : 'bg-[#FFFDF9]/90 border-[#E2DDD0]',
      ].join(' ')}
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          {isApproved ? (
            <CheckCircle2
              className="w-5 h-5 text-[#1F6E50] shrink-0 mt-0.5"
              aria-hidden="true"
            />
          ) : isRevision ? (
            <Edit3
              className="w-5 h-5 text-[#8F5D14] shrink-0 mt-0.5"
              aria-hidden="true"
            />
          ) : (
            <Clock3
              className="w-5 h-5 text-[#5F665D] shrink-0 mt-0.5"
              aria-hidden="true"
            />
          )}

          <div className="space-y-1 min-w-0">
            <div className="text-xs text-[#5F665D]">
              Quyết định phê duyệt chính thức · Kết quả bình chọn chỉ mang tính
              tham khảo
            </div>
            <h3
              className={[
                'text-base sm:text-lg font-semibold',
                isApproved
                  ? 'text-[#1F6E50]'
                  : isRevision
                    ? 'text-[#6E460E]'
                    : 'text-[#232924]',
              ].join(' ')}
            >
              {statusMeta.label}
            </h3>

            {approval.approvedOptionCode && (
              <div className="text-sm sm:text-[15px] font-semibold text-[#232924] pt-0.5">
                Phương án {approval.approvedOptionCode}
                {approval.approvedOptionName
                  ? ` — ${approval.approvedOptionName}`
                  : ''}
                {approval.version ? (
                  <span className="font-normal text-[#5F665D]">
                    {' '}
                    · Phiên bản: {approval.version}
                  </span>
                ) : null}
              </div>
            )}

            {!approval.approvedOptionCode && approval.version && (
              <div className="text-sm text-[#5F665D]">
                Phiên bản: {approval.version}
              </div>
            )}
          </div>
        </div>

        {approval.approvedOptionCode && thumbUrl && (
          <div className="w-24 sm:w-28 rounded-lg overflow-hidden border border-[#E2DDD0] bg-[#FFFFFF] shrink-0">
            <SpecimenImage
              src={thumbUrl}
              alt={`Phương án ${approval.approvedOptionCode}`}
              code={approval.approvedOptionCode}
              aspectClassName="aspect-[4/3]"
              paddingClassName="p-1.5"
            />
          </div>
        )}
      </div>

      {(approval.approverName || formattedDate) && (
        <div className="pt-3 border-t border-[#E2DDD0]/80 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs sm:text-sm text-[#5F665D] tabular-nums">
          {approval.approverName && (
            <div>
              Người phê duyệt:{' '}
              <strong className="font-semibold text-[#232924]">
                {approval.approverName}
              </strong>
            </div>
          )}
          {formattedDate && (
            <div>
              Ngày quyết định:{' '}
              <strong className="font-semibold text-[#232924]">
                {formattedDate}
              </strong>
            </div>
          )}
        </div>
      )}

      {approval.reason && (
        <div className="pt-3 border-t border-[#E2DDD0]/80 space-y-1">
          <div className="text-xs font-medium text-[#5F665D]">
            Lý do / Ghi chú từ người có thẩm quyền
          </div>
          <p className="text-sm text-[#232924] leading-relaxed whitespace-pre-wrap">
            {approval.reason}
          </p>
        </div>
      )}
    </section>
  );
}
