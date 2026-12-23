import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { sandboxes } from '../sandboxes.ts';
import { buildVisitFeature } from './build-visit-feature.ts';
import { createFakeProxies } from './create-fake-proxies.ts';
import { createFakeRuntime } from './create-fake-runtime.ts';

test('it opens a kind with public network for the action of its visit', async () => {
  const lane = sandboxes.disposable({
    name: 'lane',
    image: 'lane:1',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 2048 },
    network: 'public',
  });

  const testHost = await startTestHost({
    features: [buildVisitFeature({ lane })],
    services: [
      sandboxes.create({
        runtime: createFakeRuntime().runtime,
        guestProxies: createFakeProxies().guestProxies,
        scan: () => null,
        onFailure: () => {},
      }),
    ],
  });

  const visited = await testHost.capability().act('kinds.visit', {});

  const actionID = visited.kind === 'done' ? visited.actionID : null;
  const box = actionID === null ? null : await lane.open({ action: actionID });

  expect(box?.isNew).toBe(true);
});
