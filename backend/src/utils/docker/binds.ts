import type { SelinuxRelabelMode } from '../../config.js';
import type { ServerMountPath } from '../storage.js';

export type BindOptions = {
    selinuxEnabled?: boolean;
    selinuxRelabel?: SelinuxRelabelMode;
};

/**
 * Append a SELinux relabel option (`:z` or `:Z`) to a Docker/Podman bind mount string,
 * merging with existing mount options (e.g. `:ro` -> `:ro,z`) without duplicating an
 * explicit `z` or `Z` label.
 */
export function appendSelinuxLabel(bind: string, relabel: SelinuxRelabelMode): string {
    const label = relabel === 'private' ? 'Z' : 'z';
    const parts = bind.split(':');
    const lastSegment = parts[parts.length - 1];

    // Treat the last colon-separated segment as mount options only when there are 3+
    // segments and it isn't a container path (guards against Windows drive colons like
    // C:\data:/data and Unix hostPaths containing colons like /opt/game:1:/data).
    const hasOptionsSegment =
        parts.length >= 3 &&
        !lastSegment.startsWith('/') &&
        !lastSegment.startsWith('\\');

    const containerPath = hasOptionsSegment ? parts[parts.length - 2] : lastSegment;
    const hostPath = hasOptionsSegment
        ? parts.slice(0, -2).join(':')
        : parts.slice(0, -1).join(':');

    // Never apply SELinux relabel options to socket mounts.
    if (hostPath.endsWith('.sock') || containerPath.endsWith('.sock')) {
        return bind;
    }

    if (hasOptionsSegment) {
        if (lastSegment.length === 0) {
            return `${bind}${label}`;
        }
        const optionTokens = lastSegment.split(',').map((opt) => opt.trim()).filter(Boolean);
        if (optionTokens.includes('z') || optionTokens.includes('Z')) {
            return bind;
        }
        return `${bind},${label}`;
    }

    return `${bind}:${label}`;
}

/**
 * Convert server mount specs into Docker/Podman `HostConfig.Binds` strings,
 * optionally applying SELinux relabeling suffixes.
 */
export function buildBinds(mounts: ServerMountPath[], options?: BindOptions): string[] {
    const selinuxEnabled = options?.selinuxEnabled ?? false;
    const selinuxRelabel = options?.selinuxRelabel ?? 'shared';

    return mounts.map((mount) => {
        if (mount.type === 'volume' && mount.volumeName) {
            return mount.readOnly
                ? `${mount.volumeName}:${mount.containerPath}:ro`
                : `${mount.volumeName}:${mount.containerPath}`;
        }

        const base = mount.readOnly
            ? `${mount.hostPath}:${mount.containerPath}:ro`
            : `${mount.hostPath}:${mount.containerPath}`;
        return selinuxEnabled ? appendSelinuxLabel(base, selinuxRelabel) : base;
    });
}

/**
 * Return `HostConfig.SecurityOpt` entries needed when mounting a container runtime
 * socket under SELinux, or `undefined` when SELinux is inactive.
 */
export function buildSocketSecurityOpts(selinuxEnabled: boolean): string[] | undefined {
    return selinuxEnabled ? ['label=disable'] : undefined;
}
