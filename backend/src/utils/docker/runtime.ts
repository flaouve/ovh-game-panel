import fs from 'node:fs';
import {
    getConfig,
    type ContainerRuntimeMode,
    type SelinuxMode,
    type SelinuxRelabelMode,
} from '../../config.js';

export type ContainerRuntime = 'docker' | 'podman';

export type RuntimeMetadataInput = {
    socketPath?: string;
    versionInfo?: {
        Platform?: { Name?: string };
        Components?: Array<{ Name?: string }>;
    };
    daemonInfo?: {
        OperatingSystem?: string;
        ServerVersion?: string;
    };
};

export type RuntimeProbe = {
    getVersion?: () => Promise<any>;
    getInfo?: () => Promise<any>;
    readEnforce?: () => string | null;
};

let cachedRuntime: ContainerRuntime = 'docker';
let cachedSelinuxEnabled = false;

export function parseContainerRuntimeMode(raw?: string): ContainerRuntimeMode {
    const normalized = raw?.trim().toLowerCase();
    if (normalized === 'docker' || normalized === 'podman') {
        return normalized;
    }
    return 'auto';
}

export function parseSelinuxMode(raw?: string): SelinuxMode {
    const normalized = raw?.trim().toLowerCase();
    if (normalized === 'enabled' || normalized === 'disabled') {
        return normalized;
    }
    return 'auto';
}

export function parseSelinuxRelabelMode(raw?: string): SelinuxRelabelMode {
    const trimmed = raw?.trim();
    if (!trimmed) return 'shared';
    if (trimmed === 'Z' || trimmed.toLowerCase() === 'private') {
        return 'private';
    }
    return 'shared';
}

function containsPodman(value?: string): boolean {
    return typeof value === 'string' && /podman/i.test(value);
}

export function detectRuntimeFromMetadata(input: RuntimeMetadataInput): ContainerRuntime {
    if (containsPodman(input.socketPath)) {
        return 'podman';
    }
    if (containsPodman(input.versionInfo?.Platform?.Name)) {
        return 'podman';
    }
    if (input.versionInfo?.Components?.some((component) => containsPodman(component?.Name))) {
        return 'podman';
    }
    if (
        containsPodman(input.daemonInfo?.OperatingSystem) ||
        containsPodman(input.daemonInfo?.ServerVersion)
    ) {
        return 'podman';
    }
    return 'docker';
}

export function detectSelinuxFromInfo(securityOptions?: string[]): boolean {
    if (!Array.isArray(securityOptions)) return false;
    return securityOptions.some((option) => typeof option === 'string' && /(?:^|,)name=selinux(?:,|$)/i.test(option));
}

export function resolveSelinuxEnabled(input: {
    mode: SelinuxMode;
    enforceFileValue?: string | null;
    securityOptions?: string[];
}): boolean {
    if (input.mode === 'enabled') return true;
    if (input.mode === 'disabled') return false;
    if (input.enforceFileValue?.trim() === '1') return true;
    return detectSelinuxFromInfo(input.securityOptions);
}

export function normalizeImageReference(image: string, runtime: ContainerRuntime): string {
    if (runtime !== 'podman') return image;
    const trimmed = image.trim();
    if (!trimmed) return image;

    const firstSlash = trimmed.indexOf('/');
    if (firstSlash === -1) {
        return `docker.io/library/${trimmed}`;
    }

    const firstSegment = trimmed.slice(0, firstSlash);
    const hasRegistryHost =
        firstSegment.includes('.') ||
        firstSegment.includes(':') ||
        firstSegment === 'localhost';

    if (hasRegistryHost) {
        return trimmed;
    }

    return `docker.io/${trimmed}`;
}

export function getCachedRuntime(): ContainerRuntime {
    return cachedRuntime;
}

export function getCachedSelinuxEnabled(): boolean {
    return cachedSelinuxEnabled;
}

function readHostSelinuxEnforce(): string | null {
    try {
        return fs.readFileSync('/sys/fs/selinux/enforce', 'utf8');
    } catch {
        return null;
    }
}

async function getDefaultDockerClient() {
    try {
        const { docker } = await import('./client.js');
        return docker;
    } catch {
        return null;
    }
}

export async function initRuntimeDetection(
    probe?: RuntimeProbe
): Promise<{ runtime: ContainerRuntime; selinuxEnabled: boolean }> {
    let runtimeMode: ContainerRuntimeMode;
    let selinuxMode: SelinuxMode;
    let socketPath: string | undefined;

    try {
        const cfg = getConfig();
        runtimeMode = cfg.containerRuntime;
        selinuxMode = cfg.selinuxMode;
        socketPath = cfg.dockerSocket;
    } catch {
        runtimeMode = parseContainerRuntimeMode(process.env.CONTAINER_RUNTIME);
        selinuxMode = parseSelinuxMode(process.env.SELINUX_MODE);
        socketPath = process.env.DOCKER_SOCKET?.trim() || undefined;
    }

    let dockerClientPromise: ReturnType<typeof getDefaultDockerClient> | null = null;
    const getClient = () => {
        if (!dockerClientPromise) {
            dockerClientPromise = getDefaultDockerClient();
        }
        return dockerClientPromise;
    };

    let versionInfo: RuntimeMetadataInput['versionInfo'];
    let daemonInfo: (RuntimeMetadataInput['daemonInfo'] & { SecurityOptions?: string[] }) | undefined;
    let infoFetched = false;

    const fetchInfoOnce = async () => {
        if (infoFetched) return daemonInfo;
        infoFetched = true;
        try {
            if (probe?.getInfo) {
                daemonInfo = await probe.getInfo();
            } else {
                const client = await getClient();
                daemonInfo = client ? await client.info() : undefined;
            }
        } catch {
            daemonInfo = undefined;
        }
        return daemonInfo;
    };

    let runtime: ContainerRuntime;
    if (runtimeMode === 'docker' || runtimeMode === 'podman') {
        runtime = runtimeMode;
    } else {
        try {
            if (probe?.getVersion) {
                versionInfo = await probe.getVersion();
            } else {
                const client = await getClient();
                versionInfo = client ? await client.version() : undefined;
            }
        } catch {
            versionInfo = undefined;
        }

        const initialRuntime = detectRuntimeFromMetadata({ socketPath, versionInfo });
        if (initialRuntime === 'podman') {
            runtime = 'podman';
        } else {
            await fetchInfoOnce();
            runtime = detectRuntimeFromMetadata({ socketPath, versionInfo, daemonInfo });
        }
    }

    let enforceFileValue: string | null = null;
    if (selinuxMode === 'auto') {
        try {
            enforceFileValue = (probe?.readEnforce ?? readHostSelinuxEnforce)();
        } catch {
            enforceFileValue = null;
        }

        if (enforceFileValue?.trim() !== '1') {
            await fetchInfoOnce();
        }
    }

    const selinuxEnabled = resolveSelinuxEnabled({
        mode: selinuxMode,
        enforceFileValue,
        securityOptions: daemonInfo?.SecurityOptions,
    });

    cachedRuntime = runtime;
    cachedSelinuxEnabled = selinuxEnabled;

    return { runtime, selinuxEnabled };
}
