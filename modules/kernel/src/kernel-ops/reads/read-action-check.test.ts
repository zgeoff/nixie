import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import type { SubjectRef } from '../../core-tier/types.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { readTestKernel } from '../../test-utils/read-test-kernel.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { ActionID, ActivityRequest, CanReadAction } from '../../types.ts';
import { readActivityPage } from './read-activity-page.ts';

// One actor with two assignments, each a round in its cause. The gate shows a caller the actions of
// its own round and those done outside any round.
async function setupTest(config: { isUngated?: boolean; isAsking?: boolean } = {}) {
  const kit = defineFeature<object>()({
    name: 'diary',
    subjects: { round: { shortIDPrefix: 'rnd', forget: 'plain' } },
    migrations: [],
  });

  const write = kit.operation({
    description: 'Writes a line in the diary.',
    input: z.object({ line: z.string() }),
    output: z.object({ line: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Write ${input.line}.`, fields: [] }),
    apply: (_tx, input) => done({ line: input.line }),
  });

  const asked: Parameters<CanReadAction>[] = [];

  const canReadOwnRound: CanReadAction = (wired, caller, action) => {
    asked.push([wired, caller, action]);

    return Promise.resolve(
      action.cause.every(
        (subject) =>
          subject.type !== 'diary.round' || caller.cause.some((own) => own.id === subject.id),
      ),
    );
  };

  const host = await startTestHost({
    features: [kit.feature({ operations: { 'diary.write': write } })],
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'helper', label: 'the helper' },
    ],
    ...(config.isUngated === true ? {} : { canReadAction: canReadOwnRound }),
    policy: (_wired, input) =>
      Promise.resolve({
        kind: config.isAsking === true && input.operation === 'diary.write' ? 'ask' : 'allow',
        reason: { text: 'the diary rules', credits: [] },
      }),
  });

  // The helper in one of its rounds, with the one operation the test grants it.
  const helperIn = (
    round: string,
    operation: 'diary.write' | 'kernel.activity' | 'kernel.questions' | 'kernel.result',
  ) =>
    host.host.capability({ id: 'helper', label: 'the helper' }, [operation], {
      cause: [{ type: 'diary.round', id: round } satisfies SubjectRef],
    });

  return {
    host,
    asked,
    writeIn: async (round: string, line: string) => {
      const written = await helperIn(round, 'diary.write').act('diary.write', { line });

      invariant(written.kind === 'done', `the write ended ${written.kind}`);

      return written.actionID;
    },
    readIn: async (round: string, request: ActivityRequest = {}) => {
      const page = await helperIn(round, 'kernel.activity').act('kernel.activity', request);

      invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

      const records = page.value.records.map((record) => record.summary?.sentence ?? null);

      return { ...page.value, records };
    },

    // A write that waits on the user's answer.
    askIn: async (round: string, line: string) => {
      const asking = await helperIn(round, 'diary.write').act('diary.write', { line });

      invariant(asking.kind === 'asked', `the write ended ${asking.kind}`);

      return asking.actionID;
    },
    readQuestionsIn: async (round: string) => {
      const listed = await helperIn(round, 'kernel.questions').act('kernel.questions', {});

      invariant(listed.kind === 'done', `the question read ended ${listed.kind}`);

      return listed.value;
    },
    readResultIn: (round: string, actionID: ActionID) =>
      helperIn(round, 'kernel.result').act('kernel.result', { actionID }),
    readAsUser: async () => {
      const page = await host.capability().act('kernel.activity', {});

      invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

      return page.value.records.map((record) => record.summary?.sentence ?? null);
    },
  };
}

test("it keeps another assignment's words from a caller granted the action list alone", async () => {
  const ctx = await setupTest();

  await ctx.writeIn('monday', 'the safe code');
  await ctx.writeIn('friday', 'water the fern');

  const page = await ctx.readIn('friday');

  expect(page.records).toStrictEqual(['Write water the fern.']);
  expect(JSON.stringify(page)).not.toContain('safe code');
});

test('it lists every action to the user without asking the gate', async () => {
  const ctx = await setupTest();

  await ctx.writeIn('monday', 'the safe code');
  await ctx.writeIn('friday', 'water the fern');

  const records = await ctx.readAsUser();

  expect(records).toStrictEqual(['Write the safe code.', 'Write water the fern.']);
  expect(ctx.asked).toHaveLength(0);
});

test('it lists every action to another caller when the host gives no gate', async () => {
  const ctx = await setupTest({ isUngated: true });

  await ctx.writeIn('monday', 'the safe code');

  const page = await ctx.readIn('friday');

  expect(page.records).toStrictEqual(['Write the safe code.']);
});

test('it fills each page from the actions the caller may see', async () => {
  const ctx = await setupTest();

  await ctx.writeIn('friday', 'one');
  await ctx.writeIn('monday', 'hidden');
  await ctx.writeIn('friday', 'two');
  await ctx.writeIn('monday', 'hidden again');

  const newest = await ctx.readIn('friday', { newestFirst: true, limit: 1 });

  invariant(newest.nextBeforeSeq !== null, 'the first page holds a record');

  const older = await ctx.readIn('friday', {
    newestFirst: true,
    limit: 1,
    beforeSeq: newest.nextBeforeSeq,
  });

  expect(newest).toMatchObject({ records: ['Write two.'], hasMore: true });
  expect(older).toMatchObject({ records: ['Write one.'], hasMore: false });
});

test('it says nothing more follows when only hidden actions do', async () => {
  const ctx = await setupTest();

  await ctx.writeIn('friday', 'one');
  await ctx.writeIn('monday', 'hidden');

  const page = await ctx.readIn('friday', { limit: 1 });

  expect(page).toMatchObject({ records: ['Write one.'], hasMore: false });
});

test('it matches no query against an action the caller may not see', async () => {
  const ctx = await setupTest();

  await ctx.writeIn('monday', 'the safe code');

  const page = await ctx.readIn('friday', { query: 'safe' });

  expect(page).toMatchObject({ records: [], hasMore: false, isStoppedEarly: false });
});

test('it finds by query an action the caller may see', async () => {
  const ctx = await setupTest();

  await ctx.writeIn('monday', 'the safe code');
  await ctx.writeIn('friday', 'a safe ladder');

  const page = await ctx.readIn('friday', { query: 'safe' });

  expect(page.records).toStrictEqual(['Write a safe ladder.']);
});

test('it lists nothing for the ID of an action the caller may not see', async () => {
  const ctx = await setupTest();
  const hidden = await ctx.writeIn('monday', 'the safe code');
  const page = await ctx.readIn('friday', { actionID: hidden });

  expect(page.records).toStrictEqual([]);
});

test('it refuses the result of a hidden action as it refuses one that does not exist', async () => {
  const ctx = await setupTest();
  const hidden = await ctx.writeIn('monday', 'the safe code');
  const read = await ctx.readResultIn('friday', hidden);
  const missing = await ctx.readResultIn('friday', toTagged<ActionID>('none'));

  invariant(read.kind === 'refused' && missing.kind === 'refused', 'both reads are refused');

  expect(read.refusal).toStrictEqual({ code: 'unknown-action' });
  expect(read.sentence).toBe(missing.sentence);
  expect(JSON.stringify(read)).not.toContain('safe code');
});

test('it gives the result of an action the caller may see', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeIn('friday', 'water the fern');
  const read = await ctx.readResultIn('friday', written);

  expect(read).toMatchObject({
    kind: 'done',
    value: { input: { kind: 'present', value: { line: 'water the fern' } } },
  });
});

test('it asks the gate with who reads and what the action refers to', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeIn('monday', 'the safe code');

  await ctx.readIn('friday');

  const [, caller, action] = ctx.asked[0] ?? [];

  expect(caller).toStrictEqual({
    actorID: 'helper',
    cause: [{ type: 'diary.round', id: 'friday' }],
  });

  expect(action).toStrictEqual({
    actionID: written,
    actorID: 'helper',
    cause: [{ type: 'diary.round', id: 'monday' }],
    reads: [],
    sources: [],
  });
});

test('it stops a gated read at its scan limit and reads on from there', async () => {
  const ctx = await setupTest();
  const wired = await ctx.host.host.readPorts((read) => Promise.resolve(read));

  await ctx.writeIn('monday', 'hidden');
  await ctx.writeIn('monday', 'hidden again');
  await ctx.writeIn('friday', 'one');

  const readFrom = (afterSeq: number) =>
    readTestKernel(ctx.host, (context, ktx) =>
      readActivityPage(context, ktx, {
        request: { afterSeq },
        readingID: toTagged<ActionID>('none'),
        scanMost: 2,
        scanBatch: 1,
        gate: {
          canRead: (_wired, _caller, action) =>
            Promise.resolve(action.cause.some((subject) => subject.id === 'friday')),
          wired,
          caller: { actorID: 'helper', cause: [] },
        },
      }),
    );

  const first = await readFrom(0);
  const second = await readFrom(first.nextAfterSeq);

  expect(first).toMatchObject({ records: [], hasMore: true, isStoppedEarly: true });
  expect(second).toMatchObject({ records: [{ operation: 'diary.write' }], hasMore: false });
});

test('it lists no open action the caller may not see', async () => {
  const ctx = await setupTest({ isAsking: true });

  await ctx.askIn('monday', 'the safe code');

  const page = await ctx.readIn('friday', { state: 'open' });

  expect(page.records).toStrictEqual([]);
});

test('it lists only the cards of actions the caller may see', async () => {
  const ctx = await setupTest({ isAsking: true });

  await ctx.askIn('monday', 'the safe code');

  const mine = await ctx.askIn('friday', 'water the fern');
  const questions = await ctx.readQuestionsIn('friday');

  expect(questions.map((question) => question.actionID)).toStrictEqual([mine]);
  expect(JSON.stringify(questions)).not.toContain('safe code');
});

test('it lists every card to the user', async () => {
  const ctx = await setupTest({ isAsking: true });

  await ctx.askIn('monday', 'the safe code');
  await ctx.askIn('friday', 'water the fern');

  const listed = await ctx.host.capability().act('kernel.questions', {});

  expect(listed).toMatchObject({ kind: 'done', value: [expect.anything(), expect.anything()] });
});
