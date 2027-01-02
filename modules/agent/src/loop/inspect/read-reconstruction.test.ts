import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { LOOP_KINDS } from '../constants.ts';
import { startGarden } from '../test-utils/start-garden.ts';
import { toJsonObject } from '../turn/to-json-object.ts';
import { readReconstruction } from './read-reconstruction.ts';
import { readRecordedRequest } from './read-recorded-request.ts';

async function setupTest() {
  const garden = await startGarden();

  return {
    garden,
    inspect: (requestID: string, deniedMessageID: string | null = null) =>
      garden.readAgent(async (tx) => {
        const request = await readRecordedRequest(tx, requestID);

        invariant(request !== null, 'the request is still available for reports');

        return readReconstruction(tx, request, '2.0.0', (sources) =>
          Promise.resolve(sources.every((source) => source.subject?.id !== deniedMessageID)),
        );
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
      account: null,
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

test.each([
  {
    name: 'shows the request with a gap when a source summary lost its request selection',
    selection: 'missing',
    permission: 'allowed',
    result: {
      kind: 'reconstructed',
      body: expect.toSatisfy(
        (body: string) =>
          body.includes('When should I water the tray?') &&
          !body.includes('The tray is ready for sowing.'),
      ),
      gaps: ['provider formatting unknown', 'forgotten or unreadable content'],
    },
  },
  {
    name: 'includes the source summary when its request selection is recorded',
    selection: 'recorded',
    permission: 'allowed',
    result: {
      kind: 'reconstructed',
      body: expect.toSatisfy(
        (body: string) =>
          body.includes('When should I water the tray?') &&
          body.includes('The tray is ready for sowing.'),
      ),
      gaps: ['provider formatting unknown'],
    },
  },
  {
    name: 'denies the body when the reader cannot see the question after a source summary',
    selection: 'missing',
    permission: 'denied',
    result: { kind: 'denied' },
  },
] as const)('it $name', async (row) => {
  const ctx = await setupTest();

  ctx.garden.script({ text: 'The seed tray is ready.' });

  await ctx.garden.say('How is the seed tray?');
  await ctx.garden.settle();

  const before = await ctx.garden.readRecords();

  const source = before.findLast((record) => record.kind === 'request-started');

  invariant(source?.selection !== undefined, 'the first request has a recorded selection');

  const selections = { missing: {}, recorded: { selection: toJsonObject(source.selection) } };

  await ctx.garden.appendRecord({
    kind: LOOP_KINDS.requestStarted,
    clear: {
      account: null,
      turnID: 'summary-turn',
      requestID: 'summarize-tray',
      purpose: 'compaction',
      contextWindow: 200_000,
      choice: { provider: 'greenhouse', model: 'greenhouse-1', effort: 'high' },
      ...selections[row.selection],
    },
    payload: {},
  });

  await ctx.garden.appendRecord({
    kind: LOOP_KINDS.compacted,
    clear: { turnID: 'summary-turn', requestID: 'summarize-tray', zone: 'UTC' },
    payload: { summary: 'The tray is ready for sowing.' },
  });

  ctx.garden.script({ text: 'Water the tray after sowing.' });

  const messageID = await ctx.garden.say('When should I water the tray?');

  await ctx.garden.settle();

  const records = await ctx.garden.readRecords();

  const request = records.findLast((record) => record.kind === 'request-started');

  invariant(request?.purpose === 'turn', 'the next turn sent a request');

  const deniedMessageIDs = { allowed: null, denied: messageID };

  const result = await ctx.inspect(request.requestID, deniedMessageIDs[row.permission]);

  expect(result).toStrictEqual(row.result);
});
