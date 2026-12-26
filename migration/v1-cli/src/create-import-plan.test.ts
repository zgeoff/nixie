import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { createFolderStorage } from '@heynixie/files';
import { field } from '@heynixie/kernel';
import type { Presence } from '@heynixie/kernel';
import { manualClock, waitForQuiet } from '@heynixie/kernel/test-utils';
import { buildListedNixie, systemIDs } from '@heynixie/nixie';
import { buildScriptedModels, startInlineNixie } from '@heynixie/nixie/test-utils';
import { openNodeFolder } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { V1_GOOGLE_TOOL_NAMES } from '@heynixie/v1-google';
import { V1_TOOL_NAMES } from '@heynixie/v1-tasks';
import { createTestLockClient } from '@heynixie/vault/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildNixieForImport } from './build-nixie-for-import.ts';
import { collectToolRenames } from './collect-tool-renames.ts';
import { copyCombinedV1Import } from './test-utils/copy-combined-v1-import.ts';
import type { OwnV1Contents } from './test-utils/copy-combined-v1-import.ts';
import { makeRuleImport } from './test-utils/make-rule-import.ts';

type NixieModel = NonNullable<Parameters<typeof startInlineNixie>[1]['model']>;

// Copies the combined v1 import, or runs one with the test's own v1 contents, then starts it as
// nixie start does, on the test's own clock from the import's time, with a scripted model and no
// prices. The fixture names the v1 data the source holds, so a test can declare what it uses.
async function setupTest(own: OwnV1Contents | null = null) {
  const folder = mkdtempSync(join(tmpdir(), 'v1-cli-import-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const copy = await copyCombinedV1Import(folder, own);

  const clock = manualClock(copy.fixture.startsAtMs);
  const outcome = copy.outcome;
  const rootKeyPath = copy.rootKeyPath;
  const dataPath = copy.dataPath;
  const scripted = buildScriptedProvider();

  const model: NixieModel = {
    ...buildScriptedModels(),
    harness: () => scripted.provider,
  };

  // Starts the imported store as nixie start does, with its queries on the test's own thread.
  const startNixie = async (parts: { readonly origin?: string } = {}) => {
    const started = await startInlineNixie(
      { dataPath, rootKeyPath, homeZone: copy.fixture.ownerZone },
      {
        ...parts,
        fileStorage: createFolderStorage(openNodeFolder(copy.filesDir)),
        clock,
        ids: systemIDs,
        model,
        log: throwHookFailure,
      },
    );

    invariant(started.kind === 'started', () => `no start: ${JSON.stringify(started)}`);

    return started.nixie;
  };

  let nixie = await startNixie();

  onTestFinished(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  return {
    fixture: copy.fixture,
    outcome,
    clock,
    scripted,

    removeFilesFolder: () => {
      rmSync(copy.filesDir, { recursive: true });
    },

    // Stops nixie and starts the same store again.
    restart: async () => {
      await nixie.stop({ graceMs: 0 });

      nixie = await startNixie();
    },

    // Stops nixie and starts the same store again, served to browsers at an address.
    restartAt: async (origin: string) => {
      await nixie.stop({ graceMs: 0 });

      nixie = await startNixie({ origin });
    },
    listPasskeys: () => nixie.you.act('devices.list-passkeys', {}),

    // Taps the passkey that v1 held, in the one signed-in browser.
    tapV1Passkey: async () => {
      const purpose = { kind: 'act', operation: 'rules.change', inputDigest: 'a rule' } as const;

      const listed = await nixie.you.act('devices.list', {});

      invariant(listed.kind === 'done', () => `the list of browsers ended ${listed.kind}`);

      const sessionID = listed.value[0]?.sessionID;

      invariant(sessionID !== undefined, 'no browser is signed in');

      const asked = await nixie.devices.taps.ask({ sessionID, purpose });

      invariant(asked.kind === 'asked', () => `no tap was asked for: ${asked.kind}`);

      const evidence = await copy.authenticator.assert(asked.options);

      return nixie.devices.taps.verify({ sessionID, purpose, evidence });
    },

    // Shows the password of the one entry, with what a tap of a passkey opens.
    showPassword: async (passkeyID: string, presence: Presence) => {
      const vault = await nixie.you.act('vault.read-entries', {});

      invariant(vault.kind === 'done', () => `the read of the vault ended ${vault.kind}`);

      const ref = vault.value.entries[0]?.refs[0];

      invariant(ref !== undefined, 'the vault holds no password');

      const needs = await nixie.tapKeys.readNeeds({ operation: 'secrets.reveal', input: { ref } });

      const kept = needs?.copies.find((one) => one.passkeyID === passkeyID);

      invariant(needs?.opens && kept, 'the passkey has a copy that opens the password');

      const client = createTestLockClient();
      const holder = { kind: 'passkey', passkeyID: copy.authenticator.credentialID } as const;
      const privateKey = client.openCopy(kept.copy, holder, needs.salt);

      invariant(privateKey, 'the passkey opens its copy');

      const key = client.openSealedKey(needs.opens.sealedKey, privateKey);

      invariant(key !== null, 'the lock opens');

      const shown: { result: unknown } = { result: null };

      await nixie.tapKeys.run(
        { keyID: needs.opens.keyID, key, passkeyID },
        needs.for,
        async (noteAction) => {
          shown.result = await nixie.you.act(
            'secrets.reveal',
            { ref },
            { onStarted: noteAction, presence },
          );

          return true;
        },
      );

      return shown.result;
    },
    readWallet: async () => {
      const read = await nixie.you.act('wallet.read', { month: '2026-03' });

      invariant(read.kind === 'done', () => `the read of the wallet ended ${read.kind}`);

      return read.value;
    },
    forgetPurchase: (purchaseID: string) => nixie.you.actByName('wallet.forget', { purchaseID }),
    setReminder: (text: string, dueAtMs: number) =>
      nixie.host
        .capability(nixie.actors.owner, ['reminders.set'], {
          cause: [{ type: 'threads.thread', id: 'conversation' }],
        })
        .act('reminders.set', { name: 'Garden', note: text, when: { at: dueAtMs } }),
    setPrices: () =>
      nixie.host
        .capability(nixie.actors.owner, ['models.choose'])
        .act('models.choose', { task: { provider: 'shed', model: 'orchard-small' } }),
    listPlaces: () =>
      nixie.host.capability(nixie.actors.owner, ['places.list']).act('places.list', {}),
    markPlace: (place: string) =>
      nixie.host.capability(nixie.actors.owner, ['places.mark']).act('places.mark', { place }),
    listServers: () =>
      nixie.host.capability(nixie.actors.owner, ['mcp.list-servers']).act('mcp.list-servers', {}),

    // The name of each rule that nixie holds.
    listRuleNames: async () => {
      const listed = await nixie.host
        .capability(nixie.actors.owner, ['rules.list'])
        .act('rules.list', {});

      invariant(listed.kind === 'done', () => `the rules list ended ${listed.kind}`);

      return listed.value.map((rule) => rule.body?.name);
    },
    readCallsSettings: async () => {
      const read = await nixie.you.act('calls.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value.settings;
    },
    readWakeLimit: async () => {
      const read = await nixie.host
        .capability(nixie.actors.owner, ['tasks.read-wake-limit'])
        .act('tasks.read-wake-limit', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value;
    },
    readTaskRuns: (taskID: string) =>
      nixie.host
        .capability(nixie.actors.owner, ['tasks.runs'])
        .act('tasks.runs', { taskID: field.id('tasks.task').parse(taskID) }),
    postToTask: (to: string, text: string) =>
      nixie.host
        .capability(nixie.actors.owner, ['tasks.post'])
        .act('tasks.post', { to: field.id('tasks.task').parse(to), text }),
    listTasks: () =>
      nixie.host
        .capability(nixie.actors.owner, ['tasks.list'])
        .act('tasks.list', { include: 'all' }),
    listOpenQuestions: () =>
      nixie.host
        .capability(nixie.actors.owner, ['kernel.questions'])
        .act('kernel.questions', { state: 'open' }),
    issueOperatorCode: () => nixie.hostCommands.act('devices.issue-operator-code', {}),
    enrol: (code: string) =>
      nixie.openCapability({ kind: 'signed-out' }).actByName('devices.enrol', {
        clientActionID: 'enrol-laptop',
        code,
        deviceName: 'Laptop',
      }),

    // Opens a file by the ID v1 gave it, as the assistant in a thread.
    openFile: async (v1FileID: string, threadID: string) => {
      const subject = await nixie.host.shortIDs.resolve(v1FileID);

      invariant(subject !== null, `no imported file ${v1FileID}`);

      return nixie.host
        .capability(nixie.actors.assistant, ['files.open'], {
          cause: [{ type: 'threads.thread', id: threadID }],
        })
        .actByName('files.open', { file: subject.id });
    },

    // The text of a file by the ID v1 gave it, as the web route reads it once you opened it.
    readFileText: async (v1FileID: string) => {
      const subject = await nixie.host.shortIDs.resolve(v1FileID);

      invariant(subject !== null, `no imported file ${v1FileID}`);

      const read = await nixie.files.readOpened(subject.id);

      return read.kind === 'read' ? new TextDecoder().decode(read.bytes) : read.kind;
    },
    readMoment: async (shortID: string) => {
      const subject = await nixie.host.shortIDs.resolve(shortID);

      invariant(subject !== null, `no imported moment ${shortID}`);

      return nixie.host
        .capability(nixie.actors.owner, ['moments.read'])
        .actByName('moments.read', { momentID: subject.id, include: 'all' });
    },
    readConversation: () =>
      nixie.host
        .capability(nixie.actors.owner, ['conversation.read'], {
          cause: [{ type: 'threads.thread', id: 'conversation' }],
        })
        .act('conversation.read', {}),
    listReminders: () =>
      nixie.host.capability(nixie.actors.owner, ['reminders.list']).act('reminders.list', {}),
    listAssistantReminders: () =>
      nixie.host.capability(nixie.actors.assistant, ['reminders.list']).act('reminders.list', {}),
    post: (text: string) =>
      nixie.host
        .capability(nixie.actors.owner, ['conversation.post'], {
          cause: [{ type: 'threads.thread', id: 'conversation' }],
        })
        .act('conversation.post', { text }),

    // The thread that each action of an operation ran in.
    listThreadsOf: async (operation: string) => {
      const listed = await nixie.host
        .capability(nixie.actors.owner, ['kernel.activity'])
        .act('kernel.activity', { newestFirst: true });

      invariant(listed.kind === 'done', () => `the activity read ended ${listed.kind}`);

      return listed.value.records
        .filter((record) => record.operation === operation)
        .flatMap(
          (record) => record.cause.findLast((one) => one.type === 'threads.thread')?.id ?? [],
        );
    },
    readTimeAsAssistant: () =>
      nixie.host
        .capability(nixie.actors.assistant, ['time.now'], {
          cause: [{ type: 'threads.thread', id: 'conversation' }],
        })
        .act('time.now', {}),

    // A picture by the ID v1 gave it.
    readImage: async (v1ImageID: string) => {
      const subject = await nixie.host.shortIDs.resolve(v1ImageID);

      invariant(subject !== null, `no imported picture ${v1ImageID}`);

      const read = await nixie.host
        .capability(nixie.actors.owner, ['images.read'])
        .act('images.read', { imageID: field.id('images.image').parse(subject.id) });

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value;
    },

    forgetImage: async (imageID: string) => {
      const forgotten = await nixie.host
        .capability(nixie.actors.owner, ['images.forget'])
        .act('images.forget', { imageID: field.id('images.image').parse(imageID) });

      invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);
    },

    // Forgets the message of the conversation that says exactly the text.
    forgetMessage: async (text: string) => {
      const owner = nixie.host.capability(
        nixie.actors.owner,
        ['conversation.read', 'kernel.forget'],
        { cause: [{ type: 'threads.thread', id: 'conversation' }] },
      );

      const read = await owner.act('conversation.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      const message = read.value.find((one) => one.state === 'present' && one.text === text);

      invariant(message !== undefined, `no message says ${text}`);

      const forgotten = await owner.act('kernel.forget', {
        subject: { type: 'threads.message', id: message.messageID },
      });

      invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);
    },

    // Acts on the screens as you, and gives the value, or what refused it.
    actOnScreens: async (
      operation:
        | 'screens.publish-widget'
        | 'screens.write-widget'
        | 'screens.list'
        | 'screens.list-widgets'
        | 'screens.read-widget'
        | 'screens.edit-widget'
        | 'screens.remove'
        | 'screens.retire'
        | 'screens.forget-widget',
      input: unknown,
    ): Promise<unknown> => {
      const result = await nixie.host
        .capability(nixie.actors.owner, [operation])
        .actByName(operation, input);

      return result.kind === 'done' ? result.value : result;
    },
  };
}

test("it writes the distribution's starter rules after v1's history, and signs a device in", async () => {
  const writeOwnRule = makeRuleImport({
    name: 'ask-before-reminders',
    ruling: 'ask',
    effects: ['reminders.set'],
    note: 'Each new reminder asks.',
  });

  const ctx = await setupTest({
    build: (actors, parts) => {
      const standard = buildNixieForImport(actors, parts);

      return { ...standard, imports: [...standard.imports, writeOwnRule] };
    },
  });

  const issued = await ctx.issueOperatorCode();

  invariant(issued.kind === 'done', () => `no code: ${JSON.stringify(ctx.outcome)}`);

  const enrolled = await ctx.enrol(issued.value.code);
  const conversation = await ctx.readConversation();
  const rules = await ctx.listRuleNames();

  expect({ enrolled, conversation, rules }).toMatchObject({
    enrolled: { kind: 'done' },
    conversation: {
      kind: 'done',
      value: expect.arrayContaining([expect.objectContaining({ state: 'present' })]),
    },
    rules: expect.arrayContaining(['allow-sign-in', 'ask-before-reminders']),
  });
});

test('it refuses when v1 holds rows of a feature that the distribution leaves out', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'v1-cli-import-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const copy = await copyCombinedV1Import(folder, {
    build: (actors, parts) => {
      const standard = buildNixieForImport(actors, parts);
      const features = standard.plan.features.filter((feature) => feature.name !== 'mcp');

      return { ...standard, plan: { ...standard.plan, features } };
    },
  });

  expect(copy.outcome).toStrictEqual({
    kind: 'refused',
    code: 'feature-left-out',
    detail: expect.stringContaining('your distribution has no mcp, and v1 holds rows of it'),
    refusals: [{ code: 'feature-left-out', detail: expect.stringContaining('in mcp_servers') }],
  });
});

test("it refuses when the distribution gives a task another ID than v1's", async () => {
  const folder = mkdtempSync(join(tmpdir(), 'v1-cli-import-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const copy = await copyCombinedV1Import(folder, {
    build: (actors, parts) =>
      buildNixieForImport(actors, { ...parts, readCarriedTask: () => null }),
  });

  expect(copy.outcome).toMatchObject({
    kind: 'refused',
    code: 'verify-failed',
    detail: "v1 task schedule meter: its task doesn't keep the ID of the v1 task it ran as",
  });
});

test('it converts the models and the definitions, and then the tasks that name them', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture).toMatchObject({
    limits: { turns: 40, dollars: 2 },
    tasks: [{ definitionID: 'meter' }],
  });

  invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

  expect(Object.keys(ctx.outcome.manifest.conversions)).toStrictEqual([
    'reminders',
    'models',
    'definitions',
    'spending',
    'calls',
    'tasks',
    'coding',
    'mcp',
    'screens',
  ]);
});

test('it lists each v1 rule in force and writes none', async () => {
  const ctx = await setupTest({
    rules: [
      { id: 'zz-no-revoke', outcome: 'deny', tools: ['devices.revoke'] },
      { id: 'zz-ask-schedules', outcome: 'ask', effects: ['schedule'] },
    ],
  });

  invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

  const names = await ctx.listRuleNames();

  expect({
    listed: ctx.outcome.manifest.unseen.filter((entry) => entry.importer === 'rules'),
    written: names.filter((name) => name === undefined || name.startsWith('zz-')),
  }).toStrictEqual({
    listed: [
      {
        importer: 'rules',
        what: 'v1 rule zz-ask-schedules',
        detail: expect.stringContaining('last changed at 2026-12-01T00:00:00.000Z'),
      },
      {
        importer: 'rules',
        what: 'v1 rule zz-no-revoke',
        detail: expect.stringContaining('last changed at 2026-12-01T00:00:00.000Z'),
      },
    ],
    written: [],
  });
});

test('it brings a v1 tool server with your description of it, which then waits for you to sign in', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.servers).toStrictEqual([{ name: 'orchard', about: 'Counts the trees.' }]);

  const listed = await ctx.listServers();

  expect(listed).toMatchObject({
    kind: 'done',
    value: {
      servers: [
        {
          name: 'orchard',
          about: 'Counts the trees.',
          url: 'https://orchard.example/mcp',
          access: 'needs-sign-in',
          signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'], isEnded: false },
          tools: null,
        },
      ],
    },
  });
});

test("it drops v1's budgets and its limits on searches and turns, and names each one in the report", async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.budgets).toStrictEqual([
    { id: 'call-day', counts: 'tool:call', micros: 1_000_000, period: 'day' },
    { id: 'web.search-day', counts: 'tool:web.search', micros: 2_500_000, period: 'day' },
  ]);

  invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

  expect(ctx.outcome.manifest.conversions['spending']).toStrictEqual({
    applied: [],
    pending: [],
    unrepresentable: [
      'budgets.audio.listen-day',
      'budgets.audio.listen-month',
      'budgets.call-day',
      'budgets.call-month',
      'budgets.image.draw-day',
      'budgets.image.draw-month',
      'budgets.web.search-day',
      'budgets.web.search-month',
      'search.daily_call_cap',
      'models.limits.day.turns',
      'models.limits.month.turns',
    ].map((what) => ({ what, detail: expect.stringMatching(/^dropped.* because /u) })),
  });
});

test("it keeps v1's do not disturb, and names it in the report", async () => {
  const ctx = await setupTest();

  invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

  const settings = await ctx.readCallsSettings();

  expect({
    isOn: settings.doNotDisturb,
    applied: ctx.outcome.manifest.conversions['calls']?.applied,
  }).toStrictEqual({
    isOn: true,
    applied: [{ what: 'do not disturb', detail: 'set as v1 had it' }],
  });
});

test("it carries a v1 quiet-time task schedule over as a task that keeps the newest v1 task's ID and waits for the same quiet", async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.tasks).toStrictEqual([
    {
      taskID: 'meterrun01',
      definitionID: 'meter',
      tools: ['reminder.set', 'time.now'],
      schedule: {
        every: 'day',
        window: { from: '07:00', until: '17:00' },
        idleMinutes: 30,
        zone: 'owner',
        catchUp: 'once',
      },
    },
  ]);

  const listed = await ctx.listTasks();

  invariant(listed.kind === 'done', () => `no tasks: ${JSON.stringify(listed)}`);

  expect(listed.value.tasks).toStrictEqual([
    expect.objectContaining({
      name: 'Meter',
      state: 'waiting',
      isOngoing: false,
      taskID: 'meterrun01',
      tools: ['time_now', 'reminders_set'],
      startsOn: 'conversation.quiet',
    }),
  ]);
});

test('it leaves a kept idle run asleep until a message reaches its old task with its past', async () => {
  const ctx = await setupTest({ idleTask: true });

  await waitForQuiet();

  const before = await ctx.readTaskRuns('pondwatch1');

  invariant(before.kind === 'done', 'the owner reads the imported task');

  expect(before.value.runs).toHaveLength(0);

  const requests: string[] = [];

  ctx.scripted.push({
    when: (request) => {
      const messages = JSON.stringify(request.messages);

      requests.push(messages);

      return messages.includes('Watch the pond.');
    },
    text: 'Two frogs.',
  });

  await ctx.postToTask('pondwatch1', 'How many today?');

  await waitFor(async () => {
    const after = await ctx.readTaskRuns('pondwatch1');

    invariant(after.kind === 'done', 'the task has runs');

    expect(after.value.runs).toHaveLength(1);
    expect(requests).toContainEqual(expect.stringContaining('How many today?'));
  });

  const request = requests.find((text) => text.includes('How many today?'));

  expect(request).toContain('Watch the pond.');
  expect(request).toContain('The water is clear.');
  expect(request).toContain('Look for frogs.');
});

test('it reads a v1 moment back whole, with the tool use that v1 only pointed at in its place', async () => {
  const ctx = await setupTest();

  const kept = ctx.fixture.moment;

  const read = await ctx.readMoment(kept.shortID);

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      momentID: kept.momentID,
      title: kept.title,
      isTitleYours: false,
      version: 3,
      state: 'active',
      threadID: 'conversation',
      note: { text: kept.note },
      reflections: [kept.reflection],
      recordCount: 4,
      entries: [
        { who: 'user', text: 'SYNTH-alpha' },
        { who: 'user', text: null },
        {
          name: kept.toolUse.tool,
          outcome: 'done',
          input: JSON.stringify(kept.toolUse.input),
          result: JSON.stringify(kept.toolUse.result),
        },
        { who: 'assistant', text: 'Here is the meter log.' },
      ],
      next: null,
    },
  });
});

test('it opens no card for a task it brings over', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.tasks).toStrictEqual([expect.objectContaining({ taskID: 'meterrun01' })]);

  const listed = await ctx.listTasks();
  const questions = await ctx.listOpenQuestions();

  invariant(listed.kind === 'done', () => `no tasks: ${JSON.stringify(listed)}`);
  invariant(questions.kind === 'done', () => `the questions read ended ${questions.kind}`);

  expect({
    tasks: listed.value.tasks,
    asked: questions.value.map((question) => question.operation),
  }).toStrictEqual({
    tasks: [expect.objectContaining({ taskID: 'meterrun01', state: 'waiting' })],
    asked: [],
  });
});

test("it keeps a v1 task's file with its converted task, and out of the conversation", async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.files).toContainEqual({
    fileID: 'meterraw01',
    taskID: 'meterrun01',
    path: 'out/raw.csv',
    text: '412,413',
    sentTo: null,
  });

  const inTask = await ctx.openFile('meterraw01', 'tasks/meterrun01');
  const inConversation = await ctx.openFile('meterraw01', 'conversation');
  const text = await ctx.readFileText('meterraw01');

  expect({ inTask, inConversation, text }).toMatchObject({
    inTask: { kind: 'done', value: { name: 'raw.csv', bytes: 7 } },
    inConversation: { kind: 'refused', refusal: { kind: 'no-file' } },
    text: '412,413',
  });
});

test('it reads an imported file from the files folder after a start', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.files).toContainEqual({
    fileID: 'meterlog01',
    taskID: 'meterrun01',
    path: 'out/log.txt',
    text: 'reading 412',
    sentTo: 'conversation',
  });

  const inFolder = await ctx.readFileText('meterlog01');

  ctx.removeFilesFolder();

  const withoutFolder = await ctx.readFileText('meterlog01');

  expect({ inFolder, withoutFolder }).toStrictEqual({
    inFolder: 'reading 412',
    withoutFolder: 'missing',
  });
});

test('it lets the conversation read a file v1 sent it, and delivers an overdue v1 reminder once, with no send again', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.files).toContainEqual({
    fileID: 'meterlog01',
    taskID: 'meterrun01',
    path: 'out/log.txt',
    text: 'reading 412',
    sentTo: 'conversation',
  });

  expect(ctx.fixture.reminders).toContainEqual({
    reminderID: 'aaaaaaaa-0000-4000-8000-000000000071',
    name: 'Overdue call',
    atMs: ctx.fixture.startsAtMs - 3_600_000,
    origin: 'conversation',
  });

  const sent = await ctx.openFile('meterlog01', 'conversation');

  const read = await waitFor(async () => {
    const result = await ctx.readConversation();

    invariant(result.kind === 'done', () => `no conversation: ${JSON.stringify(result)}`);
    invariant(result.value.length === 4, 'the overdue reminder is not delivered yet');

    return result.value;
  });

  expect({
    sent,
    messages: read.map((message) => ({
      state: message.state,
      text: message.state === 'present' ? message.text : null,
    })),
  }).toStrictEqual({
    sent: expect.objectContaining({
      kind: 'done',
      value: { name: 'log.txt', mediaType: 'text/plain', bytes: 11 },
    }),
    messages: [
      { state: 'present', text: 'SYNTH-alpha' },
      { state: 'forgotten', text: null },
      { state: 'present', text: 'Here is the meter log.' },
      {
        state: 'present',
        text: 'Reminder: Overdue call\nName: Overdue call\nIt was set for Mon 2 Mar, 22:00, Sydney, and came 1 h late.',
      },
    ],
  });
});

test('it goes on with a v1 repeat from the last time v1 handled, so the time it missed comes once and says how late', async () => {
  const ctx = await setupTest({
    repeats: [
      {
        reminderID: 'aaaaaaaa-0000-4000-8000-000000000081',
        shortID: 'rp1',
        name: 'Ferns',
        note: 'Water the ferns',
        schedule: { repeat: { frequency: 'daily', at: ['16:00'] }, zone: 'owner', catchUp: 'once' },
        setAtMs: Date.parse('2026-02-27T00:00:00Z'),
        firedAt: ['2026-03-01T05:00:01Z'],

        // 16:00 on 1 March in Sydney. The import runs at 23:00 on 2 March.
        after: '2026-03-01T05:00:00Z',
        hold: null,
      },
    ],
  });

  const texts = await waitFor(async () => {
    const read = await ctx.readConversation();

    invariant(read.kind === 'done', () => `no conversation: ${JSON.stringify(read)}`);

    const ferns = read.value.flatMap((message) =>
      message.state === 'present' && message.text.includes('ferns') ? [message.text] : [],
    );

    expect(ferns).not.toBeEmpty();

    return ferns;
  });

  const listed = await ctx.listReminders();

  invariant(listed.kind === 'done', 'the reminders list');

  expect({
    texts,
    next: listed.value.reminders
      .filter((reminder) => reminder.name === 'Ferns')
      .map((reminder) => reminder.nextAtMs),
  }).toStrictEqual({
    texts: [
      'Reminder: Water the ferns\nName: Ferns\nIt was set for Mon 2 Mar, 16:00, Sydney, and came 7 h late.',
    ],
    next: [Date.parse('2026-03-03T05:00:00Z')],
  });
});

test('it converts nothing again on a second start, and delivers the overdue v1 reminder no second time', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.reminders).toContainEqual({
    reminderID: 'aaaaaaaa-0000-4000-8000-000000000071',
    name: 'Overdue call',
    atMs: ctx.fixture.startsAtMs - 3_600_000,
    origin: 'conversation',
  });

  await waitFor(async () => {
    const result = await ctx.readConversation();

    invariant(result.kind === 'done' && result.value.length === 4, 'no first delivery yet');
  });

  await ctx.restart();
  await ctx.setReminder('Check the meter again', ctx.clock.now() + 60_000);

  ctx.clock.advance(60_000);

  const read = await waitFor(async () => {
    const result = await ctx.readConversation();

    invariant(result.kind === 'done', () => `no conversation: ${JSON.stringify(result)}`);
    invariant(result.value.length === 5, 'the later reminder is not delivered yet');

    return result.value;
  });

  const tasks = await ctx.listTasks();
  const reminders = await ctx.listReminders();

  invariant(
    tasks.kind === 'done' && reminders.kind === 'done',
    'the owner reads tasks and reminders',
  );

  expect({
    texts: read.map((message) => (message.state === 'present' ? message.text : null)),
    tasks: tasks.value.tasks.map((task) => String(task.taskID)),
    scheduled: reminders.value.reminders
      .filter((reminder) => reminder.state === 'scheduled')
      .map((reminder) => String(reminder.reminderID)),
  }).toStrictEqual({
    texts: [
      'SYNTH-alpha',
      null,
      'Here is the meter log.',
      'Reminder: Overdue call\nName: Overdue call\nIt was set for Mon 2 Mar, 22:00, Sydney, and came 1 h late.',
      'Reminder: Check the meter again\nName: Garden\nIt was set for Mon 2 Mar, 23:01, Sydney.',
    ],
    tasks: ['meterrun01'],
    scheduled: ['aaaaaaaa-0000-4000-8000-000000000072'],
  });
});

test('it keeps a future v1 reminder scheduled', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.reminders.map((reminder) => reminder.reminderID)).toStrictEqual([
    'aaaaaaaa-0000-4000-8000-000000000071',
    'aaaaaaaa-0000-4000-8000-000000000072',
  ]);

  expect(ctx.fixture.reminders).toContainEqual({
    reminderID: 'aaaaaaaa-0000-4000-8000-000000000072',
    name: 'Future walk',
    atMs: ctx.fixture.startsAtMs + 86_400_000,
    origin: 'migration',
  });

  // The overdue reminder is delivered on the timers' first round, which the start does not wait on.
  await waitFor(async () => {
    const result = await ctx.readConversation();

    invariant(result.kind === 'done' && result.value.length === 4, 'no overdue delivery yet');
  });

  const listed = await ctx.listReminders();

  invariant(listed.kind === 'done', () => `no reminders: ${JSON.stringify(listed)}`);

  expect(
    listed.value.reminders
      .filter((reminder) => reminder.state === 'scheduled')
      .map((reminder) => String(reminder.reminderID)),
  ).toStrictEqual(['aaaaaaaa-0000-4000-8000-000000000072']);
});

test('it lists every imported reminder for both the assistant and the owner, the one v1 moved in at start-up too', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.reminders.map((reminder) => reminder.reminderID)).toStrictEqual([
    'aaaaaaaa-0000-4000-8000-000000000071',
    'aaaaaaaa-0000-4000-8000-000000000072',
  ]);

  const owner = await ctx.listReminders();
  const assistant = await ctx.listAssistantReminders();

  invariant(owner.kind === 'done', () => `no owner list: ${JSON.stringify(owner)}`);
  invariant(assistant.kind === 'done', () => `no assistant list: ${JSON.stringify(assistant)}`);

  expect({
    owner: owner.value.reminders.map((reminder) => String(reminder.reminderID)).toSorted(),
    assistant: assistant.value.reminders.map((reminder) => String(reminder.reminderID)).toSorted(),
  }).toStrictEqual({
    owner: ['aaaaaaaa-0000-4000-8000-000000000071', 'aaaaaaaa-0000-4000-8000-000000000072'],
    assistant: ['aaaaaaaa-0000-4000-8000-000000000071', 'aaaaaaaa-0000-4000-8000-000000000072'],
  });
});

test('it lets the host issue the first code on an imported store that nobody signed in to', async () => {
  const ctx = await setupTest();
  const issued = await ctx.issueOperatorCode();

  expect(issued).toMatchObject({ kind: 'done', value: { code: expect.any(String) } });
});

test('it signs a device in with that code, unasked, on an imported store', async () => {
  const ctx = await setupTest();
  const issued = await ctx.issueOperatorCode();

  invariant(issued.kind === 'done', 'the host issued no code');

  const enrolled = await ctx.enrol(issued.value.code);

  expect(enrolled).toMatchObject({
    kind: 'done',
    value: { kind: 'enrolled', sessionID: expect.any(String) },
  });
});

test('it lists what v1 bought, and a forget there takes the item and leaves the amounts', async () => {
  const ctx = await setupTest();
  const before = await ctx.readWallet();
  const forgotten = await ctx.forgetPurchase('p7k2m9x4qd');
  const after = await ctx.readWallet();

  const kept = {
    purchaseID: 'p7k2m9x4qd',
    atMs: ctx.fixture.startsAtMs - 3_600_000,
    shop: 'shop.example',
    amount: '8.00 USD',
    charged: '8.00 USD',
    status: 'unconfirmed',
    allowedBy: 'rule',
    repeats: null,
  } as const;

  expect({
    before: before.purchases,
    forgotten: forgotten.kind,
    after: after.purchases,
    gone: after.page?.forgottenCards,
  }).toStrictEqual({
    before: [{ ...kept, item: 'Two trays of seedlings' }],
    forgotten: 'done',
    after: [{ ...kept, item: null }],
    gone: '8.00 USD',
  });
});

test('it lists a v1 passkey under its ID, with its name and its times', async () => {
  const ctx = await setupTest();
  const listed = await ctx.listPasskeys();

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [
      { type: 'devices.passkey', id: 'aaaaaaaa-0000-4000-8000-0000000000c1' },
      { type: 'vault.lock', id: expect.any(String) },
      { type: 'vault.lock', id: expect.any(String) },
      { type: 'vault.lock', id: expect.any(String) },
    ],
    value: [
      {
        passkeyID: 'aaaaaaaa-0000-4000-8000-0000000000c1',
        label: 'Shed laptop',
        isSynced: false,
        allowedBy: 'host-code',
        addedAtMs: ctx.fixture.startsAtMs - 86_400_000,
        lastUsedAtMs: ctx.fixture.startsAtMs - 3_600_000,
        endedAtMs: null,
        neededFor: ['1 locked secret'],
      },
    ],
  });
});

test('it takes a tap of a v1 passkey while nixie keeps its address', async () => {
  const ctx = await setupTest();

  await ctx.restartAt('https://nixie.example');

  const issued = await ctx.issueOperatorCode();

  invariant(issued.kind === 'done', 'the host issued no code');

  await ctx.enrol(issued.value.code);

  const tapped = await ctx.tapV1Passkey();

  expect(tapped).toMatchObject({
    kind: 'tapped',
    passkeyID: 'aaaaaaaa-0000-4000-8000-0000000000c1',
  });
});

test('it signs in with a v1 passkey, and opens a locked entry with it', async () => {
  const ctx = await setupTest();

  await ctx.restartAt('https://nixie.example');

  const issued = await ctx.issueOperatorCode();

  invariant(issued.kind === 'done', 'the host issued no code');

  await ctx.enrol(issued.value.code);

  const tapped = await ctx.tapV1Passkey();

  invariant(tapped.kind === 'tapped', () => `the tap ended ${tapped.kind}`);

  const shown = await ctx.showPassword(tapped.passkeyID, tapped.presence);

  expect(shown).toMatchObject({ kind: 'done', value: { value: 'sow-deep-at-dawn-7' } });
});

test('it says when the converted task runs, and accounts each task, reminder and code row', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture).toMatchObject({
    limits: { turns: 40, dollars: 2 },
    tasks: [{ taskID: 'meterrun01', definitionID: 'meter', tools: ['reminder.set', 'time.now'] }],
  });

  expect(ctx.fixture.files.map((file) => file.fileID)).toStrictEqual(['meterlog01', 'meterraw01']);

  invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

  expect({
    tasks: ctx.outcome.manifest.conversions['tasks'],
    accounts: ctx.outcome.manifest.accounts
      .filter((given) => ['tasks', 'reminders', 'code'].includes(given.importer))
      .map((given) => ({ importer: given.importer, table: given.table, account: given.account })),
  }).toStrictEqual({
    tasks: {
      applied: [
        {
          what: 'v1 setting tasks.messaging.hopLimit',
          detail:
            'set to 8, how many times in a row the conversation and tasks may wake each other',
        },
        {
          what: 'v1 task schedule meter',
          detail:
            'created as a task, counting from 2026-03-01T12:00Z, when v1 last handled it; it runs once the conversation has been quiet for 30 minutes between 07:00 and 17:00',
        },
      ],
      pending: [],
      unrepresentable: [
        {
          what: 'v1 task run limits',
          detail:
            "the limits that v1's config set on the turns and dollars of a task run don't come over, because a task in v2 has no limit on turns or dollars",
        },
      ],
    },
    accounts: expect.arrayContaining([
      {
        importer: 'reminders',
        table: 'reminders',
        account: { kind: 'rows', imported: 2, skipped: 0, pending: 0, unrepresentable: 0 },
      },
      {
        importer: 'reminders',
        table: 'reminder_versions',
        account: { kind: 'rows', imported: 2, skipped: 0, pending: 0, unrepresentable: 0 },
      },
      {
        importer: 'reminders',
        table: 'trigger_definitions',
        account: { kind: 'rows', imported: 0, skipped: 2, pending: 0, unrepresentable: 0 },
      },
      {
        importer: 'tasks',
        table: 'trigger_definitions',
        account: { kind: 'rows', imported: 1, skipped: 0, pending: 0, unrepresentable: 0 },
      },
      {
        importer: 'tasks',
        table: 'tasks',
        account: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
      },
      {
        importer: 'tasks',
        table: 'task_definition_versions',
        account: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
      },
      {
        importer: 'code',
        table: 'code_files',
        account: { kind: 'rows', imported: 2, skipped: 0, pending: 0, unrepresentable: 0 },
      },
      {
        importer: 'code',
        table: 'code_file_sends',
        account: { kind: 'rows', imported: 1, skipped: 0, pending: 0, unrepresentable: 0 },
      },
    ]),
  });
});

test("it starts with v1's hop limit as how many times in a row threads may wake each other", async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.hopLimit).toBe(8);

  const wakeLimit = await ctx.readWakeLimit();

  expect(wakeLimit).toStrictEqual({ times: 8, isDamaged: false });
});

test('it runs the converted task to its end before any price is set', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture).toMatchObject({
    limits: { turns: 40, dollars: 2 },
    tasks: [{ taskID: 'meterrun01', definitionID: 'meter', tools: ['reminder.set', 'time.now'] }],
  });

  ctx.scripted.push(
    {
      when: (request) => JSON.stringify(request.messages).includes('Read the water meter.'),
      toolUses: [{ name: 'time_now', input: {} }],
      usage: { inputTokens: 3_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
    {
      when: (request) => JSON.stringify(request.messages).includes('Read the water meter.'),
      text: 'Meter read.',
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  );

  ctx.clock.advance(8 * 3_600_000 + 1000);

  // The run sends its first request after a wait on the clock, so the clock moves while it waits.
  const tasks = await waitFor(async () => {
    ctx.clock.advance(1000);

    const result = await ctx.listTasks();

    invariant(result.kind === 'done', () => `no tasks: ${JSON.stringify(result)}`);
    invariant(result.value.tasks[0]?.report === 'Meter read.', 'the task has not run yet');

    return result.value.tasks;
  });

  expect(
    tasks.map((task) => ({
      taskID: String(task.taskID),
      state: task.state,
      problem: task.problem,
    })),
  ).toStrictEqual([{ taskID: 'meterrun01', state: 'waiting', problem: null }]);
});

test('it lets the assistant read the time unasked, as the starter rules allow', async () => {
  const ctx = await setupTest();
  const read = await ctx.readTimeAsAssistant();

  expect(read).toMatchObject({ kind: 'done' });
});

test("it maps v1's note history and listening tools, by their v1 names and their SDK names, to the task tools of this release", () => {
  const renames = collectToolRenames(
    V1_TOOL_NAMES,
    buildListedNixie().built.assistant.listTaskTools(),
  );

  expect({
    v1Name: renames['notebook.read_history'],
    sdkName: renames['notebook_read_history'],
    listening: [renames['audio.listen'], renames['audio_listen']],
  }).toStrictEqual({
    v1Name: 'notebook_versions',
    sdkName: 'notebook_versions',
    listening: ['recordings_ask', 'recordings_ask'],
  });
});

test("it keeps each of v1's Google tools in a task, under the name of the task tool that does its work", () => {
  const taskTools = buildListedNixie().built.assistant.listTaskTools();
  const renames = collectToolRenames({ ...V1_TOOL_NAMES, ...V1_GOOGLE_TOOL_NAMES }, taskTools);

  const google = Object.fromEntries(
    Object.entries(renames).filter(([name]) =>
      /^(?:gmail|calendar|drive|connection)\./u.test(name),
    ),
  );

  expect(google).toStrictEqual({
    'connection.list': 'google_list_accounts',
    'gmail.search': 'gmail_search',
    'gmail.read': 'gmail_read',
    'gmail.read_attachment': 'gmail_read_attachment',
    'gmail.label': 'gmail_label',
    'gmail.draft': 'gmail_draft',
    'gmail.send': 'gmail_send',
    'gmail.reply': 'gmail_reply',
    'gmail.send_draft': 'gmail_send_draft',
    'gmail.wake_set': 'triggers_set',
    'gmail.wake_list': 'triggers_list',
    'gmail.wake_cancel': 'triggers_stop',
    'calendar.list_calendars': 'calendar_list_calendars',
    'calendar.list_events': 'calendar_list_events',
    'calendar.read_event': 'calendar_read_event',
    'calendar.create_event': 'calendar_create_event',
    'calendar.create_event_with_guests': 'calendar_create_event',
    'calendar.change_event': 'calendar_change_event',
    'calendar.change_event_with_guests': 'calendar_change_event',
    'calendar.cancel_event': 'calendar_cancel_event',
    'calendar.cancel_event_with_guests': 'calendar_cancel_event',
    'calendar.respond': 'calendar_respond',
    'drive.search': 'drive_search',
    'drive.read': 'drive_read',
    'drive.create': 'drive_create',
    'drive.change': 'drive_change',
    'drive.trash': 'drive_trash',
  });
});

test('it keeps the converted quiet-time task waiting while you talk, and runs it once the conversation has been quiet 30 minutes', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture).toMatchObject({
    ownerZone: 'Australia/Sydney',
    tasks: [{ schedule: { window: { from: '07:00', until: '17:00' }, idleMinutes: 30 } }],
  });

  await ctx.setPrices();

  ctx.scripted.push(
    {
      text: 'Noted.',
      when: (request) => !JSON.stringify(request.messages).includes('Read the water meter.'),
    },
    {
      text: 'Noted.',
      when: (request) => !JSON.stringify(request.messages).includes('Read the water meter.'),
    },
    {
      text: 'Meter read.',
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
      when: (request) => JSON.stringify(request.messages).includes('Read the water meter.'),
    },
  );

  // The window opens at 07:00 in Sydney, 8 hours after the clock's start.
  ctx.clock.advance(8 * 3_600_000 - 5 * 60_000);

  const postedAtMs = ctx.clock.now();

  await ctx.post('Meter later, please.');

  ctx.clock.advance(6 * 60_000);

  const readTask = async () => {
    const result = await ctx.listTasks();

    invariant(result.kind === 'done', () => `no tasks: ${JSON.stringify(result)}`);

    return result.value.tasks.map((task) => ({ state: task.state, report: task.report }));
  };

  // The conversation's answer has come once its window opened, and the task still waits.
  await waitFor(async () => {
    const result = await ctx.readConversation();

    invariant(
      result.kind === 'done' &&
        result.value.some((message) => message.state === 'present' && message.text === 'Noted.'),
      'no answer yet',
    );
  });

  const whileTalking = await readTask();

  ctx.clock.advance(postedAtMs + 29 * 60_000 - ctx.clock.now());

  const beforeQuiet = await readTask();

  const ran = await waitFor(async () => {
    ctx.clock.advance(60_000);

    const tasks = await readTask();

    invariant(tasks[0]?.report === 'Meter read.', 'the task has not run yet');

    return { tasks, afterMinutes: Math.floor((ctx.clock.now() - postedAtMs) / 60_000) };
  });

  expect({ whileTalking, beforeQuiet, ran }).toStrictEqual({
    whileTalking: [{ state: 'waiting', report: null }],
    beforeQuiet: [{ state: 'waiting', report: null }],
    ran: {
      tasks: [{ state: 'waiting', report: 'Meter read.' }],
      afterMinutes: expect.toBeWithin(30, 45),
    },
  });
});

test("it lets each run of a converted task open the files of the task's v1 runs", async () => {
  const ctx = await setupTest();

  await ctx.setPrices();

  ctx.scripted.push(
    {
      toolUses: [{ name: 'time_now', input: {} }],
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
      when: (request) => JSON.stringify(request.messages).includes('Read the water meter.'),
    },
    {
      text: 'Meter read.',
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
      when: (request) => JSON.stringify(request.messages).includes('Read the water meter.'),
    },
  );

  // The window opens at 07:00 in Sydney, 8 hours after the clock's start.
  ctx.clock.advance(8 * 3_600_000 + 1000);

  const threadID = await waitFor(async () => {
    ctx.clock.advance(1000);

    const runs = await ctx.listThreadsOf('time.now');

    invariant(runs[0] !== undefined, 'the task has not run yet');

    return runs[0];
  });

  const inRun = await ctx.openFile('meterraw01', threadID);
  const inOtherTask = await ctx.openFile('meterraw01', 'tasks/meterrun02/run');

  expect({ threadID, inRun, inOtherTask }).toMatchObject({
    threadID: expect.stringMatching(/^tasks\/meterrun01\/.+$/u),
    inRun: { kind: 'done', value: { name: 'raw.csv', bytes: 7 } },
    inOtherTask: { kind: 'refused', refusal: { kind: 'no-file' } },
  });
});

test("it brings in v1's Google accounts, and says what you do by hand", async () => {
  const folder = mkdtempSync(join(tmpdir(), 'v1-cli-google-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // Nothing starts on this import, because a nixie that starts on an account asks Google about it.
  const copy = await copyCombinedV1Import(folder, {
    rules: [],
    connections: [
      { connectionID: 'c-1', shortID: 'plum7orchd' },
      { connectionID: 'c-2', shortID: 'tidetables', connectorID: 'mcp' },
    ],
  });

  invariant(copy.outcome.kind === 'imported', () => `no import: ${JSON.stringify(copy.outcome)}`);

  const manifest = copy.outcome.manifest;

  expect({
    accounts: manifest.accounts
      .filter((given) => given.importer === 'google')
      .map((given) => ({ table: given.table, account: given.account })),
    byHand: manifest.followUps.filter((step) => step.kind === 'by-hand').length,
  }).toStrictEqual({
    accounts: expect.toIncludeSameMembers([
      {
        table: 'connections',
        account: { kind: 'rows', imported: 1, skipped: 1, pending: 0, unrepresentable: 0 },
      },
      {
        table: 'connection_addresses',
        account: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
      },
      {
        table: 'oauth_clients',
        account: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
      },
    ]),
    byHand: 3,
  });
});

test('it brings in each place that a v1 rule blocked', async () => {
  const ctx = await setupTest({
    rules: [
      { id: 'place-blocked', outcome: 'deny', destinations: ['shop.example', '*@ads.example'] },
    ],
  });

  const listed = await ctx.listPlaces();
  const marked = await ctx.markPlace('www.shop.example');

  expect({ listed, marked }).toMatchObject({
    listed: {
      kind: 'done',
      value: {
        places: expect.toIncludeSameMembers([
          expect.objectContaining({ place: 'shop.example', level: 'blocked' }),
          expect.objectContaining({ place: '@ads.example', level: 'blocked' }),
        ]),
      },
    },
    marked: { kind: 'refused', refusal: { kind: 'blocked' } },
  });
});

test("it brings in v1's widget under its own ID with both revisions and its instance, published with the package that its page loads", async () => {
  const ctx = await setupTest();

  invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

  expect(ctx.outcome.manifest.conversions['screens']).toStrictEqual({
    applied: [{ what: 'the widget tidewidget', detail: 'published, as it was in v1' }],
    pending: [],
    unrepresentable: [],
  });

  const listed = await ctx.actOnScreens('screens.list-widgets', {});

  expect(listed).toStrictEqual([
    {
      widgetID: 'tidewidget',
      name: 'Tide board',
      description: 'The next high tide.',
      revision: 2,
      publishedRevision: 2,
      isRetired: false,
      instances: [
        {
          instanceID: 'tidejetty1',
          name: 'Jetty',
          inputs: { level: 2 },
          isRetired: false,
          placements: [],
        },
      ],
    },
  ]);
});

test('it gives a v1 widget its own copy of the photo that it draws, and reports the picture that v1 no longer holds', async () => {
  const ctx = await setupTest();

  invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

  const heron = await ctx.readImage('img_heron1');
  const widget = await ctx.actOnScreens('screens.read-widget', { widgetID: 'tidewidget' });

  expect({
    widget,
    reported: ctx.outcome.manifest.unseen.filter((entry) => entry.what === 'the widget tidewidget'),
  }).toMatchObject({
    widget: { manifest: { images: [heron.picture.fileID] } },
    reported: [{ importer: 'screens', detail: expect.stringContaining('it drew: img_eel1.') }],
  });
});

test('it keeps the v1 name of a picture when a v1 widget is written anew', async () => {
  const ctx = await setupTest();
  const heron = await ctx.readImage('img_heron1');

  const page = { path: 'index.html', text: '<p>Ebb tide</p>' };

  await ctx.actOnScreens('screens.edit-widget', {
    widgetID: 'tidewidget',
    revision: 2,
    changes: [{ put: page }],
  });

  const written = await ctx.actOnScreens('screens.write-widget', {
    widgetID: 'tidewidget',
    revision: 3,
    name: 'Tide board',
    manifest: {
      description: 'The next high tide.',
      packages: ['leaflet@1.9.4'],
      images: [heron.picture.fileID],
    },
    put: [page],
  });

  // All else is the same, so only a picture that lost its v1 name would make a new revision.
  expect(written).toStrictEqual({ widgetID: 'tidewidget', revision: 3 });
});

test("it takes a v1 widget's copy of a picture with the picture that you forget", async () => {
  const ctx = await setupTest();
  const heron = await ctx.readImage('img_heron1');

  await ctx.forgetImage(heron.imageID);

  const published = await ctx.actOnScreens('screens.publish-widget', {
    widgetID: 'tidewidget',
    revision: 2,
  });

  expect(published).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'bad-widget',
      problems: expect.arrayContaining(['A picture of the widget is gone. Take it out of images.']),
    },
  });
});

test("it takes a v1 widget's copy of a photo with the message that you forget", async () => {
  const ctx = await setupTest();

  await ctx.forgetMessage('SYNTH-alpha');

  const published = await ctx.actOnScreens('screens.publish-widget', {
    widgetID: 'tidewidget',
    revision: 2,
  });

  expect(published).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'bad-widget',
      problems: expect.arrayContaining(['A picture of the widget is gone. Take it out of images.']),
    },
  });
});

test('it reads an older revision of a v1 widget, with the text of its page', async () => {
  const ctx = await setupTest();

  const page = await ctx.actOnScreens('screens.read-widget', {
    widgetID: 'tidewidget',
    revision: 1,
    path: 'index.html',
  });

  expect(page).toStrictEqual({
    kind: 'file',
    path: 'index.html',
    revision: 1,
    text: '<p>Low tide</p>',
    copiedText: null,
  });
});

test("it leaves v1's screen and its saved layout out, and reports both", async () => {
  const ctx = await setupTest();

  invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

  const listed = await ctx.actOnScreens('screens.list', {});

  expect({
    listed,
    unseen: ctx.outcome.manifest.unseen.filter((entry) => entry.importer === 'screens'),
  }).toStrictEqual({
    listed: [],
    unseen: [
      {
        importer: 'screens',
        what: 'the widget tidewidget',
        detail: expect.stringContaining('img_eel1'),
      },
      {
        importer: 'screens',
        what: 'the screen Hallway tablet',
        detail: expect.stringContaining('Sign it in again'),
      },
      {
        importer: 'screens',
        what: 'the layout Evening of Hallway tablet',
        detail: expect.stringContaining('Ask the assistant to make it again'),
      },
    ],
  });
});

test("it edits a v1 widget on from its newest revision, with v1's files in place", async () => {
  const ctx = await setupTest();

  await ctx.actOnScreens('screens.edit-widget', {
    widgetID: 'tidewidget',
    revision: 2,
    changes: [{ replace: { path: 'index.html', find: 'High', replace: 'Slack' } }],
  });

  const page = await ctx.actOnScreens('screens.read-widget', {
    widgetID: 'tidewidget',
    path: 'index.html',
  });

  expect(page).toStrictEqual({
    kind: 'file',
    path: 'index.html',
    revision: 3,
    text: '<p>Slack tide</p>',
    copiedText: null,
  });
});

test('it forgets a v1 widget once it is retired', async () => {
  const ctx = await setupTest();

  await ctx.actOnScreens('screens.retire', { instanceID: 'tidejetty1' });
  await ctx.actOnScreens('screens.retire', { widgetID: 'tidewidget' });

  const forgotten = await ctx.actOnScreens('screens.forget-widget', {
    widgetID: 'tidewidget',
    name: 'Tide board',
    instanceIDs: ['tidejetty1'],
  });

  const listed = await ctx.actOnScreens('screens.list-widgets', { includeRetired: true });

  expect({ forgotten, listed }).toStrictEqual({ forgotten: null, listed: [] });
});
