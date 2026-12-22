import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildShedFeature } from './build-shed-feature.ts';

test('it says what the shed holds when you open it', async () => {
  const testHost = await startTestHost({ features: [buildShedFeature()] });
  const opened = await testHost.capability().act('shed.open', {});

  expect(opened).toMatchObject({ kind: 'done', value: { holds: 'a rake' } });
});
