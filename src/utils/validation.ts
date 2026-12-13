import type {
  ApprovalStatus,
  ParticipationState,
  PublishMode,
  RoundStatus,
  VotingMethod,
} from '../types';

// Constants synced verbatim with firebase-blueprint.json & firestore.rules
export const MEMBER_NAME_MIN = 1;
export const MEMBER_NAME_MAX = 60;
export const MEMBER_ID_MAX = 64;

export const PROJECT_NAME_MIN = 2;
export const PROJECT_NAME_MAX = 120;
export const PROJECT_SUBTITLE_MAX = 180;
export const PROJECT_DESCRIPTION_MAX = 1000;
export const PROJECT_ROUND_MAX = 60;
export const PROJECT_SLUG_MAX = 64;

export const ROUND_NAME_MIN = 2;
export const ROUND_NAME_MAX = 120;
export const ROUND_INSTRUCTIONS_MAX = 2000;

export const LOGO_CODE_MAX = 24;
export const LOGO_TITLE_MAX = 120;
export const LOGO_DIRECTION_MAX = 80;
export const LOGO_CONCEPT_MAX = 1000;
export const IMAGE_URL_MAX = 1000;
export const CLOUDINARY_PUBLIC_ID_MAX = 255;

export const MAX_OPTION_IMAGES = 20;
export const MAX_IMAGE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const OPTION_CONCEPT_NAME_MAX = 120;
export const OPTION_DESCRIPTION_MAX = 2000;
export const IMAGE_CAPTION_MAX = 240;

export const LOGO_COMMENT_MAX = 1000;
export const GENERAL_COMMENT_MAX = 2000;
export const MAX_LOGO_COMMENTS_PER_BALLOT = 20;

export const APPROVAL_VERSION_MAX = 80;
export const APPROVAL_APPROVER_MAX = 100;
export const APPROVAL_DATE_MAX = 32;
export const APPROVAL_REASON_MAX = 2000;

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const SLUG_PATTERN = /^[a-z0-9-]+$/;
export const HTTPS_URL_PATTERN = /^https:\/\/.+$/;

export const VOTING_METHOD_META: Record<
  VotingMethod,
  { label: string; shortLabel: string; description: string }
> = {
  single_choice: {
    label: 'Chọn một logo',
    shortLabel: 'Chọn 1',
    description: 'Mỗi thành viên chọn duy nhất 1 phương án yêu thích nhất.',
  },
  multiple_choice: {
    label: 'Chọn nhiều logo',
    shortLabel: 'Chọn nhiều',
    description: 'Mỗi thành viên có thể chọn nhiều phương án phù hợp.',
  },
  top_3_ranking: {
    label: 'Xếp hạng Top 3',
    shortLabel: 'Top 3',
    description: 'Mỗi thành viên xếp hạng 3 phương án theo thứ tự 1 — 2 — 3.',
  },
  multiple_with_favorite: {
    label: 'Chọn nhiều và đánh dấu một ưu tiên nhất',
    shortLabel: 'Chọn nhiều + 1 ưu tiên',
    description:
      'Chọn nhiều phương án đạt yêu cầu và đánh dấu 1 lựa chọn nổi bật nhất.',
  },
};

export const ROUND_STATUS_LABELS: Record<RoundStatus, string> = {
  draft: 'Bản nháp',
  gallery: 'Thưởng lãm',
  open: 'Đang bình chọn',
  closed: 'Đã đóng',
  cancelled: 'Đã hủy',
};

export const PARTICIPATION_STATUS_LABELS: Record<ParticipationState, string> = {
  not_participated: 'Chưa tham gia',
  comment_only: 'Chỉ góp ý',
  none_suitable: 'Chưa có phương án phù hợp',
  voted: 'Đã bình chọn',
};

export const PUBLISH_MODE_META: Record<
  PublishMode,
  { label: string; shortLabel: string; description: string }
> = {
  private: {
    label: 'Riêng tư (chỉ Admin)',
    shortLabel: 'Riêng tư',
    description:
      'Chỉ Quản trị viên được xem kết quả. Thành viên không thể truy cập số liệu hoặc góp ý của vòng này.',
  },
  summary: {
    label: 'Tổng hợp (ẩn danh)',
    shortLabel: 'Công bố tổng hợp',
    description:
      'Thành viên xem số phiếu, tỷ lệ, điểm, thứ hạng và quyết định phê duyệt — hoàn toàn không gửi tên người bình chọn hay góp ý riêng.',
  },
  detailed: {
    label: 'Chi tiết (kèm tên & góp ý)',
    shortLabel: 'Công bố chi tiết',
    description:
      'Thành viên xem đầy đủ bảng kết quả, ma trận lựa chọn kèm tên từng người và toàn bộ góp ý của vòng này.',
  },
};

export const APPROVAL_STATUS_META: Record<
  ApprovalStatus,
  { label: string; description: string }
> = {
  undecided: {
    label: 'Chưa quyết định',
    description:
      'Đang tổng hợp tham khảo, chưa chốt phương án cuối cùng từ người có thẩm quyền.',
  },
  approved: {
    label: 'Đã phê duyệt thiết kế',
    description:
      'Đã ghi nhận quyết định phê duyệt chính thức của người có thẩm quyền cho một phương án cụ thể.',
  },
  revision_requested: {
    label: 'Yêu cầu chỉnh sửa',
    description:
      'Cần tinh chỉnh thiết kế dựa trên nhận xét và mở vòng bình chọn tiếp theo nếu cần.',
  },
};

/**
 * Normalizes a Vietnamese display name:
 * - Unicode NFC normalization
 * - Trims leading/trailing whitespace
 * - Collapses repeated internal whitespace to a single space
 */
export function normalizeDisplayName(raw: string): string {
  return raw.normalize('NFC').trim().replace(/\s+/g, ' ');
}

/**
 * Produces a case-insensitive, whitespace-normalized key for duplicate detection.
 */
export function toNormalizedNameKey(raw: string): string {
  return normalizeDisplayName(raw).toLowerCase();
}

/**
 * Converts Vietnamese text into a clean URL/ID ASCII slug.
 */
export function toAsciiSlug(raw: string, maxLength = 48): string {
  const ascii = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const clipped = ascii.slice(0, maxLength).replace(/-+$/g, '');
  return clipped || 'item';
}

/**
 * Generates an immutable, rules-compliant memberId matching ^[a-zA-Z0-9_-]+$ (<= 64 chars).
 */
export function generateFixedMemberId(displayName: string): string {
  const slug = toAsciiSlug(displayName, 24).replace(/-/g, '_');
  const timePart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 6);
  return `mem_${slug}_${timePart}_${randPart}`.slice(0, MEMBER_ID_MAX);
}

/**
 * Generates an immutable, rules-compliant roundId matching ^[a-zA-Z0-9_-]+$ (<= 64 chars).
 */
export function generateFixedRoundId(roundNumber: number, name: string): string {
  const slug = toAsciiSlug(name, 20).replace(/-/g, '_');
  const timePart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 6);
  return `rnd_${roundNumber}_${slug}_${timePart}_${randPart}`.slice(0, 64);
}

/**
 * Generates an immutable, rules-compliant logoId matching ^[a-zA-Z0-9_-]+$ (<= 64 chars).
 */
export function generateFixedLogoId(codeOrTitle: string): string {
  const slug = toAsciiSlug(codeOrTitle, 20).replace(/-/g, '_');
  const timePart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 6);
  return `logo_${slug}_${timePart}_${randPart}`.slice(0, 64);
}

/**
 * Converts a 0-based index into immutable alphabetical code:
 * 0 -> A, 1 -> B, ..., 25 -> Z, 26 -> AA, 27 -> AB...
 */
export function indexToOptionCode(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let result = '';
  do {
    result = String.fromCharCode(65 + (n % 26)) + result;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return result;
}

/**
 * Computes the next unused sequential fixed code (A, B, C...) within a round.
 * Never reuses codes already assigned to active or hidden options in the same round.
 */
export function getNextOptionCode(existingCodes: string[]): string {
  const used = new Set(existingCodes.map((c) => c.trim().toUpperCase()));
  let idx = 0;
  while (idx < 702) {
    const candidate = indexToOptionCode(idx);
    if (!used.has(candidate)) return candidate;
    idx += 1;
  }
  return indexToOptionCode(existingCodes.length);
}

/**
 * Generates an immutable, rules-compliant optionId matching ^[a-zA-Z0-9_-]+$ (<= 64 chars).
 */
export function generateFixedOptionId(code: string): string {
  const safeCode = code.toLowerCase().replace(/[^a-z]/g, '') || 'opt';
  const timePart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 6);
  return `opt_${safeCode}_${timePart}_${randPart}`.slice(0, 64);
}

/**
 * Generates a unique image asset id for OptionImageAsset.
 */
export function generateImageAssetId(): string {
  const timePart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 8);
  return `img_${timePart}_${randPart}`;
}

export function formatFileSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Suggests next specimen code based on project slug (e.g. BH-01, DP-02).
 */
export function suggestNextLogoCode(
  projectSlug: string,
  existingCount: number
): string {
  let prefix = 'LG';
  if (projectSlug === 'bang-ha-den-giac-ngo') prefix = 'BH';
  else if (projectSlug === 'dao-phat-nay-la-lam') prefix = 'DP';
  else {
    const initials = projectSlug
      .split('-')
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() ?? '')
      .join('');
    if (initials.length >= 2) prefix = initials;
  }
  const num = String(existingCount + 1).padStart(2, '0');
  return `${prefix}-${num}`;
}

export function validateHttpsImageUrl(raw: string): {
  valid: boolean;
  url: string;
  error?: string;
} {
  const url = raw.trim();
  if (!url) {
    return {
      valid: false,
      url,
      error: 'Vui lòng tải ảnh hoặc nhập đường dẫn ảnh HTTPS.',
    };
  }
  if (url.length > IMAGE_URL_MAX || !HTTPS_URL_PATTERN.test(url)) {
    return {
      valid: false,
      url,
      error: 'Đường dẫn ảnh phải bắt đầu bằng https:// và tối đa 1000 ký tự.',
    };
  }
  return { valid: true, url };
}

export function validateMemberName(raw: string): {
  valid: boolean;
  displayName: string;
  normalizedName: string;
  error?: string;
} {
  const displayName = normalizeDisplayName(raw);
  const normalizedName = toNormalizedNameKey(raw);

  if (displayName.length < MEMBER_NAME_MIN) {
    return {
      valid: false,
      displayName,
      normalizedName,
      error: 'Vui lòng nhập tên thành viên.',
    };
  }

  if (displayName.length > MEMBER_NAME_MAX) {
    return {
      valid: false,
      displayName,
      normalizedName,
      error: `Tên tối đa ${MEMBER_NAME_MAX} ký tự.`,
    };
  }

  return { valid: true, displayName, normalizedName };
}

export function formatDeadlineLabel(deadlineAtMs: number | null): string {
  if (!deadlineAtMs) return 'Không giới hạn thời hạn';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(deadlineAtMs));
  } catch {
    return new Date(deadlineAtMs).toLocaleString('vi-VN');
  }
}

export function formatTimestampLabel(ms: number | null): string {
  if (!ms) return '';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString('vi-VN');
  }
}

export function toDateTimeLocalValue(ms: number | null): string {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
