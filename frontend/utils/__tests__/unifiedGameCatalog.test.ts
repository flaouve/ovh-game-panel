import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  OVH_UNIFIED,
  filterLgsmForUnified,
  getLgsmAlternatives,
  type OvhUnifiedEntry,
} from '../unifiedGameCatalog.ts';
import type { LinuxGsmGame } from '../linuxGsmCatalog.ts';

function makeLgsm(shortname: string, gamename: string): LinuxGsmGame {
  return {
    shortname,
    gameservername: `${shortname}server`,
    gamename,
    os: 'linux',
    dockerImage: `ghcr.io/gameservermanagers/gameserver:${shortname}`,
  };
}

function getEntry(id: string): OvhUnifiedEntry {
  const entry = OVH_UNIFIED.find((g) => g.id === id);
  assert.ok(entry, `Expected OVH_UNIFIED to contain "${id}"`);
  return entry;
}

describe('OVH_UNIFIED linuxGsmShortnames', () => {
  it('maps overlapping games to their LinuxGSM shortnames', () => {
    assert.deepEqual(getEntry('minecraft').linuxGsmShortnames, ['mc', 'mcb', 'pmc']);
    assert.deepEqual(getEntry('counter-strike-2').linuxGsmShortnames, ['cs2']);
    assert.deepEqual(getEntry('garrys-mod').linuxGsmShortnames, ['gmod']);
    assert.deepEqual(getEntry('palworld').linuxGsmShortnames, ['pw']);
    assert.deepEqual(getEntry('project-zomboid').linuxGsmShortnames, ['pz']);
    assert.deepEqual(getEntry('rust').linuxGsmShortnames, ['rust']);
    assert.deepEqual(getEntry('scp-sl').linuxGsmShortnames, ['scpsl']);
    assert.equal(getEntry('scp-sl').providerSource, 'pal');
    assert.equal(getEntry('scp-sl').hasVersionSelection, true);
    assert.deepEqual(
      getEntry('scp-sl').images.map((i) => i.imageId),
      ['scp-sl', 'scp-sl-exiled']
    );
    assert.deepEqual(getEntry('valheim').linuxGsmShortnames, ['vh']);
    assert.deepEqual(getEntry('hytale').linuxGsmShortnames, []);
  });
});

describe('filterLgsmForUnified', () => {
  it('suppresses LinuxGSM games mapped to OVH entries and keeps others', () => {
    const games = [
      makeLgsm('mc', 'Minecraft'),
      makeLgsm('mcb', 'Minecraft Bedrock'),
      makeLgsm('pmc', 'PaperMC'),
      makeLgsm('cs2', 'Counter-Strike 2'),
      makeLgsm('gmod', "Garry's Mod"),
      makeLgsm('pw', 'Palworld'),
      makeLgsm('pz', 'Project Zomboid'),
      makeLgsm('rust', 'Rust'),
      makeLgsm('scpsl', 'SCP: Secret Laboratory'),
      makeLgsm('vh', 'Valheim'),
      makeLgsm('tf2', 'Team Fortress 2'),
      makeLgsm('ark', 'ARK: Survival Evolved'),
    ];

    const filtered = filterLgsmForUnified(games);
    assert.deepEqual(
      filtered.map((g) => g.shortname),
      ['tf2', 'ark'],
    );
  });
});

describe('getLgsmAlternatives', () => {
  it('returns matching LinuxGSM variants in configured order', () => {
    const games = [
      makeLgsm('pmc', 'PaperMC'),
      makeLgsm('tf2', 'Team Fortress 2'),
      makeLgsm('mc', 'Minecraft'),
      makeLgsm('mcb', 'Minecraft Bedrock'),
    ];

    const alternatives = getLgsmAlternatives(getEntry('minecraft'), games);
    assert.deepEqual(
      alternatives.map((g) => g.shortname),
      ['mc', 'mcb', 'pmc'],
    );
  });

  it('returns only loaded LinuxGSM alternatives when some are missing', () => {
    const games = [makeLgsm('mc', 'Minecraft')];
    const alternatives = getLgsmAlternatives(getEntry('minecraft'), games);
    assert.deepEqual(
      alternatives.map((g) => g.shortname),
      ['mc'],
    );
  });

  it('returns empty array when game has no LinuxGSM equivalent or catalog is empty', () => {
    assert.deepEqual(getLgsmAlternatives(getEntry('hytale'), [makeLgsm('mc', 'Minecraft')]), []);
    assert.deepEqual(getLgsmAlternatives(getEntry('rust'), []), []);
  });
});
