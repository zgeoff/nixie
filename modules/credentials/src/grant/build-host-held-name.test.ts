import { expect, test } from 'bun:test';
import type { GrantRequest } from '../types';
import { buildHostHeldName } from './build-host-held-name';
import { buildLegacyHostHeldName } from './build-legacy-host-held-name';

function setupTest() {
  const request: GrantRequest = {
    profileID: 'opus',
    credential: 'deployment:anthropic',
    heldBy: 'credential',
    header: 'bearer',
    host: 'api.anthropic.com',
  };

  return { request };
}

test('#buildHostHeldName names a secret by its credential, header and host', () => {
  const ctx = setupTest();

  expect(buildHostHeldName(ctx.request)).toBe('nixie-model-dff366a9c212bbaa9b0');
});

test('#buildLegacyHostHeldName names a secret by its profile, header and host', () => {
  const ctx = setupTest();

  expect(buildLegacyHostHeldName(ctx.request)).toBe('nixie-model-528d8dae09a6d4f1e0e');
});

test('#buildHostHeldName gives two profiles with one credential, header and host one name', () => {
  const ctx = setupTest();

  expect(buildHostHeldName({ ...ctx.request, profileID: 'sonnet' })).toBe(
    buildHostHeldName(ctx.request),
  );
});

test.each([
  ['credential', { credential: 'deployment:other' }],
  ['header', { header: 'x-api-key' }],
  ['host', { host: 'api.example.com' }],
] as const)('#buildHostHeldName gives another name for another %s', (_field, change) => {
  const ctx = setupTest();

  expect(buildHostHeldName({ ...ctx.request, ...change })).not.toBe(buildHostHeldName(ctx.request));
});

test('#buildHostHeldName keeps the profile name for a secret that one profile owns', () => {
  const ctx = setupTest();

  expect(buildHostHeldName({ ...ctx.request, heldBy: 'profile' })).toBe(
    buildLegacyHostHeldName(ctx.request),
  );
});
