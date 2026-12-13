import { auth } from '../lib/firebase';
import {
  MAX_IMAGE_FILE_BYTES,
  MAX_OPTION_IMAGES,
} from '../utils/validation';

export const ACCEPTED_OPTION_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const ACCEPTED_OPTION_FILE_INPUT = 'image/png,image/jpeg,image/webp';

export interface CloudinaryServerStatus {
  configured: boolean;
  missing: string[];
  maxFileSizeBytes: number;
  maxImagesPerOption: number;
  allowedMimeTypes: string[];
  allowedFormats: string[];
}

export interface SignedUploadPayload {
  cloudName: string;
  apiKey: string;
  signature: string;
  timestamp: number;
  folder: string;
  publicId: string;
  overwrite: string;
  allowedFormats: string;
  uploadUrl: string;
  maxFileSizeBytes: number;
}

export interface SignedImageUploadResult {
  secureUrl: string;
  publicId: string;
  version: number;
  width: number;
  height: number;
  bytes: number;
  format: 'png' | 'jpg' | 'jpeg' | 'webp';
}

export async function fetchCloudinaryServerStatus(): Promise<CloudinaryServerStatus> {
  const response = await fetch('/api/cloudinary/status', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error('Không thể kiểm tra trạng thái kết nối Cloudinary trên máy chủ.');
  }

  return (await response.json()) as CloudinaryServerStatus;
}

export function validateOptionImageFile(file: File): string | null {
  const normalizedType = (file.type || '').toLowerCase();
  if (
    !ACCEPTED_OPTION_MIME_TYPES.includes(
      normalizedType as (typeof ACCEPTED_OPTION_MIME_TYPES)[number]
    )
  ) {
    return 'Chỉ hỗ trợ ảnh định dạng PNG, JPG hoặc WebP.';
  }
  if (file.size <= 0) {
    return 'Tệp ảnh trống hoặc không hợp lệ.';
  }
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    return 'Dung lượng ảnh vượt quá giới hạn 5 MB mỗi ảnh.';
  }
  return null;
}

function normalizeImageFormat(
  rawFormat: string | undefined,
  mimeType: string
): 'png' | 'jpg' | 'jpeg' | 'webp' {
  const lower = (rawFormat || '').toLowerCase();
  if (lower === 'png' || lower === 'jpg' || lower === 'jpeg' || lower === 'webp') {
    return lower;
  }
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  return 'jpg';
}

async function requestUploadSignature(params: {
  projectId: string;
  roundId: string;
  optionId: string;
  mimeType: string;
  fileSize: number;
  currentImageCount: number;
}): Promise<SignedUploadPayload> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.isAnonymous) {
    throw new Error('Chỉ tài khoản Quản trị (Admin) đăng nhập Google mới có quyền tải ảnh lên.');
  }

  const idToken = await currentUser.getIdToken();
  const response = await fetch('/api/cloudinary/sign', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      Accept: 'application/json',
    },
    body: JSON.stringify(params),
  });

  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
  } & Partial<SignedUploadPayload>;

  if (!response.ok) {
    throw new Error(
      data.error || `Không thể xin chữ ký tải ảnh từ máy chủ (HTTP ${response.status}).`
    );
  }

  if (
    !data.uploadUrl ||
    !data.apiKey ||
    !data.signature ||
    !data.timestamp ||
    !data.folder ||
    !data.publicId
  ) {
    throw new Error('Chữ ký tải ảnh từ máy chủ không đầy đủ.');
  }

  return data as SignedUploadPayload;
}

const CLIENT_OPTIMIZE_MAX_DIMENSION = 1800;
const CLIENT_WEBP_QUALITY = 0.86;
const CLIENT_SKIP_WEBP_BYTES = 350 * 1024;

/**
 * Loads a File into an HTMLImageElement via Object URL and revokes immediately after.
 */
function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Không thể đọc dữ liệu ảnh để tối ưu.'));
    };
    img.src = objectUrl;
  });
}

/**
 * Automatically converts & compresses large PNG/JPG/WebP uploads into high-clarity WebP
 * directly in the browser before uploading to Cloudinary:
 * - Preserves transparency (PNG alpha channel) and exact aspect ratio
 * - Caps longest edge at 1800px (sharp even in full-screen zoom, never upscales)
 * - Falls back safely to the original file if WebP encoding isn't supported or isn't smaller
 */
async function compressOptionImageBeforeUpload(file: File): Promise<File> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return file;
  }

  try {
    const img = await loadImageFromFile(file);
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;
    if (!naturalWidth || !naturalHeight) {
      return file;
    }

    const longestEdge = Math.max(naturalWidth, naturalHeight);
    const needsResize = longestEdge > CLIENT_OPTIMIZE_MAX_DIMENSION;

    // Already a compact, properly sized WebP — skip re-encoding to avoid extra generation loss
    if (
      file.type.toLowerCase() === 'image/webp' &&
      !needsResize &&
      file.size <= CLIENT_SKIP_WEBP_BYTES
    ) {
      return file;
    }

    const scale = needsResize ? CLIENT_OPTIMIZE_MAX_DIMENSION / longestEdge : 1;
    const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
    const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), 'image/webp', CLIENT_WEBP_QUALITY);
    });

    if (!blob || blob.type !== 'image/webp' || blob.size <= 0) {
      return file;
    }

    // Keep original if the WebP conversion wasn't meaningfully smaller and no resize was needed
    if (!needsResize && blob.size >= file.size * 0.95) {
      return file;
    }

    // Safety cap: never exceed max allowed file bytes
    if (blob.size > MAX_IMAGE_FILE_BYTES) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'logo';
    return new File([blob], `${baseName}.webp`, {
      type: 'image/webp',
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  }
}

/**
 * Uploads an image via Server-Signed Cloudinary Upload:
 * 1. Optimizes & converts large images to crisp WebP in-browser before transfer.
 * 2. Requests a short-lived SHA-1 signature from POST /api/cloudinary/sign
 *    after server-side Firebase Admin ID Token + Firestore /admins/{uid} verification.
 * 3. Uploads directly to Cloudinary with overwrite=false and unique public_id
 *    so historical image assets are never overwritten.
 */
export async function uploadOptionImageSigned(params: {
  file: File;
  projectId: string;
  roundId: string;
  optionId: string;
  currentImageCount: number;
  onProgress?: (percent: number) => void;
}): Promise<SignedImageUploadResult> {
  const { file, projectId, roundId, optionId, currentImageCount, onProgress } = params;

  const fileError = validateOptionImageFile(file);
  if (fileError) {
    throw new Error(fileError);
  }
  if (currentImageCount >= MAX_OPTION_IMAGES) {
    throw new Error(`Mỗi phương án chỉ được chứa tối đa ${MAX_OPTION_IMAGES} ảnh.`);
  }

  onProgress?.(4);

  const optimizedFile = await compressOptionImageBeforeUpload(file);

  onProgress?.(8);

  const signed = await requestUploadSignature({
    projectId,
    roundId,
    optionId,
    mimeType: optimizedFile.type.toLowerCase(),
    fileSize: optimizedFile.size,
    currentImageCount,
  });

  onProgress?.(12);

  return new Promise<SignedImageUploadResult>((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', optimizedFile);
    formData.append('api_key', signed.apiKey);
    formData.append('timestamp', String(signed.timestamp));
    formData.append('signature', signed.signature);
    formData.append('folder', signed.folder);
    formData.append('public_id', signed.publicId);
    formData.append('overwrite', signed.overwrite);
    formData.append('allowed_formats', signed.allowedFormats);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', signed.uploadUrl, true);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const ratio = event.total > 0 ? event.loaded / event.total : 0;
        const percent = Math.min(98, Math.max(12, Math.round(12 + ratio * 86)));
        onProgress(percent);
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          secure_url?: string;
          public_id?: string;
          version?: number;
          width?: number;
          height?: number;
          bytes?: number;
          format?: string;
          error?: { message?: string };
        };

        if (xhr.status >= 200 && xhr.status < 300 && parsed.secure_url && parsed.public_id) {
          onProgress?.(100);
          resolve({
            secureUrl: parsed.secure_url,
            publicId: parsed.public_id,
            version: typeof parsed.version === 'number' ? parsed.version : 0,
            width: typeof parsed.width === 'number' ? parsed.width : 0,
            height: typeof parsed.height === 'number' ? parsed.height : 0,
            bytes: typeof parsed.bytes === 'number' ? parsed.bytes : optimizedFile.size,
            format: normalizeImageFormat(parsed.format, optimizedFile.type.toLowerCase()),
          });
        } else {
          const detail = parsed.error?.message ?? `HTTP ${xhr.status}`;
          reject(new Error(`Tải ảnh lên Cloudinary thất bại: ${detail}`));
        }
      } catch {
        reject(new Error('Phản hồi từ Cloudinary không hợp lệ.'));
      }
    };

    xhr.onerror = () => {
      reject(
        new Error(
          'Không thể kết nối tới Cloudinary. Vui lòng kiểm tra kết nối mạng và thử lại.'
        )
      );
    };

    xhr.send(formData);
  });
}

export type CloudinaryQualityPreset = 'eco' | 'good';

/**
 * Generates an aspect-ratio-preserving Cloudinary Free optimized URL (c_limit never crops).
 * Automatically serves WebP/AVIF via f_auto with configurable quality preset.
 */
export function getOptimizedCloudinaryUrl(
  url: string,
  maxWidth = 1200,
  quality: CloudinaryQualityPreset = 'good'
): string {
  if (!url || !url.includes('res.cloudinary.com') || !url.includes('/image/upload/')) {
    return url;
  }
  const marker = '/image/upload/';
  const index = url.indexOf(marker);
  if (index === -1) return url;

  const prefix = url.slice(0, index + marker.length);
  const rest = url.slice(index + marker.length);

  if (rest.startsWith('f_auto') || rest.startsWith('q_auto')) {
    return url;
  }

  return `${prefix}f_auto,q_auto:${quality},w_${maxWidth},c_limit/${rest}`;
}

/**
 * Generates a lightweight WebP/AVIF thumbnail URL preserving original aspect ratio (c_limit).
 * Uses q_auto:eco for noticeably smaller payloads and faster gallery loads.
 */
export function getCloudinaryThumbnailUrl(
  url: string,
  maxWidth = 480,
  quality: CloudinaryQualityPreset = 'eco'
): string {
  return getOptimizedCloudinaryUrl(url, maxWidth, quality);
}

/**
 * Builds a responsive `srcSet` string for Cloudinary images so mobile devices
 * download smaller WebP/AVIF widths while desktop displays remain crisp.
 */
export function getCloudinaryResponsiveSrcSet(
  url: string,
  widths: number[] = [420, 680, 960],
  quality: CloudinaryQualityPreset = 'eco'
): string | undefined {
  if (!url || !url.includes('res.cloudinary.com') || !url.includes('/image/upload/')) {
    return undefined;
  }
  return widths
    .map((w) => `${getOptimizedCloudinaryUrl(url, w, quality)} ${w}w`)
    .join(', ');
}
