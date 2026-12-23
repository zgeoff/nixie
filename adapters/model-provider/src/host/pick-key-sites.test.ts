import { expect, test } from 'bun:test';
import { CREDENTIAL_STAND_IN } from '../constants.ts';
import type { ProviderAPI, ProviderCredential } from '../types.ts';
import { pickKeySites } from './pick-key-sites.ts';

test.each<{
  api: ProviderAPI;
  credential: ProviderCredential;
  header: Pick<ReturnType<typeof pickKeySites>['placement'], 'header' | 'scheme'>;
}>([
  {
    api: 'anthropic-messages',
    credential: { kind: 'api_key' },
    header: { header: 'x-api-key' },
  },
  {
    api: 'anthropic-messages',
    credential: { kind: 'claude_plan' },
    header: { header: 'authorization', scheme: 'bearer' },
  },
  {
    api: 'openai-responses',
    credential: { kind: 'api_key' },
    header: { header: 'authorization', scheme: 'bearer' },
  },
])('it binds a $credential.kind of $api to the base URL and its own header', (row) => {
  const sites = pickKeySites({
    api: row.api,
    credential: row.credential,
    baseURL: 'https://models.example.test/v1',
  });

  expect(sites).toStrictEqual({
    origins: ['https://models.example.test'],
    paths: ['/v1'],
    methods: ['POST'],
    placement: { kind: 'stand-in', standIn: CREDENTIAL_STAND_IN, ...row.header },
  });
});
