import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { LOOP_KINDS } from '../constants.ts';
import { startGarden } from '../test-utils/start-garden.ts';
import { readReconstruction } from './read-reconstruction.ts';
import { readRecordedRequest } from './read-recorded-request.ts';

async function setupTest() {
  const garden = await startGarden();

  return {
    garden,
    inspect: (requestID: string) =>
      garden.readAgent(async (tx) => {
        const request = await readRecordedRequest(tx, requestID);

        invariant(request !== null, 'the request is still available for reports');

        return readReconstruction(tx, request, '2.0.0', () => Promise.resolve(true));
      }),
  };
}

test('it leaves the body unavailable when a request start lost its selection', async () => {
  const ctx = await setupTest();

  ctx.garden.script({ text: 'The soil is ready.' });

  await ctx.garden.say('How is the soil?');
  await ctx.garden.settle();

  await ctx.garden.appendRecord({
    kind: LOOP_KINDS.requestStarted,
    clear: {
      turnID: 'bed-turn',
      requestID: 'unrecorded-selection',
      purpose: 'turn',
      contextWindow: 200_000,
      choice: { provider: 'greenhouse', model: 'greenhouse-1', effort: 'high' },
    },
    payload: {},
  });

  const result = await ctx.inspect('unrecorded-selection');

  expect(result).toStrictEqual({ kind: 'unavailable' });
});

test('it leaves the body unavailable when a source summary lost its request selection', async () => {
  const ctx = await setupTest();

  ctx.garden.script({ text: 'The seed tray is ready.' });

  await ctx.garden.say('How is the seed tray?');
  await ctx.garden.settle();

  const before = await ctx.garden.readRecords();

  const opening = before.find((record) => record.kind === 'opened');

  invariant(opening !== undefined, 'the original prompt is recorded');

  const choice = { provider: 'greenhouse', model: 'greenhouse-1', effort: 'high' };

  await ctx.garden.appendRecord({
    kind: LOOP_KINDS.requestStarted,
    clear: {
      turnID: 'summary-turn',
      requestID: 'summarize-tray',
      purpose: 'compaction',
      contextWindow: 200_000,
      choice,
    },
    payload: {},
  });

  const summary = await ctx.garden.appendRecord({
    kind: LOOP_KINDS.compacted,
    clear: { turnID: 'summary-turn', requestID: 'summarize-tray', zone: 'UTC' },
    payload: { summary: 'The tray is ready for sowing.' },
  });

  await ctx.garden.appendRecord({
    kind: LOOP_KINDS.requestStarted,
    clear: {
      turnID: 'following-turn',
      requestID: 'use-tray-summary',
      purpose: 'turn',
      contextWindow: 200_000,
      choice,
      selection: {
        openingID: opening.eventID,
        seenSeq: summary.seq,
        recentFromSeq: null,
        pictures: [],
        files: null,
        version: '2.0.0',
      },
    },
    payload: { ownerName: 'Camille' },
  });

  const result = await ctx.inspect('use-tray-summary');

  expect(result).toStrictEqual({ kind: 'unavailable' });
});
