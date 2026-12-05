import { expect, test } from 'bun:test';
import { buildFakeCodingAdapter } from './build-fake-coding-adapter';

test('it ends a read of the trail that a stop reaches while the read looks up its bound sessions', async () => {
  const adapter = buildFakeCodingAdapter();

  const controller = new AbortController();

  const readBound = () => {
    if (adapter.boundReads.length === 1) {
      controller.abort();
    }

    return Promise.resolve([]);
  };

  const cursors: string[] = [];

  for await (const page of adapter.events(null, controller.signal, readBound)) {
    cursors.push(page.cursor);
  }

  expect({ cursors, isWaiting: adapter.isWaitingForEvents() }).toStrictEqual({
    cursors: ['0'],
    isWaiting: false,
  });
});
