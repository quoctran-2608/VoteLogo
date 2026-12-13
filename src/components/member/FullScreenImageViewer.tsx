import { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Star,
  X,
} from 'lucide-react';
import {
  getCloudinaryResponsiveSrcSet,
  getCloudinaryThumbnailUrl,
  getOptimizedCloudinaryUrl,
} from '../../services/cloudinaryService';
import type { LogoOptionRecord, VotingMethod } from '../../types';
import {
  TOP3_POINTS,
  type Top3RankIndex,
} from '../../utils/votingDraft';

interface FullScreenImageViewerProps {
  option: LogoOptionRecord | null;
  initialImageIndex: number;
  votingMethod: VotingMethod;
  isSelected: boolean;
  isFavorite: boolean;
  rankIndex: Top3RankIndex | null;
  exhibitionMode?: boolean;
  onClose: () => void;
  onToggleSelect: (optionId: string) => void;
  onToggleFavorite: (optionId: string) => void;
  onSetRank: (optionId: string, rankIndex: Top3RankIndex) => void;
}

export function FullScreenImageViewer({
  option,
  initialImageIndex,
  votingMethod,
  isSelected,
  isFavorite,
  rankIndex,
  exhibitionMode = false,
  onClose,
  onToggleSelect,
  onToggleFavorite,
  onSetRank,
}: FullScreenImageViewerProps) {
  const [activeIndex, setActiveIndex] = useState(initialImageIndex);
  const [backdropTone, setBackdropTone] = useState<'dark' | 'light'>('light');

  useEffect(() => {
    setActiveIndex(initialImageIndex);
  }, [initialImageIndex, option?.optionId]);

  useEffect(() => {
    if (!option) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      } else if (event.key === 'ArrowLeft' && option.images.length > 1) {
        setActiveIndex((prev) =>
          prev === 0 ? option.images.length - 1 : prev - 1
        );
      } else if (event.key === 'ArrowRight' && option.images.length > 1) {
        setActiveIndex((prev) =>
          prev === option.images.length - 1 ? 0 : prev + 1
        );
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [option, onClose]);

  // Preload next variant image in the background for instant navigation
  useEffect(() => {
    if (!option || option.images.length <= 1) return;
    const nextIdx = (activeIndex + 1) % option.images.length;
    const nextImg = option.images[nextIdx];
    if (!nextImg?.secureUrl) return;
    const preloader = new Image();
    preloader.decoding = 'async';
    preloader.src = getOptimizedCloudinaryUrl(nextImg.secureUrl, 1400, 'good');
  }, [option, activeIndex]);

  if (!option || option.images.length === 0) return null;

  const safeIndex = Math.min(
    Math.max(0, activeIndex),
    option.images.length - 1
  );
  const activeImage = option.images[safeIndex];
  const hasMultiple = option.images.length > 1;

  const handlePrev = () => {
    setActiveIndex((prev) =>
      prev === 0 ? option.images.length - 1 : prev - 1
    );
  };

  const handleNext = () => {
    setActiveIndex((prev) =>
      prev === option.images.length - 1 ? 0 : prev + 1
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Xem toàn màn hình Phương án ${option.code}`}
      className="fixed inset-0 z-50 flex flex-col bg-[#161614] text-[#FFFFFF]"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-white/10 bg-[#161614] shrink-0">
        <div className="min-w-0">
          <div className="text-sm sm:text-base font-semibold truncate">
            Phương án {option.code}
            {option.conceptName ? ` — ${option.conceptName}` : ''}
          </div>
          <div className="text-xs text-white/70 tabular-nums">
            Ảnh {safeIndex + 1}/{option.images.length}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Light / Dark canvas toggle */}
          <div className="inline-flex items-center p-0.5 bg-white/10 rounded-lg">
            <button
              type="button"
              onClick={() => setBackdropTone('light')}
              className={[
                'px-3 min-h-[38px] rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
                backdropTone === 'light'
                  ? 'bg-[#FFFFFF] text-[#232924]'
                  : 'text-white/80 hover:text-white',
              ].join(' ')}
            >
              Nền sáng
            </button>
            <button
              type="button"
              onClick={() => setBackdropTone('dark')}
              className={[
                'px-3 min-h-[38px] rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
                backdropTone === 'dark'
                  ? 'bg-[#FFFFFF] text-[#232924]'
                  : 'text-white/80 hover:text-white',
              ].join(' ')}
            >
              Nền tối
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng xem toàn màn hình"
            className="min-w-[44px] min-h-[44px] px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white inline-flex items-center justify-center gap-1.5 text-sm font-medium cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
            <span className="hidden sm:inline">Đóng</span>
          </button>
        </div>
      </div>

      {/* Center Full-Screen Artwork Viewport (strict object-contain, zero distortion) */}
      <div
        className={[
          'flex-1 min-h-0 relative flex items-center justify-center p-4 sm:p-8 transition-colors',
          backdropTone === 'light' ? 'bg-[#F7F5EE]' : 'bg-[#1A1E1B]',
        ].join(' ')}
      >
        {hasMultiple && (
          <button
            type="button"
            onClick={handlePrev}
            aria-label="Ảnh trước"
            className="absolute left-3 sm:left-5 z-10 w-12 h-12 rounded-full bg-[#232924]/80 hover:bg-[#232924] text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}

        <img
          src={getOptimizedCloudinaryUrl(activeImage.secureUrl, 1600, 'good')}
          srcSet={getCloudinaryResponsiveSrcSet(
            activeImage.secureUrl,
            [960, 1400, 1800],
            'good'
          )}
          sizes="100vw"
          alt={
            activeImage.caption ||
            `Phương án ${option.code} — Ảnh ${safeIndex + 1}`
          }
          fetchPriority="high"
          decoding="async"
          referrerPolicy="no-referrer"
          className="max-w-full max-h-full w-auto h-auto object-contain select-none"
        />

        {hasMultiple && (
          <button
            type="button"
            onClick={handleNext}
            aria-label="Ảnh tiếp theo"
            className="absolute right-3 sm:right-5 z-10 w-12 h-12 rounded-full bg-[#232924]/80 hover:bg-[#232924] text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}
      </div>

      {/* Bottom Controls & Thumbnails */}
      <div className="px-4 sm:px-6 py-3.5 border-t border-white/10 bg-[#161614] space-y-3 shrink-0">
        {activeImage.caption && (
          <p className="text-sm text-white/90 text-center max-w-2xl mx-auto">
            {activeImage.caption}
          </p>
        )}

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 max-w-6xl mx-auto">
          {/* Variant Thumbnails */}
          {hasMultiple ? (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
              {option.images.map((img, idx) => {
                const isActiveThumb = idx === safeIndex;
                return (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-label={`Xem ảnh ${idx + 1}`}
                    className={[
                      'w-14 h-12 rounded-lg border-2 p-1 bg-[#FFFFFF] flex items-center justify-center shrink-0 overflow-hidden cursor-pointer transition-colors',
                      isActiveThumb
                        ? 'border-[#7FA38D] ring-2 ring-[#7FA38D]/40'
                        : 'border-white/25 opacity-75 hover:opacity-100',
                    ].join(' ')}
                  >
                    <img
                      src={getCloudinaryThumbnailUrl(img.secureUrl, 140, 'eco')}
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
          ) : (
            <div className="text-xs text-white/60">
              Phương án {option.code}
            </div>
          )}

          {/* Direct Selection Action inside Viewer (hidden in Exhibition/Gallery mode) */}
          {!exhibitionMode ? (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {votingMethod === 'top_3_ranking' ? (
                <div className="grid grid-cols-3 gap-2 w-full sm:w-auto">
                  {([0, 1, 2] as Top3RankIndex[]).map((rIdx) => {
                    const active = rankIndex === rIdx;
                    return (
                      <button
                        key={rIdx}
                        type="button"
                        onClick={() => onSetRank(option.optionId, rIdx)}
                        className={[
                          'min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap cursor-pointer transition-colors border',
                          active
                            ? 'bg-[#2E6B55] text-white border-[#7FA38D]'
                            : 'bg-white/10 text-white hover:bg-white/20 border-white/15',
                        ].join(' ')}
                      >
                        Hạng {rIdx + 1} ({TOP3_POINTS[rIdx]}đ)
                      </button>
                    );
                  })}
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onToggleSelect(option.optionId)}
                    className={[
                      'min-h-[44px] px-4 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors',
                      isSelected
                        ? 'bg-[#2E6B55] text-white hover:bg-[#225341]'
                        : 'bg-[#FFFFFF] text-[#232924] hover:bg-[#EAE6D9]',
                    ].join(' ')}
                  >
                    {isSelected && <Check className="w-4 h-4" />}
                    {isSelected ? 'Đã chọn' : 'Chọn'}
                  </button>

                  {votingMethod === 'multiple_with_favorite' && (
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(option.optionId)}
                      className={[
                        'min-h-[44px] px-4 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors border',
                        isFavorite
                          ? 'bg-[#8F5D14] text-white border-[#B87D2A]'
                          : 'bg-white/10 text-white hover:bg-white/20 border-white/20',
                      ].join(' ')}
                    >
                      <Star
                        className="w-4 h-4"
                        fill={isFavorite ? 'currentColor' : 'none'}
                      />
                      {isFavorite ? 'Đang ưu tiên nhất' : 'Ưu tiên nhất'}
                    </button>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="text-xs text-white/65 shrink-0">
              Chế độ thưởng lãm
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
