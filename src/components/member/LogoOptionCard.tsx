import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Expand,
  MessageSquare,
  Star,
} from 'lucide-react';
import { getCloudinaryThumbnailUrl } from '../../services/cloudinaryService';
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

  const isHighlighted =
    votingMethod === 'top_3_ranking' ? rankIndex !== null : isSelected;
  const hasComment = commentValue.trim().length > 0;

  const hasLongDescription =
    option.description.length > 110 || option.description.includes('\n');

  return (
    <article
      className={[
        'bg-[#FFFFFF] rounded-xl border transition-all duration-150 overflow-hidden flex flex-col',
        isHighlighted
          ? 'border-[#536B5D] ring-2 ring-[#536B5D]/20'
          : 'border-[#E5E2DA] hover:border-[#CFCAC0]',
      ].join(' ')}
    >
      {/* Equal Fair Artwork Frame (zero cropping) */}
      <div className="relative border-b border-[#E5E2DA] bg-[#F7F5F0]">
        <button
          type="button"
          onClick={() => onOpenFullScreen(option, safePreviewIdx)}
          aria-label={`Phóng to Phương án ${option.code}`}
          className="block w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#536B5D]"
        >
          <SpecimenImage
            src={
              activeImage
                ? getCloudinaryThumbnailUrl(activeImage.secureUrl, 760)
                : ''
            }
            alt={
              activeImage?.caption ||
              (option.conceptName
                ? `Phương án ${option.code} — ${option.conceptName}`
                : `Phương án ${option.code}`)
            }
            code={`Phương án ${option.code}`}
            aspectClassName="aspect-[4/3]"
            surfaceClassName="bg-[#FFFFFF]"
            paddingClassName="p-4 sm:p-5"
          />
        </button>

        <button
          type="button"
          onClick={() => onOpenFullScreen(option, safePreviewIdx)}
          aria-label={`Phóng to Phương án ${option.code}`}
          className="absolute right-3 bottom-3 min-h-[38px] px-2.5 rounded-lg bg-[#FFFFFF]/95 border border-[#E5E2DA] text-xs font-medium text-[#262626] hover:border-[#536B5D] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <Expand className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Phóng to</span>
        </button>
      </div>

      {/* Thumbnail Strip for Multi-Image Variants */}
      {option.images.length > 1 && (
        <div className="px-4 pt-3 pb-1 space-y-1">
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
                    'w-14 h-12 min-w-[56px] min-h-[44px] rounded-lg border p-1 bg-[#FAF9F6] flex items-center justify-center shrink-0 overflow-hidden cursor-pointer transition-colors',
                    activeThumb
                      ? 'border-[#536B5D] ring-1 ring-[#536B5D]/30 bg-[#FFFFFF]'
                      : 'border-[#E5E2DA] hover:border-[#CFCAC0]',
                  ].join(' ')}
                >
                  <img
                    src={getCloudinaryThumbnailUrl(img.secureUrl, 180)}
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
            <p className="text-xs text-[#73736D] truncate">
              {activeImage.caption}
            </p>
          )}
        </div>
      )}

      {/* Card Body */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#73736D] tabular-nums">
            <span className="font-semibold text-[#536B5D] text-sm">
              Phương án {option.code}
            </span>
            {option.images.length > 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{option.images.length} ảnh</span>
              </>
            )}
            {votingMethod === 'top_3_ranking' && rankIndex !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#536B5D]">
                  Hạng {rankIndex + 1}
                </span>
              </>
            )}
            {votingMethod === 'multiple_with_favorite' && isFavorite && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#8A6220]">
                  Ưu tiên nhất
                </span>
              </>
            )}
          </div>

          {option.conceptName && (
            <h2 className="text-base sm:text-lg font-semibold text-[#262626] leading-snug">
              {option.conceptName}
            </h2>
          )}

          {option.description && (
            <div className="space-y-1">
              <p
                className={[
                  'text-sm text-[#73736D] leading-relaxed whitespace-pre-line',
                  descriptionExpanded ? '' : 'line-clamp-2',
                ].join(' ')}
              >
                {option.description}
              </p>
              {hasLongDescription && (
                <button
                  type="button"
                  onClick={() => setDescriptionExpanded((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#536B5D] hover:underline min-h-[32px] cursor-pointer"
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

        {/* Selection & Per-Logo Comment Controls */}
        <div className="pt-3.5 border-t border-[#E5E2DA] space-y-2">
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
                        ? 'bg-[#536B5D] text-[#FFFFFF] border-[#536B5D]'
                        : 'bg-[#FAF9F6] text-[#262626] border-[#E5E2DA] hover:border-[#536B5D]/60 hover:bg-[#EEF2EF]/60',
                    ].join(' ')}
                  >
                    <span className="text-sm font-semibold leading-tight">
                      Hạng {rIdx + 1}
                    </span>
                    <span
                      className={[
                        'text-[11px] tabular-nums mt-0.5',
                        active ? 'text-white/90' : 'text-[#73736D]',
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
                    ? 'bg-[#536B5D] text-[#FFFFFF] border-[#536B5D] hover:bg-[#44594D]'
                    : 'bg-[#FFFFFF] text-[#262626] border-[#D5D1C7] hover:bg-[#FAF9F6] hover:border-[#536B5D]',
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
                      ? 'bg-[#FAF3E6] text-[#7A5214] border-[#C9A86A]'
                      : 'bg-[#FAF9F6] text-[#73736D] border-[#E5E2DA] hover:text-[#262626] hover:border-[#CFCAC0]',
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
                  ? 'bg-[#EEF2EF]/80 text-[#3B4F43] border-[#536B5D]/35'
                  : 'bg-[#FAF9F6] text-[#73736D] border-[#E5E2DA] hover:text-[#262626] hover:border-[#CFCAC0]',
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
                  className="w-full rounded-lg bg-[#FAF9F6] border border-[#E5E2DA] px-3.5 py-2.5 text-sm text-[#262626] placeholder:text-[#9A9890] leading-relaxed focus:bg-[#FFFFFF] focus:border-[#536B5D] focus:outline-none focus:ring-2 focus:ring-[#536B5D]/15 disabled:opacity-60 resize-y"
                />
                {commentValue.length > 0 && (
                  <div className="flex items-center justify-between text-xs text-[#73736D] tabular-nums">
                    <span>
                      {commentValue.length}/{LOGO_COMMENT_MAX}
                    </span>
                    {!disabled && (
                      <button
                        type="button"
                        onClick={() => onChangeComment(option.optionId, '')}
                        className="font-medium text-[#73736D] hover:text-[#262626] hover:underline cursor-pointer"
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
      </div>
    </article>
  );
}
