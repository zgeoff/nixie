import { expect, test } from 'bun:test';
import { buildFLACBytes } from './build-flac-bytes.ts';

test('it builds the fLaC tag and a stream info block of 34 bytes', () => {
  const bytes = buildFLACBytes({ sampleRate: 44_100, samples: 441_000 });

  expect([String.fromCodePoint(...bytes.subarray(0, 4)), bytes[7]]).toStrictEqual(['fLaC', 34]);
});
