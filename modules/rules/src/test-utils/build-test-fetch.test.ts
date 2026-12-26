import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildTestFetch } from './build-test-fetch.ts';

test('it ends at the address a redirect leads to when the policy allows every site', async () => {
  const contacted: string[] = [];

  const web = buildTestFetch({
    contacted,
    moves: new Map([['https://garden.test/peas', 'https://beds.test/peas']]),
  });

  const testHost = await startTestHost({ features: [web], workers: 'running' });

  const result = await testHost
    .capability(['web.open'])
    .act('web.open', { url: 'https://garden.test/peas' });

  expect(result).toMatchObject({ kind: 'done', value: { url: 'https://beds.test/peas' } });
  expect(contacted).toStrictEqual(['https://garden.test/peas', 'https://beds.test/peas']);
});
