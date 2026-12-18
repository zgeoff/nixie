import { existsSync } from 'node:fs';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { createStoreStorage, files } from '@heynixie/files';
import type { FileStorage } from '@heynixie/files';
import { buildShed } from '@heynixie/files/test-utils';
import { allowAll, startHostPlan } from '@heynixie/kernel';
import type { Clock, SubjectRef } from '@heynixie/kernel';
import { sandboxes } from '@heynixie/sandboxes';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { buildOwner } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { threads } from '@heynixie/threads';
import { buildDesk } from '@heynixie/threads/test-utils';
import invariant from 'tiny-invariant';
import { buildMill } from './build-mill.ts';

export interface StudioOptions {
  readonly path: string;
  readonly clock: Clock;

  // Left out, the bytes stay in nixie's own store.
  readonly storage?: FileStorage;
  readonly at?: (moment: string) => Promise<void>;
}

const filesOwner = buildOwner<{ files_files: { file_id: string; state: string } }>('files', []);
const YOU = { id: 'owner', label: 'you' };
const ASSISTANT = { id: 'assistant', label: 'the assistant' };

// A small distribution with files, threads and sandboxes on a store file, with every worker running.
export async function startStudio(options: StudioOptions) {
  const isNew = !existsSync(options.path);

  const opened = await openSqliteStore(options.path, {
    onCommitHookError: (error) => {
      console.error(error);
    },
  });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const heard: string[] = [];
  const shed = buildShed({ at: options.at ?? (() => Promise.resolve()) });

  const desk = buildDesk({
    model: (transcript) => {
      heard.push(transcript.at(-1) ?? '');

      return Promise.resolve({ text: 'ok' });
    },
  });

  const keeping = files({
    storage: options.storage ?? createStoreStorage(opened.store),
    userID: YOU.id,
    threadType: 'threads.thread',
    uploads: [
      {
        types: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
        maxBytes: 5 * 1024 * 1024,
        maxPerMessage: 4,
      },
      { types: ['audio/mpeg', 'audio/wav'], maxBytes: 50 * 1024 * 1024, maxPerMessage: 1 },
    ],
  });

  const threading = threads({
    actorID: ASSISTANT.id,
    userID: YOU.id,
    operationsFor: () => ['shed.paint', 'shed.look', 'mill.run'],
    exchange: { limit: 20, tells: 'home' },
    giveFiles: keeping.give,
  });

  const started = await startHostPlan(
    {
      store: opened.store,
      keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 31)),
      clock: options.clock,
      ids: {
        uuid: () => crypto.randomUUID(),
        bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
      },
      features: [shed.feature, desk.feature, buildMill()],
      services: [
        keeping,
        threading,
        sandboxes({ runtime: createFakeRuntime().runtime, onFailure: () => {} }),
      ],
      policy: allowAll,
      policyTimeoutMs: 5000,
      actors: [
        { role: YOU.id, label: YOU.label },
        { role: ASSISTANT.id, label: ASSISTANT.label },
      ],
      outbox: { get: () => threading.outbox },
      coreSubjects: [],
      bind: () => {},
    },
    {
      mode: isNew ? 'install' : 'start',
      stopTimeoutMs: 1000,
      ...(isNew
        ? {
            importedActors: [
              { role: YOU.id, ...YOU },
              { role: ASSISTANT.id, ...ASSISTANT },
            ],
          }
        : {}),
    },
  );

  invariant(started.kind === 'started', `the studio did not start: ${JSON.stringify(started)}`);

  const host = started.host;

  if (isNew) {
    await host.writePorts(async (wired) => {
      await desk.work.open(wired, { id: 'home', name: 'Home', cause: [] });
      await desk.work.open(wired, { id: 'task', name: 'Beans', cause: [], startedBy: 'home' });
    });
  }

  const capabilityOf = (actor: typeof YOU, cause: readonly SubjectRef[]) =>
    host.capabilityAllExcept(actor, [], { cause });

  return {
    host,
    heard,
    shed,

    // Every file nixie has a note of.
    readFileIDs: () =>
      opened.store.withReadTransaction(async (tx) => {
        const rows = await filesOwner
          .toTables(tx)
          .selectFrom('files_files')
          .select(['file_id', 'state'])
          .execute();

        return rows.map((row) => ({ id: row.file_id, state: row.state }));
      }),

    // What a picture was painted at, which a forget names.
    readSittingOf: (fileID: string) =>
      opened.store.withReadTransaction(async (tx) => {
        const row = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_references')
          .innerJoin('events_log', 'events_log.event_id', 'events_references.event_id')
          .select('events_references.target_id')
          .where('events_log.subject_id', '=', fileID)
          .where('events_references.role', '=', 'copies')
          .executeTakeFirstOrThrow();

        return row.target_id;
      }),
    store: opened.store,
    files: keeping,
    you: (cause: readonly SubjectRef[] = []) => capabilityOf(YOU, cause),
    inThread: (threadID: string, operation: string, input: unknown) =>
      capabilityOf(ASSISTANT, [{ type: 'threads.thread', id: threadID }]).actUnchecked(
        operation,
        input,
        {},
      ),

    // The user, writing from one of their sessions.
    tell: (threadID: string, session: readonly SubjectRef[], text: string, fileIDs: string[]) =>
      host.writePorts((wired) =>
        desk.threads.deliver(wired, threadID, 'text', {
          key: text,
          value: { text, files: fileIDs },
          copies: [],
          wake: true,
          from: { action: { id: `post-${text}`, actor: YOU, cause: session } },
        }),
      ),

    // One thread, writing to another.
    pass: (from: string, to: string, text: string, fileIDs: string[]) =>
      host.writePorts((wired) =>
        desk.threads.deliver(wired, to, 'text', {
          key: text,
          value: { text, files: fileIDs },
          copies: [],
          wake: true,
          from: { thread: from },
        }),
      ),
  };
}
