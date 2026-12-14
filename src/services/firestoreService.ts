import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import type {
  AdminRecord,
  ApprovalStatus,
  BallotRecord,
  DesignApprovalDecision,
  LogoDesignRecord,
  LogoOptionRecord,
  MemberRecord,
  MemberRegistrationConfig,
  MemberRequestRecord,
  MemberRequestStatus,
  OptionImageAsset,
  ParticipationStatusRecord,
  ProjectRecord,
  ProjectStatus,
  PublishedResultsDetailedRecord,
  PublishedResultsSummaryRecord,
  PublishMode,
  RoundStatus,
  SubmittedParticipationState,
  VotingMethod,
  VotingMethodChangeEntry,
  VotingRoundRecord,
} from '../types';
import {
  buildPublishedDetailedSnapshot,
  buildPublishedSummarySnapshot,
} from '../utils/exportRoundData';
import type { RoundAnalyticsResult } from '../utils/resultsAnalytics';
import {
  buildBallotSubmissionPayload,
  type VotingDraftState,
} from '../utils/votingDraft';
import {
  buildOptionImageKeys,
  validateSelectiveOptionImageUpdate,
} from '../utils/optionSelectiveLock';
import { validatePostResponseMethodUpgrade } from '../utils/votingMethodUpgrade';
import {
  APPROVAL_APPROVER_MAX,
  APPROVAL_DATE_MAX,
  APPROVAL_REASON_MAX,
  APPROVAL_VERSION_MAX,
  CLOUDINARY_PUBLIC_ID_MAX,
  generateFixedLogoId,
  generateFixedMemberId,
  generateFixedOptionId,
  generateFixedRoundId,
  generateImageAssetId,
  getNextOptionCode,
  IMAGE_CAPTION_MAX,
  LOGO_CODE_MAX,
  LOGO_CONCEPT_MAX,
  LOGO_DIRECTION_MAX,
  LOGO_TITLE_MAX,
  MAX_IMAGE_FILE_BYTES,
  MAX_OPTION_IMAGES,
  normalizeDisplayName,
  OPTION_CONCEPT_NAME_MAX,
  OPTION_DESCRIPTION_MAX,
  PROJECT_DESCRIPTION_MAX,
  PROJECT_NAME_MAX,
  PROJECT_NAME_MIN,
  PROJECT_ROUND_MAX,
  PROJECT_SLUG_MAX,
  PROJECT_SUBTITLE_MAX,
  ROUND_INSTRUCTIONS_MAX,
  ROUND_NAME_MAX,
  ROUND_NAME_MIN,
  toAsciiSlug,
  toNormalizedNameKey,
  validateHttpsImageUrl,
  validateMemberName,
} from '../utils/validation';
import {
  MEMBER_REQUEST_COOLDOWN_SECONDS,
  MEMBER_REQUEST_MAX_ATTEMPTS,
  validateMemberRequestName,
} from '../utils/memberSearch';

export const INITIAL_PRESET_MEMBERS: ReadonlyArray<{
  memberId: string;
  displayName: string;
}> = [
  { memberId: 'mem_su_phu', displayName: 'Sư Phụ' },
  { memberId: 'mem_su_tin', displayName: 'Sư Tín' },
  { memberId: 'mem_su_nhan', displayName: 'Sư Nhãn' },
  { memberId: 'mem_co_thao', displayName: 'Cô Thảo' },
  { memberId: 'mem_khai_tue', displayName: 'Khải Tuệ' },
  { memberId: 'mem_my', displayName: 'Mỵ' },
  { memberId: 'mem_khanh', displayName: 'Khánh' },
  { memberId: 'mem_thinh', displayName: 'Thịnh' },
  { memberId: 'mem_p_tang', displayName: 'P.Tạng' },
];

const PRESET_ORDER_MAP = new Map<string, number>(
  INITIAL_PRESET_MEMBERS.map((item, idx) => [item.memberId, idx + 1])
);

export const INITIAL_PRESET_PROJECTS: ReadonlyArray<{
  projectId: string;
  slug: string;
  name: string;
  subtitle: string;
  description: string;
  roundLabel: string;
  sortOrder: number;
}> = [
  {
    projectId: 'bang-ha-den-giac-ngo',
    slug: 'bang-ha-den-giac-ngo',
    name: 'Băng hà đến Giác ngộ',
    subtitle: 'Nhận diện biểu trưng dự án sách & ấn phẩm biên tập',
    description:
      'Tìm kiếm biểu trưng tối giản truyền tải hành trình chuyển hóa tĩnh lặng — từ cấu trúc sắc nét của băng hà sang khoảng mở thanh thoát, dễ ứng dụng trên bìa sách và ấn phẩm số.',
    roundLabel: 'Chưa mở vòng bình chọn',
    sortOrder: 1,
  },
  {
    projectId: 'dao-phat-nay-la-lam',
    slug: 'dao-phat-nay-la-lam',
    name: 'Đạo Phật này lạ lắm',
    subtitle: 'Nhận diện biểu trưng chuỗi nội dung hiện đại & gần gũi',
    description:
      'Xây dựng biểu trưng mang tinh thần đương đại, dí dỏm vừa đủ và giàu tính đối thoại — tránh lối mòn họa tiết cũ, giữ được sự tinh tế khi hiển thị ở kích thước nhỏ.',
    roundLabel: 'Chưa mở vòng bình chọn',
    sortOrder: 2,
  },
];

const VALID_VOTING_METHODS: ReadonlySet<string> = new Set([
  'single_choice',
  'multiple_choice',
  'top_3_ranking',
  'multiple_with_favorite',
]);

function timestampToMs(value: unknown): number | null {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  return null;
}

function mapMemberDoc(id: string, data: Record<string, unknown>): MemberRecord {
  return {
    memberId: typeof data.memberId === 'string' ? data.memberId : id,
    displayName: typeof data.displayName === 'string' ? data.displayName : '',
    normalizedName:
      typeof data.normalizedName === 'string' ? data.normalizedName : '',
    isPreset: Boolean(data.isPreset),
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : null,
    active: Boolean(data.active),
    createdByUid:
      typeof data.createdByUid === 'string' ? data.createdByUid : '',
    createdAtMs: timestampToMs(data.createdAt),
    updatedAtMs: timestampToMs(data.updatedAt),
  };
}

function mapProjectDoc(
  id: string,
  data: Record<string, unknown>
): ProjectRecord {
  const rawStatus = data.status;
  const status: ProjectStatus =
    rawStatus === 'draft' ||
    rawStatus === 'closed' ||
    rawStatus === 'archived'
      ? rawStatus
      : 'open';

  const rawMethod =
    typeof data.openRoundMethod === 'string' &&
    VALID_VOTING_METHODS.has(data.openRoundMethod)
      ? (data.openRoundMethod as VotingMethod)
      : '';

  return {
    projectId: typeof data.projectId === 'string' ? data.projectId : id,
    slug: typeof data.slug === 'string' ? data.slug : id,
    name: typeof data.name === 'string' ? data.name : '',
    subtitle: typeof data.subtitle === 'string' ? data.subtitle : '',
    description: typeof data.description === 'string' ? data.description : '',
    roundLabel:
      typeof data.roundLabel === 'string' ? data.roundLabel : 'Vòng 1',
    status,
    isPublished: Boolean(data.isPublished),
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 100,
    active: Boolean(data.active),
    coverImageUrl:
      typeof data.coverImageUrl === 'string' ? data.coverImageUrl : '',
    logoCount: typeof data.logoCount === 'number' ? data.logoCount : 0,
    openRoundId: typeof data.openRoundId === 'string' ? data.openRoundId : '',
    openRoundName:
      typeof data.openRoundName === 'string' ? data.openRoundName : '',
    openRoundMethod: rawMethod,
    roundCount: typeof data.roundCount === 'number' ? data.roundCount : 0,
    createdByUid:
      typeof data.createdByUid === 'string' ? data.createdByUid : '',
    createdAtMs: timestampToMs(data.createdAt),
    updatedAtMs: timestampToMs(data.updatedAt),
  };
}

function mapApprovalDecision(raw: unknown): DesignApprovalDecision | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawStatus = obj.status;
  const status: ApprovalStatus =
    rawStatus === 'approved' || rawStatus === 'revision_requested'
      ? rawStatus
      : 'undecided';

  return {
    status,
    approvedOptionId:
      typeof obj.approvedOptionId === 'string' ? obj.approvedOptionId : '',
    approvedOptionCode:
      typeof obj.approvedOptionCode === 'string' ? obj.approvedOptionCode : '',
    approvedOptionName:
      typeof obj.approvedOptionName === 'string' ? obj.approvedOptionName : '',
    version: typeof obj.version === 'string' ? obj.version : '',
    approverName: typeof obj.approverName === 'string' ? obj.approverName : '',
    decisionDate: typeof obj.decisionDate === 'string' ? obj.decisionDate : '',
    reason: typeof obj.reason === 'string' ? obj.reason : '',
    updatedByUid: typeof obj.updatedByUid === 'string' ? obj.updatedByUid : '',
    updatedAtMs: typeof obj.updatedAtMs === 'number' ? obj.updatedAtMs : 0,
  };
}

function mapVotingMethodHistory(raw: unknown): VotingMethodChangeEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: VotingMethodChangeEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const fromMethod =
      typeof obj.fromMethod === 'string' && VALID_VOTING_METHODS.has(obj.fromMethod)
        ? (obj.fromMethod as VotingMethod)
        : null;
    const toMethod =
      typeof obj.toMethod === 'string' && VALID_VOTING_METHODS.has(obj.toMethod)
        ? (obj.toMethod as VotingMethod)
        : null;
    if (!fromMethod || !toMethod) continue;

    const fromMax =
      typeof obj.fromMaxSelections === 'number' &&
      Number.isFinite(obj.fromMaxSelections) &&
      obj.fromMaxSelections >= 1
        ? Math.min(50, Math.floor(obj.fromMaxSelections))
        : null;
    const toMax =
      typeof obj.toMaxSelections === 'number' &&
      Number.isFinite(obj.toMaxSelections) &&
      obj.toMaxSelections >= 1
        ? Math.min(50, Math.floor(obj.toMaxSelections))
        : null;

    entries.push({
      fromMethod,
      toMethod,
      fromMaxSelections: fromMax,
      toMaxSelections: toMax,
      changedByUid: typeof obj.changedByUid === 'string' ? obj.changedByUid : '',
      changedAtMs:
        typeof obj.changedAtMs === 'number' && Number.isFinite(obj.changedAtMs)
          ? obj.changedAtMs
          : 0,
    });
  }
  return entries;
}

function mapVotingRoundDoc(
  id: string,
  projectId: string,
  data: Record<string, unknown>
): VotingRoundRecord {
  const rawMethod = data.votingMethod;
  const votingMethod: VotingMethod =
    typeof rawMethod === 'string' && VALID_VOTING_METHODS.has(rawMethod)
      ? (rawMethod as VotingMethod)
      : 'single_choice';

  const rawStatus = data.status;
  const status: RoundStatus =
    rawStatus === 'gallery' ||
    rawStatus === 'open' ||
    rawStatus === 'closed' ||
    rawStatus === 'cancelled'
      ? rawStatus
      : 'draft';

  const rawPublishMode = data.publishMode;
  const publishMode: PublishMode =
    rawPublishMode === 'summary' || rawPublishMode === 'detailed'
      ? rawPublishMode
      : 'private';

  const rawMaxSelections = data.maxSelections;
  const maxSelections =
    typeof rawMaxSelections === 'number' &&
    Number.isFinite(rawMaxSelections) &&
    rawMaxSelections >= 1
      ? Math.min(50, Math.floor(rawMaxSelections))
      : null;

  const activeOptionIds = Array.isArray(data.activeOptionIds)
    ? data.activeOptionIds.filter(
        (item): item is string => typeof item === 'string' && item.length > 0
      )
    : [];

  return {
    roundId: typeof data.roundId === 'string' ? data.roundId : id,
    projectId: typeof data.projectId === 'string' ? data.projectId : projectId,
    roundNumber: typeof data.roundNumber === 'number' ? data.roundNumber : 1,
    name: typeof data.name === 'string' ? data.name : '',
    instructions:
      typeof data.instructions === 'string' ? data.instructions : '',
    votingMethod,
    maxSelections,
    status,
    deadlineAtMs: timestampToMs(data.deadlineAt),
    validOptionCount:
      typeof data.validOptionCount === 'number' ? data.validOptionCount : 0,
    activeOptionIds,
    hasResponses: Boolean(data.hasResponses),
    firstBallotMemberId:
      typeof data.firstBallotMemberId === 'string'
        ? data.firstBallotMemberId
        : '',
    clonedFromRoundId:
      typeof data.clonedFromRoundId === 'string' ? data.clonedFromRoundId : '',
    openedAtMs: timestampToMs(data.openedAt),
    closedAtMs: timestampToMs(data.closedAt),
    publishMode,
    publishedAtMs: timestampToMs(data.publishedAt),
    lastContentUpdatedAtMs: timestampToMs(data.lastContentUpdatedAt),
    votingMethodChangedAtMs: timestampToMs(data.votingMethodChangedAt),
    votingMethodHistory: mapVotingMethodHistory(data.votingMethodHistory),
    approval: mapApprovalDecision(data.approval),
    createdByUid:
      typeof data.createdByUid === 'string' ? data.createdByUid : '',
    createdAtMs: timestampToMs(data.createdAt),
    updatedAtMs: timestampToMs(data.updatedAt),
  };
}

function mapLogoDoc(
  id: string,
  projectId: string,
  data: Record<string, unknown>
): LogoDesignRecord {
  return {
    logoId: typeof data.logoId === 'string' ? data.logoId : id,
    projectId: typeof data.projectId === 'string' ? data.projectId : projectId,
    code: typeof data.code === 'string' ? data.code : '',
    title: typeof data.title === 'string' ? data.title : '',
    directionLabel:
      typeof data.directionLabel === 'string' ? data.directionLabel : '',
    conceptNote: typeof data.conceptNote === 'string' ? data.conceptNote : '',
    imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
    cloudinaryPublicId:
      typeof data.cloudinaryPublicId === 'string'
        ? data.cloudinaryPublicId
        : '',
    width: typeof data.width === 'number' ? data.width : 0,
    height: typeof data.height === 'number' ? data.height : 0,
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 100,
    active: Boolean(data.active),
    createdByUid:
      typeof data.createdByUid === 'string' ? data.createdByUid : '',
    createdAtMs: timestampToMs(data.createdAt),
    updatedAtMs: timestampToMs(data.updatedAt),
  };
}

function sortMembers(members: MemberRecord[]): MemberRecord[] {
  return [...members].sort((a, b) => {
    const orderA =
      a.sortOrder !== null
        ? a.sortOrder
        : (PRESET_ORDER_MAP.get(a.memberId) ?? 5000);
    const orderB =
      b.sortOrder !== null
        ? b.sortOrder
        : (PRESET_ORDER_MAP.get(b.memberId) ?? 5000);
    if (orderA !== orderB) return orderA - orderB;
    return a.displayName.localeCompare(b.displayName, 'vi');
  });
}

function sortProjects(projects: ProjectRecord[]): ProjectRecord[] {
  return [...projects].sort((a, b) => {
    if (a.status === 'archived' && b.status !== 'archived') return 1;
    if (a.status !== 'archived' && b.status === 'archived') return -1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name, 'vi');
  });
}

function sortRounds(rounds: VotingRoundRecord[]): VotingRoundRecord[] {
  return [...rounds].sort((a, b) => {
    if (a.status === 'open' && b.status !== 'open') return -1;
    if (a.status !== 'open' && b.status === 'open') return 1;
    if (a.roundNumber !== b.roundNumber) return b.roundNumber - a.roundNumber;
    return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0);
  });
}

function sortLogos(logos: LogoDesignRecord[]): LogoDesignRecord[] {
  return [...logos].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.code.localeCompare(b.code, 'vi');
  });
}

function mapOptionImageAsset(
  raw: unknown,
  index: number
): OptionImageAsset | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const secureUrl =
    typeof item.secureUrl === 'string' ? item.secureUrl.trim() : '';
  if (!secureUrl) return null;

  const rawFormat =
    typeof item.format === 'string' ? item.format.toLowerCase() : 'png';
  const format: OptionImageAsset['format'] =
    rawFormat === 'png' ||
    rawFormat === 'jpg' ||
    rawFormat === 'jpeg' ||
    rawFormat === 'webp'
      ? rawFormat
      : 'png';

  const mapped: OptionImageAsset = {
    id:
      typeof item.id === 'string' && item.id.length >= 2
        ? item.id
        : `img_${index + 1}`,
    secureUrl,
    publicId: typeof item.publicId === 'string' ? item.publicId : '',
    version: typeof item.version === 'number' ? item.version : 0,
    width: typeof item.width === 'number' ? item.width : 0,
    height: typeof item.height === 'number' ? item.height : 0,
    bytes: typeof item.bytes === 'number' ? item.bytes : 0,
    format,
    caption: typeof item.caption === 'string' ? item.caption : '',
    isCover: Boolean(item.isCover),
    sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : index,
    createdAtMs:
      typeof item.createdAtMs === 'number' ? item.createdAtMs : undefined,
  };
  if (item.addedAfterResponses === true) {
    mapped.addedAfterResponses = true;
  }
  return mapped;
}

function mapLogoOptionDoc(
  id: string,
  projectId: string,
  roundId: string,
  data: Record<string, unknown>
): LogoOptionRecord {
  const rawImages = Array.isArray(data.images) ? data.images : [];
  const images = rawImages
    .map((item, idx) => mapOptionImageAsset(item, idx))
    .filter((item): item is OptionImageAsset => item !== null)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const imageKeys = Array.isArray(data.imageKeys)
    ? data.imageKeys.filter((k): k is string => typeof k === 'string')
    : buildOptionImageKeys(images);

  return {
    optionId: typeof data.optionId === 'string' ? data.optionId : id,
    projectId: typeof data.projectId === 'string' ? data.projectId : projectId,
    roundId: typeof data.roundId === 'string' ? data.roundId : roundId,
    code: typeof data.code === 'string' ? data.code : 'A',
    conceptName:
      typeof data.conceptName === 'string' ? data.conceptName : '',
    description:
      typeof data.description === 'string' ? data.description : '',
    coverImageUrl:
      typeof data.coverImageUrl === 'string' ? data.coverImageUrl : '',
    coverPublicId:
      typeof data.coverPublicId === 'string' ? data.coverPublicId : '',
    images,
    imageCount:
      typeof data.imageCount === 'number' ? data.imageCount : images.length,
    imageKeys,
    lastImageAddedAtMs: timestampToMs(data.lastImageAddedAt),
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 0,
    active: Boolean(data.active),
    clonedFromOptionId:
      typeof data.clonedFromOptionId === 'string'
        ? data.clonedFromOptionId
        : '',
    createdByUid:
      typeof data.createdByUid === 'string' ? data.createdByUid : '',
    createdAtMs: timestampToMs(data.createdAt),
    updatedAtMs: timestampToMs(data.updatedAt),
  };
}

function sortLogoOptions(options: LogoOptionRecord[]): LogoOptionRecord[] {
  return [...options].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    if (a.code.length !== b.code.length) return a.code.length - b.code.length;
    return a.code.localeCompare(b.code, 'en');
  });
}

function normalizeAndValidateOptionImages(
  images: OptionImageAsset[]
):
  | {
      ok: true;
      images: OptionImageAsset[];
      coverImageUrl: string;
      coverPublicId: string;
    }
  | { ok: false; error: string } {
  if (images.length > MAX_OPTION_IMAGES) {
    return {
      ok: false,
      error: `Mỗi phương án chỉ được lưu tối đa ${MAX_OPTION_IMAGES} ảnh.`,
    };
  }

  const sanitized: OptionImageAsset[] = [];
  for (let i = 0; i < images.length; i += 1) {
    const img = images[i];
    const urlCheck = validateHttpsImageUrl(img.secureUrl);
    if (!urlCheck.valid) {
      return {
        ok: false,
        error: `Ảnh #${i + 1} không có đường dẫn HTTPS hợp lệ.`,
      };
    }
    const rawBytes = Number.isFinite(img.bytes) ? img.bytes : 0;
    const bytes = Math.max(0, Math.round(rawBytes));
    if (bytes > MAX_IMAGE_FILE_BYTES) {
      return {
        ok: false,
        error: `Ảnh #${i + 1} vượt quá giới hạn 5 MB.`,
      };
    }
    const rawFormat = (img.format || 'png').toLowerCase();
    const format: OptionImageAsset['format'] =
      rawFormat === 'png' ||
      rawFormat === 'jpg' ||
      rawFormat === 'jpeg' ||
      rawFormat === 'webp'
        ? rawFormat
        : 'png';

    const trimmedId = (img.id || '').trim().slice(0, 80);
    const safeId = trimmedId.length >= 2 ? trimmedId : generateImageAssetId();
    const safeVersion = Number.isFinite(img.version)
      ? Math.max(0, Math.round(img.version))
      : 0;
    const safeWidth = Number.isFinite(img.width)
      ? Math.max(0, Math.min(20000, Math.round(img.width)))
      : 0;
    const safeHeight = Number.isFinite(img.height)
      ? Math.max(0, Math.min(20000, Math.round(img.height)))
      : 0;

    sanitized.push({
      id: safeId,
      secureUrl: urlCheck.url,
      publicId: (img.publicId || `asset_${i + 1}`)
        .trim()
        .slice(0, CLOUDINARY_PUBLIC_ID_MAX),
      version: safeVersion,
      width: safeWidth,
      height: safeHeight,
      bytes,
      format,
      caption: (img.caption || '').trim().slice(0, IMAGE_CAPTION_MAX),
      isCover: Boolean(img.isCover),
      sortOrder: i,
      createdAtMs:
        typeof img.createdAtMs === 'number' && Number.isFinite(img.createdAtMs)
          ? img.createdAtMs
          : Date.now(),
    });
  }

  // First image defaults to cover if none is explicitly selected
  let coverIndex = sanitized.findIndex((item) => item.isCover);
  if (sanitized.length > 0 && coverIndex === -1) {
    coverIndex = 0;
  }

  const normalized = sanitized.map((item, idx) => ({
    ...item,
    isCover: idx === coverIndex,
    sortOrder: idx,
  }));

  const cover = coverIndex >= 0 ? normalized[coverIndex] : null;
  return {
    ok: true,
    images: normalized,
    coverImageUrl: cover?.secureUrl ?? '',
    coverPublicId: cover?.publicId ?? '',
  };
}

/**
 * Guarded one-time bootstrap:
 * Checks /appConfig/bootstrap_v1 (1 single read). If missing, writes missing preset
 * members (9) and projects (2) plus sentinel in a single atomic batch.
 */
export async function ensureInitialDataSeeded(uid: string): Promise<void> {
  const sentinelRef = doc(db, 'appConfig', 'bootstrap_v1');

  try {
    const sentinelSnap = await getDoc(sentinelRef);
    if (sentinelSnap.exists()) {
      return;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'appConfig/bootstrap_v1');
  }

  let existingMemberIds = new Set<string>();
  let existingProjectIds = new Set<string>();

  try {
    const [membersSnap, projectsSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'members'),
          where('active', '==', true),
          limit(200)
        )
      ),
      getDocs(
        query(
          collection(db, 'projects'),
          where('isPublished', '==', true),
          limit(50)
        )
      ),
    ]);

    existingMemberIds = new Set(membersSnap.docs.map((d) => d.id));
    existingProjectIds = new Set(projectsSnap.docs.map((d) => d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'members,projects');
  }

  const batch = writeBatch(db);
  const now = serverTimestamp();

  INITIAL_PRESET_MEMBERS.forEach((preset, idx) => {
    if (!existingMemberIds.has(preset.memberId)) {
      const displayName = normalizeDisplayName(preset.displayName);
      batch.set(doc(db, 'members', preset.memberId), {
        memberId: preset.memberId,
        displayName,
        normalizedName: toNormalizedNameKey(displayName),
        isPreset: true,
        sortOrder: idx + 1,
        active: true,
        createdByUid: uid,
        createdAt: now,
        updatedAt: now,
      });
    }
  });

  for (const preset of INITIAL_PRESET_PROJECTS) {
    if (!existingProjectIds.has(preset.projectId)) {
      batch.set(doc(db, 'projects', preset.projectId), {
        projectId: preset.projectId,
        slug: preset.slug,
        name: preset.name,
        subtitle: preset.subtitle,
        description: preset.description,
        roundLabel: preset.roundLabel,
        status: 'open',
        isPublished: true,
        sortOrder: preset.sortOrder,
        active: true,
        coverImageUrl: '',
        logoCount: 0,
        openRoundId: '',
        openRoundName: '',
        openRoundMethod: '',
        roundCount: 0,
        createdByUid: uid,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  batch.set(sentinelRef, {
    seeded: true,
    version: 'stage-03-v1',
    seededByUid: uid,
    seededAt: now,
  });

  try {
    await batch.commit();
  } catch (error) {
    try {
      const recheck = await getDoc(sentinelRef);
      if (recheck.exists()) {
        return;
      }
    } catch {
      // Fall through to structured error handler below
    }
    handleFirestoreError(error, OperationType.WRITE, 'appConfig/bootstrap_v1');
  }
}

/* ============================================================================
 * MEMBERS REPOSITORY (Immutable memberId, Reordering, Soft Hide — No Delete)
 * ========================================================================== */

export function subscribeActiveMembers(
  onData: (members: MemberRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'members'),
    where('active', '==', true),
    limit(200)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) =>
        mapMemberDoc(d.id, d.data() as Record<string, unknown>)
      );
      onData(sortMembers(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'members');
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

export const ADMIN_PROJECTS_QUERY_LIMIT = 100;
export const ADMIN_MEMBERS_QUERY_LIMIT = 500;
export const ADMIN_ROUNDS_QUERY_LIMIT = 100;
export const ADMIN_OPTIONS_QUERY_LIMIT = 100;
export const ADMIN_BALLOTS_QUERY_LIMIT = 500;

export function subscribeAllMembersForAdmin(
  onData: (members: MemberRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'members'), limit(ADMIN_MEMBERS_QUERY_LIMIT));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) =>
        mapMemberDoc(d.id, d.data() as Record<string, unknown>)
      );
      onData(sortMembers(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'members');
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

export type CreateMemberResult =
  | { status: 'created'; member: MemberRecord }
  | { status: 'duplicate'; existingMember: MemberRecord }
  | { status: 'invalid'; error: string };

export async function createMemberRecord(
  rawDisplayName: string,
  uid: string
): Promise<CreateMemberResult> {
  const validation = validateMemberName(rawDisplayName);
  if (!validation.valid) {
    return {
      status: 'invalid',
      error: validation.error ?? 'Tên không hợp lệ.',
    };
  }

  const { displayName, normalizedName } = validation;
  let nextSortOrder = 100;

  try {
    const snap = await getDocs(
      query(
        collection(db, 'members'),
        where('active', '==', true),
        limit(200)
      )
    );
    const duplicateDoc = snap.docs.find((d) => {
      const data = d.data() as Record<string, unknown>;
      return (
        typeof data.normalizedName === 'string' &&
        data.normalizedName === normalizedName
      );
    });

    if (duplicateDoc) {
      return {
        status: 'duplicate',
        existingMember: mapMemberDoc(
          duplicateDoc.id,
          duplicateDoc.data() as Record<string, unknown>
        ),
      };
    }

    const maxOrder = snap.docs.reduce((max, d) => {
      const data = d.data() as Record<string, unknown>;
      const val = typeof data.sortOrder === 'number' ? data.sortOrder : 0;
      return Math.max(max, val);
    }, snap.docs.length);
    nextSortOrder = Math.min(10000, maxOrder + 1);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'members');
  }

  const memberId = generateFixedMemberId(displayName);
  const memberRef = doc(db, 'members', memberId);

  try {
    await setDoc(memberRef, {
      memberId,
      displayName,
      normalizedName,
      isPreset: false,
      sortOrder: nextSortOrder,
      active: true,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      status: 'created',
      member: {
        memberId,
        displayName,
        normalizedName,
        isPreset: false,
        sortOrder: nextSortOrder,
        active: true,
        createdByUid: uid,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `members/${memberId}`);
  }
}

export async function updateMemberByAdmin(
  memberId: string,
  updates: { displayName?: string; active?: boolean; sortOrder?: number },
  allMembers: MemberRecord[]
): Promise<{ ok: true } | { ok: false; error: string }> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.displayName !== undefined) {
    const validation = validateMemberName(updates.displayName);
    if (!validation.valid) {
      return { ok: false, error: validation.error ?? 'Tên không hợp lệ.' };
    }
    const conflict = allMembers.find(
      (m) =>
        m.memberId !== memberId &&
        m.normalizedName === validation.normalizedName
    );
    if (conflict) {
      return {
        ok: false,
        error: `Tên "${validation.displayName}" đã trùng với thành viên khác.`,
      };
    }
    payload.displayName = validation.displayName;
    payload.normalizedName = validation.normalizedName;
  }

  if (updates.active !== undefined) {
    payload.active = updates.active;
  }

  if (updates.sortOrder !== undefined) {
    payload.sortOrder = Math.max(
      0,
      Math.min(10000, Math.round(updates.sortOrder))
    );
  }

  try {
    await updateDoc(doc(db, 'members', memberId), payload);
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `members/${memberId}`);
  }
}

/**
 * Atomically persists a new member ordering via writeBatch so sorting works
 * seamlessly even on legacy member documents that didn't initially store sortOrder.
 */
export async function reorderMembersByAdmin(
  orderedMembers: MemberRecord[]
): Promise<void> {
  const updates = orderedMembers
    .map((member, index) => ({ member, nextOrder: index + 1 }))
    .filter(({ member, nextOrder }) => member.sortOrder !== nextOrder);

  if (updates.length === 0) return;

  const CHUNK_SIZE = 4;
  try {
    for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const now = serverTimestamp();
      const chunk = updates.slice(i, i + CHUNK_SIZE);
      chunk.forEach(({ member, nextOrder }) => {
        batch.update(doc(db, 'members', member.memberId), {
          sortOrder: nextOrder,
          updatedAt: now,
        });
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'members');
  }
}

/* ============================================================================
 * MEMBER REGISTRATION CONFIG & JOIN REQUESTS (Anti-Spam + Atomic Admin Approval)
 * ========================================================================== */

function mapMemberRegistrationConfigDoc(
  data?: Record<string, unknown>
): MemberRegistrationConfig {
  if (!data) {
    return {
      allowNewRequests: true,
      cooldownSeconds: MEMBER_REQUEST_COOLDOWN_SECONDS,
      updatedByUid: '',
      updatedAtMs: null,
    };
  }
  return {
    allowNewRequests:
      typeof data.allowNewRequests === 'boolean' ? data.allowNewRequests : true,
    cooldownSeconds:
      typeof data.cooldownSeconds === 'number' &&
      Number.isFinite(data.cooldownSeconds)
        ? data.cooldownSeconds
        : MEMBER_REQUEST_COOLDOWN_SECONDS,
    updatedByUid:
      typeof data.updatedByUid === 'string' ? data.updatedByUid : '',
    updatedAtMs: timestampToMs(data.updatedAt),
  };
}

function mapMemberRequestDoc(
  id: string,
  data: Record<string, unknown>
): MemberRequestRecord {
  const rawStatus = data.status;
  const status: MemberRequestStatus =
    rawStatus === 'approved' || rawStatus === 'rejected'
      ? rawStatus
      : 'pending';

  return {
    requestId: typeof data.requestId === 'string' ? data.requestId : id,
    requesterUid:
      typeof data.requesterUid === 'string' ? data.requesterUid : id,
    requestedName:
      typeof data.requestedName === 'string' ? data.requestedName : '',
    normalizedName:
      typeof data.normalizedName === 'string' ? data.normalizedName : '',
    foldedName: typeof data.foldedName === 'string' ? data.foldedName : '',
    status,
    attemptCount:
      typeof data.attemptCount === 'number' && Number.isFinite(data.attemptCount)
        ? data.attemptCount
        : 1,
    approvedMemberId:
      typeof data.approvedMemberId === 'string' ? data.approvedMemberId : '',
    reviewedByUid:
      typeof data.reviewedByUid === 'string' ? data.reviewedByUid : '',
    reviewedAtMs: timestampToMs(data.reviewedAt),
    createdAtMs: timestampToMs(data.createdAt),
    updatedAtMs: timestampToMs(data.updatedAt),
  };
}

function sortMemberRequests(
  items: MemberRequestRecord[]
): MemberRequestRecord[] {
  const rank = (status: MemberRequestStatus): number =>
    status === 'pending' ? 0 : status === 'approved' ? 1 : 2;
  return [...items].sort((a, b) => {
    const rDiff = rank(a.status) - rank(b.status);
    if (rDiff !== 0) return rDiff;
    return (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0);
  });
}

export function subscribeMemberRegistrationConfig(
  onData: (config: MemberRegistrationConfig) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const ref = doc(db, 'appConfig', 'member_registration');
  return onSnapshot(
    ref,
    (snap) => {
      onData(
        snap.exists()
          ? mapMemberRegistrationConfigDoc(
              snap.data() as Record<string, unknown>
            )
          : mapMemberRegistrationConfigDoc()
      );
    },
    (error) => {
      try {
        handleFirestoreError(
          error,
          OperationType.GET,
          'appConfig/member_registration'
        );
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

export async function updateMemberRegistrationConfigByAdmin(
  allowNewRequests: boolean,
  adminUid: string
): Promise<void> {
  const ref = doc(db, 'appConfig', 'member_registration');
  try {
    await setDoc(ref, {
      allowNewRequests: Boolean(allowNewRequests),
      cooldownSeconds: MEMBER_REQUEST_COOLDOWN_SECONDS,
      updatedByUid: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      'appConfig/member_registration'
    );
  }
}

export function subscribeOwnMemberRequest(
  uid: string,
  onData: (request: MemberRequestRecord | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const ref = doc(db, 'memberRequests', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapMemberRequestDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, `memberRequests/${uid}`);
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

export function subscribeAllMemberRequestsForAdmin(
  onData: (requests: MemberRequestRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'memberRequests'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) =>
        mapMemberRequestDoc(d.id, d.data() as Record<string, unknown>)
      );
      onData(sortMemberRequests(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'memberRequests');
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

export type SubmitMemberRequestResult =
  | { status: 'submitted'; request: MemberRequestRecord }
  | { status: 'invalid'; error: string }
  | { status: 'already_pending'; error: string }
  | { status: 'already_approved'; error: string }
  | { status: 'closed'; error: string }
  | { status: 'cooldown'; retryAfterSeconds: number; error: string }
  | { status: 'limit_reached'; error: string };

/**
 * Submits a new member addition request keyed strictly by the caller's Firebase UID
 * so each UID can hold at most one pending request. Enforces validation, cooldown,
 * attempt cap, and registration open/closed state both client-side and in Firestore Rules.
 */
export async function submitMemberNameRequest(
  rawDisplayName: string,
  uid: string,
  existingRequest: MemberRequestRecord | null,
  registrationOpen: boolean
): Promise<SubmitMemberRequestResult> {
  if (!registrationOpen) {
    return {
      status: 'closed',
      error:
        'Quản trị viên hiện tạm khóa nhận yêu cầu thêm tên mới. Bạn vẫn có thể chọn tên có sẵn hoặc xem triển lãm.',
    };
  }

  const validation = validateMemberRequestName(rawDisplayName);
  if (!validation.valid) {
    return {
      status: 'invalid',
      error: validation.error ?? 'Tên không hợp lệ.',
    };
  }

  if (existingRequest?.status === 'pending') {
    return {
      status: 'already_pending',
      error: `Bạn đã có yêu cầu thêm tên “${existingRequest.requestedName}” đang chờ duyệt.`,
    };
  }

  if (existingRequest?.status === 'approved') {
    return {
      status: 'already_approved',
      error: `Yêu cầu trước của bạn (“${existingRequest.requestedName}”) đã được duyệt. Vui lòng chọn tên trong danh sách.`,
    };
  }

  if (existingRequest?.status === 'rejected') {
    if (existingRequest.attemptCount >= MEMBER_REQUEST_MAX_ATTEMPTS) {
      return {
        status: 'limit_reached',
        error:
          'Bạn đã gửi tối đa số lần yêu cầu cho phép trên phiên này. Vui lòng liên hệ Quản trị viên để được hỗ trợ.',
      };
    }

    if (existingRequest.updatedAtMs) {
      const elapsedSec = Math.floor(
        (Date.now() - existingRequest.updatedAtMs) / 1000
      );
      if (elapsedSec < MEMBER_REQUEST_COOLDOWN_SECONDS) {
        const remaining = Math.max(
          1,
          MEMBER_REQUEST_COOLDOWN_SECONDS - elapsedSec
        );
        return {
          status: 'cooldown',
          retryAfterSeconds: remaining,
          error: `Vui lòng đợi khoảng ${remaining} giây trước khi gửi lại yêu cầu.`,
        };
      }
    }
  }

  const requestRef = doc(db, 'memberRequests', uid);
  const nowTs = serverTimestamp();

  try {
    if (!existingRequest) {
      await setDoc(requestRef, {
        requestId: uid,
        requesterUid: uid,
        requestedName: validation.displayName,
        normalizedName: validation.normalizedName,
        foldedName: validation.foldedName,
        status: 'pending',
        attemptCount: 1,
        approvedMemberId: '',
        reviewedByUid: '',
        reviewedAt: null,
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      return {
        status: 'submitted',
        request: {
          requestId: uid,
          requesterUid: uid,
          requestedName: validation.displayName,
          normalizedName: validation.normalizedName,
          foldedName: validation.foldedName,
          status: 'pending',
          attemptCount: 1,
          approvedMemberId: '',
          reviewedByUid: '',
          reviewedAtMs: null,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        },
      };
    }

    const nextAttempt = existingRequest.attemptCount + 1;
    await updateDoc(requestRef, {
      requestedName: validation.displayName,
      normalizedName: validation.normalizedName,
      foldedName: validation.foldedName,
      status: 'pending',
      attemptCount: nextAttempt,
      approvedMemberId: '',
      reviewedByUid: '',
      reviewedAt: null,
      updatedAt: nowTs,
    });

    return {
      status: 'submitted',
      request: {
        ...existingRequest,
        requestedName: validation.displayName,
        normalizedName: validation.normalizedName,
        foldedName: validation.foldedName,
        status: 'pending',
        attemptCount: nextAttempt,
        approvedMemberId: '',
        reviewedByUid: '',
        reviewedAtMs: null,
        updatedAtMs: Date.now(),
      },
    };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';
    if (code === 'permission-denied') {
      return {
        status: 'cooldown',
        retryAfterSeconds: MEMBER_REQUEST_COOLDOWN_SECONDS,
        error:
          'Máy chủ chưa chấp nhận yêu cầu (có thể Quản trị viên vừa tạm khóa đăng ký mới, bạn đang có yêu cầu chờ duyệt, hoặc cần đợi đủ 60 giây trước khi gửi lại).',
      };
    }
    handleFirestoreError(
      error,
      existingRequest ? OperationType.UPDATE : OperationType.CREATE,
      `memberRequests/${uid}`
    );
  }
}

export type ApproveMemberRequestResult =
  | { status: 'approved'; member: MemberRecord }
  | { status: 'already_processed'; currentStatus: MemberRequestStatus }
  | { status: 'not_found' };

/**
 * Atomically approves a pending member request using a Firestore Transaction:
 * - Verifies request is still `pending` inside the transaction
 * - Uses deterministic `mem_req_{uid}_{attempt}` ID so repeated clicks or concurrent Admins
 *   can NEVER create duplicate official members for the same request
 * - Creates `/members/{memberId}` and updates `/memberRequests/{requestUid}` together
 */
export async function approveMemberRequestAtomically(
  requestUid: string,
  adminUid: string,
  nextSortOrder: number
): Promise<ApproveMemberRequestResult> {
  const reqRef = doc(db, 'memberRequests', requestUid);
  const safeSortOrder = Math.max(
    1,
    Math.min(10000, Math.round(nextSortOrder))
  );

  try {
    return await runTransaction(db, async (tx) => {
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) {
        return { status: 'not_found' as const };
      }

      const reqData = mapMemberRequestDoc(
        reqSnap.id,
        reqSnap.data() as Record<string, unknown>
      );
      if (reqData.status !== 'pending') {
        return {
          status: 'already_processed' as const,
          currentStatus: reqData.status,
        };
      }

      const sanitizedUidPart = requestUid
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 32);
      const memberId = `mem_req_${sanitizedUidPart}_${reqData.attemptCount}`.slice(
        0,
        64
      );
      const memberRef = doc(db, 'members', memberId);
      const existingMemberSnap = await tx.get(memberRef);
      if (existingMemberSnap.exists()) {
        return {
          status: 'already_processed' as const,
          currentStatus: 'approved' as const,
        };
      }

      const now = serverTimestamp();

      tx.set(memberRef, {
        memberId,
        displayName: reqData.requestedName,
        normalizedName: reqData.normalizedName,
        isPreset: false,
        sortOrder: safeSortOrder,
        active: true,
        createdByUid: adminUid,
        createdAt: now,
        updatedAt: now,
      });

      tx.update(reqRef, {
        status: 'approved',
        approvedMemberId: memberId,
        reviewedByUid: adminUid,
        reviewedAt: now,
        updatedAt: now,
      });

      return {
        status: 'approved' as const,
        member: {
          memberId,
          displayName: reqData.requestedName,
          normalizedName: reqData.normalizedName,
          isPreset: false,
          sortOrder: safeSortOrder,
          active: true,
          createdByUid: adminUid,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        },
      };
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `memberRequests/${requestUid}`
    );
  }
}

export async function rejectMemberRequestByAdmin(
  requestUid: string,
  adminUid: string
): Promise<'rejected' | 'already_processed' | 'not_found'> {
  const reqRef = doc(db, 'memberRequests', requestUid);

  try {
    return await runTransaction(db, async (tx) => {
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) {
        return 'not_found';
      }
      const reqData = mapMemberRequestDoc(
        reqSnap.id,
        reqSnap.data() as Record<string, unknown>
      );
      if (reqData.status !== 'pending') {
        return 'already_processed';
      }

      const now = serverTimestamp();
      tx.update(reqRef, {
        status: 'rejected',
        approvedMemberId: '',
        reviewedByUid: adminUid,
        reviewedAt: now,
        updatedAt: now,
      });

      return 'rejected';
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `memberRequests/${requestUid}`
    );
  }
}

/* ============================================================================
 * PROJECTS REPOSITORY (Create, Edit, Archive/Restore — No Hard Delete)
 * ========================================================================== */

export function subscribePublishedProjects(
  onData: (projects: ProjectRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'projects'),
    where('isPublished', '==', true),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) =>
        mapProjectDoc(d.id, d.data() as Record<string, unknown>)
      );
      onData(sortProjects(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'projects');
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

export function subscribeAllProjectsForAdmin(
  onData: (projects: ProjectRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'projects'), limit(ADMIN_PROJECTS_QUERY_LIMIT));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) =>
        mapProjectDoc(d.id, d.data() as Record<string, unknown>)
      );
      onData(sortProjects(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'projects');
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

export async function createProjectByAdmin(
  input: {
    name: string;
    subtitle: string;
    description: string;
    roundLabel: string;
    status: Exclude<ProjectStatus, 'archived'>;
  },
  existingProjects: ProjectRecord[],
  uid: string
): Promise<{ ok: true; projectId: string } | { ok: false; error: string }> {
  const name = normalizeDisplayName(input.name);
  const subtitle = normalizeDisplayName(input.subtitle).slice(
    0,
    PROJECT_SUBTITLE_MAX
  );
  const description = input.description.trim().slice(0, PROJECT_DESCRIPTION_MAX);
  const roundLabel =
    normalizeDisplayName(input.roundLabel).slice(0, PROJECT_ROUND_MAX) ||
    'Chưa mở vòng bình chọn';

  if (name.length < PROJECT_NAME_MIN || name.length > PROJECT_NAME_MAX) {
    return {
      ok: false,
      error: `Tên dự án phải từ ${PROJECT_NAME_MIN} đến ${PROJECT_NAME_MAX} ký tự.`,
    };
  }

  let slug = toAsciiSlug(name, PROJECT_SLUG_MAX - 6);
  const usedSlugs = new Set(existingProjects.map((p) => p.projectId));
  if (usedSlugs.has(slug)) {
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  }

  const sortOrder =
    existingProjects.reduce((max, p) => Math.max(max, p.sortOrder), 0) + 1;
  const active = true;
  const isPublished = active && input.status !== 'draft';

  try {
    await setDoc(doc(db, 'projects', slug), {
      projectId: slug,
      slug,
      name,
      subtitle,
      description,
      roundLabel,
      status: input.status,
      isPublished,
      sortOrder,
      active,
      coverImageUrl: '',
      logoCount: 0,
      openRoundId: '',
      openRoundName: '',
      openRoundMethod: '',
      roundCount: 0,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true, projectId: slug };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `projects/${slug}`);
  }
}

export async function updateProjectByAdmin(
  projectId: string,
  updates: {
    name?: string;
    subtitle?: string;
    description?: string;
    roundLabel?: string;
    status?: ProjectStatus;
    active?: boolean;
    coverImageUrl?: string;
    logoCount?: number;
  },
  current: ProjectRecord
): Promise<{ ok: true } | { ok: false; error: string }> {
  const nextName =
    updates.name !== undefined
      ? normalizeDisplayName(updates.name)
      : current.name;

  if (nextName.length < PROJECT_NAME_MIN || nextName.length > PROJECT_NAME_MAX) {
    return {
      ok: false,
      error: `Tên dự án phải từ ${PROJECT_NAME_MIN} đến ${PROJECT_NAME_MAX} ký tự.`,
    };
  }

  const nextStatus = updates.status ?? current.status;
  if (nextStatus === 'archived' && current.openRoundId) {
    return {
      ok: false,
      error:
        'Dự án đang có vòng bình chọn mở. Vui lòng đóng hoặc hủy vòng đó trước khi lưu trữ dự án.',
    };
  }

  const nextActive =
    nextStatus === 'archived' ? false : (updates.active ?? true);
  const nextIsPublished =
    nextActive && nextStatus !== 'draft' && nextStatus !== 'archived';

  const payload: Record<string, unknown> = {
    name: nextName,
    subtitle:
      updates.subtitle !== undefined
        ? normalizeDisplayName(updates.subtitle).slice(0, PROJECT_SUBTITLE_MAX)
        : current.subtitle,
    description:
      updates.description !== undefined
        ? updates.description.trim().slice(0, PROJECT_DESCRIPTION_MAX)
        : current.description,
    roundLabel:
      updates.roundLabel !== undefined
        ? normalizeDisplayName(updates.roundLabel).slice(0, PROJECT_ROUND_MAX) ||
          'Vòng 1'
        : current.roundLabel,
    status: nextStatus,
    active: nextActive,
    isPublished: nextIsPublished,
    updatedAt: serverTimestamp(),
  };

  if (updates.coverImageUrl !== undefined) {
    const trimmedCover = updates.coverImageUrl.trim();
    if (trimmedCover === '') {
      payload.coverImageUrl = '';
    } else {
      const urlCheck = validateHttpsImageUrl(trimmedCover);
      if (!urlCheck.valid) {
        return {
          ok: false,
          error: urlCheck.error ?? 'Đường dẫn ảnh đại diện dự án không hợp lệ.',
        };
      }
      payload.coverImageUrl = urlCheck.url;
    }
  }
  if (updates.logoCount !== undefined) {
    payload.logoCount = Math.max(0, Math.min(500, updates.logoCount));
  }

  try {
    await updateDoc(doc(db, 'projects', projectId), payload);
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}`);
  }
}

export async function archiveProjectByAdmin(
  project: ProjectRecord
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (project.openRoundId) {
    return {
      ok: false,
      error:
        'Vui lòng đóng hoặc hủy vòng bình chọn đang mở trước khi lưu trữ dự án này.',
    };
  }
  return updateProjectByAdmin(
    project.projectId,
    { status: 'archived', active: false },
    project
  );
}

export async function restoreProjectByAdmin(
  project: ProjectRecord
): Promise<{ ok: true } | { ok: false; error: string }> {
  return updateProjectByAdmin(
    project.projectId,
    { status: 'open', active: true },
    project
  );
}

/* ============================================================================
 * VOTING ROUNDS REPOSITORY (/projects/{projectId}/rounds/{roundId})
 * Atomic Single-Open-Round-Per-Project Enforcement via runTransaction + Rules
 * ========================================================================== */

export function subscribeProjectRoundsForAdmin(
  projectId: string,
  onData: (rounds: VotingRoundRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = `projects/${projectId}/rounds`;
  const q = query(collection(db, 'projects', projectId, 'rounds'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) =>
        mapVotingRoundDoc(d.id, projectId, d.data() as Record<string, unknown>)
      );
      onData(sortRounds(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

/**
 * Member auto-discovery subscription: automatically locates the single open
 * voting round for a given published project (0 composite indexes required).
 */
export function subscribeProjectOpenRound(
  projectId: string,
  onData: (openRound: VotingRoundRecord | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = `projects/${projectId}/rounds`;
  const q = query(
    collection(db, 'projects', projectId, 'rounds'),
    where('status', '==', 'open'),
    limit(1)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const first = snapshot.docs[0];
      if (!first) {
        onData(null);
        return;
      }
      onData(
        mapVotingRoundDoc(
          first.id,
          projectId,
          first.data() as Record<string, unknown>
        )
      );
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

/**
 * Member auto-discovery subscription: locates the currently active round for a
 * published project — prioritizing an 'open' voting round over a 'gallery'
 * exhibition round (0 composite indexes required).
 */
export function subscribeProjectActiveRound(
  projectId: string,
  onData: (activeRound: VotingRoundRecord | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = `projects/${projectId}/rounds`;
  const q = query(
    collection(db, 'projects', projectId, 'rounds'),
    where('status', 'in', ['open', 'gallery']),
    limit(10)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      if (snapshot.empty) {
        onData(null);
        return;
      }
      const rounds = snapshot.docs.map((d) =>
        mapVotingRoundDoc(d.id, projectId, d.data() as Record<string, unknown>)
      );
      const openRound = rounds.find((r) => r.status === 'open');
      if (openRound) {
        onData(openRound);
        return;
      }
      const galleryRounds = sortRounds(
        rounds.filter((r) => r.status === 'gallery')
      );
      onData(galleryRounds[0] ?? null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

/**
 * Member subscription for open & closed rounds of a published project (Results view).
 */
export function subscribeProjectPublicRounds(
  projectId: string,
  onData: (rounds: VotingRoundRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = `projects/${projectId}/rounds`;
  const q = query(
    collection(db, 'projects', projectId, 'rounds'),
    where('status', 'in', ['open', 'closed']),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) =>
        mapVotingRoundDoc(d.id, projectId, d.data() as Record<string, unknown>)
      );
      onData(sortRounds(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

export async function createVotingRoundByAdmin(
  project: ProjectRecord,
  input: {
    name: string;
    instructions: string;
    votingMethod: VotingMethod;
    maxSelections?: number | null;
    deadlineAtMs: number | null;
  },
  existingRounds: VotingRoundRecord[],
  uid: string
): Promise<{ ok: true; roundId: string } | { ok: false; error: string }> {
  const name = normalizeDisplayName(input.name);
  const instructions = input.instructions.trim().slice(0, ROUND_INSTRUCTIONS_MAX);

  if (name.length < ROUND_NAME_MIN || name.length > ROUND_NAME_MAX) {
    return {
      ok: false,
      error: `Tên vòng bình chọn phải từ ${ROUND_NAME_MIN} đến ${ROUND_NAME_MAX} ký tự.`,
    };
  }

  const supportsMaxSelections =
    input.votingMethod === 'multiple_choice' ||
    input.votingMethod === 'multiple_with_favorite';
  const normalizedMaxSelections =
    supportsMaxSelections &&
    typeof input.maxSelections === 'number' &&
    Number.isFinite(input.maxSelections) &&
    input.maxSelections >= 1
      ? Math.min(50, Math.floor(input.maxSelections))
      : null;

  const nextRoundNumber =
    existingRounds.reduce((max, r) => Math.max(max, r.roundNumber), 0) + 1;
  const roundId = generateFixedRoundId(nextRoundNumber, name);
  const deadlineAt =
    input.deadlineAtMs !== null
      ? Timestamp.fromMillis(input.deadlineAtMs)
      : null;

  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.set(doc(db, 'projects', project.projectId, 'rounds', roundId), {
    roundId,
    projectId: project.projectId,
    roundNumber: nextRoundNumber,
    name,
    instructions,
    votingMethod: input.votingMethod,
    maxSelections: normalizedMaxSelections,
    status: 'draft',
    deadlineAt,
    validOptionCount: 0,
    activeOptionIds: [],
    hasResponses: false,
    firstBallotMemberId: '',
    clonedFromRoundId: '',
    publishMode: 'private',
    publishedAt: null,
    lastContentUpdatedAt: null,
    approval: null,
    createdByUid: uid,
    createdAt: now,
    updatedAt: now,
  });

  batch.update(doc(db, 'projects', project.projectId), {
    roundCount: Math.min(500, existingRounds.length + 1),
    updatedAt: now,
  });

  try {
    await batch.commit();
    return { ok: true, roundId };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `projects/${project.projectId}/rounds/${roundId}`
    );
  }
}

/**
 * Duplicates a round configuration AND all active logo options as a new Draft round.
 * Reuses existing Cloudinary secureUrls, publicIds, versions, and metadata directly
 * without re-uploading any unchanged images (single atomic writeBatch).
 */
export async function duplicateRoundAsDraftByAdmin(
  project: ProjectRecord,
  sourceRound: VotingRoundRecord,
  existingRounds: VotingRoundRecord[],
  uid: string
): Promise<
  | { ok: true; roundId: string; clonedOptionCount: number }
  | { ok: false; error: string }
> {
  const nextRoundNumber =
    existingRounds.reduce((max, r) => Math.max(max, r.roundNumber), 0) + 1;
  const baseName = `${sourceRound.name} (Bản sao)`;
  const name =
    baseName.length > ROUND_NAME_MAX
      ? `${sourceRound.name.slice(0, ROUND_NAME_MAX - 10)} (Bản sao)`
      : baseName;

  // Fetch all options of the source round so we can clone active ones cleanly
  let sourceOptions: LogoOptionRecord[] = [];
  try {
    const snap = await getDocs(
      query(
        collection(
          db,
          'projects',
          project.projectId,
          'rounds',
          sourceRound.roundId,
          'options'
        ),
        limit(100)
      )
    );
    sourceOptions = sortLogoOptions(
      snap.docs
        .map((d) =>
          mapLogoOptionDoc(
            d.id,
            project.projectId,
            sourceRound.roundId,
            d.data() as Record<string, unknown>
          )
        )
        .filter((opt) => opt.active)
    );
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.LIST,
      `projects/${project.projectId}/rounds/${sourceRound.roundId}/options`
    );
  }

  const roundId = generateFixedRoundId(nextRoundNumber, name);
  const batch = writeBatch(db);
  const now = serverTimestamp();

  // Prepare cloned options first so we record exact activeOptionIds on the new draft round
  const preparedClones = sourceOptions.map((srcOpt, idx) => {
    const clonedOptionId = generateFixedOptionId(srcOpt.code);
    const imgCheck = normalizeAndValidateOptionImages(srcOpt.images);
    const clonedImages = imgCheck.ok ? imgCheck.images : [];
    const clonedCoverUrl = imgCheck.ok ? imgCheck.coverImageUrl : '';
    const clonedCoverPublicId = imgCheck.ok ? imgCheck.coverPublicId : '';
    return {
      srcOpt,
      idx,
      clonedOptionId,
      clonedImages,
      clonedCoverUrl,
      clonedCoverPublicId,
    };
  });

  const clonedActiveOptionIds = preparedClones
    .filter((item) => item.clonedImages.length >= 1)
    .map((item) => item.clonedOptionId)
    .slice(0, 50);

  batch.set(doc(db, 'projects', project.projectId, 'rounds', roundId), {
    roundId,
    projectId: project.projectId,
    roundNumber: nextRoundNumber,
    name,
    instructions: sourceRound.instructions.slice(0, ROUND_INSTRUCTIONS_MAX),
    votingMethod: sourceRound.votingMethod,
    maxSelections: sourceRound.maxSelections ?? null,
    status: 'draft',
    deadlineAt: null,
    validOptionCount: clonedActiveOptionIds.length,
    activeOptionIds: clonedActiveOptionIds,
    hasResponses: false,
    firstBallotMemberId: '',
    clonedFromRoundId: sourceRound.roundId,
    // Duplicating a round NEVER copies ballots, participation, publishedResults, or approval
    publishMode: 'private',
    publishedAt: null,
    lastContentUpdatedAt: null,
    approval: null,
    createdByUid: uid,
    createdAt: now,
    updatedAt: now,
  });

  // Clone each active option reusing existing Cloudinary URLs & metadata (zero re-upload)
  preparedClones.forEach(
    ({
      srcOpt,
      idx,
      clonedOptionId,
      clonedImages,
      clonedCoverUrl,
      clonedCoverPublicId,
    }) => {
      batch.set(
        doc(
          db,
          'projects',
          project.projectId,
          'rounds',
          roundId,
          'options',
          clonedOptionId
        ),
        {
          optionId: clonedOptionId,
          projectId: project.projectId,
          roundId,
          code: srcOpt.code,
          conceptName: srcOpt.conceptName.slice(0, OPTION_CONCEPT_NAME_MAX),
          description: srcOpt.description.slice(0, OPTION_DESCRIPTION_MAX),
          coverImageUrl: clonedCoverUrl,
          coverPublicId: clonedCoverPublicId,
          images: clonedImages,
          imageCount: clonedImages.length,
          imageKeys: buildOptionImageKeys(clonedImages),
          lastImageAddedAt: null,
          sortOrder: idx,
          active: true,
          clonedFromOptionId: srcOpt.optionId,
          createdByUid: uid,
          createdAt: now,
          updatedAt: now,
        }
      );
    }
  );

  batch.update(doc(db, 'projects', project.projectId), {
    roundCount: Math.min(500, existingRounds.length + 1),
    updatedAt: now,
  });

  try {
    await batch.commit();
    return { ok: true, roundId, clonedOptionCount: sourceOptions.length };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `projects/${project.projectId}/rounds/${roundId}`
    );
  }
}

export type UpdateVotingRoundDetailsResult =
  | { ok: true; methodExpanded: boolean }
  | { ok: false; error: string; errorCode?: string };

export async function updateVotingRoundDetailsByAdmin(
  project: ProjectRecord,
  round: VotingRoundRecord,
  input: {
    name: string;
    instructions: string;
    votingMethod: VotingMethod;
    maxSelections?: number | null;
    deadlineAtMs: number | null;
  },
  adminUid?: string
): Promise<UpdateVotingRoundDetailsResult> {
  const name = normalizeDisplayName(input.name);
  const instructions = input.instructions.trim().slice(0, ROUND_INSTRUCTIONS_MAX);

  if (name.length < ROUND_NAME_MIN || name.length > ROUND_NAME_MAX) {
    return {
      ok: false,
      errorCode: 'validation',
      error: `Tên vòng bình chọn phải từ ${ROUND_NAME_MIN} đến ${ROUND_NAME_MAX} ký tự.`,
    };
  }

  const supportsMaxSelections =
    input.votingMethod === 'multiple_choice' ||
    input.votingMethod === 'multiple_with_favorite';
  const normalizedMaxSelections =
    supportsMaxSelections &&
    typeof input.maxSelections === 'number' &&
    Number.isFinite(input.maxSelections) &&
    input.maxSelections >= 1
      ? Math.min(50, Math.floor(input.maxSelections))
      : null;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      errorCode: 'offline',
      error:
        'Thiết bị đang mất kết nối mạng. Dữ liệu biểu mẫu vẫn được giữ nguyên — vui lòng thử lưu lại khi có kết nối.',
    };
  }

  // Pre-check client-side so invalid transitions fail immediately without a round-trip
  if (round.hasResponses) {
    const preCheck = validatePostResponseMethodUpgrade({
      roundStatus: round.status,
      prevMethod: round.votingMethod,
      prevMaxSelections: round.maxSelections ?? null,
      nextMethod: input.votingMethod,
      nextMaxSelections: normalizedMaxSelections,
    });
    if (!preCheck.allowed) {
      return {
        ok: false,
        errorCode: 'incompatible_upgrade',
        error:
          preCheck.reason ??
          'Không hỗ trợ chuyển đổi phương thức này sau khi vòng đã có phiếu.',
      };
    }
  }

  const deadlineAt =
    input.deadlineAtMs !== null
      ? Timestamp.fromMillis(input.deadlineAtMs)
      : null;

  const projectRef = doc(db, 'projects', project.projectId);
  const roundRef = doc(db, 'projects', project.projectId, 'rounds', round.roundId);

  let updatedRoundFields: string[] = [];
  let updatedProjectFields: string[] = [];
  let attemptedPostResponseUpgrade = false;

  try {
    return await runTransaction(db, async (tx) => {
      const [projectSnap, roundSnap] = await Promise.all([
        tx.get(projectRef),
        tx.get(roundRef),
      ]);

      if (!projectSnap.exists()) {
        return {
          ok: false as const,
          errorCode: 'not-found',
          error: 'Không tìm thấy dự án tương ứng trên Firestore.',
        };
      }
      if (!roundSnap.exists()) {
        return {
          ok: false as const,
          errorCode: 'not-found',
          error: 'Không tìm thấy vòng bình chọn trên Firestore.',
        };
      }

      const liveProject = mapProjectDoc(
        projectSnap.id,
        projectSnap.data() as Record<string, unknown>
      );
      const liveRound = mapVotingRoundDoc(
        roundSnap.id,
        project.projectId,
        roundSnap.data() as Record<string, unknown>
      );

      if (liveRound.status === 'cancelled') {
        return {
          ok: false as const,
          errorCode: 'invalid_state',
          error: 'Vòng bình chọn đã hủy nên không thể chỉnh sửa cấu hình.',
        };
      }

      // Guard against concurrent Admin edits overwriting newer method/limit config or history
      const prevClientHistoryLen = (round.votingMethodHistory ?? []).length;
      if (
        liveRound.votingMethod !== round.votingMethod ||
        (liveRound.maxSelections ?? null) !== (round.maxSelections ?? null) ||
        liveRound.votingMethodHistory.length !== prevClientHistoryLen
      ) {
        return {
          ok: false as const,
          errorCode: 'conflict',
          error:
            'Cấu hình phương thức bình chọn của vòng vừa được cập nhật ở phiên khác. Vui lòng đóng hộp thoại và mở lại để đồng bộ trước khi lưu.',
        };
      }

      let isPostResponseMethodUpgrade = false;
      if (liveRound.hasResponses) {
        const liveCheck = validatePostResponseMethodUpgrade({
          roundStatus: liveRound.status,
          prevMethod: liveRound.votingMethod,
          prevMaxSelections: liveRound.maxSelections ?? null,
          nextMethod: input.votingMethod,
          nextMaxSelections: normalizedMaxSelections,
        });
        if (!liveCheck.allowed) {
          return {
            ok: false as const,
            errorCode: 'incompatible_upgrade',
            error:
              liveCheck.reason ??
              'Không hỗ trợ chuyển đổi phương thức này sau khi vòng đã có phiếu.',
          };
        }
        isPostResponseMethodUpgrade = liveCheck.isMethodOrLimitChange;
      }

      attemptedPostResponseUpgrade = isPostResponseMethodUpgrade;
      const now = serverTimestamp();

      let roundUpdatePayload: Record<string, unknown>;
      if (liveRound.hasResponses && isPostResponseMethodUpgrade) {
        const actorUid = (adminUid ?? auth.currentUser?.uid ?? '').slice(0, 128);
        const livePrevMax =
          liveRound.votingMethod === 'multiple_choice' ||
          liveRound.votingMethod === 'multiple_with_favorite'
            ? (liveRound.maxSelections ?? null)
            : null;
        const historyEntry: VotingMethodChangeEntry = {
          fromMethod: liveRound.votingMethod,
          toMethod: input.votingMethod,
          fromMaxSelections: livePrevMax,
          toMaxSelections: normalizedMaxSelections,
          changedByUid: actorUid,
          changedAtMs: Date.now(),
        };
        const nextHistory = [
          ...liveRound.votingMethodHistory,
          historyEntry,
        ].slice(-10);

        roundUpdatePayload = {
          name,
          instructions,
          votingMethod: input.votingMethod,
          maxSelections: normalizedMaxSelections,
          deadlineAt,
          votingMethodChangedAt: now,
          votingMethodHistory: nextHistory,
          updatedAt: now,
        };
      } else if (liveRound.hasResponses) {
        roundUpdatePayload = {
          name,
          instructions,
          deadlineAt,
          updatedAt: now,
        };
      } else {
        roundUpdatePayload = {
          name,
          instructions,
          votingMethod: input.votingMethod,
          maxSelections: normalizedMaxSelections,
          deadlineAt,
          updatedAt: now,
        };
      }

      updatedRoundFields = Object.keys(roundUpdatePayload);
      tx.update(roundRef, roundUpdatePayload);

      // Keep parent project's denormalized open-round metadata synchronized atomically
      if (liveRound.status === 'open' && liveProject.openRoundId === round.roundId) {
        const projectUpdatePayload: Record<string, unknown> = {
          openRoundName: name,
          openRoundMethod: input.votingMethod,
          roundLabel: name.slice(0, PROJECT_ROUND_MAX),
          updatedAt: now,
        };
        updatedProjectFields = Object.keys(projectUpdatePayload);
        tx.update(projectRef, projectUpdatePayload);
      } else {
        updatedProjectFields = [];
      }

      return { ok: true as const, methodExpanded: isPostResponseMethodUpgrade };
    });
  } catch (error) {
    const errorCode = getFirebaseErrorCode(error) || 'unknown';
    const errorMessage = getFirebaseErrorMessage(error);

    console.error('[VoteLogo] Round configuration update failed', {
      operation: 'updateVotingRoundDetailsByAdmin',
      code: errorCode,
      message: errorMessage,
      projectId: project.projectId,
      roundId: round.roundId,
      roundFields: updatedRoundFields,
      projectFields: updatedProjectFields,
      isPostResponseMethodUpgrade: attemptedPostResponseUpgrade,
    });

    if (
      errorCode === 'unavailable' ||
      errorCode === 'deadline-exceeded' ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      return {
        ok: false,
        errorCode,
        error:
          'Không thể kết nối máy chủ Firestore (mạng không ổn định hoặc hết thời gian chờ). Dữ liệu trong biểu mẫu vẫn được giữ nguyên — vui lòng thử lưu lại.',
      };
    }

    if (errorCode === 'aborted' || errorCode === 'failed-precondition') {
      return {
        ok: false,
        errorCode,
        error:
          'Phát hiện xung đột cập nhật đồng thời trên dữ liệu vòng bình chọn. Dữ liệu trong biểu mẫu vẫn được giữ nguyên — vui lòng thử lưu lại.',
      };
    }

    if (errorCode === 'resource-exhausted') {
      return {
        ok: false,
        errorCode,
        error:
          'Firestore tạm chạm giới hạn hạn mức thao tác. Dữ liệu trong biểu mẫu vẫn được giữ nguyên — vui lòng thử lại sau.',
      };
    }

    if (
      errorCode === 'unauthenticated' ||
      !auth.currentUser ||
      auth.currentUser.isAnonymous
    ) {
      return {
        ok: false,
        errorCode,
        error:
          'Phiên đăng nhập quản trị Google không còn hiệu lực. Dữ liệu trong biểu mẫu vẫn được giữ nguyên — vui lòng đăng nhập lại bằng tài khoản quản trị.',
      };
    }

    if (errorCode === 'permission-denied') {
      return {
        ok: false,
        errorCode,
        error: attemptedPostResponseUpgrade
          ? 'Firestore từ chối lưu mở rộng phương thức bình chọn (permission-denied). Nguyên nhân có thể do Firestore Security Rules trên database chưa được cập nhật bản mới hoặc trạng thái vòng/dự án không còn khớp. Dữ liệu biểu mẫu vẫn được giữ nguyên (chi tiết mã lỗi và các trường cập nhật đã ghi trong Console).'
          : 'Firestore từ chối cập nhật cấu hình vòng (permission-denied). Nguyên nhân có thể do điều kiện Security Rules hoặc trạng thái vòng/dự án đã thay đổi. Dữ liệu biểu mẫu vẫn được giữ nguyên (chi tiết đã ghi trong Console).',
      };
    }

    return {
      ok: false,
      errorCode,
      error: `Không thể lưu cấu hình vòng bình chọn (mã lỗi: ${errorCode}). Dữ liệu trong biểu mẫu vẫn được giữ nguyên — vui lòng kiểm tra Console để biết chi tiết.`,
    };
  }
}

/**
 * Atomic Single-Open-Round Transaction:
 * Enforces in BOTH Firestore Transaction and Security Rules (getAfter) that:
 * 1. A project has at most ONE open round at any time (auto-closing any previously open round).
 * 2. Two different projects can run open rounds concurrently.
 * 3. A round CANNOT be opened unless validOptionCount >= 1.
 */
export async function openRoundAtomicallyByAdmin(
  projectId: string,
  targetRoundId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const projectRef = doc(db, 'projects', projectId);
  const targetRoundRef = doc(db, 'projects', projectId, 'rounds', targetRoundId);

  // Fetch live active valid option IDs so activeOptionIds on the round stays 100% synced for Rules
  let liveActiveOptionIds: string[] = [];
  try {
    const optSnap = await getDocs(
      query(
        collection(db, 'projects', projectId, 'rounds', targetRoundId, 'options'),
        limit(100)
      )
    );
    liveActiveOptionIds = sortLogoOptions(
      optSnap.docs.map((d) =>
        mapLogoOptionDoc(
          d.id,
          projectId,
          targetRoundId,
          d.data() as Record<string, unknown>
        )
      )
    )
      .filter((o) => o.active && o.images.length >= 1)
      .map((o) => o.optionId)
      .slice(0, 50);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.LIST,
      `projects/${projectId}/rounds/${targetRoundId}/options`
    );
  }

  try {
    const result = await runTransaction(db, async (tx) => {
      const [projectSnap, targetSnap] = await Promise.all([
        tx.get(projectRef),
        tx.get(targetRoundRef),
      ]);

      if (!projectSnap.exists()) {
        return { ok: false as const, error: 'Không tìm thấy dự án.' };
      }
      if (!targetSnap.exists()) {
        return { ok: false as const, error: 'Không tìm thấy vòng bình chọn.' };
      }

      const projectData = projectSnap.data() as Record<string, unknown>;
      const targetData = targetSnap.data() as Record<string, unknown>;

      if (projectData.status === 'archived') {
        return {
          ok: false as const,
          error: 'Không thể mở vòng bình chọn trong dự án đã lưu trữ.',
        };
      }

      if (targetData.status === 'cancelled') {
        return {
          ok: false as const,
          error:
            'Vòng đã hủy không thể mở lại trực tiếp. Hãy nhân bản thành bản nháp mới.',
        };
      }

      const targetHasResponses = Boolean(targetData.hasResponses);
      const validOptionCount = targetHasResponses
        ? typeof targetData.validOptionCount === 'number'
          ? targetData.validOptionCount
          : liveActiveOptionIds.length
        : liveActiveOptionIds.length;

      if (validOptionCount < 1) {
        return {
          ok: false as const,
          error:
            'Chưa thể mở bình chọn vì vòng này chưa có phương án logo hợp lệ. Hãy thêm ít nhất 1 phương án đã tải ảnh lên trước khi mở vòng.',
        };
      }

      const prevOpenRoundId =
        typeof projectData.openRoundId === 'string'
          ? projectData.openRoundId
          : '';
      const now = serverTimestamp();

      if (prevOpenRoundId && prevOpenRoundId !== targetRoundId) {
        const prevRoundRef = doc(
          db,
          'projects',
          projectId,
          'rounds',
          prevOpenRoundId
        );
        const prevRoundSnap = await tx.get(prevRoundRef);
        if (prevRoundSnap.exists()) {
          tx.update(prevRoundRef, {
            status: 'closed',
            closedAt: now,
            updatedAt: now,
          });
        }
      }

      const targetName =
        typeof targetData.name === 'string' ? targetData.name : 'Vòng bình chọn';
      const targetMethod =
        typeof targetData.votingMethod === 'string'
          ? targetData.votingMethod
          : 'single_choice';

      const targetPublishMode =
        typeof targetData.publishMode === 'string'
          ? targetData.publishMode
          : 'private';

      if (targetHasResponses) {
        tx.update(targetRoundRef, {
          status: 'open',
          closedAt: null,
          publishMode: 'private',
          publishedAt: null,
          updatedAt: now,
        });
      } else {
        tx.update(targetRoundRef, {
          status: 'open',
          validOptionCount: Math.min(500, liveActiveOptionIds.length),
          activeOptionIds: liveActiveOptionIds,
          openedAt: now,
          closedAt: null,
          publishMode: 'private',
          publishedAt: null,
          updatedAt: now,
        });
      }

      if (targetPublishMode !== 'private') {
        tx.delete(
          doc(
            db,
            'projects',
            projectId,
            'rounds',
            targetRoundId,
            'publishedResults',
            'summary'
          )
        );
        tx.delete(
          doc(
            db,
            'projects',
            projectId,
            'rounds',
            targetRoundId,
            'publishedResults',
            'detailed'
          )
        );
      }

      tx.update(projectRef, {
        openRoundId: targetRoundId,
        openRoundName: targetName,
        openRoundMethod: targetMethod,
        roundLabel: targetName.slice(0, PROJECT_ROUND_MAX),
        logoCount: Math.min(500, validOptionCount),
        status: 'open',
        active: true,
        isPublished: true,
        updatedAt: now,
      });

      return { ok: true as const };
    });

    return result;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `projects/${projectId}/rounds/${targetRoundId}`
    );
  }
}

/**
 * Atomically transitions a round to 'gallery' (Exhibition mode) or back to 'draft'.
 * - Never permitted once a round already has ballot responses (hasResponses === true).
 * - When transitioning to 'gallery', syncs activeOptionIds/validOptionCount and
 *   publishes a draft parent project so members can view the exhibition immediately.
 * - If transitioning out of 'open', clears project.openRoundId atomically.
 */
export async function setRoundStatusToGalleryOrDraftByAdmin(
  projectId: string,
  roundId: string,
  nextStatus: 'gallery' | 'draft'
): Promise<{ ok: true } | { ok: false; error: string }> {
  const projectRef = doc(db, 'projects', projectId);
  const roundRef = doc(db, 'projects', projectId, 'rounds', roundId);

  let liveActiveOptionIds: string[] = [];
  let firstCoverImageUrl = '';
  if (nextStatus === 'gallery') {
    try {
      const optSnap = await getDocs(
        query(
          collection(db, 'projects', projectId, 'rounds', roundId, 'options'),
          limit(100)
        )
      );
      const validOptions = sortLogoOptions(
        optSnap.docs.map((d) =>
          mapLogoOptionDoc(
            d.id,
            projectId,
            roundId,
            d.data() as Record<string, unknown>
          )
        )
      ).filter((o) => o.active && o.images.length >= 1);

      liveActiveOptionIds = validOptions.map((o) => o.optionId).slice(0, 50);
      firstCoverImageUrl =
        validOptions[0]?.coverImageUrl ||
        validOptions[0]?.images[0]?.secureUrl ||
        '';
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `projects/${projectId}/rounds/${roundId}/options`
      );
    }
  }

  try {
    const result = await runTransaction(db, async (tx) => {
      const [projectSnap, roundSnap] = await Promise.all([
        tx.get(projectRef),
        tx.get(roundRef),
      ]);

      if (!projectSnap.exists() || !roundSnap.exists()) {
        return {
          ok: false as const,
          error: 'Không tìm thấy dự án hoặc vòng bình chọn.',
        };
      }

      const projectData = projectSnap.data() as Record<string, unknown>;
      const roundData = roundSnap.data() as Record<string, unknown>;

      if (nextStatus === 'gallery' && projectData.status === 'archived') {
        return {
          ok: false as const,
          error: 'Không thể mở thưởng lãm trong dự án đã lưu trữ.',
        };
      }

      if (roundData.status === 'cancelled') {
        return {
          ok: false as const,
          error:
            'Vòng đã hủy không thể chuyển trạng thái trực tiếp. Hãy nhân bản thành bản nháp mới.',
        };
      }

      if (Boolean(roundData.hasResponses)) {
        return {
          ok: false as const,
          error:
            nextStatus === 'gallery'
              ? 'Vòng đã có phiếu bình chọn, không thể chuyển sang chế độ thưởng lãm.'
              : 'Vòng đã có phiếu bình chọn, không thể đưa về bản nháp.',
        };
      }

      const now = serverTimestamp();
      const prevOpenRoundId =
        typeof projectData.openRoundId === 'string'
          ? projectData.openRoundId
          : '';
      const existingPublishMode =
        typeof roundData.publishMode === 'string'
          ? roundData.publishMode
          : 'private';

      if (nextStatus === 'gallery') {
        tx.update(roundRef, {
          status: 'gallery',
          validOptionCount: Math.min(500, liveActiveOptionIds.length),
          activeOptionIds: liveActiveOptionIds,
          closedAt: null,
          publishMode: 'private',
          publishedAt: null,
          updatedAt: now,
        });
      } else {
        tx.update(roundRef, {
          status: 'draft',
          closedAt: null,
          publishMode: 'private',
          publishedAt: null,
          updatedAt: now,
        });
      }

      if (existingPublishMode !== 'private') {
        tx.delete(
          doc(
            db,
            'projects',
            projectId,
            'rounds',
            roundId,
            'publishedResults',
            'summary'
          )
        );
        tx.delete(
          doc(
            db,
            'projects',
            projectId,
            'rounds',
            roundId,
            'publishedResults',
            'detailed'
          )
        );
      }

      const projectUpdates: Record<string, unknown> = {
        updatedAt: now,
      };
      let needsProjectUpdate = false;

      if (prevOpenRoundId === roundId) {
        projectUpdates.openRoundId = '';
        projectUpdates.openRoundName = '';
        projectUpdates.openRoundMethod = '';
        needsProjectUpdate = true;
      }

      if (nextStatus === 'gallery') {
        if (projectData.status === 'draft' || !projectData.isPublished) {
          projectUpdates.status = 'open';
          projectUpdates.active = true;
          projectUpdates.isPublished = true;
          needsProjectUpdate = true;
        }
        const existingCover =
          typeof projectData.coverImageUrl === 'string'
            ? projectData.coverImageUrl
            : '';
        if (!existingCover && firstCoverImageUrl) {
          projectUpdates.coverImageUrl = firstCoverImageUrl;
          needsProjectUpdate = true;
        }
        if (
          !prevOpenRoundId ||
          prevOpenRoundId === roundId
        ) {
          projectUpdates.logoCount = Math.min(500, liveActiveOptionIds.length);
          needsProjectUpdate = true;
        }
      }

      if (needsProjectUpdate) {
        tx.update(projectRef, projectUpdates);
      }

      return { ok: true as const };
    });

    return result;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `projects/${projectId}/rounds/${roundId}`
    );
  }
}

/**
 * Atomically transitions a round to 'closed' or 'cancelled' and clears
 * project.openRoundId if this round was the currently open round.
 */
export async function closeOrCancelRoundAtomicallyByAdmin(
  projectId: string,
  roundId: string,
  nextStatus: 'closed' | 'cancelled'
): Promise<{ ok: true } | { ok: false; error: string }> {
  const projectRef = doc(db, 'projects', projectId);
  const roundRef = doc(db, 'projects', projectId, 'rounds', roundId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const [projectSnap, roundSnap] = await Promise.all([
        tx.get(projectRef),
        tx.get(roundRef),
      ]);

      if (!projectSnap.exists() || !roundSnap.exists()) {
        return {
          ok: false as const,
          error: 'Không tìm thấy dự án hoặc vòng bình chọn.',
        };
      }

      const projectData = projectSnap.data() as Record<string, unknown>;
      const prevOpenRoundId =
        typeof projectData.openRoundId === 'string'
          ? projectData.openRoundId
          : '';
      const now = serverTimestamp();

      const roundData = roundSnap.data() as Record<string, unknown>;
      const existingPublishMode =
        typeof roundData.publishMode === 'string'
          ? roundData.publishMode
          : 'private';

      if (nextStatus === 'cancelled') {
        tx.update(roundRef, {
          status: nextStatus,
          closedAt: now,
          publishMode: 'private',
          publishedAt: null,
          updatedAt: now,
        });
        if (existingPublishMode !== 'private') {
          tx.delete(
            doc(
              db,
              'projects',
              projectId,
              'rounds',
              roundId,
              'publishedResults',
              'summary'
            )
          );
          tx.delete(
            doc(
              db,
              'projects',
              projectId,
              'rounds',
              roundId,
              'publishedResults',
              'detailed'
            )
          );
        }
      } else {
        tx.update(roundRef, {
          status: nextStatus,
          closedAt: now,
          updatedAt: now,
        });
      }

      if (prevOpenRoundId === roundId) {
        tx.update(projectRef, {
          openRoundId: '',
          openRoundName: '',
          openRoundMethod: '',
          roundLabel:
            nextStatus === 'closed'
              ? 'Đã đóng vòng gần nhất'
              : 'Chưa mở vòng bình chọn',
          updatedAt: now,
        });
      }

      return { ok: true as const };
    });

    return result;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `projects/${projectId}/rounds/${roundId}`
    );
  }
}

/* ============================================================================
 * ROUND LOGO OPTIONS REPOSITORY (/projects/{projectId}/rounds/{roundId}/options)
 * Fixed immutable codes A, B, C..., <= 20 images/option, atomic validOptionCount sync
 * ========================================================================== */

export function subscribeRoundOptionsForAdmin(
  projectId: string,
  roundId: string,
  onData: (options: LogoOptionRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = `projects/${projectId}/rounds/${roundId}/options`;
  const q = query(
    collection(db, 'projects', projectId, 'rounds', roundId, 'options'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) =>
        mapLogoOptionDoc(
          d.id,
          projectId,
          roundId,
          d.data() as Record<string, unknown>
        )
      );
      onData(sortLogoOptions(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

export function subscribeRoundActiveOptions(
  projectId: string,
  roundId: string,
  onData: (options: LogoOptionRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = `projects/${projectId}/rounds/${roundId}/options`;
  const q = query(
    collection(db, 'projects', projectId, 'rounds', roundId, 'options'),
    where('active', '==', true),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) =>
        mapLogoOptionDoc(
          d.id,
          projectId,
          roundId,
          d.data() as Record<string, unknown>
        )
      );
      onData(sortLogoOptions(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

export async function createLogoOptionByAdmin(
  project: ProjectRecord,
  round: VotingRoundRecord,
  input: {
    optionId?: string;
    code?: string;
    conceptName: string;
    description: string;
    images: OptionImageAsset[];
    active: boolean;
  },
  existingOptions: LogoOptionRecord[],
  uid: string
): Promise<
  { ok: true; optionId: string; code: string } | { ok: false; error: string }
> {
  if (round.status === 'closed' || round.status === 'cancelled') {
    return {
      ok: false,
      error:
        'Vòng đã đóng hoặc đã hủy nên không thể thêm phương án mới. Hãy nhân bản sang vòng mới nếu muốn tiếp tục.',
    };
  }

  const imgCheck = normalizeAndValidateOptionImages(input.images);
  if (!imgCheck.ok) {
    return { ok: false, error: imgCheck.error };
  }

  if (round.hasResponses && (!input.active || imgCheck.images.length < 1)) {
    return {
      ok: false,
      error:
        'Vòng đang mở đã có phiếu bình chọn yêu cầu phương án mới phải có ít nhất 1 hình ảnh và ở trạng thái hiển thị.',
    };
  }

  const nextCode =
    input.code && /^[A-Z]{1,8}$/.test(input.code)
      ? input.code
      : getNextOptionCode(existingOptions.map((o) => o.code));

  const optionId =
    input.optionId && /^[a-zA-Z0-9_-]{2,64}$/.test(input.optionId)
      ? input.optionId
      : generateFixedOptionId(nextCode);

  const conceptName = normalizeDisplayName(input.conceptName).slice(
    0,
    OPTION_CONCEPT_NAME_MAX
  );
  const description = input.description.trim().slice(0, OPTION_DESCRIPTION_MAX);
  const sortOrder = Math.min(
    500,
    Math.max(
      0,
      existingOptions.reduce((max, o) => Math.max(max, o.sortOrder), -1) + 1
    )
  );

  const projectRef = doc(db, 'projects', project.projectId);
  const roundRef = doc(db, 'projects', project.projectId, 'rounds', round.roundId);
  const optionRef = doc(
    db,
    'projects',
    project.projectId,
    'rounds',
    round.roundId,
    'options',
    optionId
  );

  const fallbackExistingValidIds = existingOptions
    .filter((o) => o.active && o.images.length >= 1)
    .map((o) => o.optionId);

  let txPhase: 'read' | 'commit' = 'read';
  let diagRoundStatus: string = round.status;
  let diagHasResponses: boolean = Boolean(round.hasResponses);
  let diagActiveIdsBeforeCount: number = fallbackExistingValidIds.length;
  let diagActiveIdsAfterCount: number = fallbackExistingValidIds.length;
  let diagWrittenFieldsByDoc: {
    option: string[];
    round: string[];
    project: string[] | null;
  } = { option: [], round: [], project: null };

  try {
    const txResult = await runTransaction(db, async (tx) => {
      txPhase = 'read';
      const [projectSnap, roundSnap, optionSnap] = await Promise.all([
        tx.get(projectRef),
        tx.get(roundRef),
        tx.get(optionRef),
      ]);

      if (!projectSnap.exists()) {
        return { ok: false as const, error: 'Không tìm thấy dự án.' };
      }
      if (!roundSnap.exists()) {
        return { ok: false as const, error: 'Không tìm thấy vòng bình chọn.' };
      }
      if (optionSnap.exists()) {
        return {
          ok: false as const,
          error:
            'Mã phương án vừa tạo bị trùng trên máy chủ. Vui lòng thử lưu lại.',
        };
      }

      const liveProject = projectSnap.data() as Record<string, unknown>;
      const liveRound = roundSnap.data() as Record<string, unknown>;
      const liveStatus =
        typeof liveRound.status === 'string' ? liveRound.status : round.status;
      const liveHasResponses = Boolean(liveRound.hasResponses);
      diagRoundStatus = liveStatus;
      diagHasResponses = liveHasResponses;

      if (liveStatus === 'closed' || liveStatus === 'cancelled') {
        return {
          ok: false as const,
          error:
            'Vòng đã đóng hoặc đã hủy nên không thể thêm phương án mới.',
        };
      }

      const isNewValid = input.active && imgCheck.images.length >= 1;
      if (liveHasResponses) {
        if (liveStatus !== 'open') {
          return {
            ok: false as const,
            error:
              'Chỉ có thể thêm phương án mới vào vòng đang mở bình chọn khi đã có phiếu.',
          };
        }
        if (!isNewValid) {
          return {
            ok: false as const,
            error:
              'Vòng đã nhận phiếu yêu cầu phương án mới phải có ít nhất 1 ảnh hợp lệ và đang hiển thị.',
          };
        }
      }

      const rawLiveActiveIds = Array.isArray(liveRound.activeOptionIds)
        ? liveRound.activeOptionIds.filter(
            (id): id is string => typeof id === 'string' && id.length > 0
          )
        : [];
      const baseActiveIds =
        rawLiveActiveIds.length > 0
          ? rawLiveActiveIds
          : fallbackExistingValidIds;

      const dedupedBase = Array.from(new Set(baseActiveIds)).filter(
        (id) => id !== optionId
      );
      diagActiveIdsBeforeCount = dedupedBase.length;

      if (isNewValid && dedupedBase.length >= 50) {
        return {
          ok: false as const,
          error: 'Mỗi vòng bình chọn hỗ trợ tối đa 50 phương án logo hợp lệ.',
        };
      }

      // Append new optionId strictly at the tail so Rules can verify nextIds[last] in O(1)
      const nextActiveOptionIds = isNewValid
        ? [...dedupedBase, optionId]
        : dedupedBase;
      const nextValidOptionCount = nextActiveOptionIds.length;
      diagActiveIdsAfterCount = nextValidOptionCount;
      const now = serverTimestamp();

      const optionPayload: Record<string, unknown> = {
        optionId,
        projectId: project.projectId,
        roundId: round.roundId,
        code: nextCode,
        conceptName,
        description,
        coverImageUrl: imgCheck.coverImageUrl,
        coverPublicId: imgCheck.coverPublicId,
        images: imgCheck.images,
        imageCount: imgCheck.images.length,
        imageKeys: buildOptionImageKeys(imgCheck.images),
        lastImageAddedAt: null,
        sortOrder,
        active: input.active,
        clonedFromOptionId: '',
        createdByUid: uid,
        createdAt: now,
        updatedAt: now,
      };

      const roundPayload: Record<string, unknown> = liveHasResponses
        ? {
            activeOptionIds: nextActiveOptionIds,
            validOptionCount: Math.min(500, nextValidOptionCount),
            lastContentUpdatedAt: now,
            updatedAt: now,
          }
        : {
            activeOptionIds: nextActiveOptionIds,
            validOptionCount: Math.min(500, nextValidOptionCount),
            updatedAt: now,
          };

      const liveOpenRoundId =
        typeof liveProject.openRoundId === 'string'
          ? liveProject.openRoundId
          : '';
      const liveCoverUrl =
        typeof liveProject.coverImageUrl === 'string'
          ? liveProject.coverImageUrl
          : '';
      const isOpenRound =
        liveStatus === 'open' || liveOpenRoundId === round.roundId;
      const shouldSetProjectCover =
        !liveCoverUrl && Boolean(imgCheck.coverImageUrl) && input.active;

      let projectUpdate: Record<string, unknown> | null = null;
      if (isOpenRound || shouldSetProjectCover) {
        projectUpdate = { updatedAt: now };
        if (isOpenRound) {
          projectUpdate.logoCount = Math.min(500, nextValidOptionCount);
        }
        if (shouldSetProjectCover) {
          projectUpdate.coverImageUrl = imgCheck.coverImageUrl;
        }
      }

      diagWrittenFieldsByDoc = {
        option: Object.keys(optionPayload),
        round: Object.keys(roundPayload),
        project: projectUpdate ? Object.keys(projectUpdate) : null,
      };

      txPhase = 'commit';
      tx.set(optionRef, optionPayload);
      tx.update(roundRef, roundPayload);
      if (projectUpdate) {
        tx.update(projectRef, projectUpdate);
      }

      return { ok: true as const, optionId, code: nextCode };
    });

    return txResult;
  } catch (error) {
    const errCode =
      typeof (error as { code?: unknown })?.code === 'string'
        ? (error as { code: string }).code
        : 'unknown';
    const errMessage = error instanceof Error ? error.message : String(error);
    console.error('[VoteLogo][createLogoOptionByAdmin] Transaction failed', {
      operation: 'createLogoOptionByAdmin',
      phase: txPhase,
      errorCode: errCode,
      errorMessage: errMessage,
      projectId: project.projectId,
      roundId: round.roundId,
      optionId,
      imageCount: imgCheck.images.length,
      roundStatus: diagRoundStatus,
      hasResponses: diagHasResponses,
      activeOptionIdsCountBefore: diagActiveIdsBeforeCount,
      activeOptionIdsCountAfter: diagActiveIdsAfterCount,
      writtenFieldsByDoc: diagWrittenFieldsByDoc,
    });
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `projects/${project.projectId}/rounds/${round.roundId} (tx:${txPhase} option=${optionId}, round, project=${diagWrittenFieldsByDoc.project ? 'updated' : 'skipped'})`
    );
  }
}

export async function updateLogoOptionByAdmin(
  project: ProjectRecord,
  round: VotingRoundRecord,
  option: LogoOptionRecord,
  updates: {
    conceptName?: string;
    description?: string;
    images?: OptionImageAsset[];
    active?: boolean;
  },
  allOptions: LogoOptionRecord[]
): Promise<{ ok: true } | { ok: false; error: string }> {
  const nextConceptName =
    updates.conceptName !== undefined
      ? normalizeDisplayName(updates.conceptName).slice(
          0,
          OPTION_CONCEPT_NAME_MAX
        )
      : option.conceptName;
  const nextDescription =
    updates.description !== undefined
      ? updates.description.trim().slice(0, OPTION_DESCRIPTION_MAX)
      : option.description;

  // Stage 10 Selective Option Lock:
  // Once responses exist, Admin may still append supplemental images, reorder images,
  // edit captions, and fix typos in conceptName/description while preserving optionId,
  // code, cover design, active status, sortOrder, and every previously published image.
  if (round.hasResponses) {
    const triesToggleActive =
      updates.active !== undefined && updates.active !== option.active;
    if (triesToggleActive) {
      return {
        ok: false,
        error:
          'Vòng này đã có phiếu bình chọn nên không thể ẩn hoặc xóa phương án logo.',
      };
    }

    const optionRef = doc(
      db,
      'projects',
      project.projectId,
      'rounds',
      round.roundId,
      'options',
      option.optionId
    );

    const selectivePayload: Record<string, unknown> = {
      conceptName: nextConceptName,
      description: nextDescription,
      updatedAt: serverTimestamp(),
    };

    if (updates.images !== undefined) {
      const selectiveCheck = validateSelectiveOptionImageUpdate(
        option,
        updates.images
      );
      if (!selectiveCheck.ok) {
        return { ok: false, error: selectiveCheck.error };
      }

      selectivePayload.images = selectiveCheck.images;
      selectivePayload.imageCount = selectiveCheck.images.length;
      selectivePayload.imageKeys = selectiveCheck.imageKeys;
      if (selectiveCheck.addedCount > 0) {
        selectivePayload.lastImageAddedAt = serverTimestamp();
      }
    }

    try {
      await updateDoc(optionRef, selectivePayload);
      return { ok: true };
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `projects/${project.projectId}/rounds/${round.roundId}/options/${option.optionId}`
      );
    }
  }

  const nextImagesInput = updates.images ?? option.images;
  const imgCheck = normalizeAndValidateOptionImages(nextImagesInput);
  if (!imgCheck.ok) {
    return { ok: false, error: imgCheck.error };
  }

  const nextActive = updates.active ?? option.active;

  const nextOptions = allOptions.map((item) =>
    item.optionId === option.optionId
      ? {
          ...item,
          active: nextActive,
          images: imgCheck.images,
          coverImageUrl: imgCheck.coverImageUrl,
        }
      : item
  );
  const nextActiveOptionIds = Array.from(
    new Set(
      nextOptions
        .filter((o) => o.active && o.images.length >= 1)
        .map((o) => o.optionId)
    )
  ).slice(0, 50);
  const nextValidOptionCount = nextActiveOptionIds.length;

  if (round.status === 'open' && nextValidOptionCount < 1) {
    return {
      ok: false,
      error:
        'Vòng đang mở bắt buộc phải giữ lại ít nhất 1 phương án logo hợp lệ có ảnh. Hãy đóng vòng trước nếu muốn ẩn toàn bộ phương án.',
    };
  }

  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.update(
    doc(
      db,
      'projects',
      project.projectId,
      'rounds',
      round.roundId,
      'options',
      option.optionId
    ),
    {
      conceptName: nextConceptName,
      description: nextDescription,
      coverImageUrl: imgCheck.coverImageUrl,
      coverPublicId: imgCheck.coverPublicId,
      images: imgCheck.images,
      imageCount: imgCheck.images.length,
      imageKeys: buildOptionImageKeys(imgCheck.images),
      lastImageAddedAt: null,
      active: nextActive,
      updatedAt: now,
    }
  );

  batch.update(doc(db, 'projects', project.projectId, 'rounds', round.roundId), {
    validOptionCount: Math.min(500, nextValidOptionCount),
    activeOptionIds: nextActiveOptionIds,
    updatedAt: now,
  });

  if (
    round.status === 'open' ||
    project.openRoundId === round.roundId ||
    (!project.coverImageUrl && Boolean(imgCheck.coverImageUrl) && nextActive)
  ) {
    const projectUpdate: Record<string, unknown> = { updatedAt: now };
    if (round.status === 'open' || project.openRoundId === round.roundId) {
      projectUpdate.logoCount = Math.min(500, nextValidOptionCount);
    }
    if (!project.coverImageUrl && imgCheck.coverImageUrl && nextActive) {
      projectUpdate.coverImageUrl = imgCheck.coverImageUrl;
    }
    batch.update(doc(db, 'projects', project.projectId), projectUpdate);
  }

  try {
    await batch.commit();
    return { ok: true };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `projects/${project.projectId}/rounds/${round.roundId}/options/${option.optionId}`
    );
  }
}

/**
 * Atomically updates display order (`sortOrder`) for options in a round — allowed BOTH before
 * and after responses exist (powered by lightweight `isValidOptionOrderUpdate` in firestore.rules).
 * - For adjacent 2-option swaps without duplicate-order collisions: uses `runTransaction` to read
 *   live server `sortOrder` values and swap ONLY those 2 documents atomically (prevents stale overwrites).
 * - If duplicate `sortOrder` collisions exist (legacy tie-break): normalizes all changed docs in
 *   ONE single atomic `writeBatch` (zero partial writes, zero uncoordinated chunking).
 */
export async function reorderLogoOptionsByAdmin(
  projectId: string,
  roundId: string,
  orderedOptions: LogoOptionRecord[],
  _roundHasResponses = false,
  swapPair?: [LogoOptionRecord, LogoOptionRecord]
): Promise<void> {
  if (swapPair) {
    const [first, second] = swapPair;
    const firstRef = doc(
      db,
      'projects',
      projectId,
      'rounds',
      roundId,
      'options',
      first.optionId
    );
    const secondRef = doc(
      db,
      'projects',
      projectId,
      'rounds',
      roundId,
      'options',
      second.optionId
    );

    const otherOrders = new Set(
      orderedOptions
        .filter(
          (opt) =>
            opt.optionId !== first.optionId && opt.optionId !== second.optionId
        )
        .map((opt) => opt.sortOrder)
    );

    try {
      const swapped = await runTransaction(db, async (tx) => {
        const [firstSnap, secondSnap] = await Promise.all([
          tx.get(firstRef),
          tx.get(secondRef),
        ]);
        if (!firstSnap.exists() || !secondSnap.exists()) {
          throw new Error(
            'Không tìm thấy phương án logo trên máy chủ để đổi vị trí.'
          );
        }

        const liveFirstOrder = Number(
          (firstSnap.data() as Record<string, unknown>).sortOrder ??
            first.sortOrder
        );
        const liveSecondOrder = Number(
          (secondSnap.data() as Record<string, unknown>).sortOrder ??
            second.sortOrder
        );

        const hasCollision =
          !Number.isFinite(liveFirstOrder) ||
          !Number.isFinite(liveSecondOrder) ||
          liveFirstOrder === liveSecondOrder ||
          otherOrders.has(liveFirstOrder) ||
          otherOrders.has(liveSecondOrder);

        if (hasCollision) {
          return false;
        }

        const now = serverTimestamp();
        tx.update(firstRef, { sortOrder: liveSecondOrder, updatedAt: now });
        tx.update(secondRef, { sortOrder: liveFirstOrder, updatedAt: now });
        return true;
      });

      if (swapped) {
        return;
      }
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `projects/${projectId}/rounds/${roundId}/options`
      );
    }
  }

  // Tie-break / full normalization: ONE single atomic writeBatch (safe for 20-50+ options
  // because isValidOptionOrderUpdate checks only ['sortOrder', 'updatedAt'] + cached isAdmin()).
  const updates = orderedOptions
    .map((opt, idx) => ({ opt, idx }))
    .filter(({ opt, idx }) => opt.sortOrder !== idx);

  if (updates.length === 0) return;

  const batch = writeBatch(db);
  const now = serverTimestamp();
  updates.forEach(({ opt, idx }) => {
    batch.update(
      doc(db, 'projects', projectId, 'rounds', roundId, 'options', opt.optionId),
      {
        sortOrder: Math.min(500, Math.max(0, idx)),
        updatedAt: now,
      }
    );
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `projects/${projectId}/rounds/${roundId}/options`
    );
  }
}

/* ============================================================================
 * LOGOS SUBCOLLECTION REPOSITORY (/projects/{projectId}/logos/{logoId})
 * ========================================================================== */

export function subscribeProjectActiveLogos(
  projectId: string,
  onData: (logos: LogoDesignRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = `projects/${projectId}/logos`;
  const q = query(
    collection(db, 'projects', projectId, 'logos'),
    where('active', '==', true),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) =>
        mapLogoDoc(d.id, projectId, d.data() as Record<string, unknown>)
      );
      onData(sortLogos(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

export function subscribeProjectAllLogosForAdmin(
  projectId: string,
  onData: (logos: LogoDesignRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = `projects/${projectId}/logos`;
  const q = query(collection(db, 'projects', projectId, 'logos'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) =>
        mapLogoDoc(d.id, projectId, d.data() as Record<string, unknown>)
      );
      onData(sortLogos(items));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

async function syncProjectLogoSummary(
  projectId: string,
  nextLogos: LogoDesignRecord[],
  preferredCoverUrl?: string
): Promise<void> {
  const activeLogos = sortLogos(nextLogos).filter((l) => l.active);
  const payload: Record<string, unknown> = {
    logoCount: activeLogos.length,
    updatedAt: serverTimestamp(),
  };

  if (preferredCoverUrl !== undefined) {
    payload.coverImageUrl = preferredCoverUrl;
  } else if (activeLogos.length === 0) {
    payload.coverImageUrl = '';
  }

  try {
    await updateDoc(doc(db, 'projects', projectId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}`);
  }
}

export async function createLogoByAdmin(
  project: ProjectRecord,
  input: {
    code: string;
    title: string;
    directionLabel: string;
    conceptNote: string;
    imageUrl: string;
    cloudinaryPublicId: string;
    width: number;
    height: number;
    active: boolean;
    setAsCover?: boolean;
  },
  existingLogos: LogoDesignRecord[],
  uid: string
): Promise<{ ok: true; logoId: string } | { ok: false; error: string }> {
  const code = normalizeDisplayName(input.code)
    .toUpperCase()
    .slice(0, LOGO_CODE_MAX);
  const title = normalizeDisplayName(input.title).slice(0, LOGO_TITLE_MAX);
  const directionLabel = normalizeDisplayName(input.directionLabel).slice(
    0,
    LOGO_DIRECTION_MAX
  );
  const conceptNote = input.conceptNote.trim().slice(0, LOGO_CONCEPT_MAX);
  const urlCheck = validateHttpsImageUrl(input.imageUrl);

  if (!code) {
    return {
      ok: false,
      error: 'Vui lòng nhập mã mẫu thiết kế (ví dụ: BH-01).',
    };
  }
  if (!title) {
    return { ok: false, error: 'Vui lòng nhập tên phương án logo.' };
  }
  if (!urlCheck.valid) {
    return { ok: false, error: urlCheck.error ?? 'Đường dẫn ảnh không hợp lệ.' };
  }

  const logoId = generateFixedLogoId(code);
  const sortOrder =
    existingLogos.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1;
  const cloudinaryPublicId = input.cloudinaryPublicId
    .trim()
    .slice(0, CLOUDINARY_PUBLIC_ID_MAX);
  const width = Math.max(0, Math.min(20000, Math.round(input.width || 0)));
  const height = Math.max(0, Math.min(20000, Math.round(input.height || 0)));

  const path = `projects/${project.projectId}/logos/${logoId}`;

  try {
    await setDoc(doc(db, 'projects', project.projectId, 'logos', logoId), {
      logoId,
      projectId: project.projectId,
      code,
      title,
      directionLabel,
      conceptNote,
      imageUrl: urlCheck.url,
      cloudinaryPublicId,
      width,
      height,
      sortOrder,
      active: input.active,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const createdRecord: LogoDesignRecord = {
      logoId,
      projectId: project.projectId,
      code,
      title,
      directionLabel,
      conceptNote,
      imageUrl: urlCheck.url,
      cloudinaryPublicId,
      width,
      height,
      sortOrder,
      active: input.active,
      createdByUid: uid,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };

    const shouldSetCover =
      Boolean(input.setAsCover) || (!project.coverImageUrl && input.active);
    await syncProjectLogoSummary(
      project.projectId,
      [...existingLogos, createdRecord],
      shouldSetCover ? urlCheck.url : undefined
    );

    return { ok: true, logoId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateLogoByAdmin(
  project: ProjectRecord,
  logo: LogoDesignRecord,
  updates: {
    code: string;
    title: string;
    directionLabel: string;
    conceptNote: string;
    imageUrl: string;
    cloudinaryPublicId: string;
    width: number;
    height: number;
    active: boolean;
    setAsCover?: boolean;
  },
  allLogos: LogoDesignRecord[]
): Promise<{ ok: true } | { ok: false; error: string }> {
  const code = normalizeDisplayName(updates.code)
    .toUpperCase()
    .slice(0, LOGO_CODE_MAX);
  const title = normalizeDisplayName(updates.title).slice(0, LOGO_TITLE_MAX);
  const directionLabel = normalizeDisplayName(updates.directionLabel).slice(
    0,
    LOGO_DIRECTION_MAX
  );
  const conceptNote = updates.conceptNote.trim().slice(0, LOGO_CONCEPT_MAX);
  const urlCheck = validateHttpsImageUrl(updates.imageUrl);

  if (!code) {
    return { ok: false, error: 'Vui lòng nhập mã mẫu thiết kế.' };
  }
  if (!title) {
    return { ok: false, error: 'Vui lòng nhập tên phương án logo.' };
  }
  if (!urlCheck.valid) {
    return { ok: false, error: urlCheck.error ?? 'Đường dẫn ảnh không hợp lệ.' };
  }

  const cloudinaryPublicId = updates.cloudinaryPublicId
    .trim()
    .slice(0, CLOUDINARY_PUBLIC_ID_MAX);
  const width = Math.max(0, Math.min(20000, Math.round(updates.width || 0)));
  const height = Math.max(0, Math.min(20000, Math.round(updates.height || 0)));

  const path = `projects/${project.projectId}/logos/${logo.logoId}`;

  try {
    await updateDoc(doc(db, 'projects', project.projectId, 'logos', logo.logoId), {
      code,
      title,
      directionLabel,
      conceptNote,
      imageUrl: urlCheck.url,
      cloudinaryPublicId,
      width,
      height,
      active: updates.active,
      updatedAt: serverTimestamp(),
    });

    const nextLogos = allLogos.map((item) =>
      item.logoId === logo.logoId
        ? {
            ...item,
            code,
            title,
            directionLabel,
            conceptNote,
            imageUrl: urlCheck.url,
            cloudinaryPublicId,
            width,
            height,
            active: updates.active,
          }
        : item
    );

    const nextCover = updates.setAsCover
      ? urlCheck.url
      : project.coverImageUrl === logo.imageUrl && urlCheck.url !== logo.imageUrl
        ? urlCheck.url
        : undefined;

    await syncProjectLogoSummary(project.projectId, nextLogos, nextCover);

    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reorderLogosByAdmin(
  projectId: string,
  first: LogoDesignRecord,
  second: LogoDesignRecord
): Promise<void> {
  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.update(doc(db, 'projects', projectId, 'logos', first.logoId), {
    sortOrder: second.sortOrder,
    updatedAt: now,
  });
  batch.update(doc(db, 'projects', projectId, 'logos', second.logoId), {
    sortOrder: first.sortOrder,
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `projects/${projectId}/logos`
    );
  }
}

export interface ProjectCoverCandidate {
  optionId: string;
  roundId: string;
  roundName: string;
  roundNumber: number;
  code: string;
  conceptName: string;
  coverImageUrl: string;
}

/**
 * Fetches logo options (with images) across a project's rounds so Admin can
 * pick any logo option as the project's representative cover image.
 */
export async function fetchProjectCoverCandidatesForAdmin(
  projectId: string
): Promise<ProjectCoverCandidate[]> {
  try {
    const roundsSnap = await getDocs(
      query(collection(db, 'projects', projectId, 'rounds'), limit(20))
    );
    const rounds = sortRounds(
      roundsSnap.docs.map((d) =>
        mapVotingRoundDoc(d.id, projectId, d.data() as Record<string, unknown>)
      )
    );

    const perRoundLists = await Promise.all(
      rounds.map(async (round) => {
        const optSnap = await getDocs(
          query(
            collection(db, 'projects', projectId, 'rounds', round.roundId, 'options'),
            limit(50)
          )
        );
        return sortLogoOptions(
          optSnap.docs.map((d) =>
            mapLogoOptionDoc(
              d.id,
              projectId,
              round.roundId,
              d.data() as Record<string, unknown>
            )
          )
        )
          .filter((opt) => Boolean(opt.coverImageUrl))
          .map((opt) => ({
            optionId: opt.optionId,
            roundId: round.roundId,
            roundName: round.name,
            roundNumber: round.roundNumber,
            code: opt.code,
            conceptName: opt.conceptName,
            coverImageUrl: opt.coverImageUrl,
          }));
      })
    );

    return perRoundLists.flat();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.LIST,
      `projects/${projectId}/rounds`
    );
  }
}

export async function setProjectCoverByAdmin(
  projectId: string,
  coverImageUrl: string
): Promise<void> {
  const trimmed = coverImageUrl.trim();
  let nextUrl = '';
  if (trimmed !== '') {
    const urlCheck = validateHttpsImageUrl(trimmed);
    if (!urlCheck.valid) return;
    nextUrl = urlCheck.url;
  }

  try {
    await updateDoc(doc(db, 'projects', projectId), {
      coverImageUrl: nextUrl,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}`);
  }
}

export async function deleteLogoByAdmin(
  project: ProjectRecord,
  logo: LogoDesignRecord,
  allLogos: LogoDesignRecord[]
): Promise<void> {
  const path = `projects/${project.projectId}/logos/${logo.logoId}`;
  try {
    await deleteDoc(doc(db, 'projects', project.projectId, 'logos', logo.logoId));
    const remaining = allLogos.filter((item) => item.logoId !== logo.logoId);
    const activeRemaining = sortLogos(remaining).filter((item) => item.active);
    const nextCover =
      project.coverImageUrl === logo.imageUrl
        ? activeRemaining[0]?.imageUrl ?? ''
        : undefined;
    await syncProjectLogoSummary(project.projectId, remaining, nextCover);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* ============================================================================
 * ADMIN AUTHORIZATION
 * ========================================================================== */

export async function checkAdminAuthorization(uid: string): Promise<{
  isAdmin: boolean;
  record: AdminRecord | null;
}> {
  const currentUser = auth.currentUser;
  const isGoogleUser =
    Boolean(currentUser) &&
    !currentUser?.isAnonymous &&
    currentUser?.providerData.some((p) => p.providerId === 'google.com') &&
    currentUser?.emailVerified === true;

  if (!isGoogleUser) {
    return { isAdmin: false, record: null };
  }

  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    if (!snap.exists()) {
      return { isAdmin: false, record: null };
    }
    const data = snap.data() as Record<string, unknown>;
    const isActive = data.active === true;
    const record: AdminRecord = {
      uid: snap.id,
      email:
        typeof data.email === 'string'
          ? data.email
          : currentUser?.email ?? undefined,
      displayName:
        typeof data.displayName === 'string'
          ? data.displayName
          : currentUser?.displayName ?? undefined,
      role: 'admin',
      active: isActive,
    };
    return { isAdmin: isActive, record };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `admins/${uid}`);
  }
}

/* ============================================================================
 * STAGE 06: BALLOTS & SEPARATED PARTICIPATION STATUS REPOSITORY
 * - 1 Member — 1 Round — 1 Ballot (/ballots/{memberId})
 * - Separated status (/participationStatus/{memberId}) with ZERO ballot content
 * - Same-session read-back only (ownerUid === request.auth.uid)
 * - Blind overwrite without reading previous ballot
 * - Atomic batch commit with server-enforced deadline, options & hasResponses lock
 * ========================================================================== */

function isSubmittedState(value: unknown): value is SubmittedParticipationState {
  return (
    value === 'comment_only' || value === 'none_suitable' || value === 'voted'
  );
}

function mapBallotDoc(
  id: string,
  projectId: string,
  roundId: string,
  data: Record<string, unknown>
): BallotRecord {
  const rawMethod = data.votingMethod;
  const votingMethod: VotingMethod =
    typeof rawMethod === 'string' && VALID_VOTING_METHODS.has(rawMethod)
      ? (rawMethod as VotingMethod)
      : 'single_choice';

  const participationState: SubmittedParticipationState = isSubmittedState(
    data.participationState
  )
    ? data.participationState
    : 'voted';

  const selectedOptionIds = Array.isArray(data.selectedOptionIds)
    ? data.selectedOptionIds.filter(
        (item): item is string => typeof item === 'string' && item.length > 0
      )
    : [];

  const rawTop3 = Array.isArray(data.top3Rankings) ? data.top3Rankings : [];
  const top3Rankings: [string, string, string] = [
    typeof rawTop3[0] === 'string' ? rawTop3[0] : '',
    typeof rawTop3[1] === 'string' ? rawTop3[1] : '',
    typeof rawTop3[2] === 'string' ? rawTop3[2] : '',
  ];

  const logoComments: Record<string, string> = {};
  if (data.logoComments && typeof data.logoComments === 'object') {
    for (const [k, v] of Object.entries(
      data.logoComments as Record<string, unknown>
    )) {
      if (typeof v === 'string' && v.trim().length > 0) {
        logoComments[k] = v;
      }
    }
  }

  return {
    ballotId:
      typeof data.ballotId === 'string' ? data.ballotId : `${roundId}__${id}`,
    projectId: typeof data.projectId === 'string' ? data.projectId : projectId,
    roundId: typeof data.roundId === 'string' ? data.roundId : roundId,
    memberId: typeof data.memberId === 'string' ? data.memberId : id,
    memberName: typeof data.memberName === 'string' ? data.memberName : '',
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    votingMethod,
    participationState,
    noneSelected: Boolean(data.noneSelected),
    selectedOptionIds,
    favoriteOptionId:
      typeof data.favoriteOptionId === 'string' ? data.favoriteOptionId : '',
    top3Rankings,
    logoComments,
    generalComment:
      typeof data.generalComment === 'string' ? data.generalComment : '',
    weight: 1,
    submittedAtMs: timestampToMs(data.submittedAt),
    updatedAtMs: timestampToMs(data.updatedAt),
  };
}

function mapParticipationStatusDoc(
  id: string,
  projectId: string,
  roundId: string,
  data: Record<string, unknown>
): ParticipationStatusRecord {
  const status: SubmittedParticipationState = isSubmittedState(data.status)
    ? data.status
    : 'voted';

  return {
    memberId: typeof data.memberId === 'string' ? data.memberId : id,
    roundId: typeof data.roundId === 'string' ? data.roundId : roundId,
    projectId: typeof data.projectId === 'string' ? data.projectId : projectId,
    memberName: typeof data.memberName === 'string' ? data.memberName : '',
    status,
    sessionOwnerUid:
      typeof data.sessionOwnerUid === 'string' ? data.sessionOwnerUid : '',
    updatedAtMs: timestampToMs(data.updatedAt),
  };
}

/**
 * Subscribes to the separated participationStatus doc for a specific member & round.
 * Contains ZERO ballot selections or comments — safe for any session to check whether
 * a ballot already exists (for overwrite warning) without exposing private ballot data.
 */
export function subscribeMemberParticipationStatus(
  projectId: string,
  roundId: string,
  memberId: string,
  onData: (record: ParticipationStatusRecord | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const statusRef = doc(
    db,
    'projects',
    projectId,
    'rounds',
    roundId,
    'participationStatus',
    memberId
  );

  return onSnapshot(
    statusRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData(
        mapParticipationStatusDoc(
          snapshot.id,
          projectId,
          roundId,
          snapshot.data() as Record<string, unknown>
        )
      );
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

/**
 * Reads back the current session's OWN submitted ballot.
 * Call ONLY when participationStatus.sessionOwnerUid === currentUser.uid.
 * Returns null safely if another session replaced the ballot in the meantime (permission-denied).
 */
export async function fetchOwnBallotForSession(
  projectId: string,
  roundId: string,
  memberId: string
): Promise<BallotRecord | null> {
  const ballotRef = doc(
    db,
    'projects',
    projectId,
    'rounds',
    roundId,
    'ballots',
    memberId
  );

  try {
    const snap = await getDoc(ballotRef);
    if (!snap.exists()) return null;
    return mapBallotDoc(
      snap.id,
      projectId,
      roundId,
      snap.data() as Record<string, unknown>
    );
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (code === 'permission-denied') {
      return null;
    }
    throw error;
  }
}

function getFirebaseErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String((error as { code?: unknown }).code);
  }
  return '';
}

function getFirebaseErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { message?: unknown }).message);
  }
  return String(error);
}

/**
 * Logs only non-PII technical diagnostics for failed ballot submissions.
 * Never logs member identity, displayName, option choices, or comment text.
 */
function logBallotSubmitDiagnostic(
  stage: 'initial_commit' | 'race_retry_commit' | 'verify_round_state',
  error: unknown,
  meta: {
    projectId: string;
    roundId: string;
    votingMethod: VotingMethod;
    flipRoundHasResponses: boolean;
    selectedCount: number;
    logoCommentCount: number;
  }
): void {
  console.error('[VoteLogo] Ballot submission failed', {
    stage,
    code: getFirebaseErrorCode(error) || 'unknown',
    message: getFirebaseErrorMessage(error),
    ...meta,
  });
}

async function commitWithTimeout(
  commitPromise: Promise<void>,
  timeoutMs = 15000
): Promise<void> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error('Hết thời gian chờ kết nối máy chủ.');
      (err as Error & { code?: string }).code = 'unavailable';
      reject(err);
    }, timeoutMs);
  });

  try {
    await Promise.race([commitPromise, timeoutPromise]);
  } finally {
    if (timerId !== undefined) clearTimeout(timerId);
  }
}

export type SubmitBallotResult =
  | {
      ok: true;
      participationState: SubmittedParticipationState;
      submittedAtMs: number;
    }
  | {
      ok: false;
      code:
        | 'validation'
        | 'offline'
        | 'round_closed'
        | 'deadline_passed'
        | 'permission_denied'
        | 'network';
      error: string;
    };

/**
 * Atomically persists a single member ballot and its separated participationStatus
 * (and flips round.hasResponses: false -> true on the first ballot).
 * - NEVER reads existing ballots/{memberId} (blind overwrite works across sessions).
 * - Only reports success AFTER Firestore confirms batch.commit().
 * - Keeps local draft intact on any failure or offline state.
 */
export async function submitBallotAtomically(params: {
  project: ProjectRecord;
  round: VotingRoundRecord;
  member: MemberRecord;
  draft: VotingDraftState;
  validOptionIds: Set<string>;
  uid: string;
}): Promise<SubmitBallotResult> {
  const { project, round, member, draft, validOptionIds, uid } = params;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      code: 'offline',
      error:
        'Thiết bị đang mất kết nối mạng. Toàn bộ lựa chọn và góp ý của bạn vẫn được lưu trong bản nháp — vui lòng thử gửi lại khi có kết nối.',
    };
  }

  if (round.status !== 'open') {
    return {
      ok: false,
      code: 'round_closed',
      error:
        'Vòng bình chọn này hiện đã đóng hoặc không còn nhận phiếu. Bản nháp của bạn vẫn được giữ trên máy.',
    };
  }

  if (round.deadlineAtMs !== null && Date.now() > round.deadlineAtMs) {
    return {
      ok: false,
      code: 'deadline_passed',
      error:
        'Vòng bình chọn đã quá thời hạn nhận phiếu. Bản nháp của bạn vẫn được giữ trên máy.',
    };
  }

  const built = buildBallotSubmissionPayload({
    draft,
    round,
    member,
    ownerUid: uid,
    validOptionIds,
  });

  if (!built.ok) {
    return {
      ok: false,
      code: 'validation',
      error: built.error,
    };
  }

  const { payload } = built;
  const roundRef = doc(db, 'projects', project.projectId, 'rounds', round.roundId);
  const ballotRef = doc(
    db,
    'projects',
    project.projectId,
    'rounds',
    round.roundId,
    'ballots',
    member.memberId
  );
  const participationRef = doc(
    db,
    'projects',
    project.projectId,
    'rounds',
    round.roundId,
    'participationStatus',
    member.memberId
  );

  const diagnosticBase = {
    projectId: project.projectId,
    roundId: round.roundId,
    votingMethod: round.votingMethod,
    selectedCount:
      round.votingMethod === 'top_3_ranking'
        ? payload.top3Rankings.filter(Boolean).length
        : payload.selectedOptionIds.length,
    logoCommentCount: Object.keys(payload.logoComments).length,
  };

  const runAtomicBatch = async (flipRoundHasResponses: boolean): Promise<void> => {
    const batch = writeBatch(db);
    const now = serverTimestamp();

    // Blind set() — works for both first submission and cross-session overwrite without reading old ballot
    batch.set(ballotRef, {
      ...payload,
      submittedAt: now,
      updatedAt: now,
    });

    batch.set(participationRef, {
      memberId: member.memberId,
      roundId: round.roundId,
      projectId: project.projectId,
      memberName: member.displayName,
      status: payload.participationState,
      sessionOwnerUid: uid,
      updatedAt: now,
    });

    if (flipRoundHasResponses) {
      batch.update(roundRef, {
        hasResponses: true,
        firstBallotMemberId: member.memberId,
        updatedAt: now,
      });
    }

    await commitWithTimeout(batch.commit());
  };

  const initialFlip = !round.hasResponses;

  try {
    await runAtomicBatch(initialFlip);
    return {
      ok: true,
      participationState: payload.participationState,
      submittedAtMs: Date.now(),
    };
  } catch (firstError) {
    const firstCode = getFirebaseErrorCode(firstError);
    logBallotSubmitDiagnostic('initial_commit', firstError, {
      ...diagnosticBase,
      flipRoundHasResponses: initialFlip,
    });

    if (
      firstCode === 'unavailable' ||
      firstCode === 'deadline-exceeded' ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      return {
        ok: false,
        code: 'network',
        error:
          'Không thể kết nối máy chủ để xác nhận lưu phiếu. Toàn bộ lựa chọn và góp ý của bạn vẫn được giữ trong bản nháp — vui lòng thử lại khi có mạng.',
      };
    }

    // Verify live public round state before attributing permission-denied to a specific business cause
    if (firstCode === 'permission-denied') {
      try {
        const liveRoundSnap = await getDoc(roundRef);
        if (!liveRoundSnap.exists()) {
          return {
            ok: false,
            code: 'round_closed',
            error:
              'Không tìm thấy vòng bình chọn đang mở. Bản nháp của bạn vẫn được giữ nguyên.',
          };
        }

        const liveRound = mapVotingRoundDoc(
          liveRoundSnap.id,
          project.projectId,
          liveRoundSnap.data() as Record<string, unknown>
        );

        if (liveRound.status !== 'open') {
          return {
            ok: false,
            code: 'round_closed',
            error:
              'Vòng bình chọn đã đóng và không còn nhận phiếu. Bản nháp của bạn vẫn được giữ nguyên.',
          };
        }

        if (liveRound.deadlineAtMs !== null && Date.now() > liveRound.deadlineAtMs) {
          return {
            ok: false,
            code: 'deadline_passed',
            error:
              'Vòng bình chọn đã quá thời hạn nhận phiếu trên máy chủ. Bản nháp của bạn vẫn được giữ nguyên.',
          };
        }

        const methodOrLimitChanged =
          liveRound.votingMethod !== round.votingMethod ||
          (liveRound.maxSelections ?? null) !== (round.maxSelections ?? null);

        if (methodOrLimitChanged) {
          return {
            ok: false,
            code: 'permission_denied',
            error:
              'Phương thức bình chọn hoặc giới hạn lựa chọn của vòng này vừa được mở rộng. Bản nháp lựa chọn và góp ý của quý vị vẫn được giữ nguyên — vui lòng xem lại lựa chọn theo phương thức mới rồi gửi lại.',
          };
        }

        const liveActiveSet = new Set(liveRound.activeOptionIds);
        const hasOptionMismatch =
          liveActiveSet.size > 0 &&
          (payload.selectedOptionIds.some((id) => !liveActiveSet.has(id)) ||
            (payload.favoriteOptionId !== '' &&
              !liveActiveSet.has(payload.favoriteOptionId)) ||
            payload.top3Rankings.some(
              (id) => id !== '' && !liveActiveSet.has(id)
            ) ||
            Object.keys(payload.logoComments).some(
              (id) => !liveActiveSet.has(id)
            ));

        if (hasOptionMismatch) {
          return {
            ok: false,
            code: 'permission_denied',
            error:
              'Danh sách phương án logo của vòng bình chọn vừa được cập nhật. Vui lòng tải lại trang để đồng bộ và gửi lại (bản nháp của quý vị vẫn được giữ nguyên).',
          };
        }

        // Benign concurrent first-ballot race condition: another member flipped hasResponses first.
        // Retry once as a 2-doc batch (ballot + participationStatus).
        if (initialFlip && liveRound.hasResponses) {
          try {
            await runAtomicBatch(false);
            return {
              ok: true,
              participationState: payload.participationState,
              submittedAtMs: Date.now(),
            };
          } catch (retryError) {
            const retryCode = getFirebaseErrorCode(retryError);
            logBallotSubmitDiagnostic('race_retry_commit', retryError, {
              ...diagnosticBase,
              flipRoundHasResponses: false,
            });
            if (retryCode === 'unavailable' || retryCode === 'deadline-exceeded') {
              return {
                ok: false,
                code: 'network',
                error:
                  'Không thể kết nối máy chủ để xác nhận lưu phiếu. Bản nháp của bạn vẫn được giữ nguyên — vui lòng thử gửi lại.',
              };
            }
          }
        }
      } catch (verifyError) {
        logBallotSubmitDiagnostic('verify_round_state', verifyError, {
          ...diagnosticBase,
          flipRoundHasResponses: initialFlip,
        });
      }

      return {
        ok: false,
        code: 'permission_denied',
        error:
          'Máy chủ từ chối quyền ghi phiếu (permission-denied). Bản nháp của bạn vẫn được giữ nguyên — vui lòng thử lại hoặc báo Quản trị viên kiểm tra Security Rules.',
      };
    }

    return {
      ok: false,
      code: 'network',
      error:
        'Chưa thể lưu phiếu lên hệ thống lúc này. Toàn bộ lựa chọn và góp ý của bạn vẫn được giữ nguyên trong bản nháp.',
    };
  }
}

/* ============================================================================
 * STAGE 07 — ADMIN ON-DEMAND RESULTS & ANALYTICS FETCHERS
 * One-shot getDocs queries (no continuous realtime listeners required).
 * Protected by Firestore Security Rules: ballots list is strictly Admin-only.
 * ========================================================================== */

export async function fetchProjectRoundsForAdmin(
  projectId: string
): Promise<VotingRoundRecord[]> {
  const path = `projects/${projectId}/rounds`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'projects', projectId, 'rounds'),
        limit(ADMIN_ROUNDS_QUERY_LIMIT)
      )
    );
    const items = snap.docs.map((d) =>
      mapVotingRoundDoc(d.id, projectId, d.data() as Record<string, unknown>)
    );
    return sortRounds(items);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface AdminRoundAnalyticsSnapshot {
  round: VotingRoundRecord | null;
  options: LogoOptionRecord[];
  ballots: BallotRecord[];
  members: MemberRecord[];
  fetchedAtMs: number;
  truncationWarnings?: string[];
}

function buildAdminQueryTruncationWarnings(counts: {
  optionsCount: number;
  ballotsCount: number;
  membersCount: number;
}): string[] {
  const warnings: string[] = [];
  if (counts.ballotsCount >= ADMIN_BALLOTS_QUERY_LIMIT) {
    warnings.push(
      `Số phiếu đã chạm giới hạn truy vấn (${ADMIN_BALLOTS_QUERY_LIMIT} phiếu/vòng). Số liệu thống kê có thể chưa đầy đủ.`
    );
  }
  if (counts.optionsCount >= ADMIN_OPTIONS_QUERY_LIMIT) {
    warnings.push(
      `Số phương án logo đã chạm giới hạn truy vấn (${ADMIN_OPTIONS_QUERY_LIMIT} phương án/vòng).`
    );
  }
  if (counts.membersCount >= ADMIN_MEMBERS_QUERY_LIMIT) {
    warnings.push(
      `Danh sách thành viên đã chạm giới hạn truy vấn (${ADMIN_MEMBERS_QUERY_LIMIT} thành viên).`
    );
  }
  return warnings;
}

/**
 * Fetches a fresh, consistent on-demand snapshot of a single round's metadata,
 * logo options, private ballots, and member directory strictly for authorized Admins.
 * When `existingMembers` is supplied (reused from AdminWorkspace), skips the extra
 * `members` collection read.
 */
export async function fetchRoundAnalyticsSnapshotForAdmin(
  projectId: string,
  roundId: string,
  existingMembers?: MemberRecord[]
): Promise<AdminRoundAnalyticsSnapshot> {
  const roundRef = doc(db, 'projects', projectId, 'rounds', roundId);
  const optionsCol = collection(
    db,
    'projects',
    projectId,
    'rounds',
    roundId,
    'options'
  );
  const ballotsCol = collection(
    db,
    'projects',
    projectId,
    'rounds',
    roundId,
    'ballots'
  );
  const membersCol = collection(db, 'members');

  try {
    const [roundSnap, optionsSnap, ballotsSnap, membersSnap] =
      await Promise.all([
        getDoc(roundRef),
        getDocs(query(optionsCol, limit(ADMIN_OPTIONS_QUERY_LIMIT))),
        getDocs(query(ballotsCol, limit(ADMIN_BALLOTS_QUERY_LIMIT))),
        existingMembers
          ? Promise.resolve(null)
          : getDocs(query(membersCol, limit(ADMIN_MEMBERS_QUERY_LIMIT))),
      ]);

    const round = roundSnap.exists()
      ? mapVotingRoundDoc(
          roundSnap.id,
          projectId,
          roundSnap.data() as Record<string, unknown>
        )
      : null;

    const options = sortLogoOptions(
      optionsSnap.docs.map((d) =>
        mapLogoOptionDoc(
          d.id,
          projectId,
          roundId,
          d.data() as Record<string, unknown>
        )
      )
    );

    const ballots = ballotsSnap.docs.map((d) =>
      mapBallotDoc(
        d.id,
        projectId,
        roundId,
        d.data() as Record<string, unknown>
      )
    );

    const members = existingMembers
      ? existingMembers
      : sortMembers(
          (membersSnap?.docs ?? []).map((d) =>
            mapMemberDoc(d.id, d.data() as Record<string, unknown>)
          )
        );

    const truncationWarnings = buildAdminQueryTruncationWarnings({
      optionsCount: options.length,
      ballotsCount: ballots.length,
      membersCount: members.length,
    });

    return {
      round,
      options,
      ballots,
      members,
      fetchedAtMs: Date.now(),
      truncationWarnings,
    };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.LIST,
      `projects/${projectId}/rounds/${roundId}/ballots`
    );
  }
}

/* ============================================================================
 * STAGE 13 — SHARED ADMIN REAL-TIME ROUND SUBSCRIPTION (3 LISTENERS / ROUND)
 * Reuses shared AdminWorkspace members & projects; zero per-member listeners;
 * zero Firestore writes; emits only once initial round/options/ballots arrive.
 * ========================================================================== */

export interface AdminLiveRoundPayload {
  projectId: string;
  roundId: string;
  round: VotingRoundRecord | null;
  options: LogoOptionRecord[];
  ballots: BallotRecord[];
  fromCache: boolean;
  receivedAtMs: number;
  truncationWarnings: string[];
}

export function subscribeRoundLiveAnalyticsForAdmin(
  projectId: string,
  roundId: string,
  callbacks: {
    onData: (payload: AdminLiveRoundPayload) => void;
    onError?: (error: Error) => void;
  },
  membersCountForWarning = 0
): Unsubscribe {
  let disposed = false;
  let hasRound = false;
  let hasOptions = false;
  let hasBallots = false;

  let currentRound: VotingRoundRecord | null = null;
  let currentOptions: LogoOptionRecord[] = [];
  let currentBallots: BallotRecord[] = [];

  let roundFromCache = false;
  let optionsFromCache = false;
  let ballotsFromCache = false;

  const emitIfReady = () => {
    if (disposed || !hasRound || !hasOptions || !hasBallots) return;
    callbacks.onData({
      projectId,
      roundId,
      round: currentRound,
      options: currentOptions,
      ballots: currentBallots,
      fromCache: roundFromCache || optionsFromCache || ballotsFromCache,
      receivedAtMs: Date.now(),
      truncationWarnings: buildAdminQueryTruncationWarnings({
        optionsCount: currentOptions.length,
        ballotsCount: currentBallots.length,
        membersCount: membersCountForWarning,
      }),
    });
  };

  const reportError = (error: unknown, path: string, op: OperationType) => {
    if (disposed) return;
    try {
      handleFirestoreError(error, op, path);
    } catch (wrapped) {
      callbacks.onError?.(
        wrapped instanceof Error ? wrapped : new Error(String(wrapped))
      );
    }
  };

  const roundPath = `projects/${projectId}/rounds/${roundId}`;
  const optionsPath = `${roundPath}/options`;
  const ballotsPath = `${roundPath}/ballots`;

  const unsubRound = onSnapshot(
    doc(db, 'projects', projectId, 'rounds', roundId),
    (snap) => {
      if (disposed) return;
      hasRound = true;
      roundFromCache = snap.metadata.fromCache;
      currentRound = snap.exists()
        ? mapVotingRoundDoc(
            snap.id,
            projectId,
            snap.data() as Record<string, unknown>
          )
        : null;
      emitIfReady();
    },
    (error) => reportError(error, roundPath, OperationType.GET)
  );

  const unsubOptions = onSnapshot(
    query(
      collection(db, 'projects', projectId, 'rounds', roundId, 'options'),
      limit(ADMIN_OPTIONS_QUERY_LIMIT)
    ),
    (snap) => {
      if (disposed) return;
      hasOptions = true;
      optionsFromCache = snap.metadata.fromCache;
      currentOptions = sortLogoOptions(
        snap.docs.map((d) =>
          mapLogoOptionDoc(
            d.id,
            projectId,
            roundId,
            d.data() as Record<string, unknown>
          )
        )
      );
      emitIfReady();
    },
    (error) => reportError(error, optionsPath, OperationType.LIST)
  );

  const unsubBallots = onSnapshot(
    query(
      collection(db, 'projects', projectId, 'rounds', roundId, 'ballots'),
      limit(ADMIN_BALLOTS_QUERY_LIMIT)
    ),
    (snap) => {
      if (disposed) return;
      hasBallots = true;
      ballotsFromCache = snap.metadata.fromCache;
      currentBallots = snap.docs.map((d) =>
        mapBallotDoc(
          d.id,
          projectId,
          roundId,
          d.data() as Record<string, unknown>
        )
      );
      emitIfReady();
    },
    (error) => reportError(error, ballotsPath, OperationType.LIST)
  );

  return () => {
    disposed = true;
    unsubRound();
    unsubOptions();
    unsubBallots();
  };
}

/* ============================================================================
 * STAGE 08 — RESULT PUBLISHING (SPLIT DOCS), DESIGN APPROVAL & MEMBER READS
 * Strictly separates publishedResults/summary & publishedResults/detailed
 * from raw private ballots. Enforced at Firestore Security Rules layer.
 * ========================================================================== */

/**
 * Atomically updates a closed round's publishMode and synchronizes its separated
 * publishedResults/summary and publishedResults/detailed documents.
 * - Rejects publishing if round.status !== 'closed'.
 * - Switching to 'private' deletes both publishedResults docs.
 * - Switching to 'summary' writes ONLY summary (zero names/comments) and deletes detailed.
 * - Switching to 'detailed' writes both summary and detailed (never exposing raw ballots).
 */
export async function publishRoundResultsByAdmin(params: {
  projectId: string;
  round: VotingRoundRecord;
  analytics: RoundAnalyticsResult;
  nextPublishMode: PublishMode;
  uid: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { projectId, round, analytics, nextPublishMode, uid } = params;

  if (nextPublishMode !== 'private' && round.status !== 'closed') {
    return {
      ok: false,
      error:
        'Chỉ được công bố kết quả sau khi đã đóng vòng bình chọn. Vui lòng đóng vòng trước khi công bố.',
    };
  }

  const roundRef = doc(db, 'projects', projectId, 'rounds', round.roundId);
  const summaryRef = doc(
    db,
    'projects',
    projectId,
    'rounds',
    round.roundId,
    'publishedResults',
    'summary'
  );
  const detailedRef = doc(
    db,
    'projects',
    projectId,
    'rounds',
    round.roundId,
    'publishedResults',
    'detailed'
  );

  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.update(roundRef, {
    publishMode: nextPublishMode,
    publishedAt: nextPublishMode === 'private' ? null : now,
    updatedAt: now,
  });

  if (nextPublishMode === 'private') {
    batch.delete(summaryRef);
    batch.delete(detailedRef);
  } else {
    const summaryPayload = buildPublishedSummarySnapshot({
      analytics,
      publishMode: nextPublishMode,
      approval: round.approval,
      publishedByUid: uid,
    });
    batch.set(summaryRef, {
      ...summaryPayload,
      publishedAt: now,
      updatedAt: now,
    });

    if (nextPublishMode === 'detailed') {
      const detailedPayload = buildPublishedDetailedSnapshot({
        analytics,
        publishedByUid: uid,
      });
      batch.set(detailedRef, {
        ...detailedPayload,
        publishedAt: now,
        updatedAt: now,
      });
    } else {
      // Switching to summary ALWAYS removes detailed doc so zero personal data lingers
      batch.delete(detailedRef);
    }
  }

  try {
    await batch.commit();
    return { ok: true };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `projects/${projectId}/rounds/${round.roundId}/publishedResults`
    );
  }
}

/**
 * Records or updates the authority's design approval decision on a round.
 * Never auto-selects the top-voted logo; Admin explicitly chooses status & fields.
 * If the round is already published (summary or detailed), atomically refreshes
 * publishedResults/summary with the latest approval decision.
 */
export async function saveDesignApprovalByAdmin(params: {
  projectId: string;
  round: VotingRoundRecord;
  analytics: RoundAnalyticsResult;
  input: {
    status: ApprovalStatus;
    approvedOptionId: string;
    version: string;
    approverName: string;
    decisionDate: string;
    reason: string;
  };
  uid: string;
}): Promise<
  { ok: true; approval: DesignApprovalDecision } | { ok: false; error: string }
> {
  const { projectId, round, analytics, input, uid } = params;
  const version = normalizeDisplayName(input.version).slice(
    0,
    APPROVAL_VERSION_MAX
  );
  const approverName = normalizeDisplayName(input.approverName).slice(
    0,
    APPROVAL_APPROVER_MAX
  );
  const decisionDate = input.decisionDate.trim().slice(0, APPROVAL_DATE_MAX);
  const reason = input.reason.trim().slice(0, APPROVAL_REASON_MAX);

  const selectedOptionRow = input.approvedOptionId
    ? analytics.optionsByFixedOrder.find(
        (r) => r.option.optionId === input.approvedOptionId
      ) ?? null
    : null;

  if (input.status === 'approved') {
    if (!selectedOptionRow) {
      return {
        ok: false,
        error:
          'Vui lòng chọn phương án logo được phê duyệt trước khi lưu quyết định.',
      };
    }
    if (!approverName) {
      return {
        ok: false,
        error: 'Vui lòng nhập tên người phê duyệt có thẩm quyền.',
      };
    }
  }

  const approval: DesignApprovalDecision = {
    status: input.status,
    approvedOptionId: selectedOptionRow?.option.optionId ?? '',
    approvedOptionCode: selectedOptionRow?.option.code ?? '',
    approvedOptionName: selectedOptionRow?.option.conceptName ?? '',
    version,
    approverName,
    decisionDate,
    reason,
    updatedByUid: uid,
    updatedAtMs: Date.now(),
  };

  const roundRef = doc(db, 'projects', projectId, 'rounds', round.roundId);
  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.update(roundRef, {
    approval,
    updatedAt: now,
  });

  // Synchronize approval onto publishedResults/summary atomically when already published
  if (round.status === 'closed' && round.publishMode !== 'private') {
    const summaryRef = doc(
      db,
      'projects',
      projectId,
      'rounds',
      round.roundId,
      'publishedResults',
      'summary'
    );
    const summaryPayload = buildPublishedSummarySnapshot({
      analytics,
      publishMode: round.publishMode,
      approval,
      publishedByUid: uid,
    });
    batch.set(summaryRef, {
      ...summaryPayload,
      publishedAt: round.publishedAtMs
        ? Timestamp.fromMillis(round.publishedAtMs)
        : now,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
    return { ok: true, approval };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `projects/${projectId}/rounds/${round.roundId}`
    );
  }
}

function mapPublishedSummaryDoc(
  data: Record<string, unknown>
): PublishedResultsSummaryRecord {
  const rawMode = data.publishMode;
  const publishMode: PublishMode =
    rawMode === 'summary' || rawMode === 'detailed' ? rawMode : 'private';
  const rawMethod = data.votingMethod;
  const votingMethod: VotingMethod =
    typeof rawMethod === 'string' && VALID_VOTING_METHODS.has(rawMethod)
      ? (rawMethod as VotingMethod)
      : 'single_choice';

  const rawSummary = (data.summary ?? {}) as Record<string, unknown>;
  const num = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? v : 0;

  return {
    docType: 'summary',
    projectId: typeof data.projectId === 'string' ? data.projectId : '',
    roundId: typeof data.roundId === 'string' ? data.roundId : '',
    roundNumber: num(data.roundNumber) || 1,
    roundName: typeof data.roundName === 'string' ? data.roundName : '',
    votingMethod,
    maxSelections:
      typeof data.maxSelections === 'number' ? data.maxSelections : null,
    publishMode,
    summary: {
      activeMembersTotal: num(rawSummary.activeMembersTotal),
      participatedCount: num(rawSummary.participatedCount),
      votedCount: num(rawSummary.votedCount),
      commentOnlyCount: num(rawSummary.commentOnlyCount),
      noneSuitableCount: num(rawSummary.noneSuitableCount),
      notParticipatedCount: num(rawSummary.notParticipatedCount),
      supportDenominator: num(rawSummary.supportDenominator),
      noneSuitablePercent: num(rawSummary.noneSuitablePercent),
      totalCommentsCount: num(rawSummary.totalCommentsCount),
      logoCommentsCount: num(rawSummary.logoCommentsCount),
      generalCommentsCount: num(rawSummary.generalCommentsCount),
    },
    sumOfSupportPercentages: num(data.sumOfSupportPercentages),
    maxSupportCount: num(data.maxSupportCount),
    maxTotalPoints: num(data.maxTotalPoints),
    maxFavoriteCount: num(data.maxFavoriteCount),
    options: Array.isArray(data.options)
      ? (data.options as PublishedResultsSummaryRecord['options'])
      : [],
    approval: mapApprovalDecision(data.approval),
    publishedByUid:
      typeof data.publishedByUid === 'string' ? data.publishedByUid : '',
    publishedAtMs: timestampToMs(data.publishedAt),
    updatedAtMs: timestampToMs(data.updatedAt),
  };
}

function mapPublishedDetailedDoc(
  data: Record<string, unknown>
): PublishedResultsDetailedRecord {
  return {
    docType: 'detailed',
    projectId: typeof data.projectId === 'string' ? data.projectId : '',
    roundId: typeof data.roundId === 'string' ? data.roundId : '',
    publishMode: 'detailed',
    matrixRows: Array.isArray(data.matrixRows)
      ? (data.matrixRows as PublishedResultsDetailedRecord['matrixRows'])
      : [],
    logoFeedback: Array.isArray(data.logoFeedback)
      ? (data.logoFeedback as PublishedResultsDetailedRecord['logoFeedback'])
      : [],
    generalFeedback: Array.isArray(data.generalFeedback)
      ? (data.generalFeedback as PublishedResultsDetailedRecord['generalFeedback'])
      : [],
    publishedByUid:
      typeof data.publishedByUid === 'string' ? data.publishedByUid : '',
    publishedAtMs: timestampToMs(data.publishedAt),
    updatedAtMs: timestampToMs(data.updatedAt),
  };
}

export interface MemberPublishedResultsResponse {
  mode: PublishMode;
  summaryDoc: PublishedResultsSummaryRecord | null;
  detailedDoc: PublishedResultsDetailedRecord | null;
}

/**
 * Fetches published results strictly according to the round's publishMode.
 * - private (or non-closed round): ZERO Firestore reads of publishedResults.
 * - summary: reads ONLY publishedResults/summary (never requests detailed or ballots).
 * - detailed: reads publishedResults/summary + publishedResults/detailed (never requests ballots).
 */
export async function fetchPublishedResultsForMember(
  projectId: string,
  round: VotingRoundRecord
): Promise<MemberPublishedResultsResponse> {
  if (round.status !== 'closed' || round.publishMode === 'private') {
    return { mode: 'private', summaryDoc: null, detailedDoc: null };
  }

  const summaryRef = doc(
    db,
    'projects',
    projectId,
    'rounds',
    round.roundId,
    'publishedResults',
    'summary'
  );

  try {
    if (round.publishMode === 'summary') {
      const summarySnap = await getDoc(summaryRef);
      if (!summarySnap.exists()) {
        return { mode: 'private', summaryDoc: null, detailedDoc: null };
      }
      return {
        mode: 'summary',
        summaryDoc: mapPublishedSummaryDoc(
          summarySnap.data() as Record<string, unknown>
        ),
        detailedDoc: null,
      };
    }

    // detailed mode
    const detailedRef = doc(
      db,
      'projects',
      projectId,
      'rounds',
      round.roundId,
      'publishedResults',
      'detailed'
    );
    const [summarySnap, detailedSnap] = await Promise.all([
      getDoc(summaryRef),
      getDoc(detailedRef),
    ]);

    if (!summarySnap.exists()) {
      return { mode: 'private', summaryDoc: null, detailedDoc: null };
    }

    return {
      mode: detailedSnap.exists() ? 'detailed' : 'summary',
      summaryDoc: mapPublishedSummaryDoc(
        summarySnap.data() as Record<string, unknown>
      ),
      detailedDoc: detailedSnap.exists()
        ? mapPublishedDetailedDoc(detailedSnap.data() as Record<string, unknown>)
        : null,
    };
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    if (code === 'permission-denied') {
      return { mode: 'private', summaryDoc: null, detailedDoc: null };
    }
    throw error;
  }
}

