import { expect, test } from 'bun:test';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestDiary } from './build-test-diary.ts';

test('it writes a page and burns one', async () => {
  const testHost = await startTestHost({ features: [buildTestDiary()] });

  const you = testHost.capability();

  const written = await you.act('diary.write', { body: 'a wet day', book: 'book-1' });
  const burned = await you.act('diary.burn', { why: 'it was wet', book: 'book-1' });

  expect({ written, burned }).toMatchObject({
    written: { kind: 'done', value: { page: expect.any(String) } },
    burned: { kind: 'done', value: null },
  });
});
