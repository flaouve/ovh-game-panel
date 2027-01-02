import type { GameServerRow } from '../../../../types/gameServer.js';
import { resolveServerName } from './settings.js';
import { buildProjectZomboidSoftWipeTargets } from './wipeTargets.js';

export { buildProjectZomboidSoftWipeTargets };

export function resolveProjectZomboidSoftWipeTargets(server: GameServerRow): string[] {
    return buildProjectZomboidSoftWipeTargets(resolveServerName(server));
}
