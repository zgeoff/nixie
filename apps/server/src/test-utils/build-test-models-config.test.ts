import { expect, test } from 'bun:test';
import { modelRoles, resolveRoleProfile } from '@heynixie/models';
import { buildTestModelsConfig } from './build-test-models-config';

test('it runs all roles at the same model URL', () => {
  const config = buildTestModelsConfig({ modelURL: 'http://127.0.0.1:4100' });

  expect(
    modelRoles.map((role) => {
      const profile = resolveRoleProfile(config, role);

      return profile.baseURL;
    }),
  ).toStrictEqual(modelRoles.map(() => 'http://127.0.0.1:4100'));
});

test('it sets the loop profile context window that the options give', () => {
  expect(
    buildTestModelsConfig({ modelURL: 'http://127.0.0.1:4100', contextTokens: 100_000 }),
  ).toMatchObject({ profiles: { 'chat-loop': { contextWindow: 100_000 } } });
});
