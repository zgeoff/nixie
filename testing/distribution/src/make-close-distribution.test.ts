import { expect, test } from 'bun:test';
import { createTestModel } from './create-test-model.ts';
import { makeCloseDistribution } from './make-close-distribution.ts';

test('it attempts every search in order and releases the model before reporting failures', async () => {
  const model = createTestModel();

  const first = new Error('first search');
  const last = new Error('last search');
  const reply = new Error('missing reply');

  const calls: string[] = [];

  const searches = [
    {
      close: () => {
        calls.push('first');
        throw first;
      },
    },
    {
      close: () => {
        calls.push('second');

        return Promise.resolve();
      },
    },
    {
      close: () => {
        calls.push('last');

        return Promise.reject(last);
      },
    },
  ];

  const close = makeCloseDistribution(searches, () => {
    calls.push('model');
    model.close();
    throw reply;
  });

  await expect(close()).rejects.toMatchObject({ errors: [first, last, reply] });

  expect(calls).toStrictEqual(['first', 'second', 'last', 'model']);
  expect(searches).toStrictEqual([]);

  expect(() => {
    model.queueReplies([]);
  }).toThrow('the test model has closed');
});
