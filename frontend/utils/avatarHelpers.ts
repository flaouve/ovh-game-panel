export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

export const ALLOWED_AVATAR_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
] as const;

export const ALLOWED_AVATAR_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp'] as const;

const ALLOWED_MIME_SET = new Set<string>(ALLOWED_AVATAR_MIME_TYPES);
const ALLOWED_EXT_SET = new Set<string>(ALLOWED_AVATAR_EXTENSIONS);
const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type ClientAvatarValidation = { ok: true } | { ok: false; error: string };

export function validateClientAvatarFile(file: {
  name: string;
  type: string;
  size: number;
}): ClientAvatarValidation {
  if (!file || file.size <= 0) {
    return { ok: false, error: 'Selected image file is empty.' };
  }

  if (file.size > MAX_AVATAR_BYTES) {
    return { ok: false, error: 'Image must be 2 MB or smaller.' };
  }

  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
  const mime = String(file.type ?? '').trim().toLowerCase();

  if (!ALLOWED_EXT_SET.has(ext) || (mime && !ALLOWED_MIME_SET.has(mime))) {
    return { ok: false, error: 'Allowed formats: PNG, JPG, GIF, WebP.' };
  }

  return { ok: true };
}

export function isLikelyValidEmail(email: string): boolean {
  const normalized = String(email ?? '').trim().toLowerCase();
  return normalized.length > 0 && normalized.length <= 254 && SIMPLE_EMAIL_RE.test(normalized);
}

const INTERNAL_AVATAR_RE = /^\/api\/users\/\d+\/avatar(?:\?v=[^"'<>\s]+)?$/;
const GRAVATAR_URL_RE = /^https:\/\/www\.gravatar\.com\/avatar\/[0-9a-f]{64}(?:\?.*)?$/;

export function isInternalAvatarUrl(url: string | null | undefined): boolean {
  return typeof url === 'string' && INTERNAL_AVATAR_RE.test(url.trim());
}

export function resolveAvatarDisplayUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (INTERNAL_AVATAR_RE.test(trimmed) || GRAVATAR_URL_RE.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function formatAvatarMaxSize(): string {
  return `${Math.round(MAX_AVATAR_BYTES / (1024 * 1024))} MB`;
}
