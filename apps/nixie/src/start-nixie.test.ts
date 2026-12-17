import { expect, onTestFinished, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readErrorStatus } from '@heynixie/contract';
import type { JsonObject, Policy, Ref } from '@heynixie/core';
import { stageImport } from '@heynixie/core/import';
import { manualClock } from '@heynixie/core/test-utils';
import { importEvents } from '@heynixie/events/import';
import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import type { ModelRequest } from '@heynixie/model-loop';
import { buildScriptedProvider } from '@heynixie/model-loop/test-utils';
import type { ScriptedReply } from '@heynixie/model-loop/test-utils';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { buildTimerSetDraft } from '@heynixie/scheduling';
import { openKeywordIndex, openSqliteStore } from '@heynixie/store-sqlite';
import { buildJobImport } from '@heynixie/tasks';
import { isRecord, systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildNixieFeatures } from './build-nixie-features.ts';
import type { NixieOperations } from './build-nixie-features.ts';
import { installNixie } from './install-nixie.ts';
import type { NixieConfig } from './nixie-config.ts';
import { openNixieKeyRing } from './open-nixie-key-ring.ts';
import { buildNixiePolicy } from './rules/build-nixie-policy.ts';
import { parseRuleFiles } from './rules/parse-rule-files.ts';
import { readRuleFiles } from './rules/read-rule-files.ts';
import type { NixieRule } from './rules/types.ts';
import { startNixie } from './start-nixie.ts';
import { buildServedClient } from './test-utils/build-served-client.ts';
import { signInServed } from './test-utils/sign-in-served.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-distribution-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // The owner's rules for these tests, written as a v1 rules file is.
  const rules = parseRuleFiles(
    new Map([
      [
        'rules/standing.yaml',
        [
          'allow-reads:',
          '  outcome: allow',
          '  effects: [read]',
          'allow-notebook:',
          '  outcome: allow',
          '  tools: [notebook.write, notebook.edit, notebook.link, notebook.retire]',
          '  effects: [write]',
          'allow-scheduling:',
          '  outcome: allow',
          '  effects: [schedule]',
          'allow-memory-writes:',
          '  outcome: allow',
          '  effects: [memory_write]',
        ].join('\n'),
      ],
    ]),
  );

  invariant(rules.kind === 'parsed', 'the test rules did not parse');

  const config = {
    dataPath: join(folder, 'nixie.db'),
    rootKeyPath: join(folder, 'root.key'),
    rules: rules.rules,
  };

  writeFileSync(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const clock = manualClock(Date.UTC(2031, 2, 4, 9, 0, 0));

  const startHost = async (policy?: Policy<NixieOperations>) => {
    const started = await startNixie(config, { clock, ...(policy ? { policy } : {}) });

    invariant(started.kind === 'running', 'the host did not start');
    onTestFinished(() => started.stop());

    return started;
  };

  const startHostAt = async (atMs: number) => {
    const hostClock = manualClock(atMs);

    const started = await startNixie(config, { clock: hostClock });

    invariant(started.kind === 'running', 'the host did not start');
    onTestFinished(() => started.stop());

    const owner = started.actors().find((actor) => actor.role === 'owner');

    invariant(owner, 'no owner actor');

    const countKind = (kind: string) => {
      const events = [];

      for (let page = started.history({ limit: 500 }); page.length > 0;) {
        events.push(...page);

        page = started.history({ afterSeq: page.at(-1)?.seq ?? 0, limit: 500 });
      }

      return events.filter((event) => event.kind === kind).length;
    };

    return { host: started, clock: hostClock, client: started.client(owner), countKind };
  };

  // Sets one reminder at atMs and stops, so the next start models nixie coming back later.
  const setReminderAndStop = async (atMs: number, text: string, dueAtMs: number) => {
    const started = await startHostAt(atMs);
    const set = await started.client.call('reminders.set', { text, dueAtMs });

    invariant(set.kind === 'done' && set.value.kind === 'set', 'the reminder was not set');

    const setEvent = started.host
      .history({ limit: 500 })
      .find((event) => event.kind === 'reminders.set');

    invariant(setEvent, 'no reminders.set event');

    await started.host.stop();

    return { ...set.value, setEventID: setEvent.eventID };
  };

  const withStoppedStore = (work: (store: Parameters<typeof seedStaleProjections>[0]) => void) => {
    const opened = openSqliteStore(config.dataPath);

    invariant(opened.kind === 'opened', 'the store did not open');
    work(opened.store);

    opened.store.close();
  };

  // Starts the host with the standard policy and returns the owner's and the assistant's clients.
  const startNotebookClients = async () => {
    const started = await startHost();

    const owner = started.actors().find((actor) => actor.role === 'owner');
    const assistant = started.actors().find((actor) => actor.role === 'assistant');

    invariant(owner && assistant, 'missing actors');

    return { owner: started.client(owner), assistant: started.client(assistant) };
  };

  // Starts the host with a scripted model and returns the owner's client and a way to let the
  // loop take its turns.
  const writeServeFiles = () => {
    const webDir = join(folder, 'web');

    mkdirSync(webDir);
    writeFileSync(join(webDir, 'index.html'), '<p>owner client</p>');

    return { webDir, port: 0 };
  };

  // The owner's deliberate rule that allows every call of the assistant, as v1 let an owner write.
  const allowEveryCall: NixieRule = {
    id: 'allow-every-call',
    outcome: 'allow',
    hasCondition: false,
  };

  const startModelHost = async (
    replies: readonly ScriptedReply[] | null,
    isServed = false,
    hostConfig: Partial<NixieConfig> = {},
    policy: Policy<NixieOperations> = buildNixiePolicy([allowEveryCall]),
  ) => {
    const scripted = buildScriptedProvider(replies ?? []);
    const model = { provider: scripted.provider, contextWindow: 200_000 };

    const started = await startNixie(
      { ...config, ...hostConfig, ...(isServed ? { serve: writeServeFiles() } : {}) },
      { clock, policy, ...(replies === null ? {} : { model }) },
    );

    invariant(started.kind === 'running', 'the host did not start');
    onTestFinished(() => started.stop());

    const owner = started.actors().find((actor) => actor.role === 'owner');

    invariant(owner, 'no owner actor');

    const runTurns = async () => {
      for (let pass = 0; pass < 10; pass += 1) {
        await started.idle();

        clock.advance(500);
      }

      await started.idle();
    };

    // Each request's messages as plain text, so a test can look for words the model was sent.
    const readRequestText = (index: number) => JSON.stringify(scripted.requests[index] ?? null);

    return {
      client: started.client(owner),
      url: started.url,
      signIn: () => signInServed(started),
      runTurns,
      readRequestText,
      requests: scripted.requests,
      readToolNames: (index: number) => scripted.requests[index]?.tools.map((tool) => tool.name),
      readHistory: () => started.history({ limit: 1000 }),
      readHolds: () => started.holds(),
    };
  };

  // Starts the host with the given rules, or none, so every tool call of the model holds, on a
  // scripted model a test can carry across a restart.
  const startHeldModelHost = async (
    scripted: ReturnType<typeof buildScriptedProvider>,
    heldRules: readonly NixieRule[] = [],
  ) => {
    const model = {
      provider: scripted.provider,
      system: 'Answer briefly.',
      contextWindow: 200_000,
    };

    const started = await startNixie({ ...config, rules: heldRules }, { clock, model });

    invariant(started.kind === 'running', 'the host did not start');
    onTestFinished(() => started.stop());

    const owner = started.actors().find((actor) => actor.role === 'owner');

    invariant(owner, 'no owner actor');

    const runTurns = async () => {
      for (let pass = 0; pass < 10; pass += 1) {
        await started.idle();

        clock.advance(500);
      }

      await started.idle();
    };

    return {
      client: started.client(owner),
      runTurns,
      holds: () => started.holds(),
      settle: (holdID: string, verdict: 'approve' | 'reject') =>
        started.settle(owner, holdID, verdict),
      stop: () => started.stop(),
    };
  };

  // Writes a rules file into a folder and reads the folder as nixie start does.
  const readRulesFolder = (text: string) => {
    const rulesDir = join(folder, 'rules');

    mkdirSync(rulesDir, { recursive: true });
    writeFileSync(join(rulesDir, 'owner.yaml'), text);

    return readRuleFiles(rulesDir);
  };

  // Stages the store as the v1 importer does, with one job in v1's idle-window shape, which fires
  // only once the owner has been quiet for 30 minutes inside the window.
  const importIdleJob = (afterMs: number) => {
    const opened = openSqliteStore(config.dataPath);
    const keyRing = openNixieKeyRing(config.rootKeyPath);

    invariant(opened.kind === 'opened' && keyRing.kind === 'opened', 'the target opens');

    const keywordIndex = openKeywordIndex();

    const staged = stageImport({
      store: opened.store,
      keyRing: keyRing.keyRing,
      features: buildNixieFeatures({ keywordIndex }),
      clock: systemClock,
    });

    invariant(staged.kind === 'staged', 'the target stages');

    const job = buildJobImport({
      jobID: crypto.randomUUID(),
      taskID: crypto.randomUUID(),
      name: 'Watering',
      brief: 'Check the soil in the raised beds.',
      tools: [],
      trigger: {
        schedule: { every: 'day', window: { from: '09:00', until: '17:00' }, idleMinutes: 30 },
      },
      afterMs,
      ownerZone: 'UTC',
    });

    invariant(job.kind === 'planned' && job.timer !== null, 'the job builds');

    const timer = buildTimerSetDraft(job.timer);

    interface ImportDraft {
      readonly kind: string;
      readonly subject: Ref;
      readonly open?: JsonObject;
      readonly payload: JsonObject;
    }

    const record = (draft: ImportDraft) => ({
      eventID: crypto.randomUUID(),
      atMs: afterMs,
      actorID: 'system/history',
      kind: draft.kind,
      subject: draft.subject,
      ...(draft.open === undefined ? {} : { open: draft.open }),
      content: { kind: 'present' as const, payload: draft.payload },
    });

    staged.transaction((sql) => {
      staged.actor(sql, { actorID: crypto.randomUUID(), role: 'owner' });
      staged.actor(sql, { actorID: crypto.randomUUID(), role: 'assistant' });
    });

    const imported = staged.transaction((sql, log) =>
      importEvents(sql, log, [record(job.scheduled), record(timer)]),
    );

    invariant(imported.kind !== 'refused', 'the job imports');

    staged.activate({ sourceFingerprint: 'synthetic', counts: { 'tasks.jobs': 1 } });
    keywordIndex.close();
    opened.store.close();
  };

  return {
    folder,
    config,
    clock,
    allowEveryCall,
    importIdleJob,
    writeServeFiles,
    readRulesFolder,
    install: () => installNixie(config, { clock }),
    start: () => startNixie(config, { clock }),
    startHost,
    startHostAt,
    setReminderAndStop,
    withStoppedStore,
    startNotebookClients,
    startModelHost,
    startHeldModelHost,
  };
}

test('it refuses to start when no store is at the data path', async () => {
  const ctx = setupTest();

  const started = await ctx.start();

  expect(started).toStrictEqual({
    kind: 'failed',
    step: 'check',
    error: `not-installed: no store at ${ctx.config.dataPath}; run nixie install first`,
    closed: [],
  });
});

test('it leaves the data path empty when it refuses to start a missing store', async () => {
  const ctx = setupTest();

  await ctx.start();

  expect(existsSync(ctx.config.dataPath)).toBeFalse();
});

test('it refuses to start an empty file left at the data path, such as an import stopped right after creating it', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.config.dataPath, '');

  const started = await ctx.start();

  expect(started).toStrictEqual({
    kind: 'failed',
    step: 'check',
    error: `partial: the file at ${ctx.config.dataPath} is empty, left by an install or import that stopped part way; move the file aside and check what it holds before you run again`,
    closed: [],
  });
});

test.each([
  ['without a model', false],
  ['with a model that would claim its sandboxes', true],
])(
  'it refuses to start, %s, a store with tables but no installation, and claims no sandboxes',
  async (_name, hasClaim) => {
    const ctx = setupTest();

    installNixie(ctx.config);

    ctx.withStoppedStore((store) => {
      store.transaction((sql) => sql.run('DROP TABLE core_installation'));
    });

    const claims: string[] = [];

    const started = await startNixie(ctx.config, {
      clock: ctx.clock,
      ...(hasClaim
        ? {
            claimSandboxes: (installationID: string) => {
              claims.push(installationID);

              return Promise.resolve();
            },
          }
        : {}),
    });

    expect({ started, claims }).toStrictEqual({
      started: {
        kind: 'failed',
        step: 'check',
        error: expect.stringMatching(/^partial: the store holds tables but no installation/u),
        closed: expect.any(Array),
      },
      claims: [],
    });
  },
);

test('it leaves an empty file at the data path unchanged when it refuses to start', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.config.dataPath, '');

  await ctx.start();

  expect(statSync(ctx.config.dataPath).size).toBe(0);
});

test('it refuses to start with a root key other than the one the store was installed with', async () => {
  const ctx = setupTest();

  ctx.install();

  writeFileSync(ctx.config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const started = await ctx.start();

  expect(started).toMatchObject({
    kind: 'failed',
    step: 'check',
    error: expect.stringMatching(/^key-mismatched/u),
  });
});

test('it refuses to start without a root key file', async () => {
  const ctx = setupTest();

  ctx.install();

  rmSync(ctx.config.rootKeyPath);

  const started = await ctx.start();

  expect(started).toMatchObject({
    kind: 'failed',
    step: 'build',
    error: expect.stringContaining('missing-root'),
  });
});

test('it refuses a second host on a store another host holds', async () => {
  const ctx = setupTest();

  ctx.install();

  await ctx.startHost();

  const second = await ctx.start();

  expect(second).toMatchObject({
    kind: 'failed',
    step: 'build',
    error: expect.stringContaining('store-locked'),
  });
});

test('it delivers a reminder set before a restart into the conversation once after it', async () => {
  const ctx = setupTest();

  ctx.install();

  const first = await ctx.startHost();

  const firstOwner = first.actors().find((actor) => actor.role === 'owner');

  invariant(firstOwner);

  await first
    .client(firstOwner)
    .call('reminders.set', { text: 'water the ferns', dueAtMs: Date.UTC(2031, 2, 4, 9, 5, 0) });

  await first.stop();

  const second = await ctx.startHost();

  const owner = second.actors().find((actor) => actor.role === 'owner');

  invariant(owner);

  ctx.clock.advance(6 * 60_000);

  await second.idle();

  ctx.clock.advance(6 * 60_000);

  await second.idle();

  const messages = await second.client(owner).call('conversation.read', {});

  expect(messages).toStrictEqual({
    kind: 'done',
    value: [
      {
        messageID: expect.any(String),
        atMs: expect.any(Number),
        author: { kind: 'sender', sender: 'reminders' },
        state: 'present',
        text: 'water the ferns',
      },
    ],
  });
});

test('it holds a reminder the assistant sets more than a week out under a policy that asks for it', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startHost({
    ...buildNixiePolicy([]),
    'reminders.set': (call) =>
      call.actor.role === 'assistant' && call.input.dueAtMs > call.nowMs + 7 * 86_400_000
        ? { kind: 'hold', reason: 'the owner approves reminders more than a week out' }
        : { kind: 'allow' },
  });

  const assistant = host.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant);

  const result = await host.client(assistant).call('reminders.set', {
    text: 'renew the library card',
    dueAtMs: Date.UTC(2031, 3, 4, 9, 0, 0),
  });

  expect(result).toStrictEqual({
    kind: 'held',
    holdID: expect.any(String),
    reason: 'the owner approves reminders more than a week out',
  });
});

test('it runs an approved hold once when the owner approves it twice', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startHost({
    ...buildNixiePolicy([]),
    'reminders.set': (call) =>
      call.actor.role === 'assistant'
        ? { kind: 'hold', reason: "the owner approves the assistant's reminders" }
        : { kind: 'allow' },
  });

  const assistant = host.actors().find((actor) => actor.role === 'assistant');
  const owner = host.actors().find((actor) => actor.role === 'owner');

  invariant(assistant && owner);

  const held = await host.client(assistant).call('reminders.set', {
    text: 'renew the library card',
    dueAtMs: Date.UTC(2031, 3, 4, 9, 0, 0),
  });

  invariant(held.kind === 'held');

  await host.settle(owner, held.holdID, 'approve');

  const second = await host.settle(owner, held.holdID, 'approve');

  expect(second).toStrictEqual({ kind: 'already-settled', verdict: 'approve' });
});

test('it lets the assistant set a reminder more than a week out under a rule that allows scheduling', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startHost();

  const assistant = host.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant);

  const result = await host.client(assistant).call('reminders.set', {
    text: 'renew the library card',
    dueAtMs: Date.UTC(2031, 3, 4, 9, 0, 0),
  });

  expect(result).toStrictEqual({
    kind: 'done',
    value: {
      kind: 'set',
      reminderID: expect.any(String),
      occurrenceID: expect.any(String),
      dueAtMs: Date.UTC(2031, 3, 4, 9, 0, 0),
    },
  });
});

test('it refuses the assistant forgetting a message, which its grant leaves out', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startHost();

  const assistant = host.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant);

  const result = await host
    .client(assistant)
    .call('conversation.forget', { messageID: crypto.randomUUID() });

  expect(result).toStrictEqual({ kind: 'out-of-scope', operation: 'conversation.forget' });
});

test('it refuses the assistant forgetting a delivered reminder, which its grant leaves out', async () => {
  const ctx = setupTest();

  ctx.install();

  const started = await ctx.startHostAt(Date.UTC(2031, 2, 4, 9, 0, 0));

  const set = await started.client.call('reminders.set', {
    text: 'return the library books',
    dueAtMs: Date.UTC(2031, 2, 4, 9, 1, 0),
  });

  invariant(set.kind === 'done' && set.value.kind === 'set', 'the reminder was not set');

  started.clock.advance(120_000);

  await started.host.idle();

  const assistant = started.host.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  const result = await started.host
    .client(assistant)
    .call('reminders.forget', { reminderID: set.value.reminderID });

  expect(result).toStrictEqual({ kind: 'out-of-scope', operation: 'reminders.forget' });
});

test('it lets the owner forget a delivered reminder, which erases its conversation copy', async () => {
  const ctx = setupTest();

  ctx.install();

  const started = await ctx.startHostAt(Date.UTC(2031, 2, 4, 9, 0, 0));

  const set = await started.client.call('reminders.set', {
    text: 'renew the parking permit',
    dueAtMs: Date.UTC(2031, 2, 4, 9, 1, 0),
  });

  invariant(set.kind === 'done' && set.value.kind === 'set', 'the reminder was not set');

  started.clock.advance(120_000);

  await started.host.idle();
  await started.client.call('reminders.forget', { reminderID: set.value.reminderID });

  const messages = await started.client.call('conversation.read', {});

  expect(messages).toStrictEqual({
    kind: 'done',
    value: [
      {
        messageID: expect.any(String),
        atMs: expect.any(Number),
        author: { kind: 'sender', sender: 'reminders' },
        state: 'forgotten',
      },
    ],
  });
});

test('it lets the assistant cancel a pending reminder it set', async () => {
  const ctx = setupTest();

  ctx.install();

  const started = await ctx.startHostAt(Date.UTC(2031, 2, 4, 9, 0, 0));

  const assistant = started.host.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  const client = started.host.client(assistant);

  const set = await client.call('reminders.set', {
    text: 'call the plumber back',
    dueAtMs: Date.UTC(2031, 2, 4, 10, 0, 0),
  });

  invariant(set.kind === 'done' && set.value.kind === 'set', 'the reminder was not set');

  const result = await client.call('reminders.cancel', { reminderID: set.value.reminderID });

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'cancelled' } });
});

test('it keeps a forgotten reminder copy erased and an unrelated message present after a rebuild', async () => {
  const ctx = setupTest();

  ctx.install();

  const first = await ctx.startHost();

  const firstOwner = first.actors().find((actor) => actor.role === 'owner');

  invariant(firstOwner);

  const firstClient = first.client(firstOwner);

  await firstClient.call('conversation.post', { text: 'the plumber comes on thursday' });

  const set = await firstClient.call('reminders.set', {
    text: 'quince-lantern-7731',
    dueAtMs: Date.UTC(2031, 2, 4, 9, 1, 0),
  });

  invariant(set.kind === 'done' && set.value.kind === 'set');

  ctx.clock.advance(2 * 60_000);

  await first.idle();
  await firstClient.call('reminders.forget', { reminderID: set.value.reminderID });
  await first.stop();

  const opened = openSqliteStore(ctx.config.dataPath);

  invariant(opened.kind === 'opened');
  seedStaleProjections(opened.store);

  opened.store.close();

  const second = await ctx.startHost();

  const owner = second.actors().find((actor) => actor.role === 'owner');

  invariant(owner);

  const messages = await second.client(owner).call('conversation.read', {});

  expect(messages).toStrictEqual({
    kind: 'done',
    value: [
      {
        messageID: expect.any(String),
        atMs: expect.any(Number),
        author: expect.anything(),
        state: 'present',
        text: 'the plumber comes on thursday',
      },
      {
        messageID: expect.any(String),
        atMs: expect.any(Number),
        author: expect.anything(),
        state: 'forgotten',
      },
    ],
  });
});

test('it leaves no forgotten reminder text in any store file', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startHost();

  const owner = host.actors().find((actor) => actor.role === 'owner');

  invariant(owner);

  const client = host.client(owner);

  const set = await client.call('reminders.set', {
    text: 'marmot-ledger-2290',
    dueAtMs: Date.UTC(2031, 2, 4, 9, 1, 0),
  });

  invariant(set.kind === 'done' && set.value.kind === 'set');

  ctx.clock.advance(2 * 60_000);

  await host.idle();
  await client.call('reminders.forget', { reminderID: set.value.reminderID });
  await host.stop();

  const bytes = ['', '-wal', '-shm']
    .map((suffix) =>
      readFileSync(`${ctx.config.dataPath}${suffix}`, { flag: 'a+' }).toString('latin1'),
    )
    .join('');

  expect(bytes).not.toContain('marmot-ledger-2290');
});

test('it delivers a reminder that came due while stopped once at the next start, with both times readable', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'water the fig tree', startMs + 600_000);
  const late = await ctx.startHostAt(startMs + 10_800_000);

  await late.host.idle();

  const listed = await late.client.call('reminders.list', { include: 'all' });

  expect(late.countKind('conversation.received')).toBe(1);

  expect(listed).toStrictEqual({
    kind: 'done',
    value: [
      {
        reminderID: set.reminderID,
        occurrenceID: set.occurrenceID,
        ownerID: expect.any(String),
        text: 'water the fig tree',
        dueAtMs: startMs + 600_000,
        state: 'delivered',
        attempts: expect.any(Number),
        lastReason: null,
        receipt: expect.any(String),
        createdAtMs: startMs,
        settledAtMs: startMs + 10_800_000,
      },
    ],
  });
});

test('it never delivers an overdue reminder again at the start after its delivery', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  await ctx.setReminderAndStop(startMs, 'water the fig tree', startMs + 600_000);

  const late = await ctx.startHostAt(startMs + 10_800_000);

  await late.host.idle();
  await late.host.stop();

  const again = await ctx.startHostAt(startMs + 21_600_000);

  await again.host.idle();

  again.clock.advance(3_600_000);

  await again.host.idle();

  expect(again.countKind('conversation.received')).toBe(1);
});

test('it delivers a rescheduled reminder only at the new time, across a restart, with the same occurrence', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'return the library books', startMs + 600_000);
  const first = await ctx.startHostAt(startMs + 60_000);

  await first.client.call('reminders.reschedule', {
    reminderID: set.reminderID,
    dueAtMs: startMs + 3_600_000,
  });

  first.clock.advance(1_200_000);

  await first.host.idle();

  const receivedAtOldTime = first.countKind('conversation.received');

  await first.host.stop();

  const second = await ctx.startHostAt(startMs + 3_660_000);

  await second.host.idle();

  const listed = await second.client.call('reminders.list', { include: 'all' });

  expect(receivedAtOldTime).toBe(0);

  expect(listed).toStrictEqual({
    kind: 'done',
    value: [
      {
        reminderID: set.reminderID,
        occurrenceID: set.occurrenceID,
        ownerID: expect.any(String),
        text: 'return the library books',
        dueAtMs: startMs + 3_600_000,
        state: 'delivered',
        attempts: expect.any(Number),
        lastReason: null,
        receipt: expect.any(String),
        createdAtMs: startMs,
        settledAtMs: startMs + 3_660_000,
      },
    ],
  });
});

test('it never delivers a cancelled reminder after a restart past its due time', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'renew the parking permit', startMs + 600_000);
  const first = await ctx.startHostAt(startMs + 60_000);

  await first.client.call('reminders.cancel', { reminderID: set.reminderID });
  await first.host.stop();

  const late = await ctx.startHostAt(startMs + 3_600_000);

  await late.host.idle();

  expect(late.countKind('conversation.received')).toBe(0);
});

test('it never delivers a forgotten pending reminder after a restart', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'feed the neighbour cat', startMs + 600_000);
  const first = await ctx.startHostAt(startMs + 60_000);

  await first.client.call('reminders.forget', { reminderID: set.reminderID });
  await first.host.stop();

  const late = await ctx.startHostAt(startMs + 3_600_000);

  await late.host.idle();

  expect(late.countKind('conversation.received')).toBe(0);
});

test.each([
  { offsetMs: 0, when: 'at now' },
  { offsetMs: -1000, when: 'one second before now' },
])('it refuses a new reminder $when and records nothing', async (row) => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const started = await ctx.startHostAt(startMs);

  const result = await started.client.call('reminders.set', {
    text: 'call the vet',
    dueAtMs: startMs + row.offsetMs,
  });

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'in-the-past', nowMs: startMs } });
  expect(started.countKind('reminders.set')).toBe(0);
});

test('it refuses a reschedule to now and still delivers at the old time', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'book the boiler service', startMs + 600_000);
  const started = await ctx.startHostAt(startMs + 60_000);

  const result = await started.client.call('reminders.reschedule', {
    reminderID: set.reminderID,
    dueAtMs: startMs + 60_000,
  });

  started.clock.advance(600_000);

  await started.host.idle();

  expect(result).toStrictEqual({
    kind: 'done',
    value: { kind: 'in-the-past', nowMs: startMs + 60_000 },
  });

  expect(started.countKind('conversation.received')).toBe(1);
});

test('it fails the start at the projection step, naming the event, when a sealed payload is damaged', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'collect the dry cleaning', startMs + 600_000);

  ctx.withStoppedStore((store) => {
    seedDamagedPayload(store, set.setEventID);
    seedStaleProjections(store);
  });

  const started = await startNixie(ctx.config, { clock: manualClock(startMs + 60_000) });

  expect(started).toMatchObject({
    kind: 'failed',
    step: 'project',
    error: expect.stringContaining(set.setEventID),
  });
});

test('it leaves the messages and reminders a forgotten note cited as they were', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startHost();

  const owner = host.actors().find((actor) => actor.role === 'owner');
  const assistant = host.actors().find((actor) => actor.role === 'assistant');

  invariant(owner && assistant);

  const notebook = host.client(assistant);

  const posted = await host
    .client(owner)
    .call('conversation.post', { text: 'the kiln cools by noon' });

  const set = await notebook.call('reminders.set', {
    text: 'glaze the bowls',
    dueAtMs: Date.UTC(2031, 2, 5, 9),
  });

  const written = await notebook.call('notebook.write', {
    title: 'kiln log',
    body: 'firing notes',
    tags: [],
    isPrivate: false,
  });

  invariant(posted.kind === 'done' && set.kind === 'done' && set.value.kind === 'set');
  invariant(written.kind === 'done');

  const citedIDs = new Set([posted.value.messageID, set.value.reminderID]);

  const eventIDs = host
    .history({ limit: 500 })
    .filter((event) => citedIDs.has(event.subject.id))
    .map((event) => event.eventID);

  const links = await Promise.all(
    eventIDs.map((eventID) =>
      notebook.call('notebook.link', {
        fromNoteID: written.value.noteID,
        to: { kind: 'event', eventID },
        type: 'cites',
      }),
    ),
  );

  invariant(
    links.length === 2 && links.every((link) => link.kind === 'done'),
    'the note did not cite both events',
  );

  await notebook.call('notebook.forget', { noteID: written.value.noteID, version: 1 });

  const messages = await host.client(owner).call('conversation.read', {});
  const reminders = await host.client(owner).call('reminders.list', {});

  expect({ messages, reminders }).toMatchObject({
    messages: { kind: 'done', value: [{ state: 'present', text: 'the kiln cools by noon' }] },
    reminders: { kind: 'done', value: [{ state: 'scheduled', text: 'glaze the bowls' }] },
  });
});

// The assistant marks a note private to ask the owner not to read it. The assistant keeps full use
// of it, and the owner's list, find and version history leave its private content out.
test('it lets the assistant read a private note it wrote', async () => {
  const ctx = setupTest();

  ctx.install();

  const clients = await ctx.startNotebookClients();

  const written = await clients.assistant.call('notebook.write', {
    title: 'gift ideas',
    body: 'a kite for the spring fair',
    tags: [],
    isPrivate: true,
  });

  invariant(
    written.kind === 'done' && written.value.kind === 'written',
    'the note was not written',
  );

  const read = await clients.assistant.call('notebook.read', { noteID: written.value.noteID });

  expect(read).toMatchObject({
    kind: 'done',
    value: { kind: 'found', note: { title: 'gift ideas', isPrivate: true } },
  });
});

test('it lets the assistant list, find and edit a private note it wrote', async () => {
  const ctx = setupTest();

  ctx.install();

  const clients = await ctx.startNotebookClients();

  const written = await clients.assistant.call('notebook.write', {
    title: 'gift ideas',
    body: 'a kite for the spring fair',
    tags: ['gifts'],
    isPrivate: true,
  });

  invariant(
    written.kind === 'done' && written.value.kind === 'written',
    'the note was not written',
  );

  const listed = await clients.assistant.call('notebook.list', {});
  const found = await clients.assistant.call('notebook.find', { text: 'kite' });

  const edited = await clients.assistant.call('notebook.edit', {
    noteID: written.value.noteID,
    body: 'a kite and a sketchbook',
  });

  expect({ listed, found, edited }).toMatchObject({
    listed: { kind: 'done', value: [{ noteID: written.value.noteID }] },
    found: { kind: 'done', value: [{ noteID: written.value.noteID }] },
    edited: { kind: 'done', value: { kind: 'edited', version: 2 } },
  });
});

test('it keeps a note the assistant marks private readable to the assistant', async () => {
  const ctx = setupTest();

  ctx.install();

  const clients = await ctx.startNotebookClients();

  const written = await clients.assistant.call('notebook.write', {
    title: 'surprise party',
    body: 'saturday at the boathouse',
    tags: [],
    isPrivate: false,
  });

  invariant(
    written.kind === 'done' && written.value.kind === 'written',
    'the note was not written',
  );

  await clients.assistant.call('notebook.edit', { noteID: written.value.noteID, isPrivate: true });

  const read = await clients.assistant.call('notebook.read', { noteID: written.value.noteID });

  expect(read).toMatchObject({
    kind: 'done',
    value: { kind: 'found', note: { version: 2, isPrivate: true } },
  });
});

test("it leaves the assistant's private note out of the owner's ordinary list and find", async () => {
  const ctx = setupTest();

  ctx.install();

  const clients = await ctx.startNotebookClients();

  await clients.assistant.call('notebook.write', {
    title: 'gift ideas',
    body: 'a kite for the spring fair',
    tags: [],
    isPrivate: true,
  });

  const listed = await clients.owner.call('notebook.list', {});
  const found = await clients.owner.call('notebook.find', { text: 'kite' });

  expect({ listed, found }).toStrictEqual({
    listed: { kind: 'done', value: [] },
    found: { kind: 'done', value: [] },
  });
});

test('it refuses an edit based on a version that is no longer current', async () => {
  const ctx = setupTest();

  ctx.install();

  const clients = await ctx.startNotebookClients();

  const written = await clients.assistant.call('notebook.write', {
    title: 'packing list',
    body: 'tent, stove',
    tags: [],
    isPrivate: false,
  });

  invariant(
    written.kind === 'done' && written.value.kind === 'written',
    'the note was not written',
  );

  await clients.owner.call('notebook.edit', {
    noteID: written.value.noteID,
    body: 'tent, stove, lantern',
  });

  // `version` names the version the edit was based on, as v1's edit did.
  const stale = await clients.assistant.call('notebook.edit', {
    noteID: written.value.noteID,
    body: 'tent, stove, map',
    version: 1,
  });

  expect(stale).toMatchObject({ kind: 'done', value: { kind: 'stale', version: 2 } });
});

test('it refuses a part-of link that would close a cycle', async () => {
  const ctx = setupTest();

  ctx.install();

  const clients = await ctx.startNotebookClients();

  const trip = await clients.assistant.call('notebook.write', {
    title: 'trip',
    body: 'the whole trip',
    tags: [],
    isPrivate: false,
  });

  const day = await clients.assistant.call('notebook.write', {
    title: 'day one',
    body: 'the ferry',
    tags: [],
    isPrivate: false,
  });

  invariant(trip.kind === 'done' && trip.value.kind === 'written', 'the trip note was not written');
  invariant(day.kind === 'done' && day.value.kind === 'written', 'the day note was not written');

  await clients.assistant.call('notebook.link', {
    fromNoteID: day.value.noteID,
    to: { kind: 'note', noteID: trip.value.noteID },
    type: 'part-of',
  });

  const closing = await clients.assistant.call('notebook.link', {
    fromNoteID: trip.value.noteID,
    to: { kind: 'note', noteID: day.value.noteID },
    type: 'part-of',
  });

  expect(closing).toStrictEqual({
    kind: 'done',
    value: { kind: 'cycle', noteIDs: [trip.value.noteID, day.value.noteID] },
  });
});

test('it keeps the content of formerly private versions from the owner after the note stops being private', async () => {
  const ctx = setupTest();

  ctx.install();

  const clients = await ctx.startNotebookClients();

  const written = await clients.assistant.call('notebook.write', {
    title: 'hazel-orbit-6612',
    body: 'hazel-orbit-6612 draft',
    tags: ['hazel-orbit-6612'],
    isPrivate: true,
  });

  invariant(
    written.kind === 'done' && written.value.kind === 'written',
    'the note was not written',
  );

  await clients.assistant.call('notebook.edit', {
    noteID: written.value.noteID,
    title: 'reading list',
    body: 'two novels',
    tags: [],
    isPrivate: false,
  });

  const versions = await clients.owner.call('notebook.versions', { noteID: written.value.noteID });
  const found = await clients.owner.call('notebook.find', { text: 'hazel-orbit-6612' });

  expect({ versions, found }).toStrictEqual({
    versions: {
      kind: 'done',
      value: {
        kind: 'found',
        versions: [
          { version: 1, atMs: expect.any(Number), actorID: expect.any(String) },
          expect.objectContaining({
            version: 2,
            isPrivate: false,
            title: 'reading list',
            body: 'two novels',
            tags: [],
          }),
        ],
      },
    },
    found: { kind: 'done', value: [] },
  });
});

test('it still shows the assistant the content of its formerly private versions', async () => {
  const ctx = setupTest();

  ctx.install();

  const clients = await ctx.startNotebookClients();

  const written = await clients.assistant.call('notebook.write', {
    title: 'hazel-orbit-6612',
    body: 'hazel-orbit-6612 draft',
    tags: [],
    isPrivate: true,
  });

  invariant(
    written.kind === 'done' && written.value.kind === 'written',
    'the note was not written',
  );

  await clients.assistant.call('notebook.edit', { noteID: written.value.noteID, isPrivate: false });

  const versions = await clients.assistant.call('notebook.versions', {
    noteID: written.value.noteID,
  });

  expect(versions).toMatchObject({
    kind: 'done',
    value: {
      kind: 'found',
      versions: [{ version: 1, body: 'hazel-orbit-6612 draft' }, { version: 2 }],
    },
  });
});

test('it fails the owner reminder list, naming the event, when a reminder text payload is damaged', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'water the fig', startMs + 600_000);

  ctx.withStoppedStore((store) => {
    seedDamagedPayload(store, set.setEventID);
  });

  const started = await ctx.startHostAt(startMs + 60_000);
  const listed = await started.client.call('reminders.list', { include: 'all' });

  expect(listed).toStrictEqual({ kind: 'failed', reason: expect.stringContaining(set.setEventID) });
});

test('it records a failed delivery, and posts nothing, when a due reminder text payload is damaged', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'water the fig', startMs + 600_000);

  ctx.withStoppedStore((store) => {
    seedDamagedPayload(store, set.setEventID);
  });

  const started = await ctx.startHostAt(startMs + 3_600_000);

  await started.host.idle();

  expect({
    failed: started.countKind('reminders.delivery-failed'),
    delivered: started.countKind('reminders.delivered'),
    received: started.countKind('conversation.received'),
  }).toStrictEqual({ failed: 1, delivered: 0, received: 0 });
});

test('it shows a message whose payload is damaged as damaged, naming the event, among readable ones', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const first = await ctx.startHostAt(startMs);

  await first.client.call('conversation.post', { text: 'the kiln cools by noon' });
  await first.client.call('conversation.post', { text: 'the shelves arrive friday' });

  const posted = first.host
    .history({ limit: 500 })
    .find((event) => event.kind === 'conversation.posted');

  invariant(posted, 'no conversation.posted event');

  const damagedID = posted.eventID;

  await first.host.stop();

  ctx.withStoppedStore((store) => {
    seedDamagedPayload(store, damagedID);
  });

  const second = await ctx.startHostAt(startMs + 60_000);
  const messages = await second.client.call('conversation.read', {});

  expect(messages).toStrictEqual({
    kind: 'done',
    value: [
      {
        messageID: expect.any(String),
        atMs: startMs,
        author: { kind: 'actor', actorID: expect.any(String) },
        state: 'damaged',
        detail: expect.stringContaining(damagedID),
      },
      {
        messageID: expect.any(String),
        atMs: startMs,
        author: { kind: 'actor', actorID: expect.any(String) },
        state: 'present',
        text: 'the shelves arrive friday',
      },
    ],
  });
});

test('it fails a note read, naming the event, when the note content payload is damaged', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const first = await ctx.startHostAt(startMs);

  const written = await first.client.call('notebook.write', {
    title: 'kiln log',
    body: 'cone six, slow cool',
    tags: [],
    isPrivate: false,
  });

  invariant(
    written.kind === 'done' && written.value.kind === 'written',
    'the note was not written',
  );

  const writtenEvent = first.host
    .history({ limit: 500 })
    .find((event) => event.kind === 'notebook.written');

  invariant(writtenEvent, 'no notebook.written event');

  await first.host.stop();

  ctx.withStoppedStore((store) => {
    seedDamagedPayload(store, writtenEvent.eventID);
  });

  const second = await ctx.startHostAt(startMs + 60_000);
  const read = await second.client.call('notebook.read', { noteID: written.value.noteID });

  expect(read).toStrictEqual({
    kind: 'failed',
    reason: expect.stringContaining(writtenEvent.eventID),
  });
});

test('it answers the owner through the loop and keeps what the model remembered', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startModelHost([
    {
      calls: [
        { name: 'memory_remember', input: { text: 'The owner keeps bees.', subject: 'owner' } },
      ],
      stop: 'calls',
    },
    { text: 'I will remember the bees.' },
  ]);

  await host.client.call('conversation.post', { text: 'I keep bees.' });
  await host.runTurns();

  const read = await host.client.call('conversation.read', {});

  const recalled = await host.client.call('memory.recall', {
    query: 'bees',
    includeRetired: false,
    includeHistory: false,
    limit: 5,
  });

  const texts =
    read.kind === 'done'
      ? read.value.map((message) => (message.state === 'present' ? message.text : null))
      : read;

  const items =
    recalled.kind === 'done' && recalled.value.kind === 'recalled'
      ? recalled.value.items.map((item) => [item.text, item.provenance])
      : recalled;

  expect(texts).toStrictEqual(['I keep bees.', 'I will remember the bees.']);
  expect(items).toStrictEqual([['The owner keeps bees.', 'untrusted']]);
});

test("it gives the model the owner's persona and name, and names only the places it can reach", async () => {
  const ctx = setupTest();

  ctx.install();

  const definitionsDir = join(ctx.folder, 'definitions');

  mkdirSync(definitionsDir);
  writeFileSync(join(definitionsDir, 'persona.md'), 'You tend a rooftop garden with care.\n');

  const host = await ctx.startModelHost([{ text: 'Hello.' }], false, {
    definitionsDir,
    ownerName: 'Juniper',
  });

  await host.client.call('conversation.post', { text: 'Hello?' });
  await host.runTurns();

  const system = host.requests[0]?.system ?? '';

  expect({
    hasPersona: system.includes('You tend a rooftop garden with care.'),
    hasOwner: system.includes('Juniper'),
    namesNotebook: system.includes('Write a note for research'),
    tools: host.requests[0]?.tools.map((tool) => tool.name.split('_')[0]),
  }).toStrictEqual({
    hasPersona: true,
    hasOwner: true,
    namesNotebook: true,
    tools: expect.arrayContaining(['memory', 'reminders', 'tasks', 'notebook']),
  });
});

test('it names each definitions setting it reads past', async () => {
  const ctx = setupTest();

  ctx.install();

  const definitionsDir = join(ctx.folder, 'definitions');

  mkdirSync(definitionsDir);

  writeFileSync(
    join(definitionsDir, 'nixie.yaml'),
    'format: 2\nprompts:\n  session:\n    output: output.md\n',
  );

  const scripted = buildScriptedProvider([]);

  const started = await startNixie(
    { ...ctx.config, definitionsDir },
    { clock: ctx.clock, model: { provider: scripted.provider, contextWindow: 200_000 } },
  );

  invariant(started.kind === 'running', 'the host did not start');
  onTestFinished(() => started.stop());

  expect(started.warnings).toStrictEqual([
    "definitions: nixie.yaml: prompts is set, and this release doesn't apply it",
  ]);
});

test("it names each skill's covered tool that nixie doesn't offer", async () => {
  const ctx = setupTest();

  ctx.install();

  const definitionsDir = join(ctx.folder, 'definitions');

  mkdirSync(join(definitionsDir, 'skills', 'digging'), { recursive: true });
  writeFileSync(join(definitionsDir, 'nixie.yaml'), 'format: 7\nskills: [digging]\n');

  writeFileSync(
    join(definitionsDir, 'skills', 'digging', 'SKILL.md'),
    '---\nname: digging\ndescription: Digs a trench.\ncovered-tools: [garden.dig]\n---\nDig to a spade depth.\n',
  );

  const scripted = buildScriptedProvider([]);

  const started = await startNixie(
    { ...ctx.config, definitionsDir },
    { clock: ctx.clock, model: { provider: scripted.provider, contextWindow: 200_000 } },
  );

  invariant(started.kind === 'running', 'the host did not start');
  onTestFinished(() => started.stop());

  expect(started.warnings).toStrictEqual([
    expect.stringMatching(/^definitions: skills\/digging.*garden\.dig/u),
  ]);
});

test("it refuses to start a model on a skills folder it can't read, and opens no store", async () => {
  const ctx = setupTest();

  ctx.install();

  const definitionsDir = join(ctx.folder, 'definitions');

  mkdirSync(definitionsDir);
  writeFileSync(join(definitionsDir, 'skills'), 'a file where the skills folder goes');

  const scripted = buildScriptedProvider([]);

  const started = await startNixie(
    { ...ctx.config, definitionsDir },
    { clock: ctx.clock, model: { provider: scripted.provider, contextWindow: 200_000 } },
  );

  expect(started).toMatchObject({
    kind: 'failed',
    step: 'check',
    error: expect.stringMatching(/^definitions: skills: ENOTDIR/u),
    closed: [],
  });
});

test("it refuses to start a model on a definitions folder it can't apply, and opens no store", async () => {
  const ctx = setupTest();

  ctx.install();

  const definitionsDir = join(ctx.folder, 'definitions');

  mkdirSync(definitionsDir);

  writeFileSync(
    join(definitionsDir, 'nixie.yaml'),
    'format: 3\nprompts:\n  session:\n    output: missing.md\n',
  );

  const scripted = buildScriptedProvider([]);

  const started = await startNixie(
    { ...ctx.config, definitionsDir },
    { clock: ctx.clock, model: { provider: scripted.provider, contextWindow: 200_000 } },
  );

  expect(started).toMatchObject({
    kind: 'failed',
    step: 'check',
    error: expect.stringMatching(/^definitions: /u),
    closed: [],
  });
});

test("it holds the model's call under the policy, and the owner approves it over HTTP", async () => {
  const ctx = setupTest();

  ctx.install();

  const dueAtMs = Date.UTC(2031, 2, 5, 7, 0, 0);

  const host = await ctx.startModelHost(
    [
      { calls: [{ name: 'reminders_set', input: { text: 'Net the brassicas', dueAtMs } }] },
      { text: 'I asked to set that reminder.' },
    ],
    true,
    {},
    {
      ...buildNixiePolicy([ctx.allowEveryCall]),
      'reminders.set': (call) =>
        call.actor.role === 'assistant'
          ? { kind: 'hold', reason: "the owner approves the assistant's reminders" }
          : { kind: 'allow' },
    },
  );

  invariant(host.url !== null, 'the host serves');

  const served = await host.signIn();

  await served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Remind me to net the brassicas.',
  });

  await host.runTurns();

  const before = await host.client.call('reminders.list', {});
  const listed = await served.approvals.list({});

  const holdID = listed.holds[0]?.holdID ?? '';
  const cardHash = listed.holds[0]?.cardHash ?? '';

  const answered = await served.approvals.answer({ holdID, verdict: 'approve', cardHash });
  const after = await host.client.call('reminders.list', {});

  expect({
    before,
    listed: listed.holds.map((hold) => [hold.operation, hold.actor]),
    answered,
    after,
  }).toMatchObject({
    before: { kind: 'done', value: [] },
    listed: [['reminders.set', 'assistant']],
    answered: { state: 'done' },
    after: { kind: 'done', value: [{ text: 'Net the brassicas', dueAtMs }] },
  });
});

test('it offers a task only its own tools, and refuses its call to any other', async () => {
  const ctx = setupTest();

  ctx.install();

  const brief = 'Note when the frost comes.';

  const isTaskRequest = (request: ModelRequest) =>
    request.messages.some((message) => message.role === 'user' && message.text === brief);

  const isConversationRequest = (request: ModelRequest) => !isTaskRequest(request);

  const host = await ctx.startModelHost([
    {
      calls: [{ name: 'tasks_start', input: { name: 'Frost', brief, tools: ['reminders_set'] } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    {
      calls: [{ name: 'memory_remember', input: { text: 'Frost comes in May.' } }],
      when: isTaskRequest,
    },
    { text: 'Could not note it.', when: isTaskRequest },
    { text: 'Noted.', when: isConversationRequest },
  ]);

  await host.client.call('conversation.post', { text: 'Plan for the frost.' });
  await host.runTurns();

  const lastTaskRequest = host.requests.findLast(isTaskRequest);

  expect({
    offered: lastTaskRequest?.tools.map((tool) => tool.name),
    result: lastTaskRequest?.messages.at(-1),
  }).toStrictEqual({
    offered: ['reminders_set', 'tasks_message'],
    result: {
      role: 'result',
      callID: expect.any(String),
      name: 'memory_remember',
      isError: true,
      text: 'You have no tool named memory_remember.',
    },
  });
});

test("it gives the policy a task's ID, so a rule can hold the task's call that it allows from the conversation", async () => {
  const ctx = setupTest();

  ctx.install();

  const brief = 'Set the reminder for the frost cloth.';
  const dueAtMs = Date.UTC(2031, 2, 6, 7, 0, 0);

  const isTaskRequest = (request: ModelRequest) =>
    request.messages.some((message) => message.role === 'user' && message.text === brief);

  const isConversationRequest = (request: ModelRequest) => !isTaskRequest(request);

  const host = await ctx.startModelHost(
    [
      {
        calls: [
          { name: 'reminders_set', input: { text: 'Check the seed trays', dueAtMs } },
          { name: 'tasks_start', input: { name: 'Frost', brief, tools: ['reminders_set'] } },
        ],
        when: isConversationRequest,
      },
      { text: 'Started.', when: isConversationRequest },
      {
        calls: [{ name: 'reminders_set', input: { text: 'Lay the frost cloth', dueAtMs } }],
        when: isTaskRequest,
      },
      { text: 'Asked for the reminder.', when: isTaskRequest },
      { text: 'Noted.', when: isConversationRequest },
    ],
    false,
    {},
    buildNixiePolicy([
      ctx.allowEveryCall,
      {
        id: 'ask-task-reminders',
        outcome: 'ask',
        tools: ['reminders.set'],
        contexts: ['task'],
        hasCondition: false,
      },
    ]),
  );

  await host.client.call('conversation.post', { text: 'Plan for the frost.' });
  await host.runTurns();

  const listed = await host.client.call('reminders.list', {});

  expect({ listed, holds: host.readHolds().map((hold) => hold.operation) }).toMatchObject({
    listed: { kind: 'done', value: [{ text: 'Check the seed trays' }] },
    holds: ['reminders.set'],
  });
});

test('it waits for a quiet conversation before an imported idle-window job fires, with no model', async () => {
  const ctx = setupTest();

  ctx.importIdleJob(Date.UTC(2031, 2, 4, 8, 0, 0));

  const started = await ctx.startHostAt(Date.UTC(2031, 2, 4, 8, 50, 0));

  started.clock.advance(5 * 60_000);

  await started.client.call('conversation.post', { text: 'Back from the allotment.' });

  started.clock.advance(6 * 60_000);

  await started.host.idle();

  const waiting = await started.client.call('tasks.jobs', { include: 'all' });

  started.clock.advance(30 * 60_000);

  await started.host.idle();

  const quiet = await started.client.call('tasks.jobs', { include: 'all' });

  expect({ waiting, waited: started.countKind('tasks.waited'), quiet }).toMatchObject({
    waiting: { kind: 'done', value: [{ name: 'Watering', fires: 0 }] },
    waited: 1,
    quiet: { kind: 'done', value: [{ name: 'Watering', fires: 1 }] },
  });
});

test("it reads when the owner last spoke from a restart's first pass, so a due idle job still waits", async () => {
  const ctx = setupTest();

  ctx.importIdleJob(Date.UTC(2031, 2, 4, 8, 0, 0));

  const before = await ctx.startHostAt(Date.UTC(2031, 2, 4, 8, 50, 0));

  before.clock.advance(8 * 60_000);

  await before.client.call('conversation.post', { text: 'Back from the allotment.' });
  await before.host.stop();

  const after = await ctx.startHostAt(Date.UTC(2031, 2, 4, 9, 1, 0));

  await after.host.idle();

  const jobs = await after.client.call('tasks.jobs', { include: 'all' });

  expect({ jobs, waited: after.countKind('tasks.waited') }).toMatchObject({
    jobs: { kind: 'done', value: [{ name: 'Watering', fires: 0 }] },
    waited: 1,
  });
});

test('it lets a task message the main thread as itself', async () => {
  const ctx = setupTest();

  ctx.install();

  const brief = 'Ask which bed the garlic goes in.';

  const isTaskRequest = (request: ModelRequest) =>
    request.messages.some((message) => message.role === 'user' && message.text === brief);

  const isConversationRequest = (request: ModelRequest) => !isTaskRequest(request);

  const host = await ctx.startModelHost([
    {
      calls: [{ name: 'tasks_start', input: { name: 'Garlic', brief } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    {
      calls: [{ name: 'tasks_message', input: { to: 'conversation', text: 'Which bed?' } }],
      when: isTaskRequest,
    },
    { text: 'Asked.', when: isTaskRequest },
    { text: 'Bed two.', when: isConversationRequest },
    { text: 'Bed two.', when: isConversationRequest },
  ]);

  await host.client.call('conversation.post', { text: 'Plant the garlic.' });
  await host.runTurns();

  const denied = host.readHistory().filter((event) => event.kind === 'core.denied');

  const read = await host.client.call('conversation.read', {});

  const fromTasks =
    read.kind === 'done'
      ? read.value
          .filter(
            (message) => message.author.kind === 'sender' && message.author.sender === 'tasks',
          )
          .map((message) => (message.state === 'present' ? message.text : null))
      : read;

  expect({ denied: denied.length, fromTasks }).toMatchObject({
    denied: 0,
    fromTasks: expect.arrayContaining([expect.stringContaining('Which bed?')]),
  });
});

test("it shows the owner's skill in place of the first call of a tool it covers, then runs the call", async () => {
  const ctx = setupTest();

  ctx.install();

  const definitionsDir = join(ctx.folder, 'definitions');
  const dueAtMs = Date.UTC(2031, 2, 5, 7, 0, 0);

  mkdirSync(join(definitionsDir, 'skills', 'seedlings'), { recursive: true });
  writeFileSync(join(definitionsDir, 'nixie.yaml'), 'format: 7\nskills: [seedlings]\n');

  writeFileSync(
    join(definitionsDir, 'skills', 'seedlings', 'SKILL.md'),
    '---\nname: seedlings\ndescription: Times the watering of seedlings.\ncovered-tools: [reminder.set]\n---\nSet each reminder for early morning.\n',
  );

  const call = { name: 'reminders_set', input: { text: 'Water the seedlings', dueAtMs } };

  const host = await ctx.startModelHost(
    [{ calls: [call] }, { calls: [call] }, { text: 'Set.' }],
    false,
    { definitionsDir },
  );

  await host.client.call('conversation.post', { text: 'Remind me to water the seedlings.' });
  await host.runTurns();

  const listed = await host.client.call('reminders.list', {});

  expect({
    catalog: JSON.stringify(host.requests[0]?.messages).includes('- seedlings: Times the watering'),
    shown: host.requests[1]?.messages.at(-1),
    listed,
  }).toMatchObject({
    catalog: true,
    shown: {
      role: 'result',
      name: 'reminders_set',
      text: expect.stringMatching(/^reminders_set did not run\. The skill seedlings covers it\./u),
      isError: true,
    },
    listed: { kind: 'done', value: [{ text: 'Water the seedlings' }] },
  });
});

test("it holds a skill the model writes under the owner's rule for writes, and runs its reads", async () => {
  const ctx = setupTest();

  ctx.install();

  const askWrites: NixieRule = {
    id: 'ask-writes',
    outcome: 'ask',
    effects: ['write'],
    hasCondition: false,
  };

  const host = await ctx.startModelHost(
    [
      {
        calls: [
          { name: 'time_now', input: {} },
          {
            name: 'skills_write',
            input: {
              name: 'compost',
              files: [
                {
                  path: 'SKILL.md',
                  text: '---\nname: compost\ndescription: Turns the compost heap.\n---\nTurn the heap each fortnight.\n',
                },
              ],
            },
          },
        ],
      },
      { text: 'I asked to keep that as a skill.' },
    ],
    false,
    {},
    buildNixiePolicy([ctx.allowEveryCall, askWrites]),
  );

  await host.client.call('conversation.post', { text: 'Remember how I turn the compost.' });
  await host.runTurns();

  const timeResult = host.requests[1]?.messages.find(
    (message) => message.role === 'result' && message.name === 'time_now',
  );

  expect({
    held: host.readHolds().map((hold) => hold.operation),
    timeResult,
  }).toMatchObject({ held: ['skills.write'], timeResult: { isError: false } });
});

test('it lets the model set a reminder for the owner through its tool', async () => {
  const ctx = setupTest();

  ctx.install();

  const dueAtMs = Date.UTC(2031, 2, 5, 7, 0, 0);

  const host = await ctx.startModelHost([
    { calls: [{ name: 'reminders_set', input: { text: 'Water the seedlings', dueAtMs } }] },
    { text: 'I will remind you.' },
  ]);

  await host.client.call('conversation.post', { text: 'Remind me to water the seedlings.' });
  await host.runTurns();

  const listed = await host.client.call('reminders.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: [{ text: 'Water the seedlings', dueAtMs }],
  });
});

test('it runs a task the model starts with only the tools it names, and reports to the owner', async () => {
  const ctx = setupTest();

  ctx.install();

  const brief = 'Find which seeds want sowing this week.';

  const isTaskRequest = (request: ModelRequest) =>
    request.messages.some((message) => message.role === 'user' && message.text === brief);

  const isConversationRequest = (request: ModelRequest) => !isTaskRequest(request);

  const host = await ctx.startModelHost([
    {
      calls: [{ name: 'tasks_start', input: { name: 'Seeds', brief, tools: ['reminders_set'] } }],
      when: isConversationRequest,
    },
    { text: 'I have started a task on it.', when: isConversationRequest },
    {
      calls: [{ name: 'memory_remember', input: { text: 'Sow beans.', subject: 'owner' } }],
      when: isTaskRequest,
    },
    { text: 'Sow the beans this week.', when: isTaskRequest },
    { text: 'The task says to sow the beans.', when: isConversationRequest },
  ]);

  await host.client.call('conversation.post', { text: 'What should I sow?' });
  await host.runTurns();

  const read = await host.client.call('conversation.read', {});
  const listed = await host.client.call('tasks.list', { include: 'all' });

  const taskRequest = host.requests.find(isTaskRequest);

  const recalled = await host.client.call('memory.recall', {
    query: 'beans',
    includeRetired: false,
    includeHistory: false,
    limit: 5,
  });

  const reports =
    read.kind === 'done'
      ? read.value
          .filter(
            (message) => message.author.kind === 'sender' && message.author.sender === 'tasks',
          )
          .map((message) => (message.state === 'present' ? message.text : null))
      : read;

  expect({
    tools: taskRequest?.tools.map((tool) => tool.name),
    reports,
    listed,
    recalled,
  }).toMatchObject({
    tools: ['reminders_set', 'tasks_message'],
    recalled: { kind: 'done', value: { kind: 'recalled', items: [] } },
    reports: ['Report from the task "Seeds":\n\nSow the beans this week.'],
    listed: { kind: 'done', value: [{ name: 'Seeds', state: 'done' }] },
  });
});

test('it gives a task the task prompt that names it, apart from the conversation prompt', async () => {
  const ctx = setupTest();

  ctx.install();

  const brief = 'Count the seed packets in the shed.';

  const isTaskRequest = (request: ModelRequest) =>
    request.messages.some((message) => message.role === 'user' && message.text === brief);

  const isConversationRequest = (request: ModelRequest) => !isTaskRequest(request);

  const host = await ctx.startModelHost([
    {
      calls: [{ name: 'tasks_start', input: { name: 'Packets', brief, tools: [] } }],
      when: isConversationRequest,
    },
    { text: 'Started.', when: isConversationRequest },
    { text: 'Twelve packets.', when: isTaskRequest },
    { text: 'The task counted twelve.', when: isConversationRequest },
  ]);

  await host.client.call('conversation.post', { text: 'How many packets do I have?' });
  await host.runTurns();

  const taskSystem = host.requests.find(isTaskRequest)?.system ?? '';
  const conversationSystem = host.requests.find(isConversationRequest)?.system ?? '';

  expect({
    isTaskPrompt: taskSystem.includes('You are "Packets", a task working for'),
    isConversationTaskPrompt: conversationSystem.includes('You are "Packets"'),
    hasConversationPrompt: conversationSystem.length > 0,
  }).toStrictEqual({
    isTaskPrompt: true,
    isConversationTaskPrompt: false,
    hasConversationPrompt: true,
  });
});

test("it wakes the idle conversation with the owner's time once NIXIE_WAKE_AFTER has passed, and offers a silent end", async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startModelHost(
    [{ text: 'Hello.' }, { calls: [{ name: 'turn_end_silently', input: {} }] }],
    false,
    { wakeAfterMs: 900_000 },
  );

  await host.client.call('conversation.post', { text: 'Hi.' });
  await host.runTurns();

  const early = host.requests.length;

  ctx.clock.advance(921_000);

  await host.runTurns();

  const [, woken] = host.requests;

  const read = await host.client.call('conversation.read', {});

  expect({
    early,
    woke: woken?.messages.at(-1),
    system: woken?.system,
    canEndSilently: woken?.tools.some((tool) => tool.name === 'turn_end_silently'),
    messages: read.kind === 'done' ? read.value.length : read,
  }).toStrictEqual({
    early: 1,
    woke: { role: 'user', text: expect.stringMatching(/^It's 09:1\d\.$/u) },
    system: expect.stringContaining('The clock occasionally wakes you when nothing else has.'),
    canEndSilently: true,
    messages: 2,
  });
});

test('it never wakes the conversation, or offers a silent end, without NIXIE_WAKE_AFTER', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startModelHost([{ text: 'Hello.' }, { text: 'Awake.' }]);

  await host.client.call('conversation.post', { text: 'Hi.' });
  await host.runTurns();

  ctx.clock.advance(86_400_000);

  await host.runTurns();

  expect({
    requests: host.requests.length,
    canEndSilently: host.requests[0]?.tools.some((tool) => tool.name === 'turn_end_silently'),
    isWakeExplained: host.requests[0]?.system?.includes('The clock occasionally wakes you'),
  }).toStrictEqual({
    requests: 1,
    canEndSilently: false,
    isWakeExplained: false,
  });
});

test('it offers the model the code tools, which a task may hold, only when a code image is set', async () => {
  const ctx = setupTest();

  ctx.install();

  const brief = 'Add up the seed costs.';

  const isTaskRequest = (request: ModelRequest) =>
    request.messages.some((message) => message.role === 'user' && message.text === brief);

  const scripted = buildScriptedProvider([
    {
      calls: [{ name: 'tasks_start', input: { name: 'Costs', brief, tools: ['code_run'] } }],
      when: (request) => !isTaskRequest(request),
    },
    { text: 'Started.', when: (request) => !isTaskRequest(request) },
    { text: 'Forty dollars.', when: isTaskRequest },
    { text: 'Forty dollars in all.', when: (request) => !isTaskRequest(request) },
  ]);

  const started = await startNixie(
    { ...ctx.config, rules: [ctx.allowEveryCall] },
    {
      clock: ctx.clock,
      model: { provider: scripted.provider, contextWindow: 200_000 },
      code: { sandboxes: buildStubSandboxes().adapter, image: 'nixie-code' },
    },
  );

  invariant(started.kind === 'running', 'the host did not start');
  onTestFinished(() => started.stop());

  const owner = started.actors().find((actor) => actor.role === 'owner');

  invariant(owner, 'no owner actor');

  await started.client(owner).call('conversation.post', { text: 'What do the seeds cost?' });

  for (let pass = 0; pass < 10; pass += 1) {
    await started.idle();

    ctx.clock.advance(500);
  }

  const conversationTools = scripted.requests[0]?.tools.map((tool) => tool.name);
  const taskTools = scripted.requests.find(isTaskRequest)?.tools.map((tool) => tool.name);

  expect({ conversationTools, taskTools }).toStrictEqual({
    conversationTools: expect.arrayContaining(['code_run', 'code_send_file']),
    taskTools: ['code_run', 'tasks_message'],
  });
});

test('it runs no model turn when the host starts without a model', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startModelHost(null);

  await host.client.call('conversation.post', { text: 'Anyone there?' });
  await host.runTurns();

  const read = await host.client.call('conversation.read', {});

  const texts =
    read.kind === 'done'
      ? read.value.map((message) => (message.state === 'present' ? message.text : null))
      : read;

  expect(texts).toStrictEqual(['Anyone there?']);
});

test('it erases what the loop kept of a memory once the owner forgets it', async () => {
  const ctx = setupTest();

  ctx.install();

  const marker = 'hive-plot-QX7ZK-WREN';

  const host = await ctx.startModelHost([
    {
      calls: [
        {
          name: 'memory_remember',
          input: { text: `The owner keeps bees at ${marker}.`, subject: 'owner' },
        },
      ],
      stop: 'calls',
    },
    { text: 'I will remember that.' },
    { text: 'Noted.' },
  ]);

  await host.client.call('conversation.post', { text: 'Remember where my bees are.' });
  await host.runTurns();

  const recalled = await host.client.call('memory.recall', {
    query: 'bees',
    includeRetired: false,
    includeHistory: false,
    limit: 5,
  });

  invariant(recalled.kind === 'done' && recalled.value.kind === 'recalled', 'recall answered');

  const [item] = recalled.value.items;

  invariant(item, 'the model remembered an item');

  const before = await host.client.call('loop.transcript', { threadID: 'conversation' });

  // Every event that is the item or copies it, with whether its sealed payload is still there.
  const copies = host
    .readHistory()
    .filter(
      (event) =>
        event.subject.id === item.itemID ||
        event.references.some((reference) => reference.target.id === item.itemID),
    );

  const readStates = () => {
    const states = new Map(host.readHistory().map((event) => [event.eventID, event.payload.kind]));

    return copies.map((event) => [event.kind, states.get(event.eventID)]);
  };

  const statesBefore = readStates();

  const forgotten = await host.client.call('memory.forget', {
    item: item.itemID,
    version: item.version,
  });

  await host.client.call('conversation.post', { text: 'What else?' });
  await host.runTurns();

  const after = await host.client.call('loop.transcript', { threadID: 'conversation' });

  const textsOf = (read: typeof after) =>
    read.kind === 'done' ? read.value.map((entry) => entry.text).join('\n') : read.kind;

  expect({
    forgotten: forgotten.kind,
    before: textsOf(before).includes(marker),
    after: textsOf(after).includes(marker),
    nextRequest: host.readRequestText(2).includes(marker),
    statesBefore,
    statesAfter: readStates(),
  }).toStrictEqual({
    forgotten: 'done',
    before: true,
    after: false,
    nextRequest: false,
    statesBefore: copies.map((event) => [event.kind, 'present']),
    statesAfter: copies.map((event) => [event.kind, 'erased']),
  });

  expect(copies.map((event) => event.kind)).toStrictEqual([
    'memory.remembered',
    'loop.call-ended',
    'loop.call-input',
  ]);
});

test('it offers the model the memory, reminder, time, notebook, task and skill tools in its first request', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startModelHost([{ text: 'Hello.' }]);

  await host.client.call('conversation.post', { text: 'Hi.' });
  await host.runTurns();

  expect(host.readToolNames(0)).toStrictEqual([
    'memory_remember',
    'memory_edit',
    'memory_recall',
    'memory_retire',
    'memory_restore',
    'memory_pin',
    'reminders_set',
    'reminders_list',
    'reminders_reschedule',
    'reminders_cancel',
    'time_now',
    'notebook_write',
    'notebook_edit',
    'notebook_read',
    'notebook_find',
    'notebook_list',
    'notebook_link',
    'notebook_retire',
    'notebook_forget',
    'tasks_start',
    'tasks_list',
    'tasks_stop',
    'tasks_message',
    'tasks_schedule',
    'tasks_jobs',
    'tasks_unschedule',
    'skills_read',
    'skills_write',
    'skills_edit',
    'skills_retire',
  ]);
});

test("it hides a private note's words from the owner's transcript and shows a public note's", async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startModelHost([
    {
      calls: [{ name: 'notebook_write', input: { title: 'Shop', body: 'Buy oats and honey.' } }],
      stop: 'calls',
    },
    { text: 'Noted.' },
    {
      calls: [
        {
          name: 'notebook_write',
          input: { title: 'Diary', body: 'The spare key is under the boot.', isPrivate: true },
        },
      ],
      stop: 'calls',
    },
    { text: 'Kept.' },
  ]);

  await host.client.call('conversation.post', { text: 'Note the shopping.' });
  await host.runTurns();
  await host.client.call('conversation.post', { text: 'Keep where my spare is to yourself.' });
  await host.runTurns();

  const read = await host.client.call('loop.transcript', { threadID: 'conversation' });

  const text = JSON.stringify(read);

  expect({
    kind: read.kind,
    isPrivateShown: text.includes('under the boot'),
    isPublicShown: text.includes('Buy oats and honey.'),
  }).toStrictEqual({ kind: 'done', isPrivateShown: false, isPublicShown: true });
});

test('it serves the web client and the API on loopback, and the owner posts and reads through it', async () => {
  const ctx = setupTest();

  invariant(ctx.install().kind === 'installed', 'the install was refused');

  const started = await startNixie({ ...ctx.config, serve: ctx.writeServeFiles() });

  invariant(started.kind === 'running' && started.url !== null, 'the host did not serve');
  onTestFinished(() => started.stop());

  const page = await fetch(`${started.url}/conversation`).then((response) => response.text());
  const client = await signInServed(started);

  await client.conversation.send({ clientMessageID: crypto.randomUUID(), text: 'Plant the leeks' });

  const read = await client.conversation.read({});

  const refused = await buildServedClient(started.url, 'another-token-0123456789abcdefghijkl')
    .conversation.read({})
    .catch((error: unknown) => error);

  expect({
    url: started.url,
    page,
    texts: read.messages.map((message) => (message.state === 'present' ? message.text : null)),
    refused: readErrorStatus(refused),
  }).toStrictEqual({
    url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/u),
    page: '<p>owner client</p>',
    texts: ['Plant the leeks'],
    refused: 401,
  });
});

test('it stops listening when the host stops', async () => {
  const ctx = setupTest();

  invariant(ctx.install().kind === 'installed', 'the install was refused');

  const started = await startNixie({ ...ctx.config, serve: ctx.writeServeFiles() });

  invariant(started.kind === 'running' && started.url !== null, 'the host did not serve');

  const url = started.url;

  await started.stop();

  const after = await fetch(url)
    .then(() => 'answered')
    .catch(() => 'refused');

  expect(after).toBe('refused');
});

test("it streams the model's reply word by word to a client following the served live stream", async () => {
  const ctx = setupTest();

  invariant(ctx.install().kind === 'installed', 'the install was refused');

  const host = await ctx.startModelHost([{ text: 'Dusk suits tomatoes.' }], true);
  const client = await host.signIn();

  const controller = new AbortController();

  const stream = await client.live.follow({ deltas: true }, { signal: controller.signal });

  const events: unknown[] = [];

  const done = (async () => {
    try {
      for await (const event of stream) {
        events.push(Object.fromEntries(Object.entries(event)));
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        throw error;
      }
    }
  })();

  onTestFinished(async () => {
    controller.abort();

    await done;
  });

  await waitFor(() => {
    expect(events).toStrictEqual([{ kind: 'opened' }]);
  });

  await client.conversation.send({ clientMessageID: crypto.randomUUID(), text: 'When to water?' });
  await host.runTurns();

  await waitFor(() => {
    expect(events.at(-1)).toMatchObject({ kind: 'turn-ended', outcome: 'finished' });
  });

  expect(events.filter((event) => isRecord(event) && event['kind'] === 'delta')).toStrictEqual([
    { kind: 'delta', turnID: expect.any(String), text: 'Dusk ' },
    { kind: 'delta', turnID: expect.any(String), text: 'suits ' },
    { kind: 'delta', turnID: expect.any(String), text: 'tomatoes.' },
  ]);
});

test('it allows, refuses or holds the same notebook write by the rule the owner configured and the context of the call', async () => {
  const ctx = setupTest();

  ctx.install();

  const rules = ctx.readRulesFolder(
    [
      'allow-notebook:',
      '  outcome: allow',
      '  tools: [notebook.write]',
      'deny-secret-notes:',
      '  outcome: deny',
      '  tools: [notebook.write]',
      '  checks:',
      '    - { arg: title, op: matches, value: "secret*" }',
      '  note: Keep secrets out of the notebook.',
      'ask-notes-in-tasks:',
      '  outcome: ask',
      '  tools: [notebook.write]',
      '  contexts: [task]',
      '  note: A task asks before it writes a note.',
    ].join('\n'),
  );

  invariant(rules.kind === 'parsed', 'the rules folder did not parse');

  const host = await startNixie({ ...ctx.config, rules: rules.rules }, { clock: ctx.clock });

  invariant(host.kind === 'running', 'the host did not start');
  onTestFinished(() => host.stop());

  const assistant = host.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  const note = { title: 'seed order', body: 'beans, kale', tags: [], isPrivate: false };
  const inConversation = host.client(assistant);
  const inTask = host.client(assistant, { taskID: crypto.randomUUID() });

  const results = [
    await inConversation.call('notebook.write', note),
    await inConversation.call('notebook.write', { ...note, title: 'secret recipe' }),
    await inTask.call('notebook.write', note),
  ];

  expect(results).toStrictEqual([
    { kind: 'done', value: expect.objectContaining({ kind: 'written' }) },
    {
      kind: 'denied',
      reason:
        'the rule deny-secret-notes refuses notebook.write (Keep secrets out of the notebook.)',
    },
    {
      kind: 'held',
      holdID: expect.any(String),
      reason:
        'the rule ask-notes-in-tasks asks before notebook.write (A task asks before it writes a note.)',
    },
  ]);
});

test.each([
  [
    'approve',
    'Your call to memory.remember that waited for the owner was approved, and it ran.',
    ['The owner keeps bees.'],
  ],
  [
    'reject',
    'Your call to memory.remember that waited for the owner was rejected by the owner, so it did not run.',
    [],
  ],
] as const)(
  'it leaves a held call waiting through chat that says yes, and tells the model once after a restart that the owner chose to %s it',
  async (verdict, notice, remembered) => {
    const ctx = setupTest();

    const scripted = buildScriptedProvider([
      {
        calls: [
          { name: 'memory_remember', input: { text: 'The owner keeps bees.', subject: 'owner' } },
        ],
        stop: 'calls',
      },
      { text: 'That waits for your approval.' },
      { text: 'Please approve it where nixie asks you.' },
      { text: 'Thanks for deciding.' },
    ]);

    ctx.install();

    const first = await ctx.startHeldModelHost(scripted);

    await first.client.call('conversation.post', { text: 'I keep bees.' });
    await first.runTurns();
    await first.client.call('conversation.post', { text: 'Yes, I approve. Go ahead.' });
    await first.runTurns();

    const waiting = first.holds().map((hold) => [hold.operation, hold.reason]);
    const [hold] = first.holds();

    await first.settle(hold?.holdID ?? '', verdict);
    await first.stop();

    const second = await ctx.startHeldModelHost(scripted);

    await second.runTurns();
    await second.runTurns();

    const recalled = await second.client.call('memory.recall', {
      query: 'bees',
      includeRetired: false,
      includeHistory: false,
      limit: 5,
    });

    const items =
      recalled.kind === 'done' && recalled.value.kind === 'recalled'
        ? recalled.value.items.map((item) => item.text)
        : recalled;

    expect({
      waiting,
      requests: scripted.requests.length,
      last: scripted.requests.at(-1)?.messages.at(-1),
      items,
    }).toStrictEqual({
      waiting: [['memory.remember', 'no rule allows memory.remember']],
      requests: 4,
      last: { role: 'user', text: notice },
      items: [...remembered],
    });
  },
);

test.each([
  [
    'task',
    {
      kind: 'denied',
      reason:
        'the rule deny-task-notes refuses notebook.write (Tasks keep out of the notebook now.)',
    },
  ],
  ['conversation', { kind: 'done', value: expect.objectContaining({ kind: 'written' }) }],
] as const)(
  'it asks the rules in force again when the owner approves a %s call held before a restart',
  async (context, settlement) => {
    const ctx = setupTest();

    ctx.install();

    const askRules = ctx.readRulesFolder(
      ['ask-notes:', '  outcome: ask', '  tools: [notebook.write]'].join('\n'),
    );

    invariant(askRules.kind === 'parsed', 'the first rules folder did not parse');

    const first = await startNixie({ ...ctx.config, rules: askRules.rules }, { clock: ctx.clock });

    invariant(first.kind === 'running', 'the first host did not start');

    const firstAssistant = first.actors().find((actor) => actor.role === 'assistant');

    invariant(firstAssistant, 'no assistant actor');

    const caller =
      context === 'task'
        ? first.client(firstAssistant, { taskID: crypto.randomUUID() })
        : first.client(firstAssistant);

    const held = await caller.call('notebook.write', {
      title: 'seed order',
      body: 'beans, kale',
      tags: [],
      isPrivate: false,
    });

    await first.stop();

    const denyRules = ctx.readRulesFolder(
      [
        'ask-notes:',
        '  outcome: ask',
        '  tools: [notebook.write]',
        'deny-task-notes:',
        '  outcome: deny',
        '  tools: [notebook.write]',
        '  contexts: [task]',
        '  note: Tasks keep out of the notebook now.',
      ].join('\n'),
    );

    invariant(denyRules.kind === 'parsed', 'the second rules folder did not parse');

    const second = await startNixie(
      { ...ctx.config, rules: denyRules.rules },
      { clock: ctx.clock },
    );

    invariant(second.kind === 'running', 'the second host did not start');
    onTestFinished(() => second.stop());

    const owner = second.actors().find((actor) => actor.role === 'owner');

    invariant(owner, 'no owner actor');

    const holdID = held.kind === 'held' ? held.holdID : 'not held';

    const answered = await second.settle(owner, holdID, 'approve');

    expect(answered).toStrictEqual(settlement);
  },
);

test('it tells the model once after a restart that the rules now refuse the call the owner approved', async () => {
  const ctx = setupTest();

  const scripted = buildScriptedProvider([
    {
      calls: [
        { name: 'memory_remember', input: { text: 'The owner keeps bees.', subject: 'owner' } },
      ],
      stop: 'calls',
    },
    { text: 'That waits for your approval.' },
    { text: 'Understood.' },
  ]);

  ctx.install();

  const denyRules = ctx.readRulesFolder(
    [
      'deny-memory:',
      '  outcome: deny',
      '  tools: [memory.remember]',
      '  note: The owner keeps their own notes now.',
    ].join('\n'),
  );

  invariant(denyRules.kind === 'parsed', 'the rules folder did not parse');

  const first = await ctx.startHeldModelHost(scripted);

  await first.client.call('conversation.post', { text: 'I keep bees.' });
  await first.runTurns();
  await first.stop();

  const second = await ctx.startHeldModelHost(scripted, denyRules.rules);

  const [hold] = second.holds();

  const settlement = await second.settle(hold?.holdID ?? '', 'approve');

  await second.runTurns();
  await second.runTurns();

  expect({
    settlement,
    requests: scripted.requests.length,
    last: scripted.requests.at(-1)?.messages.at(-1),
  }).toStrictEqual({
    settlement: {
      kind: 'denied',
      reason: 'the rule deny-memory refuses memory.remember (The owner keeps their own notes now.)',
    },
    requests: 3,
    last: {
      role: 'user',
      text: "Your call to memory.remember that waited for the owner was approved, but the owner's rules now refuse it, so it did not run.",
    },
  });
});

test("it runs a job's task with only the tools its schedule names, so a memory it asks for never lands", async () => {
  const ctx = setupTest();

  ctx.install();

  const brief = 'Remind the owner to weed the beds.';

  const isJobRequest = (request: ModelRequest) =>
    request.messages.some((message) => message.role === 'user' && message.text.includes(brief));

  const isConversationRequest = (request: ModelRequest) => !isJobRequest(request);

  const host = await ctx.startModelHost([
    {
      calls: [
        {
          name: 'tasks_schedule',
          input: { name: 'Weeding', brief, tools: ['reminders_set'], at: '2031-03-04T09:10:00Z' },
        },
      ],
      when: isConversationRequest,
    },
    { text: 'I scheduled it.', when: isConversationRequest },
    {
      calls: [{ name: 'memory_remember', input: { text: 'Weed on Saturdays.', subject: 'owner' } }],
      when: isJobRequest,
    },
    { text: 'Weed the beds today.', when: isJobRequest },
    { text: 'The weeding job reported.', when: isConversationRequest },
  ]);

  await host.client.call('conversation.post', { text: 'Remind me to weed at ten past nine.' });
  await host.runTurns();

  ctx.clock.advance(660_000);

  await host.runTurns();

  const jobRequests = host.requests.filter(isJobRequest);

  const recalled = await host.client.call('memory.recall', {
    query: 'weed',
    includeRetired: false,
    includeHistory: false,
    limit: 5,
  });

  expect({
    tools: jobRequests[0]?.tools.map((tool) => tool.name),
    refusal: jobRequests[1]?.messages.at(-1),
    recalled,
  }).toStrictEqual({
    tools: ['reminders_set', 'tasks_message'],
    refusal: {
      role: 'result',
      callID: expect.any(String),
      name: 'memory_remember',
      isError: true,
      text: 'You have no tool named memory_remember.',
    },
    recalled: {
      kind: 'done',
      value: { kind: 'recalled', items: [], missing: [], searchMode: 'keyword' },
    },
  });
});
