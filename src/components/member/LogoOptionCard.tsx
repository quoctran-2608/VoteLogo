import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Expand,
  MessageSquare,
  Star,
} from 'lucide-react';
import {
  getCloudinaryResponsiveSrcSet,
  getCloudinaryThumbnailUrl,
} from '../../services/cloudinaryService';
import type { LogoOptionRecord, VotingMethod } from '../../types';
import { LOGO_COMMENT_MAX } from '../../utils/validation';
import {
  TOP3_POINTS,
  type Top3RankIndex,
} from '../../utils/votingDraft';
import { SpecimenImage } from '../ui/SpecimenImage';

interface LogoOptionCardProps {
  option: LogoOptionRecord;
  votingMethod: VotingMethod;
  isSelected: boolean;
  isFavorite: boolean;
  rankIndex: Top3RankIndex | null;
  commentValue: string;
  disabled?: boolean;
  exhibitionMode?: boolean;
  priority?: boolean;
  isNewOption?: boolean;
  hasNewImages?: boolean;
  onToggleSelect: (optionId: string) => void;
  onToggleFavorite: (optionId: string) => void;
  onSetRank: (optionId: string, rankIndex: Top3RankIndex) => void;
  onChangeComment: (optionId: string, text: string) => void;
  onOpenFullScreen: (option: LogoOptionRecord, imageIndex: number) => void;
}

export function LogoOptionCard({
  option,
  votingMethod,
  isSelected,
  isFavorite,
  rankIndex,
  commentValue,
  disabled = false,
  exhibitionMode = false,
  priority = false,
  isNewOption = false,
  hasNewImages = false,
  onToggleSelect,
  onToggleFavorite,
  onSetRank,
  onChangeComment,
  onOpenFullScreen,
}: LogoOptionCardProps) {
  const defaultCoverIdx = Math.max(
    0,
    option.images.findIndex((img) => img.isCover)
  );
  const [previewIdx, setPreviewIdx] = useState(defaultCoverIdx);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [commentExpanded, setCommentExpanded] = useState(
    () => commentValue.trim().length > 0
  );

  useEffect(() => {
    setPreviewIdx(defaultCoverIdx);
  }, [option.optionId, defaultCoverIdx]);

  useEffect(() => {
    if (commentValue.trim().length > 0) {
      setCommentExpanded(true);
    }
  }, [commentValue]);

  const safePreviewIdx = Math.min(
    Math.max(0, previewIdx),
    Math.max(0, option.images.length - 1)
  );
  const activeImage = option.images[safePreviewIdx] ?? option.images[0] ?? null;

  const isHighlighted = exhibitionMode
    ? false
    : votingMethod === 'top_3_ranking'
      ? rankIndex !== null
      : isSelected;
  const hasComment = commentValue.trim().length > 0;

  const hasLongDescription = exhibitionMode
    ? option.description.length > 220 ||
      option.description.split('\n').length > 4
    : option.description.length > 110 || option.description.includes('\n');

  return (
    <article
      className={[
        'bg-[#FFFDF9]/92 backdrop-blur-md rounded-2xl border transition-all duration-150 overflow-hidden flex flex-col',
        isHighlighted
          ? 'border-[#2E6B55] ring-2 ring-[#2E6B55]/20 shadow-[0_16px_38px_-14px_rgba(46,107,85,0.22)]'
          : 'border-[#E2DDD0]/90 shadow-[0_12px_32px_-16px_rgba(44,40,30,0.12)] hover:border-[#C8C0AE] hover:shadow-[0_16px_38px_-14px_rgba(44,40,30,0.16)]',
      ].join(' ')}
    >
      {/* Equal Fair Artwork Frame (zero cropping) */}
      <div className="relative border-b border-[#E2DDD0] bg-[#F2EFE6]">
        <button
          type="button"
          onClick={() => onOpenFullScreen(option, safePreviewIdx)}
          aria-label={`Phóng to Phương án ${option.code}`}
          className="block w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2E6B55]"
        >
          <SpecimenImage
            src={
              activeImage
                ? getCloudinaryThumbnailUrl(
                    activeImage.secureUrl,
                    exhibitionMode ? 800 : 640,
                    'eco'
                  )
                : ''
            }
            srcSet={
              activeImage
                ? getCloudinaryResponsiveSrcSet(
                    activeImage.secureUrl,
                    exhibitionMode ? [480, 760, 1020] : [400, 640, 840],
                    'eco'
                  )
                : undefined
            }
            sizes={
              exhibitionMode
                ? '(max-width: 767px) 92vw, (max-width: 1200px) 46vw, 540px'
                : '(max-width: 767px) 92vw, (max-width: 1023px) 46vw, 360px'
            }
            priority={priority}
            alt={
              activeImage?.caption ||
              (option.conceptName
                ? `Phương án ${option.code} — ${option.conceptName}`
                : `Phương án ${option.code}`)
            }
            code={`Phương án ${option.code}`}
            aspectClassName={exhibitionMode ? 'aspect-[16/11]' : 'aspect-[4/3]'}
            surfaceClassName="bg-[#FFFFFF]"
            paddingClassName={exhibitionMode ? 'p-6 sm:p-8' : 'p-4 sm:p-5'}
          />
        </button>

        <button
          type="button"
          onClick={() => onOpenFullScreen(option, safePreviewIdx)}
          aria-label={`Phóng to Phương án ${option.code}`}
          className="absolute right-3 bottom-3 min-h-[38px] px-2.5 rounded-lg bg-[#FFFFFF]/95 border border-[#E2DDD0] text-xs font-medium text-[#232924] hover:border-[#2E6B55] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <Expand className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Phóng to</span>
        </button>
      </div>

      {/* Thumbnail Strip for Multi-Image Variants (or single-image caption in Exhibition mode) */}
      {option.images.length > 1 ? (
        <div
          className={[
            exhibitionMode ? 'px-5 pt-4 pb-1' : 'px-4 pt-3 pb-1',
            'space-y-1.5',
          ].join(' ')}
        >
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {option.images.map((img, idx) => {
              const activeThumb = idx === safePreviewIdx;
              return (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => setPreviewIdx(idx)}
                  aria-label={`Ảnh ${idx + 1} — Phương án ${option.code}`}
                  aria-pressed={activeThumb}
                  className={[
                    'w-14 h-12 min-w-[56px] min-h-[44px] rounded-lg border p-1 bg-[#F7F5EE] flex items-center justify-center shrink-0 overflow-hidden cursor-pointer transition-colors',
                    activeThumb
                      ? 'border-[#2E6B55] ring-1 ring-[#2E6B55]/30 bg-[#FFFFFF]'
                      : 'border-[#E2DDD0] hover:border-[#C8C0AE]',
                  ].join(' ')}
                >
                  <img
                    src={getCloudinaryThumbnailUrl(img.secureUrl, 120, 'eco')}
                    alt={img.caption || `Ảnh ${idx + 1}`}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="max-w-full max-h-full object-contain"
                  />
                </button>
              );
            })}
          </div>
          {activeImage?.caption && (
            <p className="text-xs text-[#5F665D] truncate">
              {activeImage.caption}
            </p>
          )}
        </div>
      ) : (
        exhibitionMode &&
        activeImage?.caption && (
          <div className="px-5 pt-3.5">
            <p className="text-xs text-[#5F665D]">{activeImage.caption}</p>
          </div>
        )
      )}

      {/* Card Body */}
      <div
        className={[
          exhibitionMode ? 'p-5 sm:p-6' : 'p-4 sm:p-5',
          'flex-1 flex flex-col justify-between gap-4',
        ].join(' ')}
      >
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#5F665D] tabular-nums">
            <span className="font-semibold text-[#2E6B55] text-sm">
              Phương án {option.code}
            </span>
            {option.images.length > 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{option.images.length} ảnh</span>
              </>
            )}
            {isNewOption ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#EAF5EF] border border-[#B3DBC7] text-[#174E39] text-[11px] font-medium">
                Mới
              </span>
            ) : hasNewImages ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#FBF3E4] border border-[#E8CFA1] text-[#6E4F1D] text-[11px] font-medium">
                Có ảnh mới
              </span>
            ) : null}
            {!exhibitionMode &&
              votingMethod === 'top_3_ranking' &&
              rankIndex !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#2E6B55]">
                    Hạng {rankIndex + 1}
                  </span>
                </>
              )}
            {!exhibitionMode &&
              votingMethod === 'multiple_with_favorite' &&
              isFavorite && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#8F5D14]">
                    Ưu tiên nhất
                  </span>
                </>
              )}
          </div>

          {option.conceptName && (
            <h2
              className={[
                exhibitionMode
                  ? 'text-lg sm:text-xl font-semibold text-[#232924] leading-snug'
                  : 'text-base sm:text-lg font-semibold text-[#232924] leading-snug',
              ].join(' ')}
            >
              {option.conceptName}
            </h2>
          )}

          {option.description && (
            <div className="space-y-1">
              <p
                className={[
                  exhibitionMode
                    ? 'text-[15px] text-[#4E564D] leading-relaxed whitespace-pre-line'
                    : 'text-sm text-[#5F665D] leading-relaxed whitespace-pre-line',
                  descriptionExpanded
                    ? ''
                    : exhibitionMode
                      ? 'line-clamp-4'
                      : 'line-clamp-2',
                ].join(' ')}
              >
                {option.description}
              </p>
              {hasLongDescription && (
                <button
                  type="button"
                  onClick={() => setDescriptionExpanded((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#2E6B55] hover:underline min-h-[32px] cursor-pointer"
                >
                  <span>{descriptionExpanded ? 'Thu gọn' : 'Xem thêm'}</span>
                  {descriptionExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Selection & Per-Logo Comment Controls (hidden completely in Exhibition mode) */}
        {!exhibitionMode && (
          <div className="pt-3.5 border-t border-[#E2DDD0] space-y-2">
          {votingMethod === 'top_3_ranking' ? (
            <div
              className="grid grid-cols-3 gap-2"
              role="group"
              aria-label={`Xếp hạng Phương án ${option.code}`}
            >
              {([0, 1, 2] as Top3RankIndex[]).map((rIdx) => {
                const active = rankIndex === rIdx;
                return (
                  <button
                    key={rIdx}
                    type="button"
                    disabled={disabled}
                    onClick={() => onSetRank(option.optionId, rIdx)}
                    aria-pressed={active}
                    className={[
                      'min-h-[48px] px-2 py-2 rounded-lg border text-center flex flex-col items-center justify-center transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
                      active
                        ? 'bg-[#2E6B55] text-[#FFFFFF] border-[#2E6B55]'
                        : 'bg-[#F7F5EE] text-[#232924] border-[#E2DDD0] hover:border-[#2E6B55]/60 hover:bg-[#EAF3EE]/60',
                    ].join(' ')}
                  >
                    <span className="text-sm font-semibold leading-tight">
                      Hạng {rIdx + 1}
                    </span>
                    <span
                      className={[
                        'text-[11px] tabular-nums mt-0.5',
                        active ? 'text-white/90' : 'text-[#5F665D]',
                      ].join(' ')}
                    >
                      {TOP3_POINTS[rIdx]}đ
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onToggleSelect(option.optionId)}
                aria-pressed={isSelected}
                className={[
                  'w-full min-h-[48px] px-4 rounded-lg text-[15px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer border disabled:opacity-50 disabled:cursor-not-allowed',
                  isSelected
                    ? 'bg-[#2E6B55] text-[#FFFFFF] border-[#2E6B55] hover:bg-[#225341]'
                    : 'bg-[#FFFFFF] text-[#232924] border-[#D2CAB9] hover:bg-[#F7F5EE] hover:border-[#2E6B55]',
                ].join(' ')}
              >
                {isSelected && <Check className="w-5 h-5 shrink-0" />}
                <span>{isSelected ? 'Đã chọn' : 'Chọn'}</span>
              </button>

              {votingMethod === 'multiple_with_favorite' && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onToggleFavorite(option.optionId)}
                  aria-pressed={isFavorite}
                  className={[
                    'w-full min-h-[44px] px-4 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer border disabled:opacity-50 disabled:cursor-not-allowed',
                    isFavorite
                      ? 'bg-[#FBF3E4] text-[#6E460E] border-[#B87D2A]'
                      : 'bg-[#F7F5EE] text-[#5F665D] border-[#E2DDD0] hover:text-[#232924] hover:border-[#C8C0AE]',
                  ].join(' ')}
                >
                  <Star
                    className="w-4 h-4 shrink-0"
                    fill={isFavorite ? 'currentColor' : 'none'}
                  />
                  <span>
                    {isFavorite ? 'Đang ưu tiên nhất' : 'Ưu tiên nhất'}
                  </span>
                </button>
              )}
            </>
          )}

          {/* Optional Per-Logo Comment */}
          <div>
            <button
              type="button"
              onClick={() => setCommentExpanded((prev) => !prev)}
              aria-expanded={commentExpanded}
              className={[
                'w-full min-h-[44px] px-3.5 rounded-lg text-sm font-medium inline-flex items-center justify-between gap-2 transition-colors cursor-pointer border',
                hasComment
                  ? 'bg-[#EAF3EE]/80 text-[#1D4A3A] border-[#2E6B55]/35'
                  : 'bg-[#F7F5EE] text-[#5F665D] border-[#E2DDD0] hover:text-[#232924] hover:border-[#C8C0AE]',
              ].join(' ')}
            >
              <span className="inline-flex items-center gap-2">
                <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{hasComment ? 'Đã góp ý' : 'Góp ý'}</span>
              </span>
              {commentExpanded ? (
                <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
            </button>

            {commentExpanded && (
              <div className="mt-2 space-y-1.5">
                <label
                  htmlFor={`logo-comment-${option.optionId}`}
                  className="sr-only"
                >
                  Góp ý Phương án {option.code}
                </label>
                <textarea
                  id={`logo-comment-${option.optionId}`}
                  rows={3}
                  disabled={disabled}
                  maxLength={LOGO_COMMENT_MAX}
                  value={commentValue}
                  onChange={(event) =>
                    onChangeComment(option.optionId, event.target.value)
                  }
                  placeholder="Nhập góp ý cho phương án này..."
                  className="w-full rounded-lg bg-[#F7F5EE] border border-[#E2DDD0] px-3.5 py-2.5 text-sm text-[#232924] placeholder:text-[#8C9187] leading-relaxed focus:bg-[#FFFFFF] focus:border-[#2E6B55] focus:outline-none focus:ring-2 focus:ring-[#2E6B55]/15 disabled:opacity-60 resize-y"
                />
                {commentValue.length > 0 && (
                  <div className="flex items-center justify-between text-xs text-[#5F665D] tabular-nums">
                    <span>
                      {commentValue.length}/{LOGO_COMMENT_MAX}
                    </span>
                    {!disabled && (
                      <button
                        type="button"
                        onClick={() => onChangeComment(option.optionId, '')}
                        className="font-medium text-[#5F665D] hover:text-[#232924] hover:underline cursor-pointer"
                      >
                        Xóa
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        )}
      </div>
    </article>
  );
}
