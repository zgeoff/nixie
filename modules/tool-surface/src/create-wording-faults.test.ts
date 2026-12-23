import { expect, test } from 'bun:test';
import { createWordingFaults } from './create-wording-faults.ts';

test('it logs the class of an error, and no words that the error gives as its name', async () => {
  const logged: unknown[] = [];

  const faults = createWordingFaults((event, fields) => {
    logged.push({ event, ...fields });
  });

  const words = await faults.wordOrHold({
    key: 'thread-1/use-1',
    source: 'garden.snap',
    maxTries: 1,
    word: () => {
      const error = new TypeError('the shed is locked');

      error.name = 'The beans are under the pot';

      Object.assign(error, { constructor: null });

      return Promise.reject(error);
    },
    buildUnshown: () => 'nothing to show',
  });

  expect({ words, logged }).toStrictEqual({
    words: 'nothing to show',
    logged: [{ event: 'tools.words_failed', source: 'garden.snap', error: 'TypeError' }],
  });
});
