import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { OVHCLOUD_IMAGE_VERSION, OVHCLOUD_IMAGES } from '../ovhcloudCatalog.ts';

describe('OVHcloud catalog image references (BUG-03)', () => {
  it('pins upstream OVHcloud image version independently of fork app version', () => {
    assert.equal(OVHCLOUD_IMAGE_VERSION, '1.6.0');
  });

  it('uses FQDN docker.io/ovhcom registry and pinned version for all upstream OVHcloud images', () => {
    const upstreamImages = OVHCLOUD_IMAGES.filter(
      (img) => !img.dockerImage.startsWith('ghcr.io/flaouve/pal-game-images-'),
    );
    assert.ok(upstreamImages.length > 0);
    for (const img of upstreamImages) {
      assert.match(
        img.dockerImage,
        new RegExp(`^docker\\.io/ovhcom/gamepanel-[a-z0-9-]+:${OVHCLOUD_IMAGE_VERSION}$`),
        `Unexpected dockerImage for ${img.imageId}: ${img.dockerImage}`,
      );
    }
  });
});
