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
  });

  const shelf = buildShelfFeature(vault);

  expect({
    name: shelf.feature.name,
    operations: Object.keys(shelf.feature.operations),
  }).toStrictEqual({ name: 'shelf', operations: ['shelf.lock'] });
});
