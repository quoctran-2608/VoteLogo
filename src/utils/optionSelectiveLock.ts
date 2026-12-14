import type {
  LogoOptionRecord,
  OptionImageAsset,
  VotingRoundRecord,
} from '../types';
import {
  CLOUDINARY_PUBLIC_ID_MAX,
  IMAGE_CAPTION_MAX,
  MAX_IMAGE_FILE_BYTES,
  MAX_OPTION_IMAGES,
  validateHttpsImageUrl,
} from './validation';

/**
 * Content-bound image key (`${id}|${publicId}|${secureUrl}`) verified by Firestore Security Rules
 * so existing published images cannot have their `secureUrl` silently swapped while keeping an old ID.
 */
export function buildOptionImageKey(
  img: Pick<OptionImageAsset, 'id' | 'publicId' | 'secureUrl'>
): string {
  return `${img.id}|${img.publicId}|${img.secureUrl}`;
}

export function buildOptionImageKeys(
  images: Array<Pick<OptionImageAsset, 'id' | 'publicId' | 'secureUrl'>>
): string[] {
  return images.map((img) => buildOptionImageKey(img));
}

function buildAssetSlotKey(
  img: Pick<OptionImageAsset, 'id' | 'publicId'>
): string {
  return `${img.id}:${img.publicId}`;
}

export type SelectiveImageUpdateValidation =
  | {
      ok: true;
      images: OptionImageAsset[];
      imageKeys: string[];
      coverImageUrl: string;
      coverPublicId: string;
      addedCount: number;
    }
  | { ok: false; error: string };

/**
 * Validates and normalizes an Admin image update when a voting round already has
 * responses (`round.hasResponses === true`):
 * - Preserves every previously existing image (`id`, `publicId`, `secureUrl`) — zero silent deletions or swaps.
 * - Keeps the original `coverImageUrl` and `coverPublicId` strictly unchanged.
 * - Allows appending new supplemental images (up to MAX_OPTION_IMAGES = 20), reordering, and editing captions.
 * - Marks newly appended images with `addedAfterResponses: true` and returns exact `addedCount`.
 */
export function validateSelectiveOptionImageUpdate(
  existingOption: Pick<
    LogoOptionRecord,
    'images' | 'coverImageUrl' | 'coverPublicId'
  >,
  nextImages: OptionImageAsset[]
): SelectiveImageUpdateValidation {
  if (nextImages.length > MAX_OPTION_IMAGES) {
    return {
      ok: false,
      error: `Mỗi phương án chỉ được lưu tối đa ${MAX_OPTION_IMAGES} ảnh.`,
    };
  }

  if (nextImages.length < existingOption.images.length) {
    return {
      ok: false,
      error:
        'Vòng này đã nhận phiếu nên không thể xóa bớt ảnh đã công bố trước đó. Bạn chỉ có thể bổ sung ảnh mới, sắp xếp thứ tự hoặc sửa chú thích.',
    };
  }

  const existingBySlot = new Map<string, OptionImageAsset>();
  for (const existingImg of existingOption.images) {
    existingBySlot.set(buildAssetSlotKey(existingImg), existingImg);
  }

  const seenSlots = new Set<string>();
  const normalized: OptionImageAsset[] = [];
  let addedCount = 0;

  for (let i = 0; i < nextImages.length; i += 1) {
    const candidate = nextImages[i];
    const safeId = (candidate.id || '').trim().slice(0, 80);
    const safePublicId = (candidate.publicId || '')
      .trim()
      .slice(0, CLOUDINARY_PUBLIC_ID_MAX);

    if (safeId.length < 2 || safePublicId.length < 1) {
      return {
        ok: false,
        error: `Ảnh #${i + 1} thiếu mã định danh hợp lệ.`,
      };
    }

    const slotKey = `${safeId}:${safePublicId}`;
    if (seenSlots.has(slotKey)) {
      return {
        ok: false,
        error: `Ảnh #${i + 1} bị trùng lặp trong danh sách.`,
      };
    }
    seenSlots.add(slotKey);

    const existingMatch = existingBySlot.get(slotKey);
    if (existingMatch) {
      // Strictly preserve original immutable asset properties; reject any secureUrl replacement
      if (candidate.secureUrl.trim() !== existingMatch.secureUrl) {
        return {
          ok: false,
          error:
            'Không thể thay thế tệp ảnh gốc đã công bố trước khi nhận phiếu. Hãy bổ sung ảnh mới vào danh sách.',
        };
      }

      const preserved: OptionImageAsset = {
        id: existingMatch.id,
        secureUrl: existingMatch.secureUrl,
        publicId: existingMatch.publicId,
        version: existingMatch.version,
        width: existingMatch.width,
        height: existingMatch.height,
        bytes: existingMatch.bytes,
        format: existingMatch.format,
        caption: (candidate.caption || '').trim().slice(0, IMAGE_CAPTION_MAX),
        isCover: existingMatch.isCover,
        sortOrder: i,
        createdAtMs:
          typeof existingMatch.createdAtMs === 'number' &&
          Number.isFinite(existingMatch.createdAtMs)
            ? existingMatch.createdAtMs
            : Date.now(),
      };
      if (existingMatch.addedAfterResponses === true) {
        preserved.addedAfterResponses = true;
      }
      normalized.push(preserved);
      continue;
    }

    // Validate newly appended supplemental image
    const urlCheck = validateHttpsImageUrl(candidate.secureUrl);
    if (!urlCheck.valid) {
      return {
        ok: false,
        error: `Ảnh bổ sung #${i + 1} không có đường dẫn HTTPS hợp lệ.`,
      };
    }

    const rawBytes = Number.isFinite(candidate.bytes) ? candidate.bytes : 0;
    const bytes = Math.max(0, Math.round(rawBytes));
    if (bytes > MAX_IMAGE_FILE_BYTES) {
      return {
        ok: false,
        error: `Ảnh bổ sung #${i + 1} vượt quá giới hạn 5 MB.`,
      };
    }

    const rawFormat = (candidate.format || 'png').toLowerCase();
    const format: OptionImageAsset['format'] =
      rawFormat === 'png' ||
      rawFormat === 'jpg' ||
      rawFormat === 'jpeg' ||
      rawFormat === 'webp'
        ? rawFormat
        : 'png';

    const safeVersion = Number.isFinite(candidate.version)
      ? Math.max(0, Math.round(candidate.version))
      : 0;
    const safeWidth = Number.isFinite(candidate.width)
      ? Math.max(0, Math.min(20000, Math.round(candidate.width)))
      : 0;
    const safeHeight = Number.isFinite(candidate.height)
      ? Math.max(0, Math.min(20000, Math.round(candidate.height)))
      : 0;

    addedCount += 1;
    normalized.push({
      id: safeId,
      secureUrl: urlCheck.url,
      publicId: safePublicId,
      version: safeVersion,
      width: safeWidth,
      height: safeHeight,
      bytes,
      format,
      caption: (candidate.caption || '').trim().slice(0, IMAGE_CAPTION_MAX),
      // Never steal cover image from original core design by default
      isCover: false,
      sortOrder: i,
      createdAtMs:
        typeof candidate.createdAtMs === 'number' &&
        Number.isFinite(candidate.createdAtMs)
          ? candidate.createdAtMs
          : Date.now(),
      addedAfterResponses: true,
    });
  }

  // Verify every single previously existing image slot is still present
  for (const existingSlot of existingBySlot.keys()) {
    if (!seenSlots.has(existingSlot)) {
      return {
        ok: false,
        error:
          'Không thể xóa hoặc thay thế ảnh gốc đã công bố trước khi nhận phiếu.',
      };
    }
  }

  return {
    ok: true,
    images: normalized,
    imageKeys: buildOptionImageKeys(normalized),
    coverImageUrl: existingOption.coverImageUrl,
    coverPublicId: existingOption.coverPublicId,
    addedCount,
  };
}

/**
 * Returns true when an option was added by Admin AFTER the member last submitted/updated their ballot.
 * Zero extra Firestore writes on view.
 */
export function isNewlyAddedOptionSinceVote(
  option: Pick<LogoOptionRecord, 'createdAtMs'>,
  voterUpdatedAtMs: number | null
): boolean {
  if (voterUpdatedAtMs === null || option.createdAtMs === null) {
    return false;
  }
  return option.createdAtMs > voterUpdatedAtMs;
}

/**
 * Returns true when an option should display the subtle "Có ảnh mới" badge:
 * - Zero Firestore writes on view.
 * - If the member has already voted (`voterUpdatedAtMs !== null`), shows the badge
 *   strictly when supplemental images were added AFTER their latest ballot update.
 * - If the member has not yet voted, shows the badge whenever the option has
 *   supplemental images added after responses began.
 */
export function hasOptionNewImages(
  option: Pick<LogoOptionRecord, 'images' | 'lastImageAddedAtMs'>,
  voterUpdatedAtMs: number | null
): boolean {
  if (option.lastImageAddedAtMs === null) {
    return false;
  }
  if (voterUpdatedAtMs !== null) {
    return option.lastImageAddedAtMs > voterUpdatedAtMs;
  }
  return option.images.some((img) => img.addedAfterResponses === true);
}

/**
 * Returns true when an already-voted member should see the concise non-blocking inline notice
 * informing them that one or more options gained supplemental images since their vote.
 */
export function hasSupplementalImagesSinceLastVote(
  options: Array<Pick<LogoOptionRecord, 'lastImageAddedAtMs'>>,
  voterUpdatedAtMs: number | null
): boolean {
  if (voterUpdatedAtMs === null) {
    return false;
  }
  return options.some(
    (opt) =>
      opt.lastImageAddedAtMs !== null &&
      opt.lastImageAddedAtMs > voterUpdatedAtMs
  );
}

/**
 * Returns true when an already-voted member should see the non-blocking inline notice that
 * the voting round has new content (either a brand-new logo option added OR supplemental images appended
 * after their latest ballot update). Zero extra Firestore writes on view.
 */
export function hasNewRoundContentSinceLastVote(
  round: Pick<VotingRoundRecord, 'lastContentUpdatedAtMs'> | null,
  options: Array<Pick<LogoOptionRecord, 'createdAtMs' | 'lastImageAddedAtMs'>>,
  voterUpdatedAtMs: number | null
): boolean {
  if (voterUpdatedAtMs === null) {
    return false;
  }
  if (
    round &&
    round.lastContentUpdatedAtMs !== null &&
    round.lastContentUpdatedAtMs > voterUpdatedAtMs
  ) {
    return true;
  }
  return options.some(
    (opt) =>
      (opt.createdAtMs !== null && opt.createdAtMs > voterUpdatedAtMs) ||
      (opt.lastImageAddedAtMs !== null &&
        opt.lastImageAddedAtMs > voterUpdatedAtMs)
  );
}
