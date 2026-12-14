import { expect, test } from 'bun:test';
import { getHarnessImage } from './get-harness-image';

test('it gives the image under the key the harness record names', () => {
  expect(getHarnessImage({ loop: 'nixie-loop-0123456789ab', fetch: 'nixie-fetch' }, 'loop')).toBe(
    'nixie-loop-0123456789ab',
  );
});

test('it throws for a key the sandbox manifest lacks', () => {
  expect(() => getHarnessImage({ fetch: 'nixie-fetch' }, 'loop')).toThrow(
    'the sandbox manifest holds no loop image',
  );
});
