import { expect, test } from 'bun:test';
import type { ContextQuery } from '@heynixie/agent';
import { makeStatusContext } from './make-status-context.ts';

function setupTest() {
  return {
    readLines: async (
      opening: ContextQuery['opening'],
      model: string | null = 'orchard-large',
      version: string | null = '2.1.0',
    ) => {
      const readStatus = makeStatusContext({
        nowMs: () => Date.parse('2027-05-08T07:00:00Z'),
        ownerName: 'Robin',
        version,
      });

      const blocks = await readStatus(
        {
          threadID: 'thread-1',
          text: 'Hi.',
          zone: 'Australia/Sydney',
          changed: [],
          epoch: 'start',
          given: [],
          givenItems: [],
          contextWindow: 100_000,
          model,
          opening,
          act: () => Promise.reject(new Error('the status lines read nothing')),
        },
        new AbortController().signal,
      );

      return blocks.map((block) => block.text);
    },
  };
}

test('it says how the session started, when, on which nixie and on which model, a line for each', async () => {
  const ctx = setupTest();

  const lines = await ctx.readLines('first');

  expect(lines).toStrictEqual([
    'Start: a new session. Earlier history is in the event log.',
    'Session started: Sat 8 May 2027, 17:00, Sydney. Each message carries its own time.',
    'nixie version: 2.1.0',
    'Model: orchard-large',
  ]);
});

test('it leaves out a version that it was not given', async () => {
  const ctx = setupTest();

  const lines = await ctx.readLines('first', 'orchard-large', null);

  expect(lines).toHaveLength(3);
});

test('it says nothing while no transcript opens', async () => {
  const ctx = setupTest();

  const lines = await ctx.readLines(null);

  expect(lines).toStrictEqual([]);
});

test.each([
  {
    opening: 'fresh',
    line: 'Start: a new session, because Robin started afresh. Earlier history is in the event log.',
  },
  {
    opening: 'compaction',
    line: 'You wrote the summary below before compaction. Earlier history is in the event log.',
  },
  {
    opening: 'forget',
    line: 'Your context was rebuilt after a forget, so your earlier tool calls and their results are gone. Check again before you rely on one. Earlier history is in the event log.',
  },
  {
    opening: 'expiry',
    line: 'Your context was rebuilt after something in it expired, so your earlier tool calls and their results are gone. Check again before you rely on one. Earlier history is in the event log.',
  },
  { opening: 'import', line: 'nixie moved to a new version and kept this thread.' },
  {
    opening: 'compaction-failed',
    line: 'Your context was rebuilt automatically because you could not summarize it. Earlier history is in the event log.',
  },
  {
    opening: 'output-cap',
    line: 'Your context was rebuilt automatically because you reached the output limit before replying. Earlier history is in the event log.',
  },
  {
    opening: 'overflow',
    line: "Your context was rebuilt because the last request overflowed the model's window, so it holds no tool result of this turn. Earlier history is in the event log.",
  },
  {
    opening: 'definitions',
    line: 'Your context was rebuilt, so your earlier tool calls and their results are gone. Check again before you rely on one. Earlier history is in the event log.',
  },
  { opening: 'model', line: 'Your context was rebuilt. Earlier history is in the event log.' },
] as const)('it says why a transcript opened for $opening', async (row) => {
  const ctx = setupTest();

  const [line] = await ctx.readLines(row.opening);

  expect(line).toBe(row.line);
});
