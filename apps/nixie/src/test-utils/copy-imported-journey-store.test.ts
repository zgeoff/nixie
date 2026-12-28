import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { seedHistory, seedStaleProjections } from '@heynixie/events/test-utils';
import { readRecalled } from '@heynixie/memory/test-utils';
import { openRootKeyRing } from '@heynixie/store-sqlite';
import { openInlineStore, throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { makeStopHost } from '../loop/test-utils/make-stop-host.ts';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { buildJourneyClock } from './build-journey-clock.ts';
import { buildSearchTurn } from './build-search-turn.ts';
import type { JourneyVariant } from './copy-imported-journey-store.ts';
import { copyImportedJourneyStore } from './copy-imported-journey-store.ts';
import { createJourneyResponder } from './create-journey-responder.ts';
import { createTestStack } from './create-test-stack.ts';
import { readJourneyReachable } from './read-journey-reachable.ts';
import { readJourneyStoreOrigin } from './read-journey-store-origin.ts';
import { readModelToolResult } from './read-model-tool-result.ts';
import { startServedJourney } from './start-served-journey.ts';
import { writeInstalledStore } from './write-installed-store.ts';
import type { InstalledStore } from './write-installed-store.ts';
import type { JourneyTurn } from './write-journey-model.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-imported-journey-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const clock = buildJourneyClock(Date.UTC(2026, 11, 28, 12));

  return {
    clock,
    folder,
    copyImport: (variant: JourneyVariant) => copyImportedJourneyStore(folder, variant),
    readReachable: readJourneyReachable,
    readOrigin: readJourneyStoreOrigin,
    readConversation: async (you: NixieHost['you']) => {
      const read = await you.act('conversation.read', {});

      return read.kind === 'done'
        ? read.value.map((message) => (message.state === 'present' ? message.text : null))
        : [];
    },
    startDirect: async (
      store: InstalledStore,
      model: ReturnType<typeof createJourneyResponder>,
    ) => {
      const started = await startInlineNixie(
        { ...store, homeZone: 'UTC' },
        { clock, ids: systemIDs, log: throwHookFailure, model: model.buildDirect() },
      );

      invariant(started.kind === 'started', 'the imported store did not start');

      const stop = makeStopHost({ nixie: started.nixie });

      stack.defer(stop);

      return {
        you: started.nixie.you,
        startCheck: (message: string) =>
          started.nixie.host
            .capability(started.nixie.actors.assistant, ['conversation.create'], {
              cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
            })
            .act('conversation.create', { message }),
        readThreads: async () => {
          const found = await started.nixie.you.act('conversation.find', {});

          invariant(found.kind === 'done', `the find ended ${found.kind}`);

          return found.value.items;
        },
        stop,
      };
    },
    start: async (store: InstalledStore, port: number) => {
      const served = await startServedJourney(store, port, { clock });

      stack.defer(async () => {
        await served.stop();
      });

      return served;
    },
  };
}

test('it shows imported memory, public notes and conversation before the model runs and hides erased content', async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');
  const activatedImport = await ctx.readOrigin(imported.dataPath);
  const served = await ctx.start(imported, 0);
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const recalled = await you.act('memory.recall', { includeRetired: true });

  invariant(recalled.kind === 'done', `the recall ended ${recalled.kind}`);

  const notes = await you.act('notebook.list', { include: 'all' });
  const conversation = await you.act('conversation.read', {});

  const reads = JSON.stringify([recalled, notes, conversation]);

  expect({
    activatedImport,
    memory: readRecalled(recalled)
      .items.map((item) => [item.text, item.state, item.isPinned])
      .toSorted((left, right) => (String(left) < String(right) ? -1 : 1)),
    notes:
      notes.kind === 'done'
        ? notes.value.notes
            .map((note) => note.title)
            .toSorted((left, right) => (left < right ? -1 : 1))
        : notes.kind,
    hasKeptMessage: reads.includes(reachable.messages.kept),
    sentinels: reachable.sentinels.filter((sentinel) => reads.includes(sentinel)),
  }).toStrictEqual({
    activatedImport: true,
    memory: [
      [reachable.memory.retired, 'retired', false],
      [reachable.memory.active, 'active', false],
      [reachable.memory.pinned, 'active', true],
    ].toSorted((left, right) => (String(left) < String(right) ? -1 : 1)),
    notes: [reachable.notes.active],
    hasKeptMessage: true,
    sentinels: [],
  });
});

test('it keeps you signed in with the same user ID after an imported store restarts', async () => {
  const ctx = await setupTest();
  const imported = await ctx.copyImport('empty');

  const ownerID = '5846ae12-9b9a-4e11-a626-16ef25970908';

  const activatedImport = await ctx.readOrigin(imported.dataPath);
  const first = await ctx.start(imported, 0);
  const laptop = await first.enrol('Laptop');
  const before = await first.client(laptop.token).session.current({});

  await first.stop();

  const second = await ctx.start(imported, first.port);
  const after = await second.client(laptop.token).session.current({});
  const rules = await second.client(laptop.token).act('rules.list', {});

  invariant(rules.kind === 'done');

  expect({ activatedImport, before, after }).toStrictEqual({
    activatedImport: true,
    before: {
      sessionID: laptop.sessionID,
      sessionKind: 'app',
      deviceName: 'Laptop',
      actor: { id: ownerID, label: 'you' },
      lock: {
        isLocked: false,
        lockNumber: 0,
        afterMinutes: null,
        locksAtMs: null,
        nowMs: expect.any(Number),
      },
    },
    after: {
      sessionID: laptop.sessionID,
      sessionKind: 'app',
      deviceName: 'Laptop',
      actor: { id: ownerID, label: 'you' },
      lock: {
        isLocked: false,
        lockNumber: 0,
        afterMinutes: null,
        locksAtMs: null,
        nowMs: expect.any(Number),
      },
    },
  });

  const hostID = '56226fd8-74d2-4113-9381-b35882d22e0e';
  const signInID = '8e985bf0-3080-48c1-bd4a-f26ead6b5862';
  const screenID = 'e24ce661-259a-4cbd-8b88-4399176821ef';

  expect(rules.value.map((rule) => rule.body)).toIncludeSameMembers([
    {
      name: 'allow-reads',
      ruling: 'allow',
      impact: { changesData: false },
      note: 'Reading never asks, inside nixie or outside it.',
    },
    {
      name: 'allow-undoable-changes',
      ruling: 'allow',
      impact: { undoable: true, destinations: 'none' },
      note: 'A change that stays inside nixie and can be undone never asks.',
    },
    {
      name: 'allow-reminder-cancel',
      ruling: 'allow',
      effects: ['reminders.cancel', 'reminders.skip', 'reminders.snooze'],
      impact: { destinations: 'none' },
      note: "Cancelling, skipping or snoozing a reminder never asks, though it can't be undone.",
    },
    {
      name: 'deny-blocked',
      ruling: 'deny',
      impact: {
        destinations: [
          { kind: 'host', in: ['@blocked'] },
          { kind: 'repository-host', in: ['@blocked'] },
          { kind: 'address', in: ['@blocked'] },
          { kind: 'phone-number', in: ['@blocked'] },
        ],
      },
      note: 'nixie never reaches a place you blocked. Without this rule, a block does nothing.',
    },
    {
      name: 'allow-host-places',
      ruling: 'allow',
      effects: ['places.mark', 'places.remove'],
      actors: [hostID],
      note: "Marking a place known, or unmarking it, never asks when you type it on nixie's own machine.",
    },
    {
      name: 'allow-sign-in',
      ruling: 'allow',
      effects: ['devices.enrol'],
      actors: [signInID],
      note: 'Signing a device in never waits for a question nobody can answer yet.',
    },
    {
      name: 'allow-wall-screens',
      ruling: 'allow',
      effects: ['screens.view', 'screens.tap', 'screens.switch', 'devices.sign-out'],
      actors: [screenID],
      note: 'A wall screen never waits for a question that nobody is there to answer.',
    },
    {
      name: 'allow-host-codes',
      ruling: 'allow',
      effects: ['devices.issue-operator-code'],
      actors: [hostID],
      note: 'A host command issues a code when nobody is signed in to answer, such as for the first device or after every device is lost.',
    },
    {
      name: 'allow-host-passkey-removal',
      ruling: 'allow',
      effects: ['devices.revoke-passkey'],
      actors: [hostID],
      note: "Removing a passkey from a command typed on nixie's own machine never asks, because you may have lost every passkey that could answer.",
    },
    {
      name: 'allow-host-approvals',
      ruling: 'allow',
      effects: [
        'rules.list',
        'rules.list-standing',
        'rules.end-mandate',
        'kernel.questions',
        'kernel.answer',
      ],
      actors: [hostID],
      note: "Reading the rules, answering a card and ending a mandate never ask on nixie's own machine, because you typed the command.",
    },
    {
      name: 'allow-host-memory',
      ruling: 'allow',
      effects: ['memory.forget'],
      actors: [hostID],
      note: "Forgetting a fact never asks on nixie's own machine, because you typed the command.",
    },
    {
      name: 'allow-host-tasks',
      ruling: 'allow',
      effects: ['agent.interrupt', 'tasks.stop'],
      actors: [hostID],
      note: "Interrupting or stopping a task from a command on nixie's own machine never asks, because it may run when no browser can sign in.",
    },
    {
      name: 'allow-log-export',
      ruling: 'allow',
      effects: ['log.export'],
      actors: [hostID],
      note: "Exporting the whole log never asks, because only a command typed on nixie's own machine can ask for it.",
    },
    {
      name: 'allow-notifications',
      ruling: 'allow',
      effects: ['notifications.push'],
      note: 'Telling your own browsers that something waits never asks.',
    },
    {
      name: 'allow-tasks',
      ruling: 'allow',
      effects: [
        'tasks.create',
        'tasks.change',
        'tasks.message',
        'tasks.send',
        'tasks.stop',
        'tasks.end',
        'time.skip',
        'time.postpone',
      ],
      impact: { destinations: 'none' },
      note: 'Creating, steering and scheduling a task never asks. What the task does meets the rules itself.',
    },
    {
      name: 'allow-coding-starts',
      ruling: 'allow',
      effects: ['coding.start'],
      impact: { destinations: [{ kind: 'repository-host', in: ['@known', '@owner'] }] },
      note: 'Starting a coding session never asks when you know the host of its repository.',
    },
    {
      name: 'allow-coding-sessions',
      ruling: 'allow',
      effects: ['coding.steer', 'coding.message', 'coding.stop'],
      note: 'Working with a session that nixie follows never asks.',
    },
    {
      name: 'allow-images',
      ruling: 'allow',
      effects: ['images.draw', 'images.forget'],
      note: 'Drawing never asks, and neither does forgetting a drawing. Sending a photo of yours to a provider does.',
    },
    {
      name: 'allow-skills',
      ruling: 'allow',
      effects: ['skills.write', 'skills.edit', 'skills.retire', 'skills.restore'],
      impact: { destinations: 'none' },
      note: 'Keeping skills never asks, and every version stays.',
    },
    {
      name: 'allow-google-changes',
      ruling: 'allow',
      effects: [
        'google.mail-label',
        'google.mail-draft',
        'google.calendar-create-event',
        'google.calendar-change-event',
        'google.calendar-cancel-event',
        'google.drive-create',
        'google.drive-change',
      ],
      note: 'A change inside your own Google account that reaches nobody else never asks.',
    },
    {
      name: 'allow-sends-to-known',
      ruling: 'allow',
      effects: ['google.mail-send', 'google.calendar-invite'],
      impact: { destinations: [{ kind: 'address', in: ['@known', '@owner'] }] },
      note: 'A send goes at once when you know everyone it goes to. Any other asks, a reply included.',
    },
    {
      name: 'allow-acting-on-known-sites',
      ruling: 'allow',
      effects: ['computer.fetch', 'computer.send', 'computer.screen-act'],
      impact: { destinations: [{ kind: 'host', in: ['@known', '@owner', '@assistant'] }] },
      note: 'Clicking and typing on a site you know never asks.',
    },
    {
      name: 'allow-commands',
      ruling: 'allow',
      effects: ['computer.run', 'computer.write-file', 'computer.export-file'],
      note: 'Commands and files on the computer never ask, because it is a machine apart from nixie.',
    },
    {
      name: 'allow-computer-care',
      ruling: 'allow',
      effects: [
        'computer.browser-close',
        'computer.hand-over',
        'computer.cancel-hand-over',
        'computer.take-back',
      ],
      note: 'Closing a tab, and asking you to take over the computer, never ask.',
    },
    {
      name: 'allow-account-sign-in',
      ruling: 'allow',
      effects: ['vault.sign-in', 'vault.change-password'],
      note: 'Signing in with an account of the vault, and changing the password of one that the assistant made, never ask.',
    },
    {
      name: 'allow-sign-up',
      ruling: 'allow',
      effects: ['vault.sign-up'],
      impact: { destinations: [{ kind: 'host', in: ['@known', '@owner'] }] },
      note: 'Signing up for an account on a site you know never asks.',
    },
    {
      name: 'ask-changing-your-passwords',
      ruling: 'ask',
      effects: ['vault.change-yours'],
      note: 'Changing the password of an account of yours always asks.',
    },
    {
      name: 'allow-spending',
      ruling: 'allow',
      effects: ['wallet.pay'],
      note: 'Paying at a checkout with a card of the vault never asks. You set the limit of a card at your bank.',
    },
    {
      name: 'allow-wallet-care',
      ruling: 'allow',
      effects: ['wallet.cancel'],
      note: 'Marking a purchase that repeats as cancelled never asks, because it cancels nothing at the shop.',
    },
    {
      name: 'allow-solving',
      ruling: 'allow',
      effects: ['computer.fetch', 'computer.send'],
      impact: { destinations: [{ kind: 'host', in: ['api.capsolver.com'] }] },
      note: "Sending a page's challenge to the solver that you set never asks.",
    },
    {
      name: 'allow-calls',
      ruling: 'allow',
      effects: ['calls.ring', 'calls.brief'],
      impact: { destinations: 'none' },
      note: 'Ringing you, and passing words to your call, never asks. Do not disturb and quiet hours still hold.',
    },
    {
      name: 'allow-screens',
      ruling: 'allow',
      effects: [
        'screens.show',
        'screens.set-idle',
        'screens.set-layout',
        'screens.place',
        'screens.save-layout',
        'screens.restore-layout',
        'screens.preview',
        'screens.preview-widget',
        'screens.write-widget',
        'screens.edit-widget',
        'screens.publish-widget',
        'screens.add-instance',
        'screens.set-inputs',
        'screens.send-to-page',
        'screens.retire',
        'screens.restore',
      ],
      impact: { destinations: 'none' },
      note: 'Changing what your screens show never asks.',
    },
    {
      name: 'allow-sends-to-known',
      ruling: 'allow',
      effects: ['mail.send'],
      impact: { destinations: [{ kind: 'address', in: ['@known', '@owner', '@assistant'] }] },
      note: 'A send goes at once when you know everyone it goes to. Any other asks, a reply included.',
    },
    {
      name: 'allow-text-forget',
      ruling: 'allow',
      effects: ['texts.forget'],
      impact: { destinations: 'none' },
      note: 'Forgetting a text that came in, such as a used code, never asks.',
    },
    {
      name: 'allow-sends-to-known',
      ruling: 'allow',
      effects: ['texts.send'],
      impact: {
        destinations: [
          { kind: 'address', in: ['@known', '@owner'] },
          { kind: 'phone-number', in: ['@known', '@owner'] },
        ],
      },
      note: 'A send goes at once when you know everyone it goes to. Any other asks, a reply included.',
    },
  ]);
});

test('it attributes an imported lapse to the system actor at the item end time', async () => {
  const ctx = await setupTest();
  const installed = await writeInstalledStore(ctx.folder);

  const key = openRootKeyRing(installed.rootKeyPath);

  invariant(key.kind === 'opened');

  const subject = { type: 'memory.item', id: systemIDs.uuid() } as const;
  const untilMs = Date.UTC(2026, 11, 27, 9);

  const store = await openInlineStore(installed.dataPath, { log: throwHookFailure });

  try {
    await store.withWriteTransaction((tx) =>
      seedHistory(tx, { keyRing: key.keyRing, ids: systemIDs }, [
        {
          eventID: systemIDs.uuid(),
          atMs: untilMs - 60_000,
          actorID: 'gardener',
          kind: 'memory.item-written',
          subject,
          shortID: 'garden1234',
          clear: {
            versions: { change: 'write', version: 1 },
            memory: {
              subject: 'owner',
              provenance: 'owner',
              untilMs,
              wordsVersion: 1,
              writer: { byOwner: true, threadID: null, model: null },
            },
          },
          content: {
            kind: 'present',
            payload: {
              body: {
                text: 'The greenhouse is closed',
                gist: 'Greenhouse hours',
                topic: 'Garden',
                triggers: [],
                subject: 'owner',
                untilMs,
                sources: [],
              },
            },
          },
        },
        {
          eventID: systemIDs.uuid(),
          atMs: untilMs + 60_000,
          actorID: 'system/clock',
          kind: 'memory.item-retired',
          subject,
          clear: { versions: { change: 'retire', version: 1 } },
          content: { kind: 'present', payload: {} },
        },
      ]),
    );
  } finally {
    await store.close();
  }

  const journey = await ctx.startDirect(installed, createJourneyResponder([]));

  const recalled = await journey.you.act('memory.recall', {
    includeRetired: true,
    includeHistory: true,
  });

  expect(readRecalled(recalled).items[0]?.stateChanges).toStrictEqual([
    { kind: 'lapsed', version: 1, atMs: untilMs, actorID: 'system/clock' },
  ]);
});

test('it asks before the assistant starts a check in a store installed before the rule that allows it, and starts it once you approve', async () => {
  const ctx = await setupTest();
  const imported = await ctx.copyImport('empty');

  const model = createJourneyResponder(
    Array.from({ length: 4 }, (): JourneyTurn => () => ({
      blocks: [{ type: 'text', text: 'The beans are cheaper.' }],
      stopReason: 'end_turn',
    })),
  );

  const journey = await ctx.startDirect(imported, model);
  const started = await journey.startCheck('Compare the seed prices.');
  const before = await journey.readThreads();
  const asked = await journey.you.act('kernel.questions', { state: 'open' });

  invariant(asked.kind === 'done', `the questions read ended ${asked.kind}`);

  const [question] = asked.value;

  invariant(question?.description.kind === 'drawn', 'one card waits');

  await journey.you.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  const after = await waitFor(async () => {
    const threads = await journey.readThreads();

    expect(threads).toHaveLength(1);

    return threads;
  });

  expect({ started, before, after }).toMatchObject({
    started: { kind: 'asked', reason: { text: 'no rule allows conversation.create' } },
    before: [],
    after: [{ threadID: expect.any(String) }],
  });
});

test.each([
  { ruling: 'ask', result: 'asked' },
  { ruling: 'deny', result: 'denied' },
] as const)(
  'it answers $result to the assistant starting a check under the $ruling rule of a store installed before the rule that allows it',
  async (row) => {
    const ctx = await setupTest();
    const imported = await ctx.copyImport('empty');
    const first = await ctx.startDirect(imported, createJourneyResponder([]));

    const written = await first.you.act('rules.change', {
      kind: 'write',
      body: { name: 'checks', ruling: row.ruling, effects: ['conversation.create'] },
    });

    invariant(written.kind === 'done', `the rule write ended ${written.kind}`);

    await first.stop();

    const second = await ctx.startDirect(imported, createJourneyResponder([]));
    const started = await second.startCheck('Compare the seed prices.');

    expect(started).toMatchObject({
      kind: row.result,
      reason: { credits: [expect.anything()] },
    });
  },
);

test('it rebuilds imported history and lets the model recall and retire memory without repeating messages after restart', async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');
  const store = await openInlineStore(imported.dataPath, { log: throwHookFailure });

  try {
    await seedStaleProjections(store);
  } finally {
    await store.close();
  }

  const question = 'Which plant gets water on Thursdays?';

  // The imported reminders wake the model at start too, so each turn answers from what its request holds.
  const answer: JourneyTurn = (body) => {
    const found = readModelToolResult(body, 'toolu_recall');

    const recalled = /"shortID":"(?<item>\w+)","version":(?<version>\d+)/u.exec(
      found ?? '',
    )?.groups;

    if (body.includes(question) && readModelToolResult(body, 'toolu_search') === null) {
      return buildSearchTurn(['memory_retire'])(body);
    }

    if (body.includes(question) && found === null) {
      return {
        blocks: [
          { type: 'tool_use', id: 'toolu_recall', name: 'memory_recall', input: { query: 'fern' } },
          {
            type: 'tool_use',
            id: 'toolu_every',
            name: 'memory_recall',
            input: { includeRetired: true, includeHistory: true },
          },
        ],
        stopReason: 'tool_use',
      };
    }

    if (recalled !== undefined && readModelToolResult(body, 'toolu_retire') === null) {
      return {
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_retire',
            name: 'memory_retire',
            input: { itemID: recalled['item'], version: Number(recalled['version']) },
          },
        ],
        stopReason: 'tool_use',
      };
    }

    const isRetireAnswered =
      readModelToolResult(body, 'toolu_retire') !== null && !body.includes('The fern is retired.');

    const text = isRetireAnswered ? 'The fern is retired.' : 'Noted.';

    return { blocks: [{ type: 'text', text }], stopReason: 'end_turn' };
  };

  const model = createJourneyResponder(Array.from({ length: 12 }, () => answer));

  const first = await ctx.startDirect(imported, model);

  // the model's answer to the reminders the start delivers, before you ask anything
  await waitFor(async () => {
    const texts = await ctx.readConversation(first.you);

    expect(texts.slice(-3)).toStrictEqual([
      'Reminder: Call the plumber about the boiler.\nName: Plumber\nIt was set for Wed 16 Dec, 02:00, UTC, and came 12 days 10 h late.',
      `Report from the task "${reachable.job.name}":\n\nNoted.`,
      'Noted.',
    ]);
  });

  await first.you.act('conversation.post', { text: question });

  await waitFor(async () => {
    const texts = await ctx.readConversation(first.you);

    expect(texts.at(-1)).toBe('The fern is retired.');
  });

  const beforeRestart = await ctx.readConversation(first.you);

  const requestsBeforeRestart = model.requests.length;

  await first.stop();

  const second = await ctx.startDirect(imported, model);

  await second.you.act('conversation.post', { text: 'Thanks.' });

  const afterRestart = await waitFor(async () => {
    const texts = await ctx.readConversation(second.you);

    expect(texts.at(-1)).toBe('Noted.');

    return texts;
  });

  const recalled = await second.you.act('memory.recall', {
    includeRetired: true,
    includeHistory: true,
  });

  const retired = readRecalled(recalled).items.find(
    (item) => item.text === reachable.memory.retired,
  );

  expect(retired?.stateChanges).toStrictEqual([
    {
      kind: 'retired',
      version: 2,
      atMs: 1_797_379_450_000,
      actorID: '9c255233-5ebc-4e47-a926-1371060bd09f',
    },
  ]);

  const every = model.requests
    .map((body) => readModelToolResult(body, 'toolu_every'))
    .find((result) => result !== null);

  const sentinels = reachable.sentinels.filter((sentinel) =>
    model.requests.some((body) => body.includes(sentinel)),
  );

  const recalledVersion = z.object({ text: z.string() });

  const recalledItem = z.object({
    text: z.string(),
    state: z.string(),
    history: z.array(recalledVersion),
  });

  const everySchema = z.object({ items: z.array(recalledItem) });
  const everyJSON: unknown = JSON.parse(/\{.*\}/su.exec(every ?? '')?.[0] ?? '{}');
  const everyParsed = everySchema.parse(everyJSON);

  // recall marks its words as text from outside, so each stands in a fenced block after the answer
  const readBlock = (pointer: string) => {
    const fence = /block fenced (?<fence>[\w-]+)/u.exec(pointer)?.groups?.['fence'];

    return (every ?? '').split(`fence="${fence}">\n`)[1]?.split('\n</')[0];
  };

  const everyItems = everyParsed.items.map((item) => {
    const versions = item.history.map((version) => readBlock(version.text));

    return [readBlock(item.text), item.state, versions];
  });

  const firstConversation = model.requests.find((body) => body.includes('Call the plumber'));

  invariant(typeof firstConversation === 'string');

  expect({
    repeatsKeptMessage: firstConversation.includes(reachable.messages.kept),
    pinnedInFirstRequest: firstConversation.includes(
      String.raw`>\n${reachable.memory.pinned}\n</memory-text`,
    ),
    isOnPinnedClock: /Mon 28 Dec, 12:\d\d, UTC/u.test(firstConversation),
    summaryInFirstRequest: firstConversation.includes(
      'Summary two (latest): tomatoes at seven; the owner asked nixie not to keep one detail.',
    ),
    every: everyItems,
    sentinels,
    memory: readRecalled(recalled)
      .items.map((item) => [item.text, item.state])
      .toSorted((left, right) => (String(left) < String(right) ? -1 : 1)),
    beforeRestart,
    afterRestart,
    requestsAfterRestart: model.requests.length - requestsBeforeRestart,
  }).toStrictEqual({
    repeatsKeptMessage: false,
    pinnedInFirstRequest: true,
    isOnPinnedClock: true,
    summaryInFirstRequest: true,
    every: [
      [reachable.memory.active, 'active', [reachable.memory.active]],
      [reachable.memory.retired, 'retired', [reachable.memory.retired, reachable.memory.retired]],
      [
        reachable.memory.pinned,
        'active',
        ['The tomatoes get water at seven', reachable.memory.pinned],
      ],
    ],
    sentinels: [],
    memory: [
      [reachable.memory.retired, 'retired'],
      [reachable.memory.active, 'retired'],
      [reachable.memory.pinned, 'active'],
    ].toSorted((left, right) => (String(left) < String(right) ? -1 : 1)),
    beforeRestart: [
      reachable.messages.kept,
      'Noted: tomatoes at seven, every evening.',
      null,
      'Understood, I will not keep that.',
      'Reminder: Put the bins out.\nName: Bins\nIt was set for Wed 16 Dec, 00:04, UTC, and came 12 days 11 h late.',
      'Reminder: Unload the kiln.\nName: Kiln\nIt was set for Wed 16 Dec, 01:00, UTC, and came 12 days 11 h late.',
      'Reminder: Call the plumber about the boiler.\nName: Plumber\nIt was set for Wed 16 Dec, 02:00, UTC, and came 12 days 10 h late.',
      `Report from the task "${reachable.job.name}":\n\nNoted.`,
      'Noted.',
      question,
      'The fern is retired.',
    ],
    afterRestart: [...beforeRestart, 'Thanks.', 'Noted.'],
    requestsAfterRestart: 1,
  });
});

test('it lets the model read imported notes, tasks and reminders through its regular tools', async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const question = 'What is planned in the garden?';

  // The imported reminders and the job wake the model too, so each turn answers from what its request holds.
  const answer: JourneyTurn = (body) => {
    const notes = readModelToolResult(body, 'toolu_notes');

    const listed = /"shortID":"(?<note>\w+)"(?:,"\w+":[^,]+)*?,"title":"Garden plan 2027"/u.exec(
      notes ?? '',
    )?.groups;

    if (body.includes(question) && readModelToolResult(body, 'toolu_search') === null) {
      return buildSearchTurn(['notebook_list'])(body);
    }

    if (body.includes(question) && notes === null) {
      return {
        blocks: [
          { type: 'tool_use', id: 'toolu_notes', name: 'notebook_list', input: {} },
          { type: 'tool_use', id: 'toolu_tasks', name: 'tasks_list', input: {} },
          {
            type: 'tool_use',
            id: 'toolu_reminders',
            name: 'reminders_list',
            input: {},
          },
        ],
        stopReason: 'tool_use',
      };
    }

    if (listed !== undefined && readModelToolResult(body, 'toolu_read') === null) {
      return {
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_read',
            name: 'notebook_read',
            input: { noteID: listed['note'] },
          },
        ],
        stopReason: 'tool_use',
      };
    }

    const isReadAnswered =
      readModelToolResult(body, 'toolu_read') !== null && !body.includes('Here is the plan.');

    const text = isReadAnswered ? 'Here is the plan.' : 'Noted.';

    return { blocks: [{ type: 'text', text }], stopReason: 'end_turn' };
  };

  const model = createJourneyResponder(Array.from({ length: 16 }, () => answer));

  const journey = await ctx.startDirect(imported, model);

  const you = journey.you;

  const readTexts = async () => {
    const read = await you.act('conversation.read', {});

    return read.kind === 'done'
      ? read.value.map((message) => (message.state === 'present' ? message.text : null))
      : [];
  };

  await waitFor(async () => {
    const texts = await readTexts();

    expect(texts.at(-1)).toBe('Noted.');
  });

  await you.act('conversation.post', { text: question });

  const conversation = await waitFor(async () => {
    const texts = await readTexts();

    expect(texts.at(-1)).toBe('Here is the plan.');

    return texts;
  });

  const ownerNotes = await you.act('notebook.list', {});

  const plan =
    ownerNotes.kind === 'done'
      ? ownerNotes.value.notes.find((note) => note.title === reachable.notes.active)
      : undefined;

  invariant(plan !== undefined, 'you see no imported public note');

  const ownerRead = await you.act('notebook.read', { noteID: plan.noteID });

  const ownerBody =
    ownerRead.kind === 'done' && ownerRead.value.kind === 'note' ? ownerRead.value.body : null;

  const resultOf = (toolUseID: string) =>
    model.requests
      .map((body) => readModelToolResult(body, toolUseID))
      .find((result) => result !== null) ?? null;

  const listedNote = z.object({ title: z.string(), isPrivate: z.boolean() });
  const listedTask = z.object({ name: z.string() });
  const listedReminder = z.object({ name: z.string(), state: z.string() });
  const readNote = z.object({ kind: z.literal('note'), body: z.string() });
  const notesJSON: unknown = JSON.parse(resultOf('toolu_notes') ?? 'null');

  // What each task is about stands in a block of its own, after the JSON on the first line.
  const tasksJSON: unknown = JSON.parse(resultOf('toolu_tasks')?.split('\n')[0] ?? 'null');
  const remindersJSON: unknown = JSON.parse(resultOf('toolu_reminders') ?? 'null');

  // the title of each linked note follows the note's own line, in a block for text from outside
  const readJSON: unknown = JSON.parse(resultOf('toolu_read')?.split('\n')[0] ?? 'null');
  const modelNotes = z.object({ notes: z.array(listedNote) }).parse(notesJSON).notes;
  const modelTasks = z.object({ tasks: z.array(listedTask) }).parse(tasksJSON).tasks;

  const modelReminders = z
    .object({ reminders: z.array(listedReminder) })
    .parse(remindersJSON).reminders;

  const modelRead = readNote.safeParse(readJSON);
  const modelBody = modelRead.success ? modelRead.data.body : null;

  const sentinels = reachable.sentinels.filter((sentinel) =>
    model.requests.some((body) => body.includes(sentinel)),
  );

  const unsent = ['Starter', 'Seeds', 'Dentist'].filter((title) =>
    model.requests.some((body) => body.includes(`Name: ${title}`)),
  );

  expect({
    modelNotes: modelNotes.map((note) => [note.title, note.isPrivate]),
    modelTasks: modelTasks.map((task) => task.name).toSorted(),
    modelReminders: modelReminders.map((reminder) => [reminder.name, reminder.state]),
    modelReadLength: modelBody?.length ?? null,
    isReadAsYouRead: modelBody !== null && modelBody === ownerBody,
    sentinels,
    unsent,
    conversation,
  }).toStrictEqual({
    modelNotes: [
      [reachable.notes.private, true],
      [reachable.notes.active, false],
    ],
    modelTasks: [reachable.tasks.held, reachable.tasks.open, reachable.job.name],
    modelReminders: [
      ['Chimney', 'scheduled'],
      ['Plumber', 'delivered'],
      ['Kiln', 'delivered'],
      ['Bins', 'delivered'],
    ],
    modelReadLength: 29,
    isReadAsYouRead: true,
    sentinels: [],
    unsent: [],
    conversation: [
      reachable.messages.kept,
      'Noted: tomatoes at seven, every evening.',
      null,
      'Understood, I will not keep that.',
      'Reminder: Put the bins out.\nName: Bins\nIt was set for Wed 16 Dec, 00:04, UTC, and came 12 days 11 h late.',
      'Reminder: Unload the kiln.\nName: Kiln\nIt was set for Wed 16 Dec, 01:00, UTC, and came 12 days 11 h late.',
      'Reminder: Call the plumber about the boiler.\nName: Plumber\nIt was set for Wed 16 Dec, 02:00, UTC, and came 12 days 10 h late.',
      `Report from the task "${reachable.job.name}":\n\nNoted.`,
      'Noted.',
      question,
      'Here is the plan.',
    ],
  });
});

test('it asks no questions and delivers each overdue reminder once across a restart', async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const model = createJourneyResponder(
    Array.from({ length: 8 }, (): JourneyTurn => () => ({
      blocks: [{ type: 'text', text: 'Noted.' }],
      stopReason: 'end_turn',
    })),
  );

  const startedAtMs = ctx.clock.now();

  const first = await ctx.startDirect(imported, model);

  const beforeRestart = await waitFor(async () => {
    const texts = await ctx.readConversation(first.you);

    expect(texts.at(-1)).toBe('Noted.');

    return texts;
  });

  await first.stop();

  const second = await ctx.startDirect(imported, model);

  const you = second.you;

  await you.act('conversation.post', { text: 'Thanks.' });

  const afterRestart = await waitFor(async () => {
    const texts = await ctx.readConversation(you);

    expect(texts.slice(-2)).toStrictEqual(['Thanks.', 'Noted.']);

    return texts;
  });

  const questions = await you.act('kernel.questions', {});
  const tasks = await you.act('tasks.list', {});
  const reminders = await you.act('reminders.list', {});

  invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);
  invariant(tasks.kind === 'done', `the tasks list ended ${tasks.kind}`);
  invariant(reminders.kind === 'done', `the reminders list ended ${reminders.kind}`);

  const weekly = tasks.value.tasks.find((task) => task.name === reachable.job.name);

  invariant(weekly);

  const history = await you.act('tasks.runs', { taskID: weekly.taskID });

  invariant(history.kind === 'done');

  expect({
    runs: history.value.runs.map((run) => run.startedBy),
    questions: questions.value,
    tasks: tasks.value,
    reminders: reminders.value,
    beforeRestart,
    afterRestart,
  }).toStrictEqual({
    runs: [{ on: 'time.repeats', dueAtMs: Date.UTC(2026, 11, 26, 9), isLate: true }],
    questions: [],
    tasks: {
      tasks: [
        {
          taskID: expect.any(String),
          name: reachable.tasks.held,
          about: 'Read the mail from the nursery.',
          state: 'waiting',
          isOngoing: false,
          isAsking: false,
          isPausedByNixie: false,
          startsOn: 'time.at',
          startsWhen: 'once on Wed 1 Dec 2027 at 09:00 (UTC)',
          triggerID: expect.any(String),
          nextAtMs: Date.UTC(2027, 11, 1, 9),
          tools: ['gmail_read'],
          openActions: 0,
          problem: null,
          report: null,
          run: null,
          startedBy: null,
          createdAtMs: expect.any(Number),
          lastActiveAtMs: expect.any(Number),
          endedAtMs: null,
          waitsFor: [],
          waitedForBy: [],
        },
        {
          taskID: expect.any(String),
          name: reachable.job.name,
          about: 'Check the seed tray and note which seeds sprouted.',
          state: 'waiting',
          isOngoing: false,
          isAsking: false,
          isPausedByNixie: false,
          startsOn: 'time.repeats',
          startsWhen: 'every Saturday at 09:00 from Sat 19 Dec 2026 (Europe/London)',
          triggerID: expect.any(String),
          nextAtMs: Date.UTC(2027, 0, 2, 9),
          tools: ['time_now'],
          openActions: 0,
          problem: null,
          report: 'Noted.',
          run: null,
          startedBy: null,
          createdAtMs: expect.any(Number),
          lastActiveAtMs: expect.any(Number),
          endedAtMs: null,
          waitsFor: [],
          waitedForBy: [],
        },
        {
          taskID: expect.any(String),
          name: reachable.tasks.open,
          about: 'Keep the count of the seed jars.',
          state: 'waiting',
          isOngoing: true,
          isAsking: false,
          isPausedByNixie: false,
          startsOn: null,
          startsWhen: null,
          triggerID: null,
          nextAtMs: null,
          tools: ['time_now'],
          openActions: 0,
          problem: null,
          report: null,
          run: null,
          startedBy: null,
          createdAtMs: expect.any(Number),
          lastActiveAtMs: expect.any(Number),
          endedAtMs: null,
          waitsFor: [],
          waitedForBy: [],
        },
      ],
      otherWork: [],
    },
    reminders: {
      reminders: [
        {
          reminderID: expect.any(String),
          name: 'Chimney',
          note: 'Book the chimney sweep.',
          timing: 'once on Tue 16 Mar 2027 at 00:00 (UTC)',
          state: 'scheduled',
          nextAtMs: Date.UTC(2027, 2, 16),
          cameAtMs: [],
        },
        {
          reminderID: expect.any(String),
          name: 'Plumber',
          note: 'Call the plumber about the boiler.',
          timing: 'once on Wed 16 Dec 2026 at 02:00 (UTC)',
          state: 'delivered',
          nextAtMs: null,
          cameAtMs: [expect.toBeWithin(startedAtMs, startedAtMs + 60_000)],
        },
        {
          reminderID: expect.any(String),
          name: 'Kiln',
          note: 'Unload the kiln.',
          timing: 'once on Wed 16 Dec 2026 at 01:00 (UTC)',
          state: 'delivered',
          nextAtMs: null,
          cameAtMs: [expect.toBeWithin(startedAtMs, startedAtMs + 60_000)],
        },
        {
          reminderID: expect.any(String),
          name: 'Bins',
          note: 'Put the bins out.',
          timing: 'once on Wed 16 Dec 2026 at 00:04 (UTC)',
          state: 'delivered',
          nextAtMs: null,
          cameAtMs: [expect.toBeWithin(startedAtMs, startedAtMs + 60_000)],
        },
      ],
      next: null,
    },
    beforeRestart: [
      reachable.messages.kept,
      'Noted: tomatoes at seven, every evening.',
      null,
      'Understood, I will not keep that.',
      'Reminder: Put the bins out.\nName: Bins\nIt was set for Wed 16 Dec, 00:04, UTC, and came 12 days 11 h late.',
      'Reminder: Unload the kiln.\nName: Kiln\nIt was set for Wed 16 Dec, 01:00, UTC, and came 12 days 11 h late.',
      'Reminder: Call the plumber about the boiler.\nName: Plumber\nIt was set for Wed 16 Dec, 02:00, UTC, and came 12 days 10 h late.',
      `Report from the task "${reachable.job.name}":\n\nNoted.`,
      'Noted.',
    ],
    afterRestart: [...beforeRestart, 'Thanks.', 'Noted.'],
  });
});

test.each([
  { month: 'January', dueAtMs: Date.UTC(2027, 0, 2, 9), nextDue: Date.UTC(2027, 0, 9, 9) },
  { month: 'July', dueAtMs: Date.UTC(2027, 6, 3, 8), nextDue: Date.UTC(2027, 6, 10, 8) },
])(
  'it runs the imported task at 09:00 London time after restart in $month and schedules the next Saturday',
  async (row) => {
    const dueAtMs = row.dueAtMs;

    const ctx = await setupTest();
    const reachable = await ctx.readReachable();
    const imported = await ctx.copyImport('journey');

    const model = createJourneyResponder(
      Array.from({ length: 8 }, (): JourneyTurn => () => ({
        blocks: [{ type: 'text', text: 'Seeds checked.' }],
        stopReason: 'end_turn',
      })),
    );

    ctx.clock.advance(dueAtMs - 86_400_000 - ctx.clock.now());

    const first = await ctx.startDirect(imported, model);

    await first.stop();

    const second = await ctx.startDirect(imported, model);

    const job = await waitFor(async () => {
      const listed = await second.you.act('tasks.list', {});

      invariant(listed.kind === 'done');

      const task = listed.value.tasks.find((item) => item.name === reachable.job.name);

      invariant(task);

      expect(task.nextAtMs).toBe(dueAtMs);

      return task;
    });

    ctx.clock.advance(dueAtMs - ctx.clock.now());

    const runs = await waitFor(async () => {
      const read = await second.you.act('tasks.runs', { taskID: job.taskID });

      invariant(read.kind === 'done');

      expect(read.value.runs).not.toBeEmpty();

      return read.value.runs;
    });

    const after = await second.you.act('tasks.read', { taskID: job.taskID });

    invariant(after.kind === 'done');

    expect({
      runs: runs.map((run) => [run.startedBy, run.outcome, run.report]),
      state: after.value.state,
      nextDue: after.value.nextAtMs,
    }).toStrictEqual({
      runs: [[{ on: 'time.repeats', dueAtMs, isLate: false }, 'done', 'Seeds checked.']],
      state: 'waiting',
      nextDue: row.nextDue,
    });
  },
);

test('it limits Gmail searches to the account of the imported task', async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const question = 'Find the bulb order.';

  const answer: JourneyTurn = (body) => {
    if (body.includes(question) && readModelToolResult(body, 'toolu_search') === null) {
      return buildSearchTurn(['gmail_search'])(body);
    }

    if (body.includes(question) && !body.includes('toolu_market')) {
      return {
        blocks: [
          {
            type: 'tool_use',
            name: 'gmail_search',
            id: 'toolu_market',
            input: { query: 'bulbs', accountID: marketID },
          },
          {
            type: 'tool_use',
            name: 'gmail_search',
            id: 'toolu_allotment',
            input: { query: 'bulbs', accountID: allotmentID },
          },
        ],
        stopReason: 'tool_use',
      };
    }

    return { blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' };
  };

  const model = createJourneyResponder(Array.from({ length: 10 }, () => answer));

  const journey = await ctx.startDirect(imported, model);
  const listed = await journey.you.act('tasks.list', {});
  const accounts = await journey.you.act('google.list-accounts', {});

  invariant(listed.kind === 'done' && accounts.kind === 'done');

  const held = listed.value.tasks.find((task) => task.name === reachable.tasks.held);

  const market = accounts.value.accounts.find(
    (account) => account.address === 'market@bothy.example',
  );

  const allotment = accounts.value.accounts.find(
    (account) => account.address === reachable.tasks.account,
  );

  invariant(held && market && allotment);

  const marketID = market.accountID;
  const allotmentID = allotment.accountID;

  // The import has no saved message IDs. A search checks the account without needing one.
  const changed = await journey.you.act('tasks.change', {
    taskID: held.taskID,
    actions: [...held.tools, 'gmail_search'],
  });

  invariant(changed.kind === 'done');

  const posted = await journey.you.act('tasks.post', { to: held.taskID, text: question });

  invariant(posted.kind === 'done' && held.nextAtMs !== null);

  ctx.clock.advance(held.nextAtMs - ctx.clock.now());

  const request = await waitFor(() => {
    const found = model.requests.find((body) => body.includes('toolu_market'));

    expect(found).toBeString();

    return found;
  });

  invariant(typeof request === 'string');

  expect({
    market: readModelToolResult(request, 'toolu_market'),
    allotment: readModelToolResult(request, 'toolu_allotment'),
  }).toStrictEqual({
    market: expect.stringContaining('No Google account is connected that this work may use.'),
    allotment: expect.stringContaining('Google ended the sign-in of this account.'),
  });
});

test('it keeps one imported task limited to its account and wakes another when you send it a message', async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const question = 'How many seed jars are left?';

  const model = createJourneyResponder(
    Array.from({ length: 8 }, (): JourneyTurn => (body) => ({
      blocks: [{ type: 'text', text: body.includes(question) ? 'Nine jars.' : 'Noted.' }],
      stopReason: 'end_turn',
    })),
  );

  const journey = await ctx.startDirect(imported, model);

  const you = journey.you;

  const readTask = async (name: string) => {
    const listed = await you.act('tasks.list', {});

    invariant(listed.kind === 'done', `the tasks list: ${listed.kind}`);

    const task = listed.value.tasks.find((one) => one.name === name);

    invariant(task !== undefined, `you see no task ${name}`);

    const read = await you.act('tasks.read', { taskID: task.taskID });

    invariant(read.kind === 'done', `${name} reads: ${read.kind}`);

    return read.value;
  };

  const held = await readTask(reachable.tasks.held);
  const resting = await readTask(reachable.tasks.open);

  await you.act('tasks.post', { to: resting.taskID, text: question });

  const request = await waitFor(() => {
    const found = model.requests.find((body) => body.includes(question));

    expect(found).toBeString();

    return found;
  });

  await waitFor(async () => {
    const task = await readTask(reachable.tasks.open);

    expect([task.state, task.report]).toStrictEqual(['waiting', 'Nine jars.']);
  });

  expect({
    held: { state: held.state, accounts: held.accounts },
    resting: { state: resting.state, isOngoing: resting.isOngoing, report: resting.report },
    hasBrief: request?.includes('Keep the count of the seed jars.') ?? false,
  }).toStrictEqual({
    held: { state: 'waiting', accounts: [reachable.tasks.account] },
    resting: { state: 'waiting', isOngoing: true, report: null },
    hasBrief: true,
  });
});

test('it recalls your message and an imported note as sources for the same memory', async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const question = 'Remember that the garden plan is mine.';

  // Imported reminders and the job wake the model too, so each turn answers from what its request holds.
  const answer: JourneyTurn = (body) => {
    // The id of the owner-message frame that holds your question, which comes last before its text.
    const beforeQuestion = body.slice(0, Math.max(body.indexOf(question), 0));

    const asked = [...beforeQuestion.matchAll(/owner-message id=\\"(?<message>\w+)\\"/gu)].at(
      -1,
    )?.groups;

    const listed =
      /\\"shortID\\":\\"(?<note>\w+)\\"(?:,\\"\w+\\":[^,]+)*?,\\"title\\":\\"Garden plan 2027\\"/u.exec(
        body,
      )?.groups;

    if (asked !== undefined && readModelToolResult(body, 'toolu_search') === null) {
      return buildSearchTurn(['notebook_list'])(body);
    }

    if (asked !== undefined && !body.includes('toolu_notes')) {
      return {
        blocks: [{ type: 'tool_use', id: 'toolu_notes', name: 'notebook_list', input: {} }],
        stopReason: 'tool_use',
      };
    }

    if (asked !== undefined && listed !== undefined && !body.includes('toolu_remember')) {
      return {
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_remember',
            name: 'memory_remember',
            input: {
              text: 'You wrote the garden plan for 2027.',
              gist: 'who wrote the garden plan',
              topic: 'Garden',
              subject: 'owner',
              sourceIDs: [asked['message'], listed['note']],
            },
          },
        ],
        stopReason: 'tool_use',
      };
    }

    const isRemembered = body.includes('toolu_remember') && !body.includes('I will remember that.');
    const text = isRemembered ? 'I will remember that.' : 'Noted.';

    return { blocks: [{ type: 'text', text }], stopReason: 'end_turn' };
  };

  const model = createJourneyResponder(Array.from({ length: 12 }, () => answer));

  const journey = await ctx.startDirect(imported, model);

  const you = journey.you;

  await you.act('conversation.post', { text: question });

  const messages = await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const shown = read.kind === 'done' ? read.value : [];

    expect(shown.map((message) => (message.state === 'present' ? message.text : null))).toContain(
      'I will remember that.',
    );

    return shown;
  });

  const notes = await you.act('notebook.list', {});
  const recalled = await you.act('memory.recall', { query: 'garden plan 2027' });

  const posted = messages.find(
    (message) => message.state === 'present' && message.text === question,
  );

  const plan =
    notes.kind === 'done'
      ? notes.value.notes.find((note) => note.title === 'Garden plan 2027')
      : undefined;

  invariant(
    posted !== undefined && plan !== undefined,
    'your message or the imported note is missing',
  );

  const cited = readRecalled(recalled)
    .items.filter((item) => item.text === 'You wrote the garden plan for 2027.')
    .map((item) => [item.text, item.sources]);

  const sentinels = reachable.sentinels.filter((sentinel) =>
    model.requests.some((body) => body.includes(sentinel)),
  );

  expect({ cited, sentinels }).toStrictEqual({
    cited: [
      [
        'You wrote the garden plan for 2027.',
        [
          {
            source: { type: 'threads.message', id: posted.messageID },
            isForgotten: false,
            words: expect.any(String),
          },
          { source: { type: 'notebook.note', id: plan.noteID }, isForgotten: false, words: null },
        ],
      ],
    ],
    sentinels: [],
  });
});
