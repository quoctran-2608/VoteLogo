import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  FolderKanban,
  Info,
  Search,
  Star,
  Users,
  X,
} from 'lucide-react';
import {
  formatConciseRoundLabel,
  LiveActivityFeedItemCard,
} from '../../components/admin/LiveActivityFeedItemCard';
import { LiveConnectionNotice } from '../../components/admin/LiveConnectionNotice';
import { FullScreenImageViewer } from '../../components/member/FullScreenImageViewer';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { LoadingSpinner } from '../../components/ui/LoadingState';
import { Modal } from '../../components/ui/Modal';
import { SpecimenImage } from '../../components/ui/SpecimenImage';
import {
  useAdminLiveVoting,
  type LiveRoundTarget,
} from '../../hooks/useAdminLiveVoting';
import { getCloudinaryThumbnailUrl } from '../../services/cloudinaryService';
import { fetchProjectRoundsForAdmin } from '../../services/firestoreService';
import type {
  AppRoute,
  LogoOptionRecord,
  MemberRecord,
  ProjectRecord,
  VotingRoundRecord,
} from '../../types';
import {
  buildLiveActivityFeedItems,
  computeLiveDashboardKpis,
  filterLiveActivityFeed,
  formatExactTimeVi,
  LIVE_FEED_HONESTY_NOTICE,
  SUBMITTED_AT_RELIABILITY_NOTICE,
  type LiveActivityFeedItem,
} from '../../utils/liveVotingFeed';
import { formatPercentVi } from '../../utils/resultsAnalytics';
import {
  PARTICIPATION_STATUS_LABELS,
  ROUND_STATUS_LABELS,
  VOTING_METHOD_META,
} from '../../utils/validation';

interface AdminOverviewPageProps {
  projects: ProjectRecord[];
  members: MemberRecord[];
  loading: boolean;
  onNavigate: (route: AppRoute) => void;
}

const STATUS_LABELS: Record<ProjectRecord['status'], string> = {
  open: 'Đang bình chọn',
  draft: 'Bản nháp',
  closed: 'Đã đóng',
  archived: 'Đã ẩn',
};

const FEED_PAGE_SIZE = 20;

interface ViewerPreviewState {
  option: LogoOptionRecord;
  options: LogoOptionRecord[];
  initialImageIndex: number;
}

export function AdminOverviewPage({
  projects,
  members,
  loading,
  onNavigate,
}: AdminOverviewPageProps) {
  const activeMembers = useMemo(
    () => members.filter((m) => m.active),
    [members]
  );
  const hiddenMembersCount = members.length - activeMembers.length;

  const projectsWithOpenRound = useMemo(
    () =>
      projects.filter(
        (p) => p.status !== 'archived' && Boolean(p.openRoundId)
      ),
    [projects]
  );
  const nonArchivedProjects = useMemo(
    () => projects.filter((p) => p.status !== 'archived'),
    [projects]
  );

  // Scope selection: 'all_open' OR a specific projectId (+ optional roundId)
  const [scopeProjectId, setScopeProjectId] = useState<string>('all_open');
  const [scopeRoundId, setScopeRoundId] = useState<string>('');
  const [projectRounds, setProjectRounds] = useState<VotingRoundRecord[]>([]);
  const [roundsLoading, setRoundsLoading] = useState(false);
  const [roundsError, setRoundsError] = useState<string | null>(null);
  const roundsEpochRef = useRef(0);

  // Collapsible technical notes drawer (transparent without cluttering main canvas)
  const [showDataNotes, setShowDataNotes] = useState(false);

  // Activity feed search & filters
  const [searchQuery, setSearchQuery] = useState('');
  const [feedProjectFilter, setFeedProjectFilter] = useState<string>('all');
  const [feedOptionFilter, setFeedOptionFilter] = useState<string>('all');
  const [feedStatusFilter, setFeedStatusFilter] = useState<
    'all' | 'voted' | 'comment_only' | 'none_suitable'
  >('all');
  const [visibleFeedCount, setVisibleFeedCount] = useState(FEED_PAGE_SIZE);
  const [selectedBallotDetail, setSelectedBallotDetail] =
    useState<LiveActivityFeedItem | null>(null);

  // FullScreenImageViewer state (reuses already-loaded LogoOptionRecords, 0 extra reads)
  const [viewerState, setViewerState] = useState<ViewerPreviewState | null>(
    null
  );

  // Gentle 30-second clock tick so "Vừa xong" / "X phút trước" updates naturally
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Load rounds when a specific project is selected
  useEffect(() => {
    roundsEpochRef.current += 1;
    const epoch = roundsEpochRef.current;

    if (scopeProjectId === 'all_open') {
      setProjectRounds([]);
      setScopeRoundId('');
      setRoundsLoading(false);
      setRoundsError(null);
      return;
    }

    const project = projects.find((p) => p.projectId === scopeProjectId);
    if (!project) {
      setScopeProjectId('all_open');
      return;
    }

    setRoundsLoading(true);
    setRoundsError(null);
    setProjectRounds([]);
    setScopeRoundId('');

    fetchProjectRoundsForAdmin(project.projectId)
      .then((list) => {
        if (roundsEpochRef.current !== epoch) return;
        setProjectRounds(list);
        setRoundsLoading(false);

        const defaultRound =
          list.find((r) => r.status === 'open') ??
          list.find((r) => r.roundId === project.openRoundId) ??
          list.find((r) => r.status === 'closed') ??
          list[0];
        setScopeRoundId(defaultRound?.roundId ?? '');
      })
      .catch((err) => {
        if (roundsEpochRef.current !== epoch) return;
        setRoundsError(
          err instanceof Error
            ? err.message
            : 'Không thể tải danh sách vòng bình chọn của dự án.'
        );
        setRoundsLoading(false);
      });
  }, [scopeProjectId, projects]);

  // Reset sub-filters when scope changes
  useEffect(() => {
    setFeedProjectFilter('all');
    setFeedOptionFilter('all');
    setVisibleFeedCount(FEED_PAGE_SIZE);
  }, [scopeProjectId, scopeRoundId]);

  // Build targets for shared live hook (only open rounds use live onSnapshot)
  const liveTargets = useMemo<LiveRoundTarget[]>(() => {
    if (scopeProjectId === 'all_open') {
      return projectsWithOpenRound.map((project) => ({
        project,
        roundId: project.openRoundId,
        mode: 'live' as const,
      }));
    }

    const selectedProject = projects.find(
      (p) => p.projectId === scopeProjectId
    );
    if (!selectedProject || !scopeRoundId) return [];

    const selectedRound = projectRounds.find(
      (r) => r.roundId === scopeRoundId
    );
    const isLive = selectedRound
      ? selectedRound.status === 'open'
      : selectedProject.openRoundId === scopeRoundId;

    return [
      {
        project: selectedProject,
        roundId: scopeRoundId,
        mode: isLive ? 'live' : 'snapshot',
      },
    ];
  }, [
    scopeProjectId,
    scopeRoundId,
    projectsWithOpenRound,
    projects,
    projectRounds,
  ]);

  const liveVoting = useAdminLiveVoting({
    targets: liveTargets,
    members,
    enabled: !loading && liveTargets.length > 0,
  });

  // KPI metrics strictly derived from computeRoundAnalytics()
  const kpis = useMemo(
    () =>
      computeLiveDashboardKpis({
        sources: liveVoting.sources,
        members,
        nowMs,
      }),
    [liveVoting.sources, members, nowMs]
  );

  // Unified recent voting activity feed
  const allFeedItems = useMemo(
    () => buildLiveActivityFeedItems(liveVoting.sources),
    [liveVoting.sources]
  );

  // Open existing FullScreenImageViewer directly from already-loaded options (zero extra reads)
  const handleOpenOptionViewer = useCallback(
    (projectId: string, roundId: string, optionId: string) => {
      const source = liveVoting.sources.find(
        (src) =>
          src.project.projectId === projectId &&
          src.analytics.round.roundId === roundId
      );
      if (!source) return;

      const roundOptions = source.analytics.optionsByFixedOrder
        .map((entry) => entry.option)
        .filter((opt) => opt.images.length > 0 || Boolean(opt.coverImageUrl));

      const target = roundOptions.find((opt) => opt.optionId === optionId);
      if (!target) return;

      // Ensure legacy options with only coverImageUrl still open cleanly in FullScreenImageViewer
      const normalizeForViewer = (opt: LogoOptionRecord): LogoOptionRecord => {
        if (opt.images.length > 0) return opt;
        if (!opt.coverImageUrl) return opt;
        return {
          ...opt,
          images: [
            {
              id: `${opt.optionId}-cover`,
              secureUrl: opt.coverImageUrl,
              publicId: opt.coverPublicId || '',
              version: 0,
              width: 0,
              height: 0,
              bytes: 0,
              format: 'webp',
              caption: '',
              isCover: true,
              sortOrder: 0,
            },
          ],
        };
      };

      const normalizedList = roundOptions.map(normalizeForViewer);
      const normalizedTarget =
        normalizedList.find((opt) => opt.optionId === optionId) ??
        normalizeForViewer(target);
      if (normalizedTarget.images.length === 0) return;

      const coverIdx = Math.max(
        0,
        normalizedTarget.images.findIndex((img) => img.isCover)
      );

      setViewerState({
        option: normalizedTarget,
        options: normalizedList,
        initialImageIndex: coverIdx,
      });
    },
    [liveVoting.sources]
  );

  // Available options for the option filter dropdown (from active scope)
  const filterableOptions = useMemo(() => {
    const list: Array<{
      optionId: string;
      label: string;
      projectId: string;
      roundId: string;
    }> = [];
    const seen = new Set<string>();
    for (const src of liveVoting.sources) {
      if (
        feedProjectFilter !== 'all' &&
        src.project.projectId !== feedProjectFilter
      ) {
        continue;
      }
      for (const { option } of src.analytics.optionsByFixedOrder) {
        if (seen.has(option.optionId)) continue;
        seen.add(option.optionId);
        const prefix =
          liveVoting.sources.length > 1 ? `${src.project.name} · ` : '';
        list.push({
          optionId: option.optionId,
          label: `${prefix}PA ${option.code}${option.conceptName ? ` — ${option.conceptName}` : ''}`,
          projectId: src.project.projectId,
          roundId: src.analytics.round.roundId,
        });
      }
    }
    return list;
  }, [liveVoting.sources, feedProjectFilter]);

  const filteredFeedItems = useMemo(
    () =>
      filterLiveActivityFeed(allFeedItems, {
        searchQuery,
        projectId: feedProjectFilter,
        roundId: 'all',
        optionId: feedOptionFilter,
        status: feedStatusFilter,
      }),
    [
      allFeedItems,
      searchQuery,
      feedProjectFilter,
      feedOptionFilter,
      feedStatusFilter,
    ]
  );

  const visibleFeedItems = useMemo(
    () => filteredFeedItems.slice(0, visibleFeedCount),
    [filteredFeedItems, visibleFeedCount]
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    feedProjectFilter !== 'all' ||
    feedOptionFilter !== 'all' ||
    feedStatusFilter !== 'all';

  if (loading) {
    return <LoadingSpinner label="Đang tải tổng quan quản trị..." />;
  }

  return (
    <div className="space-y-6 sm:space-y-7 min-w-0">
      {/* ====================================================================
       * A. HEADER TỔNG QUAN (Gọn, rõ trạng thái live, chọn phạm vi theo dõi)
       * ================================================================== */}
      <section className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <h1 className="text-xl sm:text-2xl font-semibold text-[#232924]">
              Tổng quan bình chọn
            </h1>
            <LiveConnectionNotice
              connectionState={liveVoting.connectionState}
              lastSyncedAtMs={liveVoting.lastSyncedAtMs}
              error={roundsError ?? liveVoting.error}
              truncationWarnings={liveVoting.truncationWarnings}
              refreshing={liveVoting.refreshing}
              nowMs={nowMs}
              onRefresh={liveVoting.refreshNow}
              onRetry={liveVoting.retryConnection}
              compact
              extraAction={
                <button
                  type="button"
                  onClick={() => setShowDataNotes((v) => !v)}
                  aria-expanded={showDataNotes}
                  aria-label="Xem lưu ý về cách thống kê số liệu"
                  className={`inline-flex items-center gap-1 min-h-[34px] px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    showDataNotes
                      ? 'bg-[#EAF3EE] text-[#2E6B55]'
                      : 'text-[#6E756B] hover:text-[#232924] hover:bg-[#EFECE3]'
                  }`}
                >
                  <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Lưu ý số liệu</span>
                </button>
              }
            />
          </div>

          {/* Scope selector */}
          <div className="grid grid-cols-1 sm:flex sm:flex-wrap lg:flex-nowrap items-end gap-2.5 w-full lg:w-auto shrink-0">
            <div className="min-w-0 sm:w-[250px]">
              <label
                htmlFor="live-scope-project"
                className="block text-xs font-medium text-[#5F665D] mb-1"
              >
                Phạm vi theo dõi
              </label>
              <select
                id="live-scope-project"
                value={scopeProjectId}
                onChange={(e) => setScopeProjectId(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#DDD8CB] bg-white text-sm text-[#232924] focus:outline-none focus:border-[#2E6B55]"
              >
                <option value="all_open">
                  Tất cả dự án đang mở ({projectsWithOpenRound.length})
                </option>
                {nonArchivedProjects.map((project) => (
                  <option key={project.projectId} value={project.projectId}>
                    {project.name}
                    {project.openRoundId ? ' (đang mở)' : ''}
                  </option>
                ))}
              </select>
            </div>

            {scopeProjectId !== 'all_open' && (
              <div className="min-w-0 sm:w-[220px]">
                <label
                  htmlFor="live-scope-round"
                  className="block text-xs font-medium text-[#5F665D] mb-1"
                >
                  Vòng bình chọn
                </label>
                <select
                  id="live-scope-round"
                  value={scopeRoundId}
                  onChange={(e) => setScopeRoundId(e.target.value)}
                  disabled={roundsLoading || projectRounds.length === 0}
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#DDD8CB] bg-white text-sm text-[#232924] focus:outline-none focus:border-[#2E6B55] disabled:bg-[#F7F5EE] disabled:text-[#7A8177]"
                >
                  {roundsLoading ? (
                    <option value="">Đang tải vòng...</option>
                  ) : projectRounds.length === 0 ? (
                    <option value="">Chưa có vòng bình chọn</option>
                  ) : (
                    projectRounds.map((round) => (
                      <option key={round.roundId} value={round.roundId}>
                        {formatConciseRoundLabel(round.roundNumber, round.name)}{' '}
                        ({ROUND_STATUS_LABELS[round.status]})
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Collapsible transparent explanation (replaces verbose always-visible footnotes) */}
        {showDataNotes && (
          <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F2] px-4 py-3 text-xs text-[#5F665D] space-y-1.5 leading-relaxed">
            <p>
              <strong className="text-[#232924]">Hoạt động mới nhất:</strong>{' '}
              {LIVE_FEED_HONESTY_NOTICE}
            </p>
            <p>
              <strong className="text-[#232924]">Dấu thời gian phiếu:</strong>{' '}
              {SUBMITTED_AT_RELIABILITY_NOTICE}
            </p>
            {kpis.isMultiRoundAggregated && (
              <p>
                <strong className="text-[#232924]">
                  Chế độ nhiều vòng mở:
                </strong>{' '}
                Số liệu thành viên (đã tham gia, chưa tham gia, tỷ lệ) đếm theo{' '}
                <strong>thành viên duy nhất</strong> tham gia ít nhất một vòng;
                số liệu phiếu hôm nay và tổng phiếu tính theo{' '}
                <strong>từng phiếu của từng vòng</strong>.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Empty / Loading states for main live dashboard */}
      {liveTargets.length === 0 && !roundsLoading ? (
        <Card padding="lg" className="text-center space-y-2">
          <p className="text-sm font-semibold text-[#232924]">
            {scopeProjectId === 'all_open'
              ? 'Hiện chưa có dự án nào đang mở vòng bình chọn.'
              : 'Dự án này hiện chưa có vòng bình chọn nào.'}
          </p>
          <p className="text-xs text-[#6E756B]">
            Chọn một dự án cụ thể ở bộ lọc phía trên để xem vòng đã đóng, hoặc
            mở vòng mới trong mục Dự án.
          </p>
        </Card>
      ) : liveVoting.loadingInitial && liveVoting.sources.length === 0 ? (
        <Card padding="lg">
          <LoadingSpinner label="Đang tải diễn biến bình chọn..." />
        </Card>
      ) : (
        <>
          {/* ================================================================
           * B. KPI CHÍNH + CHỈ SỐ PHỤ GỌN NHẸ
           * ============================================================== */}
          <section aria-label="Chỉ số tổng quan" className="space-y-3">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {/* KPI 1: Participated / Eligible */}
              <Card padding="md" className="flex flex-col justify-between">
                <p className="text-xs font-medium text-[#5F665D]">
                  Đã tham gia
                </p>
                <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-2xl sm:text-[26px] font-semibold text-[#2E6B55] leading-none">
                    {kpis.participatedCount}
                  </span>
                  <span className="text-sm font-medium text-[#7A8177]">
                    / {kpis.eligibleActiveMembers}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-[#6E756B]">
                  {kpis.isMultiRoundAggregated
                    ? 'Thành viên duy nhất'
                    : 'Thành viên đủ điều kiện'}
                </p>
              </Card>

              {/* KPI 2: Participation Rate */}
              <Card padding="md" className="flex flex-col justify-between">
                <p className="text-xs font-medium text-[#5F665D]">
                  Tỷ lệ tham gia
                </p>
                <p className="mt-2 text-2xl sm:text-[26px] font-semibold text-[#232924] leading-none tabular-nums">
                  {formatPercentVi(kpis.participationRatePercent)}
                </p>
                <div className="mt-2 space-y-1">
                  <div
                    className="h-1.5 w-full rounded-full bg-[#ECE7DA] overflow-hidden"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full rounded-full bg-[#2E6B55] transition-all duration-500"
                      style={{
                        width: `${Math.min(100, Math.max(0, kpis.participationRatePercent))}%`,
                      }}
                    />
                  </div>
                </div>
              </Card>

              {/* KPI 3: Not Participated */}
              <Card padding="md" className="flex flex-col justify-between">
                <p className="text-xs font-medium text-[#5F665D]">
                  Chưa tham gia
                </p>
                <p className="mt-2 text-2xl sm:text-[26px] font-semibold text-[#232924] leading-none tabular-nums">
                  {kpis.notParticipatedCount}
                </p>
                <p className="mt-1.5 text-[11px] text-[#6E756B]">
                  Trên {kpis.eligibleActiveMembers} thành viên hiển thị
                </p>
              </Card>

              {/* KPI 4: Updated Today Ballots */}
              <Card padding="md" className="flex flex-col justify-between">
                <p className="text-xs font-medium text-[#7D5212]">
                  Phiếu cập nhật hôm nay
                </p>
                <p className="mt-2 text-2xl sm:text-[26px] font-semibold text-[#7D5212] leading-none tabular-nums">
                  {kpis.updatedTodayBallotCount}
                </p>
                <p className="mt-1.5 text-[11px] text-[#6E756B] tabular-nums">
                  {kpis.isMultiRoundAggregated
                    ? `Trong ${kpis.totalBallotsCount} phiếu (${kpis.openRoundCount} vòng)`
                    : 'Theo lần lưu gần nhất'}
                </p>
              </Card>
            </div>

            {/* Compact secondary metrics strip (clean unboxed text, wraps without orphan dots) */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-[#5F665D] tabular-nums">
              <span className="whitespace-nowrap">
                Đã chọn logo:{' '}
                <strong className="font-semibold text-[#232924]">
                  {kpis.votedCount}
                </strong>
              </span>
              <span className="whitespace-nowrap">
                Chỉ góp ý:{' '}
                <strong className="font-semibold text-[#232924]">
                  {kpis.commentOnlyCount}
                </strong>
              </span>
              <span className="whitespace-nowrap">
                Chưa có PA phù hợp:{' '}
                <strong className="font-semibold text-[#232924]">
                  {kpis.noneSuitableCount}
                </strong>
              </span>
              {kpis.isMultiRoundAggregated && (
                <span className="whitespace-nowrap">
                  Tổng phiếu các vòng mở:{' '}
                  <strong className="font-semibold text-[#232924]">
                    {kpis.totalBallotsCount} phiếu
                  </strong>
                </span>
              )}
            </div>
          </section>

          {/* ================================================================
           * C. TIẾN ĐỘ TỪNG DỰ ÁN / VÒNG ĐANG THEO DÕI
           * ============================================================== */}
          {kpis.perRoundSummaries.length > 0 && (
            <section aria-label="Tiến độ từng dự án" className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-[#232924]">
                  Tiến độ từng dự án
                </h2>
                {scopeProjectId !== 'all_open' &&
                  projectsWithOpenRound.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setScopeProjectId('all_open')}
                      className="text-xs font-medium text-[#2E6B55] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Xem tất cả vòng mở
                    </button>
                  )}
              </div>

              <div
                className={
                  kpis.perRoundSummaries.length > 1
                    ? 'grid grid-cols-1 md:grid-cols-2 gap-3'
                    : 'grid grid-cols-1 gap-3'
                }
              >
                {kpis.perRoundSummaries.map((r) => {
                  const conciseRound = formatConciseRoundLabel(
                    r.roundNumber,
                    r.roundName
                  );
                  const isFocused =
                    scopeProjectId === r.projectId &&
                    scopeRoundId === r.roundId;

                  return (
                    <Card
                      key={`${r.projectId}__${r.roundId}`}
                      padding="md"
                      className="space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-semibold text-[#232924] truncate">
                            {r.projectName}
                          </p>
                          <p className="text-xs text-[#5F665D] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span>{conciseRound}</span>
                            <span
                              aria-hidden="true"
                              className="text-[#C8C0AE]"
                            >
                              ·
                            </span>
                            <span className="text-[#6E756B]">
                              {VOTING_METHOD_META[r.votingMethod].shortLabel}
                            </span>
                          </p>
                        </div>

                        {!isFocused && (
                          <button
                            type="button"
                            onClick={() => {
                              setScopeProjectId(r.projectId);
                              setScopeRoundId(r.roundId);
                            }}
                            className="text-xs font-semibold text-[#2E6B55] hover:text-[#225341] hover:underline whitespace-nowrap shrink-0 min-h-[28px] cursor-pointer"
                          >
                            Xem riêng vòng
                          </button>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                          <span className="text-[#4E554D]">
                            <strong className="font-semibold text-[#2E6B55]">
                              {r.participatedCount}
                            </strong>
                            /{r.eligibleActiveMembers} người tham gia
                            <span className="text-[#6E756B]">
                              {' '}
                              ({formatPercentVi(r.participationRatePercent)})
                            </span>
                          </span>
                          <span className="text-[#6E756B] whitespace-nowrap">
                            Hôm nay: {r.updatedTodayBallotCount}
                          </span>
                        </div>
                        <div
                          className="h-1.5 w-full rounded-full bg-[#ECE7DA] overflow-hidden"
                          aria-hidden="true"
                        >
                          <div
                            className="h-full rounded-full bg-[#2E6B55] transition-all duration-500"
                            style={{
                              width: `${Math.min(100, Math.max(0, r.participationRatePercent))}%`,
                            }}
                          />
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </section>
          )}

          {/* ================================================================
           * D. HOẠT ĐỘNG MỚI NHẤT (Không gian ưu tiên chính)
           * ============================================================== */}
          <Card padding="none" className="overflow-hidden">
            {/* Feed Header + Search/Filters */}
            <div className="p-4 sm:p-5 border-b border-[#EAE6D9] space-y-3.5 bg-[#FFFDF9]">
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1.5">
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-semibold text-[#232924]">
                    Hoạt động bình chọn mới nhất
                  </h2>
                  <p className="text-xs text-[#6E756B] mt-0.5">
                    Trạng thái phiếu cập nhật gần nhất theo từng thành viên
                  </p>
                </div>

                <div className="text-xs text-[#6E756B] tabular-nums shrink-0 whitespace-nowrap">
                  {visibleFeedItems.length}/{filteredFeedItems.length} phiếu
                  {liveVoting.sessionNewOrUpdatedCount > 0 && (
                    <span className="ml-1.5 text-[#2E6B55] font-medium">
                      · {liveVoting.sessionNewOrUpdatedCount} mới trong phiên
                    </span>
                  )}
                </div>
              </div>

              {/* Search & Filter Bar — responsive without squeezing */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                <div className="relative sm:col-span-2 lg:col-span-5 min-w-0">
                  <Search
                    className="w-4 h-4 text-[#7A8177] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setVisibleFeedCount(FEED_PAGE_SIZE);
                    }}
                    placeholder="Tìm tên thành viên hoặc mã PA..."
                    aria-label="Tìm tên thành viên hoặc mã phương án"
                    className="w-full min-h-[40px] pl-9 pr-8 py-2 rounded-lg border border-[#DDD8CB] bg-white text-sm text-[#232924] placeholder:text-[#8E948B] focus:outline-none focus:border-[#2E6B55]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Xóa tìm kiếm"
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded text-[#7A8177] hover:text-[#232924] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {liveVoting.sources.length > 1 && (
                  <div className="lg:col-span-3 min-w-0">
                    <select
                      aria-label="Lọc theo dự án"
                      value={feedProjectFilter}
                      onChange={(e) => {
                        setFeedProjectFilter(e.target.value);
                        setFeedOptionFilter('all');
                        setVisibleFeedCount(FEED_PAGE_SIZE);
                      }}
                      className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#DDD8CB] bg-white text-sm text-[#232924] focus:outline-none focus:border-[#2E6B55]"
                    >
                      <option value="all">Tất cả dự án</option>
                      {liveVoting.sources.map((src) => (
                        <option
                          key={src.project.projectId}
                          value={src.project.projectId}
                        >
                          {src.project.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div
                  className={
                    liveVoting.sources.length > 1
                      ? 'lg:col-span-2 min-w-0'
                      : 'lg:col-span-4 min-w-0'
                  }
                >
                  <select
                    aria-label="Lọc theo phương án"
                    value={feedOptionFilter}
                    onChange={(e) => {
                      setFeedOptionFilter(e.target.value);
                      setVisibleFeedCount(FEED_PAGE_SIZE);
                    }}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#DDD8CB] bg-white text-sm text-[#232924] focus:outline-none focus:border-[#2E6B55]"
                  >
                    <option value="all">Mọi phương án</option>
                    {filterableOptions.map((opt) => (
                      <option key={opt.optionId} value={opt.optionId}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div
                  className={
                    liveVoting.sources.length > 1
                      ? 'lg:col-span-2 min-w-0'
                      : 'lg:col-span-3 min-w-0'
                  }
                >
                  <select
                    aria-label="Lọc theo trạng thái"
                    value={feedStatusFilter}
                    onChange={(e) => {
                      setFeedStatusFilter(
                        e.target.value as
                          | 'all'
                          | 'voted'
                          | 'comment_only'
                          | 'none_suitable'
                      );
                      setVisibleFeedCount(FEED_PAGE_SIZE);
                    }}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#DDD8CB] bg-white text-sm text-[#232924] focus:outline-none focus:border-[#2E6B55]"
                  >
                    <option value="all">Mọi trạng thái</option>
                    <option value="voted">Đã chọn logo</option>
                    <option value="comment_only">Chỉ góp ý</option>
                    <option value="none_suitable">Chưa có PA phù hợp</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Feed Rows */}
            {visibleFeedItems.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-2 bg-white">
                <p className="text-sm font-medium text-[#232924]">
                  {allFeedItems.length === 0
                    ? 'Chưa có thành viên nào gửi phiếu trong phạm vi đang chọn.'
                    : 'Không tìm thấy phiếu phù hợp với bộ lọc hiện tại.'}
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setFeedProjectFilter('all');
                      setFeedOptionFilter('all');
                      setFeedStatusFilter('all');
                    }}
                    className="text-xs font-semibold text-[#2E6B55] hover:underline cursor-pointer"
                  >
                    Xóa toàn bộ bộ lọc
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#EAE6D9]">
                {visibleFeedItems.map((item, idx) => (
                  <LiveActivityFeedItemCard
                    key={item.key}
                    item={item}
                    isHighlighted={liveVoting.highlightedBallotKeys.has(
                      item.key
                    )}
                    nowMs={nowMs}
                    priorityThumbs={idx < 4}
                    onInspect={setSelectedBallotDetail}
                    onOpenOptionViewer={handleOpenOptionViewer}
                  />
                ))}
              </div>
            )}

            {filteredFeedItems.length > visibleFeedCount && (
              <div className="p-4 border-t border-[#EAE6D9] bg-[#FAF8F2] text-center">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setVisibleFeedCount((c) => c + FEED_PAGE_SIZE)
                  }
                >
                  Xem thêm ({filteredFeedItems.length - visibleFeedCount} phiếu
                  còn lại)
                </Button>
              </div>
            )}
          </Card>
        </>
      )}

      {/* ====================================================================
       * E. TỔNG QUAN HỆ THỐNG — DỰ ÁN & THÀNH VIÊN (Preserved)
       * ================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">
        <Card padding="md" className="lg:col-span-2 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <FolderKanban
                className="w-4 h-4 text-[#2E6B55] shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-base font-semibold text-[#232924] truncate">
                Danh sách dự án ({projects.length})
              </h2>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  onNavigate({ area: 'admin', page: 'results-feedback' })
                }
                className="whitespace-nowrap"
              >
                Kết quả chi tiết
              </Button>
              <Button
                variant="secondary"
                size="sm"
                rightIcon={<ArrowRight className="w-3.5 h-3.5 shrink-0" />}
                onClick={() => onNavigate({ area: 'admin', page: 'projects' })}
                className="whitespace-nowrap"
              >
                Quản lý
              </Button>
            </div>
          </div>

          {projects.length === 0 ? (
            <EmptyState
              title="Chưa có dự án nào"
              description="Tạo dự án đầu tiên trong mục Dự án."
            />
          ) : (
            <div className="divide-y divide-[#EAE6D9]">
              {projects.map((project) => (
                <div
                  key={project.projectId}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#232924] truncate">
                      {project.name}
                    </p>
                    <p className="text-xs text-[#6E756B] mt-0.5 truncate">
                      {STATUS_LABELS[project.status]}
                      {project.openRoundName
                        ? ` · Đang mở: ${project.openRoundName}`
                        : ` · ${project.roundLabel}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {project.openRoundId && (
                      <button
                        type="button"
                        onClick={() => {
                          setScopeProjectId(project.projectId);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="text-xs font-medium text-[#2E6B55] hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Theo dõi vòng mở
                      </button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        onNavigate({ area: 'admin', page: 'projects' })
                      }
                      className="whitespace-nowrap"
                    >
                      Mở
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card padding="md" className="space-y-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Users
                className="w-4 h-4 text-[#2E6B55] shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-base font-semibold text-[#232924] truncate">
                Thành viên
              </h2>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onNavigate({ area: 'admin', page: 'members' })}
              className="whitespace-nowrap shrink-0"
            >
              Quản lý
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg border border-[#EAE6D9] bg-[#FAF8F2] p-3">
              <p className="text-xs text-[#6E756B]">Đang hiển thị</p>
              <p className="mt-1 text-xl font-semibold text-[#232924] tabular-nums">
                {activeMembers.length}
              </p>
            </div>
            <div className="rounded-lg border border-[#EAE6D9] bg-white p-3">
              <p className="text-xs text-[#6E756B]">Đang ẩn</p>
              <p className="mt-1 text-xl font-semibold text-[#5F665D] tabular-nums">
                {hiddenMembersCount}
              </p>
            </div>
          </div>

          <div className="divide-y divide-[#EAE6D9] max-h-60 overflow-y-auto pr-1">
            {activeMembers.slice(0, 12).map((member) => (
              <div
                key={member.memberId}
                className="py-2 flex items-center justify-between gap-2 text-xs"
              >
                <span className="font-medium text-[#232924] truncate">
                  {member.displayName}
                </span>
                <span className="text-[#7A8177] tabular-nums shrink-0">
                  #{member.sortOrder}
                </span>
              </div>
            ))}
            {activeMembers.length > 12 && (
              <p className="pt-2 text-xs text-[#6E756B]">
                Và {activeMembers.length - 12} thành viên khác...
              </p>
            )}
          </div>
        </Card>
      </div>

      {/* ====================================================================
       * BALLOT DETAIL MODAL (Square clickable thumbnails + private comments)
       * ================================================================== */}
      <Modal
        isOpen={selectedBallotDetail !== null}
        onClose={() => setSelectedBallotDetail(null)}
        title={
          selectedBallotDetail
            ? `Chi tiết phiếu — ${selectedBallotDetail.displayName}`
            : ''
        }
        subtitle={
          selectedBallotDetail
            ? `${selectedBallotDetail.projectName} · ${formatConciseRoundLabel(
                selectedBallotDetail.roundNumber,
                selectedBallotDetail.roundName
              )}`
            : undefined
        }
        size="lg"
      >
        {selectedBallotDetail && (
          <div className="space-y-5 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-[#EAE6D9] bg-[#FAF8F2] p-3.5 text-xs">
              <div>
                <p className="text-[#6E756B]">Trạng thái tham gia</p>
                <p className="mt-0.5 font-semibold text-[#232924]">
                  {
                    PARTICIPATION_STATUS_LABELS[
                      selectedBallotDetail.participationState
                    ]
                  }
                </p>
              </div>
              <div>
                <p className="text-[#6E756B]">Thời điểm cập nhật gần nhất</p>
                <p className="mt-0.5 font-semibold text-[#232924] tabular-nums">
                  {formatExactTimeVi(selectedBallotDetail.updatedAtMs)}
                </p>
              </div>
              <div>
                <p className="text-[#6E756B]">Phương thức vòng</p>
                <p className="mt-0.5 font-medium text-[#232924]">
                  {
                    VOTING_METHOD_META[selectedBallotDetail.votingMethod]
                      .shortLabel
                  }
                </p>
              </div>
              {selectedBallotDetail.ballotVotingMethod && (
                <div>
                  <p className="text-[#6E756B]">Phương thức lúc gửi phiếu</p>
                  <p className="mt-0.5 font-medium text-[#232924]">
                    {
                      VOTING_METHOD_META[
                        selectedBallotDetail.ballotVotingMethod
                      ].shortLabel
                    }
                  </p>
                </div>
              )}
            </div>

            {selectedBallotDetail.participationState === 'voted' && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#5F665D]">
                  Phương án đang chọn (
                  {selectedBallotDetail.selectedOptions.length})
                </p>
                <div className="space-y-2">
                  {selectedBallotDetail.selectedOptions.map((opt) => {
                    const thumbSrc = opt.coverImageUrl
                      ? getCloudinaryThumbnailUrl(opt.coverImageUrl, 240, 'eco')
                      : '';
                    const isLegacyInferred =
                      opt.favoriteSource === 'inferred_legacy_single';
                    return (
                      <div
                        key={opt.optionId}
                        className="flex items-center justify-between gap-3 rounded-lg border border-[#EAE6D9] p-2.5 bg-white"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenOptionViewer(
                                selectedBallotDetail.projectId,
                                selectedBallotDetail.roundId,
                                opt.optionId
                              )
                            }
                            aria-label={`Xem phóng lớn Phương án ${opt.code}`}
                            className="w-14 h-14 aspect-square rounded-lg overflow-hidden bg-white border border-[#E2DDD0] hover:border-[#2E6B55] transition-colors shrink-0 cursor-pointer"
                          >
                            <SpecimenImage
                              src={thumbSrc}
                              alt={`Phương án ${opt.code}`}
                              code={opt.code}
                              aspectClassName="aspect-square"
                              surfaceClassName="bg-white"
                              compact
                            />
                          </button>
                          <div className="min-w-0">
                            <p className="font-semibold text-[#232924]">
                              Phương án {opt.code}
                            </p>
                            {opt.conceptName && (
                              <p className="text-xs text-[#6E756B] truncate">
                                {opt.conceptName}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="text-xs font-medium shrink-0 text-right">
                          {opt.top3Rank !== null && (
                            <span className="text-[#2E6B55] tabular-nums block">
                              Hạng #{opt.top3Rank} ({opt.top3Points} điểm)
                            </span>
                          )}
                          {opt.isFavorite && (
                            <span className="inline-flex items-center gap-1 text-[#8F5D14]">
                              <Star
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isLegacyInferred ? '' : 'fill-current'
                                }`}
                              />
                              <span>
                                {isLegacyInferred
                                  ? 'Ưu tiên (phiếu chọn 1 cũ)'
                                  : 'Ưu tiên nhất'}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Per-logo comments */}
            {selectedBallotDetail.logoComments.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#5F665D]">
                  Góp ý theo từng phương án (
                  {selectedBallotDetail.logoComments.length})
                </p>
                <div className="space-y-2">
                  {selectedBallotDetail.logoComments.map((lc) => (
                    <div
                      key={lc.optionId}
                      className="rounded-lg border border-[#EAE6D9] bg-[#FAF8F2] p-3"
                    >
                      <p className="text-xs font-semibold text-[#232924]">
                        Phương án {lc.code}
                        {lc.conceptName ? ` — ${lc.conceptName}` : ''}
                      </p>
                      <p className="mt-1 text-sm text-[#3A413B] whitespace-pre-wrap">
                        {lc.comment}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* General comment */}
            {selectedBallotDetail.generalComment && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#5F665D]">
                  Góp ý chung
                </p>
                <div className="rounded-lg border border-[#EAE6D9] bg-[#FAF8F2] p-3 text-sm text-[#3A413B] whitespace-pre-wrap">
                  {selectedBallotDetail.generalComment}
                </div>
              </div>
            )}

            {selectedBallotDetail.totalCommentCount === 0 && (
              <p className="text-xs text-[#7A8177] italic">
                Thành viên này không để lại góp ý bằng chữ.
              </p>
            )}

            <div className="flex justify-end pt-2 border-t border-[#EAE6D9]">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setSelectedBallotDetail(null)}
              >
                Đóng
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Shared Immersive Art Viewer when Admin clicks any logo thumbnail */}
      <FullScreenImageViewer
        option={viewerState?.option ?? null}
        options={viewerState?.options}
        initialImageIndex={viewerState?.initialImageIndex ?? 0}
        exhibitionMode
        onClose={() => setViewerState(null)}
      />
    </div>
  );
}
