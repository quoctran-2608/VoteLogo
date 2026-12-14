import { useMemo, useState } from 'react';
import {
  Check,
  Maximize2,
  MessageSquareText,
  Search,
  Star,
  Table2,
  X,
} from 'lucide-react';
import { getOptimizedCloudinaryUrl } from '../../services/cloudinaryService';
import type { LogoOptionRecord, ParticipationState } from '../../types';
import {
  formatExactTimeVi,
  formatRelativeTimeVi,
  getOptionVotersFromAnalytics,
  sortMatrixRows,
  type MatrixSortMode,
} from '../../utils/liveVotingFeed';
import { normalizeVietnameseSearchText } from '../../utils/memberSearch';
import type {
  MatrixMemberRow,
  RoundAnalyticsResult,
} from '../../utils/resultsAnalytics';
import {
  PARTICIPATION_STATUS_LABELS,
  VOTING_METHOD_META,
} from '../../utils/validation';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { Input } from '../ui/Input';
import { SpecimenImage } from '../ui/SpecimenImage';

type MatrixFilter = 'all' | ParticipationState;

interface VotingMatrixTableProps {
  analytics: RoundAnalyticsResult;
  onSelectOptionPreview?: (option: LogoOptionRecord) => void;
  nowMs?: number;
}

function getStatusTextClass(state: ParticipationState): string {
  switch (state) {
    case 'voted':
      return 'text-[#2E6B55] font-medium';
    case 'none_suitable':
      return 'text-[#8F5D14] font-medium';
    case 'comment_only':
      return 'text-[#4A6B78] font-medium';
    case 'not_participated':
    default:
      return 'text-[#5F665D]';
  }
}

export function VotingMatrixTable({
  analytics,
  onSelectOptionPreview,
  nowMs,
}: VotingMatrixTableProps) {
  const {
    votingMethod,
    optionsByFixedOrder,
    matrixRows,
    summary,
    mixedMethodStats,
  } = analytics;
  const [filter, setFilter] = useState<MatrixFilter>('all');
  const [sortMode, setSortMode] = useState<MatrixSortMode>('default');
  const [memberSearch, setMemberSearch] = useState('');
  const [inspectedRow, setInspectedRow] = useState<MatrixMemberRow | null>(
    null
  );
  const [inspectedOption, setInspectedOption] =
    useState<LogoOptionRecord | null>(null);

  const filteredAndSortedRows = useMemo(() => {
    const normalizedKeyword = normalizeVietnameseSearchText(memberSearch);
    const tokens = normalizedKeyword
      ? normalizedKeyword.split(' ').filter(Boolean)
      : [];

    const filtered = matrixRows.filter((row) => {
      if (filter !== 'all' && row.participationState !== filter) return false;
      if (tokens.length > 0) {
        const normalizedName = normalizeVietnameseSearchText(row.displayName);
        for (const token of tokens) {
          if (!normalizedName.includes(token)) return false;
        }
      }
      return true;
    });

    return sortMatrixRows(filtered, sortMode);
  }, [matrixRows, filter, memberSearch, sortMode]);

  const inspectedOptionVoters = useMemo(
    () =>
      inspectedOption
        ? getOptionVotersFromAnalytics(analytics, inspectedOption.optionId)
        : [],
    [analytics, inspectedOption]
  );

  const filterButtons: Array<{
    id: MatrixFilter;
    label: string;
    count: number;
  }> = [
    { id: 'all', label: 'Tất cả', count: matrixRows.length },
    { id: 'voted', label: 'Đã chọn logo', count: summary.votedCount },
    {
      id: 'none_suitable',
      label: 'Chưa có PA phù hợp',
      count: summary.noneSuitableCount,
    },
    { id: 'comment_only', label: 'Chỉ góp ý', count: summary.commentOnlyCount },
    {
      id: 'not_participated',
      label: 'Chưa tham gia',
      count: summary.notParticipatedCount,
    },
  ];

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#232924]">
              Ma trận bình chọn (Thành viên × Phương án)
            </h2>
            <p className="text-xs text-[#5F665D]">
              Bấm vào <strong>tên thành viên</strong> để xem đầy đủ phiếu và góp
              ý; bấm vào <strong>tiêu đề phương án</strong> để xem logo và danh
              sách người chọn.
            </p>
          </div>
          <span className="text-xs text-[#5F665D] tabular-nums shrink-0">
            Hiển thị {filteredAndSortedRows.length}/{matrixRows.length} thành
            viên
          </span>
        </div>

        {/* Filter bar, sort selector & diacritic-insensitive member search */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Lọc trạng thái thành viên trong ma trận"
            className="inline-flex items-center p-1 bg-[#EAE6D9] rounded-lg gap-1 overflow-x-auto max-w-full"
          >
            {filterButtons.map((btn) => {
              const isActive = filter === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setFilter(btn.id)}
                  className={[
                    'px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer min-h-[34px] tabular-nums',
                    isActive
                      ? 'bg-[#FFFFFF] text-[#232924]'
                      : 'text-[#5F665D] hover:text-[#232924]',
                  ].join(' ')}
                >
                  {btn.label} ({btn.count})
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <select
              aria-label="Sắp xếp danh sách thành viên trong ma trận"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as MatrixSortMode)}
              className="px-3 py-2 rounded-lg border border-[#DDD8CB] bg-white text-xs sm:text-sm text-[#232924] focus:outline-none focus:border-[#2E6B55] min-h-[40px]"
            >
              <option value="default">Thứ tự danh sách mặc định</option>
              <option value="latest_updated">Cập nhật phiếu gần nhất</option>
              <option value="name_asc">Tên thành viên (A → Z)</option>
            </select>

            <div className="w-full sm:w-64 shrink-0">
              <Input
                id="matrix-member-search"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Tìm tên (không dấu)..."
                leftIcon={<Search className="w-4 h-4" />}
                aria-label="Tìm tên thành viên trong ma trận"
              />
            </div>
          </div>
        </div>
      </div>

      {filteredAndSortedRows.length === 0 ? (
        <EmptyState
          icon={<Table2 className="w-5 h-5" />}
          title="Không có thành viên khớp bộ lọc"
          description="Thử chuyển sang bộ lọc Tất cả hoặc xóa từ khóa tìm kiếm."
        />
      ) : (
        <Card padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F5EE] border-b border-[#E2DDD0] text-xs font-medium text-[#5F665D]">
                  <th className="py-3 px-4 sticky left-0 z-10 bg-[#F7F5EE] border-r border-[#E2DDD0] min-w-[175px]">
                    Thành viên
                  </th>
                  <th className="py-3 px-3.5 whitespace-nowrap min-w-[165px]">
                    Trạng thái
                  </th>
                  {optionsByFixedOrder.map(({ option, supportCount }) => {
                    const thumb = option.coverImageUrl
                      ? getOptimizedCloudinaryUrl(option.coverImageUrl, 120)
                      : '';
                    return (
                      <th
                        key={option.optionId}
                        className="py-2 px-2 text-center min-w-[76px] whitespace-nowrap"
                      >
                        <button
                          type="button"
                          onClick={() => setInspectedOption(option)}
                          title={
                            option.conceptName
                              ? `Xem Phương án ${option.code} — ${option.conceptName} (${supportCount} người chọn)`
                              : `Xem Phương án ${option.code} (${supportCount} người chọn)`
                          }
                          className="group inline-flex flex-col items-center gap-1 px-1.5 py-1 rounded-lg hover:bg-[#EAE6D9]/70 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E6B55]"
                        >
                          {thumb ? (
                            <div className="w-10 h-7 rounded border border-[#E2DDD0] group-hover:border-[#2E6B55] bg-[#FFFFFF] p-0.5 flex items-center justify-center overflow-hidden transition-colors">
                              <img
                                src={thumb}
                                alt={`PA ${option.code}`}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="max-w-full max-h-full object-contain"
                              />
                            </div>
                          ) : null}
                          <span className="font-semibold text-[#232924] group-hover:text-[#2E6B55]">
                            {option.code}
                          </span>
                        </button>
                      </th>
                    );
                  })}
                  <th className="py-3 px-4 text-right whitespace-nowrap min-w-[96px]">
                    Góp ý
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2DDD0] text-xs sm:text-sm">
                {filteredAndSortedRows.map((row) => {
                  const isNotParticipated =
                    row.participationState === 'not_participated';
                  const isNoneSuitable =
                    row.participationState === 'none_suitable';

                  return (
                    <tr
                      key={row.memberId}
                      className={
                        isNotParticipated
                          ? 'bg-[#F7F5EE]/80 text-[#5F665D]'
                          : 'bg-[#FFFFFF] hover:bg-[#F7F5EE]/60 transition-colors'
                      }
                    >
                      <td
                        className={[
                          'py-3 px-4 sticky left-0 z-10 border-r border-[#E2DDD0]',
                          isNotParticipated ? 'bg-[#F7F5EE]' : 'bg-[#FFFFFF]',
                        ].join(' ')}
                      >
                        <button
                          type="button"
                          onClick={() => setInspectedRow(row)}
                          className="text-left group cursor-pointer max-w-[180px] block focus-visible:outline-none focus-visible:underline"
                          title={`Xem chi tiết phiếu của ${row.displayName}`}
                        >
                          <div className="font-medium text-[#232924] group-hover:text-[#2E6B55] group-hover:underline truncate">
                            {row.displayName}
                          </div>
                          {row.updatedAtMs && !isNotParticipated && (
                            <div
                              className="text-[11px] text-[#7A8177] tabular-nums"
                              title={formatExactTimeVi(row.updatedAtMs)}
                            >
                              {formatRelativeTimeVi(row.updatedAtMs, nowMs)}
                            </div>
                          )}
                          {row.isHiddenMember && (
                            <div className="text-[11px] text-[#5F665D]">
                              Thành viên đã ẩn
                            </div>
                          )}
                        </button>
                      </td>

                      <td className="py-3 px-3.5 whitespace-nowrap text-xs">
                        <span
                          className={getStatusTextClass(row.participationState)}
                        >
                          {PARTICIPATION_STATUS_LABELS[row.participationState]}
                        </span>
                      </td>

                      {optionsByFixedOrder.map(({ option }) => {
                        const cell = row.cellsByOptionId[option.optionId];
                        if (!cell) {
                          return (
                            <td
                              key={option.optionId}
                              className="py-3 px-2.5 text-center text-[#C8C0AE]"
                            >
                              —
                            </td>
                          );
                        }

                        const hasComment = cell.comment.length > 0;

                        // Member hasn't participated at all
                        if (isNotParticipated) {
                          return (
                            <td
                              key={option.optionId}
                              className="py-3 px-2.5 text-center text-[#C8C0AE]"
                              title="Chưa tham gia"
                            >
                              ·
                            </td>
                          );
                        }

                        // Member confirmed "Chưa có phương án phù hợp" or "Chỉ góp ý"
                        if (
                          isNoneSuitable ||
                          row.participationState === 'comment_only'
                        ) {
                          return (
                            <td
                              key={option.optionId}
                              className="py-3 px-2.5 text-center"
                            >
                              <div className="inline-flex items-center justify-center gap-1 text-xs text-[#8C9187]">
                                <span>—</span>
                                {hasComment && (
                                  <button
                                    type="button"
                                    onClick={() => setInspectedRow(row)}
                                    title={`Góp ý cho phương án ${option.code}: ${cell.comment}`}
                                    className="text-[#2E6B55] hover:text-[#232924] cursor-pointer p-0.5"
                                    aria-label={`Xem góp ý của ${row.displayName} cho phương án ${option.code}`}
                                  >
                                    <MessageSquareText className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          );
                        }

                        // Member voted
                        if (votingMethod === 'top_3_ranking') {
                          return (
                            <td
                              key={option.optionId}
                              className="py-3 px-2 text-center tabular-nums"
                            >
                              <div className="inline-flex items-center justify-center gap-1">
                                {cell.top3Rank !== null ? (
                                  <span
                                    className={[
                                      'inline-flex items-center justify-center px-2 py-0.5 rounded text-xs font-semibold',
                                      cell.top3Rank === 1
                                        ? 'bg-[#2E6B55] text-[#FFFFFF]'
                                        : cell.top3Rank === 2
                                          ? 'bg-[#DCECE4] text-[#173D30]'
                                          : 'bg-[#EAF3EE] text-[#2E6B55]',
                                    ].join(' ')}
                                    title={`Hạng ${cell.top3Rank} (${cell.top3Points} điểm)`}
                                  >
                                    #{cell.top3Rank}
                                  </span>
                                ) : (
                                  <span className="text-[#C8C0AE]">—</span>
                                )}
                                {hasComment && (
                                  <button
                                    type="button"
                                    onClick={() => setInspectedRow(row)}
                                    title={`Góp ý cho phương án ${option.code}: ${cell.comment}`}
                                    className="text-[#2E6B55] hover:text-[#232924] cursor-pointer p-0.5"
                                    aria-label={`Xem góp ý của ${row.displayName} cho phương án ${option.code}`}
                                  >
                                    <MessageSquareText className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          );
                        }

                        if (votingMethod === 'multiple_with_favorite') {
                          return (
                            <td
                              key={option.optionId}
                              className="py-3 px-2 text-center"
                            >
                              <div className="inline-flex items-center justify-center gap-1">
                                {cell.isFavorite ? (
                                  <span
                                    className={[
                                      'inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold whitespace-nowrap',
                                      cell.favoriteSource ===
                                      'inferred_legacy_single'
                                        ? 'bg-[#F7F2E6] border border-[#E5D3AE] text-[#7A541C]'
                                        : 'bg-[#F5E7CC] text-[#6E460E]',
                                    ].join(' ')}
                                    title={
                                      cell.favoriteSource ===
                                      'inferred_legacy_single'
                                        ? 'Ưu tiên nhất (diễn giải tương thích từ phiếu Chọn 1 logo trước khi mở rộng phương thức)'
                                        : 'Đã chọn & xác nhận trực tiếp Ưu tiên nhất'
                                    }
                                  >
                                    <Star
                                      className={[
                                        'w-3 h-3',
                                        cell.favoriteSource ===
                                        'inferred_legacy_single'
                                          ? ''
                                          : 'fill-current',
                                      ].join(' ')}
                                      aria-hidden="true"
                                    />
                                    <span>
                                      {cell.favoriteSource ===
                                      'inferred_legacy_single'
                                        ? 'Ưu tiên (cũ)'
                                        : 'Ưu tiên'}
                                    </span>
                                  </span>
                                ) : cell.selected ? (
                                  <span
                                    className="inline-flex items-center justify-center w-6 h-6 rounded bg-[#EAF3EE] text-[#1D4A3A]"
                                    title="Đã chọn"
                                    aria-label="Đã chọn"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </span>
                                ) : (
                                  <span className="text-[#C8C0AE]">—</span>
                                )}
                                {hasComment && (
                                  <button
                                    type="button"
                                    onClick={() => setInspectedRow(row)}
                                    title={`Góp ý cho phương án ${option.code}: ${cell.comment}`}
                                    className="text-[#2E6B55] hover:text-[#232924] cursor-pointer p-0.5"
                                    aria-label={`Xem góp ý của ${row.displayName} cho phương án ${option.code}`}
                                  >
                                    <MessageSquareText className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          );
                        }

                        // single_choice or multiple_choice
                        return (
                          <td
                            key={option.optionId}
                            className="py-3 px-2 text-center"
                          >
                            <div className="inline-flex items-center justify-center gap-1">
                              {cell.selected ? (
                                <span
                                  className="inline-flex items-center justify-center w-6 h-6 rounded bg-[#EAF3EE] text-[#1D4A3A]"
                                  title="Đã chọn"
                                  aria-label="Đã chọn"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </span>
                              ) : (
                                <span className="text-[#C8C0AE]">—</span>
                              )}
                              {hasComment && (
                                <button
                                  type="button"
                                  onClick={() => setInspectedRow(row)}
                                  title={`Góp ý cho phương án ${option.code}: ${cell.comment}`}
                                  className="text-[#2E6B55] hover:text-[#232924] cursor-pointer p-0.5"
                                  aria-label={`Xem góp ý của ${row.displayName} cho phương án ${option.code}`}
                                >
                                  <MessageSquareText className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        );
                      })}

                      <td className="py-3 px-4 text-right whitespace-nowrap tabular-nums text-xs">
                        {row.totalCommentCount > 0 ? (
                          <button
                            type="button"
                            onClick={() => setInspectedRow(row)}
                            className="inline-flex items-center gap-1 font-medium text-[#2E6B55] hover:underline cursor-pointer"
                          >
                            <MessageSquareText
                              className="w-3.5 h-3.5"
                              aria-hidden="true"
                            />
                            <span>{row.totalCommentCount}</span>
                          </button>
                        ) : (
                          <span className="text-[#C8C0AE]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Legend footer */}
          <div className="px-4 py-3 bg-[#F7F5EE] border-t border-[#E2DDD0] flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-[#5F665D]">
            <span>
              <strong className="font-medium text-[#232924]">Chú giải:</strong>
            </span>
            {votingMethod === 'top_3_ranking' ? (
              <span>#1 = 3 điểm · #2 = 2 điểm · #3 = 1 điểm</span>
            ) : votingMethod === 'multiple_with_favorite' ? (
              <span>
                ✓ = Đã chọn · ★ Ưu tiên = Xác nhận ưu tiên nhất
                {mixedMethodStats.inferredFavoriteBallotCount > 0
                  ? ' · ☆ Ưu tiên (cũ) = Diễn giải từ phiếu chọn 1 cũ'
                  : ''}
              </span>
            ) : (
              <span>✓ = Đã chọn phương án</span>
            )}
            <span>— = Đã tham gia nhưng không chọn phương án này</span>
            <span>· = Chưa tham gia vòng này</span>
            <span className="inline-flex items-center gap-1">
              <MessageSquareText className="w-3 h-3 text-[#2E6B55]" />= Có góp ý
              riêng cho logo
            </span>
          </div>
        </Card>
      )}

      {/* Full Ballot Detail Modal — opens for ANY member even when totalCommentCount === 0 */}
      {inspectedRow && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="matrix-member-detail-title"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          onClick={() => setInspectedRow(null)}
        >
          <div
            className="w-full max-w-lg bg-[#FFFFFF] border border-[#E2DDD0] rounded-xl overflow-hidden max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E2DDD0] flex items-start justify-between gap-4">
              <div className="space-y-0.5">
                <h3
                  id="matrix-member-detail-title"
                  className="text-base font-semibold text-[#232924]"
                >
                  Chi tiết phiếu — {inspectedRow.displayName}
                </h3>
                <div className="text-xs text-[#5F665D] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span
                    className={getStatusTextClass(
                      inspectedRow.participationState
                    )}
                  >
                    {
                      PARTICIPATION_STATUS_LABELS[
                        inspectedRow.participationState
                      ]
                    }
                  </span>
                  {inspectedRow.updatedAtMs && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        Cập nhật lúc{' '}
                        {formatExactTimeVi(inspectedRow.updatedAtMs)}
                      </span>
                    </>
                  )}
                  {inspectedRow.ballotVotingMethod && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        Gửi theo:{' '}
                        {
                          VOTING_METHOD_META[inspectedRow.ballotVotingMethod]
                            .shortLabel
                        }
                      </span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedRow(null)}
                aria-label="Đóng chi tiết"
                className="p-1.5 text-[#5F665D] hover:text-[#232924] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-sm">
              {/* Selected Logo Options */}
              {inspectedRow.participationState === 'voted' && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#5F665D]">
                    Phương án đã chọn
                  </div>
                  <div className="space-y-2">
                    {optionsByFixedOrder
                      .filter(
                        ({ option }) =>
                          inspectedRow.cellsByOptionId[option.optionId]
                            ?.selected
                      )
                      .map(({ option }) => {
                        const cell =
                          inspectedRow.cellsByOptionId[option.optionId];
                        return (
                          <div
                            key={option.optionId}
                            className="flex items-center justify-between gap-3 rounded-lg border border-[#E2DDD0] bg-[#FAF8F2] p-2.5"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-14 h-14 rounded-lg overflow-hidden border border-[#E2DDD0] bg-white shrink-0">
                                <SpecimenImage
                                  src={
                                    option.coverImageUrl ||
                                    option.images?.find((i) => i.isCover)
                                      ?.secureUrl ||
                                    option.images?.[0]?.secureUrl
                                      ? getOptimizedCloudinaryUrl(
                                          option.coverImageUrl ||
                                            option.images?.find((i) => i.isCover)
                                              ?.secureUrl ||
                                            option.images?.[0]?.secureUrl ||
                                            '',
                                          240,
                                          'eco'
                                        )
                                      : ''
                                  }
                                  alt={`Phương án ${option.code}`}
                                  code={option.code}
                                  aspectClassName="aspect-square"
                                  surfaceClassName="bg-white"
                                  compact
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="font-semibold text-[#232924] text-xs sm:text-sm">
                                  Phương án {option.code}
                                </div>
                                {option.conceptName && (
                                  <div className="text-xs text-[#5F665D] truncate">
                                    {option.conceptName}
                                  </div>
                                )}
                              </div>
                            </div>
                            <div className="text-xs font-medium shrink-0">
                              {cell?.top3Rank !== null &&
                                cell?.top3Rank !== undefined && (
                                  <span className="text-[#2E6B55] tabular-nums">
                                    Hạng #{cell.top3Rank} ({cell.top3Points}đ)
                                  </span>
                                )}
                              {cell?.isFavorite && (
                                <span className="inline-flex items-center gap-1 text-[#8F5D14]">
                                  <Star
                                    className={`w-3.5 h-3.5 ${
                                      cell.favoriteSource ===
                                      'inferred_legacy_single'
                                        ? ''
                                        : 'fill-current'
                                    }`}
                                  />
                                  {cell.favoriteSource ===
                                  'inferred_legacy_single'
                                    ? 'Ưu tiên (phiếu cũ)'
                                    : 'Ưu tiên nhất'}
                                </span>
                              )}
                              {!cell?.isFavorite &&
                                (cell?.top3Rank === null ||
                                  cell?.top3Rank === undefined) && (
                                  <span className="text-[#2E6B55]">
                                    Đã chọn
                                  </span>
                                )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}

              {inspectedRow.generalComment && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#5F665D]">
                    Góp ý chung cho vòng
                  </div>
                  <p className="text-[#232924] leading-relaxed whitespace-pre-wrap bg-[#F7F5EE] border border-[#E2DDD0] rounded-lg p-3.5">
                    {inspectedRow.generalComment}
                  </p>
                </div>
              )}

              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#5F665D]">
                  Góp ý theo từng phương án ({inspectedRow.logoCommentCount})
                </div>
                {inspectedRow.logoCommentCount === 0 ? (
                  <p className="text-xs text-[#5F665D]">
                    Không có góp ý riêng cho từng logo.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E2DDD0] border border-[#E2DDD0] rounded-lg">
                    {optionsByFixedOrder.map(({ option }) => {
                      const cell = inspectedRow.cellsByOptionId[option.optionId];
                      if (!cell || !cell.comment) return null;
                      return (
                        <div key={option.optionId} className="p-3.5 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#232924]">
                              Phương án {option.code}
                              {option.conceptName
                                ? ` — ${option.conceptName}`
                                : ''}
                            </span>
                            <span className="text-[#5F665D]">
                              {cell.isFavorite
                                ? cell.favoriteSource ===
                                  'inferred_legacy_single'
                                  ? 'Ưu tiên nhất (từ phiếu chọn 1 cũ)'
                                  : 'Ưu tiên nhất'
                                : cell.top3Rank !== null
                                  ? `Hạng ${cell.top3Rank}`
                                  : cell.selected
                                    ? 'Đã chọn'
                                    : 'Không chọn logo này'}
                            </span>
                          </div>
                          <p className="text-sm text-[#232924] leading-relaxed whitespace-pre-wrap">
                            {cell.comment}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Option Column Header Modal: View Logo & Voters of That Option */}
      {inspectedOption && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="matrix-option-detail-title"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          onClick={() => setInspectedOption(null)}
        >
          <div
            className="w-full max-w-lg bg-[#FFFFFF] border border-[#E2DDD0] rounded-xl overflow-hidden max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E2DDD0] flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h3
                  id="matrix-option-detail-title"
                  className="text-base font-semibold text-[#232924] truncate"
                >
                  Phương án {inspectedOption.code}
                  {inspectedOption.conceptName
                    ? ` — ${inspectedOption.conceptName}`
                    : ''}
                </h3>
                <p className="text-xs text-[#5F665D] mt-0.5 tabular-nums">
                  {inspectedOptionVoters.length} thành viên đang chọn phương án
                  này
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedOption(null)}
                aria-label="Đóng chi tiết phương án"
                className="p-1.5 text-[#5F665D] hover:text-[#232924] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {/* Preview image */}
              <div className="rounded-lg border border-[#E2DDD0] bg-[#FAF8F2] overflow-hidden">
                <SpecimenImage
                  src={
                    inspectedOption.coverImageUrl
                      ? getOptimizedCloudinaryUrl(
                          inspectedOption.coverImageUrl,
                          720
                        )
                      : ''
                  }
                  alt={`Phương án ${inspectedOption.code}`}
                  code={inspectedOption.code}
                  aspectClassName="aspect-[16/10]"
                  paddingClassName="p-3"
                />
              </div>

              {onSelectOptionPreview && (
                <div className="flex justify-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const opt = inspectedOption;
                      setInspectedOption(null);
                      onSelectOptionPreview(opt);
                    }}
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    Mở trình xem toàn màn hình
                  </Button>
                </div>
              )}

              {/* Voters list */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-[#5F665D]">
                    Danh sách người đang chọn ({inspectedOptionVoters.length})
                  </span>
                  <span className="text-[11px] text-[#7A8177]">
                    Thời gian là lần cập nhật phiếu gần nhất
                  </span>
                </div>

                {inspectedOptionVoters.length === 0 ? (
                  <p className="text-xs text-[#6E756B]">
                    Chưa có thành viên nào chọn phương án này.
                  </p>
                ) : (
                  <div className="divide-y divide-[#EAE6D9] border border-[#E2DDD0] rounded-lg overflow-hidden">
                    {inspectedOptionVoters.map((voter) => (
                      <div
                        key={voter.memberId}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-white"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-semibold text-[#232924]">
                            {voter.displayName}
                          </span>
                          {voter.top3Rank !== null && (
                            <span className="font-medium text-[#2E6B55] tabular-nums">
                              · Hạng #{voter.top3Rank} ({voter.top3Points}đ)
                            </span>
                          )}
                          {voter.isFavorite && (
                            <span className="inline-flex items-center gap-1 font-medium text-[#8F5D14]">
                              <Star
                                className={`w-3 h-3 ${
                                  voter.favoriteSource ===
                                  'inferred_legacy_single'
                                    ? ''
                                    : 'fill-current'
                                }`}
                              />
                              {voter.favoriteSource === 'inferred_legacy_single'
                                ? 'Ưu tiên (phiếu cũ)'
                                : 'Ưu tiên nhất'}
                            </span>
                          )}
                        </div>
                        <span
                          className="text-[11px] text-[#6E756B] tabular-nums"
                          title={formatExactTimeVi(voter.updatedAtMs)}
                        >
                          {formatRelativeTimeVi(voter.updatedAtMs, nowMs)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
