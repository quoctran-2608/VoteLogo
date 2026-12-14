export type AppRoute =
  | { area: 'member'; page: 'select-name' }
  | { area: 'member'; page: 'projects' }
  | { area: 'member'; page: 'gallery'; projectSlug: string }
  | { area: 'member'; page: 'results'; projectSlug?: string }
  | { area: 'admin'; page: 'overview' }
  | { area: 'admin'; page: 'projects' }
  | { area: 'admin'; page: 'results-feedback' }
  | { area: 'admin'; page: 'members' };

export type ProjectStatus = 'open' | 'draft' | 'closed' | 'archived';

export type VotingMethod =
  | 'single_choice'
  | 'multiple_choice'
  | 'top_3_ranking'
  | 'multiple_with_favorite';

export type RoundStatus = 'draft' | 'gallery' | 'open' | 'closed' | 'cancelled';

export type PublishMode = 'private' | 'summary' | 'detailed';

export type ApprovalStatus = 'undecided' | 'approved' | 'revision_requested';

export type ParticipationState =
  | 'not_participated'
  | 'comment_only'
  | 'none_suitable'
  | 'voted';

export type SubmittedParticipationState = Exclude<
  ParticipationState,
  'not_participated'
>;

/** Authority design approval decision recorded manually by Admin (never auto-selected) */
export interface DesignApprovalDecision {
  status: ApprovalStatus;
  approvedOptionId: string;
  approvedOptionCode: string;
  approvedOptionName: string;
  version: string;
  approverName: string;
  decisionDate: string;
  reason: string;
  updatedByUid: string;
  updatedAtMs: number;
}

/** Real Firestore entity: /members/{memberId} */
export interface MemberRecord {
  memberId: string;
  displayName: string;
  normalizedName: string;
  isPreset: boolean;
  sortOrder: number | null;
  active: boolean;
  createdByUid: string;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

export type MemberRequestStatus = 'pending' | 'approved' | 'rejected';

/** Real Firestore entity: /memberRequests/{requestUid} (1 document per Firebase UID) */
export interface MemberRequestRecord {
  requestId: string;
  requesterUid: string;
  requestedName: string;
  normalizedName: string;
  foldedName: string;
  status: MemberRequestStatus;
  attemptCount: number;
  approvedMemberId: string;
  reviewedByUid: string;
  reviewedAtMs: number | null;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

/** Real Firestore entity: /appConfig/member_registration */
export interface MemberRegistrationConfig {
  allowNewRequests: boolean;
  cooldownSeconds: number;
  updatedByUid: string;
  updatedAtMs: number | null;
}

/** Real Firestore entity: /projects/{projectId} */
export interface ProjectRecord {
  projectId: string;
  slug: string;
  name: string;
  subtitle: string;
  description: string;
  roundLabel: string;
  status: ProjectStatus;
  isPublished: boolean;
  sortOrder: number;
  active: boolean;
  coverImageUrl: string;
  logoCount: number;
  openRoundId: string;
  openRoundName: string;
  openRoundMethod: VotingMethod | '';
  roundCount: number;
  createdByUid: string;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

/** Minimal audit metadata entry recorded when Admin expands voting method/limit after responses */
export interface VotingMethodChangeEntry {
  fromMethod: VotingMethod;
  toMethod: VotingMethod;
  fromMaxSelections: number | null;
  toMaxSelections: number | null;
  changedByUid: string;
  changedAtMs: number;
}

/** Real Firestore entity: /projects/{projectId}/rounds/{roundId} */
export interface VotingRoundRecord {
  roundId: string;
  projectId: string;
  roundNumber: number;
  name: string;
  instructions: string;
  votingMethod: VotingMethod;
  /** Optional selection cap for multiple_choice / multiple_with_favorite (null = unlimited) */
  maxSelections: number | null;
  status: RoundStatus;
  deadlineAtMs: number | null;
  validOptionCount: number;
  /** Active valid option IDs synced for O(1) ballot validation in Security Rules */
  activeOptionIds: string[];
  /** One-way lock flag flipped atomically on the first ballot submission */
  hasResponses: boolean;
  /** Member ID whose first ballot flipped hasResponses */
  firstBallotMemberId: string;
  clonedFromRoundId: string;
  openedAtMs: number | null;
  closedAtMs: number | null;
  /** Result visibility mode: private (default), summary, or detailed (closed rounds only) */
  publishMode: PublishMode;
  publishedAtMs: number | null;
  /** Server timestamp when Admin added a new option during an open round with responses */
  lastContentUpdatedAtMs: number | null;
  /** Server timestamp when Admin compatibly expanded votingMethod or maxSelections after responses */
  votingMethodChangedAtMs: number | null;
  /** Bounded audit history (<= 10) of post-response compatible voting method/limit expansions */
  votingMethodHistory: VotingMethodChangeEntry[];
  /** Authority design approval decision recorded by Admin */
  approval: DesignApprovalDecision | null;
  createdByUid: string;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

/** Image asset metadata stored inside LogoOptionRecord.images[] (<= 20 per option) */
export interface OptionImageAsset {
  id: string;
  secureUrl: string;
  publicId: string;
  version: number;
  width: number;
  height: number;
  bytes: number;
  format: 'png' | 'jpg' | 'jpeg' | 'webp';
  caption: string;
  isCover: boolean;
  sortOrder: number;
  createdAtMs?: number;
  /** True when appended by Admin after the voting round already received responses */
  addedAfterResponses?: boolean;
}

/** Real Firestore entity: /projects/{projectId}/rounds/{roundId}/options/{optionId} */
export interface LogoOptionRecord {
  optionId: string;
  projectId: string;
  roundId: string;
  /** Immutable fixed letter code: A, B, C... */
  code: string;
  conceptName: string;
  description: string;
  coverImageUrl: string;
  coverPublicId: string;
  images: OptionImageAsset[];
  imageCount: number;
  /** Content-bound "${id}|${publicId}|${secureUrl}" keys used by Security Rules to prevent image replacement */
  imageKeys: string[];
  /** Server timestamp when Admin last appended supplemental image(s) after responses existed */
  lastImageAddedAtMs: number | null;
  sortOrder: number;
  active: boolean;
  clonedFromOptionId: string;
  createdByUid: string;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

/** Real Firestore entity: /projects/{projectId}/rounds/{roundId}/ballots/{memberId} */
export interface BallotRecord {
  /** Deterministic composite ID: `${roundId}__${memberId}` */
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
  /** Equal weight fixed at 1 for every member */
  weight: 1;
  submittedAtMs: number | null;
  updatedAtMs: number | null;
}

/** Real Firestore entity: /projects/{projectId}/rounds/{roundId}/participationStatus/{memberId} */
export interface ParticipationStatusRecord {
  memberId: string;
  roundId: string;
  projectId: string;
  memberName: string;
  status: SubmittedParticipationState;
  sessionOwnerUid: string;
  updatedAtMs: number | null;
}

/** Aggregated option row stored inside publishedResults/summary (ZERO member identity or comments) */
export interface PublishedOptionStat {
  optionId: string;
  code: string;
  conceptName: string;
  coverImageUrl: string;
  sortOrder: number;
  active: boolean;
  supportCount: number;
  supportPercent: number;
  primaryRank: number | null;
  isPrimaryTied: boolean;
  rank1Count: number;
  rank2Count: number;
  rank3Count: number;
  totalPoints: number;
  favoriteCount: number;
  favoritePercent: number;
  favoriteRank: number | null;
  isFavoriteTied: boolean;
  commentCount: number;
}

/** Real Firestore entity: /projects/{projectId}/rounds/{roundId}/publishedResults/summary */
export interface PublishedResultsSummaryRecord {
  docType: 'summary';
  projectId: string;
  roundId: string;
  roundNumber: number;
  roundName: string;
  votingMethod: VotingMethod;
  maxSelections: number | null;
  publishMode: PublishMode;
  summary: {
    activeMembersTotal: number;
    participatedCount: number;
    votedCount: number;
    commentOnlyCount: number;
    noneSuitableCount: number;
    notParticipatedCount: number;
    supportDenominator: number;
    noneSuitablePercent: number;
    totalCommentsCount: number;
    logoCommentsCount: number;
    generalCommentsCount: number;
  };
  sumOfSupportPercentages: number;
  maxSupportCount: number;
  maxTotalPoints: number;
  maxFavoriteCount: number;
  options: PublishedOptionStat[];
  approval: DesignApprovalDecision | null;
  publishedByUid: string;
  publishedAtMs: number | null;
  updatedAtMs: number | null;
}

/** Sanitized member voting row stored inside publishedResults/detailed (no ownerUid) */
export interface PublishedMatrixRow {
  memberId: string;
  displayName: string;
  isHiddenMember: boolean;
  participationState: ParticipationState;
  selectedOptionIds: string[];
  favoriteOptionId: string;
  top3Rankings: [string, string, string];
  logoComments: Record<string, string>;
  generalComment: string;
  totalCommentCount: number;
  updatedAtMs: number | null;
}

export interface PublishedLogoFeedback {
  id: string;
  optionId: string;
  optionCode: string;
  optionConceptName: string;
  memberId: string;
  memberName: string;
  participationState: ParticipationState;
  selectionContext:
    | 'selected'
    | 'favorite'
    | 'rank_1'
    | 'rank_2'
    | 'rank_3'
    | 'not_selected'
    | 'none_suitable'
    | 'comment_only';
  comment: string;
  updatedAtMs: number | null;
}

export interface PublishedGeneralFeedback {
  id: string;
  memberId: string;
  memberName: string;
  participationState: ParticipationState;
  comment: string;
  updatedAtMs: number | null;
}

/** Real Firestore entity: /projects/{projectId}/rounds/{roundId}/publishedResults/detailed */
export interface PublishedResultsDetailedRecord {
  docType: 'detailed';
  projectId: string;
  roundId: string;
  publishMode: 'detailed';
  matrixRows: PublishedMatrixRow[];
  logoFeedback: PublishedLogoFeedback[];
  generalFeedback: PublishedGeneralFeedback[];
  publishedByUid: string;
  publishedAtMs: number | null;
  updatedAtMs: number | null;
}

/** Real Firestore entity: /projects/{projectId}/logos/{logoId} (legacy) */
export interface LogoDesignRecord {
  logoId: string;
  projectId: string;
  code: string;
  title: string;
  directionLabel: string;
  conceptNote: string;
  imageUrl: string;
  cloudinaryPublicId: string;
  width: number;
  height: number;
  sortOrder: number;
  active: boolean;
  createdByUid: string;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

/** Real Firestore entity: /admins/{adminUid} */
export interface AdminRecord {
  uid: string;
  email?: string;
  displayName?: string;
  role: 'admin';
  active: boolean;
}
