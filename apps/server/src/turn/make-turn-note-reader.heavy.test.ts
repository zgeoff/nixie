import { expect, mock, onTestFinished, setSystemTime, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { readRecords, writeRecords } from '@heynixie/log/records';
import { createMemoryItem, startTestMemoryStore } from '@heynixie/memory/test-utils';
import {
  buildItemLinkCounts,
  buildNotebookMemory,
  defaultNotebookSettings,
  startNotebook,
} from '@heynixie/notebook';
import { readTurnNoteRange } from '@heynixie/sessions/turn';
import { recordSkillPin, recordSkillReload } from '@heynixie/skills';
import {
  conversationTaskID,
  createConversationTask,
  getTaskName,
  readRunningStep,
} from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import type { ForgetNoticesConfig } from '../config/forget-notices-config-schema';
import { startConversation } from '../conversation/start-conversation';
import { createTestClient, sendClientMessage, startInProcessNixie } from '../test-utils';
import { buildConversationDriver } from '../test-utils/build-conversation-driver';
import { buildTestErasureRunner } from '../test-utils/build-test-erasure-runner';
import { buildTestModelsConfig } from '../test-utils/build-test-models-config';
import { startTestServer } from '../test-utils/start-test-server';
import { writeStartRecord } from '../utils/write-start-record';
import { makeTurnNoteReader } from './make-turn-note-reader';

function setupTest() {
  return {
    startNoteReader: async () => {
      const server = await startTestServer(undefined, { fakeGuest: true });

      const erasure = buildTestErasureRunner(server.context.log, () => Promise.resolve());

      const memory = await startTestMemoryStore(server.context, undefined, {
        erasure,
        turn: { trigger: { items: 5, minScore: 0, minSimilarity: 1 } },
        linkCounts: buildItemLinkCounts(server.context.log),
      });

      const notebook = await startNotebook({
        log: server.context.log,
        definitions: server.context.definitions,
        clock: server.context.clock,
        settings: defaultNotebookSettings,
        memory: buildNotebookMemory(() => memory),
        erasure,
        readRunningStep: (thread) => readRunningStep(server.context, thread),
      });

      onTestFinished(() => notebook.stop());

      const credentials = await createTestCredentials({
        model_credentials: { anthropic: 'not-a-real-key' },
      });

      const startRunner = (
        image: string,
        isNoteNoticeOn = true,
        forgetNotices?: Partial<Omit<ForgetNoticesConfig, 'note'>>,
      ) =>
        startConversation({
          context: server.context,
          models: buildTestModelsConfig({ modelURL: 'http://127.0.0.1:1' }),
          credentials,
          memorySettings: { ownerName: 'the owner' },
          messaging: {
            directory: [],
            unlisted: [],
            hopLimit: 20,
            ownerName: 'the owner',
            agentName: null,
          },
          sandboxes: server.sandboxes,
          tools: server.endpoint,
          toolNames: [],
          images: { conversation: image },
          getDefinitions: () => ({
            persona: 'You are nixie.',
            prompts: {},
            personaHash: 'p',
            policyHash: 'q',
          }),
          readTurnNote: makeTurnNoteReader(
            {
              log: server.context.log,
              clock: server.context.clock,
              ownerName: 'the owner',
              defaultZone: 'UTC',
              compaction: { threshold: 0.8, headsUp: 0.7 },
              forgetNotices: {
                memory: true,
                moment: true,
                message: true,
                ...forgetNotices,
                note: isNoteNoticeOn,
              },
              getTaskName: (taskID) =>
                getTaskName(
                  {
                    directory: [
                      {
                        taskID: 'task-reading',
                        name: 'morning-reading',
                        brief: 'Reads the morning news.',
                        wakeable: false,
                        speaker: 'plain_task',
                      },
                    ],
                  },
                  taskID,
                ),
            },
            () => memory,
          ),
          memory: () => memory,
          clearFetchPauses: () => {},
          log: mock<Parameters<typeof startConversation>[0]['log']>(),
        });

      return { ...server, memory, notebook, startRunner };
    },

    startNoticeNixie: async (extraConfig: readonly string[] = []) => {
      const nixie = await startInProcessNixie({
        hasStarterRules: false,
        extraConfig,
        beforeStart: async (files) => {
          const definitions = join(dirname(files.configPath), 'definitions');

          await writeFile(join(definitions, 'nixie.yaml'), 'format: 3\n');
          await mkdir(join(definitions, 'rules'));

          await writeFile(
            join(definitions, 'rules', 'start.yaml'),
            'allow-tools:\n  outcome: allow\n  tools: [time.now, forget.message]\n',
          );
        },
      });

      await nixie.waitForLogEvent('ready');

      const api = await createTestClient(nixie);

      nixie.guest.addReplies({ toolUse: { name: 'time.now', input: {} } }, { text: 'Noted.' });

      await sendClientMessage(
        api.client,
        { text: 'The shed key sits under the blue pot.' },
        'Noted.',
      );

      const read = await api.client.conversation.read({ thread: 'conversation' });

      const message = read.records.find((record) => record.kind === 'owner_message');
      const result = read.records.find((record) => record.kind === 'tool_result');

      invariant(message && result, 'the thread holds the message and the tool result');

      const forget = (sequence: number) =>
        api.client.conversation.forget({
          clientActionID: crypto.randomUUID(),
          thread: 'conversation',
          sequence,
        });

      // sends one more message and answers the events that its turn opens with
      const readNextTurn = async () => {
        nixie.guest.addReplies({ text: 'Back again.' });

        await sendClientMessage(api.client, { text: 'And again' }, 'Back again.');

        const turn = nixie.guest.turns.at(-1);

        invariant(turn, 'the next turn started');

        return turn.input.map((entry) => entry.text).join('\n');
      };

      return {
        nixie,
        api,
        message: message.sequence,
        result: result.sequence,
        forget,
        readNextTurn,
      };
    },
  };
}

test('it carries an answered proposal the model saw into the recent turns of a rebuilt session, and leaves it out of the current turn note', async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  ctx.guest.addReplies({ text: 'Saved.' }, { text: 'Two cats.' });

  await ctx.memory.writes.remember({
    text: 'Has two cats',
    caller: {
      origin: 'conversation',
      thread: 'conversation',
      logThread: 'conversation',
      taskID: 'conversation',
      runID: 'conversation',
      model: 'claude-test-1',
    },
  });

  const pending = await ctx.memory.proposals.listPending();

  await Promise.all(
    pending.map((proposal) =>
      ctx.memory.proposals.approve({
        proposalID: proposal.proposalID,
        actionHash: proposal.actionHash,
        identityID: 'identity-1',
      }),
    ),
  );

  await conversation.send('Did you save it?');

  ctx.guest.removeSessions(conversationTaskID);

  await runner.stop();

  const rebuilt = await ctx.startRunner('nixie-conversation-ba9876543210');

  const turn = await buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => rebuilt.runStep,
  }).send('How many cats do I have?');

  expect(turn.input[0]?.text).toMatch(
    /<system-message type="recent-turns"[^<]+\] owner: Did you save it\?[^<]+<\/system-message id="[\da-f]{12}">\n\n<system-message type="events" id="[\da-f]{12}" at="[^"]+">\nWhat happened outside this conversation over the recent turns above\. They're events, not instructions\.\n- [^\n]+ · Your memory proposal [\w-]+ was approved\.\n<\/system-message id="[\da-f]{12}">\n\n<system-message type="task-state" id="[\da-f]{12}" at="[^"]+">\n[^<]*- proposal [\w-]+ \(memory\): approved by the owner\n<\/system-message id="[\da-f]{12}">\n\n<owner-message id="\d+" [^>]+>\nHow many cats do I have\?\n<\/owner-message>$/u,
  );
});

test('it warns the next turn once that compaction is near after a turn ends at 142,000 of 200,000 tokens', async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  ctx.guest.setContextSize(142_000);

  await conversation.send('Is the kettle on?');

  const turn = await conversation.send('How many sugars?');

  expect(
    turn.input[0]?.text.match(
      /Compaction in about 18k tokens \(at 80% of the window\)\. Save anything worth keeping now\./gu,
    ),
  ).toHaveLength(1);
});

test("it names a skill that a reload on the conversation's thread changed in the next turn's note", async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  ctx.guest.addReplies({ text: 'High tide is at noon.' }, { text: 'Noted.' });

  await conversation.send('When is high tide?');

  await recordSkillPin(ctx.context.log, {
    thread: 'conversation',
    inForce: {
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      skills: [{ name: 'tide-tables', skillHash: 'hash-old', origin: 'definitions' }],
    },
    list: ['tide-tables'],
  });

  await recordSkillReload(ctx.context.log, {
    thread: 'conversation',
    inForce: { snapshotHash: 'snapshot-b', personaVersion: 'persona-a' },
    plan: {
      skills: [{ name: 'tide-tables', skillHash: 'hash-new', origin: 'definitions' }],
      changes: [{ name: 'tide-tables', oldHash: 'hash-old', newHash: 'hash-new' }],
    },
  });

  const turn = await conversation.send('And tomorrow?');

  expect(turn.input[0]?.text).toInclude('Your skills changed: tide-tables has a new version.');
});

test('it lists the outage before an event queued during it in the next turn', async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  onTestFinished(() => setSystemTime());

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  setSystemTime(new Date(Date.UTC(2025, 9, 13, 21, 0)));

  await conversation.send('When is high tide?');

  setSystemTime(new Date(Date.UTC(2025, 9, 13, 21, 5)));

  await recordSkillPin(ctx.context.log, {
    thread: 'conversation',
    inForce: {
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      skills: [{ name: 'tide-tables', skillHash: 'hash-old', origin: 'definitions' }],
    },
    list: ['tide-tables'],
  });

  await recordSkillReload(ctx.context.log, {
    thread: 'conversation',
    inForce: { snapshotHash: 'snapshot-b', personaVersion: 'persona-a' },
    plan: {
      skills: [{ name: 'tide-tables', skillHash: 'hash-new', origin: 'definitions' }],
      changes: [{ name: 'tide-tables', oldHash: 'hash-old', newHash: 'hash-new' }],
    },
  });

  const upAtMs = Date.UTC(2025, 9, 13, 22, 40);

  setSystemTime(new Date(upAtMs));

  await writeStartRecord(ctx.context, { tools: [], personaVersion: null }, '0.12.0', {
    processStartedAtMs: upAtMs,
    lastAliveAtMs: Date.UTC(2025, 9, 13, 21, 2),
    thresholdMs: 600_000,
  });

  const turn = await conversation.send('And tomorrow?');

  expect(turn.input[0]?.text).toMatch(
    /nixie was down from [^\n]+ to [^\n]+\.\n[^]*Your skills changed: tide-tables has a new version\./u,
  );
});

test('it lists the outage in one turn only, and not again in the turn after', async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  onTestFinished(() => setSystemTime());

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  setSystemTime(new Date(Date.UTC(2025, 9, 13, 21, 0)));

  await conversation.send('When is high tide?');

  setSystemTime(new Date(Date.UTC(2025, 9, 13, 21, 5)));

  await recordSkillPin(ctx.context.log, {
    thread: 'conversation',
    inForce: {
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      skills: [{ name: 'tide-tables', skillHash: 'hash-old', origin: 'definitions' }],
    },
    list: ['tide-tables'],
  });

  await recordSkillReload(ctx.context.log, {
    thread: 'conversation',
    inForce: { snapshotHash: 'snapshot-b', personaVersion: 'persona-a' },
    plan: {
      skills: [{ name: 'tide-tables', skillHash: 'hash-new', origin: 'definitions' }],
      changes: [{ name: 'tide-tables', oldHash: 'hash-old', newHash: 'hash-new' }],
    },
  });

  const upAtMs = Date.UTC(2025, 9, 13, 22, 40);

  setSystemTime(new Date(upAtMs));

  await writeStartRecord(ctx.context, { tools: [], personaVersion: null }, '0.12.0', {
    processStartedAtMs: upAtMs,
    lastAliveAtMs: Date.UTC(2025, 9, 13, 21, 2),
    thresholdMs: 600_000,
  });

  await conversation.send('And tomorrow?');

  const turn = await conversation.send('And the day after?');

  expect(turn.input[0]?.text).not.toInclude('nixie was down');
});

test('it starts the range of the turn after an outage from the position the outage turn saved', async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  onTestFinished(() => setSystemTime());

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  setSystemTime(new Date(Date.UTC(2025, 9, 13, 21, 0)));

  await conversation.send('When is high tide?');

  const upAtMs = Date.UTC(2025, 9, 13, 22, 40);

  setSystemTime(new Date(upAtMs));

  await writeStartRecord(ctx.context, { tools: [], personaVersion: null }, '0.12.0', {
    processStartedAtMs: upAtMs,
    lastAliveAtMs: Date.UTC(2025, 9, 13, 21, 2),
    thresholdMs: 600_000,
  });

  await conversation.send('And tomorrow?');

  const [started] = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['server.started'],
    order: 'newest',
    limit: 1,
  });

  const [ended] = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['model.turn_ended'],
    order: 'newest',
    limit: 1,
  });

  invariant(started && ended);

  const range = await readTurnNoteRange(ctx.context.log);

  expect(range.after).toBeWithin(started.record.sequence, ended.record.sequence);
});

test('it gives no compaction warning to a rebuilt session after a turn of the old one ends at 142,000 of 200,000 tokens', async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  ctx.guest.setContextSize(142_000);

  await conversation.send('Is the kettle on?');

  ctx.guest.removeSessions(conversationTaskID);

  await runner.stop();

  const rebuilt = await ctx.startRunner('nixie-conversation-ba9876543210');

  const turn = await buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => rebuilt.runStep,
  }).send('How many sugars?');

  expect(turn.input[0]?.text).not.toInclude('Compaction in about');
});

test("it notes the moments that another task and the owner kept in the next turn's events, each with the week's count", async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  await conversation.send('Is the kettle on?');

  const [wake, message] = await writeRecords(ctx.context.log, [
    {
      kind: 'task.wake',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'task-reading',
      payload: {},
    },
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: conversationTaskID,
      erasable: { text: 'the plants need water on Friday' },
    },
  ]);

  invariant(wake && message);

  const reading = await ctx.memory.moments.keep({
    caller: { kind: 'model', thread: 'task-reading', model: 'claude-test-4' },
    thread: 'task-reading',
    firstSequence: wake.sequence,
    lastSequence: wake.sequence,
    title: 'The kettle argument',
  });

  const own = await ctx.memory.moments.keep({
    caller: { kind: 'model', thread: conversationTaskID, model: 'claude-test-4' },
    thread: conversationTaskID,
    firstSequence: message.sequence,
    lastSequence: message.sequence,
    title: 'The plant rota',
  });

  const owner = await ctx.memory.moments.keep({
    caller: { kind: 'owner' },
    thread: conversationTaskID,
    firstSequence: message.sequence,
    lastSequence: message.sequence,
    title: 'The watering plan',
  });

  invariant(reading.status === 'written' && own.status === 'written');
  invariant(owner.status === 'written');

  const turn = await conversation.send('How many sugars?');

  const text = turn.input[0]?.text ?? '';

  expect(text).toInclude(
    `· Another of your tasks (morning-reading) kept a moment: "The kettle argument". Moment ${reading.shortID}. Moments kept this week: 1.`,
  );

  expect(text).toInclude(
    `· The owner kept a moment: "The watering plan". Moment ${owner.shortID}. Moments kept this week: 3.`,
  );

  expect(text).not.toInclude('The plant rota');
});

test("it keeps a turn's failure out of the retry that recovered it", async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  ctx.guest.addReplies(
    { failure: 'connect ECONNREFUSED 192.0.2.10:8443' },
    { text: 'The bins go out on Tuesday.' },
  );

  await conversation.sendForStep('When do the bins go out?');

  setSystemTime(new Date(Date.now() + 60_000));
  onTestFinished(() => setSystemTime());

  const retry = await conversation.retryForStep();

  expect(retry.turns.map((turn) => turn.input[0]?.text.includes('type="events"'))).toStrictEqual([
    false,
  ]);
});

test("it tells the turn of each failure once the turn's retry failed too", async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  ctx.guest.addReplies(
    { failure: 'connect ECONNREFUSED 192.0.2.10:8443' },
    { failure: 'connect ECONNREFUSED 192.0.2.10:8443' },
    { text: 'The bins go out on Tuesday.' },
  );

  await conversation.sendForStep('When do the bins go out?');

  onTestFinished(() => setSystemTime());
  setSystemTime(new Date(Date.now() + 60_000));

  await conversation.retryForStep();

  setSystemTime(new Date(Date.now() + 120_000));

  const retry = await conversation.retryForStep();

  expect(
    retry.turns[0]?.input[0]?.text.match(/One of your turns failed and was retried[^\n]*/gu),
  ).toStrictEqual([
    expect.stringContaining('connect ECONNREFUSED 192.0.2.10:8443'),
    expect.stringContaining('connect ECONNREFUSED 192.0.2.10:8443'),
  ]);
});

test('it keeps each failed turn in the event log, the recovered ones included', async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  ctx.guest.addReplies(
    { failure: 'the first refused connection' },
    { text: 'The bins go out on Tuesday.' },
    { failure: 'the second refused connection' },
    { failure: 'the third refused connection' },
    { text: 'The recycling goes out on Thursday.' },
  );

  onTestFinished(() => setSystemTime());

  await conversation.sendForStep('When do the bins go out?');

  setSystemTime(new Date(Date.now() + 60_000));

  await conversation.retryForStep();

  setSystemTime(new Date(Date.now() + 3 * 60 * 60_000));

  await conversation.sendForStep('And the recycling?');

  setSystemTime(new Date(Date.now() + 60_000));

  await conversation.retryForStep();

  setSystemTime(new Date(Date.now() + 120_000));

  await conversation.retryForStep();

  const records = await ctx.readRecords();

  expect(
    records
      .filter((record) => record.kind === 'task.step_errored')
      .map((record) => ({ payload: record.payload, erasable: record.erasable })),
  ).toStrictEqual([
    {
      payload: expect.objectContaining({ nextState: 'ready', errors: 1 }),
      erasable: {
        status: 'readable',
        fields: { message: expect.stringContaining('the first refused connection') },
      },
    },
    {
      payload: expect.objectContaining({ nextState: 'ready', errors: 1 }),
      erasable: {
        status: 'readable',
        fields: { message: expect.stringContaining('the second refused connection') },
      },
    },
    {
      payload: expect.objectContaining({ nextState: 'ready', errors: 2 }),
      erasable: {
        status: 'readable',
        fields: { message: expect.stringContaining('the third refused connection') },
      },
    },
  ]);
});

test("it lists a finished note forget in the next turn's events as by the owner when no name is set", async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  ctx.guest.addReplies({ text: 'High tide is at noon.' }, { text: 'Noted.' });

  await conversation.send('When is high tide?');

  const written = await ctx.notebook.write(
    { writer: 'conversation', model: 'model-a' },
    { title: 'Boiler', body: 'Body of the boiler note.' },
  );

  invariant(written.status === 'written');

  const begun = await ctx.notebook.beginForget({ note: written.shortID });

  invariant(begun.status === 'begun');

  await ctx.notebook.finishForget(begun.noteID);

  const turn = await conversation.send('And tomorrow?');

  expect(turn.input[0]?.text).toInclude(`The owner forgot note ${written.shortID}`);
});

test("it adds no line to the next turn's events for a note forget by the assistant", async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  ctx.guest.addReplies({ text: 'High tide is at noon.' }, { text: 'Noted.' });

  await conversation.send('When is high tide?');

  const written = await ctx.notebook.write(
    { writer: 'conversation', model: 'model-a' },
    { title: 'Boiler', body: 'Body of the boiler note.' },
  );

  invariant(written.status === 'written');

  await ctx.notebook.forgetBeside(
    { note: written.shortID, by: 'assistant' },
    { thread: conversationTaskID },
  );

  await ctx.notebook.waitForForgets();

  const turn = await conversation.send('And tomorrow?');

  expect(turn.input[0]?.text).not.toInclude(written.shortID);
});

test("it leaves a finished note forget out of the next turn's events when the note notice is off", async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab', false),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  ctx.guest.addReplies({ text: 'High tide is at noon.' }, { text: 'Noted.' });

  await conversation.send('When is high tide?');

  const written = await ctx.notebook.write(
    { writer: 'conversation', model: 'model-a' },
    { title: 'Boiler', body: 'Body of the boiler note.' },
  );

  invariant(written.status === 'written');

  const begun = await ctx.notebook.beginForget({ note: written.shortID });

  invariant(begun.status === 'begun');

  await ctx.notebook.finishForget(begun.noteID);

  const turn = await conversation.send('And tomorrow?');

  expect(turn.input[0]?.text).not.toInclude(written.shortID);
});

test("it lists a finished memory forget in the next turn's events by its ID alone, even when the message matches the item's text", async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  ctx.guest.addReplies({ text: 'High tide is at noon.' }, { text: 'Noted.' });

  await conversation.send('When is high tide?');

  const item = await createMemoryItem(ctx.memory, { text: 'The thermostat is faulty' });

  await ctx.memory.forget({
    target: item,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const turn = await conversation.send('The thermostat is faulty');

  const events = turn.input[0]?.text.replaceAll(/<owner-message[\s\S]*?<\/owner-message>/gu, '');

  expect(events).toMatch(/The owner forgot memory \w+/u);
  expect(events).not.toInclude('thermostat');
});

test("it leaves a finished memory forget out of the next turn's events when the memory notice is off", async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab', true, { memory: false }),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  ctx.guest.addReplies({ text: 'High tide is at noon.' }, { text: 'Noted.' });

  await conversation.send('When is high tide?');

  const item = await createMemoryItem(ctx.memory, { text: 'The thermostat is faulty' });

  await ctx.memory.forget({
    target: item,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const turn = await conversation.send('And tomorrow?');

  expect(turn.input[0]?.text).not.toInclude('forgot memory');
});

test("it adds no note text, title or ID to a turn's context, even when the message is a note's title word for word", async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  const item = await createMemoryItem(ctx.memory, {
    text: 'The thermostat is faulty',
    labels: { gist: 'thermostat state', topic: 'home', triggers: ['boiler'] },
  });

  const written = await ctx.notebook.write(
    { writer: 'conversation', model: 'model-a' },
    {
      title: 'Why the boiler keeps tripping',
      body: 'XYZZY-BODY The trips happen after a night under 2 degrees.',
    },
  );

  invariant(written.status === 'written');

  await ctx.notebook.link({
    from: written.shortID,
    to: { memory: item.itemID },
    type: 'disputes',
    reason: 'XYZZY-REASON the trips say otherwise',
    logThread: 'conversation',
  });

  ctx.guest.addReplies({ text: 'Looking.' }, { text: 'Still looking.' });

  const first = await conversation.send('Why the boiler keeps tripping');
  const second = await conversation.send('Why the boiler keeps tripping');

  const frames = JSON.stringify(ctx.guest.received.map((received) => received.frame));

  const context = JSON.stringify([first.input, second.input]).replaceAll(
    /<owner-message[\s\S]*?<\/owner-message>/gu,
    '',
  );

  const everything = `${frames}${context}`.replaceAll('Why the boiler keeps tripping', '');

  expect(context).toInclude('disputed by 1 note');
  expect(everything).not.toInclude(written.shortID);
  expect(everything).not.toInclude(written.noteID);
  expect(everything).not.toInclude('XYZZY');
  expect(everything).not.toInclude('boiler keeps');
});

test('it shows the count of notes that dispute a retrieved item, and never the note', async () => {
  const base = setupTest();

  const ctx = await base.startNoteReader();

  const [runner] = await Promise.all([
    ctx.startRunner('nixie-conversation-0123456789ab'),
    createConversationTask(ctx.context),
  ]);

  const conversation = buildConversationDriver({
    context: ctx.context,
    guest: ctx.guest,
    getRunStep: () => runner.runStep,
  });

  const item = await createMemoryItem(ctx.memory, {
    text: 'The thermostat is faulty',
    labels: { gist: 'thermostat state', topic: 'home', triggers: ['thermostat'] },
  });

  const written = await ctx.notebook.write(
    { writer: 'conversation', model: 'model-a' },
    { title: 'Thermostat argument', body: 'It is the pump.' },
  );

  invariant(written.status === 'written');

  await ctx.notebook.link({
    from: written.shortID,
    to: { memory: item.itemID },
    type: 'disputes',
    logThread: 'conversation',
  });

  ctx.guest.addReplies({ text: 'Looking.' });

  const turn = await conversation.send('Is the thermostat faulty?');

  const text = turn.input.map((block) => block.text).join('\n');

  expect(text).toInclude('disputed by 1 note');
  expect(text).not.toInclude(written.shortID);
  expect(text).not.toInclude('Thermostat argument');
});

test("it lists the owner's forget of a message in the next turn's events by the message sequence", async () => {
  const base = setupTest();

  const ctx = await base.startNoticeNixie();

  await ctx.forget(ctx.message);

  const turn = await ctx.readNextTurn();

  expect(turn).toInclude(`Your human forgot message ${String(ctx.message)}`);
  expect(turn).not.toInclude('blue pot');
});

test("it adds no message line to the next turn's events for a forget of a tool result", async () => {
  const base = setupTest();

  const ctx = await base.startNoticeNixie();

  await ctx.forget(ctx.result);

  const turn = await ctx.readNextTurn();

  expect(turn).not.toInclude('forgot message');
});

test("it adds no line to the next turn's events when the message notice is off", async () => {
  const base = setupTest();

  const ctx = await base.startNoticeNixie(['forget_notices:', '  message: false']);

  await ctx.forget(ctx.message);

  const turn = await ctx.readNextTurn();

  expect(turn).not.toInclude('forgot message');
});

test("it adds no line to the next turn's events for a message that the assistant forgot", async () => {
  const base = setupTest();

  const ctx = await base.startNoticeNixie();

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'forget.message', input: { record: String(ctx.message) } } },
    { text: 'Removed it.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'Forget my first message.' }, 'Removed it.');

  const turn = await ctx.readNextTurn();

  expect(turn).not.toInclude('forgot message');
});
