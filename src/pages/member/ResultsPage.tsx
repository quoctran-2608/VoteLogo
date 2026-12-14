import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Eye,
  Images,
  Layers,
  Lock,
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
  PUBLISH_MODE_META,
  ROUND_STATUS_LABELS,
} from '../../utils/validation';
import { Button } from '../../components/ui/Button';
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

  // Fetch publishedResults strictly for closed non-private rounds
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
              : 'Không thể tải kết quả. Vui lòng thử lại.'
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
        <LoadingSpinner label="Đang tải..." />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <EmptyState
          icon={<BarChart3 className="w-5 h-5" />}
          title="Chưa có dự án"
          description="Quay lại danh sách dự án."
          actionLabel="Về dự án"
          onAction={() => onNavigate({ area: 'member', page: 'projects' })}
        />
      </div>
    );
  }

  const hasOpenRound = Boolean(project.openRoundId);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6 sm:space-y-8">
      {/* Compact Heading */}
      <div className="pb-5 border-b border-[#E2DDD0] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#232924]">
            Kết quả — {project.name}
          </h1>
          {selectedRound && (
            <div className="text-sm text-[#5F665D] flex flex-wrap items-center gap-2">
              <span className="font-medium text-[#232924]">
                {selectedRound.name}
              </span>
              <span aria-hidden="true">·</span>
              <span>{ROUND_STATUS_LABELS[selectedRound.status]}</span>
              {selectedRound.status === 'closed' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {PUBLISH_MODE_META[selectedRound.publishMode].shortLabel}
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {rounds.length > 1 && (
            <div className="min-w-[220px]">
              <Select
                id="member-results-round"
                aria-label="Chọn vòng bình chọn"
                value={selectedRound?.roundId ?? ''}
                onChange={(e) => setSelectedRoundId(e.target.value)}
              >
                {rounds.map((round) => (
                  <option key={round.roundId} value={round.roundId}>
                    Vòng #{round.roundNumber} — {round.name}
                  </option>
                ))}
              </Select>
            </div>
          )}

          {hasOpenRound && (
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
            >
              Bình chọn
            </Button>
          )}
        </div>
      </div>

      {roundsLoading ? (
        <LoadingSpinner label="Đang tải..." />
      ) : rounds.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-5 h-5" />}
          title="Chưa có vòng bình chọn"
          description="Kết quả sẽ hiển thị khi vòng bình chọn đóng và được công bố."
        />
      ) : selectedRound && selectedRound.status === 'open' ? (
        <EmptyState
          icon={<Lock className="w-5 h-5" />}
          title="Đang mở bình chọn"
          description="Kết quả chỉ công bố sau khi vòng này đóng."
          actionLabel="Bình chọn"
          onAction={() =>
            onNavigate({
              area: 'member',
              page: 'gallery',
              projectSlug: project.slug,
            })
          }
        />
      ) : publishedLoading ? (
        <LoadingSpinner label="Đang tải kết quả..." />
      ) : publishedError ? (
        <div
          role="alert"
          className="bg-[#FDF2F1] border border-[#F0C6C2] rounded-xl p-4 flex items-start gap-3 text-sm text-[#A63429]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>{publishedError}</p>
        </div>
      ) : !publishedAnalytics ||
        !publishedData ||
        publishedData.mode === 'private' ? (
        <EmptyState
          icon={<Lock className="w-5 h-5" />}
          title="Kết quả đang giữ riêng tư"
          description="Vòng này chưa công bố kết quả cho thành viên."
        />
      ) : (
        <div className="space-y-8">
          {/* Official Design Approval Banner (shown when recorded) */}
          <ApprovalDecisionBanner
            approval={publishedAnalytics.round.approval}
            approvedOptionCoverUrl={approvedOptionCoverUrl}
            showWhenUndecided={false}
          />

          {/* 6-KPI Summary Grid */}
          <section className="space-y-3">
            <h2 className="text-base font-semibold text-[#232924]">
              Tổng quan tham gia
            </h2>

            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 bg-[#FFFFFF] border border-[#E2DDD0] rounded-xl overflow-hidden">
              {[
                {
                  label: 'Tham gia',
                  value: publishedAnalytics.summary.participatedCount,
                  accent: true,
                },
                {
                  label: 'Đã chọn logo',
                  value: publishedAnalytics.summary.votedCount,
                  accent: false,
                },
                {
                  label: 'Chỉ góp ý',
                  value: publishedAnalytics.summary.commentOnlyCount,
                  accent: false,
                },
                {
                  label: 'Chưa có PA phù hợp',
                  value: publishedAnalytics.summary.noneSuitableCount,
                  accent: false,
                },
                {
                  label: 'Chưa tham gia',
                  value: publishedAnalytics.summary.notParticipatedCount,
                  accent: false,
                },
                {
                  label: 'Góp ý',
                  value: publishedAnalytics.summary.totalCommentsCount,
                  accent: false,
                },
              ].map((metric, idx) => (
                <div
                  key={metric.label}
                  className={[
                    'p-4 sm:p-5 border-[#E2DDD0]',
                    idx % 2 === 1 ? 'border-l md:border-l-0' : '',
                    idx >= 2 ? 'border-t md:border-t-0' : '',
                    idx % 3 !== 0 ? 'md:border-l xl:border-l-0' : '',
                    idx >= 3 ? 'md:border-t xl:border-t-0' : '',
                    idx > 0 ? 'xl:border-l' : '',
                  ].join(' ')}
                >
                  <div className="text-xs text-[#5F665D]">{metric.label}</div>
                  <div
                    className={[
                      'mt-1.5 text-2xl sm:text-3xl font-semibold tabular-nums',
                      metric.accent ? 'text-[#2E6B55]' : 'text-[#232924]',
                    ].join(' ')}
                  >
                    {metric.value}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Horizontal Bar Chart with Logo Thumbnails */}
          <ResultsBarChart
            analytics={publishedAnalytics}
            onSelectOptionPreview={(opt) => setPreviewOption(opt)}
            allowVoterInspection={publishedData.mode === 'detailed'}
          />

          {/* Mode-Gated Detailed Matrix & Feedback vs Concise Privacy Notice */}
          {publishedData.mode === 'detailed' ? (
            <>
              <VotingMatrixTable
                analytics={publishedAnalytics}
                onSelectOptionPreview={(opt) => setPreviewOption(opt)}
              />
              <FeedbackDirectory analytics={publishedAnalytics} />
            </>
          ) : (
            <div className="flex items-center gap-2 text-xs sm:text-sm text-[#5F665D]">
              <Eye className="w-4 h-4 text-[#2E6B55] shrink-0" aria-hidden="true" />
              <span>
                Chế độ tổng hợp: danh tính người bình chọn và góp ý riêng được
                giữ kín.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Option Cover Preview Modal */}
      {previewOption && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="member-result-preview-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => setPreviewOption(null)}
        >
          <div
            className="w-full max-w-xl bg-[#FFFFFF] border border-[#E2DDD0] rounded-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E2DDD0] flex items-center justify-between gap-4">
              <h3
                id="member-result-preview-title"
                className="text-base font-semibold text-[#232924] truncate"
              >
                Phương án {previewOption.code}
                {previewOption.conceptName
                  ? ` — ${previewOption.conceptName}`
                  : ''}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewOption(null)}
                aria-label="Đóng"
                className="p-1.5 text-[#5F665D] hover:text-[#232924] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5">
              <div className="rounded-lg overflow-hidden border border-[#E2DDD0]">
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
