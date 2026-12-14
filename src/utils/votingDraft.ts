import type {
  BallotRecord,
  LogoOptionRecord,
  MemberRecord,
  ParticipationState,
  SubmittedParticipationState,
  VotingMethod,
  VotingRoundRecord,
} from '../types';
import {
  GENERAL_COMMENT_MAX,
  LOGO_COMMENT_MAX,
  MAX_LOGO_COMMENTS_PER_BALLOT,
} from './validation';
import { isCompatibleDraftMethodTransition } from './votingMethodUpgrade';

export const TOP3_POINTS = [3, 2, 1] as const;

export type Top3RankIndex = 0 | 1 | 2;

export interface VotingDraftState {
  version: 1;
  memberId: string;
  roundId: string;
  votingMethod: VotingMethod;
  /** True when member selects "Chưa có phương án phù hợp" (excludes all logo choices) */
  noneSelected: boolean;
  /** Used by single_choice, multiple_choice, multiple_with_favorite */
  selectedOptionIds: string[];
  /** Used by multiple_with_favorite (always cleared if option is deselected) */
  favoriteOptionId: string | null;
  /** Used by top_3_ranking: [Hạng 1 (3đ), Hạng 2 (2đ), Hạng 3 (1đ)] */
  top3Rankings: [string | null, string | null, string | null];
  /** Optional per-logo feedback keyed by optionId (allowed for ANY option, selected or unselected) */
  logoComments: Record<string, string>;
  /** Optional general feedback for the entire voting round */
  generalComment: string;
  updatedAtMs: number;
}

export interface DraftActionResult {
  draft: VotingDraftState;
  warning?: string;
}

export interface BallotSubmissionPayload {
  ballotId: string;
  projectId: string;
  roundId: string;
  memberId: string;
  memberName: string;
  ownerUid: string;
  votingMethod: VotingMethod;
  participationState: SubmittedParticipationState;
  noneSelected: boolean;
  selectedOptionIds: string[];
  favoriteOptionId: string;
  top3Rankings: [string, string, string];
  logoComments: Record<string, string>;
  generalComment: string;
  weight: 1;
}

export type BuildBallotPayloadResult =
  | { ok: true; payload: BallotSubmissionPayload }
  | { ok: false; error: string };

const STORAGE_PREFIX = 'drv_voting_draft_v1';

export function getVotingDraftStorageKey(
  memberId: string,
  roundId: string
): string {
  return `${STORAGE_PREFIX}:${memberId}:${roundId}`;
}

export function createEmptyVotingDraft(
  memberId: string,
  roundId: string,
  votingMethod: VotingMethod
): VotingDraftState {
  return {
    version: 1,
    memberId,
    roundId,
    votingMethod,
    noneSelected: false,
    selectedOptionIds: [],
    favoriteOptionId: null,
    top3Rankings: [null, null, null],
    logoComments: {},
    generalComment: '',
    updatedAtMs: Date.now(),
  };
}

/**
 * Mode 1 (single_choice), Mode 2 (multiple_choice), and Mode 4 (multiple_with_favorite)
 * option toggle logic.
 * - Excludes "Chưa có phương án phù hợp" automatically.
 * - Enforces single_choice max 1, or Admin maxSelections limit when configured.
 * - Automatically clears favoriteOptionId if the favorited option is deselected.
 * - Preserves all logoComments and generalComment.
 */
export function applyToggleOptionSelection(
  draft: VotingDraftState,
  optionId: string,
  votingMethod: VotingMethod,
  maxSelections: number | null
): DraftActionResult {
  if (votingMethod === 'top_3_ranking') {
    return { draft };
  }

  const alreadySelected = draft.selectedOptionIds.includes(optionId);

  if (votingMethod === 'single_choice') {
    if (alreadySelected) {
      return {
        draft: {
          ...draft,
          votingMethod,
          noneSelected: false,
          selectedOptionIds: [],
          favoriteOptionId: null,
          top3Rankings: [null, null, null],
          updatedAtMs: Date.now(),
        },
      };
    }

    return {
      draft: {
        ...draft,
        votingMethod,
        noneSelected: false,
        selectedOptionIds: [optionId],
        favoriteOptionId: null,
        top3Rankings: [null, null, null],
        updatedAtMs: Date.now(),
      },
    };
  }

  // multiple_choice OR multiple_with_favorite
  if (alreadySelected) {
    const nextSelected = draft.selectedOptionIds.filter((id) => id !== optionId);
    const nextFavorite =
      draft.favoriteOptionId === optionId ? null : draft.favoriteOptionId;
    return {
      draft: {
        ...draft,
        votingMethod,
        noneSelected: false,
        selectedOptionIds: nextSelected,
        favoriteOptionId: nextFavorite,
        top3Rankings: [null, null, null],
        updatedAtMs: Date.now(),
      },
    };
  }

  if (
    maxSelections !== null &&
    maxSelections >= 1 &&
    draft.selectedOptionIds.length >= maxSelections
  ) {
    return {
      draft,
      warning: `Vòng này cho phép chọn tối đa ${maxSelections} phương án. Hãy bỏ chọn một phương án trước khi chọn thêm.`,
    };
  }

  return {
    draft: {
      ...draft,
      votingMethod,
      noneSelected: false,
      selectedOptionIds: [...draft.selectedOptionIds, optionId],
      favoriteOptionId: draft.favoriteOptionId,
      top3Rankings: [null, null, null],
      updatedAtMs: Date.now(),
    },
  };
}

/**
 * Mode 3 (top_3_ranking): assigns or toggles an option at rank 1 (3đ), 2 (2đ), or 3 (1đ).
 * - Guarantees NO duplicate optionId across ranks (re-assigning moves it cleanly).
 * - Tapping the currently active rank on the same logo unassigns that rank.
 * - Allows ranking 1, 2, or 3 logos (not required to fill all 3).
 * - Automatically clears "Chưa có phương án phù hợp".
 */
export function applySetTop3Rank(
  draft: VotingDraftState,
  optionId: string,
  rankIndex: Top3RankIndex
): DraftActionResult {
  const nextRanks: [string | null, string | null, string | null] = [
    draft.top3Rankings[0],
    draft.top3Rankings[1],
    draft.top3Rankings[2],
  ];

  if (nextRanks[rankIndex] === optionId) {
    nextRanks[rankIndex] = null;
  } else {
    // Prevent duplicate logo across ranks
    for (let i = 0; i < 3; i += 1) {
      if (nextRanks[i] === optionId) {
        nextRanks[i] = null;
      }
    }
    nextRanks[rankIndex] = optionId;
  }

  return {
    draft: {
      ...draft,
      votingMethod: 'top_3_ranking',
      noneSelected: false,
      selectedOptionIds: [],
      favoriteOptionId: null,
      top3Rankings: nextRanks,
      updatedAtMs: Date.now(),
    },
  };
}

/**
 * Mode 4 (multiple_with_favorite): marks or unmarks one logo as "Ưu tiên nhất".
 * - If already favorite -> unmarks favorite (keeps option selected).
 * - If selected -> marks as the sole favorite.
 * - If not yet selected -> auto-selects (respecting maxSelections) and marks as favorite.
 */
export function applyToggleFavoriteOption(
  draft: VotingDraftState,
  optionId: string,
  maxSelections: number | null
): DraftActionResult {
  if (draft.favoriteOptionId === optionId) {
    return {
      draft: {
        ...draft,
        votingMethod: 'multiple_with_favorite',
        noneSelected: false,
        favoriteOptionId: null,
        updatedAtMs: Date.now(),
      },
    };
  }

  const isSelected = draft.selectedOptionIds.includes(optionId);
  if (!isSelected) {
    if (
      maxSelections !== null &&
      maxSelections >= 1 &&
      draft.selectedOptionIds.length >= maxSelections
    ) {
      return {
        draft,
        warning: `Vòng này cho phép chọn tối đa ${maxSelections} phương án. Hãy bỏ chọn một phương án trước khi đánh dấu ưu tiên thêm.`,
      };
    }
  }

  const nextSelected = isSelected
    ? draft.selectedOptionIds
    : [...draft.selectedOptionIds, optionId];

  return {
    draft: {
      ...draft,
      votingMethod: 'multiple_with_favorite',
      noneSelected: false,
      selectedOptionIds: nextSelected,
      favoriteOptionId: optionId,
      top3Rankings: [null, null, null],
      updatedAtMs: Date.now(),
    },
  };
}

/**
 * Toggles "Chưa có phương án phù hợp".
 * Mutually exclusive with all logo choices, rankings, and favorite state.
 * Preserves per-logo comments and general comment.
 */
export function applyToggleNoneSuitable(
  draft: VotingDraftState
): DraftActionResult {
  if (draft.noneSelected) {
    return {
      draft: {
        ...draft,
        noneSelected: false,
        updatedAtMs: Date.now(),
      },
    };
  }

  return {
    draft: {
      ...draft,
      noneSelected: true,
      selectedOptionIds: [],
      favoriteOptionId: null,
      top3Rankings: [null, null, null],
      updatedAtMs: Date.now(),
    },
  };
}

/**
 * Sets or clears an optional per-logo comment (works on BOTH selected and unselected logos).
 */
export function applySetLogoComment(
  draft: VotingDraftState,
  optionId: string,
  text: string
): VotingDraftState {
  const clipped = text.slice(0, LOGO_COMMENT_MAX);
  const nextComments = { ...draft.logoComments };

  if (clipped.length === 0) {
    delete nextComments[optionId];
  } else {
    nextComments[optionId] = clipped;
  }

  return {
    ...draft,
    logoComments: nextComments,
    updatedAtMs: Date.now(),
  };
}

/**
 * Sets or clears the optional general round comment.
 */
export function applySetGeneralComment(
  draft: VotingDraftState,
  text: string
): VotingDraftState {
  return {
    ...draft,
    generalComment: text.slice(0, GENERAL_COMMENT_MAX),
    updatedAtMs: Date.now(),
  };
}

function pruneLogoComments(
  logoComments: Record<string, string>,
  validOptionIds: Set<string>
): Record<string, string> {
  const cleaned: Record<string, string> = {};
  for (const [optId, rawText] of Object.entries(logoComments)) {
    if (validOptionIds.has(optId) && typeof rawText === 'string' && rawText.length > 0) {
      cleaned[optId] = rawText.slice(0, LOGO_COMMENT_MAX);
    }
  }
  return cleaned;
}

/**
 * Sanitizes a stored draft whenever live options, votingMethod, or maxSelections change.
 * Always preserves valid per-logo comments and generalComment.
 */
export function reconcileDraftWithRound(
  draft: VotingDraftState,
  validOptionIds: Set<string>,
  votingMethod: VotingMethod,
  maxSelections: number | null
): VotingDraftState {
  const cleanComments = pruneLogoComments(draft.logoComments ?? {}, validOptionIds);
  const cleanGeneral = (draft.generalComment ?? '').slice(0, GENERAL_COMMENT_MAX);

  if (draft.noneSelected) {
    return {
      ...draft,
      votingMethod,
      noneSelected: true,
      selectedOptionIds: [],
      favoriteOptionId: null,
      top3Rankings: [null, null, null],
      logoComments: cleanComments,
      generalComment: cleanGeneral,
    };
  }

  if (
    draft.votingMethod !== votingMethod &&
    !isCompatibleDraftMethodTransition(draft.votingMethod, votingMethod)
  ) {
    return {
      ...createEmptyVotingDraft(draft.memberId, draft.roundId, votingMethod),
      logoComments: cleanComments,
      generalComment: cleanGeneral,
    };
  }

  if (votingMethod === 'top_3_ranking') {
    const seen = new Set<string>();
    const cleanRanks: [string | null, string | null, string | null] = [
      null,
      null,
      null,
    ];
    for (let i = 0; i < 3; i += 1) {
      const id = draft.top3Rankings[i];
      if (id && validOptionIds.has(id) && !seen.has(id)) {
        seen.add(id);
        cleanRanks[i] = id;
      }
    }
    return {
      ...draft,
      votingMethod,
      selectedOptionIds: [],
      favoriteOptionId: null,
      top3Rankings: cleanRanks,
      logoComments: cleanComments,
      generalComment: cleanGeneral,
    };
  }

  const deduped: string[] = [];
  for (const id of draft.selectedOptionIds) {
    if (validOptionIds.has(id) && !deduped.includes(id)) {
      deduped.push(id);
    }
  }

  const capped =
    votingMethod === 'single_choice'
      ? deduped.slice(0, 1)
      : maxSelections !== null && maxSelections >= 1
        ? deduped.slice(0, maxSelections)
        : deduped;

  const inferredSingleFavorite =
    draft.votingMethod === 'single_choice' &&
    votingMethod === 'multiple_with_favorite' &&
    !draft.favoriteOptionId &&
    capped.length === 1
      ? capped[0]
      : null;

  const cleanFavorite =
    votingMethod === 'multiple_with_favorite' &&
    draft.favoriteOptionId &&
    capped.includes(draft.favoriteOptionId)
      ? draft.favoriteOptionId
      : inferredSingleFavorite;

  return {
    ...draft,
    votingMethod,
    selectedOptionIds: capped,
    favoriteOptionId: cleanFavorite,
    top3Rankings: [null, null, null],
    logoComments: cleanComments,
    generalComment: cleanGeneral,
  };
}

export function getOptionRankIndex(
  draft: VotingDraftState,
  optionId: string
): Top3RankIndex | null {
  for (let i = 0; i < 3; i += 1) {
    if (draft.top3Rankings[i] === optionId) {
      return i as Top3RankIndex;
    }
  }
  return null;
}

export function getDraftSelectedCount(draft: VotingDraftState): number {
  if (draft.noneSelected) return 0;
  if (draft.votingMethod === 'top_3_ranking') {
    return draft.top3Rankings.filter((id) => id !== null).length;
  }
  return draft.selectedOptionIds.length;
}

export function getTrimmedLogoComments(
  logoComments: Record<string, string>
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [optId, raw] of Object.entries(logoComments ?? {})) {
    const trimmed = raw.trim().slice(0, LOGO_COMMENT_MAX);
    if (trimmed.length > 0) {
      result[optId] = trimmed;
    }
  }
  return result;
}

export function getDraftCommentCounts(draft: VotingDraftState): {
  logoCommentCount: number;
  hasGeneralComment: boolean;
  totalCommentCount: number;
} {
  const trimmedLogo = getTrimmedLogoComments(draft.logoComments ?? {});
  const logoCommentCount = Object.keys(trimmedLogo).length;
  const hasGeneralComment = (draft.generalComment ?? '').trim().length > 0;
  return {
    logoCommentCount,
    hasGeneralComment,
    totalCommentCount: logoCommentCount + (hasGeneralComment ? 1 : 0),
  };
}

/**
 * Derives the exact participation status from the current draft:
 * - none_suitable: selected "Chưa có phương án phù hợp"
 * - voted: selected/ranked at least 1 logo option
 * - comment_only: no logo selected & not none_suitable, but has >= 1 per-logo or general comment
 * - not_participated: completely empty
 */
export function deriveParticipationState(
  draft: VotingDraftState
): ParticipationState {
  if (draft.noneSelected) {
    return 'none_suitable';
  }
  if (getDraftSelectedCount(draft) > 0) {
    return 'voted';
  }
  const { totalCommentCount } = getDraftCommentCounts(draft);
  if (totalCommentCount > 0) {
    return 'comment_only';
  }
  return 'not_participated';
}

export function hasAnyDraftSelection(draft: VotingDraftState): boolean {
  return draft.noneSelected || getDraftSelectedCount(draft) > 0;
}

export function hasAnyDraftContent(draft: VotingDraftState): boolean {
  return deriveParticipationState(draft) !== 'not_participated';
}

/**
 * Hydrates an editable VotingDraftState from a same-session submitted BallotRecord.
 * When a round was upgraded from single_choice -> multiple_with_favorite,
 * preserves the legacy single choice as pre-selected favorite ONLY for 'voted' ballots
 * (never for comment_only or none_suitable), without mutating the stored ballot doc.
 */
export function hydrateDraftFromBallot(
  ballot: BallotRecord,
  roundVotingMethod?: VotingMethod
): VotingDraftState {
  const effectiveMethod =
    roundVotingMethod &&
    isCompatibleDraftMethodTransition(ballot.votingMethod, roundVotingMethod)
      ? roundVotingMethod
      : ballot.votingMethod;

  const inferredLegacyFavorite =
    effectiveMethod === 'multiple_with_favorite' &&
    ballot.participationState === 'voted' &&
    ballot.votingMethod === 'single_choice' &&
    !ballot.favoriteOptionId &&
    ballot.selectedOptionIds.length === 1
      ? ballot.selectedOptionIds[0]
      : null;

  return {
    version: 1,
    memberId: ballot.memberId,
    roundId: ballot.roundId,
    votingMethod: effectiveMethod,
    noneSelected: ballot.noneSelected,
    selectedOptionIds: [...ballot.selectedOptionIds],
    favoriteOptionId: ballot.favoriteOptionId
      ? ballot.favoriteOptionId
      : inferredLegacyFavorite,
    top3Rankings: [
      ballot.top3Rankings[0] ? ballot.top3Rankings[0] : null,
      ballot.top3Rankings[1] ? ballot.top3Rankings[1] : null,
      ballot.top3Rankings[2] ? ballot.top3Rankings[2] : null,
    ],
    logoComments: { ...ballot.logoComments },
    generalComment: ballot.generalComment ?? '',
    updatedAtMs: ballot.updatedAtMs ?? Date.now(),
  };
}

/**
 * Builds and validates a strict Firestore ballot payload synced verbatim with firestore.rules.
 */
export function buildBallotSubmissionPayload(params: {
  draft: VotingDraftState;
  round: VotingRoundRecord;
  member: Pick<MemberRecord, 'memberId' | 'displayName'>;
  ownerUid: string;
  validOptionIds: Set<string>;
}): BuildBallotPayloadResult {
  const { draft, round, member, ownerUid, validOptionIds } = params;

  const reconciled = reconcileDraftWithRound(
    draft,
    validOptionIds,
    round.votingMethod,
    round.maxSelections
  );

  const participationState = deriveParticipationState(reconciled);
  if (participationState === 'not_participated') {
    return {
      ok: false,
      error:
        'Vui lòng chọn ít nhất 1 phương án, chọn "Chưa có phương án phù hợp", hoặc nhập góp ý trước khi gửi.',
    };
  }

  const trimmedLogoComments = getTrimmedLogoComments(reconciled.logoComments);
  if (Object.keys(trimmedLogoComments).length > MAX_LOGO_COMMENTS_PER_BALLOT) {
    return {
      ok: false,
      error: `Tối đa ${MAX_LOGO_COMMENTS_PER_BALLOT} góp ý riêng từng logo trong một phiếu.`,
    };
  }

  const trimmedGeneralComment = reconciled.generalComment
    .trim()
    .slice(0, GENERAL_COMMENT_MAX);

  const top3Rankings: [string, string, string] =
    participationState === 'voted' && round.votingMethod === 'top_3_ranking'
      ? [
          reconciled.top3Rankings[0] ?? '',
          reconciled.top3Rankings[1] ?? '',
          reconciled.top3Rankings[2] ?? '',
        ]
      : ['', '', ''];

  const selectedOptionIds =
    participationState === 'voted' && round.votingMethod !== 'top_3_ranking'
      ? [...reconciled.selectedOptionIds]
      : [];

  const favoriteOptionId =
    participationState === 'voted' &&
    round.votingMethod === 'multiple_with_favorite' &&
    reconciled.favoriteOptionId &&
    selectedOptionIds.includes(reconciled.favoriteOptionId)
      ? reconciled.favoriteOptionId
      : '';

  return {
    ok: true,
    payload: {
      ballotId: `${round.roundId}__${member.memberId}`,
      projectId: round.projectId,
      roundId: round.roundId,
      memberId: member.memberId,
      memberName: member.displayName,
      ownerUid,
      votingMethod: round.votingMethod,
      participationState,
      noneSelected: participationState === 'none_suitable',
      selectedOptionIds,
      favoriteOptionId,
      top3Rankings,
      logoComments: trimmedLogoComments,
      generalComment: trimmedGeneralComment,
      weight: 1,
    },
  };
}

export function getVotingMethodInstructionLine(
  votingMethod: VotingMethod,
  maxSelections: number | null
): string {
  switch (votingMethod) {
    case 'single_choice':
      return 'Chọn tối đa 1 phương án logo bạn đánh giá phù hợp nhất (nhiều ảnh của cùng phương án chỉ tính là 1 logo).';
    case 'multiple_choice':
      return maxSelections !== null
        ? `Bạn có thể chọn tối đa ${maxSelections} phương án logo phù hợp (nhiều ảnh của cùng phương án chỉ tính là 1 logo).`
        : 'Bạn có thể chọn nhiều phương án logo phù hợp, không giới hạn số lượng.';
    case 'top_3_ranking':
      return 'Xếp hạng tối đa 3 phương án theo mức độ yêu thích: Hạng 1 (3 điểm), Hạng 2 (2 điểm), Hạng 3 (1 điểm) — không bắt buộc chọn đủ 3.';
    case 'multiple_with_favorite':
      return maxSelections !== null
        ? `Chọn tối đa ${maxSelections} phương án phù hợp và có thể đánh dấu thêm 1 phương án “Ưu tiên nhất”.`
        : 'Chọn nhiều phương án phù hợp và có thể đánh dấu thêm 1 phương án “Ưu tiên nhất”.';
  }
}

export function buildDraftSelectionLabels(
  draft: VotingDraftState,
  options: LogoOptionRecord[]
): string[] {
  const byId = new Map(options.map((opt) => [opt.optionId, opt]));

  if (draft.noneSelected) {
    return ['Chưa có phương án phù hợp'];
  }

  if (draft.votingMethod === 'top_3_ranking') {
    const labels: string[] = [];
    draft.top3Rankings.forEach((optId, idx) => {
      if (!optId) return;
      const opt = byId.get(optId);
      if (!opt) return;
      labels.push(`Hạng ${idx + 1} (${TOP3_POINTS[idx]}đ): ${opt.code}`);
    });
    return labels;
  }

  return draft.selectedOptionIds
    .map((id) => {
      const opt = byId.get(id);
      if (!opt) return null;
      if (
        draft.votingMethod === 'multiple_with_favorite' &&
        draft.favoriteOptionId === id
      ) {
        return `${opt.code} (Ưu tiên nhất)`;
      }
      return opt.code;
    })
    .filter((label): label is string => label !== null);
}

export function loadVotingDraft(
  memberId: string,
  roundId: string,
  votingMethod: VotingMethod
): VotingDraftState {
  const fallback = createEmptyVotingDraft(memberId, roundId, votingMethod);
  if (typeof window === 'undefined' || !memberId || !roundId) {
    return fallback;
  }

  try {
    const raw = window.localStorage.getItem(
      getVotingDraftStorageKey(memberId, roundId)
    );
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<VotingDraftState>;
    if (!parsed || parsed.version !== 1) return fallback;

    const top3: [string | null, string | null, string | null] =
      Array.isArray(parsed.top3Rankings) && parsed.top3Rankings.length === 3
        ? [
            typeof parsed.top3Rankings[0] === 'string'
              ? parsed.top3Rankings[0]
              : null,
            typeof parsed.top3Rankings[1] === 'string'
              ? parsed.top3Rankings[1]
              : null,
            typeof parsed.top3Rankings[2] === 'string'
              ? parsed.top3Rankings[2]
              : null,
          ]
        : [null, null, null];

    const selected = Array.isArray(parsed.selectedOptionIds)
      ? parsed.selectedOptionIds.filter(
          (item): item is string => typeof item === 'string' && item.length > 0
        )
      : [];

    const logoComments: Record<string, string> = {};
    if (parsed.logoComments && typeof parsed.logoComments === 'object') {
      for (const [k, v] of Object.entries(parsed.logoComments)) {
        if (typeof k === 'string' && typeof v === 'string' && v.length > 0) {
          logoComments[k] = v.slice(0, LOGO_COMMENT_MAX);
        }
      }
    }

    return {
      version: 1,
      memberId,
      roundId,
      votingMethod: parsed.votingMethod ?? votingMethod,
      noneSelected: Boolean(parsed.noneSelected),
      selectedOptionIds: selected,
      favoriteOptionId:
        typeof parsed.favoriteOptionId === 'string'
          ? parsed.favoriteOptionId
          : null,
      top3Rankings: top3,
      logoComments,
      generalComment:
        typeof parsed.generalComment === 'string'
          ? parsed.generalComment.slice(0, GENERAL_COMMENT_MAX)
          : '',
      updatedAtMs:
        typeof parsed.updatedAtMs === 'number'
          ? parsed.updatedAtMs
          : Date.now(),
    };
  } catch {
    return fallback;
  }
}

export function saveVotingDraft(draft: VotingDraftState): void {
  if (typeof window === 'undefined' || !draft.memberId || !draft.roundId) {
    return;
  }
  try {
    window.localStorage.setItem(
      getVotingDraftStorageKey(draft.memberId, draft.roundId),
      JSON.stringify(draft)
    );
  } catch {
    // Ignore storage quota / private mode errors gracefully
  }
}

export function clearVotingDraft(memberId: string, roundId: string): void {
  if (typeof window === 'undefined' || !memberId || !roundId) {
    return;
  }
  try {
    window.localStorage.removeItem(getVotingDraftStorageKey(memberId, roundId));
  } catch {
    // Ignore storage errors gracefully
  }
}
