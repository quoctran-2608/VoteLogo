import { useMemo, useState } from 'react';
import { MessageSquareText, Search } from 'lucide-react';
import { getOptimizedCloudinaryUrl } from '../../services/cloudinaryService';
import type { ParticipationState } from '../../types';
import type {
  CommentSelectionContext,
  RoundAnalyticsResult,
} from '../../utils/resultsAnalytics';
import {
  formatTimestampLabel,
  PARTICIPATION_STATUS_LABELS,
} from '../../utils/validation';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { Input, Select } from '../ui/Input';
import { SpecimenImage } from '../ui/SpecimenImage';

type FeedbackViewTab = 'by_logo' | 'by_member' | 'general';

interface FeedbackDirectoryProps {
  analytics: RoundAnalyticsResult;
}

const SELECTION_CONTEXT_LABELS: Record<CommentSelectionContext, string> = {
  selected: 'Đã chọn phương án này',
  favorite: 'Ưu tiên nhất',
  rank_1: 'Xếp hạng 1 (3đ)',
  rank_2: 'Xếp hạng 2 (2đ)',
  rank_3: 'Xếp hạng 3 (1đ)',
  not_selected: 'Góp ý (không chọn logo này)',
  none_suitable: 'Chọn chưa có phương án phù hợp',
  comment_only: 'Chỉ góp ý',
};

function getContextTextClass(context: CommentSelectionContext): string {
  if (context === 'favorite') return 'text-[#8F5D14] font-medium';
  if (
    context === 'selected' ||
    context === 'rank_1' ||
    context === 'rank_2' ||
    context === 'rank_3'
  ) {
    return 'text-[#2E6B55] font-medium';
  }
  return 'text-[#5F665D]';
}

function getParticipationClass(state: ParticipationState): string {
  if (state === 'voted') return 'text-[#2E6B55] font-medium';
  if (state === 'none_suitable') return 'text-[#8F5D14] font-medium';
  if (state === 'comment_only') return 'text-[#4A6B78] font-medium';
  return 'text-[#5F665D]';
}

export function FeedbackDirectory({ analytics }: FeedbackDirectoryProps) {
  const {
    summary,
    optionsByFixedOrder,
    feedbackByLogo,
    feedbackByMember,
    generalFeedback,
  } = analytics;

  const [activeTab, setActiveTab] = useState<FeedbackViewTab>('by_logo');
  const [selectedLogoFilter, setSelectedLogoFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const keyword = searchQuery.trim().toLowerCase();

  const filteredLogoGroups = useMemo(() => {
    return feedbackByLogo
      .filter(
        (group) =>
          selectedLogoFilter === 'all' ||
          group.option.optionId === selectedLogoFilter
      )
      .map((group) => {
        if (!keyword) return group;
        const optionMatches =
          group.option.code.toLowerCase().includes(keyword) ||
          group.option.conceptName.toLowerCase().includes(keyword);
        if (optionMatches) return group;
        return {
          ...group,
          items: group.items.filter(
            (item) =>
              item.comment.toLowerCase().includes(keyword) ||
              item.memberName.toLowerCase().includes(keyword)
          ),
        };
      })
      .filter((group) => group.items.length > 0);
  }, [feedbackByLogo, selectedLogoFilter, keyword]);

  const filteredMemberGroups = useMemo(() => {
    if (!keyword) return feedbackByMember;
    return feedbackByMember.filter((group) => {
      if (group.memberName.toLowerCase().includes(keyword)) return true;
      if (group.generalComment.toLowerCase().includes(keyword)) return true;
      return group.logoComments.some(
        (c) =>
          c.comment.toLowerCase().includes(keyword) ||
          c.optionCode.toLowerCase().includes(keyword) ||
          c.optionConceptName.toLowerCase().includes(keyword)
      );
    });
  }, [feedbackByMember, keyword]);

  const filteredGeneralItems = useMemo(() => {
    if (!keyword) return generalFeedback;
    return generalFeedback.filter(
      (item) =>
        item.comment.toLowerCase().includes(keyword) ||
        item.memberName.toLowerCase().includes(keyword)
    );
  }, [generalFeedback, keyword]);

  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-[#232924]">
            Tổng hợp góp ý ({summary.totalCommentsCount})
          </h2>
          <p className="text-xs text-[#5F665D] tabular-nums">
            {summary.logoCommentsCount} góp ý riêng theo logo ·{' '}
            {summary.generalCommentsCount} góp ý chung · Từ{' '}
            {feedbackByMember.length} thành viên
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Chế độ xem danh sách góp ý"
          className="inline-flex items-center p-1 bg-[#EAE6D9] rounded-lg gap-1 self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'by_logo'}
            onClick={() => setActiveTab('by_logo')}
            className={[
              'px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer min-h-[34px] tabular-nums',
              activeTab === 'by_logo'
                ? 'bg-[#FFFFFF] text-[#232924]'
                : 'text-[#5F665D] hover:text-[#232924]',
            ].join(' ')}
          >
            Theo logo ({summary.logoCommentsCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'by_member'}
            onClick={() => setActiveTab('by_member')}
            className={[
              'px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer min-h-[34px] tabular-nums',
              activeTab === 'by_member'
                ? 'bg-[#FFFFFF] text-[#232924]'
                : 'text-[#5F665D] hover:text-[#232924]',
            ].join(' ')}
          >
            Theo thành viên ({feedbackByMember.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'general'}
            onClick={() => setActiveTab('general')}
            className={[
              'px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer min-h-[34px] tabular-nums',
              activeTab === 'general'
                ? 'bg-[#FFFFFF] text-[#232924]'
                : 'text-[#5F665D] hover:text-[#232924]',
            ].join(' ')}
          >
            Góp ý chung ({summary.generalCommentsCount})
          </button>
        </div>
      </div>

      {summary.totalCommentsCount === 0 ? (
        <EmptyState
          icon={<MessageSquareText className="w-5 h-5" />}
          title="Chưa có góp ý nào trong vòng này"
          description="Khi thành viên viết góp ý riêng cho logo hoặc góp ý chung và gửi phiếu, toàn bộ nội dung sẽ hiển thị tại đây."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            {activeTab === 'by_logo' && (
              <div className="sm:col-span-5">
                <Select
                  id="feedback-logo-filter"
                  value={selectedLogoFilter}
                  onChange={(e) => setSelectedLogoFilter(e.target.value)}
                  aria-label="Lọc góp ý theo phương án logo"
                >
                  <option value="all">
                    Tất cả phương án ({feedbackByLogo.length} phương án có góp ý)
                  </option>
                  {optionsByFixedOrder.map(({ option, commentCount }) => (
                    <option key={option.optionId} value={option.optionId}>
                      Phương án {option.code}
                      {option.conceptName ? ` — ${option.conceptName}` : ''} (
                      {commentCount})
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <div
              className={
                activeTab === 'by_logo' ? 'sm:col-span-7' : 'sm:col-span-12'
              }
            >
              <Input
                id="feedback-keyword-search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm nội dung góp ý hoặc tên thành viên..."
                leftIcon={<Search className="w-4 h-4" />}
                aria-label="Tìm nội dung góp ý"
              />
            </div>
          </div>

          {/* Tab 1: By Logo */}
          {activeTab === 'by_logo' &&
            (filteredLogoGroups.length === 0 ? (
              <EmptyState
                icon={<MessageSquareText className="w-5 h-5" />}
                title="Không có góp ý theo logo phù hợp"
                description={
                  summary.logoCommentsCount === 0
                    ? 'Vòng này hiện chỉ có góp ý chung, chưa có góp ý riêng cho từng logo.'
                    : 'Thử chọn tất cả phương án hoặc xóa từ khóa tìm kiếm.'
                }
              />
            ) : (
              <div className="space-y-4">
                {filteredLogoGroups.map(({ option, items }) => {
                  const thumbUrl = option.coverImageUrl
                    ? getOptimizedCloudinaryUrl(option.coverImageUrl, 200)
                    : '';

                  return (
                    <Card
                      key={option.optionId}
                      padding="none"
                      className="overflow-hidden"
                    >
                      <div className="px-4 py-3.5 sm:px-5 bg-[#F7F5EE] border-b border-[#E2DDD0] flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-14 rounded-md overflow-hidden border border-[#E2DDD0] bg-[#FFFFFF] shrink-0">
                            <SpecimenImage
                              src={thumbUrl}
                              alt={`Phương án ${option.code}`}
                              code={option.code}
                              aspectClassName="aspect-[4/3]"
                              paddingClassName="p-1"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#232924] truncate">
                              Phương án {option.code}
                              {option.conceptName
                                ? ` — ${option.conceptName}`
                                : ''}
                            </div>
                            <div className="text-xs text-[#5F665D] tabular-nums">
                              {items.length} góp ý
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="divide-y divide-[#E2DDD0]">
                        {items.map((item) => (
                          <div
                            key={item.id}
                            className="px-4 py-4 sm:px-5 space-y-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-[#232924]">
                                  {item.memberName}
                                </span>
                                <span aria-hidden="true" className="text-[#C8C0AE]">
                                  ·
                                </span>
                                <span
                                  className={getContextTextClass(
                                    item.selectionContext
                                  )}
                                >
                                  {
                                    SELECTION_CONTEXT_LABELS[
                                      item.selectionContext
                                    ]
                                  }
                                </span>
                              </div>
                              {item.updatedAtMs && (
                                <span className="text-[#5F665D] tabular-nums">
                                  {formatTimestampLabel(item.updatedAtMs)}
                                </span>
                              )}
                            </div>
                            <p className="text-sm text-[#232924] leading-relaxed whitespace-pre-wrap">
                              {item.comment}
                            </p>
                          </div>
                        ))}
                      </div>
                    </Card>
                  );
                })}
              </div>
            ))}

          {/* Tab 2: By Member */}
          {activeTab === 'by_member' &&
            (filteredMemberGroups.length === 0 ? (
              <EmptyState
                icon={<MessageSquareText className="w-5 h-5" />}
                title="Không tìm thấy góp ý của thành viên khớp từ khóa"
                description="Thử xóa từ khóa tìm kiếm để xem đầy đủ các góp ý."
              />
            ) : (
              <div className="space-y-4">
                {filteredMemberGroups.map((group) => (
                  <Card
                    key={group.memberId}
                    padding="none"
                    className="overflow-hidden"
                  >
                    <div className="px-4 py-3.5 sm:px-5 bg-[#F7F5EE] border-b border-[#E2DDD0] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-sm font-semibold text-[#232924]">
                          {group.memberName}
                        </span>
                        <span aria-hidden="true" className="text-[#C8C0AE]">
                          ·
                        </span>
                        <span
                          className={getParticipationClass(
                            group.participationState
                          )}
                        >
                          {
                            PARTICIPATION_STATUS_LABELS[
                              group.participationState
                            ]
                          }
                        </span>
                        {group.isHiddenMember && (
                          <>
                            <span aria-hidden="true" className="text-[#C8C0AE]">
                              ·
                            </span>
                            <span className="text-[#5F665D]">Đã ẩn</span>
                          </>
                        )}
                      </div>
                      <div className="text-xs text-[#5F665D] tabular-nums">
                        {group.totalComments} góp ý
                        {group.updatedAtMs
                          ? ` · ${formatTimestampLabel(group.updatedAtMs)}`
                          : ''}
                      </div>
                    </div>

                    <div className="divide-y divide-[#E2DDD0]">
                      {group.generalComment && (
                        <div className="px-4 py-4 sm:px-5 space-y-1">
                          <div className="text-xs font-medium text-[#5F665D]">
                            Góp ý chung cho vòng bình chọn
                          </div>
                          <p className="text-sm text-[#232924] leading-relaxed whitespace-pre-wrap">
                            {group.generalComment}
                          </p>
                        </div>
                      )}

                      {group.logoComments.map((item) => (
                        <div
                          key={`${group.memberId}_${item.optionId}`}
                          className="px-4 py-4 sm:px-5 space-y-1"
                        >
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-[#232924]">
                              Phương án {item.optionCode}
                              {item.optionConceptName
                                ? ` — ${item.optionConceptName}`
                                : ''}
                            </span>
                            <span aria-hidden="true" className="text-[#C8C0AE]">
                              ·
                            </span>
                            <span
                              className={getContextTextClass(
                                item.selectionContext
                              )}
                            >
                              {SELECTION_CONTEXT_LABELS[item.selectionContext]}
                            </span>
                          </div>
                          <p className="text-sm text-[#232924] leading-relaxed whitespace-pre-wrap">
                            {item.comment}
                          </p>
                        </div>
                      ))}
                    </div>
                  </Card>
                ))}
              </div>
            ))}

          {/* Tab 3: General Comments */}
          {activeTab === 'general' &&
            (filteredGeneralItems.length === 0 ? (
              <EmptyState
                icon={<MessageSquareText className="w-5 h-5" />}
                title={
                  generalFeedback.length === 0
                    ? 'Chưa có góp ý chung nào trong vòng này'
                    : 'Không tìm thấy góp ý chung khớp từ khóa'
                }
                description={
                  generalFeedback.length === 0
                    ? 'Các góp ý riêng cho từng logo có thể xem trong mục Theo logo hoặc Theo thành viên.'
                    : 'Thử xóa từ khóa tìm kiếm để xem toàn bộ góp ý chung.'
                }
              />
            ) : (
              <Card padding="none" className="divide-y divide-[#E2DDD0]">
                {filteredGeneralItems.map((item) => (
                  <div
                    key={item.id}
                    className="px-4 py-4 sm:px-5 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#232924]">
                          {item.memberName}
                        </span>
                        <span aria-hidden="true" className="text-[#C8C0AE]">
                          ·
                        </span>
                        <span
                          className={getParticipationClass(
                            item.participationState
                          )}
                        >
                          {
                            PARTICIPATION_STATUS_LABELS[
                              item.participationState
                            ]
                          }
                        </span>
                      </div>
                      {item.updatedAtMs && (
                        <span className="text-[#5F665D] tabular-nums">
                          {formatTimestampLabel(item.updatedAtMs)}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-[#232924] leading-relaxed whitespace-pre-wrap">
                      {item.comment}
                    </p>
                  </div>
                ))}
              </Card>
            ))}
        </>
      )}
    </section>
  );
}
