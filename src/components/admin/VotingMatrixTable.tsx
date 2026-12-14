import { useMemo, useState } from 'react';
import {
  Check,
  MessageSquareText,
  Search,
  Star,
  Table2,
  X,
} from 'lucide-react';
import { getOptimizedCloudinaryUrl } from '../../services/cloudinaryService';
import type { ParticipationState } from '../../types';
import type {
  MatrixMemberRow,
  RoundAnalyticsResult,
} from '../../utils/resultsAnalytics';
import {
  formatTimestampLabel,
  PARTICIPATION_STATUS_LABELS,
} from '../../utils/validation';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { Input } from '../ui/Input';

type MatrixFilter = 'all' | ParticipationState;

interface VotingMatrixTableProps {
  analytics: RoundAnalyticsResult;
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

export function VotingMatrixTable({ analytics }: VotingMatrixTableProps) {
  const {
    votingMethod,
    optionsByFixedOrder,
    matrixRows,
    summary,
    mixedMethodStats,
  } = analytics;
  const [filter, setFilter] = useState<MatrixFilter>('all');
  const [memberSearch, setMemberSearch] = useState('');
  const [inspectedRow, setInspectedRow] = useState<MatrixMemberRow | null>(
    null
  );

  const filteredRows = useMemo(() => {
    const keyword = memberSearch.trim().toLowerCase();
    return matrixRows.filter((row) => {
      if (filter !== 'all' && row.participationState !== filter) return false;
      if (keyword && !row.displayName.toLowerCase().includes(keyword)) {
        return false;
      }
      return true;
    });
  }, [matrixRows, filter, memberSearch]);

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
              Phân biệt rõ người <strong>Chưa tham gia</strong> với người đã xác
              nhận <strong>Chưa có phương án phù hợp</strong> hoặc{' '}
              <strong>Chỉ góp ý</strong>. Bấm vào hàng có góp ý để xem chi
              tiết.
            </p>
          </div>
          <span className="text-xs text-[#5F665D] tabular-nums shrink-0">
            Hiển thị {filteredRows.length}/{matrixRows.length} thành viên
          </span>
        </div>

        {/* Filter bar & member search */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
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

          <div className="w-full lg:w-64 shrink-0">
            <Input
              id="matrix-member-search"
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Tìm tên thành viên..."
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Tìm tên thành viên trong ma trận"
            />
          </div>
        </div>
      </div>

      {filteredRows.length === 0 ? (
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
                  <th className="py-3 px-4 sticky left-0 z-10 bg-[#F7F5EE] border-r border-[#E2DDD0] min-w-[165px]">
                    Thành viên
                  </th>
                  <th className="py-3 px-3.5 whitespace-nowrap min-w-[165px]">
                    Trạng thái
                  </th>
                  {optionsByFixedOrder.map(({ option }) => {
                    const thumb = option.coverImageUrl
                      ? getOptimizedCloudinaryUrl(option.coverImageUrl, 120)
                      : '';
                    return (
                      <th
                        key={option.optionId}
                        title={
                          option.conceptName
                            ? `Phương án ${option.code} — ${option.conceptName}`
                            : `Phương án ${option.code}`
                        }
                        className="py-2.5 px-2.5 text-center min-w-[72px] whitespace-nowrap"
                      >
                        <div className="flex flex-col items-center gap-1">
                          {thumb ? (
                            <div className="w-10 h-7 rounded border border-[#E2DDD0] bg-[#FFFFFF] p-0.5 flex items-center justify-center overflow-hidden">
                              <img
                                src={thumb}
                                alt={`PA ${option.code}`}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="max-w-full max-h-full object-contain"
                              />
                            </div>
                          ) : null}
                          <span className="font-semibold text-[#232924]">
                            {option.code}
                          </span>
                        </div>
                      </th>
                    );
                  })}
                  <th className="py-3 px-4 text-right whitespace-nowrap min-w-[96px]">
                    Góp ý
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2DDD0] text-xs sm:text-sm">
                {filteredRows.map((row) => {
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
                        <div className="font-medium text-[#232924] truncate max-w-[180px]">
                          {row.displayName}
                        </div>
                        {row.isHiddenMember && (
                          <div className="text-[11px] text-[#5F665D]">
                            Thành viên đã ẩn
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3.5 whitespace-nowrap text-xs">
                        <span className={getStatusTextClass(row.participationState)}>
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

      {/* Detail modal when Admin clicks a member's comments in the matrix */}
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
                <div className="text-xs text-[#5F665D]">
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
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">
                        Cập nhật lúc{' '}
                        {formatTimestampLabel(inspectedRow.updatedAtMs)}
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
    </section>
  );
}
