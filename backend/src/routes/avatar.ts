import express, { Router, type Response } from 'express';
import { authMiddleware, type AuthenticatedRequest } from '../middleware/auth.js';
import { userRepository } from '../database/index.js';
import { sendRouteError } from '../utils/routeErrors.js';
import { requireBodyObject, requirePositiveInt } from '../utils/httpValidation.js';
import {
  AVATAR_MAX_BYTES,
  buildUserAvatarUrls,
  computeGravatarHash,
  deleteAvatarFile,
  getAvatarsDir,
  getMimeForAvatarFilename,
  readAvatarFileSafe,
  validateAndClassifyAvatar,
  writeAvatarFile,
} from '../utils/avatar.js';

export const meAvatarRouter = Router();
export const userAvatarRouter = Router();

// PUT /api/auth/me/avatar — raw binary image upload (PNG, JPG, GIF, WebP; max 2 MB)
meAvatarRouter.put(
  '/',
  authMiddleware,
  express.raw({
    type: ['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp', 'application/octet-stream'],
    limit: AVATAR_MAX_BYTES + 1,
  }),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.user!.userId;
      const user = await userRepository.findById(userId);
      if (!user) return res.status(404).json({ error: 'User not found' });

      if (!Buffer.isBuffer(req.body)) {
        return res.status(415).json({
          error: 'Unsupported image format. Allowed formats: PNG, JPG, GIF, WebP',
        });
      }

      const validation = validateAndClassifyAvatar(req.body);
      if (!validation.ok) {
        return res.status(validation.status).json({ error: validation.error });
      }

      const avatarsDir = getAvatarsDir();
      const newFilename = await writeAvatarFile(avatarsDir, req.body, validation.ext);

      try {
        await userRepository.updateAvatar(userId, {
          avatar_mode: 'upload',
          avatar_filename: newFilename,
          gravatar_hash: user.gravatar_hash,
        });
      } catch (dbErr) {
        await deleteAvatarFile(avatarsDir, newFilename);
        throw dbErr;
      }

      if (user.avatar_filename && user.avatar_filename !== newFilename) {
        await deleteAvatarFile(avatarsDir, user.avatar_filename);
      }

      const updated = await userRepository.findById(userId);
      return res.json({
        success: true,
        avatar: updated ? buildUserAvatarUrls(updated) : { avatarMode: 'upload', avatarUrl: null, gravatarUrl: null },
      });
    } catch (error) {
      return sendRouteError(res, error, {
        route: 'ROUTE:AVATAR:UPLOAD',
        fallbackMessage: 'Failed to upload avatar',
      });
    }
  }
);

// PUT /api/auth/me/avatar/gravatar — set Gravatar by email (stores SHA-256 hash only)
meAvatarRouter.put(
  '/gravatar',
  authMiddleware,
  express.json({ limit: '16kb' }),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.user!.userId;
      const user = await userRepository.findById(userId);
      if (!user) return res.status(404).json({ error: 'User not found' });

      const body = requireBodyObject(req.body);
      const email = typeof body.email === 'string' ? body.email : '';
      const hash = computeGravatarHash(email);
      if (!hash) {
        return res.status(400).json({ error: 'Please provide a valid email address for Gravatar' });
      }

      await userRepository.updateAvatar(userId, {
        avatar_mode: 'gravatar',
        avatar_filename: null,
        gravatar_hash: hash,
      });

      if (user.avatar_filename) {
        await deleteAvatarFile(getAvatarsDir(), user.avatar_filename);
      }

      const updated = await userRepository.findById(userId);
      return res.json({
        success: true,
        avatar: updated ? buildUserAvatarUrls(updated) : { avatarMode: 'gravatar', avatarUrl: null, gravatarUrl: null },
      });
    } catch (error) {
      return sendRouteError(res, error, {
        route: 'ROUTE:AVATAR:GRAVATAR',
        fallbackMessage: 'Failed to update Gravatar',
      });
    }
  }
);

// DELETE /api/auth/me/avatar — reset avatar to initials
meAvatarRouter.delete(
  '/',
  authMiddleware,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.user!.userId;
      const user = await userRepository.findById(userId);
      if (!user) return res.status(404).json({ error: 'User not found' });

      await userRepository.updateAvatar(userId, {
        avatar_mode: 'none',
        avatar_filename: null,
        gravatar_hash: null,
      });

      if (user.avatar_filename) {
        await deleteAvatarFile(getAvatarsDir(), user.avatar_filename);
      }

      return res.json({
        success: true,
        avatar: { avatarMode: 'none', avatarUrl: null, gravatarUrl: null },
      });
    } catch (error) {
      return sendRouteError(res, error, {
        route: 'ROUTE:AVATAR:DELETE',
        fallbackMessage: 'Failed to remove avatar',
      });
    }
  }
);

// GET /api/users/:id/avatar — serves uploaded avatar safely with nosniff
// (authMiddleware is already applied at the app.use('/api/users', authMiddleware, ...) mount)
userAvatarRouter.get(
  '/:id/avatar',
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = requirePositiveInt(req.params.id, 'Invalid user id');
      const user = await userRepository.findById(id);
      if (!user || user.avatar_mode !== 'upload' || !user.avatar_filename) {
        return res.status(404).json({ error: 'Avatar not found' });
      }

      const mime = getMimeForAvatarFilename(user.avatar_filename);
      if (!mime) return res.status(404).json({ error: 'Avatar not found' });

      const data = readAvatarFileSafe(getAvatarsDir(), user.avatar_filename);
      if (!data) return res.status(404).json({ error: 'Avatar not found' });

      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return res.status(200).send(data);
    } catch (error) {
      return sendRouteError(res, error, {
        route: 'ROUTE:AVATAR:GET',
        fallbackMessage: 'Failed to load avatar',
      });
    }
  }
);
