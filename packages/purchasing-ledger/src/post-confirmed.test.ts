import { expect, test } from 'bun:test';
import type { ConfirmedListener } from '@heynixie/purchasing';
import { postConfirmed } from './post-confirmed.ts';

function setupTest() {
  const listeners: ConfirmedListener[] = [];

  const confirmed = {
    subscribe: (listener: ConfirmedListener) => {
      listeners.push(listener);

      return () => {
        listeners.splice(listeners.indexOf(listener), 1);
      };
    },
  };

  const publish = async (id: string): Promise<void> => {
    for (const listener of listeners) {
      await listener({
        id,
        merchant: 'seed-shop.example',
        item: 'Trowel',
        amount: 4,
        method: 'card-1',
        confirmation: 'c-1',
      });
    }
  };

  return { confirmed, publish };
}

test('#postConfirmed reports a failed posting when the link closes', async () => {
  const ctx = setupTest();

  const link = postConfirmed(
    ctx.confirmed,
    () => Promise.reject(new Error('book is closed')),
    new AbortController().signal,
  );

  await ctx.publish('purchase-1');

  expect(link.close()).rejects.toThrowWithMessage(AggregateError, /purchase-1/u);
});

test('#postConfirmed waits for a posting in flight before it closes', async () => {
  const ctx = setupTest();
  const written: string[] = [];
  const gate = Promise.withResolvers<undefined>();

  const link = postConfirmed(
    ctx.confirmed,
    async (key, posting) => {
      await gate.promise;

      written.push(key);

      return { id: key, ...posting };
    },
    new AbortController().signal,
  );

  const publishing = ctx.publish('purchase-1');
  const closing = link.close();

  gate.resolve(undefined);

  await Promise.all([publishing, closing]);

  expect(written).toStrictEqual(['purchase-1']);
});
