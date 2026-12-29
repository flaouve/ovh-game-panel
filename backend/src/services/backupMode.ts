import { getLinuxGsmMetadata } from '../providers/serverMetadata.js';
import type { GameServerRow } from '../types/gameServer.js';

export type BackupMode = 'native' | 'full-image';

export type BackupCapabilities = {
    supportsNativeBackup: boolean;
    supportsFullSnapshot: boolean;
};

export type OvhcloudBackupCapabilityResolver = (server: GameServerRow) => {
    hasBackupList: boolean;
    hasBackupCreate: boolean;
};

export function resolveBackupCapabilities(
    server: GameServerRow,
    resolveOvhcloud: OvhcloudBackupCapabilityResolver
): BackupCapabilities {
    let supportsNativeBackup = false;

    if (server.provider === 'linuxgsm') {
        try {
            getLinuxGsmMetadata(server);
            supportsNativeBackup = true;
        } catch {
            supportsNativeBackup = false;
        }
    } else if (server.provider === 'ovhcloud') {
        try {
            supportsNativeBackup = resolveOvhcloud(server).hasBackupCreate;
        } catch {
            supportsNativeBackup = false;
        }
    }

    return {
        supportsNativeBackup,
        supportsFullSnapshot: Boolean(server.docker_container_id),
    };
}

export function resolveBackupMode(
    server: GameServerRow,
    rawMode: unknown,
    resolveOvhcloud: OvhcloudBackupCapabilityResolver
): BackupMode {
    const capabilities = resolveBackupCapabilities(server, resolveOvhcloud);

    if (rawMode === undefined || rawMode === null || rawMode === '') {
        if (capabilities.supportsNativeBackup) return 'native';
        if (capabilities.supportsFullSnapshot) return 'full-image';
        throw Object.assign(new Error('Backups are not supported for this server'), { statusCode: 501 });
    }

    if (rawMode !== 'native' && rawMode !== 'full-image') {
        throw Object.assign(new Error('Invalid backup mode. Expected "native" or "full-image"'), { statusCode: 400 });
    }

    if (rawMode === 'native' && !capabilities.supportsNativeBackup) {
        throw Object.assign(new Error('Native backups are not supported for this server'), { statusCode: 501 });
    }

    if (rawMode === 'full-image' && !capabilities.supportsFullSnapshot) {
        throw Object.assign(new Error('Full snapshot backups require a container'), { statusCode: 409 });
    }

    return rawMode;
}
