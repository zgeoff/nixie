import { expect, expectTypeOf, test } from 'bun:test';
import type { z } from 'zod';
import type { SecretsEntryName } from './secrets-entry-names';
import type { SameNames } from './secrets-entry-names-match';
import { secretsEntryNamesMatch } from './secrets-entry-names-match';
import type { secretsSchema } from './secrets-schema';

type SecretsKey = keyof z.infer<typeof secretsSchema>;

test('it holds that the config entry names are the keys of the secrets file', () => {
  expect(secretsEntryNamesMatch).toBe(true);
});

test('it resolves to never when the config accepts a name that the secrets file lacks', () => {
  expectTypeOf<SameNames<SecretsEntryName | 'extra_entry', SecretsKey>>().toBeNever();
});

test('it resolves to never when the secrets file holds a name that the config lacks', () => {
  expectTypeOf<SameNames<Exclude<SecretsEntryName, 'settings'>, SecretsKey>>().toBeNever();
});
