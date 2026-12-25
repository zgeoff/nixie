import { expect, test } from 'bun:test';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { burstLongestMs, burstQuietMs, createBurstGatherer } from './create-burst-gatherer.ts';

function setupTest() {
  const timer = buildStubTimer();
  const reads: { reader: string; event: number; atMs: number }[] = [];

  const gatherer = createBurstGatherer<string, number>({
    startTimer: timer.startTimer,
    read: (reader, event) => {
      reads.push({ reader, event, atMs: timer.now() });
    },
  });

  return { gatherer, reads, timer };
}

test('it reads once through each reader for a burst, with its last event', () => {
  const ctx = setupTest();

  ctx.gatherer.add('files', 1);
  ctx.gatherer.add('notes', 1);
  ctx.timer.advance(burstQuietMs - 1);
  ctx.gatherer.add('files', 2);
  ctx.timer.advance(burstLongestMs);

  expect(ctx.reads).toStrictEqual([
    { reader: 'files', event: 2, atMs: 2 * burstQuietMs - 1 },
    { reader: 'notes', event: 1, atMs: 2 * burstQuietMs - 1 },
  ]);
});

test('it reads while a long burst goes on, and once more after its last event', () => {
  const ctx = setupTest();

  for (let event = 1; event <= 12; event += 1) {
    ctx.gatherer.add('files', event);
    ctx.timer.advance(100);
  }

  ctx.timer.advance(burstLongestMs);

  expect(ctx.reads).toStrictEqual([
    { reader: 'files', event: 10, atMs: burstLongestMs },
    { reader: 'files', event: 12, atMs: 1100 + burstQuietMs },
  ]);
});

test('it skips a reader that something else read since its last event', () => {
  const ctx = setupTest();

  ctx.gatherer.add('files', 1);
  ctx.gatherer.add('notes', 1);
  ctx.gatherer.remove('files');
  ctx.timer.advance(burstLongestMs);

  expect(ctx.reads).toStrictEqual([{ reader: 'notes', event: 1, atMs: burstQuietMs }]);
});

test('it reads nothing after it stops, and leaves no timer', () => {
  const ctx = setupTest();

  ctx.gatherer.add('files', 1);
  ctx.gatherer.stop();
  ctx.timer.advance(burstLongestMs);

  expect({ reads: ctx.reads, pending: ctx.timer.countPending() }).toStrictEqual({
    reads: [],
    pending: 0,
  });
});
