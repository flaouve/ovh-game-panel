/**
 * Build Soft Wipe target paths for a Project Zomboid server name.
 *
 * Project Zomboid replaces whitespace with underscores in the Saves/Multiplayer
 * directory name (e.g. PZ_SERVERNAME="Pal Labs" -> /zomboid/Saves/Multiplayer/Pal_Labs).
 * When whitespace is present, also include the raw name as a secondary cleanup target.
 */
export function buildProjectZomboidSoftWipeTargets(serverName: string): string[] {
    const saveDirName = serverName.replace(/\s+/g, '_');
    const targets = [`/zomboid/Saves/Multiplayer/${saveDirName}`];
    if (saveDirName !== serverName) {
        targets.push(`/zomboid/Saves/Multiplayer/${serverName}`);
    }
    return targets;
}
