import type { MemberRecord } from '../types';
import { normalizeDisplayName } from './validation';

export const MEMBER_REQUEST_NAME_MIN = 2;
export const MEMBER_REQUEST_NAME_MAX = 50;
export const MEMBER_REQUEST_COOLDOWN_SECONDS = 60;
export const MEMBER_REQUEST_MAX_ATTEMPTS = 5;

const CONTROL_OR_BIDI_PATTERN =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F<>]/;

const URL_OR_SPAM_LINK_PATTERN =
  /(https?:\/\/|www\.|mailto:|t\.me\/|zalo\.me\/|bit\.ly\/|\b[a-z0-9-]+\.(com|vn|net|org|io|co|xyz|info|me|gg|tv|app|dev|site|online)\b|@)/i;

const ALLOWED_HUMAN_NAME_PATTERN = /^[\p{L}\p{N}\s.\-'’()]+$/u;
const EXCESSIVE_REPEAT_PATTERN = /(.)\1{4,}/u;

/**
 * Normalizes Vietnamese text for diacritic-insensitive, case-insensitive search:
 * - Unicode NFC normalization
 * - Trims and collapses whitespace
 * - Strips combining diacritics (NFD) and folds đ/Đ -> d
 */
export function normalizeVietnameseSearchText(raw: string): string {
  return normalizeDisplayName(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

/**
 * Filters and ranks members directly on the client (zero Firestore calls on keystroke):
 * - Empty query preserves exact Admin sort order.
 * - Supports accented & unaccented Vietnamese, đ/Đ, case-insensitivity, extra whitespace, and partial matches.
 * - Priority: Exact > Starts-with > Word-boundary start > Partial substring; ties keep Admin order.
 * - Always preserves original accented `member.displayName` untouched.
 */
export function rankAndFilterMembers(
  members: readonly MemberRecord[],
  rawQuery: string,
  options?: { includeMemberId?: boolean }
): MemberRecord[] {
  const trimmed = normalizeDisplayName(rawQuery);
  if (!trimmed) {
    return [...members];
  }

  const queryAccented = trimmed.toLowerCase();
  const queryFolded = normalizeVietnameseSearchText(trimmed);
  if (!queryFolded) {
    return [...members];
  }

  const includeMemberId = Boolean(options?.includeMemberId);

  const scored: Array<{ member: MemberRecord; rank: number; index: number }> =
    [];

  for (let index = 0; index < members.length; index += 1) {
    const member = members[index];
    const nameAccented = normalizeDisplayName(member.displayName).toLowerCase();
    const nameFolded = normalizeVietnameseSearchText(member.displayName);

    let rank = -1;

    if (nameAccented === queryAccented) {
      rank = 0;
    } else if (nameFolded === queryFolded) {
      rank = 1;
    } else if (nameAccented.startsWith(queryAccented)) {
      rank = 2;
    } else if (nameFolded.startsWith(queryFolded)) {
      rank = 3;
    } else {
      const words = nameFolded.split(' ');
      if (words.some((w) => w.startsWith(queryFolded))) {
        rank = 4;
      } else if (nameFolded.includes(queryFolded)) {
        rank = 5;
      } else if (
        includeMemberId &&
        member.memberId.toLowerCase().includes(queryFolded)
      ) {
        rank = 6;
      }
    }

    if (rank !== -1) {
      scored.push({ member, rank, index });
    }
  }

  scored.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.index - b.index;
  });

  return scored.map((entry) => entry.member);
}

/**
 * Checks whether a requested name matches or closely resembles existing members
 * (both accented and diacritic-folded) WITHOUT automatically merging distinct people.
 */
export function findMatchingExistingMembers(
  members: readonly MemberRecord[],
  rawName: string
): {
  exactMatches: MemberRecord[];
  similarMatches: MemberRecord[];
} {
  const cleaned = normalizeDisplayName(rawName);
  const folded = normalizeVietnameseSearchText(cleaned);
  if (folded.length < MEMBER_REQUEST_NAME_MIN) {
    return { exactMatches: [], similarMatches: [] };
  }

  const exactMatches: MemberRecord[] = [];
  const similarMatches: MemberRecord[] = [];

  for (const member of members) {
    const memberFolded = normalizeVietnameseSearchText(member.displayName);
    if (!memberFolded) continue;

    if (memberFolded === folded) {
      exactMatches.push(member);
    } else if (
      folded.length >= 3 &&
      (memberFolded.includes(folded) || folded.includes(memberFolded))
    ) {
      similarMatches.push(member);
    }
  }

  return { exactMatches, similarMatches: similarMatches.slice(0, 4) };
}

export interface MemberRequestNameValidation {
  valid: boolean;
  displayName: string;
  normalizedName: string;
  foldedName: string;
  error?: string;
}

/**
 * Validates a requested member display name / dharma name:
 * - Unicode NFC normalization & whitespace collapsing
 * - Length 2..50 chars
 * - Blocks control/zero-width/bidi characters, URLs/domains/emails, junk symbols, and repeated-char spam
 */
export function validateMemberRequestName(
  raw: string
): MemberRequestNameValidation {
  if (CONTROL_OR_BIDI_PATTERN.test(raw)) {
    return {
      valid: false,
      displayName: '',
      normalizedName: '',
      foldedName: '',
      error: 'Tên chứa ký tự điều khiển hoặc ký tự không hợp lệ.',
    };
  }

  const displayName = normalizeDisplayName(raw);
  const normalizedName = displayName.toLowerCase();
  const foldedName = normalizeVietnameseSearchText(displayName);

  if (displayName.length < MEMBER_REQUEST_NAME_MIN) {
    return {
      valid: false,
      displayName,
      normalizedName,
      foldedName,
      error: `Vui lòng nhập họ tên hoặc pháp danh từ ${MEMBER_REQUEST_NAME_MIN} đến ${MEMBER_REQUEST_NAME_MAX} ký tự.`,
    };
  }

  if (displayName.length > MEMBER_REQUEST_NAME_MAX) {
    return {
      valid: false,
      displayName,
      normalizedName,
      foldedName,
      error: `Tên không được vượt quá ${MEMBER_REQUEST_NAME_MAX} ký tự.`,
    };
  }

  if (URL_OR_SPAM_LINK_PATTERN.test(displayName)) {
    return {
      valid: false,
      displayName,
      normalizedName,
      foldedName,
      error: 'Không được nhập đường dẫn (URL), email hoặc ký tự @ vào tên.',
    };
  }

  if (!ALLOWED_HUMAN_NAME_PATTERN.test(displayName)) {
    return {
      valid: false,
      displayName,
      normalizedName,
      foldedName,
      error: 'Tên chỉ được chứa chữ cái, khoảng trắng và dấu chấm/gạch nối thông thường.',
    };
  }

  const letters = displayName.match(/\p{L}/gu) ?? [];
  if (letters.length < 2) {
    return {
      valid: false,
      displayName,
      normalizedName,
      foldedName,
      error: 'Vui lòng nhập họ tên hoặc pháp danh có ít nhất 2 chữ cái.',
    };
  }

  if (EXCESSIVE_REPEAT_PATTERN.test(displayName.toLowerCase())) {
    return {
      valid: false,
      displayName,
      normalizedName,
      foldedName,
      error: 'Tên có quá nhiều ký tự lặp lại liên tiếp. Vui lòng nhập tên thật hoặc pháp danh.',
    };
  }

  if (foldedName.length < MEMBER_REQUEST_NAME_MIN) {
    return {
      valid: false,
      displayName,
      normalizedName,
      foldedName,
      error: 'Tên không hợp lệ. Vui lòng kiểm tra lại.',
    };
  }

  return {
    valid: true,
    displayName,
    normalizedName,
    foldedName,
  };
}
