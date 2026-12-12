import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const MAX_IMAGE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_IMAGES_PER_OPTION = 20;
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_CLOUDINARY_FORMATS = 'jpg,jpeg,png,webp';
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  signInProvider: string;
}

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let firebaseCertCache: CertCache | null = null;

function loadFirebaseConfig(): FirebaseAppletConfig {
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as FirebaseAppletConfig;
  if (!parsed.projectId) {
    throw new Error('Missing projectId in firebase-applet-config.json');
  }
  return {
    projectId: parsed.projectId,
    firestoreDatabaseId: parsed.firestoreDatabaseId || '(default)',
  };
}

const firebaseConfig = loadFirebaseConfig();

function getCloudinarySecrets() {
  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();
  const missing: string[] = [];
  if (!cloudName) missing.push('CLOUDINARY_CLOUD_NAME');
  if (!apiKey) missing.push('CLOUDINARY_API_KEY');
  if (!apiSecret) missing.push('CLOUDINARY_API_SECRET');

  return {
    configured: missing.length === 0,
    missing,
    cloudName,
    apiKey,
    apiSecret,
  };
}

function decodeBase64UrlToBuffer(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + padding, 'base64');
}

function decodeJwtSegmentJson<T>(segment: string): T {
  const buf = decodeBase64UrlToBuffer(segment);
  return JSON.parse(buf.toString('utf8')) as T;
}

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && firebaseCertCache && firebaseCertCache.expiresAtMs > now) {
    return firebaseCertCache.certs;
  }

  const response = await fetch(FIREBASE_CERTS_URL);
  if (!response.ok) {
    throw new Error(`Unable to fetch Firebase public certificates (${response.status})`);
  }

  const certs = (await response.json()) as Record<string, string>;
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

  firebaseCertCache = {
    certs,
    expiresAtMs: now + Math.max(60, maxAgeSec - 30) * 1000,
  };
  return certs;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeJwtSegmentJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeJwtSegmentJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    firebase?: { sign_in_provider?: string };
  }>(payloadB64);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm or missing key ID');
  }

  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;
  const nowSec = Math.floor(Date.now() / 1000);

  if (payload.aud !== firebaseConfig.projectId) {
    throw new Error('Token audience mismatch');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Token issuer mismatch');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Invalid token subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Token issued-at timestamp invalid');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    throw new Error('Token auth_time invalid');
  }

  let certs = await getFirebasePublicCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await getFirebasePublicCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error('Unknown Firebase signing certificate');
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = decodeBase64UrlToBuffer(signatureB64);
  const publicKey = crypto.createPublicKey(pem);
  const verified = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
  if (!verified) {
    throw new Error('Invalid Firebase token signature');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: payload.email_verified === true,
    signInProvider: payload.firebase?.sign_in_provider || '',
  };
}

function getFirestoreDocumentUrl(docPath: string): string {
  const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)');
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${dbId}/documents/${docPath}`;
}

async function verifyPreAuthorizedAdmin(uid: string, idToken: string): Promise<boolean> {
  const url = getFirestoreDocumentUrl(`admins/${encodeURIComponent(uid)}`);
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
      Accept: 'application/json',
    },
  });

  if (response.status === 404 || response.status === 403) {
    return false;
  }
  if (!response.ok) {
    throw new Error(`Firestore admin verification failed (${response.status})`);
  }

  const doc = (await response.json()) as {
    fields?: {
      active?: { booleanValue?: boolean };
      role?: { stringValue?: string };
    };
  };

  return doc.fields?.active?.booleanValue === true && doc.fields?.role?.stringValue === 'admin';
}

async function fetchLiveOptionImageCount(
  projectId: string,
  roundId: string,
  optionId: string,
  idToken: string
): Promise<number> {
  const url = getFirestoreDocumentUrl(
    `projects/${encodeURIComponent(projectId)}/rounds/${encodeURIComponent(
      roundId
    )}/options/${encodeURIComponent(optionId)}`
  );
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
      Accept: 'application/json',
    },
  });

  if (response.status === 404) {
    return 0;
  }
  if (!response.ok) {
    return 0;
  }

  const doc = (await response.json()) as {
    fields?: {
      images?: { arrayValue?: { values?: unknown[] } };
    };
  };

  return doc.fields?.images?.arrayValue?.values?.length ?? 0;
}

function signCloudinaryParams(params: Record<string, string | number>, apiSecret: string): string {
  const sortedQuery = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');

  return crypto
    .createHash('sha1')
    .update(`${sortedQuery}${apiSecret}`)
    .digest('hex');
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Public status endpoint: checks whether server-side Cloudinary secrets are configured.
  // Never exposes secret values or API keys.
  app.get('/api/cloudinary/status', (_req: Request, res: Response) => {
    const secrets = getCloudinarySecrets();
    res.json({
      configured: secrets.configured,
      missing: secrets.missing,
      maxFileSizeBytes: MAX_IMAGE_FILE_BYTES,
      maxImagesPerOption: MAX_IMAGES_PER_OPTION,
      allowedMimeTypes: Array.from(ALLOWED_MIME_TYPES),
      allowedFormats: ['png', 'jpg', 'jpeg', 'webp'],
    });
  });

  // Protected Signed Upload endpoint:
  // 1. Verifies Firebase ID token cryptographically (RS256 against Google X.509 certs).
  // 2. Verifies Google Sign-In + verified email + pre-authorized /admins/{uid} document.
  // 3. Enforces PNG/JPG/WebP, <= 5 MB/image, and <= 20 images/option on server.
  // 4. Signs non-overwriting Cloudinary upload parameters without exposing API Secret.
  app.post('/api/cloudinary/sign', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        res.status(401).json({
          error: 'Thiếu mã xác thực Firebase. Vui lòng đăng nhập Quản trị (Admin).',
          code: 'UNAUTHORIZED',
        });
        return;
      }

      const idToken = authHeader.slice('Bearer '.length).trim();
      if (!idToken || idToken.length > 8192) {
        res.status(401).json({
          error: 'Mã xác thực Firebase không hợp lệ.',
          code: 'INVALID_TOKEN',
        });
        return;
      }

      let verifiedToken: VerifiedFirebaseToken;
      try {
        verifiedToken = await verifyFirebaseIdToken(idToken);
      } catch {
        res.status(401).json({
          error: 'Phiên đăng nhập Firebase không hợp lệ hoặc đã hết hạn.',
          code: 'TOKEN_VERIFICATION_FAILED',
        });
        return;
      }

      if (verifiedToken.signInProvider !== 'google.com' || !verifiedToken.emailVerified) {
        res.status(403).json({
          error: 'Chỉ tài khoản Quản trị đăng nhập Google đã xác minh mới được phép tải ảnh lên.',
          code: 'ADMIN_GOOGLE_REQUIRED',
        });
        return;
      }

      const isAdmin = await verifyPreAuthorizedAdmin(verifiedToken.uid, idToken);
      if (!isAdmin) {
        res.status(403).json({
          error: 'Tài khoản của bạn chưa được cấp quyền Quản trị (Admin) để tải ảnh lên.',
          code: 'ADMIN_PERMISSION_DENIED',
        });
        return;
      }

      const secrets = getCloudinarySecrets();
      if (!secrets.configured) {
        res.status(503).json({
          error: 'Chưa cấu hình đủ Cloudinary Secrets trên máy chủ.',
          code: 'CLOUDINARY_NOT_CONFIGURED',
          missing: secrets.missing,
        });
        return;
      }

      const body = (req.body || {}) as {
        projectId?: unknown;
        roundId?: unknown;
        optionId?: unknown;
        mimeType?: unknown;
        fileSize?: unknown;
        currentImageCount?: unknown;
      };

      const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
      const roundId = typeof body.roundId === 'string' ? body.roundId.trim() : '';
      const optionId = typeof body.optionId === 'string' ? body.optionId.trim() : '';
      const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
      const fileSize = typeof body.fileSize === 'number' ? body.fileSize : Number.NaN;
      const currentImageCount =
        typeof body.currentImageCount === 'number' ? Math.floor(body.currentImageCount) : 0;

      if (!/^[a-z0-9-]{2,64}$/.test(projectId)) {
        res.status(400).json({ error: 'Mã dự án không hợp lệ.', code: 'INVALID_PROJECT_ID' });
        return;
      }
      if (!/^[a-zA-Z0-9_-]{2,64}$/.test(roundId)) {
        res.status(400).json({ error: 'Mã vòng bình chọn không hợp lệ.', code: 'INVALID_ROUND_ID' });
        return;
      }
      if (!/^[a-zA-Z0-9_-]{2,64}$/.test(optionId)) {
        res.status(400).json({ error: 'Mã phương án không hợp lệ.', code: 'INVALID_OPTION_ID' });
        return;
      }
      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({
          error: 'Chỉ hỗ trợ định dạng ảnh PNG, JPG hoặc WebP.',
          code: 'INVALID_MIME_TYPE',
        });
        return;
      }
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_IMAGE_FILE_BYTES) {
        res.status(400).json({
          error: 'Kích thước ảnh vượt quá giới hạn 5 MB mỗi tệp.',
          code: 'FILE_TOO_LARGE',
        });
        return;
      }
      if (!Number.isInteger(currentImageCount) || currentImageCount < 0 || currentImageCount >= MAX_IMAGES_PER_OPTION) {
        res.status(400).json({
          error: `Mỗi phương án chỉ được chứa tối đa ${MAX_IMAGES_PER_OPTION} ảnh.`,
          code: 'MAX_IMAGES_EXCEEDED',
        });
        return;
      }

      const liveCount = await fetchLiveOptionImageCount(projectId, roundId, optionId, idToken);
      if (liveCount >= MAX_IMAGES_PER_OPTION) {
        res.status(400).json({
          error: `Phương án này đã đạt tối đa ${MAX_IMAGES_PER_OPTION} ảnh trên hệ thống.`,
          code: 'MAX_IMAGES_EXCEEDED',
        });
        return;
      }

      const timestamp = Math.floor(Date.now() / 1000);
      const folder = `design-review-voting/${projectId}/${roundId}/${optionId}`;
      const publicId = `img_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
      const overwrite = 'false';

      const signedParams = {
        allowed_formats: ALLOWED_CLOUDINARY_FORMATS,
        folder,
        overwrite,
        public_id: publicId,
        timestamp,
      };

      const signature = signCloudinaryParams(signedParams, secrets.apiSecret);

      res.json({
        cloudName: secrets.cloudName,
        apiKey: secrets.apiKey,
        signature,
        timestamp,
        folder,
        publicId,
        overwrite,
        allowedFormats: ALLOWED_CLOUDINARY_FORMATS,
        uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(secrets.cloudName)}/image/upload`,
        maxFileSizeBytes: MAX_IMAGE_FILE_BYTES,
      });
    } catch (err) {
      console.error('Error signing Cloudinary upload:', err);
      res.status(500).json({
        error: 'Không thể tạo chữ ký tải ảnh lúc này. Vui lòng thử lại.',
        code: 'SIGN_INTERNAL_ERROR',
      });
    }
  });

  // Catch unmatched /api/* requests with clean JSON 404
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
