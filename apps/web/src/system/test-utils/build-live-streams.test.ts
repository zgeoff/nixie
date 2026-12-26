import { expect, test } from 'bun:test';
import { buildLiveStreams } from './build-live-streams.ts';
import { buildMockWireEvent } from './build-mock-wire-event.ts';

test('it delivers the events a test pushes, in order, to the stream a follow opened', async () => {
  const streams = buildLiveStreams();

  const events = await streams.follow({ previews: true }, new AbortController().signal);

  const iterator = events[Symbol.asyncIterator]();

  streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });
  streams.opened[0]?.push({ kind: 'event', event: buildMockWireEvent() });

  expect([await iterator.next(), await iterator.next()]).toStrictEqual([
    { done: false, value: { kind: 'opened', headSeq: 0, feedID: 'feed-1' } },
    { done: false, value: { kind: 'event', event: buildMockWireEvent() } },
  ]);
});

test('it ends a stream when its signal aborts', async () => {
  const streams = buildLiveStreams();

  const controller = new AbortController();

  const events = await streams.follow({ previews: true }, controller.signal);

  const reading = events[Symbol.asyncIterator]().next();

  controller.abort();

  const result = await reading;

  expect(result).toStrictEqual({ done: true, value: undefined });
  expect(streams.countOpen()).toBe(0);
});

test('it answers the next follows with the refusal a test sets', async () => {
  const streams = buildLiveStreams();

  streams.refuseNext(new Error('no route to nixie'), 1);

  await expect(
    streams.follow({ previews: true }, new AbortController().signal),
  ).rejects.toThrowWithMessage(Error, 'no route to nixie');
});
