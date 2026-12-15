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

  expect(() => {
    link.close();
  }).toThrowWithMessage(AggregateError, /purchase-1/u);
});
