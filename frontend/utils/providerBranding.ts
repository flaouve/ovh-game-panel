export interface DisplayProviderInput {
  provider?: string | null;
  catalogId?: string | null;
  dockerImage?: string | null;
  metadataJson?: string | null;
}

const PAL_FAMILIES = new Set(['scp-sl']);
const PAL_CATALOG_IDS = new Set(['scp-sl', 'scp-sl-exiled', 'pal-minecraft']);

function extractMetadataFamily(metadataJson?: string | null): string | null {
  if (!metadataJson) return null;
  try {
    const parsed = JSON.parse(metadataJson) as { family?: unknown };
    return typeof parsed?.family === 'string' ? parsed.family.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

export type DisplayProvider = 'ovhcloud' | 'linuxgsm' | 'pal' | 'external';

export function resolveDisplayProvider(input: DisplayProviderInput): DisplayProvider | undefined {
  const provider = input.provider?.trim().toLowerCase() || undefined;
  if (provider === 'pal') return 'pal';
  if (provider === 'linuxgsm' || provider === 'external') return provider;

  const catalogId = input.catalogId?.trim().toLowerCase() || '';
  if (PAL_CATALOG_IDS.has(catalogId)) return 'pal';

  const dockerImage = input.dockerImage?.trim().toLowerCase() || '';
  if (dockerImage.includes('pal-game-images')) return 'pal';

  const family = extractMetadataFamily(input.metadataJson);
  if (family && PAL_FAMILIES.has(family)) return 'pal';

  return provider === 'ovhcloud' ? 'ovhcloud' : undefined;
}
