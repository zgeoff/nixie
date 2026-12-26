import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import { createVault } from '@heynixie/vault';
import { systemClock } from '@zgeoff/std';
import { buildShelfFeature } from './build-shelf-feature.ts';

test('it offers one operation, which locks a password', () => {
  const ports = createKernelPorts();

  const vault = createVault({
    clock: systemClock,
    isPasskeyLive: () => Promise.resolve(false),
    hasPasskeyEnded: () => Promise.resolve(false),
    readAskedAction: ports.readAskedAction,
    readActionWork: ports.readActionWork,
    browser: {
      viewType: 'computer.view',
      readView: () => Promise.resolve(null),
      fillPage: () => Promise.reject(new Error('no page is open')),
      readLanding: () => Promise.reject(new Error('no page is open')),
      readPageCopy: () => Promise.reject(new Error('no page is open')),
      clearSite: () => Promise.resolve(),
    },
    isWider: () => Promise.resolve(false),
    readGetsMail: () => Promise.resolve(false),
    takesCards: true,
    ownerName: 'marlow',
    pendingNoticeAfterMs: 60_000,
    failedPagesKept: 1,
  });

  const shelf = buildShelfFeature(vault);

  expect({
    name: shelf.feature.name,
    operations: Object.keys(shelf.feature.operations),
  }).toStrictEqual({ name: 'shelf', operations: ['shelf.lock'] });
});
