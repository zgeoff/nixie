import { expect, test } from 'bun:test';
import type { SecretsFile } from '@heynixie/credentials';
import { readSetting } from '@heynixie/credentials';
import { readOwnerConfig } from './read-owner-config';

function setupTest(settings: Readonly<Record<string, string>>) {
  const file: SecretsFile = {
    deployment_key: 'not-a-real-key',
    model_credentials: {},
    connector_credentials: {},
    settings,
  };

  return { read: (reference: string) => readSetting(file, reference) };
}

test("it reads the owner's name from the settings entry that the reference names", () => {
  const ctx = setupTest({ owner_name: 'Wren Halloway' });

  expect(readOwnerConfig({ name: 'deployment:owner_name' }, ctx.read)).toStrictEqual({
    name: 'Wren Halloway',
  });
});

test('it keeps a plain name', () => {
  const ctx = setupTest({ owner_name: 'Wren Halloway' });

  expect(readOwnerConfig({ name: 'Avery' }, ctx.read)).toStrictEqual({ name: 'Avery' });
});
