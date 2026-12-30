const GAMEPANEL_IMAGE_REGISTRY = 'docker.io/ovhcom';
export const GAMEPANEL_UPDATER_IMAGE_VERSION = '1.6.0';

export function gamePanelImageTag(): string {
    return GAMEPANEL_UPDATER_IMAGE_VERSION;
}

export function gamePanelImage(name: string): string {
    return `${GAMEPANEL_IMAGE_REGISTRY}/${name}:${gamePanelImageTag()}`;
}
