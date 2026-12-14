import { Clock, Eye, MessageSquare, Star } from 'lucide-react';
import { getCloudinaryThumbnailUrl } from '../../services/cloudinaryService';
import {
  formatExactTimeVi,
  formatRelativeTimeVi,
  type LiveActivityFeedItem,
} from '../../utils/liveVotingFeed';
import { PARTICIPATION_STATUS_LABELS } from '../../utils/validation';
import { SpecimenImage } from '../ui/SpecimenImage';

/**
 * Formats a concise round label without repeating "Vòng N" when roundName
 * already starts with "Vòng N" or "Vòng #N".
 */
export function formatConciseRoundLabel(
  roundNumber: number,
  roundName: string
): string {
  const cleanName = (roundName || '').trim();
  if (!cleanName) return `Vòng ${roundNumber}`;

  const normalized = cleanName.toLowerCase();
  const numPattern = new RegExp(`^vòng\\s*#?${roundNumber}(\\b|\\s|[-–—:])`, 'i');
  if (numPattern.test(normalized)) {
    return cleanName;
  }

  return `Vòng ${roundNumber} · ${cleanName}`;
}

interface LiveActivityFeedItemCardProps {
  item: LiveActivityFeedItem;
  isHighlighted: boolean;
  nowMs: number;
  priorityThumbs?: boolean;
  onInspect: (item: LiveActivityFeedItem) => void;
  onOpenOptionViewer: (
    projectId: string,
    roundId: string,
    optionId: string
  ) => void;
}

export function LiveActivityFeedItemCard({
  item,
  isHighlighted,
  nowMs,
  priorityThumbs = false,
  onInspect,
  onOpenOptionViewer,
}: LiveActivityFeedItemCardProps) {
  const sessionEv = item.sessionEvent;
  const roundLabel = formatConciseRoundLabel(item.roundNumber, item.roundName);

  return (
    <article
      className={`p-4 sm:p-5 transition-colors duration-700 ${
        isHighlighted ? 'bg-[#EEF7F2]' : 'bg-white hover:bg-[#FCFBF8]'
      }`}
    >
      {/* Row Header: Member Name + Project/Round + Timestamp */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h4 className="text-[15px] font-semibold text-[#232924] leading-snug break-words">
              {item.displayName}
            </h4>
            {item.isHiddenMember && (
              <span className="text-[11px] font-medium text-[#7A8177] whitespace-nowrap">
                (Đang ẩn)
              </span>
            )}
            {sessionEv && (
              <span className="text-[11px] font-semibold text-[#2E6B55] whitespace-nowrap">
                ·{' '}
                {sessionEv.kind === 'new_ballot'
                  ? 'Phiếu mới'
                  : 'Vừa cập nhật'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#5F665D]">
            <span className="font-medium text-[#3E453E] break-words">
              {item.projectName}
            </span>
            <span aria-hidden="true" className="text-[#C8C0AE]">
              ·
            </span>
            <span className="text-[#6E756B]">{roundLabel}</span>
          </div>
        </div>

        <div
          className="inline-flex items-center gap-1 text-xs text-[#6E756B] tabular-nums whitespace-nowrap shrink-0 pt-0.5"
          title={formatExactTimeVi(item.updatedAtMs)}
        >
          <Clock className="w-3.5 h-3.5 text-[#8E948B] shrink-0" aria-hidden="true" />
          <span>{formatRelativeTimeVi(item.updatedAtMs, nowMs)}</span>
        </div>
      </div>

      {/* Row Body: Uniform 1:1 Logo Thumbnails OR Non-Vote Status */}
      <div className="mt-3 space-y-2.5">
        {item.participationState === 'voted' ? (
          <>
            <div
              className="flex flex-wrap items-start gap-2.5 sm:gap-3"
              role="list"
              aria-label={`Các phương án ${item.displayName} đã chọn`}
            >
              {item.selectedOptions.map((opt) => {
                const thumbSrc = opt.coverImageUrl
                  ? getCloudinaryThumbnailUrl(opt.coverImageUrl, 240, 'eco')
                  : '';
                const isLegacyInferred =
                  opt.favoriteSource === 'inferred_legacy_single';
                const favoriteTitle = opt.isFavorite
                  ? isLegacyInferred
                    ? 'Ưu tiên (diễn giải từ phiếu chọn 1 logo cũ)'
                    : 'Ưu tiên nhất (đánh dấu trực tiếp)'
                  : undefined;

                return (
                  <div
                    key={opt.optionId}
                    role="listitem"
                    className="w-14 sm:w-16 shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onOpenOptionViewer(
                          item.projectId,
                          item.roundId,
                          opt.optionId
                        )
                      }
                      title={
                        favoriteTitle
                          ? `Xem lớn Phương án ${opt.code} — ${favoriteTitle}`
                          : `Xem lớn Phương án ${opt.code}${opt.conceptName ? ` — ${opt.conceptName}` : ''}`
                      }
                      aria-label={`Xem phóng lớn Phương án ${opt.code}${
                        opt.isFavorite
                          ? isLegacyInferred
                            ? ', ưu tiên từ phiếu chọn 1 cũ'
                            : ', ưu tiên nhất'
                          : ''
                      }`}
                      className="group w-full flex flex-col items-center gap-1 text-center cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E6B55]"
                    >
                      <div
                        className={[
                          'relative w-14 h-14 sm:w-16 sm:h-16 aspect-square rounded-lg overflow-hidden bg-white border transition-colors shrink-0',
                          opt.isFavorite
                            ? isLegacyInferred
                              ? 'border-[#C9B080] group-hover:border-[#9E7730]'
                              : 'border-[#C99B3B] ring-1 ring-[#C99B3B]/30 group-hover:border-[#A47619]'
                            : 'border-[#E2DDD0] group-hover:border-[#2E6B55]',
                        ].join(' ')}
                      >
                        <SpecimenImage
                          src={thumbSrc}
                          alt={`Phương án ${opt.code}`}
                          code={opt.code}
                          aspectClassName="aspect-square"
                          surfaceClassName="bg-white"
                          priority={priorityThumbs}
                          compact
                        />

                        {/* Top-left rank marker for Top 3 ranking */}
                        {opt.top3Rank !== null && (
                          <span className="absolute top-1 left-1 z-10 px-1 py-0.5 rounded bg-[#232924]/85 text-white text-[10px] font-semibold leading-none tabular-nums">
                            #{opt.top3Rank}
                          </span>
                        )}

                        {/* Top-right compact gold star for Favorite (filled = explicit, outline = inferred legacy) */}
                        {opt.isFavorite && (
                          <span
                            className={[
                              'absolute top-1 right-1 z-10 w-[18px] h-[18px] rounded-full flex items-center justify-center border',
                              isLegacyInferred
                                ? 'bg-[#FAF8F2]/95 border-[#C8B99B] text-[#8F5D14]'
                                : 'bg-[#FFF8E6]/95 border-[#D9B15F] text-[#B87D2A]',
                            ].join(' ')}
                            aria-hidden="true"
                          >
                            <Star
                              className={`w-2.5 h-2.5 ${
                                isLegacyInferred ? '' : 'fill-current'
                              }`}
                            />
                          </span>
                        )}
                      </div>

                      {/* Single-line option code directly beneath the square thumbnail */}
                      <span
                        className={[
                          'w-full text-[11px] leading-tight whitespace-nowrap truncate tabular-nums',
                          opt.isFavorite
                            ? 'font-semibold text-[#7D5212]'
                            : 'font-semibold text-[#3A413B] group-hover:text-[#2E6B55]',
                        ].join(' ')}
                      >
                        PA {opt.code}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Clean unboxed favorite metadata line (explicit vs legacy single-choice) */}
            {item.favoriteOption && (
              <div
                className="flex flex-wrap items-center gap-1.5 text-xs leading-snug text-[#7D5212]"
                title={
                  item.favoriteOption.favoriteSource ===
                  'inferred_legacy_single'
                    ? 'Phiếu cũ ở phương thức chọn một logo được diễn giải tương đương phương án ưu tiên nhất'
                    : 'Phương án ưu tiên nhất do thành viên đánh dấu trực tiếp'
                }
              >
                <Star
                  className={`w-3.5 h-3.5 shrink-0 ${
                    item.favoriteOption.favoriteSource ===
                    'inferred_legacy_single'
                      ? 'text-[#8F5D14]'
                      : 'text-[#B87D2A] fill-current'
                  }`}
                  aria-hidden="true"
                />
                <span>
                  {item.favoriteOption.favoriteSource ===
                  'inferred_legacy_single'
                    ? 'Ưu tiên (phiếu chọn 1 cũ):'
                    : 'Ưu tiên nhất:'}
                </span>
                <strong className="font-semibold text-[#633F0D] whitespace-nowrap">
                  PA {item.favoriteOption.code}
                </strong>
                {item.favoriteOption.conceptName && (
                  <span className="text-[#8C6D3F] truncate max-w-[240px] hidden sm:inline">
                    — {item.favoriteOption.conceptName}
                  </span>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#7D5212]">
              {PARTICIPATION_STATUS_LABELS[item.participationState]}
            </p>
            {item.generalComment && (
              <p className="text-xs text-[#5F665D] line-clamp-2 leading-relaxed">
                “{item.generalComment}”
              </p>
            )}
          </div>
        )}

        {/* Exact live-session delta (ONLY when observed in active session) */}
        {sessionEv &&
          (sessionEv.addedOptionIds.length > 0 ||
            sessionEv.removedOptionIds.length > 0) && (
            <p className="text-[11px] text-[#2E6B55] tabular-nums">
              Thay đổi trong phiên:{' '}
              {sessionEv.addedOptionIds.length > 0 && (
                <span>+{sessionEv.addedOptionIds.length} phương án</span>
              )}
              {sessionEv.addedOptionIds.length > 0 &&
                sessionEv.removedOptionIds.length > 0 &&
                ' · '}
              {sessionEv.removedOptionIds.length > 0 && (
                <span className="text-[#8F5D14]">
                  -{sessionEv.removedOptionIds.length} phương án
                </span>
              )}
            </p>
          )}
      </div>

      {/* Consistent Card Footer: Quiet Counts + Inspect Detail Action */}
      <div className="mt-3 pt-2.5 border-t border-[#F1EDE3] flex items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[#6E756B] min-w-0">
          {item.participationState === 'voted' && (
            <span className="tabular-nums whitespace-nowrap">
              {item.selectedOptions.length} phương án
            </span>
          )}
          {item.totalCommentCount > 0 && (
            <span className="inline-flex items-center gap-1 tabular-nums whitespace-nowrap text-[#5F665D]">
              {item.participationState === 'voted' && (
                <span aria-hidden="true" className="text-[#C8C0AE] mr-1">
                  ·
                </span>
              )}
              <MessageSquare
                className="w-3.5 h-3.5 text-[#7A8177] shrink-0"
                aria-hidden="true"
              />
              {item.totalCommentCount} góp ý
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => onInspect(item)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2E6B55] hover:text-[#225341] hover:underline min-h-[32px] px-1 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Xem chi tiết</span>
        </button>
      </div>
    </article>
  );
}
