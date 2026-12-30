import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedHistory, seedStaleProjections } from '@heynixie/events/test-utils';
import { field } from '@heynixie/kernel';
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

async function setupTest(startAtMs = Date.UTC(2026, 11, 28, 12)) {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-imported-journey-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const clock = buildJourneyClock(startAtMs);

  return {
    clock,
    folder,
    copyImport: (variant: JourneyVariant) => copyImportedJourneyStore(folder, variant),
    readReachable: readJourneyReachable,
    readOrigin: readJourneyStoreOrigin,
    readConversation: async (you: NixieHost['you']) => {
      const read = await you.act('conversation.read', {});

      return read.kind === 'done'
        ? read.value.map((message) =>
            message.state === 'present' ? message.text : { state: message.state },
          )
        : [];
    },
    readSchedules: async (you: NixieHost['you']) => {
      const listed = await you.act('conversation.list-schedules', {});

      invariant(listed.kind === 'done', JSON.stringify(listed));

      return listed.value.items;
    },
    readThread: async (you: NixieHost['you'], threadID: string) => {
      const read = await you.act('conversation.read-thread', {
        threadID: field.id('conversation.thread').parse(threadID),
      });

      invariant(read.kind === 'done', JSON.stringify(read));

      return read.value.messages;
    },
    readThreads: async (you: NixieHost['you'], subject: string) => {
      const found = await you.act('conversation.find', { query: subject });

      invariant(found.kind === 'done', JSON.stringify(found));

      return found.value.items;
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

      const assistant = started.nixie.host.capability(started.nixie.actors.assistant, [
        'memory.edit',
      ]);

      return { you: started.nixie.you, assistant, stop };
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

test('it shows imported memory, both groups of notes and conversation before the model runs and hides erased content', async () => {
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
      .items.map((item) => [item.text, item.state])
      .toSorted((left, right) => (String(left) < String(right) ? -1 : 1)),
    notes:
      notes.kind === 'done'
        ? notes.value.notes
            .toSorted((left, right) => (left.title < right.title ? -1 : 1))
            .map((note) => [note.title, note.isPrivate])
        : notes.kind,
    hasKeptMessage: reads.includes(reachable.messages.kept),
    sentinels: reachable.sentinels.filter((sentinel) => reads.includes(sentinel)),
  }).toStrictEqual({
    activatedImport: true,
    memory: [
      [reachable.memory.retired, 'retired'],
      [reachable.memory.active, 'active'],
      [reachable.memory.tomatoes, 'active'],
    ].toSorted((left, right) => (String(left) < String(right) ? -1 : 1)),
    notes: [
      [reachable.notes.active, false],
      ['Old bike lock', true],
      [reachable.notes.private, true],
    ],
    hasKeptMessage: true,
    sentinels: [],
  });
});

test('it opens a memory with a flag in its history as an ordinary active memory, listed in the memory index, with no notice to undo', async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const model = createJourneyResponder(
    Array.from({ length: 12 }, (): JourneyTurn => () => ({
      blocks: [{ type: 'text', text: 'Noted.' }],
      stopReason: 'end_turn',
    })),
  );

  const upgraded = await ctx.startDirect(imported, model);

  await upgraded.stop();

  const key = openRootKeyRing(imported.rootKeyPath);

  invariant(key.kind === 'opened', 'the root key opened');

  const store = await openInlineStore(imported.dataPath, { log: throwHookFailure });

  try {
    await store.withWriteTransaction(async (tx) => {
      const flagged = await EVENTS_OWNER.toTables(tx)
        .selectFrom('events_log')
        .select(['subject_id', 'actor_id', 'at_ms', 'clear'])
        .where('kind', '=', 'memory.item-flagged')
        .executeTakeFirstOrThrow();

      // Only a change that the assistant made on this install gives a notice, so the flag happens
      // again as one.
      await seedHistory(tx, { keyRing: key.keyRing, ids: systemIDs }, [
        {
          eventID: systemIDs.uuid(),
          atMs: flagged.at_ms,
          actorID: flagged.actor_id,
          kind: 'memory.item-flagged',
          subject: { type: 'memory.item', id: flagged.subject_id },
          clear: {
            ...z.record(z.string(), z.json()).parse(JSON.parse(flagged.clear)),
            memory: { byOwner: false },
          },
          content: { kind: 'present', payload: {} },
          isNative: true,
        },
      ]);
    });

    await seedStaleProjections(store);
  } finally {
    await store.close();
  }

  const first = await ctx.startDirect(imported, model);
  const active = await first.you.act('memory.list', { state: 'active' });
  const notices = await first.you.act('memory.notices', {});

  invariant(active.kind === 'done' && notices.kind === 'done', 'memory read');

  const listed = active.value.items.flatMap((entry) =>
    entry.kind === 'item' && entry.item.text === reachable.memory.tomatoes ? [entry.item] : [],
  );

  const [item] = listed;

  invariant(item !== undefined, 'the imported item is active');

  await first.you.act('conversation.post', { text: 'Good morning.' });

  const index = await waitFor(() => {
    const found = model.requests
      .map((body) => /type=\\"memory-index\\".*?<\/system-message/su.exec(body)?.[0])
      .find((block) => block !== undefined);

    invariant(found !== undefined, 'no request carries the memory index yet');

    return found;
  });

  expect({
    index: index.includes(`[${item.shortID}] ${item.gist}`),
    changes: notices.value.notices.map((notice) => notice.change),
  }).toStrictEqual({ index: true, changes: [] });
});

test('it restores imported memory sources on undo without copying old clear citations', async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const model = createJourneyResponder(
    Array.from({ length: 8 }, (): JourneyTurn => () => ({
      blocks: [{ type: 'text', text: 'Noted.' }],
      stopReason: 'end_turn',
    })),
  );

  const first = await ctx.startDirect(imported, model);
  const recalled = await first.you.act('memory.recall', { includeRetired: true });

  const cited = readRecalled(recalled).items.find(
    (item) => item.text === reachable.memory.tomatoes,
  );

  invariant(cited !== undefined && cited.sources.length > 0, 'the imported item cites a message');

  const edited = await first.assistant.act('memory.edit', {
    itemID: cited.itemID,
    version: cited.version,
    text: 'Water the tomatoes at noon.',
  });

  invariant(edited.kind === 'done', `the edit ended ${edited.kind}`);

  const listed = await first.you.act('memory.notices', {});

  invariant(listed.kind === 'done', 'the notices loaded');

  const notice = listed.value.notices.find(
    (entry) => entry.change === 'edited' && entry.itemID === cited.itemID,
  );

  invariant(notice !== undefined, 'the assistant edit gave a notice');

  const undone = await first.you.act('memory.undo', { notice: notice.noticeID });

  await first.stop();

  const store = await openInlineStore(imported.dataPath, { log: throwHookFailure });

  try {
    const references = await store.withReadTransaction((tx) =>
      EVENTS_OWNER.toTables(tx)
        .selectFrom('events_log')
        .leftJoin('events_references', 'events_references.event_id', 'events_log.event_id')
        .select('role')
        .where('subject_id', '=', cited.itemID)
        .where('kind', 'in', ['memory.item-written', 'memory.item-edited'])
        .orderBy('seq')
        .execute(),
    );

    expect(references.map((row) => row.role)).toStrictEqual(['cites', 'cites', null, null]);

    await seedStaleProjections(store);
  } finally {
    await store.close();
  }

  const second = await ctx.startDirect(imported, model);
  const restored = await second.you.act('memory.recall', { itemIDs: [cited.itemID] });

  expect(undone.kind).toBe('done');

  expect(readRecalled(restored).items).toMatchObject([
    { text: cited.text, sources: cited.sources, version: cited.version + 2 },
  ]);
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

  const bodies = rules.value.map((rule) => rule.body);

  // Sign-in's starter rule was saved by its actor ID, and still decides for sign-in.
  const tested = await second.client(laptop.token).act('rules.test', {
    draft: { body: { name: 'nothing', ruling: 'deny', effects: ['nothing.matches'] } },
    action: {
      operation: 'devices.enrol',
      askedBy: 'sign-in',
      input: {},
      impact: { changesData: true, undoable: false, widensAccess: false, destinations: [] },
    },
  });

  invariant(tested.kind === 'done', JSON.stringify(tested));

  expect(tested.value.current.kind).toBe('allow');

  expect(bodies).toIncludeSameMembers([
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
      system: ['host'],
      note: "Marking a place known, or unmarking it, never asks when you type it on nixie's own machine.",
    },
    {
      name: 'allow-sign-in',
      ruling: 'allow',
      effects: ['devices.enrol'],
      system: ['sign-in'],
      note: 'Signing a device in never waits for a question nobody can answer yet.',
    },
    {
      name: 'allow-wall-screens',
      ruling: 'allow',
      effects: ['screens.view', 'screens.tap', 'screens.switch', 'devices.sign-out'],
      system: ['screen'],
      note: 'A wall screen never waits for a question that nobody is there to answer.',
    },
    {
      name: 'allow-host-codes',
      ruling: 'allow',
      effects: ['devices.issue-operator-code'],
      system: ['host'],
      note: 'A host command issues a code when nobody is signed in to answer, such as for the first device or after every device is lost.',
    },
    {
      name: 'allow-host-passkey-removal',
      ruling: 'allow',
      effects: ['devices.revoke-passkey'],
      system: ['host'],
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
      system: ['host'],
      note: "Reading the rules, answering a card and ending a mandate never ask on nixie's own machine, because you typed the command.",
    },
    {
      name: 'allow-host-memory',
      ruling: 'allow',
      effects: ['memory.forget'],
      system: ['host'],
      note: "Forgetting a fact never asks on nixie's own machine, because you typed the command.",
    },
    {
      name: 'allow-host-tasks',
      ruling: 'allow',
      system: ['host'],
      effects: ['agent.interrupt', 'tasks.stop'],
      note: "Interrupting or stopping a task from a command on nixie's own machine never asks, because it may run when no browser can sign in.",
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
      name: 'allow-log-export',
      ruling: 'allow',
      effects: ['log.export'],
      system: ['host'],
      note: "Exporting the whole log never asks, because only a command typed on nixie's own machine can ask for it.",
    },
    {
      name: 'allow-notifications',
      ruling: 'allow',
      effects: ['notifications.push'],
      note: 'Telling your own browsers that something waits never asks.',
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

test('it rebuilds imported history and lets the model recall and retire memory without repeating messages after restart', async () => {
  // The reminders have come due, and the imported schedule has yet to open a separate thread.
  const ctx = await setupTest(Date.UTC(2026, 11, 16, 12));
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');
  const store = await openInlineStore(imported.dataPath, { log: throwHookFailure });

  try {
    await seedStaleProjections(store, { owner: 'agent', name: 'records' });
    await seedStaleProjections(store, { owner: 'memory', name: 'facts' });
    await seedStaleProjections(store, { owner: 'memory', name: 'item-versions' });
    await seedStaleProjections(store, { owner: 'threads', name: 'threads' });
  } finally {
    await store.close();
  }

  const reminder = 'Call the plumber about the boiler.';
  const followUp = 'Thanks.';

  const answer: JourneyTurn = (body) => {
    if (!body.includes(reminder) || body.includes(followUp)) {
      return { blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' };
    }

    const found = readModelToolResult(body, 'toolu_recall');

    const recalled = /"shortID":"(?<item>\w+)","version":(?<version>\d+)/u.exec(
      found ?? '',
    )?.groups;

    if (found === null) {
      return {
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_search',
            name: 'tool_search',
            input: { query: 'memory_retire', limit: 1 },
          },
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

    return { blocks: [{ type: 'text', text: 'The fern is retired.' }], stopReason: 'end_turn' };
  };

  const model = createJourneyResponder(Array.from({ length: 12 }, () => answer));

  const first = await ctx.startDirect(imported, model);

  await waitFor(() => {
    const hasRetirement = model.requests.some(
      (body) => readModelToolResult(body, 'toolu_retire') !== null,
    );

    expect(hasRetirement).toBe(true);
  });

  const beforeRestart = await waitFor(async () => {
    const texts = await ctx.readConversation(first.you);

    expect(texts.at(-1)).toBe('The fern is retired.');

    return texts;
  });

  const requestsBeforeRestart = model.requests.length;

  await first.stop();

  const second = await ctx.startDirect(imported, model);
  const thanked = await second.you.act('conversation.post', { text: followUp });

  invariant(thanked.kind === 'done', JSON.stringify(thanked));

  await waitFor(() => {
    expect(model.requests.length).toBeGreaterThan(requestsBeforeRestart);
  });

  const afterRestart = await waitFor(async () => {
    const texts = await ctx.readConversation(second.you);

    expect(texts.slice(-2)).toStrictEqual([followUp, 'Noted.']);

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

  const tomatoes = readRecalled(recalled).items.find(
    (item) => item.text === reachable.memory.tomatoes,
  );

  const firstConversation = model.requests.find((body) => body.includes(reminder));

  invariant(typeof firstConversation === 'string');

  expect({
    repeatsKeptMessage: firstConversation.includes(reachable.messages.kept),
    indexInFirstRequest: firstConversation.includes(`] ${tomatoes?.gist}`),
    isOnPinnedClock: /Wed 16 Dec, 12:\d\d, UTC/u.test(firstConversation),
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
    indexInFirstRequest: true,
    isOnPinnedClock: true,
    summaryInFirstRequest: true,
    every: [
      [reachable.memory.active, 'active', [reachable.memory.active]],
      [reachable.memory.retired, 'retired', [reachable.memory.retired, reachable.memory.retired]],
      [
        reachable.memory.tomatoes,
        'active',
        ['The tomatoes get water at seven', reachable.memory.tomatoes],
      ],
    ],
    sentinels: [],
    memory: [
      [reachable.memory.retired, 'retired'],
      [reachable.memory.active, 'retired'],
      [reachable.memory.tomatoes, 'active'],
    ].toSorted((left, right) => (String(left) < String(right) ? -1 : 1)),
    beforeRestart: [
      reachable.messages.kept,
      'Noted: tomatoes at seven, every evening.',
      { state: 'forgotten' },
      'Understood, I will not keep that.',
      'Reminder: Put the bins out.\nName: Bins\nIt was set for Wed 16 Dec, 00:04, UTC, and came 11 h 56 min late.',
      'Reminder: Unload the kiln.\nName: Kiln\nIt was set for Wed 16 Dec, 01:00, UTC, and came 11 h late.',
      'Reminder: Call the plumber about the boiler.\nName: Plumber\nIt was set for Wed 16 Dec, 02:00, UTC, and came 10 h late.',
      'The fern is retired.',
    ],
    afterRestart: [...beforeRestart, followUp, 'Noted.'],
    requestsAfterRestart: 1,
  });
});

test('it lets the model read imported notes, threads and reminders through its regular tools', async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const question = 'What is planned in the garden?';

  // An overdue opening or reminder can reach the model first, depending on which commits first.
  const answer: JourneyTurn = (body) => {
    const notes = readModelToolResult(body, 'toolu_notes');

    const listed = /"shortID":"(?<note>\w+)"(?:,"\w+":[^,]+)*?,"title":"Garden plan 2027"/u.exec(
      notes ?? '',
    )?.groups;

    if (body.includes(question) && readModelToolResult(body, 'toolu_search') === null) {
      return buildSearchTurn(['notebook_list', 'notebook_read', 'reminders_list'])(body);
    }

    if (body.includes(question) && readModelToolResult(body, 'toolu_thread_search') === null) {
      return {
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_thread_search',
            name: 'tool_search',
            input: { query: 'threads_list', limit: 1 },
          },
        ],
        stopReason: 'tool_use',
      };
    }

    if (body.includes(question) && notes === null) {
      return {
        blocks: [
          { type: 'tool_use', id: 'toolu_notes', name: 'notebook_list', input: {} },
          { type: 'tool_use', id: 'toolu_threads', name: 'threads_list', input: {} },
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

  await waitFor(async () => {
    const texts = await ctx.readConversation(you);

    expect(texts.at(-1)).toBe('Noted.');
  });

  await you.act('conversation.post', { text: question });

  const conversation = await waitFor(async () => {
    const texts = await ctx.readConversation(you);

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
  const listedThread = z.object({ subject: z.string() });
  const listedReminder = z.object({ name: z.string(), state: z.string() });
  const readNote = z.object({ kind: z.literal('note'), body: z.string() });
  const notesJSON: unknown = JSON.parse(resultOf('toolu_notes') ?? 'null');
  const threadsJSON: unknown = JSON.parse(resultOf('toolu_threads') ?? 'null');
  const remindersJSON: unknown = JSON.parse(resultOf('toolu_reminders') ?? 'null');

  // the title of each linked note follows the note's own line, in a block for text from outside
  const readJSON: unknown = JSON.parse(resultOf('toolu_read')?.split('\n')[0] ?? 'null');
  const modelNotes = z.object({ notes: z.array(listedNote) }).parse(notesJSON).notes;
  const modelThreads = z.object({ items: z.array(listedThread) }).parse(threadsJSON).items;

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
    modelThreads: modelThreads.map((thread) => thread.subject),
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
    modelThreads: expect.arrayContaining([
      reachable.tasks.held,
      reachable.tasks.open,
      reachable.job.name,
    ]),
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
      { state: 'forgotten' },
      'Understood, I will not keep that.',
      'Reminder: Put the bins out.\nName: Bins\nIt was set for Wed 16 Dec, 00:04, UTC, and came 12 days 11 h late.',
      'Reminder: Unload the kiln.\nName: Kiln\nIt was set for Wed 16 Dec, 01:00, UTC, and came 12 days 11 h late.',
      'Reminder: Call the plumber about the boiler.\nName: Plumber\nIt was set for Wed 16 Dec, 02:00, UTC, and came 12 days 10 h late.',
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
  const reminders = await you.act('reminders.list', {});

  invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);
  invariant(reminders.kind === 'done', `the reminders list ended ${reminders.kind}`);

  expect({
    questions: questions.value,
    reminders: reminders.value.reminders.map((reminder) => ({
      name: reminder.name,
      state: reminder.state,
      nextAtMs: reminder.nextAtMs,
      cameAtMs: reminder.cameAtMs,
      threadID: reminder.threadID,
    })),
    beforeRestart,
    afterRestart,
  }).toStrictEqual({
    questions: [],
    reminders: [
      {
        name: 'Chimney',
        state: 'scheduled',
        nextAtMs: Date.UTC(2027, 2, 16),
        cameAtMs: [],
        threadID: 'conversation',
      },
      ...['Plumber', 'Kiln', 'Bins'].map((name) => ({
        name,
        state: 'delivered' as const,
        nextAtMs: null,
        cameAtMs: [expect.toBeWithin(startedAtMs, startedAtMs + 60_000)],
        threadID: 'conversation',
      })),
    ],
    beforeRestart: [
      reachable.messages.kept,
      'Noted: tomatoes at seven, every evening.',
      { state: 'forgotten' },
      'Understood, I will not keep that.',
      'Reminder: Put the bins out.\nName: Bins\nIt was set for Wed 16 Dec, 00:04, UTC, and came 12 days 11 h late.',
      'Reminder: Unload the kiln.\nName: Kiln\nIt was set for Wed 16 Dec, 01:00, UTC, and came 12 days 11 h late.',
      'Reminder: Call the plumber about the boiler.\nName: Plumber\nIt was set for Wed 16 Dec, 02:00, UTC, and came 12 days 10 h late.',
      'Noted.',
    ],
    afterRestart: [...beforeRestart, 'Thanks.', 'Noted.'],
  });
});

test.each([
  { month: 'January', dueAtMs: Date.UTC(2027, 0, 2, 9), nextDue: Date.UTC(2027, 0, 9, 9) },
  { month: 'July', dueAtMs: Date.UTC(2027, 6, 3, 8), nextDue: Date.UTC(2027, 6, 10, 8) },
])(
  'it opens a thread at 09:00 London time from an imported schedule after restart in $month',
  async (row) => {
    const ctx = await setupTest();
    const imported = await ctx.copyImport('journey');

    const model = createJourneyResponder(
      Array.from({ length: 16 }, (): JourneyTurn => () => ({
        blocks: [{ type: 'text', text: 'Seeds checked.' }],
        stopReason: 'end_turn',
      })),
    );

    ctx.clock.advance(row.dueAtMs - 86_400_000 - ctx.clock.now());

    const first = await ctx.startDirect(imported, model);

    await first.stop();

    const second = await ctx.startDirect(imported, model);
    const records = await ctx.readSchedules(second.you);

    const schedule = records.find((item) => item.nextAtMs === row.dueAtMs);

    invariant(schedule, JSON.stringify(records));

    const subject = schedule.message.split('\n')[0]?.trim();

    invariant(
      subject !== undefined && subject !== '',
      'the imported schedule has an opening message',
    );

    const before = await ctx.readThreads(second.you, subject);

    ctx.clock.advance(row.dueAtMs - ctx.clock.now());

    const thread = await waitFor(async () => {
      const threads = await ctx.readThreads(second.you, subject);

      const opened = threads.filter((item) =>
        before.every((older) => older.threadID !== item.threadID),
      );

      expect(opened).toHaveLength(1);

      return opened[0];
    });

    invariant(thread, 'the due schedule opened a thread');

    const messages = await waitFor(async () => {
      const history = await ctx.readThread(second.you, thread.threadID);

      expect(history.map((message) => message.text)).toContain('Seeds checked.');

      return history;
    });

    const afterwards = await ctx.readSchedules(second.you);

    expect({
      messages: messages.map((message) => [message.text, message.scheduleID, message.author]),
      schedule: afterwards.find((item) => item.scheduleID === schedule.scheduleID),
    }).toStrictEqual({
      messages: [
        [schedule.message, schedule.scheduleID, schedule.author],
        ['Seeds checked.', null, { kind: 'agent', agentID: schedule.agentID }],
      ],
      schedule: { ...schedule, nextAtMs: row.nextDue },
    });
  },
);

test('it uses the normal Gmail account access of the agent in an imported thread', async () => {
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
  const [held] = await ctx.readThreads(journey.you, reachable.tasks.held);
  const accounts = await journey.you.act('google.list-accounts', {});

  invariant(accounts.kind === 'done');

  const market = accounts.value.accounts.find(
    (account) => account.address === 'market@bothy.example',
  );

  const allotment = accounts.value.accounts.find(
    (account) => account.address === reachable.tasks.account,
  );

  invariant(held && market && allotment);

  const marketID = market.accountID;
  const allotmentID = allotment.accountID;

  const posted = await journey.you.act('conversation.send', {
    threadID: field.id('conversation.thread').parse(held.threadID),
    membershipVersion: held.membershipVersion,
    message: question,
  });

  invariant(posted.kind === 'done', JSON.stringify(posted));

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
    market: expect.stringContaining('Google ended the sign-in of this account.'),
    allotment: expect.stringContaining('Google ended the sign-in of this account.'),
  });
});

test('it answers in the imported thread you write to and leaves the other thread alone', async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const question = 'How many seed jars are left?';
  const answer = 'Nine jars.';

  const model = createJourneyResponder(
    Array.from({ length: 16 }, (): JourneyTurn => (body) => ({
      blocks: [{ type: 'text', text: body.includes(question) ? answer : 'Noted.' }],
      stopReason: 'end_turn',
    })),
  );

  const journey = await ctx.startDirect(imported, model);

  const you = journey.you;

  const [receiving] = await ctx.readThreads(you, reachable.tasks.open);
  const [other] = await ctx.readThreads(you, reachable.tasks.held);

  invariant(receiving && other, 'you can find both imported threads');

  const untouched = await ctx.readThread(you, other.threadID);
  const before = await ctx.readThread(you, receiving.threadID);

  const posted = await you.act('conversation.send', {
    threadID: field.id('conversation.thread').parse(receiving.threadID),
    membershipVersion: receiving.membershipVersion,
    message: question,
  });

  invariant(posted.kind === 'done', JSON.stringify(posted));

  const after = await waitFor(async () => {
    const messages = await ctx.readThread(you, receiving.threadID);

    expect(messages.at(-1)?.text).toBe(answer);

    return messages;
  });

  expect({
    receiving: after.map((message) => message.text),
    other: await ctx.readThread(you, other.threadID),
  }).toStrictEqual({
    receiving: [...before.map((message) => message.text), question, answer],
    other: untouched,
  });
});

test('it recalls your message and an imported note as sources for the same memory', async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const question = 'Remember that the garden plan is mine.';

  // An overdue opening or reminder can reach the model first, depending on which commits first.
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
