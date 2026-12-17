import { expect, test } from 'bun:test';
import { INVALID_SETTING } from './constants.ts';
import { nixieEnvSchema } from './nixie-env-schema.ts';
import { parseNixieEnv } from './parse-nixie-env.ts';

test('it reads each setting it knows, typed, and leaves every other variable out', () => {
  const parsed = parseNixieEnv({
    NIXIE_DATA_PATH: '/data/nixie.db',
    NIXIE_ROOT_KEY_PATH: '/keys/root.key',
    NIXIE_OWNER_ZONE: 'Australia/Sydney',
    NIXIE_WAKE_AFTER: '15m',
    NIXIE_PORT: '8080',
    NIXIE_MODEL_CONTEXT_WINDOW: '200000',
    PATH: '/usr/bin',
    NIXIE_IMAGE: 'nixie@sha256:abc',
  });

  expect(Object.entries(parsed)).toStrictEqual([
    ['NIXIE_DATA_PATH', '/data/nixie.db'],
    ['NIXIE_ROOT_KEY_PATH', '/keys/root.key'],
    ['NIXIE_OWNER_ZONE', 'Australia/Sydney'],
    ['NIXIE_WAKE_AFTER', 900_000],
    ['NIXIE_PORT', 8080],
    ['NIXIE_MODEL_CONTEXT_WINDOW', 200_000],
  ]);
});

test('it never passes a variable it does not know through to the settings', () => {
  const parsed = parseNixieEnv({ PATH: '/usr/bin', NIXIE_IMAGE: 'nixie@sha256:abc' });

  expect(Object.entries(parsed)).toStrictEqual([]);
});

test.each([
  ['NIXIE_OWNER_ZONE', 'Garden/Shed'],
  ['NIXIE_WAKE_AFTER', 'soon'],
  ['NIXIE_PORT', 'eighty'],
  ['NIXIE_MODEL_CONTEXT_WINDOW', '0'],
] as const)(
  'it marks %s set to %p as invalid and still reads the other settings',
  (name, value) => {
    const parsed = parseNixieEnv({ NIXIE_DATA_PATH: '/data/nixie.db', [name]: value });

    expect({ marked: parsed[name], dataPath: parsed.NIXIE_DATA_PATH }).toStrictEqual({
      marked: INVALID_SETTING,
      dataPath: '/data/nixie.db',
    });
  },
);

test.each(['', undefined])('it reads %p as unset', (value) => {
  const parsed = parseNixieEnv({ NIXIE_DATA_PATH: value, NIXIE_PORT: value });

  expect([parsed.NIXIE_DATA_PATH, parsed.NIXIE_PORT]).toStrictEqual([undefined, undefined]);
});

test('#nixieEnvSchema refuses a name it does not declare', () => {
  const parsed = nixieEnvSchema.safeParse({ NIXIE_RULES_DIR: '/rules' });

  expect(parsed.success).toBeFalse();
});
