import { expect, test } from 'bun:test';
import { buildSandboxManifest } from './build-sandbox-manifest.ts';

test('it prints each key with its ref in key order', () => {
  expect(
    buildSandboxManifest({
      code: 'registry.test/nixie-code@sha256:cc33',
      computer: 'registry.test/nixie-computer@sha256:ab99',
      loop: 'registry.test/nixie-loop@sha256:fe77',
      render: 'registry.test/nixie-render@sha256:ba88',
      fetch: 'registry.test/nixie-fetch@sha256:bb22',
    }),
  ).toBe(
    '{"fetch":"registry.test/nixie-fetch@sha256:bb22","code":"registry.test/nixie-code@sha256:cc33","computer":"registry.test/nixie-computer@sha256:ab99","render":"registry.test/nixie-render@sha256:ba88","loop":"registry.test/nixie-loop@sha256:fe77"}',
  );
});

test('it refuses a key with no ref, naming the key', () => {
  expect(() => buildSandboxManifest({ loop: 'registry.test/nixie-loop@sha256:aa11' })).toThrow(
    'fetch',
  );
});

test('it refuses a ref with no key, naming the key', () => {
  expect(() =>
    buildSandboxManifest({
      fetch: 'registry.test/nixie-fetch@sha256:bb22',
      code: 'registry.test/nixie-code@sha256:cc33',
      computer: 'registry.test/nixie-computer@sha256:ab99',
      render: 'registry.test/nixie-render@sha256:ba88',
      loop: 'registry.test/nixie-loop@sha256:fe77',
      extra: 'registry.test/nixie-extra@sha256:ee55',
    }),
  ).toThrow('extra');
});
