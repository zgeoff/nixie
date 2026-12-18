import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@zgeoff/std';
import { z } from 'zod';
import { runJournalSteps } from './run-journal-steps.ts';
import type { JournalStep } from './run-journal-steps.ts';
import { collectPrinted } from './test-utils/collect-printed.ts';
import { parseJournalLine } from './test-utils/parse-journal-line.ts';
import type { JournalLine } from './test-utils/parse-journal-line.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-journal-'));
  const requests: { key: string | null; text: string }[] = [];

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const answerRequest = async (request: Request): Promise<Response> => {
    const json: unknown = await request.json();

    const body = z.object({ text: z.string() }).parse(json);

    requests.push({ key: request.headers.get('idempotency-key'), text: body.text });

    return new Response(null, { status: 200 });
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  onTestFinished(async () => {
    await server.stop(true);
  });

  return {
    requests,

    // Starts nixie at a time on the test's store, runs the steps, stops it, and returns what it
    // printed.
    runNixie: async (atMs: number, steps: readonly JournalStep[]) => {
      const lines: JournalLine[] = [];

      await runJournalSteps({
        dataPath: join(folder, 'nixie.db'),
        serviceURL: server.url.href,
        atMs,
        retry: { kind: 'never' },
        steps,
        printLine: (line) => {
          lines.push(parseJournalLine(JSON.stringify(line)));
        },
        clock: systemClock,
        fetch,
      });

      return collectPrinted(lines);
    },
  };
}

test('it makes two actions for two explicit sends with the same text in one script, and a third for a fresh script', async () => {
  const ctx = setupTest();

  const printed = await ctx.runNixie(0, [
    {
      kind: 'act',
      operation: 'post.deliver',
      input: { text: 'north' },
      journal: { toolUseID: 'use-1', operation: 'post.deliver', count: 0 },
    },
    {
      kind: 'act',
      operation: 'post.deliver',
      input: { text: 'north' },
      journal: { toolUseID: 'use-1', operation: 'post.deliver', count: 1 },
    },
    {
      kind: 'act',
      operation: 'post.deliver',
      input: { text: 'north' },
      journal: { toolUseID: 'use-2', operation: 'post.deliver', count: 0 },
    },
    { kind: 'settle' },
  ]);

  const actionIDs = printed.results.map((result) => result.actionID);

  expect({
    distinctActions: new Set(actionIDs).size,
    sends: printed.rows[0]?.sends.length,
    requests: ctx.requests.map((request) => request.text),
    keys: new Set(ctx.requests.map((request) => z.string().parse(request.key))).size,
  }).toStrictEqual({
    distinctActions: 3,
    sends: 3,
    requests: ['north', 'north', 'north'],
    keys: 3,
  });
});

test('it replays two explicit sends after a restart as their own two actions, sending nothing new', async () => {
  const ctx = setupTest();

  const steps = [
    {
      kind: 'act',
      operation: 'post.deliver',
      input: { text: 'north' },
      journal: { toolUseID: 'use-1', operation: 'post.deliver', count: 0 },
    },
    {
      kind: 'act',
      operation: 'post.deliver',
      input: { text: 'north' },
      journal: { toolUseID: 'use-1', operation: 'post.deliver', count: 1 },
    },
    { kind: 'settle' },
  ] as const;

  const first = await ctx.runNixie(0, steps);
  const replayed = await ctx.runNixie(0, steps);

  expect({
    replayed: replayed.results.map((result) => ({ kind: result.kind, actionID: result.actionID })),
    actions: replayed.rows[0]?.actions.length,
    requests: ctx.requests.length,
  }).toStrictEqual({
    replayed: first.results.map((result) => ({ kind: 'sent', actionID: result.actionID })),
    actions: 2,
    requests: 2,
  });
});

test('it answers diverged for a journal key replayed with other input, and sends nothing', async () => {
  const ctx = setupTest();
  const journal = { toolUseID: 'use-1', operation: 'post.deliver', count: 0 };

  await ctx.runNixie(0, [
    { kind: 'act', operation: 'post.deliver', input: { text: 'north' }, journal },
    { kind: 'settle' },
  ]);

  const replayed = await ctx.runNixie(0, [
    { kind: 'act', operation: 'post.deliver', input: { text: 'south' }, journal },
  ]);

  expect({
    replayed: replayed.results,
    actions: replayed.rows[0]?.actions.length,
    requests: ctx.requests.map((request) => request.text),
  }).toStrictEqual({
    replayed: [{ kind: 'diverged', key: journal }],
    actions: 1,
    requests: ['north'],
  });
});

test('it stops the replay of a read the owner forgot since, without reading again', async () => {
  const ctx = setupTest();
  const journal = { toolUseID: 'use-1', operation: 'post.read-note', count: 0 };

  const written = await ctx.runNixie(0, [
    { kind: 'act', operation: 'post.write-note', input: { text: 'pear' } },
  ]);

  const noteID = z.object({ noteID: z.string() }).parse(written.results[0]?.['value']).noteID;

  const read = await ctx.runNixie(0, [
    { kind: 'act', operation: 'post.read-note', input: { noteID }, journal },
    { kind: 'rows' },
    { kind: 'act', operation: 'post.forget-note', input: { noteID } },
  ]);

  const replayed = await ctx.runNixie(0, [
    { kind: 'act', operation: 'post.read-note', input: { noteID }, journal },
  ]);

  expect({
    readRecorded: read.rows[0]?.reads.map((row) => row.subject_type),
    replayed: replayed.results,
    prepared: replayed.prepared,
    readActions: replayed.rows[0]?.actions.filter((action) => action.operation === 'post.read-note')
      .length,
  }).toStrictEqual({
    readRecorded: ['post.note'],
    replayed: [
      {
        kind: 'failed',
        actionID: read.results[0]?.actionID,
        reason: 'a record this step read has since been forgotten, so the script stops here',
      },
    ],
    prepared: [],
    readActions: 1,
  });
});

test('it replays a completed read with its first result after the note changed, without reading again', async () => {
  const ctx = setupTest();
  const journal = { toolUseID: 'use-1', operation: 'post.read-note', count: 0 };

  const written = await ctx.runNixie(0, [
    { kind: 'act', operation: 'post.write-note', input: { text: 'pear' } },
  ]);

  const noteID = z.object({ noteID: z.string() }).parse(written.results[0]?.['value']).noteID;

  const read = await ctx.runNixie(0, [
    { kind: 'act', operation: 'post.read-note', input: { noteID }, journal },
    { kind: 'act', operation: 'post.edit-note', input: { noteID, text: 'plum' } },
  ]);

  const replayed = await ctx.runNixie(0, [
    { kind: 'act', operation: 'post.read-note', input: { noteID }, journal },
  ]);

  const fresh = await ctx.runNixie(0, [
    { kind: 'act', operation: 'post.read-note', input: { noteID } },
  ]);

  expect({
    first: { results: read.results.map((result) => result.kind), prepared: read.prepared },
    fresh: { values: fresh.results.map((result) => result['value']), prepared: fresh.prepared },
    replayed: replayed.results,
    prepared: replayed.prepared,
  }).toStrictEqual({
    first: { results: ['done', 'done'], prepared: [noteID] },
    fresh: { values: [{ text: 'plum' }], prepared: [noteID] },
    replayed: [
      {
        kind: 'done',
        actionID: read.results[0]?.actionID,
        value: { text: 'pear' },
        sources: expect.anything(),
      },
    ],
    prepared: [],
  });
});

test('it replays a held call whose question expired on a started host as expired, refuses a later answer, and gives the outbox one notice', async () => {
  const ctx = setupTest();
  const journal = { toolUseID: 'use-1', operation: 'post.held', count: 0 };

  const asked = await ctx.runNixie(0, [
    { kind: 'act', operation: 'post.held', input: { text: 'north' }, journal },
  ]);

  const replayed = await ctx.runNixie(60_001, [
    { kind: 'settle' },
    { kind: 'act', operation: 'post.held', input: { text: 'north' }, journal },
  ]);

  const questionID = z.object({ questionID: z.string() }).parse(asked.results[0]).questionID;

  const later = await ctx.runNixie(120_000, [
    { kind: 'settle' },
    { kind: 'answer', questionID, choice: 'approve' },
  ]);

  const actionID = z.string().parse(asked.results[0]?.actionID);

  expect({
    replayed: replayed.results,
    notices: [...replayed.notices, ...later.notices],
    lateAnswer: later.results,
    questions: replayed.rows[0]?.questions.map((question) => ({
      state: question.state,
      expiry_source: question.expiry_source,
    })),
  }).toStrictEqual({
    replayed: [{ kind: 'expired', actionID, source: 'policy' }],
    notices: [{ actionID, result: 'expired', outcome: null }],
    lateAnswer: [
      {
        kind: 'done',
        actionID: expect.any(String),
        value: {
          kind: 'closed',
          state: { kind: 'expired', atMs: 60_001, source: 'policy' },
          result: { kind: 'expired', actionID, source: 'policy' },
        },
        sources: [
          { type: 'kernel.question', id: questionID },
          { type: 'kernel.action', id: actionID },
        ],
      },
    ],
    questions: [{ state: 'expired', expiry_source: 'policy' }],
  });
});

test('it keeps two calls of different operations under one tool use and count as two actions across a restart', async () => {
  const ctx = setupTest();

  const steps = [
    {
      kind: 'act',
      operation: 'post.write-note',
      input: { text: 'pear' },
      journal: { toolUseID: 'use-1', operation: 'post.write-note', count: 0 },
    },
    {
      kind: 'act',
      operation: 'post.deliver',
      input: { text: 'north' },
      journal: { toolUseID: 'use-1', operation: 'post.deliver', count: 0 },
    },
    { kind: 'settle' },
  ] as const;

  const first = await ctx.runNixie(0, steps);
  const replayed = await ctx.runNixie(0, steps);

  expect({
    first: first.results.map((result) => result.kind),
    replayed: replayed.results.map((result) => result.actionID),
    actions: replayed.rows[0]?.actions.map((action) => action.operation).toSorted(),
    requests: ctx.requests.length,
  }).toStrictEqual({
    first: ['done', 'sending'],
    replayed: first.results.map((result) => result.actionID),
    actions: ['post.deliver', 'post.write-note'],
    requests: 1,
  });
});
