import { OVHCLOUD_IMAGES, type OvhcloudImage } from './ovhcloudCatalog.ts';
import type { LinuxGsmGame } from './linuxGsmCatalog';

export interface OvhUnifiedEntry {
  id: string;
  displayName: string;
  hasVersionSelection: boolean;
  providerSource?: 'ovhcloud' | 'pal';
  images: OvhcloudImage[];
  linuxGsmShortnames: string[];
}

export const OVH_UNIFIED: OvhUnifiedEntry[] = [
  {
    id: 'minecraft',
    displayName: 'Minecraft',
    hasVersionSelection: true,
    images: OVHCLOUD_IMAGES.filter(img => img.family === 'minecraft'),
    linuxGsmShortnames: ['mc', 'mcb', 'pmc'],
  },
  {
    id: 'counter-strike-2',
    displayName: 'Counter-Strike 2',
    hasVersionSelection: false,
    images: OVHCLOUD_IMAGES.filter(img => img.family === 'counter-strike'),
    linuxGsmShortnames: ['cs2'],
  },
  {
    id: 'hytale',
    displayName: 'Hytale',
    hasVersionSelection: false,
    images: OVHCLOUD_IMAGES.filter(img => img.family === 'hytale'),
    linuxGsmShortnames: [],
  },
  {
    id: 'palworld',
    displayName: 'Palworld',
    hasVersionSelection: false,
    images: OVHCLOUD_IMAGES.filter(img => img.family === 'palworld'),
    linuxGsmShortnames: ['pw'],
  },
  {
    id: 'project-zomboid',
    displayName: 'Project Zomboid',
    hasVersionSelection: false,
    images: OVHCLOUD_IMAGES.filter(img => img.family === 'project-zomboid'),
    linuxGsmShortnames: ['pz'],
  },
  {
    id: 'rust',
    displayName: 'Rust',
    hasVersionSelection: false,
    images: OVHCLOUD_IMAGES.filter(img => img.family === 'rust'),
    linuxGsmShortnames: ['rust'],
  },
  {
    id: 'valheim',
    displayName: 'Valheim',
    hasVersionSelection: false,
    images: OVHCLOUD_IMAGES.filter(img => img.family === 'valheim'),
    linuxGsmShortnames: ['vh'],
  },
  {
    id: 'garrys-mod',
    displayName: "Garry's Mod",
    hasVersionSelection: false,
    images: OVHCLOUD_IMAGES.filter(img => img.family === 'garrys-mod'),
    linuxGsmShortnames: ['gmod'],
  },
  {
    id: 'scp-sl',
    displayName: 'SCP: Secret Laboratory',
    hasVersionSelection: false,
    providerSource: 'pal',
    images: OVHCLOUD_IMAGES.filter(img => img.family === 'scp-sl'),
    linuxGsmShortnames: ['scpsl'],
  },
];

const LGSM_SUPPRESS_SHORTNAMES = new Set(OVH_UNIFIED.flatMap(entry => entry.linuxGsmShortnames));

export function filterLgsmForUnified(games: LinuxGsmGame[]): LinuxGsmGame[] {
  return games.filter(g => !LGSM_SUPPRESS_SHORTNAMES.has(g.shortname));
}

export function getLgsmAlternatives(entry: OvhUnifiedEntry, games: LinuxGsmGame[]): LinuxGsmGame[] {
  if (entry.linuxGsmShortnames.length === 0 || games.length === 0) return [];
  const byShortname = new Map(games.map(g => [g.shortname, g]));
  return entry.linuxGsmShortnames
    .map(shortname => byShortname.get(shortname))
    .filter((game): game is LinuxGsmGame => game !== undefined);
}
