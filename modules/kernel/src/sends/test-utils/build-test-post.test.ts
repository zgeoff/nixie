import { expect, test } from 'bun:test';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestPost } from './build-test-post.ts';

test('it returns the page that the outside answered', async () => {
  const post = buildTestPost({
    asked: [],
    answer: () => Promise.resolve({ kind: 'page', text: 'Sow in April' }),
  });

  const testHost = await startTestHost({ features: [post], workers: 'running' });

  const result = await testHost
    .capability(['post.fetch'])
    .act('post.fetch', { url: 'https://garden.test/peas' });

  expect(result).toMatchObject({ kind: 'done', value: { text: 'Sow in April' } });
});
