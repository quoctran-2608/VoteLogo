import { useMemo, useState } from 'react';
import { BarChart3, MessageSquareText, Star } from 'lucide-react';
import { getOptimizedCloudinaryUrl } from '../../services/cloudinaryService';
import type { LogoOptionRecord } from '../../types';
import {
  formatPercentVi,
  type OptionAnalyticsRow,
  type RoundAnalyticsResult,
} from '../../utils/resultsAnalytics';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { SpecimenImage } from '../ui/SpecimenImage';

type ChartSortMode = 'primary' | 'favorite' | 'code';

interface ResultsBarChartProps {
  analytics: RoundAnalyticsResult;
  onSelectOptionPreview?: (option: LogoOptionRecord) => void;
}

function formatRankLabel(
  rank: number | null,
  isTied: boolean,
  hasVotes: boolean
): string {
  if (!hasVotes || rank === null) return 'Chưa có phiếu';
  return isTied ? `Đồng hạng ${rank}` : `Hạng ${rank}`;
}

export function ResultsBarChart({
  analytics,
  onSelectOptionPreview,
}: ResultsBarChartProps) {
  const {
    votingMethod,
    summary,
    optionsByFixedOrder,
    optionsByPrimaryRank,
    optionsByFavoriteRank,
    sumOfSupportPercentages,
    maxSupportCount,
    maxTotalPoints,
    maxFavoriteCount,
    mixedMethodStats,
  } = analytics;

  const [sortMode, setSortMode] = useState<ChartSortMode>('primary');

  const rows: OptionAnalyticsRow[] = useMemo(() => {
    if (sortMode === 'code') return optionsByFixedOrder;
    if (sortMode === 'favorite' && votingMethod === 'multiple_with_favorite') {
      return optionsByFavoriteRank;
    }
    return optionsByPrimaryRank;
  }, [
    sortMode,
    votingMethod,
    optionsByFixedOrder,
    optionsByPrimaryRank,
    optionsByFavoriteRank,
  ]);

  const hasRankedBallots = summary.supportDenominator > 0;
  const isMultipleMethod =
    votingMethod === 'multiple_choice' ||
    votingMethod === 'multiple_with_favorite';

  if (optionsByFixedOrder.length === 0) {
    return (
      <EmptyState
        icon={<BarChart3 className="w-5 h-5" />}
        title="Vòng này chưa có phương án logo nào"
        description="Thêm phương án logo trong mục Dự án để thu thập bình chọn và hiển thị biểu đồ thống kê."
      />
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-[#232924]">
            Biểu đồ kết quả theo phương án
          </h2>
          <p className="text-xs text-[#5F665D] leading-relaxed">
            Mẫu số tỷ lệ ủng hộ:{' '}
            <strong className="font-semibold text-[#232924] tabular-nums">
              {summary.supportDenominator} người
            </strong>{' '}
            ({summary.votedCount} đã chọn logo + {summary.noneSuitableCount}{' '}
            chưa có phương án phù hợp; không tính {summary.commentOnlyCount}{' '}
            người chỉ góp ý).
            {isMultipleMethod && (
              <>
                {' '}
                Tổng tỷ lệ các phương án có thể vượt 100%
                {hasRankedBallots
                  ? ` (hiện tại: ${formatPercentVi(sumOfSupportPercentages)})`
                  : ''}
                .
              </>
            )}
            {mixedMethodStats.legacySingleChoiceBallotCount > 0 && (
              <>
                {' '}
                Gồm {mixedMethodStats.legacySingleChoiceBallotCount} phiếu cũ
                gửi trước khi mở rộng phương thức
                {votingMethod === 'multiple_with_favorite' &&
                mixedMethodStats.inferredFavoriteBallotCount > 0
                  ? ` (${mixedMethodStats.inferredFavoriteBallotCount} lượt ưu tiên nhất được diễn giải tương thích từ phiếu chọn 1 cũ, ${mixedMethodStats.explicitFavoriteBallotCount} lượt xác nhận trực tiếp)`
                  : ''}
                .
              </>
            )}
          </p>
        </div>

        {/* Interactive sort segmented control */}
        <div
          role="group"
          aria-label="Sắp xếp biểu đồ"
          className="inline-flex items-center p-1 bg-[#EAE6D9] rounded-lg gap-1 self-start sm:self-auto shrink-0"
        >
          <button
            type="button"
            onClick={() => setSortMode('primary')}
            className={[
              'px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer min-h-[34px]',
              sortMode === 'primary'
                ? 'bg-[#FFFFFF] text-[#232924]'
                : 'text-[#5F665D] hover:text-[#232924]',
            ].join(' ')}
          >
            {votingMethod === 'top_3_ranking'
              ? 'Theo điểm'
              : votingMethod === 'multiple_with_favorite'
                ? 'Theo ủng hộ'
                : 'Theo kết quả'}
          </button>

          {votingMethod === 'multiple_with_favorite' && (
            <button
              type="button"
              onClick={() => setSortMode('favorite')}
              className={[
                'px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer min-h-[34px]',
                sortMode === 'favorite'
                  ? 'bg-[#FFFFFF] text-[#232924]'
                  : 'text-[#5F665D] hover:text-[#232924]',
              ].join(' ')}
            >
              Theo ưu tiên nhất
            </button>
          )}

          <button
            type="button"
            onClick={() => setSortMode('code')}
            className={[
              'px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer min-h-[34px]',
              sortMode === 'code'
                ? 'bg-[#FFFFFF] text-[#232924]'
                : 'text-[#5F665D] hover:text-[#232924]',
            ].join(' ')}
          >
            Thứ tự A → Z
          </button>
        </div>
      </div>

      <Card padding="none" className="divide-y divide-[#E2DDD0] overflow-hidden">
        {rows.map((row) => {
          const { option } = row;
          const thumbUrl = option.coverImageUrl
            ? getOptimizedCloudinaryUrl(option.coverImageUrl, 240)
            : '';

          const primaryRankText = formatRankLabel(
            row.primaryRank,
            row.isPrimaryTied,
            hasRankedBallots
          );
          const favoriteRankText = formatRankLabel(
            row.favoriteRank,
            row.isFavoriteTied,
            hasRankedBallots
          );

          const isTopPrimary =
            hasRankedBallots &&
            row.primaryRank === 1 &&
            (votingMethod === 'top_3_ranking'
              ? row.totalPoints > 0
              : row.supportCount > 0);

          const supportBarWidth =
            votingMethod === 'top_3_ranking'
              ? maxTotalPoints > 0
                ? (row.totalPoints / maxTotalPoints) * 100
                : 0
              : summary.supportDenominator > 0
                ? Math.min(100, (row.supportCount / summary.supportDenominator) * 100)
                : 0;

          const favoriteBarWidth =
            summary.supportDenominator > 0
              ? Math.min(100, (row.favoriteCount / summary.supportDenominator) * 100)
              : 0;

          return (
            <div
              key={option.optionId}
              className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center gap-4"
            >
              {/* Left: Thumbnail + Option identity */}
              <div className="flex items-center gap-3.5 md:w-[270px] lg:w-[300px] shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectOptionPreview?.(option)}
                  disabled={!onSelectOptionPreview}
                  aria-label={`Xem phóng lớn Phương án ${option.code}`}
                  className={[
                    'w-20 sm:w-24 rounded-lg overflow-hidden border border-[#E2DDD0] shrink-0 bg-[#F2EFE6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E6B55]',
                    onSelectOptionPreview
                      ? 'cursor-pointer hover:border-[#2E6B55] transition-colors'
                      : '',
                  ].join(' ')}
                >
                  <SpecimenImage
                    src={thumbUrl}
                    alt={`Phương án ${option.code}${option.conceptName ? ` — ${option.conceptName}` : ''}`}
                    code={option.code}
                    aspectClassName="aspect-[4/3]"
                    paddingClassName="p-1.5"
                  />
                </button>

                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs tabular-nums">
                    <span
                      className={
                        isTopPrimary
                          ? 'font-semibold text-[#2E6B55]'
                          : 'font-medium text-[#5F665D]'
                      }
                    >
                      {votingMethod === 'multiple_with_favorite'
                        ? `Ủng hộ: ${primaryRankText}`
                        : primaryRankText}
                    </span>
                    {!option.active && (
                      <>
                        <span aria-hidden="true" className="text-[#C8C0AE]">
                          ·
                        </span>
                        <span className="text-[#5F665D]">Đã ẩn</span>
                      </>
                    )}
                  </div>

                  <div className="text-sm sm:text-[15px] font-semibold text-[#232924] truncate">
                    Phương án {option.code}
                    {option.conceptName ? ` — ${option.conceptName}` : ''}
                  </div>

                  {row.commentCount > 0 && (
                    <div className="inline-flex items-center gap-1 text-xs text-[#5F665D] tabular-nums">
                      <MessageSquareText
                        className="w-3.5 h-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{row.commentCount} góp ý</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Horizontal bar(s) + exact metrics */}
              <div className="flex-1 min-w-0 space-y-3">
                {/* Mode: single_choice or multiple_choice */}
                {(votingMethod === 'single_choice' ||
                  votingMethod === 'multiple_choice') && (
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-3 text-xs sm:text-sm tabular-nums">
                      <span className="font-semibold text-[#232924]">
                        {row.supportCount} lượt chọn
                      </span>
                      <span className="font-semibold text-[#2E6B55]">
                        {formatPercentVi(row.supportPercent)}
                      </span>
                    </div>
                    <div className="h-3 w-full bg-[#EAE6D9] rounded-full overflow-hidden">
                      <div
                        className={[
                          'h-full rounded-full transition-all duration-300',
                          isTopPrimary ? 'bg-[#2E6B55]' : 'bg-[#6BA18C]',
                        ].join(' ')}
                        style={{
                          width: `${
                            row.supportCount > 0
                              ? Math.max(2, supportBarWidth)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                    {maxSupportCount > 0 &&
                      row.supportCount === maxSupportCount &&
                      row.isPrimaryTied && (
                        <div className="text-[11px] text-[#5F665D]">
                          Cùng số lượt chọn cao nhất với phương án khác
                        </div>
                      )}
                  </div>
                )}

                {/* Mode: top_3_ranking */}
                {votingMethod === 'top_3_ranking' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
                      <div className="flex items-baseline gap-2">
                        <span className="text-base font-semibold text-[#232924]">
                          {row.totalPoints} điểm
                        </span>
                        <span className="text-xs text-[#5F665D]">
                          · {row.supportCount} lượt vào Top 3 (
                          {formatPercentVi(row.supportPercent)})
                        </span>
                      </div>
                      <div className="text-xs text-[#5F665D] flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <span>
                          Hạng 1 (3đ):{' '}
                          <strong className="font-semibold text-[#232924]">
                            {row.rank1Count}
                          </strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Hạng 2 (2đ):{' '}
                          <strong className="font-semibold text-[#232924]">
                            {row.rank2Count}
                          </strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Hạng 3 (1đ):{' '}
                          <strong className="font-semibold text-[#232924]">
                            {row.rank3Count}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div className="h-3 w-full bg-[#EAE6D9] rounded-full overflow-hidden">
                      <div
                        className={[
                          'h-full rounded-full transition-all duration-300',
                          isTopPrimary ? 'bg-[#2E6B55]' : 'bg-[#6BA18C]',
                        ].join(' ')}
                        style={{
                          width: `${
                            row.totalPoints > 0
                              ? Math.max(2, supportBarWidth)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Mode: multiple_with_favorite (2 independent metrics) */}
                {votingMethod === 'multiple_with_favorite' && (
                  <div className="space-y-3">
                    {/* Independent metric 1: Support */}
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs tabular-nums">
                        <span className="text-[#232924]">
                          Lượt ủng hộ:{' '}
                          <strong className="font-semibold">
                            {row.supportCount} lượt
                          </strong>{' '}
                          <span className="text-[#5F665D]">
                            ({primaryRankText})
                          </span>
                        </span>
                        <span className="font-semibold text-[#2E6B55]">
                          {formatPercentVi(row.supportPercent)}
                        </span>
                      </div>
                      <div className="h-2.5 w-full bg-[#EAE6D9] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#2E6B55] rounded-full transition-all duration-300"
                          style={{
                            width: `${
                              row.supportCount > 0
                                ? Math.max(2, supportBarWidth)
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    </div>

                    {/* Independent metric 2: Favorite */}
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs tabular-nums">
                        <span className="inline-flex items-center gap-1 text-[#232924]">
                          <Star
                            className="w-3.5 h-3.5 text-[#8F5D14] shrink-0"
                            aria-hidden="true"
                          />
                          <span>
                            Ưu tiên nhất:{' '}
                            <strong className="font-semibold">
                              {row.favoriteCount} lượt
                            </strong>{' '}
                            <span className="text-[#5F665D]">
                              ({favoriteRankText}
                              {row.inferredFavoriteCount > 0
                                ? ` · ${row.explicitFavoriteCount} trực tiếp, ${row.inferredFavoriteCount} từ phiếu chọn 1 cũ`
                                : ''}
                              )
                            </span>
                          </span>
                        </span>
                        <span className="font-semibold text-[#8F5D14]">
                          {formatPercentVi(row.favoritePercent)}
                        </span>
                      </div>
                      <div className="h-2.5 w-full bg-[#FBF3E4] rounded-full overflow-hidden">
                        <div
                          className={[
                            'h-full rounded-full transition-all duration-300',
                            maxFavoriteCount > 0 &&
                            row.favoriteCount === maxFavoriteCount
                              ? 'bg-[#8F5D14]'
                              : 'bg-[#B87D2A]',
                          ].join(' ')}
                          style={{
                            width: `${
                              row.favoriteCount > 0
                                ? Math.max(2, favoriteBarWidth)
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Dedicated reference row for "Chưa có phương án phù hợp" */}
        <div className="p-4 sm:p-5 bg-[#F7F5EE] flex flex-col md:flex-row md:items-center gap-4">
          <div className="md:w-[270px] lg:w-[300px] shrink-0 space-y-0.5">
            <div className="text-xs text-[#5F665D]">
              Xác nhận không chọn logo
            </div>
            <div className="text-sm font-semibold text-[#232924]">
              Chưa có phương án phù hợp
            </div>
            <div className="text-xs text-[#5F665D]">
              Được tính trong mẫu số tỷ lệ ủng hộ
            </div>
          </div>

          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-xs sm:text-sm tabular-nums">
              <span className="font-semibold text-[#232924]">
                {summary.noneSuitableCount} người xác nhận
              </span>
              <span className="font-semibold text-[#5F665D]">
                {formatPercentVi(summary.noneSuitablePercent)}
              </span>
            </div>
            <div className="h-2.5 w-full bg-[#E2DDD0] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#5F665D] rounded-full transition-all duration-300"
                style={{
                  width: `${
                    summary.noneSuitableCount > 0
                      ? Math.max(2, summary.noneSuitablePercent)
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        </div>
      </Card>
    </section>
  );
}
