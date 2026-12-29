import { createReadStream, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Router, type Request, type Response } from 'express';
import { sendRouteError } from '../utils/routeErrors.js';
import { contentDispositionAttachment } from '../utils/fsBrowser.js';
import { consumeDownloadToken } from '../services/downloadTokens.js';
import { resolveDownloadTarget, streamDirectoryZip, streamFileDownload } from '../services/fileTransfers.js';
import { archiveNamedVolumeDirToHost, copyNamedVolumeFileToHost } from '../services/volumeFileOps.js';

const router = Router();

// GET /api/download/:token
router.get('/:token', async (req: Request, res: Response) => {
    const claim = consumeDownloadToken(req.params.token);
    if (!claim) {
        return res.status(404).json({ error: 'Invalid or expired download token' });
    }

    try {
        const target = await resolveDownloadTarget({
            serverId: claim.serverId,
            root: claim.root,
            path: claim.path,
        });

        if (target.source === 'volume' && target.mountKey && target.image) {
            const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gp-vol-dl-'));
            let cleaned = false;
            const cleanup = () => {
                if (cleaned) return;
                cleaned = true;
                void fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
            };
            res.once('close', cleanup);

            try {
                if (target.type === 'file') {
                    const destFileName = 'file.bin';
                    await copyNamedVolumeFileToHost({
                        serverId: claim.serverId,
                        image: target.image,
                        mountKey: target.mountKey,
                        apiPath: target.path,
                        destHostDir: tempDir,
                        destFileName,
                    });
                    const filePath = path.join(tempDir, destFileName);
                    const stat = await fs.stat(filePath);
                    res.setHeader('Content-Disposition', contentDispositionAttachment(target.filename));
                    res.setHeader('X-Content-Type-Options', 'nosniff');
                    res.setHeader('Content-Type', target.contentType ?? 'application/octet-stream');
                    res.setHeader('Content-Length', String(stat.size));
                    await pipeline(createReadStream(filePath), res);
                    return;
                }

                const destFileName = 'archive';
                await archiveNamedVolumeDirToHost({
                    serverId: claim.serverId,
                    image: target.image,
                    mountKey: target.mountKey,
                    apiPath: target.path,
                    destHostDir: tempDir,
                    destFileName,
                });
                const archivePath = path.join(tempDir, `${destFileName}.tar.gz`);
                const stat = await fs.stat(archivePath);
                res.setHeader('Content-Disposition', contentDispositionAttachment(target.filename));
                res.setHeader('X-Content-Type-Options', 'nosniff');
                res.setHeader('Content-Type', 'application/gzip');
                res.setHeader('Content-Length', String(stat.size));
                await pipeline(createReadStream(archivePath), res);
                return;
            } finally {
                cleanup();
            }
        }

        res.setHeader('Content-Disposition', contentDispositionAttachment(target.filename));
        res.setHeader('X-Content-Type-Options', 'nosniff');

        if (target.type === 'file') {
            res.setHeader('Content-Type', target.contentType ?? 'application/octet-stream');
            res.setHeader('Content-Length', String(target.size));
            await streamFileDownload({ target, output: res });
            return;
        }

        res.setHeader('Content-Type', 'application/zip');
        await streamDirectoryZip({ target, output: res });
    } catch (error) {
        if (res.headersSent) return res.end();
        return sendRouteError(res, error, {
            route: 'ROUTE:DOWNLOAD:TOKEN',
            fallbackMessage: 'Failed to download',
            logContext: { serverId: claim.serverId },
        });
    }
});

export default router;
