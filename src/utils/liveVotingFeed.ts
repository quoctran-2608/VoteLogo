import type {
  BallotRecord,
  MemberRecord,
  ParticipationState,
  ProjectRecord,
  VotingMethod,
} from '../types';
import { normalizeVietnameseSearchText } from './memberSearch';
import type {
  MatrixMemberRow,
  RoundAnalyticsResult,
} from './resultsAnalytics';
import {
  resolveBallotEffectiveFavorite,
  type EffectiveFavoriteSource,
} from './votingMethodUpgrade';

export const VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';

export const LIVE_FEED_HONESTY_NOTICE =
  'Danh sách hiển thị trạng thái phiếu cập nhật gần nhất theo từng thành viên — không phải nhật ký đầy đủ mọi lần chỉnh sửa trước đó.';

export const SUBMITTED_AT_RELIABILITY_NOTICE =
  'Hệ thống lưu trạng thái phiếu mới nhất và cập nhật lại dấu thời gian khi thành viên chỉnh sửa phiếu, nên không suy diễn biểu đồ tham gia lần đầu theo ngày từ thời điểm cập nhật.';

/* ============================================================================
 * TIMEZONE-AWARE RELATIVE & EXACT TIME FORMATTERS (Asia/Ho_Chi_Minh)
 * ========================================================================== */

/**
 * Returns YYYY-MM-DD in Asia/Ho_Chi_Minh timezone for reliable day comparison.
 */
export function getHoChiMinhDateKey(ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: VIETNAM_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  } catch {
    // Fallback UTC+7 offset
    const shifted = new Date(ms + 7 * 60 * 60 * 1000);
    return shifted.toISOString().slice(0, 10);
  }
}

export function isSameHoChiMinhDay(
  ms: number | null,
  nowMs: number = Date.now()
): boolean {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return false;
  return getHoChiMinhDateKey(ms) === getHoChiMinhDateKey(nowMs);
}

export function formatExactTimeVi(ms: number | null): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'Chưa có thời gian';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: VIETNAM_TIMEZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString('vi-VN');
  }
}

function formatHourMinuteVi(ms: number): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: VIETNAM_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

function formatShortDateTimeVi(ms: number): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: VIETNAM_TIMEZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString('vi-VN');
  }
}

/**
 * Formats a friendly Vietnamese relative timestamp:
 * - "Vừa xong" (< 60s)
 * - "X phút trước" (< 60m)
 * - "X giờ trước" (same day in Asia/Ho_Chi_Minh)
 * - "Hôm qua" / "Hôm qua lúc HH:mm"
 * - "DD/MM/YYYY HH:mm" (older)
 */
export function formatRelativeTimeVi(
  ms: number | null,
  nowMs: number = Date.now()
): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'Chưa rõ thời điểm';
  const diffMs = nowMs - ms;

  // Handle minor client/server clock skew gracefully
  if (diffMs < 60_000) {
    return 'Vừa xong';
  }

  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 60) {
    return `${diffMins} phút trước`;
  }

  const targetDay = getHoChiMinhDateKey(ms);
  const todayKey = getHoChiMinhDateKey(nowMs);
  if (targetDay === todayKey) {
    const diffHours = Math.max(1, Math.floor(diffMs / 3_600_000));
    return `${diffHours} giờ trước`;
  }

  const yesterdayKey = getHoChiMinhDateKey(nowMs - 86_400_000);
  if (targetDay === yesterdayKey) {
    return `Hôm qua, ${formatHourMinuteVi(ms)}`;
  }

  return formatShortDateTimeVi(ms);
}

/* ============================================================================
 * ACTIVE-SESSION BALLOT DIFF ENGINE
 * Never marks initial snapshot as new; computes exact added/removed options.
 * ========================================================================== */

export interface SessionBallotChangeEvent {
  memberId: string;
  kind: 'new_ballot' | 'updated_ballot';
  detectedAtMs: number;
  addedOptionIds: string[];
  removedOptionIds: string[];
  favoriteChanged: boolean;
  statusChanged: boolean;
  commentsChanged: boolean;
}

export interface OptionSessionActivity {
  optionId: string;
  addedCount: number;
  removedCount: number;
  lastEventKind: 'added' | 'removed';
  lastEventMemberName: string;
  lastEventAtMs: number;
}

export interface SessionBallotDiffResult {
  events: SessionBallotChangeEvent[];
  changedMemberIds: string[];
  optionDeltas: Record<
    string,
    {
      addedMemberIds: string[];
      removedMemberIds: string[];
      lastEventAtMs: number;
    }
  >;
}

interface NormalizedBallotSelection {
  participationState: ParticipationState;
  selectedOptionIds: string[];
  favoriteOptionId: string;
  favoriteSource: EffectiveFavoriteSource;
  top3Rankings: [string, string, string];
  commentsSignature: string;
}

function buildCommentsSignature(ballot: BallotRecord): string {
  const general = (ballot.generalComment ?? '').trim();
  const entries = Object.entries(ballot.logoComments ?? {})
    .filter(([, text]) => typeof text === 'string' && text.trim().length > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, text]) => `${id}:${text.trim()}`);
  return `${general}||${entries.join('|')}`;
}

function extractNormalizedSelection(
  ballot: BallotRecord,
  roundVotingMethod: VotingMethod
): NormalizedBallotSelection {
  if (ballot.participationState !== 'voted') {
    return {
      participationState: ballot.participationState,
      selectedOptionIds: [],
      favoriteOptionId: '',
      favoriteSource: 'none',
      top3Rankings: ['', '', ''],
      commentsSignature: buildCommentsSignature(ballot),
    };
  }

  if (roundVotingMethod === 'top_3_ranking') {
    const t3: [string, string, string] = [
      ballot.top3Rankings?.[0] ?? '',
      ballot.top3Rankings?.[1] ?? '',
      ballot.top3Rankings?.[2] ?? '',
    ];
    const selected = Array.from(new Set(t3.filter(Boolean)));
    return {
      participationState: ballot.participationState,
      selectedOptionIds: selected,
      favoriteOptionId: '',
      favoriteSource: 'none',
      top3Rankings: t3,
      commentsSignature: buildCommentsSignature(ballot),
    };
  }

  const selected = Array.from(
    new Set((ballot.selectedOptionIds ?? []).filter(Boolean))
  );
  const fav = resolveBallotEffectiveFavorite(ballot, roundVotingMethod);

  return {
    participationState: ballot.participationState,
    selectedOptionIds: selected,
    favoriteOptionId: fav.favoriteOptionId,
    favoriteSource: fav.source,
    top3Rankings: ['', '', ''],
    commentsSignature: buildCommentsSignature(ballot),
  };
}

/**
 * Compares previous vs next ballots in the SAME active live session.
 * Caller must NOT invoke this on the initial snapshot — initial load should
 * only establish the baseline map so existing ballots are never flagged as "new".
 */
export function computeSessionBallotDiff(params: {
  prevBallotsByMember: Map<string, BallotRecord>;
  nextBallots: BallotRecord[];
  roundVotingMethod: VotingMethod;
  nowMs?: number;
}): SessionBallotDiffResult {
  const { prevBallotsByMember, nextBallots, roundVotingMethod } = params;
  const nowMs = params.nowMs ?? Date.now();

  const events: SessionBallotChangeEvent[] = [];
  const changedMemberIds: string[] = [];
  const optionDeltas: SessionBallotDiffResult['optionDeltas'] = {};

  const recordOptionDelta = (
    optionId: string,
    type: 'added' | 'removed',
    memberId: string
  ) => {
    if (!optionDeltas[optionId]) {
      optionDeltas[optionId] = {
        addedMemberIds: [],
        removedMemberIds: [],
        lastEventAtMs: nowMs,
      };
    }
    if (type === 'added') {
      optionDeltas[optionId].addedMemberIds.push(memberId);
    } else {
      optionDeltas[optionId].removedMemberIds.push(memberId);
    }
    optionDeltas[optionId].lastEventAtMs = nowMs;
  };

  // Deduplicate next ballots by memberId (matching computeRoundAnalytics)
  const nextByMember = new Map<string, BallotRecord>();
  for (const ballot of nextBallots) {
    if (!ballot.memberId) continue;
    nextByMember.set(ballot.memberId, ballot);
  }

  for (const [memberId, nextBallot] of nextByMember.entries()) {
    const prevBallot = prevBallotsByMember.get(memberId);
    const nextNorm = extractNormalizedSelection(nextBallot, roundVotingMethod);

    if (!prevBallot) {
      // Brand new ballot arrived during this live session
      const addedOptionIds = [...nextNorm.selectedOptionIds];
      for (const optId of addedOptionIds) {
        recordOptionDelta(optId, 'added', memberId);
      }
      events.push({
        memberId,
        kind: 'new_ballot',
        detectedAtMs: nowMs,
        addedOptionIds,
        removedOptionIds: [],
        favoriteChanged: Boolean(nextNorm.favoriteOptionId),
        statusChanged: true,
        commentsChanged: nextNorm.commentsSignature !== '||',
      });
      changedMemberIds.push(memberId);
      continue;
    }

    const prevNorm = extractNormalizedSelection(prevBallot, roundVotingMethod);
    const prevSet = new Set(prevNorm.selectedOptionIds);
    const nextSet = new Set(nextNorm.selectedOptionIds);

    const addedOptionIds = nextNorm.selectedOptionIds.filter(
      (id) => !prevSet.has(id)
    );
    const removedOptionIds = prevNorm.selectedOptionIds.filter(
      (id) => !nextSet.has(id)
    );
    const favoriteChanged =
      prevNorm.favoriteOptionId !== nextNorm.favoriteOptionId ||
      prevNorm.favoriteSource !== nextNorm.favoriteSource;
    const rankingsChanged =
      prevNorm.top3Rankings[0] !== nextNorm.top3Rankings[0] ||
      prevNorm.top3Rankings[1] !== nextNorm.top3Rankings[1] ||
      prevNorm.top3Rankings[2] !== nextNorm.top3Rankings[2];
    const statusChanged =
      prevNorm.participationState !== nextNorm.participationState;
    const commentsChanged =
      prevNorm.commentsSignature !== nextNorm.commentsSignature;
    const timestampChanged =
      (prevBallot.updatedAtMs ?? null) !== (nextBallot.updatedAtMs ?? null) &&
      nextBallot.updatedAtMs !== null;

    if (
      addedOptionIds.length === 0 &&
      removedOptionIds.length === 0 &&
      !favoriteChanged &&
      !rankingsChanged &&
      !statusChanged &&
      !commentsChanged &&
      !timestampChanged
    ) {
      continue;
    }

    for (const optId of addedOptionIds) {
      recordOptionDelta(optId, 'added', memberId);
    }
    for (const optId of removedOptionIds) {
      recordOptionDelta(optId, 'removed', memberId);
    }

    events.push({
      memberId,
      kind: 'updated_ballot',
      detectedAtMs: nowMs,
      addedOptionIds,
      removedOptionIds,
      favoriteChanged,
      statusChanged,
      commentsChanged,
    });
    changedMemberIds.push(memberId);
  }

  return {
    events,
    changedMemberIds,
    optionDeltas,
  };
}

/**
 * Merges newly observed session option deltas into cumulative per-option activity
 * for the current viewing session (in-memory only, zero Firestore writes).
 */
export function mergeOptionSessionActivity(
  prev: Record<string, OptionSessionActivity>,
  diff: SessionBallotDiffResult,
  memberNamesById: Map<string, string>
): Record<string, OptionSessionActivity> {
  const entries = Object.entries(diff.optionDeltas);
  if (entries.length === 0) return prev;

  const next: Record<string, OptionSessionActivity> = { ...prev };
  for (const [optionId, delta] of entries) {
    const existing = next[optionId];
    const lastAddedId = delta.addedMemberIds[delta.addedMemberIds.length - 1];
    const lastRemovedId =
      delta.removedMemberIds[delta.removedMemberIds.length - 1];
    const lastEventKind: 'added' | 'removed' = lastAddedId
      ? 'added'
      : 'removed';
    const actorId = lastAddedId ?? lastRemovedId ?? '';
    const lastEventMemberName =
      memberNamesById.get(actorId) ?? 'Thành viên';

    next[optionId] = {
      optionId,
      addedCount: (existing?.addedCount ?? 0) + delta.addedMemberIds.length,
      removedCount:
        (existing?.removedCount ?? 0) + delta.removedMemberIds.length,
      lastEventKind,
      lastEventMemberName,
      lastEventAtMs: delta.lastEventAtMs,
    };
  }
  return next;
}

/* ============================================================================
 * UNIFIED LIVE ACTIVITY FEED BUILDER & SEARCH/FILTER
 * ========================================================================== */

export interface LiveActivitySelectedOption {
  optionId: string;
  code: string;
  conceptName: string;
  coverImageUrl: string;
  isFavorite: boolean;
  favoriteSource: EffectiveFavoriteSource;
  top3Rank: 1 | 2 | 3 | null;
  top3Points: number;
}

export interface LiveActivityLogoComment {
  optionId: string;
  code: string;
  conceptName: string;
  comment: string;
}

export interface LiveActivityFeedItem {
  key: string;
  projectId: string;
  projectName: string;
  roundId: string;
  roundNumber: number;
  roundName: string;
  votingMethod: VotingMethod;
  memberId: string;
  displayName: string;
  isHiddenMember: boolean;
  participationState: ParticipationState;
  ballotVotingMethod: VotingMethod | null;
  submittedAtMs: number | null;
  updatedAtMs: number | null;
  selectedOptions: LiveActivitySelectedOption[];
  favoriteOption: {
    optionId: string;
    code: string;
    conceptName: string;
    favoriteSource: EffectiveFavoriteSource;
  } | null;
  generalComment: string;
  logoComments: LiveActivityLogoComment[];
  totalCommentCount: number;
  sessionEvent: SessionBallotChangeEvent | null;
  searchableText: string;
}

export interface LiveRoundFeedSource {
  project: ProjectRecord;
  analytics: RoundAnalyticsResult;
  sessionEventsByMember?: Map<string, SessionBallotChangeEvent>;
}

/**
 * Builds the unified recent-activity feed strictly from computeRoundAnalytics()
 * outputs (zero duplicate aggregation logic). Sorted newest-first by updatedAtMs.
 */
export function buildLiveActivityFeedItems(
  sources: LiveRoundFeedSource[]
): LiveActivityFeedItem[] {
  const items: LiveActivityFeedItem[] = [];

  for (const source of sources) {
    const { project, analytics, sessionEventsByMember } = source;
    const { round, votingMethod, optionsByFixedOrder, matrixRows } = analytics;

    for (const row of matrixRows) {
      if (row.participationState === 'not_participated') continue;

      const selectedOptions: LiveActivitySelectedOption[] = [];
      let favoriteOption: LiveActivityFeedItem['favoriteOption'] = null;
      const logoComments: LiveActivityLogoComment[] = [];

      for (const { option } of optionsByFixedOrder) {
        const cell = row.cellsByOptionId[option.optionId];
        if (!cell) continue;

        if (cell.comment) {
          logoComments.push({
            optionId: option.optionId,
            code: option.code,
            conceptName: option.conceptName,
            comment: cell.comment,
          });
        }

        if (row.participationState === 'voted' && cell.selected) {
          const resolvedCoverUrl =
            option.coverImageUrl ||
            option.images?.find((img) => img.isCover && img.secureUrl)
              ?.secureUrl ||
            option.images?.[0]?.secureUrl ||
            '';
          selectedOptions.push({
            optionId: option.optionId,
            code: option.code,
            conceptName: option.conceptName,
            coverImageUrl: resolvedCoverUrl,
            isFavorite: cell.isFavorite,
            favoriteSource: cell.favoriteSource,
            top3Rank: cell.top3Rank,
            top3Points: cell.top3Points,
          });
          if (cell.isFavorite) {
            favoriteOption = {
              optionId: option.optionId,
              code: option.code,
              conceptName: option.conceptName,
              favoriteSource: cell.favoriteSource,
            };
          }
        }
      }

      if (votingMethod === 'top_3_ranking') {
        selectedOptions.sort((a, b) => (a.top3Rank ?? 9) - (b.top3Rank ?? 9));
      }

      const searchParts = [
        row.displayName,
        project.name,
        `vong ${round.roundNumber}`,
        round.name,
        ...selectedOptions.map((o) => `pa ${o.code} ${o.code} ${o.conceptName}`),
      ];

      items.push({
        key: `${project.projectId}__${round.roundId}__${row.memberId}`,
        projectId: project.projectId,
        projectName: project.name,
        roundId: round.roundId,
        roundNumber: round.roundNumber,
        roundName: round.name,
        votingMethod,
        memberId: row.memberId,
        displayName: row.displayName,
        isHiddenMember: row.isHiddenMember,
        participationState: row.participationState,
        ballotVotingMethod: row.ballotVotingMethod,
        submittedAtMs: row.submittedAtMs,
        updatedAtMs: row.updatedAtMs,
        selectedOptions,
        favoriteOption,
        generalComment: row.generalComment,
        logoComments,
        totalCommentCount: row.totalCommentCount,
        sessionEvent: sessionEventsByMember?.get(row.memberId) ?? null,
        searchableText: normalizeVietnameseSearchText(searchParts.join(' ')),
      });
    }
  }

  items.sort((a, b) => {
    const timeA = a.updatedAtMs ?? 0;
    const timeB = b.updatedAtMs ?? 0;
    if (timeB !== timeA) return timeB - timeA;
    return a.displayName.localeCompare(b.displayName, 'vi');
  });

  return items;
}

export interface LiveActivityFeedFilter {
  searchQuery: string;
  projectId: string; // 'all' or specific projectId
  roundId: string; // 'all' or specific roundId
  optionId: string; // 'all' or specific optionId
  status: 'all' | 'voted' | 'comment_only' | 'none_suitable';
}

export function filterLiveActivityFeed(
  items: LiveActivityFeedItem[],
  filter: LiveActivityFeedFilter
): LiveActivityFeedItem[] {
  const normalizedQuery = normalizeVietnameseSearchText(filter.searchQuery);
  const tokens = normalizedQuery ? normalizedQuery.split(' ').filter(Boolean) : [];

  return items.filter((item) => {
    if (filter.projectId !== 'all' && item.projectId !== filter.projectId) {
      return false;
    }
    if (filter.roundId !== 'all' && item.roundId !== filter.roundId) {
      return false;
    }
    if (filter.status !== 'all' && item.participationState !== filter.status) {
      return false;
    }
    if (
      filter.optionId !== 'all' &&
      !item.selectedOptions.some((o) => o.optionId === filter.optionId)
    ) {
      return false;
    }
    if (tokens.length > 0) {
      for (const token of tokens) {
        if (!item.searchableText.includes(token)) {
          return false;
        }
      }
    }
    return true;
  });
}

/* ============================================================================
 * OPTION VOTERS & LATEST ACTIVITY DERIVED FROM ANALYTICS (0 EXTRA QUERIES)
 * ========================================================================== */

export interface OptionVoterItem {
  memberId: string;
  displayName: string;
  isHiddenMember: boolean;
  isFavorite: boolean;
  favoriteSource: EffectiveFavoriteSource;
  top3Rank: 1 | 2 | 3 | null;
  top3Points: number;
  comment: string;
  updatedAtMs: number | null;
  ballotVotingMethod: VotingMethod | null;
}

/**
 * Extracts all current voters of a specific option directly from RoundAnalyticsResult.
 * Zero extra Firestore queries.
 * Safe: returns [] when analytics.matrixRows is empty (e.g., Member 'summary' mode).
 */
export function getOptionVotersFromAnalytics(
  analytics: RoundAnalyticsResult,
  optionId: string
): OptionVoterItem[] {
  const voters: OptionVoterItem[] = [];

  for (const row of analytics.matrixRows) {
    if (row.participationState !== 'voted') continue;
    const cell = row.cellsByOptionId[optionId];
    if (!cell || !cell.selected) continue;

    voters.push({
      memberId: row.memberId,
      displayName: row.displayName,
      isHiddenMember: row.isHiddenMember,
      isFavorite: cell.isFavorite,
      favoriteSource: cell.favoriteSource,
      top3Rank: cell.top3Rank,
      top3Points: cell.top3Points,
      comment: cell.comment,
      updatedAtMs: row.updatedAtMs,
      ballotVotingMethod: row.ballotVotingMethod,
    });
  }

  voters.sort((a, b) => {
    const timeA = a.updatedAtMs ?? 0;
    const timeB = b.updatedAtMs ?? 0;
    if (timeB !== timeA) return timeB - timeA;
    if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
    return a.displayName.localeCompare(b.displayName, 'vi');
  });

  return voters;
}

export interface OptionLatestActivitySummary {
  optionId: string;
  voterCount: number;
  latestVoterUpdatedAtMs: number | null;
  latestVoterName: string | null;
}

/**
 * Computes per-option latest voter ballot timestamp strictly from analytics.matrixRows.
 * Note: This reflects the latest ballot update timestamp among current voters of
 * that option — NOT a claim about the exact moment an individual option was clicked.
 */
export function buildOptionLatestActivityMap(
  analytics: RoundAnalyticsResult
): Record<string, OptionLatestActivitySummary> {
  const map: Record<string, OptionLatestActivitySummary> = {};

  for (const { option } of analytics.optionsByFixedOrder) {
    const voters = getOptionVotersFromAnalytics(analytics, option.optionId);
    let latestMs: number | null = null;
    let latestName: string | null = null;

    for (const v of voters) {
      if (v.updatedAtMs !== null && (latestMs === null || v.updatedAtMs > latestMs)) {
        latestMs = v.updatedAtMs;
        latestName = v.displayName;
      }
    }

    map[option.optionId] = {
      optionId: option.optionId,
      voterCount: voters.length,
      latestVoterUpdatedAtMs: latestMs,
      latestVoterName: latestName,
    };
  }

  return map;
}

/* ============================================================================
 * LIVE DASHBOARD KPI AGGREGATION (REUSES computeRoundAnalytics() EXACTLY)
 * ========================================================================== */

export interface LiveDashboardKpis {
  isMultiRoundAggregated: boolean;
  openRoundCount: number;
  eligibleActiveMembers: number;
  participatedCount: number;
  votedCount: number;
  notParticipatedCount: number;
  commentOnlyCount: number;
  noneSuitableCount: number;
  participationRatePercent: number;
  updatedTodayBallotCount: number;
  totalBallotsCount: number;
  perRoundSummaries: Array<{
    projectId: string;
    projectName: string;
    roundId: string;
    roundNumber: number;
    roundName: string;
    votingMethod: VotingMethod;
    participatedCount: number;
    votedCount: number;
    notParticipatedCount: number;
    commentOnlyCount: number;
    noneSuitableCount: number;
    eligibleActiveMembers: number;
    participationRatePercent: number;
    updatedTodayBallotCount: number;
  }>;
}

function roundPercent1Decimal(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export function computeLiveDashboardKpis(params: {
  sources: LiveRoundFeedSource[];
  members: MemberRecord[];
  nowMs?: number;
}): LiveDashboardKpis {
  const { sources, members } = params;
  const nowMs = params.nowMs ?? Date.now();
  const activeMembers = members.filter((m) => m.active);
  const activeMemberIdSet = new Set(activeMembers.map((m) => m.memberId));
  const eligibleActiveMembers = activeMembers.length;

  const perRoundSummaries = sources.map(({ project, analytics }) => {
    const s = analytics.summary;
    const activeParticipatedInRound = analytics.matrixRows.filter(
      (r) => !r.isHiddenMember && r.participationState !== 'not_participated'
    ).length;
    const updatedToday = analytics.matrixRows.filter(
      (r) =>
        r.participationState !== 'not_participated' &&
        isSameHoChiMinhDay(r.updatedAtMs, nowMs)
    ).length;

    return {
      projectId: project.projectId,
      projectName: project.name,
      roundId: analytics.round.roundId,
      roundNumber: analytics.round.roundNumber,
      roundName: analytics.round.name,
      votingMethod: analytics.votingMethod,
      participatedCount: s.participatedCount,
      votedCount: s.votedCount,
      notParticipatedCount: s.notParticipatedCount,
      commentOnlyCount: s.commentOnlyCount,
      noneSuitableCount: s.noneSuitableCount,
      eligibleActiveMembers: s.activeMembersTotal,
      participationRatePercent: roundPercent1Decimal(
        activeParticipatedInRound,
        s.activeMembersTotal
      ),
      updatedTodayBallotCount: updatedToday,
    };
  });

  if (sources.length === 0) {
    return {
      isMultiRoundAggregated: false,
      openRoundCount: 0,
      eligibleActiveMembers,
      participatedCount: 0,
      votedCount: 0,
      notParticipatedCount: eligibleActiveMembers,
      commentOnlyCount: 0,
      noneSuitableCount: 0,
      participationRatePercent: 0,
      updatedTodayBallotCount: 0,
      totalBallotsCount: 0,
      perRoundSummaries: [],
    };
  }

  // Single-round scope: expose exact computeRoundAnalytics().summary values
  if (sources.length === 1) {
    const single = perRoundSummaries[0];
    return {
      isMultiRoundAggregated: false,
      openRoundCount: 1,
      eligibleActiveMembers: single.eligibleActiveMembers,
      participatedCount: single.participatedCount,
      votedCount: single.votedCount,
      notParticipatedCount: single.notParticipatedCount,
      commentOnlyCount: single.commentOnlyCount,
      noneSuitableCount: single.noneSuitableCount,
      participationRatePercent: single.participationRatePercent,
      updatedTodayBallotCount: single.updatedTodayBallotCount,
      totalBallotsCount: single.participatedCount,
      perRoundSummaries,
    };
  }

  // Multi-round ("All projects with open round") scope:
  // Aggregate distinct member participation across all open rounds AND retain per-round exact summaries.
  const participatedMemberIds = new Set<string>();
  const activeParticipatedMemberIds = new Set<string>();
  const votedMemberIds = new Set<string>();
  const commentOnlyMemberIds = new Set<string>();
  const noneSuitableMemberIds = new Set<string>();
  let totalBallotsCount = 0;
  let updatedTodayBallotCount = 0;

  for (const { analytics } of sources) {
    for (const row of analytics.matrixRows) {
      if (row.participationState === 'not_participated') continue;
      totalBallotsCount += 1;
      participatedMemberIds.add(row.memberId);
      if (activeMemberIdSet.has(row.memberId)) {
        activeParticipatedMemberIds.add(row.memberId);
      }
      if (row.participationState === 'voted') {
        votedMemberIds.add(row.memberId);
      } else if (row.participationState === 'comment_only') {
        commentOnlyMemberIds.add(row.memberId);
      } else if (row.participationState === 'none_suitable') {
        noneSuitableMemberIds.add(row.memberId);
      }
      if (isSameHoChiMinhDay(row.updatedAtMs, nowMs)) {
        updatedTodayBallotCount += 1;
      }
    }
  }

  // Classify exclusive fallback states for members who never voted in any open round
  const pureCommentOnlyCount = Array.from(commentOnlyMemberIds).filter(
    (id) => !votedMemberIds.has(id) && !noneSuitableMemberIds.has(id)
  ).length;
  const pureNoneSuitableCount = Array.from(noneSuitableMemberIds).filter(
    (id) => !votedMemberIds.has(id)
  ).length;

  const notParticipatedCount = Math.max(
    0,
    eligibleActiveMembers - activeParticipatedMemberIds.size
  );

  return {
    isMultiRoundAggregated: true,
    openRoundCount: sources.length,
    eligibleActiveMembers,
    participatedCount: participatedMemberIds.size,
    votedCount: votedMemberIds.size,
    notParticipatedCount,
    commentOnlyCount: pureCommentOnlyCount,
    noneSuitableCount: pureNoneSuitableCount,
    participationRatePercent: roundPercent1Decimal(
      activeParticipatedMemberIds.size,
      eligibleActiveMembers
    ),
    updatedTodayBallotCount,
    totalBallotsCount,
    perRoundSummaries,
  };
}

/**
 * Helper to sort VotingMatrixTable rows consistently without mutating the source array.
 */
export type MatrixSortMode = 'default' | 'latest_updated' | 'name_asc';

export function sortMatrixRows(
  rows: MatrixMemberRow[],
  sortMode: MatrixSortMode
): MatrixMemberRow[] {
  if (sortMode === 'default') return rows;
  const copy = [...rows];
  if (sortMode === 'name_asc') {
    copy.sort((a, b) => a.displayName.localeCompare(b.displayName, 'vi'));
    return copy;
  }
  // latest_updated: participated ballots with most recent updatedAtMs first, then not_participated
  copy.sort((a, b) => {
    const aHas = a.participationState !== 'not_participated' && a.updatedAtMs !== null;
    const bHas = b.participationState !== 'not_participated' && b.updatedAtMs !== null;
    if (aHas !== bHas) return aHas ? -1 : 1;
    const timeA = a.updatedAtMs ?? 0;
    const timeB = b.updatedAtMs ?? 0;
    if (timeB !== timeA) return timeB - timeA;
    return a.displayName.localeCompare(b.displayName, 'vi');
  });
  return copy;
}
