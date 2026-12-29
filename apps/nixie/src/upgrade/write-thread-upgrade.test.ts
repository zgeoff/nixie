import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ModelRequest } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { LEGACY_THREADS_CONVERTED } from '@heynixie/conversation';
import { EVENTS_OWNER, openEventLog } from '@heynixie/events';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { field, openInstallation } from '@heynixie/kernel';
import { manualClock, startManualHost } from '@heynixie/kernel/test-utils';
import {
  openInstalledStore,
  openRootKeyRing,
  restoreBackup,
  writeBackup,
} from '@heynixie/store-sqlite';
import {
  openInlineStore,
  readTableRows,
  throwHookFailure,
} from '@heynixie/store-sqlite/test-utils';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNixie } from '../start/build-nixie.ts';
import { NIXIE_ROLES } from '../start/constants.ts';
import { openPublicNetwork } from '../start/open-nixie-host.ts';
import { startHeldHost, startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { buildScriptedModels } from '../test-utils/build-scripted-models.ts';
import { copyThreadUpgradeStore } from '../test-utils/copy-thread-upgrade-store.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { readThreadUpgradeInventory } from '../test-utils/read-thread-upgrade-inventory.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import type { InstalledStore } from '../test-utils/write-installed-store.ts';
import { readNeedsThreadUpgrade } from './read-needs-thread-upgrade.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-thread-cutover-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const clock = manualClock(1_772_445_760_001);
  const deps = { clock, ids: systemIDs, log: throwHookFailure };
  const scripted = buildScriptedProvider();
  const modelRequests: { readonly request: ModelRequest; readonly effort: string }[] = [];

  const startWithModel = async (files: InstalledStore) => {
    const started = await startInlineNixie(
      { ...files, homeZone: 'UTC' },
      {
        ...deps,
        model: {
          ...buildScriptedModels(),
          harness: (profile) => ({
            stream: (request, signal) => {
              modelRequests.push({ request, effort: profile.effort });

              return scripted.provider.stream(request, signal);
            },
          }),
        },
      },
    );

    invariant(started.kind === 'started', () => JSON.stringify(started));

    stack.defer(async () => {
      await started.nixie.stop({ graceMs: 0 });
    });

    return started.nixie;
  };

  const cut = new Set<string>();

  const startWithSendsHeld = async (
    files: Awaited<ReturnType<typeof copyThreadUpgradeStore>>,
    leaveOut?: string,
  ) => {
    const opened = openRootKeyRing(files.rootKeyPath);

    invariant(opened.kind === 'opened', 'the fixture root key opens');

    const original = await openInlineStore(files.dataPath, deps);

    const store = {
      ...original,
      withWriteTransaction: <Value>(
        work: Parameters<typeof original.withWriteTransaction<Value>>[0],
      ) =>
        original.withWriteTransaction(async (tx) => {
          if (cut.size === 0) {
            return work(tx);
          }

          const db = EVENTS_OWNER.toTables(tx);

          const before = await db
            .selectFrom('events_log')
            .select('seq')
            .orderBy('seq', 'desc')
            .executeTakeFirstOrThrow();

          const result = await work(tx);

          const appended = await db
            .selectFrom('events_log')
            .select('kind')
            .where('kind', 'in', [...cut])
            .where('seq', '>', before.seq)
            .executeTakeFirst();

          if (appended !== undefined) {
            cut.delete(appended.kind);
            throw new Error('cut the delivery before commit');
          }

          return result;
        }),
    };

    stack.defer(() => store.close());

    const threadUpgrade = await store.withReadTransaction(readNeedsThreadUpgrade);

    const installation = await openInstallation(store, {
      ...opened,
      ...deps,
      roles: NIXIE_ROLES,
      beforeUpgrade: null,
      endUpgrade: null,
    });

    invariant(installation.kind === 'opened', 'the legacy fixture is installed');

    const nixie = buildNixie(installation.actors, {
      ...deps,
      threadUpgrade,
      homeZone: 'UTC',
    });

    stack.defer(() => nixie.built.search.close());

    const table = nixie.capabilities;
    const own = `${leaveOut}.`;

    const capabilities = {
      ...table,
      rows: table.rows.filter((row) => !row.startsWith(own)),
      for: (caller: Parameters<typeof table.for>[0]) =>
        table.for(caller).filter((operation) => !operation.startsWith(own)),
      forKind: (kind: string) =>
        table.forKind(kind).filter((operation) => !operation.startsWith(own)),
    };

    const plan = {
      ...nixie.plan,
      features: nixie.plan.features.filter((feature) => feature.name !== leaveOut),
      capabilities,
    };

    const started = await startManualHost(installation, plan, 'held');

    invariant(started.kind === 'started', () => JSON.stringify(started));

    stack.defer(async () => {
      await started.host.stop({ graceMs: 0 });
    });

    return {
      ...started,
      you: started.host.capability(installation.actors.owner, ['threads.list-waits']),
      readMembership: (inboxID: string) =>
        started.host.readPorts((wired) =>
          nixie.built.assistant.readParticipation(wired, inboxID, 'historical'),
        ),
      stopInboxTriggers: (inboxID: string) =>
        started.host.writePorts((wired) =>
          nixie.built.assistant.threads.stopTriggersForInbox(wired, inboxID),
        ),
    };
  };

  return {
    folder,
    deps,
    scripted,
    modelRequests,
    startWithModel,
    startWithSendsHeld,
    cutCommitOn: (...kinds: readonly string[]) => {
      for (const kind of kinds) {
        cut.add(kind);
      }
    },
  };
}

test('it refuses to start the upgrade with unsettled work and leaves the old database intact', async () => {
  const ctx = await setupTest();
  const files = await copyThreadUpgradeStore(ctx.folder);
  const before = await Bun.file(files.dataPath).bytes();
  const result = await startNixieHost({ ...files, homeZone: 'UTC' }, ctx.deps);

  if (result.kind === 'started') {
    await result.nixie.stop({ graceMs: 0 });
  }

  expect({ result, bytes: await Bun.file(files.dataPath).bytes() }).toStrictEqual({
    result: {
      kind: 'refused',
      reason: 'unsettled-work',
      detail: expect.stringContaining('Pending approvals: 3. Running scripts: 1.'),
    },
    bytes: before,
  });
});

test('it converts a restored old installation once and keeps the restored store held across two rebuilds', async () => {
  const ctx = await setupTest();
  const original = await copyThreadUpgradeStore(ctx.folder, 'settled');

  const before = readThreadUpgradeInventory(original.dataPath);
  const backup = join(ctx.folder, 'backup');

  const opened = await openInstalledStore(original, ctx.deps);

  invariant(opened.kind === 'opened', 'the old store opens to take a backup');

  try {
    await writeBackup(opened.store, { ...original, ...ctx.deps, folder: backup, filesDir: null });
  } finally {
    await opened.store.close();
  }

  const files = {
    dataPath: join(ctx.folder, 'restored.db'),
    rootKeyPath: original.rootKeyPath,
  };

  await restoreBackup({
    ...files,
    ...ctx.deps,
    from: backup,
    filesDir: null,
    isConfirmed: true,
    warn: () => {},
  });

  const first = await startInlineNixie({ ...files, homeZone: 'UTC' }, ctx.deps);

  invariant(first.kind === 'started', () => JSON.stringify(first));

  const schedules = await first.nixie.you.act('conversation.list-schedules', {});
  const wakeLimit = await first.nixie.you.act('conversation.read-wake-limit', {});
  const reminders = await first.nixie.you.act('reminders.list', {});

  await first.nixie.stop({ graceMs: 0 });

  const converted = readThreadUpgradeInventory(files.dataPath);

  invariant(reminders.kind === 'done', 'the saved reminders are readable on the ordinary route');

  expect(
    reminders.value.reminders.map((reminder) => ({
      threadID: reminder.threadID,
      nextAtMs: reminder.nextAtMs,
      hasAgent: Object.hasOwn(reminder, 'agentID'),
    })),
  ).toStrictEqual([
    {
      threadID: 'tasks/f61ff629-eb50-4ce1-9b14-54eaa921d693',
      nextAtMs: Date.parse('2026-03-02T17:00:00.000Z'),
      hasAgent: false,
    },
    {
      threadID: 'conversation',
      nextAtMs: Date.parse('2026-03-02T15:00:00.000Z'),
      hasAgent: false,
    },
    {
      threadID: 'conversation',
      nextAtMs: Date.parse('2026-03-03T05:00:00.000Z'),
      hasAgent: false,
    },
  ]);

  invariant(schedules.kind === 'done', 'the saved schedules are readable on the ordinary route');

  expect(
    schedules.value.items.map((schedule) => ({
      author: schedule.author.kind,
      setBy: schedule.setBy.kind,
      origin: schedule.originThreadID,
    })),
  ).toStrictEqual([
    { author: 'user', setBy: 'user', origin: null },
    { author: 'user', setBy: 'user', origin: null },
  ]);

  invariant(wakeLimit.kind === 'done', 'the imported wake limit is readable');

  expect(wakeLimit.value).toStrictEqual({ times: 12, isDamaged: false });

  for (let rebuilt = 0; rebuilt < 2; rebuilt += 1) {
    const held = await openInstalledStore(files, ctx.deps);

    invariant(held.kind === 'opened', 'the converted store opens to mark projections stale');

    try {
      await seedStaleProjections(held.store);
    } finally {
      await held.store.close();
    }

    const restarted = await startInlineNixie({ ...files, homeZone: 'UTC' }, ctx.deps);

    invariant(restarted.kind === 'started', () => JSON.stringify(restarted));

    const status = await restarted.nixie.you.act('kernel.status', {});

    invariant(
      status.kind === 'done' && status.value.holds.length > 0,
      'workers are still held on the restored installation',
    );

    await restarted.nixie.stop({ graceMs: 0 });
  }

  const rebuilt = readThreadUpgradeInventory(files.dataPath);

  expect({
    marker: rebuilt.eventCounts[LEGACY_THREADS_CONVERTED],
    schedules: rebuilt.eventCounts['conversation.schedule-set'],
    trigger: rebuilt.eventCounts['threads.wait-imported'],
    boundReminders: rebuilt.eventCounts['reminders.destination-imported'],
    archivedRules: rebuilt.eventCounts['rules.rule-archived'],
    reminders: rebuilt.reminders,
    history: rebuilt.threads,
    actors: rebuilt.actors,
    modelRequests: rebuilt.modelRequests,
    sends: rebuilt.sends,
    restarts: rebuilt.eventCounts['kernel.restored'],
  }).toStrictEqual({
    marker: 1,
    schedules: 2,
    trigger: 1,
    boundReminders: 2,
    archivedRules: 1,
    reminders: converted.reminders,
    history: converted.threads,
    actors: before.actors,
    modelRequests: before.modelRequests,
    sends: converted.sends,
    restarts: 1,
  });
});

test('it inspects the original requests behind adopted task replies', async () => {
  const ctx = await setupTest();
  const files = await copyThreadUpgradeStore(ctx.folder, 'settled');

  const runs = readTableRows(files.dataPath, 'tasks_runs');

  const inboxes = new Set(runs.map((run) => run['thread_id']));

  const replyRecord = z.object({
    turnID: z.string(),
    requestID: z.string(),
    reply: z.object({ id: z.string() }).optional(),
  });

  const replies = readTableRows(files.dataPath, 'agent_records')
    .filter((row) => row['kind'] === 'agent.message' && inboxes.has(row['thread_id']))
    .flatMap((row) => {
      const clear = replyRecord.parse(JSON.parse(String(row['clear_json'])));

      return clear.reply === undefined
        ? []
        : [{ messageID: clear.reply.id, turnID: clear.turnID, requestID: clear.requestID }];
    });

  const reports = readTableRows(files.dataPath, 'threads_messages')
    .filter((row) => row['type'] === 'tasks.report')
    .map((row) => field.id('conversation.message').parse(row['message_id']));

  const started = await startInlineNixie({ ...files, homeZone: 'UTC' }, ctx.deps);

  invariant(started.kind === 'started');

  try {
    const inspect = (messageID: string) =>
      started.nixie.you.act('models.inspect-reply', {
        messageID: field.id('conversation.message').parse(messageID),
      });

    const inspected = await Promise.all(replies.map((original) => inspect(original.messageID)));
    const unlinked = await Promise.all(reports.map((messageID) => inspect(messageID)));

    expect({ count: replies.length, inspected, unlinked }).toStrictEqual({
      count: 4,
      inspected: replies.map((original) =>
        expect.objectContaining({
          kind: 'done',
          value: expect.objectContaining({
            turnID: original.turnID,
            requestID: original.requestID,
            source: expect.stringMatching(/^(?!copy$)/u),
          }),
        }),
      ),
      unlinked: Array.from({ length: 3 }, () =>
        expect.objectContaining({ kind: 'refused', refusal: { kind: 'unavailable' } }),
      ),
    });
  } finally {
    await started.nixie.stop({ graceMs: 0 });
  }
});

test.each([false, true])(
  'it follows a recorded task report link after upgrade when its reply is present (erased: %s)',
  async (eraseReply) => {
    const ctx = await setupTest();
    const files = await copyThreadUpgradeStore(ctx.folder, 'settled');

    const messages = readTableRows(files.dataPath, 'threads_messages');
    const report = messages.find((message) => message['type'] === 'tasks.report');

    const reply = messages.find(
      (message) => message['thread_id'] === report?.['from_id'] && message['from_kind'] === 'self',
    );

    const reportEventID = report?.['event_id'];
    const replyID = reply?.['message_id'];

    invariant(typeof reportEventID === 'string' && typeof replyID === 'string');

    const opened = await openInstalledStore(files, ctx.deps);

    invariant(opened.kind === 'opened');

    const linkedID = systemIDs.uuid();

    const log = openEventLog({
      keyRing: opened.keyRing,
      ids: systemIDs,
      inMemory: [],
      projections: [
        {
          owner: 'threads',
          projections: [
            {
              owner: 'threads',
              name: 'legacy-report-test-seed',
              version: 1,
              kinds: ['threads.delivered'],
              mustForget: false,
              reset: async () => {},
              apply: async () => {},
              forget: async () => {},
            },
          ],
        },
      ],
    });

    try {
      await opened.store.withWriteTransaction(async (tx) => {
        const envelope = await log.readEnvelope(tx, reportEventID);

        invariant(envelope !== null);

        await log.append(tx, {
          eventID: systemIDs.uuid(),
          atMs: ctx.deps.clock.now(),
          actorID: envelope.actorID,
          kind: 'threads.delivered',
          subject: { type: 'threads.message', id: linkedID },
          clear: { ...envelope.clear, keyDigest: 'linked-task-report-test' },
          payload: {
            type: 'tasks.report',
            value: {
              name: 'Garden check',
              text: 'The new leaves are green.',
              replyMessageID: replyID,
            },
          },
        });

        if (eraseReply) {
          await log.erase(
            tx,
            { subject: { type: 'threads.message', id: replyID } },
            { actorID: envelope.actorID, atMs: ctx.deps.clock.now() },
          );
        }
      });

      await seedStaleProjections(opened.store);
    } finally {
      await opened.store.close();
    }

    const started = await startInlineNixie({ ...files, homeZone: 'UTC' }, ctx.deps);

    invariant(started.kind === 'started');

    try {
      const inspect = (id: string) =>
        started.nixie.you.act('models.inspect-reply', {
          messageID: field.id('conversation.message').parse(id),
        });

      const native = await inspect(replyID);
      const linked = await inspect(linkedID);

      const expected = eraseReply
        ? expect.objectContaining({ kind: 'refused', refusal: { kind: 'unavailable' } })
        : expect.objectContaining({ kind: 'done' });

      expect({ native, linked }).toStrictEqual({
        native: expected,
        linked: eraseReply
          ? expected
          : expect.objectContaining({
              kind: 'done',
              value: native.kind === 'done' ? native.value : null,
            }),
      });
    } finally {
      await started.nixie.stop({ graceMs: 0 });
    }
  },
);

test.each([
  { alias: 'detailed', effort: 'high' },
  { alias: 'removed', effort: 'medium' },
])('it runs a converted thread after two rebuilds with legacy model $alias', async (example) => {
  const ctx = await setupTest();
  const files = await copyThreadUpgradeStore(ctx.folder, 'settled');

  const before = readThreadUpgradeInventory(files.dataPath);
  const task = before.tasks.find((row) => row['is_ongoing'] === 1);
  const inboxID = task?.['thread_id'];
  const definitionID = task?.['definition_event_id'];
  const choicesID = before.modelSettings.find((row) => row['key'] === 'choices')?.['event_id'];

  invariant(typeof inboxID === 'string' && typeof definitionID === 'string');
  invariant(typeof choicesID === 'string', 'the old store has saved choices');

  const opened = await openInstalledStore(files, ctx.deps);

  invariant(opened.kind === 'opened', 'the old store opens to add a model choice');

  const log = openEventLog({
    keyRing: opened.keyRing,
    ids: systemIDs,
    inMemory: [],
    projections: ['tasks', 'models'].map((owner) => ({
      owner,
      projections: [
        {
          owner,
          name: 'legacy-model-test-seed',
          version: 1,
          kinds: owner === 'tasks' ? ['tasks.changed'] : ['models.settings-changed'],
          mustForget: false,
          reset: async () => {},
          apply: async () => {},
          forget: async () => {},
        },
      ],
    })),
  });

  try {
    // The retired operations are gone, so append the events they would have written.
    await opened.store.withWriteTransaction(async (tx) => {
      const taskEvent = await log.readEnvelope(tx, definitionID);
      const words = await log.readPayload(tx, definitionID);
      const settings = await log.readEnvelope(tx, choicesID);
      const values = await log.readPayload(tx, choicesID);

      invariant(taskEvent !== null && words.kind === 'present');
      invariant(settings !== null && values.kind === 'present');

      const definition = taskEvent.clear['definition'];
      const audit = settings.clear['settings'];
      const patch = values.payload['values'];

      invariant(isRecord(definition) && isRecord(patch) && isRecord(patch['choices']));
      invariant(isRecord(audit) && typeof audit['version'] === 'number');

      await log.append(tx, {
        eventID: systemIDs.uuid(),
        atMs: ctx.deps.clock.now(),
        actorID: taskEvent.actorID,
        kind: 'tasks.changed',
        subject: taskEvent.subject,
        clear: {
          fields: ['model'],
          definition: { ...definition, model: example.alias },
          covered: null,
        },
        payload: { ...words.payload, model: example.alias },
      });

      await log.append(tx, {
        eventID: systemIDs.uuid(),
        atMs: ctx.deps.clock.now(),
        actorID: settings.actorID,
        kind: 'models.settings-changed',
        subject: settings.subject,
        clear: { settings: { version: audit['version'] + 1, keys: ['choices'] } },
        payload: {
          values: {
            choices: {
              ...patch['choices'],
              taskModels: {
                detailed: {
                  choice: { provider: 'home', model: 'orchard-large', effort: 'high' },
                  about: 'For detailed inventories.',
                },
              },
            },
          },
        },
      });
    });

    await seedStaleProjections(opened.store);
  } finally {
    await opened.store.close();
  }

  const message = 'Count the crates on the north shelf.';

  const isNewMessage = (request: ModelRequest) =>
    JSON.stringify(request.messages).includes(message);

  const reply = ctx.scripted.hold({
    text: 'The north shelf has four crates.',
    when: isNewMessage,
  });

  const readModels = async (nixie: Awaited<ReturnType<typeof ctx.startWithModel>>) => {
    const read = await nixie.you.act('models.read', {});

    invariant(read.kind === 'done', 'the owner can read the current model settings');

    return read.value.agentModels;
  };

  const restartWithRebuild = async (nixie: Awaited<ReturnType<typeof ctx.startWithModel>>) => {
    await nixie.stop({ graceMs: 0 });

    const stale = await openInlineStore(files.dataPath, ctx.deps);

    try {
      await seedStaleProjections(stale);
    } finally {
      await stale.close();
    }

    return ctx.startWithModel(files);
  };

  const initial = await ctx.startWithModel(files);
  const initialModels = await readModels(initial);
  const firstRebuild = await restartWithRebuild(initial);
  const firstModels = await readModels(firstRebuild);
  const nixie = await restartWithRebuild(firstRebuild);
  const secondModels = await readModels(nixie);
  const offered = await nixie.host.readPorts((wired) => nixie.you.listOffered(wired));
  const listed = await nixie.you.act('conversation.list', {});

  invariant(listed.kind === 'done', 'the owner can list converted threads');

  const thread = listed.value.items.find((entry) =>
    entry.participants.some((participant) => participant.inboxID === inboxID),
  );

  invariant(thread !== undefined, 'the converted thread keeps its old inbox');

  const posted = await nixie.you.act('conversation.send', {
    threadID: field.id('conversation.thread').parse(thread.threadID),
    message,
    membershipVersion: thread.membershipVersion,
  });

  invariant(posted.kind === 'done', () => JSON.stringify(posted));

  await reply.entered;

  reply.release();

  expect({
    settings: [initialModels, firstModels, secondModels].map((models) => ({
      names: Object.keys(models),
      effort: models['detailed']?.choice.effort,
      waiting: models['detailed']?.waiting,
    })),
    sentEfforts: ctx.modelRequests
      .filter((item) => isNewMessage(item.request))
      .map((item) => item.effort),
    legacyOperations: offered.filter((entry) => entry.operation.startsWith('tasks.')),
  }).toStrictEqual({
    settings: Array.from({ length: 3 }, () => ({
      names: ['detailed'],
      effort: 'high',
      waiting: null,
    })),
    sentEfforts: [example.effort],
    legacyOperations: [],
  });
});

test('it uses the persistent default model and agent on a fresh installation after restart', async () => {
  const ctx = await setupTest();
  const files = await writeInstalledStore(ctx.folder);

  const reply = ctx.scripted.hold({ text: 'The blue cabinet is empty.' });

  const initial = await ctx.startWithModel(files);
  const agents = await initial.you.act('agents.list', {});

  const chosen = await initial.you.act('models.choose', {
    conversation: { provider: 'home', model: 'orchard-large', effort: 'high' },
  });

  invariant(agents.kind === 'done' && agents.value.defaultAgentID !== null);
  invariant(chosen.kind === 'done', () => JSON.stringify(chosen));

  await initial.stop({ graceMs: 0 });

  const restarted = await ctx.startWithModel(files);

  const opened = await restarted.you.act('conversation.create-thread', {
    message: 'Is the blue cabinet empty?',
  });

  invariant(opened.kind === 'done', () => JSON.stringify(opened));

  await reply.entered;

  reply.release();

  const thread = await restarted.you.act('conversation.read-thread', {
    threadID: field.id('conversation.thread').parse(opened.value.threadID),
  });

  invariant(thread.kind === 'done', 'the owner can read the new thread');

  expect({
    agents: thread.value.thread.participants.map((participant) => participant.agentID),
    efforts: ctx.modelRequests.map((item) => item.effort),
  }).toStrictEqual({ agents: [agents.value.defaultAgentID], efforts: ['high'] });
});

test('it rolls back every converted record when cut before the marker transaction commits', async () => {
  const ctx = await setupTest();
  const files = await copyThreadUpgradeStore(ctx.folder, 'settled');

  const before = readThreadUpgradeInventory(files.dataPath);
  const opened = openRootKeyRing(files.rootKeyPath);

  invariant(opened.kind === 'opened', 'the old store opens');

  const original = await openInlineStore(files.dataPath, ctx.deps);

  const store = {
    ...original,
    withWriteTransaction: <Value>(
      work: Parameters<typeof original.withWriteTransaction<Value>>[0],
    ) =>
      original.withWriteTransaction(async (tx) => {
        const result = await work(tx);

        const converted = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('seq')
          .where('kind', '=', LEGACY_THREADS_CONVERTED)
          .executeTakeFirst();

        if (converted !== undefined) {
          throw new Error('cut the upgrade before commit');
        }

        return result;
      }),
  };

  await expect(
    startHeldHost({ ...opened, store }, { ...files, homeZone: 'UTC' }, ctx.deps, {
      buildNixie,
      openNetwork: openPublicNetwork,
    }),
  ).rejects.toThrow('cut the upgrade before commit');

  const after = readThreadUpgradeInventory(files.dataPath);

  expect({
    marker: after.eventCounts[LEGACY_THREADS_CONVERTED],
    sends: after.sends,
    actions: after.actions,
    reminders: after.reminders,
    waits: after.waits,
    threads: after.threads,
  }).toStrictEqual({
    marker: undefined,
    sends: before.sends,
    actions: before.actions,
    reminders: before.reminders,
    waits: before.waits,
    threads: before.threads,
  });

  const retried = await ctx.startWithSendsHeld(files);

  await retried.host.stop({ graceMs: 0 });

  expect(readThreadUpgradeInventory(files.dataPath).eventCounts[LEGACY_THREADS_CONVERTED]).toBe(1);
});

test('it delivers the first replacement reminder and scheduled openings once when their commits are interrupted', async () => {
  const ctx = await setupTest();
  const files = await copyThreadUpgradeStore(ctx.folder, 'settled');

  const before = readThreadUpgradeInventory(files.dataPath);

  const started = await ctx.startWithSendsHeld(files);

  ctx.cutCommitOn('reminders.delivered', 'conversation.thread-opened');
  ctx.deps.clock.advance(Date.parse('2026-03-02T17:00:00.000Z') - ctx.deps.clock.now());

  await expect(started.runWorker('timers.due-timers')).rejects.toThrow(
    '2 timer deliveries failed to commit',
  );

  ctx.deps.clock.advance(2 * 60_000);

  await started.runWorker('timers.due-timers');
  await started.host.stop({ graceMs: 0 });

  const after = readThreadUpgradeInventory(files.dataPath);

  const oldMessageIDs = new Set(before.messages.map((message) => message['message_id']));

  const delivered = after.messages.filter(
    (message) => message['sender'] === 'conversation' && !oldMessageIDs.has(message['message_id']),
  );

  expect({
    scheduleOpened: after.eventCounts['conversation.schedule-opened'],
    scheduled: after.eventCounts['conversation.schedule-set'],
    reminders: after.eventCounts['reminders.delivered'],
    deliveryCount: delivered.length,
    sends: after.sends,
  }).toStrictEqual({
    scheduleOpened: 1,
    scheduled: 2,
    reminders: 2,
    deliveryCount: 4,
    sends: before.sends,
  });
});

test('it delivers two quiet events to the same converted inbox and attaches the old brief once', async () => {
  const ctx = await setupTest();
  const files = await copyThreadUpgradeStore(ctx.folder, 'settled');

  const before = readThreadUpgradeInventory(files.dataPath);
  const original = before.waits.find((wait) => wait['trigger_name'] === 'conversation.quiet');

  invariant(original !== undefined, 'the fixture has a fresh-start quiet subscription');

  const started = await ctx.startWithSendsHeld(files);

  ctx.deps.clock.advance(Date.parse('2026-03-02T20:00:00.000Z') - ctx.deps.clock.now());

  await started.runWorker('timers.due-timers');

  ctx.deps.clock.advance(24 * 60 * 60 * 1000);

  await started.runWorker('timers.due-timers');
  await started.host.stop({ graceMs: 0 });

  const after = readThreadUpgradeInventory(files.dataPath);
  const wait = after.waits.find((one) => one['wait_id'] === original['wait_id']);
  const target = wait?.['thread_id'];

  const delivered = after.messages.filter(
    (message) => message['thread_id'] === target && message['sender'] === 'conversation',
  );

  expect({
    target,
    originalMatchEvent: wait?.['event_id'],
    delivered: delivered.length,
    sends: after.sends,
  }).toStrictEqual({
    target: expect.any(String),
    originalMatchEvent: original['event_id'],
    delivered: 3,
    sends: before.sends,
  });
});

test('it converts and opens scheduled threads when the upgraded distribution leaves reminders out', async () => {
  const ctx = await setupTest();
  const files = await copyThreadUpgradeStore(ctx.folder, 'settled');

  const before = readThreadUpgradeInventory(files.dataPath);

  const started = await ctx.startWithSendsHeld(files, 'reminders');

  ctx.deps.clock.advance(Date.parse('2026-03-02T17:00:00.000Z') - ctx.deps.clock.now());

  await started.runWorker('timers.due-timers');
  await started.host.stop({ graceMs: 0 });

  const after = readThreadUpgradeInventory(files.dataPath);

  expect({
    opened: after.eventCounts['conversation.schedule-opened'],
    reminders: after.reminders,
  }).toStrictEqual({ opened: 1, reminders: before.reminders });
});

test('it lists a held start after the legacy wait retires and after rebuilding the store', async () => {
  const ctx = await setupTest();
  const files = await copyThreadUpgradeStore(ctx.folder, 'settled');

  const before = readThreadUpgradeInventory(files.dataPath);
  const reused = before.tasks.find((task) => task['is_ongoing'] === 1);

  invariant(reused !== undefined, 'the fixture has an ongoing task');

  const start = before.taskWaits.find((wait) => wait['task_id'] === reused['task_id']);

  invariant(typeof start?.['wait_id'] === 'string', 'the ongoing task has a timed start');

  const held = {
    triggerID: start['wait_id'],
    threadID: null,
    on: null,
    match: null,
    canFire: false,
    heldReason: 'reminders-unavailable',
  };

  const first = await ctx.startWithSendsHeld(files, 'reminders');
  const listed = await first.you.act('threads.list-waits', {});

  await first.host.stop({ graceMs: 0 });

  const opened = await openInstalledStore(files, ctx.deps);

  invariant(opened.kind === 'opened', 'the converted store opens to mark projections stale');

  try {
    await seedStaleProjections(opened.store);
  } finally {
    await opened.store.close();
  }

  const rebuilt = await ctx.startWithSendsHeld(files, 'reminders');
  const replayed = await rebuilt.you.act('threads.list-waits', {});

  await rebuilt.host.stop({ graceMs: 0 });

  invariant(listed.kind === 'done' && replayed.kind === 'done', 'the owner can list triggers');

  expect({ listed: listed.value, replayed: replayed.value }).toStrictEqual({
    listed: expect.arrayContaining([held]),
    replayed: listed.value,
  });
});

test('it keeps a task inbox trigger under its ordinary membership after replay', async () => {
  const ctx = await setupTest();
  const files = await copyThreadUpgradeStore(ctx.folder, 'settled');

  const before = readThreadUpgradeInventory(files.dataPath);
  const task = before.tasks.find((record) => typeof record['thread_id'] === 'string');
  const inboxID = task?.['thread_id'];
  const taskID = task?.['task_id'];

  invariant(
    typeof inboxID === 'string' && typeof taskID === 'string',
    'the fixture has a task with an existing inbox',
  );

  const quiet = before.waits.find((wait) => wait['trigger_name'] === 'conversation.quiet');
  const waitEventID = quiet?.['event_id'];

  invariant(typeof waitEventID === 'string', 'the fixture has a quiet wait with a source timer');

  const opened = await openInstalledStore(files, ctx.deps);

  invariant(opened.kind === 'opened', 'the legacy store opens');

  let originalSinceMs: unknown;
  const priorWakeAtMs = Date.parse('2026-03-01T20:00:00.000Z');

  // The old operation is gone. Add the events it wrote, then let the real projections read them.
  const log = openEventLog({
    keyRing: opened.keyRing,
    ids: systemIDs,
    inMemory: [],
    projections: [
      {
        owner: 'threads',
        projections: [
          {
            owner: 'threads',
            name: 'legacy-test-seed',
            version: 1,
            kinds: ['threads.wait-set', 'threads.wait-heard'],
            mustForget: false,
            reset: async () => {},
            apply: async () => {},
            forget: async () => {},
          },
        ],
      },
    ],
  });

  try {
    await opened.store.withWriteTransaction(async (tx) => {
      const envelope = await log.readEnvelope(tx, waitEventID);
      const sealed = await log.readPayload(tx, waitEventID);

      invariant(envelope !== null && sealed.kind === 'present', 'the old wait has a sealed match');

      originalSinceMs = envelope.clear['sinceMs'];

      await log.append(tx, {
        eventID: systemIDs.uuid(),
        atMs: ctx.deps.clock.now(),
        actorID: envelope.actorID,
        kind: 'threads.wait-set',
        subject: envelope.subject,
        clear: {
          ...envelope.clear,
          owner: 'thread',
          feature: 'threads',
          kind: 'tasks',
          threadID: inboxID,
          cause: [
            { type: 'threads.thread', id: inboxID },
            { type: 'tasks.task', id: taskID },
          ],
        },
        payload: sealed.payload,
      });

      await log.append(tx, {
        eventID: systemIDs.uuid(),
        atMs: ctx.deps.clock.now(),
        actorID: envelope.actorID,
        kind: 'threads.wait-heard',
        subject: envelope.subject,
        clear: {
          keyDigest: 'previous-quiet-window',
          threadID: inboxID,
          wakeAtMs: priorWakeAtMs,
          refused: null,
        },
        payload: {},
      });
    });

    await seedStaleProjections(opened.store);
  } finally {
    await opened.store.close();
  }

  const seeded = readThreadUpgradeInventory(files.dataPath);
  const waitID = quiet?.['wait_id'];

  const first = await ctx.startWithSendsHeld(files);
  const membership = await first.readMembership(inboxID);

  invariant(membership !== null, 'the inbox belongs to an ordinary membership');

  const live = await first.you.act('threads.list-waits', {});

  await first.host.stop({ graceMs: 0 });

  const converted = await openInstalledStore(files, ctx.deps);

  invariant(converted.kind === 'opened', 'the converted store opens to mark projections stale');

  try {
    await seedStaleProjections(converted.store);
  } finally {
    await converted.store.close();
  }

  const replay = await ctx.startWithSendsHeld(files);
  const replayed = await replay.you.act('threads.list-waits', {});

  const oldMessages = new Set(seeded.messages.map((message) => message['message_id']));

  ctx.deps.clock.advance(Date.parse('2026-03-02T20:00:00.000Z') - ctx.deps.clock.now());

  await replay.runWorker('timers.due-timers');
  await replay.stopInboxTriggers(inboxID);

  const stopped = await replay.you.act('threads.list-waits', {});

  ctx.deps.clock.advance(24 * 60 * 60 * 1000);

  await replay.runWorker('timers.due-timers');
  await replay.host.stop({ graceMs: 0 });

  const deliveries = readTableRows(files.dataPath, 'threads_messages').filter(
    (message) =>
      message['thread_id'] === inboxID &&
      message['type'] === 'conversation.wentQuiet' &&
      !oldMessages.has(message['message_id']),
  );

  const active = expect.objectContaining({
    triggerID: waitID,
    threadID: membership.threadID,
    on: 'conversation.quiet',
    match: { from: '20:00', to: '22:00', quietMinutes: 60 },
    setAtMs: originalSinceMs,
    until: null,
    windowMinutes: 0,
    canFire: true,
    lastWakeAtMs: priorWakeAtMs,
  });

  invariant(
    live.kind === 'done' && replayed.kind === 'done' && stopped.kind === 'done',
    'the owner can list triggers',
  );

  expect({
    live: live.value,
    replayed: replayed.value,
    stoppedListsTrigger: stopped.value.some((trigger) => trigger.triggerID === waitID),
    deliveries: deliveries.length,
  }).toStrictEqual({
    live: expect.arrayContaining([active]),
    replayed: live.value,
    stoppedListsTrigger: false,
    deliveries: 1,
  });
});
