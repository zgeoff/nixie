import { onTestFinished } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeErasureRunner } from '@heynixie/log/erasure';
import { pauseNixieInTransaction } from '@heynixie/log/pause';
import type { Log } from '@heynixie/log/records';
import { logProjections, withWriteTransaction, writeRecords } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import {
  buildTestErasable,
  buildTestErasureEffects,
  readTestRecordRows,
  startTestWriter,
} from '@heynixie/log/test-utils';
import { buildReminderHash, remindersProjections, writeReminderSet } from '@heynixie/reminders';
import type { TasksContext } from '@heynixie/tasks/task';
import { createConversationTask, tasksProjections } from '@heynixie/tasks/task';
import {
  buildTestDefinitionStore,
  buildTestRunSettings,
  buildTestTaskRunners,
} from '@heynixie/tasks/test-utils';
import { buildInstantKey } from '@heynixie/triggers/schedule';
import {
  buildReminderTriggerID,
  deliverTriggerBatch,
  triggersProjections,
} from '@heynixie/triggers/source';
import type { TriggerCoreContext } from '@heynixie/triggers/source';
import { buildTestTriggerCore } from '@heynixie/triggers/test-utils';
import type { FakeClock } from '@zgeoff/testing/clock';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { readSourceFingerprint } from '../takeover/read-source-fingerprint';
import type { SourceFingerprint } from '../types';

export interface TestReminder {
  readonly reminderID: string;
  readonly definitionID: string;
  readonly hash: string;
  readonly at: string;

  // v1's own dedupe key for the reminder's one slot
  readonly key: string;
}

export interface TestSource {
  // the v1 data folder, which a v1 writer holds until stop
  readonly sourceDir: string;

  // where a takeover puts the working copy; nothing exists there yet
  readonly dataDir: string;

  // the deployment key of the source, and a valid key that is not it
  readonly keyFile: string;
  readonly otherKeyFile: string;

  readonly writer: Writer;
  readonly log: Log;
  readonly clock: FakeClock;
  readonly context: TasksContext;
  readonly core: TriggerCoreContext;

  readonly setReminder: (note: string, at: string) => Promise<TestReminder>;

  // fires the reminder through v1's own trigger delivery, as v1's schedule source would
  readonly fire: (reminder: TestReminder) => Promise<void>;

  // writes one sealed owner message, and returns its sequence
  readonly writeSealedMessage: (text: string) => Promise<number>;

  // writes one sealed owner message per text, in one transaction
  readonly writeSealedMessages: (texts: readonly string[]) => Promise<void>;

  // pauses nixie as the owner does, which holds v1's reminders back
  readonly pause: () => Promise<void>;

  // begins forgetting one sealed record through v1's own erasure runner and leaves the erasure
  // open, as a v1 that stops before the erasure finishes does
  readonly beginForget: (sequence: number) => Promise<void>;

  // forgets one sealed record through v1's own erasure runner, to the end
  readonly forget: (sequence: number) => Promise<void>;

  // stops the v1 writer, as a clean v1 stop does
  readonly stop: () => Promise<void>;

  // the fingerprint of the stopped source, as the operator takes it
  readonly readFingerprint: () => Promise<SourceFingerprint>;
}

// A v1 data folder written by v1's own log, tasks, triggers and reminders code, under a deployment
// key the test knows, with the conversation task in place. The clock starts at 2027-03-09 00:00 UTC.
export async function startTestSource(): Promise<TestSource> {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const root = await mkdtemp(join(tmpdir(), 'nixie-handoff-'));

  stack.defer(() => rm(root, { recursive: true, force: true }));

  const sourceDir = join(root, 'v1');

  await mkdir(sourceDir);

  const keyFile = join(root, 'deployment_key');
  const otherKeyFile = join(root, 'other_key');
  const keyBytes = crypto.getRandomValues(new Uint8Array(32));
  const otherKeyBytes = crypto.getRandomValues(new Uint8Array(32));

  await writeFile(keyFile, Buffer.from(keyBytes).toString('base64'));
  await writeFile(otherKeyFile, Buffer.from(otherKeyBytes).toString('base64'));

  const clock = createFakeClock({ startMs: Date.parse('2027-03-09T00:00:00Z') });

  const writer = await startTestWriter({ dataDir: sourceDir, clock });

  stack.defer(() => writer.stop());

  const deploymentKey = await crypto.subtle.importKey('raw', keyBytes, 'AES-KW', false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const log: Log = {
    writer,
    deploymentKey,
    projections: [
      ...logProjections,
      ...tasksProjections,
      ...triggersProjections,
      ...remindersProjections,
    ],
  };

  const definitionStore = buildTestDefinitionStore();

  const context: TasksContext = {
    log,
    clock,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    runSettings: buildTestRunSettings(),
    runners: buildTestTaskRunners(),
    readDefinitionVersion: definitionStore.readDefinitionVersion,
    readDefinitionRunPolicy: definitionStore.readDefinitionRunPolicy,
    readDefinitionNextFire: definitionStore.readDefinitionNextFire,
  };

  await createConversationTask(context);

  const core = buildTestTriggerCore(context);

  return {
    sourceDir,
    dataDir: join(root, 'v2'),
    keyFile,
    otherKeyFile,
    writer,
    log,
    clock,
    context,
    core,
    setReminder: async (note, at) => {
      const version = { name: 'Reminder', note, trigger: { at } };

      const written = await withWriteTransaction(writer, (tx) =>
        writeReminderSet(tx, context, { ...version, origin: 'conversation' }),
      );

      const definitionID = buildReminderTriggerID(written.reminderID);

      return {
        reminderID: written.reminderID,
        definitionID,
        hash: buildReminderHash(version),
        at,
        key: buildInstantKey(definitionID, Date.parse(at)),
      };
    },
    fire: async (reminder) => {
      await deliverTriggerBatch(core, 'schedule', {
        cursor: null,
        events: [
          {
            definitionID: reminder.definitionID,
            definitionHash: reminder.hash,
            kind: 'at',
            dedupeKey: reminder.key,
            scheduledFor: reminder.at,
            occurredAt: reminder.at,
            missed: [],
            missedCount: 0,
            payload: null,
          },
        ],
      });
    },
    writeSealedMessage: async (text) => {
      const [record] = await writeRecords(log, [
        {
          kind: 'owner_message',
          definitions: { snapshotHash: 'sha256:test' },
          thread: 'conversation',
          contentSource: 'owner',
          erasable: { text },
        },
      ]);

      invariant(record !== undefined);

      return record.sequence;
    },
    pause: () =>
      withWriteTransaction(writer, (tx) =>
        pauseNixieInTransaction(tx, log, {
          cause: 'owner',
          recoveryID: null,
          by: 'session-a',
          definitions: { snapshotHash: 'sha256:test' },
        }),
      ),
    writeSealedMessages: async (texts) => {
      await writeRecords(
        log,
        texts.map((text) => ({
          kind: 'owner_message',
          definitions: { snapshotHash: 'sha256:test' },
          thread: 'conversation',
          contentSource: 'owner',
          erasable: { text },
        })),
      );
    },
    beginForget: async (sequence) => {
      const handle = await registerForget(log, writer, sequence);

      await handle.begin({ id: String(sequence) }, { by: 'user' });
    },
    forget: async (sequence) => {
      const handle = await registerForget(log, writer, sequence);

      await handle.begin({ id: String(sequence) }, { by: 'user' });
      await handle.finish(String(sequence));
    },
    stop: () => writer.stop(),
    readFingerprint: async () => {
      const read = await readSourceFingerprint(sourceDir);

      invariant(read.kind === 'read', `the source has no fingerprint: ${JSON.stringify(read)}`);

      return read.fingerprint;
    },
  };
}

async function registerForget(log: Log, writer: Writer, sequence: number) {
  const rows = await readTestRecordRows(writer);

  const keyID = rows.find((row) => row.sequence === sequence)?.key_id;

  invariant(typeof keyID === 'string', `the record ${String(sequence)} has no key`);

  const runner = makeErasureRunner({
    log,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    effects: buildTestErasureEffects().effects,
  });

  return runner.register(
    buildTestErasable({
      kind: 'record',
      childKind: 'image',
      events: [],
      targets: [{ id: String(sequence), keyIDs: [keyID], childIDs: [] }],
    }),
  );
}
