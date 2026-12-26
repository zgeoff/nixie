import { expect, test } from 'bun:test';
import { collectWorks } from './collect-works.ts';

test('it lists each worker that names its places, and what each service lists', () => {
  const rounds = { everyMs: 1000, work: () => Promise.resolve() };

  const works = collectWorks(
    [
      {
        name: 'mail',
        workers: [
          { ...rounds, name: 'poll', reaches: () => [] },
          { ...rounds, name: 'tidy' },
        ],
      },
    ],
    [
      {
        name: 'calls',
        running: {
          works: ['phone.step'],
          workers: [{ ...rounds, name: 'renew', reaches: () => [] }],
        },
      },
      { name: 'files', running: {} },
    ],
  );

  expect([...works]).toStrictEqual(['mail.poll', 'calls.renew', 'phone.step']);
});
