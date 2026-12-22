import { expect, test } from 'bun:test';
import { defineFeature, field } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { threads } from '../threads.ts';
import type { ThreadsOptions } from './create-threads-service.ts';

function setupTest() {
  const poster = threads.messages.type({ value: z.object({ picture: field.file().optional() }) });

  const kit = defineFeature<object>()({
    name: 'shelf',
    subjects: {},
    migrations: [],
    uses: { threads: threads.messages.use({ poster }) },
  });

  const shelf = kit.feature({ operations: {} });

  return {
    start: (options: Pick<ThreadsOptions, 'giveFiles'>) =>
      startTestHost({
        features: [shelf],
        services: [
          threads.create({
            actorID: 'assistant',
            userID: 'user',
            operationsFor: () => [],
            isKindNamed: () => true,
            wakeLimit: { times: 4, tells: 'home' },
            ...options,
          }),
        ],
      }),
  };
}

test('it refuses to start when a message type marks a file and the distribution passes no giveFiles', () => {
  const ctx = setupTest();
  const starting = ctx.start({});

  expect(starting).rejects.toThrow(
    'the message type shelf.poster marks a file, and the distribution passes no giveFiles',
  );
});

test('it starts with a message type that marks a file when the distribution passes giveFiles', () => {
  const ctx = setupTest();
  const starting = ctx.start({ giveFiles: () => Promise.resolve(null) });

  expect(starting).resolves.toMatchObject({ host: expect.any(Object) });
});
