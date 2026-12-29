import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024; // 2 MB

export type AvatarExtension = 'png' | 'jpg' | 'gif' | 'webp';
export type AvatarMimeType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
export type AvatarMode = 'none' | 'upload' | 'gravatar';

export interface AvatarFormat {
  mime: AvatarMimeType;
  ext: AvatarExtension;
}

export type AvatarValidationResult =
  | { ok: true; mime: AvatarMimeType; ext: AvatarExtension }
  | { ok: false; status: 400 | 413 | 415; error: string };

const EXT_TO_MIME: Record<AvatarExtension, AvatarMimeType> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

const AVATAR_FILENAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|gif|webp)$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function getAvatarsDir(dataDir?: string): string {
  const base = dataDir ?? process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
  return path.join(base, 'avatars');
}

export function detectAvatarMimeType(buffer: Buffer): AvatarFormat | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }

  // GIF: GIF87a or GIF89a
  const gifSig = buffer.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return { mime: 'image/gif', ext: 'gif' };
  }

  // WebP: RIFF <size> WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }

  return null;
}

export function validateAndClassifyAvatar(buffer: Buffer): AvatarValidationResult {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { ok: false, status: 400, error: 'Avatar file is empty' };
  }

  if (buffer.length > AVATAR_MAX_BYTES) {
    return { ok: false, status: 413, error: 'Avatar file exceeds 2 MB limit' };
  }

  const detected = detectAvatarMimeType(buffer);
  if (!detected) {
    return {
      ok: false,
      status: 415,
      error: 'Unsupported image format. Allowed formats: PNG, JPG, GIF, WebP',
    };
  }

  return { ok: true, mime: detected.mime, ext: detected.ext };
}

export function getMimeForAvatarFilename(filename: string): AvatarMimeType | null {
  if (!isValidAvatarFilename(filename)) return null;
  const ext = path.extname(filename).slice(1) as AvatarExtension;
  return EXT_TO_MIME[ext] ?? null;
}

export function isValidAvatarFilename(filename: unknown): filename is string {
  return typeof filename === 'string' && AVATAR_FILENAME_RE.test(filename);
}

export function computeGravatarHash(email: string): string | null {
  if (typeof email !== 'string') return null;
  const normalized = email.trim().toLowerCase();
  if (!normalized || normalized.length > 254 || !SIMPLE_EMAIL_RE.test(normalized)) {
    return null;
  }
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export function buildGravatarUrl(hash: string | null | undefined, size = 256): string | null {
  if (typeof hash !== 'string' || !SHA256_HEX_RE.test(hash)) return null;
  const safeSize = Number.isInteger(size) ? Math.min(Math.max(size, 32), 512) : 256;
  return `https://www.gravatar.com/avatar/${hash}?s=${safeSize}&d=identicon`;
}

export function buildUserAvatarUrls(user: {
  id: number;
  avatar_mode?: string | null;
  avatar_filename?: string | null;
  gravatar_hash?: string | null;
  avatar_updated_at?: string | null;
}): {
  avatarMode: AvatarMode;
  avatarUrl: string | null;
  gravatarUrl: string | null;
} {
  const mode: AvatarMode =
    user.avatar_mode === 'upload' || user.avatar_mode === 'gravatar' ? user.avatar_mode : 'none';
  const gravatarUrl = buildGravatarUrl(user.gravatar_hash ?? null);
  const cacheBust = user.avatar_updated_at ? `?v=${encodeURIComponent(user.avatar_updated_at)}` : '';

  if (mode === 'upload' && isValidAvatarFilename(user.avatar_filename)) {
    return {
      avatarMode: 'upload',
      avatarUrl: `/api/users/${user.id}/avatar${cacheBust}`,
      gravatarUrl,
    };
  }

  if (mode === 'gravatar' && gravatarUrl) {
    return {
      avatarMode: 'gravatar',
      avatarUrl: gravatarUrl,
      gravatarUrl,
    };
  }

  return {
    avatarMode: 'none',
    avatarUrl: null,
    gravatarUrl,
  };
}

export function resolveAvatarPath(avatarsDir: string, filename: string): string | null {
  if (!isValidAvatarFilename(filename)) return null;
  const root = path.resolve(avatarsDir);
  const target = path.resolve(root, filename);
  if (path.dirname(target) !== root) return null;

  try {
    const stat = fs.lstatSync(target);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    const realRoot = fs.realpathSync(root);
    const realTarget = fs.realpathSync(target);
    if (path.dirname(realTarget) !== realRoot) return null;
    return realTarget;
  } catch {
    return null;
  }
}

export async function writeAvatarFile(
  avatarsDir: string,
  buffer: Buffer,
  ext: AvatarExtension
): Promise<string> {
  const root = path.resolve(avatarsDir);
  await fsp.mkdir(root, { recursive: true, mode: 0o700 });
  const filename = `${crypto.randomUUID()}.${ext}`;
  const target = path.join(root, filename);
  const tmpTarget = path.join(root, `.tmp-${crypto.randomUUID()}`);

  try {
    await fsp.writeFile(tmpTarget, buffer, { mode: 0o600, flag: 'wx' });
    await fsp.rename(tmpTarget, target);
    await fsp.chmod(target, 0o600);
    return filename;
  } catch (err) {
    await fsp.unlink(tmpTarget).catch(() => undefined);
    throw err;
  }
}

export async function deleteAvatarFile(avatarsDir: string, filename: string | null | undefined): Promise<void> {
  if (!isValidAvatarFilename(filename)) return;
  const resolved = resolveAvatarPath(avatarsDir, filename);
  if (!resolved) return;
  await fsp.unlink(resolved).catch(() => undefined);
}

export function readAvatarFileSafe(avatarsDir: string, filename: string): Buffer | null {
  const resolved = resolveAvatarPath(avatarsDir, filename);
  if (!resolved) return null;

  const noFollow = fs.constants.O_NOFOLLOW ?? 0;
  let fd: number | null = null;
  try {
    fd = fs.openSync(resolved, fs.constants.O_RDONLY | noFollow);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size === 0 || stat.size > AVATAR_MAX_BYTES) {
      return null;
    }
    return fs.readFileSync(fd);
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error
      }
    }
  }
}
