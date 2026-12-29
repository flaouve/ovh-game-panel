import type { GameServerRow } from '../../../types/gameServer.js';
import { normalizeMountsPayload } from '../../../utils/mounts.js';
import { getOvhcloudMetadata } from '../../serverMetadata.js';
import type { ProviderInstallContext } from '../../installTypes.js';
import {
    buildScpSlProviderMetadata,
    getOvhcloudScpSlImage,
    normalizeScpSlEnv,
    SCP_SL_BACKUP_EXTENSIONS,
} from '../images/scpSl.js';
import { createScpSlBackup, restoreScpSlBackup } from '../images/scpSl/backups.js';
import { OVHCLOUD_DOCKER_STOP_TIMEOUT_SECONDS } from './common.js';
import type { OvhcloudImageAdapter, OvhcloudInstallResolution } from './types.js';

export const scpSlAdapter: OvhcloudImageAdapter = {
    key: 'scp-sl',
    lifecycle: {
        stopTimeoutSeconds: OVHCLOUD_DOCKER_STOP_TIMEOUT_SECONDS,
    },
    console: {
        script: '/app/send-command.sh',
        user: 'gameserver',
        workdir: '/app',
    },
    wipe: {
        hard: true,
    },
    supportsImageId(imageId: string): boolean {
        return Boolean(getOvhcloudScpSlImage(imageId));
    },
    supportsServer(server: GameServerRow): boolean {
        if (server.provider !== 'ovhcloud') return false;
        const metadata = getOvhcloudMetadata(server);
        return metadata.family === 'scp-sl' && metadata.serverType === 'scp-sl';
    },
    resolveInstall(ctx: ProviderInstallContext, imageId: string): OvhcloudInstallResolution {
        const image = getOvhcloudScpSlImage(imageId);
        if (!image) {
            throw Object.assign(new Error(`Unsupported SCP:SL imageId: ${imageId}`), { statusCode: 400 });
        }

        return {
            mounts: normalizeMountsPayload(ctx.body.mounts) ?? [],
            env: normalizeScpSlEnv(ctx.body.env),
            providerMetadata: buildScpSlProviderMetadata(image),
        };
    },
    validateEnv(_server: GameServerRow, env: string[]): string[] {
        return normalizeScpSlEnv(env);
    },
    backup: {
        extensions: SCP_SL_BACKUP_EXTENSIONS,
        location: {
            root: 'backup',
            basePath: '/',
            containerPrefix: '/backups',
        },
        create: createScpSlBackup,
        restore: restoreScpSlBackup,
    },
};
