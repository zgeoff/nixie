import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitFor } from '@zgeoff/testing';
import { buildJourneyClock } from './build-journey-clock.ts';
import { createJourneyResponder } from './create-journey-responder.ts';
import { createTestStack } from './create-test-stack.ts';
import { postTestMessage } from './post-test-message.ts';
import { readTestMessages } from './read-test-messages.ts';
import { startMemoryJourney } from './start-memory-journey.ts';
import type { MemoryJourney } from './start-memory-journey.ts';
import { writeJourneyStore } from './write-journey-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-memory-journey-'));

  const stack = createTestStack();

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const installedAtMs = Date.UTC(2026, 11, 16, 12);

  return {
    clock: buildJourneyClock(installedAtMs),
    store: await writeJourneyStore(folder),
    createModel: (texts: readonly string[]) =>
      createJourneyResponder(
        texts.map((text) => () => ({ blocks: [{ type: 'text', text }], stopReason: 'end_turn' })),
      ),
    readTexts: async (journey: MemoryJourney) => {
      const read = await readTestMessages(journey.you);

      return read.kind === 'done' ? read.value.map((message) => message.text) : [];
    },
  };
}

test('it stops nixie when the test ends', async () => {
  const ctx = await setupTest();

  const model = ctx.createModel([]);

  const journey = await startMemoryJourney(ctx.store, {
    model: model.buildDirect(),
    clock: ctx.clock,
  });

  // runs after the cleanup that the start registered
  onTestFinished(async () => {
    const read = await journey.you.act('conversation.list', {});

    expect(read).toStrictEqual({ kind: 'stopped', hasBegun: false });
  });
});

test('it keeps the conversation across a restart, and writes nothing to the store it copied', async () => {
  const ctx = await setupTest();

  const model = ctx.createModel(['The seeds are in the shed.', 'The shed is locked.']);

  const before = await Bun.file(ctx.store.dataPath).bytes();

  const first = await startMemoryJourney(ctx.store, {
    model: model.buildDirect(),
    clock: ctx.clock,
  });

  await postTestMessage(first.you, { message: 'Where are the seeds?' });

  await waitFor(async () => {
    const texts = await ctx.readTexts(first);

    expect(texts.at(-1)).toBe('The seeds are in the shed.');
  });

  const second = await first.restart();

  await postTestMessage(second.you, { message: 'Is the shed open?' });

  const texts = await waitFor(async () => {
    const read = await ctx.readTexts(second);

    expect(read.at(-1)).toBe('The shed is locked.');

    return read;
  });

  const after = await Bun.file(ctx.store.dataPath).bytes();

  expect({
    texts,
    requests: model.requests.length,
    isUnchanged: Bun.deepEquals(before, after),
  }).toStrictEqual({
    texts: [
      'Where are the seeds?',
      'The seeds are in the shed.',
      'Is the shed open?',
      'The shed is locked.',
    ],
    requests: 2,
    isUnchanged: true,
  });
});
