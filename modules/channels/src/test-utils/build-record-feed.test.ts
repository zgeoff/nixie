import { expect, test } from 'bun:test';
import { buildRecordFeed } from './build-record-feed';

test('it hands out the records written before and after the follow starts, in order', async () => {
  const feed = buildRecordFeed();

  const stop = new AbortController();

  feed.write({ kind: 'first', payload: {} });

  const followed: string[] = [];

  for await (const record of feed.follow(stop.signal)) {
    followed.push(record.kind);

    if (record.kind === 'first') {
      feed.write({ kind: 'second', payload: {} });
    } else {
      stop.abort();
    }
  }

  expect(followed).toStrictEqual(['first', 'second']);
});

test('it counts the records that the follower has finished with', async () => {
  const feed = buildRecordFeed();

  const stop = new AbortController();

  feed.write({ kind: 'first', payload: {} });
  feed.write({ kind: 'second', payload: {} });

  const counts: number[] = [];

  for await (const record of feed.follow(stop.signal)) {
    counts.push(feed.readHandledCount());

    if (record.kind === 'second') {
      stop.abort();
    }
  }

  expect(counts).toStrictEqual([0, 1]);
});
