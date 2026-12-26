import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestPump } from './build-test-pump.ts';
import type { PumpOutside } from './build-test-pump.ts';

test('it waters a bed through a send after it answers sending', async () => {
  const outside: PumpOutside = {
    water: (bed) => Promise.resolve(`watered ${bed}`),
    prepare: () => Promise.resolve(),
    sentence: 'Tend',
    expiresAtMs: null,
    watered: [],
    sown: [],
    rounds: [],
  };

  const testHost = await startTestHost({ features: [buildTestPump(outside)], workers: 'running' });
  const result = await testHost.capability(['pump.water']).act('pump.water', { bed: 'peas' });

  await waitFor(() => {
    expect(outside.watered).toStrictEqual(['peas']);
  });

  expect(result).toMatchObject({ kind: 'sending' });
});
