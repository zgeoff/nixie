import { expect, test } from 'bun:test';
import { formatProbeResult } from './format-probe-result.ts';

test.each([
  ['landed', 'it had gone through'],
  ['missing', 'it had not gone through'],
  ['working', 'the service was still working on it'],
  ['unknown', 'nixie could not tell'],
] as const)('it says that a check which found %s found that %s', (found, text) => {
  expect(formatProbeResult(found)).toBe(text);
});
