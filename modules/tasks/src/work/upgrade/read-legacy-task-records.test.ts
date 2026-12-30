import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { TASK_KINDS } from '../constants.ts';
import { createLegacyTasks } from '../create-legacy-tasks.ts';
import { buildMockDefinition } from '../test-utils/build-mock-definition.ts';
import { readLegacyTaskRecords } from './read-legacy-task-records.ts';
import type { HistoryImport } from './types.ts';
import { writeConvertedHistory } from './write-converted-history.ts';

async function setupTest() {
  const legacy = createLegacyTasks(() => Promise.resolve(), true);

  expect(Object.keys(legacy.feature.operations)).toStrictEqual([]);
  expect(legacy.feature.workers ?? []).toStrictEqual([]);
  expect(legacy.feature.uses).toStrictEqual([]);

  const host = await startTestHost({ features: [legacy.feature] });

  const feature = legacy.feature;

  return { host, feature };
}

test('it reads the original inbox and each run with its existing references', async () => {
  const ctx = await setupTest();

  const definition = { ...buildMockDefinition(), startsOn: 'time.at' };

  const created = await ctx.host.write(ctx.feature, async (tx) => {
    const subject = tx.newSubject('tasks.task');

    const made = await tx.append({
      kind: TASK_KINDS.created,
      subject,
      clear: { isOngoing: true, definition, startedBy: null },
      payload: {
        name: 'Seedlings',
        brief: 'Check the tray.',
        when: { on: 'time.at', match: { at: 5000 } },
      },
    });

    await tx.append({
      kind: TASK_KINDS.changed,
      subject,
      clear: { fields: ['when'], definition, covered: null },
      payload: {
        name: 'Seedlings',
        brief: 'Check the tray.',
        when: { on: 'time.at', match: { at: 9000 } },
      },
    });

    const run = tx.newSubject('tasks.run');
    const inboxID = `tasks/${subject.id}`;

    await tx.append({
      kind: TASK_KINDS.runOpened,
      subject: run,
      clear: { taskID: subject.id, threadID: inboxID, startedBy: null },
    });

    return { id: subject.id, setter: made.actorID, runID: run.id, inboxID };
  });

  const result = await ctx.host.read(ctx.feature, readLegacyTaskRecords);

  expect(result).toStrictEqual({
    records: [
      {
        id: created.id,
        state: 'open',
        endingEventID: null,
        waitBreak: null,
        createdAtMs: expect.any(Number),
        createdSeq: 1,
        briefPosition: { seq: 1, atMs: 0 },
        definitionEventID: expect.any(String),
        isErased: false,
        words: {
          name: 'Seedlings',
          brief: 'Check the tray.',
          when: { on: 'time.at', match: { at: 9000 } },
        },
        model: definition.model,
        setByActorID: created.setter,
        authorActorID: created.setter,
        startedByID: null,
        continuingInboxID: created.inboxID,
        waitIDs: [],
        kept: [],
        runs: [
          {
            id: created.runID,
            inboxID: created.inboxID,
            definitionEventID: expect.any(String),
            model: definition.model,
            openedSeq: expect.any(Number),
            openedAtMs: expect.any(Number),
            startedOn: null,
            dueAtMs: null,
            isLate: false,
            transcriptErased: false,
            replyEventID: null,
            reportEventID: null,
            failureEventID: null,
            reply: null,
            report: null,
            failure: null,
          },
        ],
      },
    ],
    pendingErasure: [],
  });
});

test('#writeConvertedHistory leaves erased inboxes and already delivered posts out of the new event destination', async () => {
  const ctx = await setupTest();

  const created = await ctx.host.write(ctx.feature, async (tx) => {
    const subject = tx.newSubject('tasks.task');
    const definition = { ...buildMockDefinition(), startsOn: 'conversation.quiet' };

    const source = await tx.append({
      kind: TASK_KINDS.created,
      subject,
      clear: { isOngoing: false, definition, startedBy: null },
      payload: { name: 'Pottery kiln', brief: 'Check the vent.', when: null },
    });

    const run = tx.newSubject('tasks.run');

    await tx.append({
      kind: TASK_KINDS.runOpened,
      subject: run,
      clear: { taskID: subject.id, threadID: 'previous-inbox', startedBy: null },
    });

    await tx.append({
      kind: TASK_KINDS.transcriptQueued,
      subject: run,
      clear: { threadID: 'previous-inbox' },
    });

    const written = {
      kind: TASK_KINDS.messageKept,
      subject,
      clear: { from: null, by: 'user', threadID: null, actionID: null },
    } as const;

    const delivered = await tx.append({ ...written, payload: { text: 'Check the latch.' } });
    const retained = await tx.append({ ...written, payload: { text: 'Check the cones.' } });

    return { source, delivered, retained };
  });

  const inputs: HistoryImport[] = [];
  const verifiedInboxes: (readonly string[])[] = [];

  const result = await ctx.host.write(ctx.feature, async (tx) => {
    const source = await readLegacyTaskRecords(tx);

    const [task] = source.records;

    expect(task).toBeDefined();

    if (task === undefined) {
      throw new Error('expected the source task');
    }

    return writeConvertedHistory(
      tx.wired,
      {
        task,
        identity: { agentID: 'original', actorID: 'assistant', userID: created.source.actorID },
        opensEventDestination: true,
        sources: {
          pendingErasure: source.pendingErasure,
          recoveredErasure: new Set(),
          readDeliveries: (_wired, query) => {
            verifiedInboxes.push(query.inboxIDs);

            return Promise.resolve(
              new Set(query.keys.filter((key) => key === `kept/${created.delivered.eventID}`)),
            );
          },
        },
      },
      {
        pickPosition: () => null,
        writeHistory: (_wired, input) => {
          inputs.push(input);

          return Promise.resolve({ inboxID: 'new-inbox', threadID: 'new-thread' });
        },
      },
    );
  });

  expect(verifiedInboxes).toStrictEqual([['previous-inbox']]);

  expect(result).toStrictEqual({
    originals: new Map(),
    created: { inboxID: 'new-inbox', threadID: 'new-thread' },
  });

  expect(inputs).toMatchObject([
    {
      originalInboxID: null,
      entries: [
        { eventID: created.source.eventID, field: 'brief', author: { kind: 'user' } },
        { eventID: created.retained.eventID, field: 'text' },
      ],
    },
  ]);
});
