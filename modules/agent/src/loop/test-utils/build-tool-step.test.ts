import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildToolStep } from './build-tool-step.ts';

test('it acts through the capability, and finds no earlier action', async () => {
  const testHost = await startTestHost({ features: [] });

  const step = buildToolStep({
    threadID: 'thread-1',
    capability: testHost.capability(['kernel.status']),
  });

  const acted = await step.act('key-1', 'garden.dig', {});
  const found = await step.findAction('key-1', 'garden.dig');

  expect({ acted, found }).toStrictEqual({
    acted: { kind: 'unreachable', operation: 'garden.dig' },
    found: null,
  });
});
