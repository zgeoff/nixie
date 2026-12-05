import { expect, test } from 'bun:test';
import { buildFakeCodingAdapter } from './build-fake-coding-adapter';

test.each([
  { lookup: 1, pages: 0 },
  { lookup: 2, pages: 1 },
])(
  'it ends a read of the trail that a stop reaches during lookup $lookup of its bound sessions, after $pages pages',
  async (row) => {
    const adapter = buildFakeCodingAdapter();

    const controller = new AbortController();

    const lookups = { count: 0 };

    const readBound = () => {
      lookups.count += 1;

      if (lookups.count === row.lookup) {
        controller.abort();
      }

      return Promise.resolve([]);
    };

    const cursors: string[] = [];

    for await (const page of adapter.events(null, controller.signal, readBound)) {
      cursors.push(page.cursor);
    }

    expect({ pages: cursors.length, isWaiting: adapter.isWaitingForEvents() }).toStrictEqual({
      pages: row.pages,
      isWaiting: false,
    });
  },
);
