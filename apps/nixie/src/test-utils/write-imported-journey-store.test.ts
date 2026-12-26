import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readRecalled } from '@heynixie/memory/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { systemIDs } from '../start/system-ids.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { buildJourneyClock } from './build-journey-clock.ts';
import { buildSearchTurn } from './build-search-turn.ts';
import { copyImportedJourneyStore } from './copy-imported-journey-store.ts';
import { readJourneyStoreOrigin } from './read-journey-store-origin.ts';
import { readModelRequestTexts } from './read-model-request-texts.ts';
import { readModelToolResult } from './read-model-tool-result.ts';
import { readV1JourneyReachable } from './read-v1-journey-reachable.ts';
import { startMemoryJourney } from './start-memory-journey.ts';
import type { MemoryJourney } from './start-memory-journey.ts';
import { startServedJourney } from './start-served-journey.ts';
import type { ServedJourney, ServedJourneyOptions } from './start-served-journey.ts';
import { writeImportedJourneyStore } from './write-imported-journey-store.ts';
import type { InstalledStore } from './write-installed-store.ts';
import { writeJourneyModel } from './write-journey-model.ts';
import type { JourneyModel, JourneyTurn } from './write-journey-model.ts';
import { writeV1JourneySource } from './write-v1-journey-source.ts';
import type { V1JourneyVariant } from './write-v1-journey-source.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-imported-journey-'));

  const running: ServedJourney[] = [];
  const clock = buildJourneyClock(Date.UTC(2026, 11, 16, 12));

  // Bun runs these hooks first in, first out: every nixie stops before its folder goes.
  onTestFinished(async () => {
    await Promise.all(running.map((served) => served.stop()));

    await rm(folder, { recursive: true, force: true });
  });

  return {
    // the store and the report of one import, which runs once for every test of this file
    copyImport: (variant: V1JourneyVariant) => copyImportedJourneyStore(folder, variant),

    // the v1 source without the definitions folder v1 ran, which the import must refuse
    importWithoutDefinitions: async (variant: V1JourneyVariant) => {
      const source = await writeV1JourneySource(folder, variant);
      const target = await mkdtemp(join(folder, 'target-'));

      return writeImportedJourneyStore(target, { ...source, definitionsDir: null });
    },
    readReachable: readV1JourneyReachable,
    readOrigin: readJourneyStoreOrigin,
    readOwnerID: (report: unknown) => {
      const actor = z.object({ role: z.string(), id: z.string() });
      const manifest = z.object({ actors: z.array(actor) });
      const parsed = z.object({ manifest }).parse(report);
      const owner = parsed.manifest.actors.find((candidate) => candidate.role === 'owner');

      invariant(owner !== undefined, 'the import report names no owner');

      return owner.id;
    },
    startHost: async (store: InstalledStore) => {
      const started = await startInlineNixie(
        { ...store, homeZone: 'UTC' },
        {
          clock,
          ids: systemIDs,
          log: throwHookFailure,
        },
      );

      if (started.kind === 'started') {
        onTestFinished(() => started.nixie.stop({ graceMs: 0 }));
      }

      return started;
    },
    writeModel: (turns: readonly JourneyTurn[]) => writeJourneyModel(folder, turns),
    readTexts: readModelRequestTexts,
    readConversation: async (you: MemoryJourney['you']) => {
      const read = await you.act('conversation.read', {});

      return read.kind === 'done'
        ? read.value.map((message) => (message.state === 'present' ? message.text : null))
        : [];
    },
    startInMemory: (store: InstalledStore, model: JourneyModel) =>
      startMemoryJourney(store, { clock, model }),
    start: async (store: InstalledStore, port: number, options: ServedJourneyOptions = {}) => {
      const served = await startServedJourney(store, port, { clock, ...options });

      running.push(served);

      return served;
    },
  };
}

test('it imports the v1 journey source with its conversation, memory, notes and reminders', async () => {
  const ctx = await setupTest();
  const imported = await ctx.copyImport('journey');

  expect(imported.report).toMatchObject({
    kind: 'imported',
    manifest: {
      counts: {
        'conversation.messages': 4,
        'conversation.forgotten': 1,
        'memory.items': 3,
        'memory.forgotten': 1,
        'memory.versions': 6,
        'notebook.notes': 3,
        'notebook.private': 2,
        'notebook.forgotten': 1,
        pending: 4,
        overdue: 1,
        'tasks.planned': 3,
      },
    },
  });
});

test('it refuses the v1 journey source without the definitions folder v1 ran, and leaves no store a start opens, so a journey never falls back to a fresh store', async () => {
  const ctx = await setupTest();
  const imported = await ctx.importWithoutDefinitions('journey');
  const started = await ctx.startHost(imported.store);

  expect({ imported, started }).toMatchObject({
    imported: { kind: 'refused', report: { kind: 'refused', code: 'definitions-folder-missing' } },
    started: { kind: 'refused', reason: 'not-installed' },
  });
});

test("it shows you v1's memory, public notes and conversation on the imported store before the model runs, and nothing v1 erased", async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');
  const origin = await ctx.readOrigin(imported.store.dataPath);
  const served = await ctx.start(imported.store, 0);
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const recalled = await you.act('memory.recall', { includeRetired: true });

  invariant(recalled.kind === 'done', `the recall ended ${recalled.kind}`);

  const notes = await you.act('notebook.list', { include: 'all' });
  const conversation = await you.act('conversation.read', {});

  const reads = JSON.stringify([recalled, notes, conversation]);

  expect({
    origin: origin.kind,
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
    origin: 'imported',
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

test('it starts an imported v1 install as imported, and signs you in as the owner v1 had across a restart', async () => {
  const ctx = await setupTest();
  const imported = await ctx.copyImport('empty');
  const origin = await ctx.readOrigin(imported.store.dataPath);
  const first = await ctx.start(imported.store, 0);
  const laptop = await first.enrol('Laptop');
  const before = await first.client(laptop.token).session.current({});

  await first.stop();

  const second = await ctx.start(imported.store, first.port);
  const after = await second.client(laptop.token).session.current({});
  const rules = await second.client(laptop.token).act('rules.list', {});

  const names = rules.kind === 'done' ? rules.value.map((rule) => rule.body?.name) : [];

  expect({ origin: origin.kind, before, after }).toStrictEqual({
    origin: 'imported',
    before: {
      sessionID: laptop.sessionID,
      sessionKind: 'app',
      deviceName: 'Laptop',
      actor: { id: ctx.readOwnerID(imported.report), label: 'you' },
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
      actor: { id: ctx.readOwnerID(imported.report), label: 'you' },
      lock: {
        isLocked: false,
        lockNumber: 0,
        afterMinutes: null,
        locksAtMs: null,
        nowMs: expect.any(Number),
      },
    },
  });

  expect(names.toSorted((left, right) => (String(left) < String(right) ? -1 : 1))).toStrictEqual([
    'allow-host-approvals',
    'allow-host-codes',
    'allow-host-memory',
    'allow-host-passkey-removal',
    'allow-host-places',
    'allow-host-tasks',
    'allow-log-export',
    'allow-notifications',
    'allow-reads',
    'allow-reminder-cancel',
    'allow-sign-in',
    'allow-undoable-changes',
    'allow-wall-screens',
    'deny-blocked',
  ]);
});

test("it gives the model v1's pinned memory and every v1 item through recall on the imported store, runs its retire of a v1 item, and repeats nothing after a restart", async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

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

  const model = await ctx.writeModel(Array.from({ length: 12 }, () => answer));
  const first = await ctx.startInMemory(imported.store, model);

  // the model's answer to the reminders the start delivers, before you ask anything
  await waitFor(async () => {
    const texts = await ctx.readConversation(first.you);

    expect(texts.slice(-2)).toStrictEqual([
      'Reminder: Call the plumber about the boiler.\nName: Plumber\nIt was set for Wed 16 Dec, 02:00, UTC, and came 10 h late.',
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

  const second = await first.restart();

  await second.you.act('conversation.post', { text: 'Thanks.' });

  const afterRestart = await waitFor(async () => {
    const texts = await ctx.readConversation(second.you);

    expect(texts.at(-1)).toBe('Noted.');

    return texts;
  });

  const recalled = await second.you.act('memory.recall', { includeRetired: true });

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

  expect({
    pinnedInFirstRequest: (model.requests[0] ?? '').includes(
      String.raw`>\n${reachable.memory.pinned}\n</memory-text`,
    ),
    isOnPinnedClock: /Wed 16 Dec, 12:\d\d, UTC/u.test(model.requests[0] ?? ''),
    summaryInFirstRequest: (model.requests[0] ?? '').includes(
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
      'Reminder: Put the bins out.\nName: Bins\nIt was set for Wed 16 Dec, 00:04, UTC, and came 11 h 56 min late.',
      'Reminder: Unload the kiln.\nName: Kiln\nIt was set for Wed 16 Dec, 01:00, UTC, and came 11 h late.',
      'Reminder: Call the plumber about the boiler.\nName: Plumber\nIt was set for Wed 16 Dec, 02:00, UTC, and came 10 h late.',
      'Noted.',
      question,
      'The fern is retired.',
    ],
    afterRestart: [...beforeRestart, 'Thanks.', 'Noted.'],
    requestsAfterRestart: 1,
  });
});

test("it gives the model v1's public note, its own v1 reminders and, once you approve its one held schedule, v1's job through its regular tools on the imported store", async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const question = 'What is planned in the garden?';

  // The imported reminders and the approved job wake the model too, so each turn answers from what its request holds.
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

  const model = await ctx.writeModel(Array.from({ length: 16 }, () => answer));
  const journey = await ctx.startInMemory(imported.store, model);

  const you = journey.you;

  const readTexts = async () => {
    const read = await you.act('conversation.read', {});

    return read.kind === 'done'
      ? read.value.map((message) => (message.state === 'present' ? message.text : null))
      : [];
  };

  const held = await waitFor(async () => {
    const open = await you.act('kernel.questions', { state: 'open' });

    const [found] = open.kind === 'done' ? open.value : [];

    const texts = await readTexts();

    expect([found?.operation, texts.at(-1)]).toStrictEqual(['tasks.create', 'Noted.']);

    return found;
  });

  invariant(held?.description.kind === 'drawn', 'the imported task has no question');

  const tasksBeforeApproval = await you.act('tasks.list', {});

  await you.act('kernel.answer', {
    questionID: held.id,
    choice: 'approve',
    seenDescriptionVersion: held.description.version,
  });

  await waitFor(async () => {
    const listed = await you.act('tasks.list', {});

    const names = listed.kind === 'done' ? listed.value.tasks.map((task) => task.name) : [];

    expect(names).toIncludeSameMembers([
      reachable.tasks.held,
      reachable.tasks.open,
      reachable.job.name,
    ]);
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
    held: held.description.value.fields.map((field) => ('value' in field ? field.value : null))[0],
    tasksBeforeApproval:
      tasksBeforeApproval.kind === 'done'
        ? tasksBeforeApproval.value.tasks.map((task) => task.name ?? '').toSorted()
        : tasksBeforeApproval.kind,
    modelNotes: modelNotes.map((note) => [note.title, note.isPrivate]),
    modelTasks: modelTasks.map((task) => task.name).toSorted(),
    modelReminders: modelReminders.map((reminder) => [reminder.name, reminder.state]),
    modelReadLength: modelBody?.length ?? null,
    isReadAsYouRead: modelBody !== null && modelBody === ownerBody,
    sentinels,
    unsent,
    conversation,
  }).toStrictEqual({
    held: reachable.job.name,
    tasksBeforeApproval: [reachable.tasks.held, reachable.tasks.open],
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
      ['Starter', 'delivered'],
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
      'Reminder: Put the bins out.\nName: Bins\nIt was set for Wed 16 Dec, 00:04, UTC, and came 11 h 56 min late.',
      'Reminder: Unload the kiln.\nName: Kiln\nIt was set for Wed 16 Dec, 01:00, UTC, and came 11 h late.',
      'Reminder: Call the plumber about the boiler.\nName: Plumber\nIt was set for Wed 16 Dec, 02:00, UTC, and came 10 h late.',
      'Noted.',
      question,
      'Here is the plan.',
    ],
  });
});

test("it asks you once for v1's held schedule and delivers each v1 reminder once on the imported store, and repeats neither after a restart", async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const model = await ctx.writeModel(
    Array.from({ length: 8 }, (): JourneyTurn => () => ({
      blocks: [{ type: 'text', text: 'Noted.' }],
      stopReason: 'end_turn',
    })),
  );

  const first = await ctx.start(imported.store, 0, { model });
  const laptop = await first.enrol('Laptop');

  const readTexts = async (served: ServedJourney) => {
    const read = await served.client(laptop.token).act('conversation.read', {});

    return read.kind === 'done'
      ? read.value.map((message) => (message.state === 'present' ? message.text : null))
      : [];
  };

  const held = await waitFor(async () => {
    const open = await first.client(laptop.token).act('kernel.questions', { state: 'open' });

    const [found] = open.kind === 'done' ? open.value : [];

    const texts = await readTexts(first);

    expect([found?.operation, texts.at(-1)]).toStrictEqual(['tasks.create', 'Noted.']);

    return found;
  });

  invariant(held?.description.kind === 'drawn', 'the imported task has no question');

  await first.client(laptop.token).act('kernel.answer', {
    questionID: held.id,
    choice: 'approve',
    seenDescriptionVersion: held.description.version,
  });

  await waitFor(async () => {
    const listed = await first.client(laptop.token).act('tasks.list', {});

    const names = listed.kind === 'done' ? listed.value.tasks.map((task) => task.name) : [];

    expect(names).toIncludeSameMembers([
      reachable.tasks.held,
      reachable.tasks.open,
      reachable.job.name,
    ]);
  });

  const beforeRestart = await readTexts(first);

  await first.stop();

  const second = await ctx.start(imported.store, first.port, { model });

  const you = second.client(laptop.token);

  await you.act('conversation.post', { text: 'Thanks.' });

  const afterRestart = await waitFor(async () => {
    const texts = await readTexts(second);

    expect(texts.slice(-2)).toStrictEqual(['Thanks.', 'Noted.']);

    return texts;
  });

  const questions = await you.act('kernel.questions', {});
  const tasks = await you.act('tasks.list', {});
  const reminders = await you.act('reminders.list', {});

  expect({
    scheduleQuestions:
      questions.kind === 'done'
        ? questions.value
            .filter((asked) => asked.operation === 'tasks.create')
            .map((asked) => [asked.id, asked.state.kind])
        : questions.kind,
    taskNames:
      tasks.kind === 'done'
        ? tasks.value.tasks.map((task) => task.name ?? '').toSorted()
        : tasks.kind,
    reminders:
      reminders.kind === 'done'
        ? reminders.value.reminders.map((reminder) => [reminder.name, reminder.state])
        : reminders.kind,
    beforeRestart,
    afterRestart,
  }).toStrictEqual({
    scheduleQuestions: [[held.id, 'answered']],
    taskNames: [reachable.tasks.held, reachable.tasks.open, reachable.job.name],
    reminders: [
      ['Chimney', 'scheduled'],
      ['Plumber', 'delivered'],
      ['Kiln', 'delivered'],
      ['Bins', 'delivered'],
      ['Starter', 'delivered'],
    ],
    beforeRestart: [
      reachable.messages.kept,
      'Noted: tomatoes at seven, every evening.',
      null,
      'Understood, I will not keep that.',
      'Reminder: Put the bins out.\nName: Bins\nIt was set for Wed 16 Dec, 00:04, UTC, and came 11 h 56 min late.',
      'Reminder: Unload the kiln.\nName: Kiln\nIt was set for Wed 16 Dec, 01:00, UTC, and came 11 h late.',
      'Reminder: Call the plumber about the boiler.\nName: Plumber\nIt was set for Wed 16 Dec, 02:00, UTC, and came 10 h late.',
      'Noted.',
    ],
    afterRestart: [...beforeRestart, 'Thanks.', 'Noted.'],
  });
});

test('it holds a v1 task to one of the two accounts on the imported store, and wakes the task that v1 kept open for your message', async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const question = 'How many seed jars are left?';

  const model = await ctx.writeModel(
    Array.from({ length: 8 }, (): JourneyTurn => (body) => ({
      blocks: [{ type: 'text', text: body.includes(question) ? 'Nine jars.' : 'Noted.' }],
      stopReason: 'end_turn',
    })),
  );

  const journey = await ctx.startInMemory(imported.store, model);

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

test("it keeps the memory the model cites your message and v1's imported note for, through from, on the imported store", async () => {
  const ctx = await setupTest();
  const reachable = await ctx.readReachable();
  const imported = await ctx.copyImport('journey');

  const question = 'Remember that the garden plan is mine.';

  // Imported reminders and the held job wake the model too, so each turn answers from what its request holds.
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

  const model = await ctx.writeModel(Array.from({ length: 12 }, () => answer));
  const journey = await ctx.startInMemory(imported.store, model);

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
