import type {
  BallotRecord,
  VotingMethod,
  VotingMethodChangeEntry,
  VotingRoundRecord,
} from '../types';

export type EffectiveFavoriteSource =
  | 'none'
  | 'explicit'
  | 'inferred_legacy_single';

export interface EffectiveFavoriteResolution {
  favoriteOptionId: string;
  source: EffectiveFavoriteSource;
}

export interface MethodUpgradeValidationResult {
  allowed: boolean;
  isMethodOrLimitChange: boolean;
  isMethodChange: boolean;
  isLimitIncrease: boolean;
  reason?: string;
}

/**
 * Returns the compatible voting methods selectable in the Admin UI when a round
 * already has responses (hasResponses === true).
 *
 * Allowed expansions (only while round.status === 'open'):
 * - single_choice -> single_choice | multiple_choice | multiple_with_favorite
 * - multiple_choice -> multiple_choice (limit increase only)
 * - multiple_with_favorite -> multiple_with_favorite (limit increase only)
 * - top_3_ranking -> top_3_ranking (locked)
 */
export function getCompatiblePostResponseMethods(
  round: Pick<VotingRoundRecord, 'votingMethod' | 'status' | 'hasResponses'>
): VotingMethod[] {
  if (!round.hasResponses) {
    return [
      'single_choice',
      'multiple_choice',
      'top_3_ranking',
      'multiple_with_favorite',
    ];
  }
  if (round.status !== 'open') {
    return [round.votingMethod];
  }
  if (round.votingMethod === 'single_choice') {
    return ['single_choice', 'multiple_choice', 'multiple_with_favorite'];
  }
  return [round.votingMethod];
}

/**
 * Returns true if the Admin can perform ANY compatible method or limit expansion
 * on a round that already has responses.
 */
export function canExpandRoundVotingConfig(
  round: Pick<
    VotingRoundRecord,
    'votingMethod' | 'maxSelections' | 'status' | 'hasResponses'
  >
): boolean {
  if (!round.hasResponses || round.status !== 'open') return false;
  if (round.votingMethod === 'single_choice') return true;
  if (
    (round.votingMethod === 'multiple_choice' ||
      round.votingMethod === 'multiple_with_favorite') &&
    round.maxSelections !== null
  ) {
    return true;
  }
  return false;
}

/**
 * Validates whether transitioning from (prevMethod, prevMax) to (nextMethod, nextMax)
 * is compatible when round.hasResponses === true.
 * Mirrors isCompatiblePostResponseMethodUpgrade() in firestore.rules verbatim.
 */
export function validatePostResponseMethodUpgrade(params: {
  roundStatus: VotingRoundRecord['status'];
  prevMethod: VotingMethod;
  prevMaxSelections: number | null;
  nextMethod: VotingMethod;
  nextMaxSelections: number | null;
}): MethodUpgradeValidationResult {
  const {
    roundStatus,
    prevMethod,
    prevMaxSelections,
    nextMethod,
    nextMaxSelections,
  } = params;

  const isMethodChange = nextMethod !== prevMethod;
  const normalizedPrevMax =
    prevMethod === 'multiple_choice' || prevMethod === 'multiple_with_favorite'
      ? prevMaxSelections
      : null;
  const normalizedNextMax =
    nextMethod === 'multiple_choice' || nextMethod === 'multiple_with_favorite'
      ? nextMaxSelections
      : null;

  const isMaxChange = normalizedNextMax !== normalizedPrevMax;
  const isMethodOrLimitChange = isMethodChange || isMaxChange;

  if (!isMethodOrLimitChange) {
    return {
      allowed: true,
      isMethodOrLimitChange: false,
      isMethodChange: false,
      isLimitIncrease: false,
    };
  }

  if (roundStatus !== 'open') {
    return {
      allowed: false,
      isMethodOrLimitChange: true,
      isMethodChange,
      isLimitIncrease: false,
      reason:
        'Chỉ có thể mở rộng phương thức hoặc giới hạn lựa chọn khi vòng đang mở bình chọn.',
    };
  }

  if (
    normalizedNextMax !== null &&
    (!Number.isInteger(normalizedNextMax) ||
      normalizedNextMax < 1 ||
      normalizedNextMax > 50)
  ) {
    return {
      allowed: false,
      isMethodOrLimitChange: true,
      isMethodChange,
      isLimitIncrease: false,
      reason:
        'Giới hạn số logo được chọn phải là số nguyên từ 1 đến 50 (hoặc để trống nếu không giới hạn).',
    };
  }

  // Case 1: single_choice -> multiple_choice OR multiple_with_favorite
  if (
    prevMethod === 'single_choice' &&
    (nextMethod === 'multiple_choice' || nextMethod === 'multiple_with_favorite')
  ) {
    return {
      allowed: true,
      isMethodOrLimitChange: true,
      isMethodChange: true,
      isLimitIncrease: false,
    };
  }

  // Case 2: Same multiple-choice method -> strictly increasing maxSelections (or removing cap -> null)
  if (
    !isMethodChange &&
    (prevMethod === 'multiple_choice' ||
      prevMethod === 'multiple_with_favorite')
  ) {
    if (normalizedPrevMax === null) {
      return {
        allowed: false,
        isMethodOrLimitChange: true,
        isMethodChange: false,
        isLimitIncrease: false,
        reason:
          'Vòng đang không giới hạn số lượng chọn nên không thể đặt giới hạn thấp hơn sau khi đã có phiếu.',
      };
    }
    if (normalizedNextMax === null || normalizedNextMax > normalizedPrevMax) {
      return {
        allowed: true,
        isMethodOrLimitChange: true,
        isMethodChange: false,
        isLimitIncrease: true,
      };
    }
    return {
      allowed: false,
      isMethodOrLimitChange: true,
      isMethodChange: false,
      isLimitIncrease: false,
      reason: `Giới hạn mới phải lớn hơn giới hạn hiện tại (${normalizedPrevMax}) hoặc để trống (không giới hạn) để không làm mất lựa chọn trong phiếu cũ.`,
    };
  }

  return {
    allowed: false,
    isMethodOrLimitChange: true,
    isMethodChange,
    isLimitIncrease: false,
    reason:
      'Không hỗ trợ chuyển đổi ngược hoặc chuyển sang phương thức không tương thích sau khi vòng đã có phiếu. Hãy nhân bản sang vòng mới nếu cần đổi hoàn toàn.',
  };
}

/**
 * Backward-compatible interpretation of a ballot's "Ưu tiên nhất" choice
 * WITHOUT mutating the stored ballot document.
 *
 * Rules:
 * - Only applies when roundVotingMethod === 'multiple_with_favorite' and ballot.participationState === 'voted'.
 * - comment_only and none_suitable ballots NEVER receive an inferred favorite.
 * - If the ballot explicitly recorded favoriteOptionId (and it is in selectedOptionIds), returns source: 'explicit'.
 * - If the ballot was submitted under legacy 'single_choice' with exactly 1 selected option,
 *   interprets that single selection as favorite with source: 'inferred_legacy_single'.
 */
export function resolveBallotEffectiveFavorite(
  ballot: Pick<
    BallotRecord,
    'votingMethod' | 'participationState' | 'selectedOptionIds' | 'favoriteOptionId'
  >,
  roundVotingMethod: VotingMethod
): EffectiveFavoriteResolution {
  if (
    roundVotingMethod !== 'multiple_with_favorite' ||
    ballot.participationState !== 'voted'
  ) {
    return { favoriteOptionId: '', source: 'none' };
  }

  const uniqueSelected = Array.from(
    new Set(ballot.selectedOptionIds.filter(Boolean))
  );

  if (
    ballot.favoriteOptionId &&
    uniqueSelected.includes(ballot.favoriteOptionId)
  ) {
    return {
      favoriteOptionId: ballot.favoriteOptionId,
      source: 'explicit',
    };
  }

  if (ballot.votingMethod === 'single_choice' && uniqueSelected.length === 1) {
    return {
      favoriteOptionId: uniqueSelected[0],
      source: 'inferred_legacy_single',
    };
  }

  return { favoriteOptionId: '', source: 'none' };
}

/**
 * True if a member submitted their ballot BEFORE the latest voting method / limit expansion.
 */
export function hasVotingMethodExpandedSinceLastVote(
  round: Pick<VotingRoundRecord, 'votingMethodChangedAtMs'>,
  memberLastUpdatedAtMs: number | null
): boolean {
  if (!memberLastUpdatedAtMs || !round.votingMethodChangedAtMs) {
    return false;
  }
  return round.votingMethodChangedAtMs > memberLastUpdatedAtMs;
}

/**
 * Checks whether a draft's previous method can safely carry its selections into targetMethod.
 */
export function isCompatibleDraftMethodTransition(
  fromMethod: VotingMethod,
  toMethod: VotingMethod
): boolean {
  if (fromMethod === toMethod) return true;
  if (
    fromMethod === 'single_choice' &&
    (toMethod === 'multiple_choice' || toMethod === 'multiple_with_favorite')
  ) {
    return true;
  }
  if (
    fromMethod === 'multiple_choice' &&
    toMethod === 'multiple_with_favorite'
  ) {
    return true;
  }
  return false;
}

export function getLatestMethodChangeEntry(
  round: Pick<VotingRoundRecord, 'votingMethodHistory'>
): VotingMethodChangeEntry | null {
  if (!round.votingMethodHistory || round.votingMethodHistory.length === 0) {
    return null;
  }
  return round.votingMethodHistory[round.votingMethodHistory.length - 1] ?? null;
}
