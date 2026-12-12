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

/**
 * Uploads an image via Server-Signed Cloudinary Upload:
 * 1. Requests a short-lived SHA-1 signature from POST /api/cloudinary/sign
 *    after server-side Firebase Admin ID Token + Firestore /admins/{uid} verification.
 * 2. Uploads directly to Cloudinary with overwrite=false and unique public_id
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

  onProgress?.(5);

  const signed = await requestUploadSignature({
    projectId,
    roundId,
    optionId,
    mimeType: file.type.toLowerCase(),
    fileSize: file.size,
    currentImageCount,
  });

  onProgress?.(12);

  return new Promise<SignedImageUploadResult>((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', file);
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
            bytes: typeof parsed.bytes === 'number' ? parsed.bytes : file.size,
            format: normalizeImageFormat(parsed.format, file.type.toLowerCase()),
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

/**
 * Generates an aspect-ratio-preserving Cloudinary Free optimized URL (c_limit never crops).
 */
export function getOptimizedCloudinaryUrl(url: string, maxWidth = 1200): string {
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

  return `${prefix}f_auto,q_auto,w_${maxWidth},c_limit/${rest}`;
}

/**
 * Generates a lightweight thumbnail URL preserving original aspect ratio (c_limit).
 */
export function getCloudinaryThumbnailUrl(url: string, maxWidth = 480): string {
  return getOptimizedCloudinaryUrl(url, maxWidth);
}
