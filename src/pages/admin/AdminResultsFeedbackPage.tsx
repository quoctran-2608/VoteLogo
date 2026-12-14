import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CalendarClock,
  Eye,
  Globe,
  Layers,
  Lock,
} from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import {
  makeRoundScopeKey,
  useAdminLiveVoting,
  type LiveRoundTarget,
} from '../../hooks/useAdminLiveVoting';
import { fetchProjectRoundsForAdmin } from '../../services/firestoreService';
import type {
  DesignApprovalDecision,
  LogoOptionRecord,
  MemberRecord,
  ProjectRecord,
  PublishMode,
  VotingRoundRecord,
} from '../../types';
import { getLatestMethodChangeEntry } from '../../utils/votingMethodUpgrade';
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
import { LoadingSpinner, TableSkeleton } from '../../components/ui/LoadingState';
import { LiveConnectionNotice } from '../../components/admin/LiveConnectionNotice';
import { ResultsBarChart } from '../../components/admin/ResultsBarChart';
import { VotingMatrixTable } from '../../components/admin/VotingMatrixTable';
import { FeedbackDirectory } from '../../components/admin/FeedbackDirectory';
import { AdminPublishApprovalExportPanel } from '../../components/admin/AdminPublishApprovalExportPanel';
import { ApprovalDecisionBanner } from '../../components/shared/ApprovalDecisionBanner';
import { FullScreenImageViewer } from '../../components/member/FullScreenImageViewer';

interface AdminResultsFeedbackPageProps {
  projects: ProjectRecord[];
  members: MemberRecord[];
}

export function AdminResultsFeedbackPage({
  projects,
  members,
}: AdminResultsFeedbackPageProps) {
  const { authReady, user, isAuthorizedAdmin } = useFirebase();

  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [rounds, setRounds] = useState<VotingRoundRecord[]>([]);
  const [selectedRoundId, setSelectedRoundId] = useState<string>('');
  const [loadingRounds, setLoadingRounds] = useState(false);
  const [roundsError, setRoundsError] = useState<string | null>(null);
  const roundsEpochRef = useRef(0);

  const [previewOption, setPreviewOption] = useState<LogoOptionRecord | null>(
    null
  );
  const [previewImageIdx, setPreviewImageIdx] = useState(0);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Pick initial project once projects arrive (preferring project with an open round)
  useEffect(() => {
    if (!selectedProjectId && projects.length > 0) {
      const preferred =
        projects.find((p) => Boolean(p.openRoundId)) ?? projects[0];
      setSelectedProjectId(preferred.projectId);
    }
  }, [projects, selectedProjectId]);

  const selectedProject = useMemo(
    () =>
      projects.find((p) => p.projectId === selectedProjectId) ??
      projects[0] ??
      null,
    [projects, selectedProjectId]
  );

  // On-demand fetch of rounds when Admin selects a project (with stale-request epoch guard)
  const loadRounds = useCallback(
    async (projectId: string, preferredRoundId?: string) => {
      if (!authReady || !user || !isAuthorizedAdmin) return;
      roundsEpochRef.current += 1;
      const epoch = roundsEpochRef.current;

      setLoadingRounds(true);
      setRoundsError(null);
      try {
        const fetched = await fetchProjectRoundsForAdmin(projectId);
        if (roundsEpochRef.current !== epoch) return;

        setRounds(fetched);
        if (fetched.length === 0) {
          setSelectedRoundId('');
        } else {
          const stillExists =
            preferredRoundId &&
            fetched.some((r) => r.roundId === preferredRoundId);
          if (stillExists) {
            setSelectedRoundId(preferredRoundId);
          } else {
            const openRound = fetched.find((r) => r.status === 'open');
            const respondedRound = fetched.find((r) => r.hasResponses);
            const fallback = openRound ?? respondedRound ?? fetched[0];
            setSelectedRoundId(fallback.roundId);
          }
        }
      } catch (err) {
        if (roundsEpochRef.current !== epoch) return;
        setRounds([]);
        setSelectedRoundId('');
        setRoundsError(
          err instanceof Error
            ? err.message
            : 'Không thể tải danh sách vòng bình chọn.'
        );
      } finally {
        if (roundsEpochRef.current === epoch) {
          setLoadingRounds(false);
        }
      }
    },
    [authReady, user, isAuthorizedAdmin]
  );

  useEffect(() => {
    if (!selectedProject) {
      setRounds([]);
      setSelectedRoundId('');
      return;
    }
    void loadRounds(selectedProject.projectId);
  }, [selectedProject, loadRounds]);

  const selectedRoundMeta = useMemo(
    () => rounds.find((r) => r.roundId === selectedRoundId) ?? null,
    [rounds, selectedRoundId]
  );

  // Shared live hook: 'live' (3 onSnapshot listeners) ONLY when round is 'open';
  // 'snapshot' (one-shot getDocs, 0 live listeners) when closed/draft/gallery/cancelled.
  const liveTargets = useMemo<LiveRoundTarget[]>(() => {
    if (!selectedProject || !selectedRoundId || !selectedRoundMeta) return [];
    return [
      {
        project: selectedProject,
        roundId: selectedRoundId,
        mode: selectedRoundMeta.status === 'open' ? 'live' : 'snapshot',
      },
    ];
  }, [selectedProject, selectedRoundId, selectedRoundMeta]);

  const liveVoting = useAdminLiveVoting({
    targets: liveTargets,
    members,
    enabled:
      authReady &&
      Boolean(user) &&
      isAuthorizedAdmin &&
      !loadingRounds &&
      liveTargets.length > 0,
  });

  const activeScopeKey =
    selectedProject && selectedRoundId
      ? makeRoundScopeKey(selectedProject.projectId, selectedRoundId)
      : '';

  const analytics = activeScopeKey
    ? liveVoting.analyticsByKey[activeScopeKey] ?? null
    : null;

  const selectedRound = analytics?.round ?? selectedRoundMeta;

  const currentOptionSessionActivity = activeScopeKey
    ? liveVoting.optionSessionActivityByRoundKey[activeScopeKey]
    : undefined;

  const viewerOptions = useMemo(
    () => analytics?.optionsByFixedOrder.map((r) => r.option),
    [analytics]
  );

  const handleManualRefresh = () => {
    if (!selectedProject) return;
    if (selectedRoundId) {
      void liveVoting.refreshNow();
    } else {
      void loadRounds(selectedProject.projectId);
    }
  };

  const handleOpenPreview = (option: LogoOptionRecord) => {
    const coverIdx = Math.max(
      0,
      option.images.findIndex((img) => img.isCover)
    );
    setPreviewOption(option);
    setPreviewImageIdx(coverIdx);
  };

  const handleRoundMutated = useCallback(
    (updates: {
      publishMode?: PublishMode;
      publishedAtMs?: number | null;
      approval?: DesignApprovalDecision | null;
    }) => {
      setRounds((prev) =>
        prev.map((r) =>
          r.roundId === selectedRoundId
            ? {
                ...r,
                ...(updates.publishMode !== undefined
                  ? { publishMode: updates.publishMode }
                  : {}),
                ...(updates.publishedAtMs !== undefined
                  ? { publishedAtMs: updates.publishedAtMs }
                  : {}),
                ...(updates.approval !== undefined
                  ? { approval: updates.approval }
                  : {}),
              }
            : r
        )
      );
      // Refresh closed-round snapshot cleanly after publish/approval mutation
      void liveVoting.refreshNow();
    },
    [selectedRoundId, liveVoting]
  );

  const approvedOptionCoverUrl = useMemo(() => {
    const approvedId = selectedRound?.approval?.approvedOptionId;
    if (!approvedId || !analytics) return '';
    return (
      analytics.optionsByFixedOrder.find(
        (row) => row.option.optionId === approvedId
      )?.option.coverImageUrl ?? ''
    );
  }, [selectedRound, analytics]);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="space-y-1.5">
        <div className="text-xs text-[#5F665D]">
          Phân tích dữ liệu thực tế từ Cloud Firestore · Chỉ hiển thị cho Quản
          trị viên
        </div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-[#232924]">
          Kết quả và phân tích
        </h1>
        <p className="text-sm text-[#5F665D] max-w-2xl">
          Tổng hợp phiếu bình chọn, tỷ lệ ủng hộ, ma trận thành viên và toàn bộ
          góp ý theo từng vòng. Vòng đang mở tự động đồng bộ trực tiếp; vòng đã
          đóng tải theo yêu cầu để tối ưu chi phí.
        </p>
      </div>

      {/* Dynamic Governance & Publish Visibility Notice */}
      <div className="bg-[#FFFFFF] border border-[#E2DDD0] rounded-xl px-4 py-3.5 sm:px-5 flex items-start gap-3 text-xs sm:text-sm text-[#5F665D]">
        {selectedRound?.publishMode === 'detailed' ? (
          <Globe
            className="w-4 h-4 text-[#8F5D14] shrink-0 mt-0.5"
            aria-hidden="true"
          />
        ) : selectedRound?.publishMode === 'summary' ? (
          <Eye
            className="w-4 h-4 text-[#2E6B55] shrink-0 mt-0.5"
            aria-hidden="true"
          />
        ) : (
          <Lock
            className="w-4 h-4 text-[#2E6B55] shrink-0 mt-0.5"
            aria-hidden="true"
          />
        )}
        <p className="leading-relaxed">
          <strong className="font-semibold text-[#232924]">
            {selectedRound
              ? `Chế độ hiển thị hiện tại: ${PUBLISH_MODE_META[selectedRound.publishMode].label}.`
              : 'Mặc định giữ riêng tư cho Quản trị viên.'}
          </strong>{' '}
          Kết quả bình chọn chỉ mang tính tham khảo và hệ thống{' '}
          <strong className="font-medium text-[#232924]">
            không tự động phê duyệt
          </strong>{' '}
          phương án có nhiều phiếu nhất. Quản trị viên có thể công bố sau khi
          đóng vòng, ghi nhận phê duyệt chính thức và xuất CSV/JSON ở bên dưới.
        </p>
      </div>

      {projects.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="w-5 h-5" />}
          title="Chưa có dự án nào trên hệ thống"
          description="Tạo dự án mới trong mục Dự án để bắt đầu cấu hình vòng bình chọn và thu thập phản hồi."
        />
      ) : (
        <>
          {/* Project & Round Selectors + Live Connection Bar */}
          <Card padding="md" className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-5">
                <Select
                  id="admin-results-project"
                  label="Dự án"
                  value={selectedProject?.projectId ?? ''}
                  onChange={(e) => {
                    setSelectedProjectId(e.target.value);
                    setSelectedRoundId('');
                  }}
                >
                  {projects.map((project) => (
                    <option key={project.projectId} value={project.projectId}>
                      {project.name} ({project.roundCount} vòng)
                    </option>
                  ))}
                </Select>
              </div>

              <div className="md:col-span-7">
                <Select
                  id="admin-results-round"
                  label="Vòng bình chọn"
                  value={selectedRoundId}
                  disabled={loadingRounds || rounds.length === 0}
                  onChange={(e) => setSelectedRoundId(e.target.value)}
                >
                  {loadingRounds ? (
                    <option value="">Đang tải danh sách vòng...</option>
                  ) : rounds.length === 0 ? (
                    <option value="">Dự án chưa có vòng bình chọn</option>
                  ) : (
                    rounds.map((round) => (
                      <option key={round.roundId} value={round.roundId}>
                        Vòng #{round.roundNumber} — {round.name} (
                        {ROUND_STATUS_LABELS[round.status]} ·{' '}
                        {VOTING_METHOD_META[round.votingMethod].shortLabel})
                      </option>
                    ))
                  )}
                </Select>
              </div>
            </div>

            {selectedRound && (
              <div className="pt-3 border-t border-[#E2DDD0] space-y-2.5 text-xs text-[#5F665D]">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="font-semibold text-[#232924]">
                    {VOTING_METHOD_META[selectedRound.votingMethod].label}
                    {selectedRound.maxSelections !== null &&
                    (selectedRound.votingMethod === 'multiple_choice' ||
                      selectedRound.votingMethod === 'multiple_with_favorite')
                      ? ` (tối đa ${selectedRound.maxSelections})`
                      : ''}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      selectedRound.status === 'open'
                        ? 'text-[#2E6B55] font-semibold'
                        : ''
                    }
                  >
                    {ROUND_STATUS_LABELS[selectedRound.status]}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[#232924]">
                    {PUBLISH_MODE_META[selectedRound.publishMode].shortLabel}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <CalendarClock
                      className="w-3.5 h-3.5"
                      aria-hidden="true"
                    />
                    {formatDeadlineLabel(selectedRound.deadlineAtMs)}
                  </span>
                </div>

                {(() => {
                  const latestChange =
                    getLatestMethodChangeEntry(selectedRound);
                  if (!latestChange) return null;
                  const inferredCount =
                    analytics?.mixedMethodStats.inferredFavoriteBallotCount ??
                    0;
                  return (
                    <div className="text-[#2E6B55] leading-relaxed">
                      Lịch sử mở rộng phương thức:{' '}
                      <strong>
                        {VOTING_METHOD_META[latestChange.fromMethod].shortLabel}
                      </strong>{' '}
                      →{' '}
                      <strong>
                        {VOTING_METHOD_META[latestChange.toMethod].shortLabel}
                      </strong>
                      {latestChange.changedAtMs > 0
                        ? ` (${formatTimestampLabel(latestChange.changedAtMs)})`
                        : ''}
                      {inferredCount > 0
                        ? ` · Đang bảo toàn ${inferredCount} phiếu cũ (tự hiểu 1 lựa chọn cũ là ưu tiên, tách biệt với phiếu mới).`
                        : ' · Toàn bộ phiếu cũ vẫn được bảo toàn trong thống kê.'}
                    </div>
                  );
                })()}
              </div>
            )}

            <LiveConnectionNotice
              connectionState={liveVoting.connectionState}
              lastSyncedAtMs={liveVoting.lastSyncedAtMs}
              error={liveVoting.error}
              truncationWarnings={liveVoting.truncationWarnings}
              refreshing={liveVoting.refreshing}
              nowMs={nowMs}
              onRefresh={handleManualRefresh}
              onRetry={liveVoting.retryConnection}
              snapshotLabel="Vòng đã đóng / không mở — đọc theo yêu cầu (không mở listener liên tục)"
            />
          </Card>

          {/* Rounds fetch error state */}
          {roundsError && (
            <div
              role="alert"
              className="bg-[#FDF2F1] border border-[#F0C6C2] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3 text-sm text-[#A63429]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">
                    Không thể tải danh sách vòng bình chọn
                  </div>
                  <p className="text-xs mt-0.5 leading-relaxed">
                    {roundsError}
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleManualRefresh}
                className="shrink-0"
              >
                Thử lại
              </Button>
            </div>
          )}

          {/* Main Analytics Body */}
          {loadingRounds ? (
            <LoadingSpinner label="Đang tải danh sách vòng bình chọn..." />
          ) : rounds.length === 0 ? (
            <EmptyState
              icon={<Layers className="w-5 h-5" />}
              title="Dự án này chưa có vòng bình chọn nào"
              description="Vào mục Dự án để tạo vòng bình chọn và thêm phương án logo."
            />
          ) : liveVoting.loadingInitial && !analytics ? (
            <div className="space-y-6">
              <LoadingSpinner label="Đang tải phiếu bình chọn và tính toán thống kê..." />
              <TableSkeleton rows={4} />
            </div>
          ) : analytics && selectedProject && selectedRound && user ? (
            <div className="space-y-10">
              {/* Official Approval Summary Banner (if recorded) */}
              <ApprovalDecisionBanner
                approval={selectedRound.approval}
                approvedOptionCoverUrl={approvedOptionCoverUrl}
              />

              {/* 6-KPI Summary Grid */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-base font-semibold text-[#232924]">
                    Tổng quan tham gia
                  </h2>
                  <span className="text-xs text-[#5F665D] tabular-nums">
                    Danh sách hiện tại: {analytics.summary.activeMembersTotal}{' '}
                    thành viên đang hiển thị · Mọi thành viên có trọng số ngang
                    nhau
                  </span>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 bg-[#FFFFFF] border border-[#E2DDD0] rounded-xl overflow-hidden">
                  {[
                    {
                      label: 'Người tham gia',
                      value: analytics.summary.participatedCount,
                      subtext: 'Đã gửi phiếu hoặc góp ý',
                      accent: true,
                    },
                    {
                      label: 'Đã chọn logo',
                      value: analytics.summary.votedCount,
                      subtext: 'Chọn hoặc xếp hạng logo',
                      accent: false,
                    },
                    {
                      label: 'Chỉ góp ý',
                      value: analytics.summary.commentOnlyCount,
                      subtext: 'Không tính vào mẫu số tỷ lệ',
                      accent: false,
                    },
                    {
                      label: 'Chưa có PA phù hợp',
                      value: analytics.summary.noneSuitableCount,
                      subtext: 'Tính trong mẫu số tỷ lệ',
                      accent: false,
                    },
                    {
                      label: 'Chưa tham gia',
                      value: analytics.summary.notParticipatedCount,
                      subtext: 'Thành viên chưa gửi phản hồi',
                      accent: false,
                    },
                    {
                      label: 'Tổng số góp ý',
                      value: analytics.summary.totalCommentsCount,
                      subtext: `${analytics.summary.logoCommentsCount} theo logo · ${analytics.summary.generalCommentsCount} chung`,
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
                      <div className="text-xs text-[#5F665D]">
                        {metric.label}
                      </div>
                      <div
                        className={[
                          'mt-2 text-2xl sm:text-3xl font-semibold tabular-nums',
                          metric.accent ? 'text-[#2E6B55]' : 'text-[#232924]',
                        ].join(' ')}
                      >
                        {metric.value}
                      </div>
                      <div className="mt-1 text-[11px] text-[#5F665D] leading-snug">
                        {metric.subtext}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Horizontal Bar Chart with Logo Thumbnails + Admin Voter Inspection */}
              <ResultsBarChart
                analytics={analytics}
                onSelectOptionPreview={handleOpenPreview}
                allowVoterInspection
                sessionOptionActivity={currentOptionSessionActivity}
                nowMs={nowMs}
              />

              {/* Voting Matrix: Members x Logo Options */}
              <VotingMatrixTable
                analytics={analytics}
                onSelectOptionPreview={handleOpenPreview}
                nowMs={nowMs}
              />

              {/* Feedback Directory: By Logo, By Member, General */}
              <FeedbackDirectory analytics={analytics} />

              {/* Stage 08: Publish Results, Record Design Approval, Export CSV & JSON */}
              <AdminPublishApprovalExportPanel
                project={selectedProject}
                round={selectedRound}
                analytics={analytics}
                adminUid={user.uid}
                onRoundMutated={handleRoundMutated}
              />
            </div>
          ) : null}
        </>
      )}

      {/* Shared Immersive Art Viewer when Admin clicks a logo thumbnail in the results chart */}
      <FullScreenImageViewer
        option={previewOption}
        options={viewerOptions}
        initialImageIndex={previewImageIdx}
        exhibitionMode
        onClose={() => setPreviewOption(null)}
      />
    </div>
  );
}
