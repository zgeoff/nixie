import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { field } from '@heynixie/kernel';
import type { Presence } from '@heynixie/kernel';
import { manualClock } from '@heynixie/kernel/test-utils';
import { buildListedNixie, systemIDs } from '@heynixie/nixie';
import { buildScriptedModels, startInlineNixie } from '@heynixie/nixie/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { V1_GOOGLE_TOOL_NAMES } from '@heynixie/v1-google';
import { V1_TOOL_EFFECTS, V1_TOOL_NAMES, convertV1Rules } from '@heynixie/v1-rules';
import { buildMockV1RuleSource } from '@heynixie/v1-rules/test-utils';
import { createTestLockClient } from '@heynixie/vault/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { collectInstalledEffects } from './collect-installed-effects.ts';
import { collectToolRenames } from './collect-tool-renames.ts';
import { copyCombinedV1Import } from './test-utils/copy-combined-v1-import.ts';
import type { CombinedV1Rules } from './test-utils/copy-combined-v1-import.ts';

type NixieModel = NonNullable<Parameters<typeof startInlineNixie>[1]['model']>;

// Copies the combined v1 import, or runs one with the test's own v1 rules, then starts it as nixie
// start does, on the test's own clock from the import's time, with a scripted model and no prices.
// The fixture names the v1 data the source holds, so a test can declare what it uses.
async function setupTest(v1Rules: CombinedV1Rules | null = null) {
  const folder = mkdtempSync(join(tmpdir(), 'v1-cli-import-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const copy = await copyCombinedV1Import(folder, v1Rules);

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

  const listAssistantReminders = () =>
    nixie.host.capability(nixie.actors.assistant, ['reminders.list']).act('reminders.list', {});

  type AssistantReminderID = Extract<
    Awaited<ReturnType<typeof listAssistantReminders>>,
    { kind: 'done' }
  >['value']['reminders'][number]['reminderID'];

  return {
    fixture: copy.fixture,
    outcome,
    clock,
    scripted,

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
    readAssistantID: () => nixie.actors.assistant.id,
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
    listTasks: () =>
      nixie.host
        .capability(nixie.actors.owner, ['tasks.list'])
        .act('tasks.list', { include: 'all' }),
    listOpenQuestions: () =>
      nixie.host
        .capability(nixie.actors.owner, ['kernel.questions'])
        .act('kernel.questions', { state: 'open' }),
    issueOperatorCode: () => nixie.hostCommands.act('devices.issue-operator-code', {}),
    exportLog: () =>
      nixie.hostCommands.act('log.export', { path: join(realpathSync(folder), 'log.db') }),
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
    listAssistantReminders,
    post: (text: string) =>
      nixie.host
        .capability(nixie.actors.owner, ['conversation.post'], {
          cause: [{ type: 'threads.thread', id: 'conversation' }],
        })
        .act('conversation.post', { text }),
    editAsAssistant: (reminderID: AssistantReminderID, dueAtMs: number) =>
      nixie.host
        .capability(nixie.actors.assistant, ['reminders.edit'])
        .act('reminders.edit', { reminderID, when: { at: dueAtMs } }),
    approveAsOwner: async (actionID: string) => {
      const owner = nixie.host.capability(nixie.actors.owner, [
        'kernel.questions',
        'kernel.answer',
      ]);

      const questions = await owner.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', () => `the questions read ended ${questions.kind}`);

      const question = questions.value.find((candidate) => candidate.actionID === actionID);

      invariant(question?.description.kind === 'drawn', 'the held call has a question');

      return owner.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },
    cancelAsAssistant: (reminderID: AssistantReminderID) =>
      nixie.host
        .capability(nixie.actors.assistant, ['reminders.cancel'])
        .act('reminders.cancel', { reminderID }),
    retireRule: async (name: string) => {
      const owner = nixie.host.capability(nixie.actors.owner, ['rules.list', 'rules.change']);

      const listed = await owner.act('rules.list', {});

      invariant(listed.kind === 'done', () => `the rules list ended ${listed.kind}`);

      const rule = listed.value.find((candidate) => candidate.body?.name === name);

      invariant(rule !== undefined, () => `no rule is named ${name}`);

      return owner.act('rules.change', { kind: 'retire', rule: rule.rule, base: rule.version });
    },

    // The label over a rule's note on the card that asks you to retire the rule for the assistant.
    readNoteLabel: async (name: string) => {
      const owner = nixie.host.capability(nixie.actors.owner, ['rules.list', 'kernel.questions']);

      const listed = await owner.act('rules.list', {});

      invariant(listed.kind === 'done', () => `the rules list ended ${listed.kind}`);

      const rule = listed.value.find((candidate) => candidate.body?.name === name);

      invariant(rule !== undefined, () => `no rule is named ${name}`);

      const asked = await nixie.host
        .capability(nixie.actors.assistant, ['rules.change'])
        .act('rules.change', { kind: 'retire', rule: rule.rule, base: rule.version });

      invariant(asked.kind === 'asked', () => `the change ended ${asked.kind}`);

      const questions = await owner.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', () => `the questions read ended ${questions.kind}`);

      const question = questions.value.find((candidate) => candidate.actionID === asked.actionID);

      invariant(question?.description.kind === 'drawn', 'the held change has a card');

      return question.description.value.fields.find(
        (shown) => 'value' in shown && shown.value === rule.body?.note,
      )?.label;
    },

    // Approves each converted allow, which waits as a question once the import ends.
    approveImportedRules: async () => {
      const owner = nixie.host.capability(nixie.actors.owner, [
        'kernel.questions',
        'kernel.answer',
      ]);

      const questions = await owner.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', () => `the questions read ended ${questions.kind}`);

      for (const question of questions.value) {
        invariant(question.description.kind === 'drawn', 'the held rule has its description');

        const answered = await owner.act('kernel.answer', {
          questionID: question.id,
          choice: 'approve',
          seenDescriptionVersion: question.description.version,
        });

        invariant(answered.kind === 'done', () => `the approval ended ${answered.kind}`);
      }
    },
    writeNoteAsAssistant: async (title: string) => {
      const written = await nixie.host
        .capability(nixie.actors.assistant, ['notebook.write'])
        .act('notebook.write', { title, body: 'Sow in rows.' });

      invariant(written.kind === 'done', () => `the note write ended ${written.kind}`);

      return written.value;
    },
    changeNoteAsAssistant: (operation: 'notebook.retire' | 'notebook.forget', input: unknown) =>
      nixie.host.capability(nixie.actors.assistant, [operation]).actByName(operation, input),
    readNewestActivity: () =>
      nixie.host
        .capability(nixie.actors.owner, ['kernel.activity'])
        .act('kernel.activity', { newestFirst: true }),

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
    rememberAsOwner: async (text: string) => {
      const written = await nixie.host
        .capability(nixie.actors.owner, ['memory.remember'])
        .act('memory.remember', {
          gist: 'a note',
          topic: 'Misc',
          sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
          text,
          subject: 'owner',
        });

      invariant(written.kind === 'done', () => `the memory write ended ${written.kind}`);

      return written.value.itemID;
    },
    retireAsOwner: (item: string) =>
      nixie.host
        .capability(nixie.actors.owner, ['memory.retire'])
        .actByName('memory.retire', { itemID: item, version: 1 }),
    restoreAsAssistant: (item: string) =>
      nixie.host
        .capability(nixie.actors.assistant, ['memory.restore'])
        .actByName('memory.restore', { itemID: item, version: 1 }),
    retireAsAssistant: (item: string) =>
      nixie.host
        .capability(nixie.actors.assistant, ['memory.retire'])
        .actByName('memory.retire', { itemID: item, version: 1 }),
    rememberAsAssistant: (text: string) =>
      nixie.host
        .capability(nixie.actors.assistant, ['memory.remember'], {
          cause: [{ type: 'threads.thread', id: 'conversation' }],
        })
        .act('memory.remember', {
          gist: 'a note',
          topic: 'Misc',
          sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
          text,
          subject: 'owner',
        }),
    rememberTopicAsAssistant: (text: string, topic: string) =>
      nixie.host
        .capability(nixie.actors.assistant, ['memory.remember'], {
          cause: [{ type: 'threads.thread', id: 'conversation' }],
        })
        .act('memory.remember', {
          gist: 'a note',
          sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
          text,
          subject: 'owner',
          topic,
        }),
    setReminderAsAssistant: (text: string, dueAtMs: number) =>
      nixie.host
        .capability(nixie.actors.assistant, ['reminders.set'], {
          cause: [{ type: 'threads.thread', id: 'conversation' }],
        })
        .act('reminders.set', { name: 'Garden', note: text, when: { at: dueAtMs } }),
    readTimeAsAssistant: () =>
      nixie.host
        .capability(nixie.actors.assistant, ['time.now'], {
          cause: [{ type: 'threads.thread', id: 'conversation' }],
        })
        .act('time.now', {}),
    createTaskAsAssistant: (name: string) =>
      nixie.host
        .capability(nixie.actors.assistant, ['tasks.create'], {
          cause: [{ type: 'threads.thread', id: 'conversation' }],
        })
        .act('tasks.create', { name, brief: `${name}.` }),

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
    readRecordAsAssistant: () =>
      nixie.host
        .capability(nixie.actors.assistant, ['threads.read'], {
          cause: [{ type: 'threads.thread', id: 'conversation' }],
        })
        .act('threads.read', {}),
    revokeAsAssistant: (sessionID: string) =>
      nixie.host
        .capability(nixie.actors.assistant, ['devices.revoke'])
        .act('devices.revoke', { sessionID }),
  };
}

test('it writes the starter rules first, then converts the models and the definitions, the tasks that name them, and the v1 rules that name the tasks', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture).toMatchObject({
    limits: { turns: 40, dollars: 2 },
    tasks: [{ definitionID: 'meter' }],
    rules: expect.arrayContaining([expect.objectContaining({ id: 'no-revoke' })]),
  });

  invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

  expect(Object.keys(ctx.outcome.manifest.conversions)).toStrictEqual([
    'starter rules',
    'reminders',
    'models',
    'definitions',
    'spending',
    'calls',
    'tasks',
    'coding',
    'rules',
    'mcp',
    'screens',
  ]);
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

  // A converted allow opens a card of its own, which asks to change a rule.
  expect({
    tasks: listed.value.tasks,
    asked: questions.value.map((question) => question.operation),
  }).toStrictEqual({
    tasks: [expect.objectContaining({ taskID: 'meterrun01', state: 'waiting' })],
    asked: ['rules.change'],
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
    rules: [],
    toolEffects: null,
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

test("it asks before the assistant reschedules the reminder v1 moved in, as v1's ask on schedules did, and the owner lists it at the new time once approved", async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.reminders).toContainEqual({
    reminderID: 'aaaaaaaa-0000-4000-8000-000000000072',
    name: 'Future walk',
    atMs: ctx.fixture.startsAtMs + 86_400_000,
    origin: 'migration',
  });

  expect(ctx.fixture.rules).toContainEqual({
    id: 'ask-schedules',
    outcome: 'ask',
    effects: ['schedule'],
  });

  const listed = await ctx.listAssistantReminders();

  invariant(listed.kind === 'done', () => `no assistant list: ${JSON.stringify(listed)}`);

  const moved = listed.value.reminders.find(
    (reminder) => String(reminder.reminderID) === 'aaaaaaaa-0000-4000-8000-000000000072',
  );

  invariant(moved !== undefined, 'the assistant lists the moved reminder');

  const dueAtMs = Date.parse('2026-03-05T08:00:00Z');

  const asked = await ctx.editAsAssistant(moved.reminderID, dueAtMs);

  invariant(asked.kind === 'asked', () => `the reschedule was not asked: ${JSON.stringify(asked)}`);

  await ctx.approveAsOwner(asked.actionID);

  const owner = await ctx.listReminders();

  invariant(owner.kind === 'done', () => `no owner list: ${JSON.stringify(owner)}`);

  expect(
    owner.value.reminders.find(
      (reminder) => String(reminder.reminderID) === 'aaaaaaaa-0000-4000-8000-000000000072',
    )?.nextAtMs,
  ).toBe(dueAtMs);
});

test("it asks before the assistant cancels the reminder v1 moved in, as v1's ask on schedules did, and the owner no longer lists it once approved", async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.reminders).toContainEqual({
    reminderID: 'aaaaaaaa-0000-4000-8000-000000000072',
    name: 'Future walk',
    atMs: ctx.fixture.startsAtMs + 86_400_000,
    origin: 'migration',
  });

  expect(ctx.fixture.rules).toContainEqual({
    id: 'ask-schedules',
    outcome: 'ask',
    effects: ['schedule'],
  });

  const listed = await ctx.listAssistantReminders();

  invariant(listed.kind === 'done', () => `no assistant list: ${JSON.stringify(listed)}`);

  const moved = listed.value.reminders.find(
    (reminder) => String(reminder.reminderID) === 'aaaaaaaa-0000-4000-8000-000000000072',
  );

  invariant(moved !== undefined, 'the assistant lists the moved reminder');

  const asked = await ctx.cancelAsAssistant(moved.reminderID);

  invariant(asked.kind === 'asked', () => `the cancel was not asked: ${JSON.stringify(asked)}`);

  await ctx.approveAsOwner(asked.actionID);

  const owner = await ctx.listReminders();

  invariant(owner.kind === 'done', () => `no owner list: ${JSON.stringify(owner)}`);

  expect(
    owner.value.reminders.find(
      (reminder) => String(reminder.reminderID) === 'aaaaaaaa-0000-4000-8000-000000000072',
    ),
  ).toBeUndefined();
});

test("it cancels a reminder of the assistant without asking once v1's ask on schedules is retired, and its record says that a cancel cannot be undone", async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.rules).toContainEqual({
    id: 'ask-schedules',
    outcome: 'ask',
    effects: ['schedule'],
  });

  await ctx.retireRule('ask-schedules');

  const set = await ctx.setReminderAsAssistant('Water the beans', ctx.clock.now() + 3_600_000);

  invariant(set.kind === 'done', 'the reminder is set');

  const cancelled = await ctx.cancelAsAssistant(set.value.reminderID);
  const activity = await ctx.readNewestActivity();

  invariant(activity.kind === 'done', () => `the activity read ended ${activity.kind}`);

  const record = activity.value.records.find((entry) => entry.operation === 'reminders.cancel');

  expect({
    cancelled,
    reasons: record?.rulings.map((entry) => entry.ruling.reason.text),
  }).toMatchObject({
    cancelled: { kind: 'done', value: { reminderID: set.value.reminderID } },
    reasons: [
      "the rule allow-reminder-cancel allows reminders.cancel (Cancelling, skipping or snoozing a reminder never asks, though it can't be undone.)",
      "the rule allow-reminder-cancel allows reminders.cancel (Cancelling, skipping or snoozing a reminder never asks, though it can't be undone.)",
    ],
  });
});

test.each([
  {
    case: 'with its phone and letter tools',
    toolEffects: new Map([
      ['phone.forget', ['delete']],
      ['letter.forget', ['delete']],
    ]),
    phone: 'phone.forget: v2 has no such operation',
    letter: 'letter.forget: v2 has no such operation',
  },
  {
    case: 'without phone or letter tools',
    toolEffects: null,
    phone: "phone.forget: the import doesn't know which coarse effects v1 gave it",
    letter: "letter.forget: the import doesn't know which coarse effects v1 gave it",
  },
])(
  'it asks before the assistant forgets a note under the imported allows of a v1 $case, retires one under the rest of the same allow, and reports what it left out',
  async (row) => {
    const ctx = await setupTest({
      rules: [
        {
          id: 'allow-personal-erasure',
          outcome: 'allow',
          tools: ['notebook.forget', 'phone.forget', 'letter.forget'],
          effects: ['delete'],
        },
        {
          id: 'tidying',
          outcome: 'allow',
          tools: ['notebook.forget', 'notebook.retire', 'phone.forget'],
          effects: ['delete', 'write'],
        },
      ],
      toolEffects: row.toolEffects,
    });

    invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

    await ctx.approveImportedRules();

    const note = await ctx.writeNoteAsAssistant('Garlic');

    const forgotten = await ctx.changeNoteAsAssistant('notebook.forget', {
      noteID: note.noteID,
      version: note.version,
    });

    const retired = await ctx.changeNoteAsAssistant('notebook.retire', { noteID: note.noteID });

    expect({
      report: ctx.outcome.manifest.conversions['rules'],
      forgotten,
      retired,
    }).toMatchObject({
      report: {
        applied: [],
        pending: [
          {
            what: 'v1 rule tidying',
            detail: expect.stringContaining(
              `left out notebook.forget: nixie asks before it erases a note, whatever v1 allowed; left out ${row.phone}.`,
            ),
          },
        ],
        unrepresentable: [
          {
            what: 'v1 rule allow-personal-erasure',
            detail: expect.stringContaining(
              `it allows nothing more in v2: notebook.forget: nixie asks before it erases a note, whatever v1 allowed; ${row.phone}; ${row.letter}.`,
            ),
          },
        ],
      },
      forgotten: { kind: 'asked', reason: { text: 'no rule allows notebook.forget' } },
      retired: { kind: 'done', value: { kind: 'retired' } },
    });
  },
);

test('it refuses the assistant the read of earlier messages that an imported v1 deny names', async () => {
  const ctx = await setupTest({
    rules: [{ id: 'no-log', outcome: 'deny', tools: ['log.read'] }],
    toolEffects: null,
  });

  invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

  const read = await ctx.readRecordAsAssistant();

  expect({ report: ctx.outcome.manifest.conversions['rules'], read }).toMatchObject({
    report: { applied: [{ what: 'v1 rule no-log' }] },
    read: { kind: 'denied' },
  });
});

test.each([
  ["a starter rule as nixie's", 'deny-blocked', 'Rule note by nixie'],
  ["a rule that v1 shipped as nixie's", 'ask-delete', 'Rule note by nixie'],
  ['a rule that you wrote in v1 as yours', 'keep-notes', 'Rule note by you'],
])('it reads the note of %s after an import', async (_title, name, label) => {
  const ctx = await setupTest({
    rules: [
      {
        id: 'ask-delete',
        outcome: 'ask',
        tools: ['notebook.retire'],
        note: 'Ask before any other deletion.',
      },
      {
        id: 'keep-notes',
        outcome: 'deny',
        tools: ['notebook.forget'],
        note: 'My notes stay for good.',
      },
    ],
    toolEffects: null,
  });

  const noteLabel = await ctx.readNoteLabel(name);

  expect(noteLabel).toBe(label);
});

test('it refuses the assistant the forget of a note that an imported v1 deny names', async () => {
  const ctx = await setupTest({
    rules: [{ id: 'keep-notes', outcome: 'deny', tools: ['notebook.forget'] }],
    toolEffects: null,
  });

  const note = await ctx.writeNoteAsAssistant('Garlic');

  const forgotten = await ctx.changeNoteAsAssistant('notebook.forget', {
    noteID: note.noteID,
    version: note.version,
  });

  expect(forgotten).toMatchObject({ kind: 'denied' });
});

test.each([
  { outcome: 'ask', result: 'asked' },
  { outcome: 'deny', result: 'denied' },
])(
  "it answers $result to the assistant's cancel of a reminder that an imported v1 $outcome names",
  async (row) => {
    const ctx = await setupTest({
      rules: [{ id: 'cancels', outcome: row.outcome, tools: ['reminder.cancel'] }],
      toolEffects: null,
    });

    const set = await ctx.setReminderAsAssistant('Water the beans', ctx.clock.now() + 3_600_000);

    invariant(set.kind === 'done', 'the reminder is set');

    const cancelled = await ctx.cancelAsAssistant(set.value.reminderID);

    expect(cancelled).toMatchObject({ kind: row.result });
  },
);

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

test.each([
  ['on exports alone', { effects: ['export'] }],
  ['on exports and memory writes', { effects: ['export', 'memory_write'] }],
  ['that names the export', { tools: ['log.export'] }],
  ['on every tool', { tools: ['*'] }],
])(
  "it refuses the host's export of the log under a v1 deny %s, and still issues a sign-in code",
  async (_case, match) => {
    const ctx = await setupTest({
      rules: [{ id: 'no-exports', outcome: 'deny', ...match }],
      toolEffects: null,
    });

    const exported = await ctx.exportLog();
    const issued = await ctx.issueOperatorCode();

    expect({ exported, issued: issued.kind }).toMatchObject({
      exported: { kind: 'denied', reason: { text: expect.stringContaining('no-exports') } },
      issued: 'done',
    });
  },
);

test("it exports the log unasked under v1's ask on exports, which never held v1's own export", async () => {
  const ctx = await setupTest({
    rules: [{ id: 'ask-exports', outcome: 'ask', effects: ['export'] }],
    toolEffects: null,
  });

  const exported = await ctx.exportLog();

  expect(exported.kind).toBe('done');
});

test('it refuses the assistant the action a converted v1 deny names', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.rules).toContainEqual({
    id: 'no-revoke',
    outcome: 'deny',
    tools: ['devices.revoke'],
  });

  const revoked = await ctx.revokeAsAssistant('session-unknown');

  expect(revoked).toMatchObject({ kind: 'denied' });
});

test("it holds every memory retire for v1's deny on one item, since v2 gives each item a new ID, and says so", async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.rules).toContainEqual({
    id: 'keep-fern',
    outcome: 'deny',
    tools: ['memory.retire'],
    checks: [{ arg: 'itemID', op: 'eq', value: 'kfern' }],
  });

  invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

  const item = await ctx.rememberAsOwner('Feeds the fern on Sundays');
  const retired = await ctx.retireAsAssistant(item);

  expect({
    retired,
    converted: ctx.outcome.manifest.conversions['rules']?.applied.find((applied) =>
      applied.what.includes('keep-fern'),
    ),
  }).toMatchObject({
    retired: {
      kind: 'denied',
      reason: { text: expect.stringContaining('the rule keep-fern refuses memory.retire') },
    },
    converted: {
      detail: expect.stringContaining(
        "v1's check on itemID names records by their v1 IDs, which v2 does not keep, so the rule now holds every such call",
      ),
    },
  });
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

test('it refuses the assistant a memory change that a v1 deny on memory writes alone named', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.rules).toContainEqual({
    id: 'no-memory-writes',
    outcome: 'deny',
    effects: ['memory_write'],
  });

  const remembered = await ctx.rememberAsAssistant('Prefers tea');

  expect(remembered).toMatchObject({ kind: 'denied' });
});

test('it asks before the assistant sets a reminder that a v1 ask on schedules alone named', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.rules).toContainEqual({
    id: 'ask-schedules',
    outcome: 'ask',
    effects: ['schedule'],
  });

  const set = await ctx.setReminderAsAssistant(
    'Water the ferns',
    Date.parse('2026-03-03T12:00:00Z'),
  );

  expect(set).toMatchObject({ kind: 'asked' });
});

test('it leaves a v1 allow on reads alone as a question, and lists a v1 ask on spending that no ported operation meets', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.rules).toIncludeAllMembers([
    { id: 'reads', outcome: 'allow', effects: ['read'] },
    { id: 'ask-spends', outcome: 'ask', effects: ['spend'] },
  ]);

  invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

  const rules = ctx.outcome.manifest.conversions['rules'];

  expect({
    pending: rules?.pending.map((item) => item.what),
    unrepresentable: rules?.unrepresentable.map((item) => item.what),
  }).toStrictEqual({
    pending: ['v1 rule reads'],
    unrepresentable: ['v1 rule ask-spends'],
  });
});

test('it still lets the assistant read the time unasked, as the starter rules allow', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.rules).not.toContainEqual(
    expect.objectContaining({ tools: expect.arrayContaining(['time.now']) }),
  );

  const read = await ctx.readTimeAsAssistant();

  expect(read).toMatchObject({ kind: 'done' });
});

test('it asks before the assistant creates a task in an imported nixie, whose v1 rule asked before each schedule', async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.rules).not.toContainEqual(
    expect.objectContaining({ tools: expect.arrayContaining(['tasks.create']) }),
  );

  const started = await ctx.createTaskAsAssistant('Compare kettles');

  expect(started).toMatchObject({
    kind: 'asked',
    reason: {
      text: 'the rule ask-schedules asks before tasks.create',
      detail: { held: { by: 'ask-rule', rule: 'ask-schedules', effects: ['tasks.create'] } },
    },
  });
});

test.each([
  [
    'an allow on schedules keeps every tool that only schedules, and leaves out the ones that create or stop a task, which do more than schedule',
    'allow' as const,
    'schedule',
    ['reminders.cancel', 'reminders.set', 'reminders.skip', 'reminders.snooze', 'reminders.edit'],
  ],
  [
    'a deny on policy_widen holds a proposal of places, tasks.create and tasks.change',
    'deny' as const,
    'policy_widen',
    ['places.propose-contact', 'places.propose', 'tasks.create', 'tasks.change'],
  ],
  [
    'a deny on memory writes holds every memory change, the gone ones through their successors',
    'deny' as const,
    'memory_write',
    [
      'memory.edit',
      'memory.pin',
      'memory.remember',
      'memory.retire',
      'memory.move-topic',
      'moments.edit',
      'moments.keep',
      'moments.link',
      'moments.retire',
      'moments.reflect',
      'moments.restore',
      'memory.restore',
      'moments.unlink',
    ],
  ],
  [
    'a deny on calls to outside services holds a drawing, a question about a recording, and what puts a page on a screen',
    'deny' as const,
    'fetch',
    [
      'recordings.ask',
      'screens.restore-layout',
      'screens.place',
      'images.draw',
      'screens.publish-widget',
    ],
  ],
  [
    'a deny on sends holds a mail, and a drawing, which can send a photo',
    'deny' as const,
    'send',
    ['images.draw', 'mail.send'],
  ],
  [
    'a deny on writes holds a task message from a task too',
    'deny' as const,
    'write',
    [
      'calls.goodbye',
      'calls.ring',
      'screens.set-layout',
      'screens.restore-layout',
      'screens.save-layout',
      'screens.preview',
      'screens.place',
      'screens.set-idle',
      'screens.show',
      'code.send-file',
      'images.import',
      'images.name',
      'images.pin',
      'images.unpin',
      'notebook.edit',
      'notebook.edit-checklist',
      'notebook.link',
      'notebook.retire',
      'notebook.unlink',
      'notebook.restore',
      'notebook.write',
      'kernel.withdraw',
      'rules.propose-mandate',
      'skills.edit',
      'skills.retire',
      'skills.write',
      'tasks.stop',
      'tasks.message',
      'tasks.send',
      'tasks.create',
      'screens.edit-widget',
      'screens.add-instance',
      'screens.publish-widget',
      'screens.retire',
      'screens.send-to-page',
      'screens.set-inputs',
      'screens.write-widget',
      'skills.restore',
      'tasks.change',
      'screens.restore',
    ],
  ],
  [
    'a deny on reads holds a notebook listing too, since v1 notebook.find listed notes',
    'deny' as const,
    'read',
    [
      'screens.list',
      'screens.list-layouts',
      'screens.preview',
      'screens.read',
      'images.list',
      'images.read',
      'threads.read',
      'files.look',
      'mail.list',
      'mail.read',
      'mail.save-attachment',
      'threads.list-waits',
      'memory.list-unused',
      'memory.recall',
      'moments.find',
      'moments.read',
      'notebook.list-broken-links',
      'notebook.find',
      'notebook.read',
      'notebook.versions',
      'notebook.walk',
      'places.list',
      'tasks.questions',
      'reminders.list',
      'rules.list-standing',
      'skills.read',
      'tasks.list',
      'time.now',
      'screens.list-widgets',
      'screens.preview-widget',
      'screens.read-widget',
      'agent.read-results',
      'notebook.list',
      'tasks.read',
      'tasks.runs',
    ],
  ],
  [
    'an allow on reads keeps every read',
    'allow' as const,
    'read',
    [
      'screens.list',
      'screens.list-layouts',
      'screens.read',
      'images.list',
      'images.read',
      'threads.read',
      'files.look',
      'mail.list',
      'mail.read',
      'mail.save-attachment',
      'memory.list-unused',
      'memory.recall',
      'moments.find',
      'moments.read',
      'notebook.list-broken-links',
      'notebook.find',
      'notebook.read',
      'notebook.versions',
      'notebook.walk',
      'places.list',
      'tasks.questions',
      'reminders.list',
      'rules.list-standing',
      'skills.read',
      'tasks.list',
      'time.now',
      'screens.list-widgets',
      'screens.preview-widget',
      'screens.read-widget',
    ],
  ],
])(
  '#convertV1Rules %s, under the operations the distribution installs',
  (_case, outcome, effect, operations) => {
    const source = buildMockV1RuleSource([{ id: 'coarse', outcome, effects: [effect] }]);

    const conversion = convertV1Rules(source, {
      taskIDs: new Map(),
      effects: collectInstalledEffects(buildListedNixie().plan),
      v1ToolEffects: V1_TOOL_EFFECTS,
      v1PartialEffects: new Map(),
      arguments: new Map(),
      assistantID: 'assistant',
      hostID: 'host',
      nowMs: Date.UTC(2026, 11, 10),
    });

    expect(conversion.changes.map((change) => change.input)).toStrictEqual([
      {
        kind: 'write',
        body: { name: 'coarse', ruling: outcome, actors: ['assistant'], effects: operations },
      },
    ]);
  },
);

test.each([
  ['an ask', 'ask' as const, ['notebook.find', 'notebook.list']],
  ['a deny', 'deny' as const, ['notebook.find', 'notebook.list']],
  ['an allow', 'allow' as const, ['notebook.find']],
])(
  '#convertV1Rules gives %s that names v1 notebook.find the operations it holds or keeps',
  (_case, outcome, operations) => {
    const source = buildMockV1RuleSource([{ id: 'finding', outcome, tools: ['notebook.find'] }]);

    const conversion = convertV1Rules(source, {
      taskIDs: new Map(),
      effects: collectInstalledEffects(buildListedNixie().plan),
      v1ToolEffects: V1_TOOL_EFFECTS,
      v1PartialEffects: new Map(),
      arguments: new Map(),
      assistantID: 'assistant',
      hostID: 'host',
      nowMs: Date.UTC(2026, 11, 10),
    });

    expect(conversion.changes.map((change) => change.input)).toStrictEqual([
      {
        kind: 'write',
        body: { name: 'finding', ruling: outcome, actors: ['assistant'], effects: operations },
      },
    ]);
  },
);

test.each(['ask', 'deny', 'allow'] as const)(
  '#convertV1Rules gives %s that names v1 proposal.list_pending the operation that lists questions',
  (outcome) => {
    const source = buildMockV1RuleSource([
      { id: 'questions', outcome, tools: ['proposal.list_pending'] },
    ]);

    const conversion = convertV1Rules(source, {
      taskIDs: new Map(),
      effects: collectInstalledEffects(buildListedNixie().plan),
      v1ToolEffects: V1_TOOL_EFFECTS,
      v1PartialEffects: new Map(),
      arguments: new Map(),
      assistantID: 'assistant',
      hostID: 'host',
      nowMs: Date.UTC(2026, 11, 10),
    });

    expect(conversion.changes.map((change) => change.input)).toStrictEqual([
      {
        kind: 'write',
        body: {
          name: 'questions',
          ruling: outcome,
          actors: ['assistant'],
          effects: ['tasks.questions'],
        },
      },
    ]);
  },
);

test.each(['ask', 'deny', 'allow'] as const)(
  '#convertV1Rules gives %s that names v1 proposal.withdraw the operation that withdraws a question',
  (outcome) => {
    const source = buildMockV1RuleSource([
      { id: 'withdrawing', outcome, tools: ['proposal.withdraw'] },
    ]);

    const conversion = convertV1Rules(source, {
      taskIDs: new Map(),
      effects: collectInstalledEffects(buildListedNixie().plan),
      v1ToolEffects: V1_TOOL_EFFECTS,
      v1PartialEffects: new Map(),
      arguments: new Map(),
      assistantID: 'assistant',
      hostID: 'host',
      nowMs: Date.UTC(2026, 11, 10),
    });

    expect(conversion.changes.map((change) => change.input)).toStrictEqual([
      {
        kind: 'write',
        body: {
          name: 'withdrawing',
          ruling: outcome,
          actors: ['assistant'],
          effects: ['kernel.withdraw'],
        },
      },
    ]);
  },
);

test.each([
  [
    'a pattern that covers notebook.find',
    { tools: ['notebook.f*'] },
    ['notebook.find', 'notebook.forget', 'notebook.list'],
  ],
  [
    'notebook.find and memory.remember on memory writes, which v1 met only on memory.remember',
    { tools: ['notebook.find', 'memory.remember'], effects: ['memory_write'] },
    ['memory.remember'],
  ],
])('#convertV1Rules holds for a v1 deny on %s', (_case, match, operations) => {
  const source = buildMockV1RuleSource([{ id: 'held', outcome: 'deny', ...match }]);

  const conversion = convertV1Rules(source, {
    taskIDs: new Map(),
    effects: collectInstalledEffects(buildListedNixie().plan),
    v1ToolEffects: V1_TOOL_EFFECTS,
    v1PartialEffects: new Map(),
    arguments: new Map(),
    assistantID: 'assistant',
    hostID: 'host',
    nowMs: Date.UTC(2026, 11, 10),
  });

  expect(
    conversion.changes.map((change) => change.input.kind === 'write' && change.input.body.effects),
  ).toStrictEqual([operations]);
});

test('#convertV1Rules lists a v1 deny on notebook.find for writes as matching nothing, as v1 never met it', () => {
  const source = buildMockV1RuleSource([
    { id: 'find-writes', outcome: 'deny', tools: ['notebook.find'], effects: ['write'] },
  ]);

  const conversion = convertV1Rules(source, {
    taskIDs: new Map(),
    effects: collectInstalledEffects(buildListedNixie().plan),
    v1ToolEffects: V1_TOOL_EFFECTS,
    v1PartialEffects: new Map(),
    arguments: new Map(),
    assistantID: 'assistant',
    hostID: 'host',
    nowMs: Date.UTC(2026, 11, 10),
  });

  expect(conversion).toMatchObject({
    changes: [],
    matchesNothing: [{ v1RuleID: 'find-writes' }],
    refusals: [],
  });
});

test('#convertV1Rules holds no memory restore for a v1 deny that names memory tools beside memory writes', () => {
  const source = buildMockV1RuleSource([
    { id: 'no-retire', outcome: 'deny', tools: ['memory.retire'], effects: ['memory_write'] },
  ]);

  const conversion = convertV1Rules(source, {
    taskIDs: new Map(),
    effects: collectInstalledEffects(buildListedNixie().plan),
    v1ToolEffects: V1_TOOL_EFFECTS,
    v1PartialEffects: new Map(),
    arguments: new Map(),
    assistantID: 'assistant',
    hostID: 'host',
    nowMs: Date.UTC(2026, 11, 10),
  });

  expect(conversion.changes.map((change) => change.input)).toStrictEqual([
    {
      kind: 'write',
      body: {
        name: 'no-retire',
        ruling: 'deny',
        actors: ['assistant'],
        effects: ['memory.retire'],
      },
    },
  ]);
});

test.each(['spend'])(
  '#convertV1Rules lists a deny on %s as matching nothing, since no installed operation does what a v1 tool with it did',
  (effect) => {
    const source = buildMockV1RuleSource([{ id: 'coarse', outcome: 'deny', effects: [effect] }]);

    const conversion = convertV1Rules(source, {
      taskIDs: new Map(),
      effects: collectInstalledEffects(buildListedNixie().plan),
      v1ToolEffects: V1_TOOL_EFFECTS,
      v1PartialEffects: new Map(),
      arguments: new Map(),
      assistantID: 'assistant',
      hostID: 'host',
      nowMs: Date.UTC(2026, 11, 10),
    });

    expect(conversion).toMatchObject({
      changes: [],
      matchesNothing: [{ v1RuleID: 'coarse' }],
      refusals: [],
    });
  },
);

test('it knows the v1 effects of every v1 tool whose work an installed operation does', () => {
  const installed = collectInstalledEffects(buildListedNixie().plan);

  const reached = Object.entries(V1_TOOL_NAMES)
    .filter(([, entry]) =>
      entry.kind === 'renamed'
        ? installed.has(entry.operation)
        : entry.successor !== undefined && installed.has(entry.successor),
    )
    .map(([name]) => name);

  expect([...V1_TOOL_EFFECTS.keys()]).toIncludeAllMembers(reached);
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

test('it lists v1 effects only for v1 tools whose work an installed operation does', () => {
  const installed = collectInstalledEffects(buildListedNixie().plan);

  const unreached = [...V1_TOOL_EFFECTS.keys()].filter((name) => {
    const entry = V1_TOOL_NAMES[name];

    if (entry === undefined) {
      return !installed.has(name);
    }

    return entry.kind === 'renamed'
      ? !installed.has(entry.operation)
      : entry.successor === undefined || !installed.has(entry.successor);
  });

  expect(unreached).toStrictEqual([]);
});

test('it holds, for a v1 hold on every effect a v1 tool declared, each installed operation but the ones that no v1 tool in the tables did the work of', () => {
  const installed = collectInstalledEffects(buildListedNixie().plan);
  const effects = [...new Set([...V1_TOOL_EFFECTS.values()].flat())];
  const source = buildMockV1RuleSource([{ id: 'every-effect', outcome: 'deny', effects }]);

  const conversion = convertV1Rules(source, {
    taskIDs: new Map(),
    effects: installed,
    v1ToolEffects: V1_TOOL_EFFECTS,
    v1PartialEffects: new Map(),
    arguments: new Map(),
    assistantID: 'assistant',
    hostID: 'host',
    nowMs: Date.UTC(2026, 11, 10),
  });

  const held = new Set(
    conversion.changes.flatMap((change) =>
      change.input.kind === 'write' ? (change.input.body.effects ?? []) : [],
    ),
  );

  expect(
    [...installed.keys()].filter((operation) => !held.has(operation)).toSorted(),
  ).toStrictEqual([
    'agent.interrupt',
    'agent.transcript',
    'agent.turns',
    'backups.read',
    'backups.stage',
    'calls.answer',
    'calls.brief',
    'calls.change',
    'calls.connect',
    'calls.decline',
    'calls.disconnect',
    'calls.hang-up',
    'calls.list',
    'calls.listen',
    'calls.read',
    'calls.start',
    'code.forget',
    'code.read-sent',
    'coding.close',
    'coding.connect',
    'coding.disconnect',
    'coding.find-sessions',
    'coding.forget',
    'coding.list',
    'coding.message',
    'coding.open',
    'coding.read',
    'coding.read-service',
    'coding.start',
    'coding.steer',
    'coding.stop',
    'coding.watch',
    'computer.browser-click',
    'computer.browser-close',
    'computer.browser-download',
    'computer.browser-fill',
    'computer.browser-navigate',
    'computer.browser-open',
    'computer.browser-read',
    'computer.browser-reload',
    'computer.browser-screenshot',
    'computer.browser-scroll',
    'computer.cancel-hand-over',
    'computer.export-file',
    'computer.hand-back',
    'computer.hand-over',
    'computer.read',
    'computer.read-file',
    'computer.run',
    'computer.screen-click',
    'computer.screen-scroll',
    'computer.screen-type',
    'computer.screenshot',
    'computer.take-back',
    'computer.take-over',
    'computer.watch',
    'computer.write-file',
    'conversation.forget',
    'conversation.post',
    'conversation.read',
    'conversation.retry',
    'conversation.start-fresh',
    'conversation.stop',
    'devices.enrol',
    'devices.issue-code',
    'devices.issue-operator-code',
    'devices.list',
    'devices.list-passkeys',
    'devices.lock',
    'devices.read-lock',
    'devices.rename',
    'devices.revoke',
    'devices.revoke-passkey',
    'devices.set-auto-lock',
    'devices.sign-out',
    'devices.sign-out-all',
    'files.list',
    'files.open',
    'files.upload',
    'google.calendar-cancel-event',
    'google.calendar-change-event',
    'google.calendar-create-event',
    'google.calendar-list',
    'google.calendar-list-events',
    'google.calendar-read-event',
    'google.calendar-respond',
    'google.connect',
    'google.drive-change',
    'google.drive-create',
    'google.drive-read',
    'google.drive-search',
    'google.drive-trash',
    'google.forget-account',
    'google.list-accounts',
    'google.mail-draft',
    'google.mail-label',
    'google.mail-read',
    'google.mail-read-attachment',
    'google.mail-reply',
    'google.mail-search',
    'google.mail-send',
    'google.mail-send-draft',
    'google.read-setup',
    'google.read-status',
    'google.remove-client',
    'google.set-client',
    'google.turn-off',
    'google.turn-on',
    'health.read',
    'images.change-settings',
    'images.connect',
    'images.disconnect',
    'images.profiles',
    'images.read-settings',
    'instructions.edit',
    'instructions.list',
    'instructions.preview',
    'instructions.read',
    'instructions.versions',
    'kernel.activity',
    'kernel.actors',
    'kernel.answer',
    'kernel.forget',
    'kernel.mark-seen',
    'kernel.pause',
    'kernel.questions',
    'kernel.result',
    'kernel.resume',
    'kernel.status',
    'log.export',
    'mail.connect',
    'mail.disconnect',
    'mail.forget',
    'mail.read-mailbox',
    'mail.reply',
    'mcp.connect',
    'mcp.disconnect',
    'mcp.find-sign-in',
    'mcp.list-servers',
    'mcp.sign-in',
    'memory.context',
    'memory.forget',
    'memory.list',
    'memory.list-citing',
    'memory.notices',
    'memory.read-versions',
    'memory.undo',
    'models.choose',
    'models.connect',
    'models.context',
    'models.disconnect',
    'models.keep-copies',
    'models.list-for-tasks',
    'models.read',
    'models.read-copies',
    'models.read-copy',
    'models.read-sign-in',
    'models.set-model',
    'moments.find-items',
    'moments.forget',
    'moments.list-holding',
    'moments.note',
    'moments.remove-reflection',
    'notebook.list-linking',
    'notebook.open-private',
    'notifications.change-settings',
    'notifications.push',
    'notifications.read',
    'notifications.turn-on',
    'places.lift-block',
    'places.mark',
    'places.rename',
    'recordings.change',
    'recordings.connect',
    'recordings.disconnect',
    'recordings.read',
    'reminders.forget',
    'rules.change',
    'rules.end-mandate',
    'rules.grant',
    'rules.history',
    'rules.list',
    'rules.read-later-times',
    'rules.suggest',
    'rules.take-back-grant',
    'rules.test',
    'screens.forget-widget',
    'screens.remove',
    'screens.switch',
    'screens.tap',
    'screens.view',
    'scripts.result',
    'scripts.run',
    'scripts.stop',
    'secrets.reveal',
    'skills.list',
    'skills.notices',
    'skills.open',
    'skills.switch',
    'spending.list-charges',
    'spending.read',
    'tasks.end',
    'tasks.forget',
    'tasks.notices',
    'tasks.post',
    'tasks.read-wake-limit',
    'tasks.set-wake-limit',
    'tasks.undo',
    'texts.connect',
    'texts.disconnect',
    'texts.forget',
    'texts.list',
    'texts.read',
    'texts.read-number',
    'texts.send',
    'threads.read-restored',
    'vault.add',
    'vault.add-group',
    'vault.add-lock-copy',
    'vault.add-site',
    'vault.change-password',
    'vault.edit',
    'vault.forget',
    'vault.inspect',
    'vault.list',
    'vault.lock',
    'vault.read-entries',
    'vault.read-lock',
    'vault.remove-group',
    'vault.replace-recovery-copy',
    'vault.set-default-group',
    'vault.set-up-lock',
    'vault.sign-in',
    'vault.sign-up',
    'vault.unlock',
    'wallet.cancel',
    'wallet.forget',
    'wallet.mark-not-charged',
    'wallet.pay',
    'wallet.read',
    'web.connect',
    'web.connection',
    'web.disconnect',
    'web.fetch',
    'web.search',
  ]);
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

test('it still refuses an imported task the tool that a v1 deny naming its definition refused', async () => {
  const ctx = await setupTest({
    rules: [{ id: 'no-meter-clock', outcome: 'deny', tasks: ['meter'], tools: ['time.now'] }],
    toolEffects: null,
  });

  await ctx.setPrices();

  ctx.scripted.push(
    {
      when: (request) => JSON.stringify(request.messages).includes('Read the water meter.'),
      toolUses: [{ name: 'time_now', input: {} }],
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
    },
    {
      when: (request) => JSON.stringify(request.messages).includes('no-meter-clock'),
      text: 'Meter not read.',
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
    },
  );

  ctx.clock.advance(8 * 3_600_000 + 1000);

  const report = await waitFor(async () => {
    ctx.clock.advance(1000);

    const result = await ctx.listTasks();

    invariant(result.kind === 'done', () => `no tasks: ${JSON.stringify(result)}`);
    invariant(result.value.tasks[0]?.report !== null, 'the task has not run yet');

    return result.value.tasks[0]?.report;
  });

  const inConversation = await ctx.readTimeAsAssistant();

  expect({ report, inConversation: inConversation.kind }).toStrictEqual({
    report: 'Meter not read.',
    inConversation: 'done',
  });
});

test("it refuses the assistant a memory restore, which v1's deny on memory writes alone held", async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.rules).toContainEqual({
    id: 'no-memory-writes',
    outcome: 'deny',
    effects: ['memory_write'],
  });

  const item = await ctx.rememberAsOwner('Feeds the fern on Sundays');

  await ctx.retireAsOwner(item);

  const restored = await ctx.restoreAsAssistant(item);

  expect(restored).toMatchObject({ kind: 'denied' });
});

test("it refuses the assistant a memory on the topic a v1 deny naming no tool checked, though v1 kept the topic's case", async () => {
  const ctx = await setupTest();

  expect(ctx.fixture.rules).toContainEqual({
    id: 'no-health',
    outcome: 'deny',
    checks: [{ arg: 'topic', op: 'eq', value: 'Health' }],
  });

  const remembered = await ctx.rememberTopicAsAssistant('Takes iron with breakfast', 'Health');

  expect(remembered).toMatchObject({
    kind: 'denied',
    reason: { text: expect.stringContaining('the rule no-health refuses memory.remember') },
  });
});

test("it brings in v1's Google accounts, and says what you do by hand", async () => {
  const folder = mkdtempSync(join(tmpdir(), 'v1-cli-google-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const copy = await copyCombinedV1Import(folder, {
    rules: [],
    toolEffects: null,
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

test('it brings in each place that a v1 rule blocked, and writes no rule that denies everything', async () => {
  const ctx = await setupTest({
    rules: [
      { id: 'place-blocked', outcome: 'deny', destinations: ['shop.example', '*@ads.example'] },
    ],
    toolEffects: null,
  });

  invariant(ctx.outcome.kind === 'imported', () => `no import: ${JSON.stringify(ctx.outcome)}`);

  const listed = await ctx.listPlaces();
  const marked = await ctx.markPlace('www.shop.example');
  const readTime = await ctx.readTimeAsAssistant();

  expect({
    conversion: ctx.outcome.manifest.conversions['rules'],
    listed,
    marked,
    readTime: readTime.kind,
  }).toMatchObject({
    conversion: { applied: [], pending: [], unrepresentable: [] },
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
    readTime: 'done',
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
