import { expect, test } from 'bun:test';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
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

test('it cuts a known secret out of what the outside answered, for the caller and in the log', async () => {
  const post = buildTestPost({
    asked: [],
    answer: () => Promise.resolve({ kind: 'page', text: 'Your key is turnip-7' }),
  });

  const testHost = await startTestHost({
    features: [post],
    workers: 'running',
    scrubText: (text) => text.replaceAll('turnip-7', '[cut]'),
  });

  const result = await testHost
    .capability(['post.fetch'])
    .act('post.fetch', { url: 'https://garden.test/peas' });

  const settled = await testHost.readKindPayloads('kernel.action-settled');

  expect({
    result,
    isKept: JSON.stringify(settled).includes('turnip-7'),
  }).toMatchObject({
    result: { kind: 'done', value: { text: 'Your key is [cut]' } },
    isKept: false,
  });
});

test('it cuts a known secret out of the reason a send failed', async () => {
  const post = buildTestPost({
    asked: [],
    answer: () => Promise.reject(new SendRefusedError('bad key turnip-7', { canClear: false })),
  });

  const testHost = await startTestHost({
    features: [post],
    workers: 'running',
    scrubText: (text) => text.replaceAll('turnip-7', '[cut]'),
  });

  const result = await testHost
    .capability(['post.fetch'])
    .act('post.fetch', { url: 'https://garden.test/peas' });

  const outcomes = await testHost.readKindPayloads('kernel.send-outcome');

  expect({ result, outcomes }).toMatchObject({
    result: { kind: 'sent', outcome: { kind: 'failed', reason: 'bad key [cut]' } },
    outcomes: [{ kind: 'present', payload: { reason: 'bad key [cut]' } }],
  });
});
