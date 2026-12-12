import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  CalendarClock,
  Eye,
  Globe,
  Images,
  Layers,
  Lock,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import { getOptimizedCloudinaryUrl } from '../../services/cloudinaryService';
import {
  fetchPublishedResultsForMember,
  subscribeProjectPublicRounds,
  type MemberPublishedResultsResponse,
} from '../../services/firestoreService';
import type { AppRoute, LogoOptionRecord, VotingRoundRecord } from '../../types';
import { buildAnalyticsViewFromPublished } from '../../utils/exportRoundData';
import {
  formatDeadlineLabel,
  formatTimestampLabel,
  PUBLISH_MODE_META,
  ROUND_STATUS_LABELS,
  VOTING_METHOD_META,
} from '../../utils/validation';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Select } from '../../components/ui/Input';
import { LoadingSpinner } from '../../components/ui/LoadingState';
import { SpecimenImage } from '../../components/ui/SpecimenImage';
import { ResultsBarChart } from '../../components/admin/ResultsBarChart';
import { VotingMatrixTable } from '../../components/admin/VotingMatrixTable';
import { FeedbackDirectory } from '../../components/admin/FeedbackDirectory';
import { ApprovalDecisionBanner } from '../../components/shared/ApprovalDecisionBanner';

interface ResultsPageProps {
  initialProjectSlug?: string;
  onNavigate: (route: AppRoute) => void;
}

export function ResultsPage({
  initialProjectSlug,
  onNavigate,
}: ResultsPageProps) {
  const { authReady, user, projects, projectsLoading } = useFirebase();
  const [selectedSlug, setSelectedSlug] = useState<string>(
    initialProjectSlug ?? ''
  );
  const [rounds, setRounds] = useState<VotingRoundRecord[]>([]);
  const [roundsLoading, setRoundsLoading] = useState(true);
  const [selectedRoundId, setSelectedRoundId] = useState<string>('');

  const [publishedData, setPublishedData] =
    useState<MemberPublishedResultsResponse | null>(null);
  const [publishedLoading, setPublishedLoading] = useState(false);
  const [publishedError, setPublishedError] = useState<string | null>(null);
  const [previewOption, setPreviewOption] = useState<LogoOptionRecord | null>(
    null
  );

  useEffect(() => {
    if (initialProjectSlug) {
      setSelectedSlug(initialProjectSlug);
    } else if (!selectedSlug && projects.length > 0) {
      setSelectedSlug(projects[0].slug);
    }
  }, [initialProjectSlug, projects, selectedSlug]);

  const project =
    projects.find((p) => p.slug === selectedSlug) ?? projects[0] ?? null;

  useEffect(() => {
    if (!authReady || !user || !project) {
      setRounds([]);
      setSelectedRoundId('');
      setRoundsLoading(false);
      return;
    }

    setRoundsLoading(true);
    const unsubscribe = subscribeProjectPublicRounds(
      project.projectId,
      (items) => {
        setRounds(items);
        setSelectedRoundId((prevId) => {
          if (prevId && items.some((r) => r.roundId === prevId)) {
            return prevId;
          }
          // Prefer latest closed round that has published results, then any open/closed round
          const publishedRound = items.find(
            (r) => r.status === 'closed' && r.publishMode !== 'private'
          );
          return publishedRound?.roundId ?? items[0]?.roundId ?? '';
        });
        setRoundsLoading(false);
      },
      () => {
        setRounds([]);
        setSelectedRoundId('');
        setRoundsLoading(false);
      }
    );

    return () => unsubscribe();
  }, [authReady, user, project]);

  const selectedRound = useMemo(
    () => rounds.find((r) => r.roundId === selectedRoundId) ?? rounds[0] ?? null,
    [rounds, selectedRoundId]
  );

  // Strictly fetch publishedResults only for closed non-private rounds (never touches raw ballots)
  useEffect(() => {
    let cancelled = false;

    if (!authReady || !user || !project || !selectedRound) {
      setPublishedData(null);
      setPublishedLoading(false);
      setPublishedError(null);
      return;
    }

    if (
      selectedRound.status !== 'closed' ||
      selectedRound.publishMode === 'private'
    ) {
      setPublishedData({
        mode: 'private',
        summaryDoc: null,
        detailedDoc: null,
      });
      setPublishedLoading(false);
      setPublishedError(null);
      return;
    }

    setPublishedLoading(true);
    setPublishedError(null);

    fetchPublishedResultsForMember(project.projectId, selectedRound)
      .then((res) => {
        if (!cancelled) {
          setPublishedData(res);
          setPublishedLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPublishedData(null);
          setPublishedError(
            err instanceof Error
              ? err.message
              : 'Không thể tải kết quả công bố của vòng này.'
          );
          setPublishedLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    user,
    project,
    selectedRound?.roundId,
    selectedRound?.status,
    selectedRound?.publishMode,
    selectedRound?.publishedAtMs,
    selectedRound?.updatedAtMs,
  ]);

  const publishedAnalytics = useMemo(() => {
    if (!selectedRound || !publishedData?.summaryDoc) return null;
    return buildAnalyticsViewFromPublished({
      round: selectedRound,
      summaryDoc: publishedData.summaryDoc,
      detailedDoc:
        publishedData.mode === 'detailed' ? publishedData.detailedDoc : null,
    });
  }, [selectedRound, publishedData]);

  const approvedOptionCoverUrl = useMemo(() => {
    const approvedId = publishedAnalytics?.round.approval?.approvedOptionId;
    if (!approvedId || !publishedAnalytics) return '';
    return (
      publishedAnalytics.optionsByFixedOrder.find(
        (row) => row.option.optionId === approvedId
      )?.option.coverImageUrl ?? ''
    );
  }, [publishedAnalytics]);

  if (projectsLoading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <LoadingSpinner label="Đang tải danh sách dự án..." />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <EmptyState
          icon={<BarChart3 className="w-5 h-5" />}
          title="Chưa có dự án để hiển thị kết quả"
          description="Quay lại danh sách dự án để theo dõi các dự án đang mở."
          actionLabel="Về danh sách dự án"
          onAction={() => onNavigate({ area: 'member', page: 'projects' })}
        />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8 sm:space-y-10">
      {/* Top Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => onNavigate({ area: 'member', page: 'projects' })}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#73736D] hover:text-[#262626] min-h-[40px] cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Danh sách dự án</span>
        </button>

        <div
          role="tablist"
          aria-label="Chọn dự án xem kết quả"
          className="inline-flex items-center p-1 bg-[#EFECE5] rounded-lg gap-1 max-w-full overflow-x-auto"
        >
          {projects.map((item) => {
            const isActive = item.slug === project.slug;
            return (
              <button
                key={item.projectId}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setSelectedSlug(item.slug);
                  setSelectedRoundId('');
                }}
                className={[
                  'px-3.5 py-2 text-xs sm:text-sm font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer min-h-[38px]',
                  isActive
                    ? 'bg-[#FFFFFF] text-[#262626]'
                    : 'text-[#73736D] hover:text-[#262626]',
                ].join(' ')}
              >
                {item.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Heading */}
      <div className="pb-6 border-b border-[#E5E2DA] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="text-xs text-[#73736D]">
            Kết quả công bố chính thức · Kết quả bình chọn chỉ mang tính tham
            khảo
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#262626]">
            Kết quả — {project.name}
          </h1>
          <p className="text-[15px] text-[#73736D] max-w-2xl">
            Xem kết quả các vòng đã đóng khi Quản trị viên công bố theo chế độ
            Tổng hợp hoặc Chi tiết, cùng quyết định phê duyệt chính thức nếu có.
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          leftIcon={<Images className="w-4 h-4" />}
          onClick={() =>
            onNavigate({
              area: 'member',
              page: 'gallery',
              projectSlug: project.slug,
            })
          }
          className="shrink-0"
        >
          Quay lại gallery
        </Button>
      </div>

      {roundsLoading ? (
        <LoadingSpinner label="Đang tải danh sách vòng bình chọn..." />
      ) : rounds.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-5 h-5" />}
          title="Dự án chưa có vòng bình chọn công khai nào"
          description="Khi quản trị viên mở vòng bình chọn có phương án logo hợp lệ, thông tin vòng sẽ hiển thị tại đây."
        />
      ) : (
        <div className="space-y-8">
          {/* Round Selector Card */}
          <Card padding="md" className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-7">
                <Select
                  id="member-results-round"
                  label="Chọn vòng bình chọn"
                  value={selectedRound?.roundId ?? ''}
                  onChange={(e) => setSelectedRoundId(e.target.value)}
                >
                  {rounds.map((round) => (
                    <option key={round.roundId} value={round.roundId}>
                      Vòng #{round.roundNumber} — {round.name} (
                      {ROUND_STATUS_LABELS[round.status]} ·{' '}
                      {round.status === 'closed'
                        ? PUBLISH_MODE_META[round.publishMode].shortLabel
                        : 'Chưa công bố'}
                      )
                    </option>
                  ))}
                </Select>
              </div>

              {selectedRound && (
                <div className="md:col-span-5 text-xs text-[#73736D] space-y-1 md:text-right tabular-nums">
                  <div className="font-medium text-[#262626]">
                    {VOTING_METHOD_META[selectedRound.votingMethod].label}
                  </div>
                  <div className="inline-flex items-center gap-1.5">
                    <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{formatDeadlineLabel(selectedRound.deadlineAtMs)}</span>
                  </div>
                </div>
              )}
            </div>

            {selectedRound && (
              <div className="pt-3 border-t border-[#E5E2DA] flex flex-wrap items-center justify-between gap-3 text-xs text-[#73736D]">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span
                    className={
                      selectedRound.status === 'open'
                        ? 'font-semibold text-[#536B5D]'
                        : 'font-semibold text-[#262626]'
                    }
                  >
                    {ROUND_STATUS_LABELS[selectedRound.status]}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {selectedRound.status === 'closed'
                      ? PUBLISH_MODE_META[selectedRound.publishMode].label
                      : 'Chỉ công bố sau khi đóng vòng'}
                  </span>
                </div>

                {publishedData?.summaryDoc?.publishedAtMs && (
                  <span className="tabular-nums">
                    Công bố lúc{' '}
                    {formatTimestampLabel(
                      publishedData.summaryDoc.publishedAtMs
                    )}
                  </span>
                )}
              </div>
            )}
          </Card>

          {/* Round Body by Status & PublishMode */}
          {selectedRound && selectedRound.status === 'open' ? (
            <EmptyState
              icon={<Lock className="w-5 h-5" />}
              title="Vòng bình chọn đang mở — Kết quả chưa công bố"
              description="Để đảm bảo tính khách quan khi mọi người đang bình chọn, kết quả chỉ có thể được Quản trị viên công bố sau khi vòng này đóng lại."
              actionLabel="Tham gia bình chọn trong gallery"
              onAction={() =>
                onNavigate({
                  area: 'member',
                  page: 'gallery',
                  projectSlug: project.slug,
                })
              }
            />
          ) : publishedLoading ? (
            <LoadingSpinner label="Đang tải kết quả công bố..." />
          ) : publishedError ? (
            <div
              role="alert"
              className="bg-[#FDF4F3] border border-[#EBCAC6] rounded-xl p-5 flex items-start gap-3 text-sm text-[#8F2D22]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p>{publishedError}</p>
            </div>
          ) : !publishedAnalytics || !publishedData || publishedData.mode === 'private' ? (
            <EmptyState
              icon={<Lock className="w-5 h-5" />}
              title="Kết quả vòng này đang ở chế độ riêng tư"
              description="Vòng bình chọn đã đóng nhưng Quản trị viên chưa công bố kết quả cho thành viên. Khi được công bố ở chế độ Tổng hợp hoặc Chi tiết, số liệu sẽ tự động hiển thị tại đây."
            />
          ) : (
            <div className="space-y-10">
              {/* Publish Mode Notice */}
              <div className="bg-[#FFFFFF] border border-[#E5E2DA] rounded-xl px-4 py-3.5 sm:px-5 flex items-start gap-3 text-xs sm:text-sm text-[#73736D]">
                {publishedData.mode === 'detailed' ? (
                  <Globe
                    className="w-4 h-4 text-[#536B5D] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                ) : (
                  <Eye
                    className="w-4 h-4 text-[#536B5D] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                )}
                <p className="leading-relaxed">
                  <strong className="font-semibold text-[#262626]">
                    {publishedData.mode === 'detailed'
                      ? 'Chế độ công bố Chi tiết:'
                      : 'Chế độ công bố Tổng hợp (ẩn danh):'}
                  </strong>{' '}
                  {publishedData.mode === 'detailed'
                    ? 'Hiển thị đầy đủ số liệu thống kê, ma trận lựa chọn kèm tên thành viên và toàn bộ góp ý đã được công bố cho vòng này.'
                    : 'Hiển thị số phiếu, tỷ lệ, điểm số, thứ hạng và quyết định phê duyệt. Danh tính từng người bình chọn và các góp ý riêng được giữ kín hoàn toàn.'}
                </p>
              </div>

              {/* Official Design Approval Banner */}
              <ApprovalDecisionBanner
                approval={publishedAnalytics.round.approval}
                approvedOptionCoverUrl={approvedOptionCoverUrl}
                showWhenUndecided={true}
              />

              {/* 6-KPI Summary Grid */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-base font-semibold text-[#262626]">
                    Tổng quan tham gia
                  </h2>
                  <span className="text-xs text-[#73736D] tabular-nums">
                    Danh sách hiện tại:{' '}
                    {publishedAnalytics.summary.activeMembersTotal} thành viên ·
                    Mọi thành viên có trọng số ngang nhau
                  </span>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 bg-[#FFFFFF] border border-[#E5E2DA] rounded-xl overflow-hidden">
                  {[
                    {
                      label: 'Người tham gia',
                      value: publishedAnalytics.summary.participatedCount,
                      subtext: 'Đã gửi phiếu hoặc góp ý',
                      accent: true,
                    },
                    {
                      label: 'Đã chọn logo',
                      value: publishedAnalytics.summary.votedCount,
                      subtext: 'Chọn hoặc xếp hạng logo',
                      accent: false,
                    },
                    {
                      label: 'Chỉ góp ý',
                      value: publishedAnalytics.summary.commentOnlyCount,
                      subtext: 'Không tính vào mẫu số tỷ lệ',
                      accent: false,
                    },
                    {
                      label: 'Chưa có PA phù hợp',
                      value: publishedAnalytics.summary.noneSuitableCount,
                      subtext: 'Tính trong mẫu số tỷ lệ',
                      accent: false,
                    },
                    {
                      label: 'Chưa tham gia',
                      value: publishedAnalytics.summary.notParticipatedCount,
                      subtext: 'Thành viên chưa gửi phản hồi',
                      accent: false,
                    },
                    {
                      label: 'Tổng số góp ý',
                      value: publishedAnalytics.summary.totalCommentsCount,
                      subtext: `${publishedAnalytics.summary.logoCommentsCount} theo logo · ${publishedAnalytics.summary.generalCommentsCount} chung`,
                      accent: false,
                    },
                  ].map((metric, idx) => (
                    <div
                      key={metric.label}
                      className={[
                        'p-4 sm:p-5 border-[#E5E2DA]',
                        idx % 2 === 1 ? 'border-l md:border-l-0' : '',
                        idx >= 2 ? 'border-t md:border-t-0' : '',
                        idx % 3 !== 0 ? 'md:border-l xl:border-l-0' : '',
                        idx >= 3 ? 'md:border-t xl:border-t-0' : '',
                        idx > 0 ? 'xl:border-l' : '',
                      ].join(' ')}
                    >
                      <div className="text-xs text-[#73736D]">
                        {metric.label}
                      </div>
                      <div
                        className={[
                          'mt-2 text-2xl sm:text-3xl font-semibold tabular-nums',
                          metric.accent ? 'text-[#536B5D]' : 'text-[#262626]',
                        ].join(' ')}
                      >
                        {metric.value}
                      </div>
                      <div className="mt-1 text-[11px] text-[#73736D] leading-snug">
                        {metric.subtext}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Horizontal Bar Chart with Logo Thumbnails */}
              <ResultsBarChart
                analytics={publishedAnalytics}
                onSelectOptionPreview={(opt) => setPreviewOption(opt)}
              />

              {/* Mode-specific Detailed Content vs Privacy Notice */}
              {publishedData.mode === 'detailed' ? (
                <>
                  <VotingMatrixTable analytics={publishedAnalytics} />
                  <FeedbackDirectory analytics={publishedAnalytics} />
                </>
              ) : (
                <div className="bg-[#FAF9F6] border border-[#E5E2DA] rounded-xl p-5 flex items-start gap-3 text-xs sm:text-sm text-[#73736D]">
                  <ShieldCheck
                    className="w-4 h-4 text-[#536B5D] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <p className="leading-relaxed">
                    Vòng này đang công bố ở chế độ{' '}
                    <strong className="font-semibold text-[#262626]">
                      Tổng hợp
                    </strong>
                    . Danh sách ai chọn logo nào và các nội dung góp ý riêng
                    không được công khai và không truyền tải tới trình duyệt
                    thành viên.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Clean Option Cover Preview Modal */}
      {previewOption && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="member-result-preview-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => setPreviewOption(null)}
        >
          <div
            className="w-full max-w-xl bg-[#FFFFFF] border border-[#E5E2DA] rounded-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E5E2DA] flex items-center justify-between gap-4">
              <h3
                id="member-result-preview-title"
                className="text-base font-semibold text-[#262626] truncate"
              >
                Phương án {previewOption.code}
                {previewOption.conceptName
                  ? ` — ${previewOption.conceptName}`
                  : ''}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewOption(null)}
                aria-label="Đóng xem trước"
                className="p-1.5 text-[#73736D] hover:text-[#262626] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5">
              <div className="rounded-lg overflow-hidden border border-[#E5E2DA]">
                <SpecimenImage
                  src={
                    previewOption.coverImageUrl
                      ? getOptimizedCloudinaryUrl(
                          previewOption.coverImageUrl,
                          1200
                        )
                      : ''
                  }
                  alt={`Phương án ${previewOption.code}`}
                  code={previewOption.code}
                  aspectClassName="aspect-[4/3]"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
