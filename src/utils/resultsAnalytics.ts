import type {
  BallotRecord,
  LogoOptionRecord,
  MemberRecord,
  ParticipationState,
  VotingMethod,
  VotingRoundRecord,
} from '../types';
import {
  resolveBallotEffectiveFavorite,
  type EffectiveFavoriteSource,
} from './votingMethodUpgrade';

export interface RoundSummaryMetrics {
  /** Total active members currently listed in the organization */
  activeMembersTotal: number;
  /** Unique members who submitted a ballot (voted + comment_only + none_suitable) */
  participatedCount: number;
  /** Members who selected or ranked >= 1 logo */
  votedCount: number;
  /** Members who submitted feedback only without voting or marking none_suitable */
  commentOnlyCount: number;
  /** Members who explicitly chose "Chưa có phương án phù hợp" */
  noneSuitableCount: number;
  /** Active members who have NOT submitted any ballot in this round */
  notParticipatedCount: number;
  /**
   * Denominator for support percentages:
   * votedCount + noneSuitableCount (explicitly excludes comment_only & not_participated).
   */
  supportDenominator: number;
  /** Percentage of supportDenominator who chose "Chưa có phương án phù hợp" */
  noneSuitablePercent: number;
  /** Total non-empty comment entries across logo comments + general comments */
  totalCommentsCount: number;
  /** Non-empty per-logo comment entries */
  logoCommentsCount: number;
  /** Non-empty general round comment entries */
  generalCommentsCount: number;
}

export interface OptionAnalyticsRow {
  option: LogoOptionRecord;
  /** Number of ballots selecting this logo (or placing it in Top 3) */
  supportCount: number;
  /** (supportCount / supportDenominator) * 100, or 0 when denominator === 0 */
  supportPercent: number;
  /** Competition rank (1, 1, 3...) based on primary metric (points for Top 3, supportCount otherwise). null when no votes */
  primaryRank: number | null;
  /** True when >= 2 options share the same primary metric value (when denominator > 0) */
  isPrimaryTied: boolean;
  /** Top 3 specific counts & 3-2-1 weighted points */
  rank1Count: number;
  rank2Count: number;
  rank3Count: number;
  totalPoints: number;
  /** Independent favorite metric for multiple_with_favorite (explicit + backward-compatible inferred) */
  favoriteCount: number;
  /** Favorites directly confirmed by members under multiple_with_favorite */
  explicitFavoriteCount: number;
  /** Favorites backward-compatibly interpreted from legacy single_choice ballots */
  inferredFavoriteCount: number;
  favoritePercent: number;
  /** Competition rank (1, 1, 3...) strictly based on favoriteCount. null when no votes */
  favoriteRank: number | null;
  /** True when >= 2 options share the same favoriteCount (when denominator > 0) */
  isFavoriteTied: boolean;
  /** Total per-logo comments left on this option (including from members who did not select it) */
  commentCount: number;
}

export interface MatrixCell {
  optionId: string;
  selected: boolean;
  isFavorite: boolean;
  /** Distinguishes explicitly confirmed favorite vs backward-compatibly inferred from legacy single_choice */
  favoriteSource: EffectiveFavoriteSource;
  /** 1, 2, or 3 for top_3_ranking; null otherwise */
  top3Rank: 1 | 2 | 3 | null;
  /** 3, 2, or 1 points for top_3_ranking; 0 otherwise */
  top3Points: number;
  comment: string;
}

export interface MatrixMemberRow {
  memberId: string;
  displayName: string;
  isHiddenMember: boolean;
  participationState: ParticipationState;
  /** Original votingMethod stored on this member's ballot (null if not_participated or unavailable) */
  ballotVotingMethod: VotingMethod | null;
  cellsByOptionId: Record<string, MatrixCell>;
  generalComment: string;
  logoCommentCount: number;
  totalCommentCount: number;
  submittedAtMs: number | null;
  updatedAtMs: number | null;
}

export type CommentSelectionContext =
  | 'selected'
  | 'favorite'
  | 'rank_1'
  | 'rank_2'
  | 'rank_3'
  | 'not_selected'
  | 'none_suitable'
  | 'comment_only';

export interface LogoFeedbackItem {
  id: string;
  optionId: string;
  optionCode: string;
  optionConceptName: string;
  memberId: string;
  memberName: string;
  participationState: ParticipationState;
  selectionContext: CommentSelectionContext;
  comment: string;
  updatedAtMs: number | null;
}

export interface LogoFeedbackGroup {
  option: LogoOptionRecord;
  items: LogoFeedbackItem[];
}

export interface GeneralFeedbackItem {
  id: string;
  memberId: string;
  memberName: string;
  participationState: ParticipationState;
  comment: string;
  updatedAtMs: number | null;
}

export interface MemberFeedbackGroup {
  memberId: string;
  memberName: string;
  participationState: ParticipationState;
  isHiddenMember: boolean;
  generalComment: string;
  logoComments: Array<{
    optionId: string;
    optionCode: string;
    optionConceptName: string;
    selectionContext: CommentSelectionContext;
    comment: string;
  }>;
  totalComments: number;
  updatedAtMs: number | null;
}

export interface RoundAnalyticsResult {
  round: VotingRoundRecord;
  votingMethod: VotingMethod;
  summary: RoundSummaryMetrics;
  /** Options in Admin's fixed display order, enriched with all computed metrics & ranks */
  optionsByFixedOrder: OptionAnalyticsRow[];
  /** Options sorted by primary ranking metric descending (tie-broken deterministically by Admin's sortOrder) */
  optionsByPrimaryRank: OptionAnalyticsRow[];
  /** Options sorted by favoriteCount descending (for multiple_with_favorite independent view) */
  optionsByFavoriteRank: OptionAnalyticsRow[];
  /** Sum of supportPercent across all options (can exceed 100% in multiple_choice / multiple_with_favorite) */
  sumOfSupportPercentages: number;
  /** Maximum primary score across options (for bar chart scaling) */
  maxSupportCount: number;
  maxTotalPoints: number;
  maxFavoriteCount: number;
  /** Transparency summary when a round contains mixed ballots from before and after a method expansion */
  mixedMethodStats: {
    legacySingleChoiceBallotCount: number;
    inferredFavoriteBallotCount: number;
    explicitFavoriteBallotCount: number;
  };
  /** Voting matrix rows: all active members + any hidden members who submitted a ballot */
  matrixRows: MatrixMemberRow[];
  /** Feedback grouped by logo option (only options with >= 1 comment, in fixed option order) */
  feedbackByLogo: LogoFeedbackGroup[];
  /** All per-logo feedback items flattened */
  allLogoFeedback: LogoFeedbackItem[];
  /** General round comments */
  generalFeedback: GeneralFeedbackItem[];
  /** Feedback grouped by member (members with >= 1 comment) */
  feedbackByMember: MemberFeedbackGroup[];
}

function roundPercent(numerator: number, denominator: number): number {
  if (denominator <= 0 || numerator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export function formatPercentVi(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0%';
  const rounded = Math.round(value * 10) / 10;
  if (Number.isInteger(rounded)) {
    return `${rounded}%`;
  }
  return `${rounded.toFixed(1).replace('.', ',')}%`;
}

/**
 * Standard competition ranking (1, 1, 3, 4...) with explicit tie detection.
 * Returns a map from optionId -> { rank, isTied }.
 */
function assignCompetitionRanks(
  entries: Array<{ optionId: string; value: number; fixedIndex: number }>,
  hasBallotsForRanking: boolean
): Map<string, { rank: number | null; isTied: boolean }> {
  const result = new Map<string, { rank: number | null; isTied: boolean }>();

  if (!hasBallotsForRanking || entries.length === 0) {
    for (const item of entries) {
      result.set(item.optionId, { rank: null, isTied: false });
    }
    return result;
  }

  const sorted = [...entries].sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    return a.fixedIndex - b.fixedIndex;
  });

  // Count frequency of each score to flag ties cleanly
  const valueCounts = new Map<number, number>();
  for (const item of sorted) {
    valueCounts.set(item.value, (valueCounts.get(item.value) ?? 0) + 1);
  }

  let currentRank = 1;
  for (let i = 0; i < sorted.length; i += 1) {
    const item = sorted[i];
    if (i > 0 && item.value < sorted[i - 1].value) {
      currentRank = i + 1;
    }
    const isTied = (valueCounts.get(item.value) ?? 0) > 1;
    result.set(item.optionId, { rank: currentRank, isTied });
  }

  return result;
}

function resolveCommentSelectionContext(
  ballot: BallotRecord,
  optionId: string,
  roundVotingMethod: VotingMethod
): CommentSelectionContext {
  if (ballot.participationState === 'comment_only') return 'comment_only';
  if (ballot.participationState === 'none_suitable') return 'none_suitable';

  if (roundVotingMethod === 'top_3_ranking') {
    if (ballot.top3Rankings[0] === optionId) return 'rank_1';
    if (ballot.top3Rankings[1] === optionId) return 'rank_2';
    if (ballot.top3Rankings[2] === optionId) return 'rank_3';
    return 'not_selected';
  }

  if (roundVotingMethod === 'multiple_with_favorite') {
    const resolvedFav = resolveBallotEffectiveFavorite(
      ballot,
      roundVotingMethod
    );
    if (resolvedFav.favoriteOptionId === optionId) {
      return 'favorite';
    }
  }

  if (ballot.selectedOptionIds.includes(optionId)) {
    return 'selected';
  }

  return 'not_selected';
}

/**
 * Pure, deterministic analytics engine for Stage 07.
 * Computes all KPI counts, method-specific rankings & ties, voting matrix, and feedback groups
 * strictly from real Firestore records without mutating inputs.
 */
export function computeRoundAnalytics(params: {
  round: VotingRoundRecord;
  options: LogoOptionRecord[];
  ballots: BallotRecord[];
  members: MemberRecord[];
}): RoundAnalyticsResult {
  const { round, options, ballots, members } = params;
  const votingMethod = round.votingMethod;

  // 1. Deduplicate ballots defensively by memberId (1 member — 1 round — 1 ballot)
  const ballotByMemberId = new Map<string, BallotRecord>();
  for (const ballot of ballots) {
    if (!ballot.memberId) continue;
    const existing = ballotByMemberId.get(ballot.memberId);
    if (
      !existing ||
      (ballot.updatedAtMs ?? 0) >= (existing.updatedAtMs ?? 0)
    ) {
      ballotByMemberId.set(ballot.memberId, ballot);
    }
  }
  const uniqueBallots = Array.from(ballotByMemberId.values());

  // 2. Build member lookup (preserving Admin's member sortOrder; always keeping latest displayName)
  const membersById = new Map<string, MemberRecord>();
  for (const m of members) {
    membersById.set(m.memberId, m);
  }

  const resolveMemberName = (memberId: string, fallbackName: string): string =>
    membersById.get(memberId)?.displayName || fallbackName || memberId;

  // 3. Determine included options (Admin's fixed order: active options + any hidden option historically referenced)
  const referencedOptionIds = new Set<string>();
  for (const ballot of uniqueBallots) {
    ballot.selectedOptionIds.forEach((id) => {
      if (id) referencedOptionIds.add(id);
    });
    if (ballot.favoriteOptionId) referencedOptionIds.add(ballot.favoriteOptionId);
    ballot.top3Rankings.forEach((id) => {
      if (id) referencedOptionIds.add(id);
    });
    Object.keys(ballot.logoComments || {}).forEach((id) => {
      if (id && (ballot.logoComments[id] ?? '').trim().length > 0) {
        referencedOptionIds.add(id);
      }
    });
  }

  const sortedOptions = [...options]
    .filter((opt) => opt.active || referencedOptionIds.has(opt.optionId))
    .sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      if (a.code.length !== b.code.length) return a.code.length - b.code.length;
      return a.code.localeCompare(b.code, 'en');
    });

  const optionById = new Map<string, LogoOptionRecord>(
    sortedOptions.map((opt) => [opt.optionId, opt])
  );
  const fixedIndexByOptionId = new Map<string, number>(
    sortedOptions.map((opt, idx) => [opt.optionId, idx])
  );

  // 4. Tally KPI summary counts
  let votedCount = 0;
  let commentOnlyCount = 0;
  let noneSuitableCount = 0;
  let logoCommentsCount = 0;
  let generalCommentsCount = 0;

  for (const ballot of uniqueBallots) {
    if (ballot.participationState === 'voted') votedCount += 1;
    else if (ballot.participationState === 'comment_only') commentOnlyCount += 1;
    else if (ballot.participationState === 'none_suitable') {
      noneSuitableCount += 1;
    }

    if (ballot.generalComment.trim().length > 0) {
      generalCommentsCount += 1;
    }

    for (const [optId, rawText] of Object.entries(ballot.logoComments || {})) {
      if (optionById.has(optId) && rawText.trim().length > 0) {
        logoCommentsCount += 1;
      }
    }
  }

  const activeMembers = members.filter((m) => m.active);
  const notParticipatedCount = activeMembers.filter(
    (m) => !ballotByMemberId.has(m.memberId)
  ).length;
  const participatedCount = uniqueBallots.length;
  const supportDenominator = votedCount + noneSuitableCount;
  const noneSuitablePercent = roundPercent(noneSuitableCount, supportDenominator);
  const totalCommentsCount = logoCommentsCount + generalCommentsCount;

  const summary: RoundSummaryMetrics = {
    activeMembersTotal: activeMembers.length,
    participatedCount,
    votedCount,
    commentOnlyCount,
    noneSuitableCount,
    notParticipatedCount,
    supportDenominator,
    noneSuitablePercent,
    totalCommentsCount,
    logoCommentsCount,
    generalCommentsCount,
  };

  // 5. Tally per-option metrics (each member has equal weight = 1; never drop ballots with older votingMethod)
  const supportCounts = new Map<string, number>();
  const rank1Counts = new Map<string, number>();
  const rank2Counts = new Map<string, number>();
  const rank3Counts = new Map<string, number>();
  const favoriteCounts = new Map<string, number>();
  const explicitFavoriteCounts = new Map<string, number>();
  const inferredFavoriteCounts = new Map<string, number>();
  const optionCommentCounts = new Map<string, number>();

  let legacySingleChoiceBallotCount = 0;
  let inferredFavoriteBallotCount = 0;
  let explicitFavoriteBallotCount = 0;

  for (const opt of sortedOptions) {
    supportCounts.set(opt.optionId, 0);
    rank1Counts.set(opt.optionId, 0);
    rank2Counts.set(opt.optionId, 0);
    rank3Counts.set(opt.optionId, 0);
    favoriteCounts.set(opt.optionId, 0);
    explicitFavoriteCounts.set(opt.optionId, 0);
    inferredFavoriteCounts.set(opt.optionId, 0);
    optionCommentCounts.set(opt.optionId, 0);
  }

  for (const ballot of uniqueBallots) {
    if (
      votingMethod !== 'single_choice' &&
      ballot.votingMethod === 'single_choice'
    ) {
      legacySingleChoiceBallotCount += 1;
    }

    // Count per-logo comments regardless of whether logo was selected
    for (const [optId, rawText] of Object.entries(ballot.logoComments || {})) {
      if (optionById.has(optId) && rawText.trim().length > 0) {
        optionCommentCounts.set(
          optId,
          (optionCommentCounts.get(optId) ?? 0) + 1
        );
      }
    }

    if (ballot.participationState !== 'voted') continue;

    if (votingMethod === 'top_3_ranking') {
      const seenInBallot = new Set<string>();
      const [r1, r2, r3] = ballot.top3Rankings;

      if (r1 && optionById.has(r1) && !seenInBallot.has(r1)) {
        seenInBallot.add(r1);
        rank1Counts.set(r1, (rank1Counts.get(r1) ?? 0) + 1);
        supportCounts.set(r1, (supportCounts.get(r1) ?? 0) + 1);
      }
      if (r2 && optionById.has(r2) && !seenInBallot.has(r2)) {
        seenInBallot.add(r2);
        rank2Counts.set(r2, (rank2Counts.get(r2) ?? 0) + 1);
        supportCounts.set(r2, (supportCounts.get(r2) ?? 0) + 1);
      }
      if (r3 && optionById.has(r3) && !seenInBallot.has(r3)) {
        seenInBallot.add(r3);
        rank3Counts.set(r3, (rank3Counts.get(r3) ?? 0) + 1);
        supportCounts.set(r3, (supportCounts.get(r3) ?? 0) + 1);
      }
    } else {
      const uniqueSelected = Array.from(new Set(ballot.selectedOptionIds));
      for (const optId of uniqueSelected) {
        if (optionById.has(optId)) {
          supportCounts.set(optId, (supportCounts.get(optId) ?? 0) + 1);
        }
      }

      if (votingMethod === 'multiple_with_favorite') {
        const resolvedFav = resolveBallotEffectiveFavorite(
          ballot,
          votingMethod
        );
        if (
          resolvedFav.favoriteOptionId &&
          optionById.has(resolvedFav.favoriteOptionId) &&
          uniqueSelected.includes(resolvedFav.favoriteOptionId)
        ) {
          favoriteCounts.set(
            resolvedFav.favoriteOptionId,
            (favoriteCounts.get(resolvedFav.favoriteOptionId) ?? 0) + 1
          );
          if (resolvedFav.source === 'inferred_legacy_single') {
            inferredFavoriteBallotCount += 1;
            inferredFavoriteCounts.set(
              resolvedFav.favoriteOptionId,
              (inferredFavoriteCounts.get(resolvedFav.favoriteOptionId) ?? 0) + 1
            );
          } else if (resolvedFav.source === 'explicit') {
            explicitFavoriteBallotCount += 1;
            explicitFavoriteCounts.set(
              resolvedFav.favoriteOptionId,
              (explicitFavoriteCounts.get(resolvedFav.favoriteOptionId) ?? 0) + 1
            );
          }
        }
      }
    }
  }

  // 6. Compute competition rankings (with ties)
  const hasBallotsForRanking = supportDenominator > 0;
  const primaryRankMap = assignCompetitionRanks(
    sortedOptions.map((opt, idx) => {
      const r1 = rank1Counts.get(opt.optionId) ?? 0;
      const r2 = rank2Counts.get(opt.optionId) ?? 0;
      const r3 = rank3Counts.get(opt.optionId) ?? 0;
      const totalPoints = r1 * 3 + r2 * 2 + r3 * 1;
      const value =
        votingMethod === 'top_3_ranking'
          ? totalPoints
          : (supportCounts.get(opt.optionId) ?? 0);
      return { optionId: opt.optionId, value, fixedIndex: idx };
    }),
    hasBallotsForRanking
  );

  const favoriteRankMap = assignCompetitionRanks(
    sortedOptions.map((opt, idx) => ({
      optionId: opt.optionId,
      value: favoriteCounts.get(opt.optionId) ?? 0,
      fixedIndex: idx,
    })),
    hasBallotsForRanking && votingMethod === 'multiple_with_favorite'
  );

  const optionsByFixedOrder: OptionAnalyticsRow[] = sortedOptions.map((opt) => {
    const supportCount = supportCounts.get(opt.optionId) ?? 0;
    const rank1Count = rank1Counts.get(opt.optionId) ?? 0;
    const rank2Count = rank2Counts.get(opt.optionId) ?? 0;
    const rank3Count = rank3Counts.get(opt.optionId) ?? 0;
    const totalPoints = rank1Count * 3 + rank2Count * 2 + rank3Count * 1;
    const favoriteCount = favoriteCounts.get(opt.optionId) ?? 0;
    const explicitFavoriteCount = explicitFavoriteCounts.get(opt.optionId) ?? 0;
    const inferredFavoriteCount = inferredFavoriteCounts.get(opt.optionId) ?? 0;

    const primaryInfo = primaryRankMap.get(opt.optionId) ?? {
      rank: null,
      isTied: false,
    };
    const favoriteInfo = favoriteRankMap.get(opt.optionId) ?? {
      rank: null,
      isTied: false,
    };

    return {
      option: opt,
      supportCount,
      supportPercent: roundPercent(supportCount, supportDenominator),
      primaryRank: primaryInfo.rank,
      isPrimaryTied: primaryInfo.isTied,
      rank1Count,
      rank2Count,
      rank3Count,
      totalPoints,
      favoriteCount,
      explicitFavoriteCount,
      inferredFavoriteCount,
      favoritePercent: roundPercent(favoriteCount, supportDenominator),
      favoriteRank: favoriteInfo.rank,
      isFavoriteTied: favoriteInfo.isTied,
      commentCount: optionCommentCounts.get(opt.optionId) ?? 0,
    };
  });

  const optionsByPrimaryRank = [...optionsByFixedOrder].sort((a, b) => {
    const scoreA =
      votingMethod === 'top_3_ranking' ? a.totalPoints : a.supportCount;
    const scoreB =
      votingMethod === 'top_3_ranking' ? b.totalPoints : b.supportCount;
    if (scoreB !== scoreA) return scoreB - scoreA;
    return (
      (fixedIndexByOptionId.get(a.option.optionId) ?? 0) -
      (fixedIndexByOptionId.get(b.option.optionId) ?? 0)
    );
  });

  const optionsByFavoriteRank = [...optionsByFixedOrder].sort((a, b) => {
    if (b.favoriteCount !== a.favoriteCount) {
      return b.favoriteCount - a.favoriteCount;
    }
    if (b.supportCount !== a.supportCount) {
      return b.supportCount - a.supportCount;
    }
    return (
      (fixedIndexByOptionId.get(a.option.optionId) ?? 0) -
      (fixedIndexByOptionId.get(b.option.optionId) ?? 0)
    );
  });

  const sumOfSupportPercentages =
    Math.round(
      optionsByFixedOrder.reduce((sum, row) => sum + row.supportPercent, 0) * 10
    ) / 10;
  const maxSupportCount = optionsByFixedOrder.reduce(
    (max, row) => Math.max(max, row.supportCount),
    0
  );
  const maxTotalPoints = optionsByFixedOrder.reduce(
    (max, row) => Math.max(max, row.totalPoints),
    0
  );
  const maxFavoriteCount = optionsByFixedOrder.reduce(
    (max, row) => Math.max(max, row.favoriteCount),
    0
  );

  // 7. Build Voting Matrix rows:
  // Include every active member + any hidden/orphan member who has a ballot in this round
  const matrixMemberEntries: Array<{
    memberId: string;
    displayName: string;
    isHiddenMember: boolean;
    ballot: BallotRecord | null;
  }> = [];
  const addedMemberIds = new Set<string>();

  for (const member of members) {
    const ballot = ballotByMemberId.get(member.memberId) ?? null;
    if (member.active || ballot !== null) {
      addedMemberIds.add(member.memberId);
      matrixMemberEntries.push({
        memberId: member.memberId,
        displayName: member.displayName,
        isHiddenMember: !member.active,
        ballot,
      });
    }
  }

  for (const ballot of uniqueBallots) {
    if (!addedMemberIds.has(ballot.memberId)) {
      addedMemberIds.add(ballot.memberId);
      matrixMemberEntries.push({
        memberId: ballot.memberId,
        displayName: ballot.memberName || ballot.memberId,
        isHiddenMember: true,
        ballot,
      });
    }
  }

  const matrixRows: MatrixMemberRow[] = matrixMemberEntries.map((entry) => {
    const { ballot } = entry;
    const participationState: ParticipationState = ballot
      ? ballot.participationState
      : 'not_participated';

    const cellsByOptionId: Record<string, MatrixCell> = {};
    let logoCommentCount = 0;

    const resolvedFavorite =
      ballot && ballot.participationState === 'voted'
        ? resolveBallotEffectiveFavorite(ballot, votingMethod)
        : { favoriteOptionId: '', source: 'none' as EffectiveFavoriteSource };

    for (const opt of sortedOptions) {
      const rawComment = ballot?.logoComments?.[opt.optionId]?.trim() ?? '';
      if (rawComment.length > 0) logoCommentCount += 1;

      let selected = false;
      let isFavorite = false;
      let favoriteSource: EffectiveFavoriteSource = 'none';
      let top3Rank: 1 | 2 | 3 | null = null;
      let top3Points = 0;

      if (ballot && ballot.participationState === 'voted') {
        if (votingMethod === 'top_3_ranking') {
          if (ballot.top3Rankings[0] === opt.optionId) {
            selected = true;
            top3Rank = 1;
            top3Points = 3;
          } else if (ballot.top3Rankings[1] === opt.optionId) {
            selected = true;
            top3Rank = 2;
            top3Points = 2;
          } else if (ballot.top3Rankings[2] === opt.optionId) {
            selected = true;
            top3Rank = 3;
            top3Points = 1;
          }
        } else {
          selected = ballot.selectedOptionIds.includes(opt.optionId);
          isFavorite =
            votingMethod === 'multiple_with_favorite' &&
            selected &&
            resolvedFavorite.favoriteOptionId === opt.optionId;
          favoriteSource = isFavorite ? resolvedFavorite.source : 'none';
        }
      }

      cellsByOptionId[opt.optionId] = {
        optionId: opt.optionId,
        selected,
        isFavorite,
        favoriteSource,
        top3Rank,
        top3Points,
        comment: rawComment,
      };
    }

    const generalComment = ballot?.generalComment.trim() ?? '';
    const totalCommentCount =
      logoCommentCount + (generalComment.length > 0 ? 1 : 0);

    return {
      memberId: entry.memberId,
      displayName: entry.displayName,
      isHiddenMember: entry.isHiddenMember,
      participationState,
      ballotVotingMethod: ballot?.votingMethod ?? null,
      cellsByOptionId,
      generalComment,
      logoCommentCount,
      totalCommentCount,
      submittedAtMs: ballot?.submittedAtMs ?? null,
      updatedAtMs: ballot?.updatedAtMs ?? null,
    };
  });

  // 8. Build Feedback Directories (by logo, by member, general)
  const feedbackByLogoMap = new Map<string, LogoFeedbackItem[]>();
  for (const opt of sortedOptions) {
    feedbackByLogoMap.set(opt.optionId, []);
  }

  const allLogoFeedback: LogoFeedbackItem[] = [];
  const generalFeedback: GeneralFeedbackItem[] = [];
  const feedbackByMember: MemberFeedbackGroup[] = [];

  for (const entry of matrixMemberEntries) {
    const { ballot } = entry;
    if (!ballot) continue;

    const memberName = resolveMemberName(ballot.memberId, ballot.memberName);
    const trimmedGeneral = ballot.generalComment.trim();
    const memberLogoComments: MemberFeedbackGroup['logoComments'] = [];

    if (trimmedGeneral.length > 0) {
      generalFeedback.push({
        id: `gen_${ballot.memberId}`,
        memberId: ballot.memberId,
        memberName,
        participationState: ballot.participationState,
        comment: trimmedGeneral,
        updatedAtMs: ballot.updatedAtMs,
      });
    }

    // Iterate in Admin's fixed option order for clean reading
    for (const opt of sortedOptions) {
      const trimmedComment = ballot.logoComments?.[opt.optionId]?.trim() ?? '';
      if (!trimmedComment) continue;

      const selectionContext = resolveCommentSelectionContext(
        ballot,
        opt.optionId,
        votingMethod
      );

      const item: LogoFeedbackItem = {
        id: `logo_${opt.optionId}_${ballot.memberId}`,
        optionId: opt.optionId,
        optionCode: opt.code,
        optionConceptName: opt.conceptName,
        memberId: ballot.memberId,
        memberName,
        participationState: ballot.participationState,
        selectionContext,
        comment: trimmedComment,
        updatedAtMs: ballot.updatedAtMs,
      };

      feedbackByLogoMap.get(opt.optionId)?.push(item);
      allLogoFeedback.push(item);
      memberLogoComments.push({
        optionId: opt.optionId,
        optionCode: opt.code,
        optionConceptName: opt.conceptName,
        selectionContext,
        comment: trimmedComment,
      });
    }

    const totalComments =
      memberLogoComments.length + (trimmedGeneral.length > 0 ? 1 : 0);
    if (totalComments > 0) {
      feedbackByMember.push({
        memberId: ballot.memberId,
        memberName,
        participationState: ballot.participationState,
        isHiddenMember: entry.isHiddenMember,
        generalComment: trimmedGeneral,
        logoComments: memberLogoComments,
        totalComments,
        updatedAtMs: ballot.updatedAtMs,
      });
    }
  }

  const feedbackByLogo: LogoFeedbackGroup[] = sortedOptions
    .map((opt) => ({
      option: opt,
      items: feedbackByLogoMap.get(opt.optionId) ?? [],
    }))
    .filter((group) => group.items.length > 0);

  return {
    round,
    votingMethod,
    summary,
    optionsByFixedOrder,
    optionsByPrimaryRank,
    optionsByFavoriteRank,
    sumOfSupportPercentages,
    maxSupportCount,
    maxTotalPoints,
    maxFavoriteCount,
    mixedMethodStats: {
      legacySingleChoiceBallotCount,
      inferredFavoriteBallotCount,
      explicitFavoriteBallotCount,
    },
    matrixRows,
    feedbackByLogo,
    allLogoFeedback,
    generalFeedback,
    feedbackByMember,
  };
}
