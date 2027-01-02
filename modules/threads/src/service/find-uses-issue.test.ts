import { expect, test } from 'bun:test';
import { createKernelPorts, defineFeature, field } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { threads } from '../threads.ts';
import type { ThreadsOptions } from './types.ts';

function setupTest() {
  const kernelPorts = createKernelPorts();

  return {
    start: (value: z.ZodType, options: Pick<ThreadsOptions, 'giveFiles'>) => {
      const kit = defineFeature<object>()({
        name: 'shelf',
        subjects: {},
        migrations: [],
        uses: { threads: threads.messages.use({ poster: threads.messages.type({ value }) }) },
      });

      return startTestHost({
        ports: kernelPorts,
        features: [kit.feature({ operations: {} })],
        services: [
          threads.create({
            capability: kernelPorts.capability,
            worker: 'assistant',
            isUserMessage: (id) => id === 'user',
            operationsFor: () => [],
            isKindNamed: () => true,
            wakeLimit: { times: 4 },
            ...options,
          }),
        ],
      });
    },
  };
}

test('it refuses to start when a message type marks a file and the distribution passes no giveFiles', async () => {
  const ctx = setupTest();
  const starting = ctx.start(z.object({ picture: field.file().optional() }), {});

  await expect(starting).rejects.toThrow(
    'the message type shelf.poster marks a file, and the distribution passes no giveFiles',
  );
});

test('it starts with a message type that marks a file when the distribution passes giveFiles', async () => {
  const ctx = setupTest();

  const starting = ctx.start(z.object({ picture: field.file().optional() }), {
    giveFiles: () => Promise.resolve(null),
  });

  await expect(starting).resolves.toMatchObject({ host: expect.any(Object) });
});

test('it refuses to start when a message type marks a file under a pattern of keys', async () => {
  const ctx = setupTest();
  const bedKey = z.string().regex(/^bed-/u);

  const starting = ctx.start(z.looseRecord(bedKey, field.file()), {
    giveFiles: () => Promise.resolve(null),
  });

  await expect(starting).rejects.toThrow(
    'shelf.poster marks a file under a pattern of keys, or in a',
  );
});

test('it refuses to start when a message type takes text or a file in one field', async () => {
  const ctx = setupTest();
  const body = z.union([z.string(), field.file()]);
  const starting = ctx.start(z.object({ body }), { giveFiles: () => Promise.resolve(null) });

  await expect(starting).rejects.toThrow(
    'shelf.poster marks a file under a pattern of keys, or in a',
  );
});
