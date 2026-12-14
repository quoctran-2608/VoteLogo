import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Clock,
  Eye,
  FolderKanban,
  MessageSquare,
  Search,
  Star,
  Users,
  X,
} from 'lucide-react';
import { LiveConnectionNotice } from '../../components/admin/LiveConnectionNotice';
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
import { fetchProjectRoundsForAdmin } from '../../services/firestoreService';
import type {
  AppRoute,
  MemberRecord,
  ProjectRecord,
  VotingRoundRecord,
} from '../../types';
import {
  buildLiveActivityFeedItems,
  computeLiveDashboardKpis,
  filterLiveActivityFeed,
  formatExactTimeVi,
  formatRelativeTimeVi,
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
  }, [scopeProjectId, scopeRoundId, projectsWithOpenRound, projects, projectRounds]);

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
    <div className="space-y-8">
      {/* ====================================================================
       * 1. LIVE VOTING DASHBOARD — DIỄN BIẾN BÌNH CHỌN (Ưu tiên phía trên)
       * ================================================================== */}
      <Card padding="lg" className="space-y-5">
        {/* Header & Scope Selector */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#2E6B55]" />
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#2E6B55]">
                Diễn biến bình chọn
              </p>
            </div>
            <h2 className="font-serif text-2xl font-semibold text-[#232924]">
              Theo dõi tiến độ & hoạt động mới nhất
            </h2>
          </div>

          {/* Scope controls */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="min-w-[220px]">
              <label
                htmlFor="live-scope-project"
                className="block text-[11px] font-medium uppercase tracking-wider text-[#6E756B] mb-1"
              >
                Phạm vi theo dõi
              </label>
              <select
                id="live-scope-project"
                value={scopeProjectId}
                onChange={(e) => setScopeProjectId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#DDD8CB] bg-white text-sm text-[#232924] focus:outline-none focus:border-[#2E6B55]"
              >
                <option value="all_open">
                  Tất cả dự án có vòng đang mở ({projectsWithOpenRound.length})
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
              <div className="min-w-[210px]">
                <label
                  htmlFor="live-scope-round"
                  className="block text-[11px] font-medium uppercase tracking-wider text-[#6E756B] mb-1"
                >
                  Vòng bình chọn
                </label>
                <select
                  id="live-scope-round"
                  value={scopeRoundId}
                  onChange={(e) => setScopeRoundId(e.target.value)}
                  disabled={roundsLoading || projectRounds.length === 0}
                  className="w-full px-3 py-2 rounded-lg border border-[#DDD8CB] bg-white text-sm text-[#232924] focus:outline-none focus:border-[#2E6B55] disabled:bg-[#F7F5EE] disabled:text-[#7A8177]"
                >
                  {roundsLoading ? (
                    <option value="">Đang tải vòng...</option>
                  ) : projectRounds.length === 0 ? (
                    <option value="">Chưa có vòng bình chọn</option>
                  ) : (
                    projectRounds.map((round) => (
                      <option key={round.roundId} value={round.roundId}>
                        Vòng #{round.roundNumber} — {round.name} (
                        {ROUND_STATUS_LABELS[round.status]})
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Connection status & refresh controls */}
        <LiveConnectionNotice
          connectionState={liveVoting.connectionState}
          lastSyncedAtMs={liveVoting.lastSyncedAtMs}
          error={roundsError ?? liveVoting.error}
          truncationWarnings={liveVoting.truncationWarnings}
          refreshing={liveVoting.refreshing}
          nowMs={nowMs}
          onRefresh={liveVoting.refreshNow}
          onRetry={liveVoting.retryConnection}
        />

        {/* Empty scope state */}
        {liveTargets.length === 0 && !roundsLoading ? (
          <div className="py-6 text-center space-y-2">
            <p className="text-sm font-medium text-[#232924]">
              {scopeProjectId === 'all_open'
                ? 'Hiện chưa có dự án nào đang mở vòng bình chọn.'
                : 'Dự án này hiện chưa có vòng bình chọn nào.'}
            </p>
            <p className="text-xs text-[#6E756B]">
              Bạn có thể chọn một dự án cụ thể ở bộ lọc phía trên để xem lại các
              vòng đã đóng hoặc mở vòng mới trong mục Quản lý dự án.
            </p>
          </div>
        ) : liveVoting.loadingInitial && liveVoting.sources.length === 0 ? (
          <LoadingSpinner label="Đang tải diễn biến bình chọn..." />
        ) : (
          <div className="space-y-6">
            {/* KPI Summary Row — strict computeRoundAnalytics() numbers */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                <div className="rounded-lg border border-[#EAE6D9] bg-[#FAF8F2] p-3">
                  <p className="text-[11px] text-[#6E756B]">
                    Thành viên đủ ĐK
                  </p>
                  <p className="mt-1 text-xl font-semibold text-[#232924] tabular-nums">
                    {kpis.eligibleActiveMembers}
                  </p>
                </div>

                <div className="rounded-lg border border-[#D4E6DD] bg-[#F4FAF6] p-3">
                  <p className="text-[11px] text-[#2E6B55] font-medium">
                    Đã tham gia
                  </p>
                  <p className="mt-1 text-xl font-semibold text-[#2E6B55] tabular-nums">
                    {kpis.participatedCount}
                    <span className="ml-1.5 text-xs font-medium text-[#4D6C5E]">
                      {formatPercentVi(kpis.participationRatePercent)}
                    </span>
                  </p>
                </div>

                <div className="rounded-lg border border-[#EAE6D9] bg-white p-3">
                  <p className="text-[11px] text-[#6E756B]">Đã chọn logo</p>
                  <p className="mt-1 text-xl font-semibold text-[#232924] tabular-nums">
                    {kpis.votedCount}
                  </p>
                </div>

                <div className="rounded-lg border border-[#EAE6D9] bg-white p-3">
                  <p className="text-[11px] text-[#6E756B]">Chưa tham gia</p>
                  <p className="mt-1 text-xl font-semibold text-[#232924] tabular-nums">
                    {kpis.notParticipatedCount}
                  </p>
                </div>

                <div className="rounded-lg border border-[#EAE6D9] bg-white p-3">
                  <p className="text-[11px] text-[#6E756B]">Chỉ góp ý</p>
                  <p className="mt-1 text-xl font-semibold text-[#232924] tabular-nums">
                    {kpis.commentOnlyCount}
                  </p>
                </div>

                <div className="rounded-lg border border-[#EAE6D9] bg-white p-3">
                  <p className="text-[11px] text-[#6E756B]">
                    Chưa có PA phù hợp
                  </p>
                  <p className="mt-1 text-xl font-semibold text-[#232924] tabular-nums">
                    {kpis.noneSuitableCount}
                  </p>
                </div>

                <div className="rounded-lg border border-[#E7DEC8] bg-[#FCF9F1] p-3">
                  <p className="text-[11px] text-[#7D5212] font-medium">
                    Cập nhật hôm nay
                  </p>
                  <p className="mt-1 text-xl font-semibold text-[#7D5212] tabular-nums">
                    {kpis.updatedTodayBallotCount}
                  </p>
                </div>
              </div>

              {/* Per-round exact breakdown when monitoring multiple open rounds */}
              {kpis.isMultiRoundAggregated &&
                kpis.perRoundSummaries.length > 1 && (
                  <div className="rounded-lg border border-[#EAE6D9] bg-[#FAF8F2] divide-y divide-[#EAE6D9]">
                    {kpis.perRoundSummaries.map((r) => (
                      <div
                        key={`${r.projectId}__${r.roundId}`}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-[#232924]">
                            {r.projectName}
                          </span>
                          <span className="mx-1.5 text-[#C6C1B5]">·</span>
                          <span className="text-[#5F665D]">
                            Vòng #{r.roundNumber} ({r.roundName})
                          </span>
                          <span className="mx-1.5 text-[#C6C1B5]">·</span>
                          <span className="text-[#6E756B]">
                            {VOTING_METHOD_META[r.votingMethod].shortLabel}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums text-[#4E554D]">
                          <span>
                            Tham gia:{' '}
                            <strong className="text-[#2E6B55]">
                              {r.participatedCount}/{r.eligibleActiveMembers}
                            </strong>{' '}
                            ({formatPercentVi(r.participationRatePercent)})
                          </span>
                          <span>Chọn logo: {r.votedCount}</span>
                          <span>Hôm nay: {r.updatedTodayBallotCount}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setScopeProjectId(r.projectId);
                              setScopeRoundId(r.roundId);
                            }}
                            className="text-[#2E6B55] font-medium hover:underline"
                          >
                            Xem riêng vòng này
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

              {/* Honest timestamp limitation note */}
              <p className="text-[11px] text-[#7A8177] leading-relaxed">
                {SUBMITTED_AT_RELIABILITY_NOTICE}
                {kpis.isMultiRoundAggregated
                  ? ' Ở chế độ xem nhiều vòng đang mở, các chỉ số thành viên ở trên đếm theo thành viên duy nhất tham gia ít nhất một vòng.'
                  : ''}
              </p>
            </div>

            {/* ==============================================================
             * 2. RECENT VOTING ACTIVITY FEED — HOẠT ĐỘNG BÌNH CHỌN MỚI NHẤT
             * ============================================================ */}
            <div className="space-y-4 pt-2 border-t border-[#EAE6D9]">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <div>
                  <h3 className="font-serif text-lg font-semibold text-[#232924]">
                    Hoạt động bình chọn mới nhất
                  </h3>
                  <p className="text-xs text-[#6E756B] mt-0.5">
                    {LIVE_FEED_HONESTY_NOTICE}
                  </p>
                </div>
                <div className="text-xs text-[#6E756B] tabular-nums shrink-0">
                  Hiển thị {visibleFeedItems.length} / {filteredFeedItems.length}{' '}
                  phiếu
                  {liveVoting.sessionNewOrUpdatedCount > 0 && (
                    <span className="ml-2 text-[#2E6B55] font-medium">
                      · {liveVoting.sessionNewOrUpdatedCount} cập nhật mới trong
                      phiên
                    </span>
                  )}
                </div>
              </div>

              {/* Search & Filter Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                <div className="relative lg:col-span-5">
                  <Search className="w-4 h-4 text-[#7A8177] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setVisibleFeedCount(FEED_PAGE_SIZE);
                    }}
                    placeholder="Tìm tên thành viên (không dấu) hoặc mã phương án..."
                    className="w-full pl-9 pr-8 py-2 rounded-lg border border-[#DDD8CB] bg-white text-sm text-[#232924] placeholder:text-[#8E948B] focus:outline-none focus:border-[#2E6B55]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Xóa tìm kiếm"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7A8177] hover:text-[#232924]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {liveVoting.sources.length > 1 && (
                  <div className="lg:col-span-3">
                    <select
                      aria-label="Lọc theo dự án"
                      value={feedProjectFilter}
                      onChange={(e) => {
                        setFeedProjectFilter(e.target.value);
                        setFeedOptionFilter('all');
                        setVisibleFeedCount(FEED_PAGE_SIZE);
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-[#DDD8CB] bg-white text-sm text-[#232924] focus:outline-none focus:border-[#2E6B55]"
                    >
                      <option value="all">Tất cả dự án đang mở</option>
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
                      ? 'lg:col-span-2'
                      : 'lg:col-span-4'
                  }
                >
                  <select
                    aria-label="Lọc theo phương án"
                    value={feedOptionFilter}
                    onChange={(e) => {
                      setFeedOptionFilter(e.target.value);
                      setVisibleFeedCount(FEED_PAGE_SIZE);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#DDD8CB] bg-white text-sm text-[#232924] focus:outline-none focus:border-[#2E6B55]"
                  >
                    <option value="all">Tất cả phương án</option>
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
                      ? 'lg:col-span-2'
                      : 'lg:col-span-3'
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
                    className="w-full px-3 py-2 rounded-lg border border-[#DDD8CB] bg-white text-sm text-[#232924] focus:outline-none focus:border-[#2E6B55]"
                  >
                    <option value="all">Mọi trạng thái</option>
                    <option value="voted">Đã chọn logo</option>
                    <option value="comment_only">Chỉ góp ý</option>
                    <option value="none_suitable">Chưa có PA phù hợp</option>
                  </select>
                </div>
              </div>

              {/* Feed Rows */}
              {visibleFeedItems.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#DDD8CB] bg-[#FAF8F2] py-8 px-4 text-center space-y-2">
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
                      className="text-xs font-medium text-[#2E6B55] hover:underline"
                    >
                      Xóa toàn bộ bộ lọc
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[#EAE6D9] border border-[#EAE6D9] rounded-xl overflow-hidden bg-white">
                  {visibleFeedItems.map((item) => {
                    const isHighlighted = liveVoting.highlightedBallotKeys.has(
                      item.key
                    );
                    const sessionEv = item.sessionEvent;
                    return (
                      <div
                        key={item.key}
                        className={`p-4 transition-colors duration-700 ${
                          isHighlighted
                            ? 'bg-[#EEF7F2]'
                            : 'bg-white hover:bg-[#FCFBF8]'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-2">
                            {/* Member Name + Context Metadata */}
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <span className="text-sm font-semibold text-[#232924]">
                                {item.displayName}
                              </span>
                              {item.isHiddenMember && (
                                <span className="text-[11px] text-[#7A8177]">
                                  (Đang ẩn)
                                </span>
                              )}
                              {sessionEv && (
                                <span className="text-[11px] font-semibold text-[#2E6B55]">
                                  ·{' '}
                                  {sessionEv.kind === 'new_ballot'
                                    ? 'Phiếu mới trong phiên'
                                    : 'Vừa cập nhật trong phiên'}
                                </span>
                              )}
                              <span className="text-xs text-[#7A8177]">·</span>
                              <span className="text-xs text-[#5F665D]">
                                {item.projectName} — Vòng #{item.roundNumber} (
                                {item.roundName})
                              </span>
                            </div>

                            {/* Selection Thumbnails OR Non-Vote Status */}
                            {item.participationState === 'voted' ? (
                              <div className="flex flex-wrap items-center gap-2">
                                {item.selectedOptions.map((opt) => (
                                  <div
                                    key={opt.optionId}
                                    className={`inline-flex items-center gap-2 rounded-lg border px-2 py-1 text-xs ${
                                      opt.isFavorite
                                        ? 'border-[#D9BE84] bg-[#FDF9EE] text-[#6B4611]'
                                        : 'border-[#E6E2D6] bg-[#FAF8F2] text-[#232924]'
                                    }`}
                                  >
                                    <SpecimenImage
                                      src={opt.coverImageUrl}
                                      alt={`Phương án ${opt.code}`}
                                      code={opt.code}
                                      className="w-7 h-7 rounded object-contain bg-white border border-[#EAE6D9] shrink-0"
                                    />
                                    <span className="font-semibold">
                                      PA {opt.code}
                                    </span>
                                    {opt.top3Rank !== null && (
                                      <span className="font-semibold text-[#2E6B55] tabular-nums">
                                        #{opt.top3Rank}
                                      </span>
                                    )}
                                    {opt.isFavorite && (
                                      <span
                                        className="inline-flex items-center gap-0.5 font-medium text-[#8F5D14]"
                                        title={
                                          opt.favoriteSource ===
                                          'inferred_legacy_single'
                                            ? 'Ưu tiên nhất diễn giải từ phiếu chọn 1 cũ'
                                            : 'Ưu tiên nhất được đánh dấu trực tiếp'
                                        }
                                      >
                                        <Star className="w-3 h-3 fill-current" />
                                        {opt.favoriteSource ===
                                        'inferred_legacy_single'
                                          ? 'Ưu tiên (phiếu cũ)'
                                          : 'Ưu tiên nhất'}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p className="text-xs font-medium text-[#7D5212]">
                                {
                                  PARTICIPATION_STATUS_LABELS[
                                    item.participationState
                                  ]
                                }
                              </p>
                            )}

                            {/* Exact live-session delta (ONLY when observed in active session) */}
                            {sessionEv &&
                              (sessionEv.addedOptionIds.length > 0 ||
                                sessionEv.removedOptionIds.length > 0) && (
                                <p className="text-[11px] text-[#2E6B55]">
                                  Thay đổi trong phiên:{' '}
                                  {sessionEv.addedOptionIds.length > 0 && (
                                    <span>
                                      +{sessionEv.addedOptionIds.length} phương
                                      án
                                    </span>
                                  )}
                                  {sessionEv.addedOptionIds.length > 0 &&
                                    sessionEv.removedOptionIds.length > 0 &&
                                    ' · '}
                                  {sessionEv.removedOptionIds.length > 0 && (
                                    <span className="text-[#8F5D14]">
                                      -{sessionEv.removedOptionIds.length} phương
                                      án
                                    </span>
                                  )}
                                </p>
                              )}
                          </div>

                          {/* Timestamp + Inspect Detail Action */}
                          <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                            <div
                              className="inline-flex items-center gap-1 text-xs text-[#6E756B] tabular-nums"
                              title={formatExactTimeVi(item.updatedAtMs)}
                            >
                              <Clock className="w-3.5 h-3.5 text-[#8E948B]" />
                              <span>
                                {formatRelativeTimeVi(item.updatedAtMs, nowMs)}
                              </span>
                            </div>

                            <div className="flex items-center gap-2.5">
                              {item.totalCommentCount > 0 && (
                                <span className="inline-flex items-center gap-1 text-xs text-[#5F665D] tabular-nums">
                                  <MessageSquare className="w-3.5 h-3.5 text-[#7A8177]" />
                                  {item.totalCommentCount} góp ý
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => setSelectedBallotDetail(item)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#2E6B55] hover:underline"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Xem chi tiết
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {filteredFeedItems.length > visibleFeedCount && (
                <div className="text-center pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setVisibleFeedCount((c) => c + FEED_PAGE_SIZE)
                    }
                  >
                    Xem thêm hoạt động (
                    {filteredFeedItems.length - visibleFeedCount} phiếu còn lại)
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* ====================================================================
       * 3. EXISTING SYSTEM OVERVIEW — DỰ ÁN & THÀNH VIÊN (Preserved)
       * ================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card padding="md" className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FolderKanban className="w-4 h-4 text-[#2E6B55]" />
              <h2 className="font-serif text-lg font-semibold text-[#232924]">
                Danh sách dự án ({projects.length})
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  onNavigate({ area: 'admin', page: 'results-feedback' })
                }
              >
                Kết quả chi tiết
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onNavigate({ area: 'admin', page: 'projects' })}
              >
                Quản lý dự án
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>

          {projects.length === 0 ? (
            <EmptyState
              title="Chưa có dự án nào"
              description="Tạo dự án đầu tiên trong mục Quản lý dự án."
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
                    <p className="text-xs text-[#6E756B] mt-0.5">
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
                        className="text-xs font-medium text-[#2E6B55] hover:underline"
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
                    >
                      Mở
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card padding="md" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#2E6B55]" />
              <h2 className="font-serif text-lg font-semibold text-[#232924]">
                Thành viên
              </h2>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onNavigate({ area: 'admin', page: 'members' })}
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
                className="py-2 flex items-center justify-between text-xs"
              >
                <span className="font-medium text-[#232924]">
                  {member.displayName}
                </span>
                <span className="text-[#7A8177] tabular-nums">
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
       * BALLOT DETAIL MODAL (Full selections + private comments on demand)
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
            ? `${selectedBallotDetail.projectName} · Vòng #${selectedBallotDetail.roundNumber} (${selectedBallotDetail.roundName})`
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
                <p className="text-xs font-semibold uppercase tracking-wider text-[#5F665D]">
                  Phương án đang chọn ({selectedBallotDetail.selectedOptions.length})
                </p>
                <div className="space-y-2">
                  {selectedBallotDetail.selectedOptions.map((opt) => (
                    <div
                      key={opt.optionId}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[#EAE6D9] p-2.5 bg-white"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <SpecimenImage
                          src={opt.coverImageUrl}
                          alt={`Phương án ${opt.code}`}
                          code={opt.code}
                          className="w-11 h-11 rounded object-contain bg-[#FAF8F2] border border-[#EAE6D9] shrink-0"
                        />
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
                      <div className="text-xs font-medium shrink-0">
                        {opt.top3Rank !== null && (
                          <span className="text-[#2E6B55] tabular-nums">
                            Hạng #{opt.top3Rank} ({opt.top3Points} điểm)
                          </span>
                        )}
                        {opt.isFavorite && (
                          <span className="inline-flex items-center gap-1 text-[#8F5D14]">
                            <Star className="w-3.5 h-3.5 fill-current" />
                            {opt.favoriteSource === 'inferred_legacy_single'
                              ? 'Ưu tiên (từ phiếu chọn 1 cũ)'
                              : 'Ưu tiên nhất'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Per-logo comments */}
            {selectedBallotDetail.logoComments.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#5F665D]">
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
                <p className="text-xs font-semibold uppercase tracking-wider text-[#5F665D]">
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
    </div>
  );
}
