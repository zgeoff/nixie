import { expect, test } from 'bun:test';
import { buildMockCallsRead } from './build-mock-calls-read.ts';

test('it answers a key and no call, with the settings that the test gives over its own', () => {
  const read = buildMockCallsRead({ settings: { voice: 'finch' } });

  expect({
    isConnected: read.isConnected,
    call: read.call,
    voice: read.settings.voice,
    ringSeconds: read.settings.ringSeconds,
  }).toStrictEqual({ isConnected: true, call: null, voice: 'finch', ringSeconds: 45 });
});
