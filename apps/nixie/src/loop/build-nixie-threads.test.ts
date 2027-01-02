import { expect, test } from 'bun:test';
import { join } from 'node:path';
import type { ModelRequest } from '@heynixie/agent';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { field } from '@heynixie/kernel';
import type { ActionID } from '@heynixie/kernel';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { openTestProcess } from '@heynixie/script-replay/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { toTagged } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { systemIDs } from '../start/system-ids.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';
import { startAssistantTestHost } from './test-utils/start-assistant-test-host.ts';
import type { AssistantTestHostOptions } from './test-utils/start-assistant-test-host.ts';

async function setupTest(
  tools: readonly string[],
  options: Pick<AssistantTestHostOptions, 'isClockStill' | 'scripts' | 'startAtMs'> = {},
) {
  const silent = { toolUses: [{ name: 'turn_end_silently', input: {} }] };
  const membershipIDField = field.id('conversation.membership');
  const messageIDField = field.id('conversation.message');

  const host = await startAssistantTestHost([], options);

  const scripted = host.scripted;
  let nixie = host.nixie;

  // A thread can't open without a message, and the message wakes its agent for a turn.
  scripted.push(silent);

  const openedThread = await host.openThread();

  const threadID = openedThread.threadID;
  const guestName = 'Kestrel';

  const created = await nixie.you.act('agents.create', { name: guestName, tools: [...tools] });

  invariant(created.kind === 'done', () => `agent creation returned ${JSON.stringify(created)}`);

  const guestID = created.value.agentID;

  const readWholeThread = async () => {
    const result = await nixie.you.act('conversation.read-thread', { threadID });

    invariant(result.kind === 'done', () => `thread read returned ${JSON.stringify(result)}`);

    return result.value;
  };

  const initial = await readWholeThread();

  const openingMessageIDs = new Set(initial.messages.map((message) => message.messageID));

  // The thread without the message that opened it, so a test reads only what it did itself.
  const readThread = async () => {
    const page = await readWholeThread();

    return {
      ...page,
      messages: page.messages.filter((message) => !openingMessageIDs.has(message.messageID)),
    };
  };

  const [original] = initial.thread.participants;

  invariant(original !== undefined, 'the original agent takes part');

  const addGuest = async (share?: readonly string[]) => {
    const result = await nixie.you.act('conversation.add-agent', {
      threadID,
      agentID: guestID,
      ...(share === undefined ? {} : { share: share.map((id) => messageIDField.parse(id)) }),
    });

    invariant(result.kind === 'done', () => `adding a guest returned ${JSON.stringify(result)}`);

    const page = await readThread();

    const guest = page.thread.participants.find(
      (participant) => participant.membershipID === result.value.membershipID,
    );

    invariant(guest !== undefined, 'the guest takes part');

    return { guest, membershipVersion: result.value.membershipVersion };
  };

  const removeGuest = (membershipID: string) =>
    nixie.you.act('conversation.remove-agent', {
      threadID,
      membershipID: membershipIDField.parse(membershipID),
    });

  const readRemovalPreview = (membershipID: string) =>
    nixie.you.act('conversation.read-removal-preview', {
      threadID,
      membershipID: membershipIDField.parse(membershipID),
    });

  const setHeartbeat = async (heartbeatThreadID: string, minutes: number | null) => {
    const set = await nixie.you.act('conversation.set-heartbeat', {
      threadID: field.id('conversation.thread').parse(heartbeatThreadID),
      minutes,
    });

    invariant(set.kind === 'done', () => `setting the heartbeat returned ${JSON.stringify(set)}`);
  };

  // Waits until the agent behind the inbox has ended this many turns, because a heartbeat counts
  // from the end of one.
  const waitForEndedTurns = (inboxID: string, count: number) =>
    waitFor(async () => {
      const turns = await readTurns(inboxID);

      expect(turns.filter((turn) => turn.endedAtMs !== null)).toHaveLength(count);
    });

  // The same, for the first agent of the thread.
  const waitForThreadTurns = async (turnsThreadID: string, count: number) => {
    const read = await nixie.you.act('conversation.read-thread', {
      threadID: field.id('conversation.thread').parse(turnsThreadID),
    });

    invariant(read.kind === 'done', () => JSON.stringify(read));

    const [participant] = read.value.thread.participants;

    invariant(participant !== undefined, 'an agent takes part');

    await waitForEndedTurns(participant.inboxID, count);
  };

  // Opens a thread whose agent has had one turn there.
  const openThread = async (message: string) => {
    const opened = await nixie.you.act('conversation.create-thread', { message });

    invariant(opened.kind === 'done', () => JSON.stringify(opened));

    await waitForThreadTurns(opened.value.threadID, 1);

    return opened.value.threadID;
  };

  const readHeartbeatMinutes = async (heartbeatThreadID: string) => {
    const read = await nixie.you.act('conversation.read-thread', {
      threadID: field.id('conversation.thread').parse(heartbeatThreadID),
    });

    invariant(read.kind === 'done', () => JSON.stringify(read));

    return read.value.thread.heartbeatMinutes;
  };

  const pass = (minutes: number) => {
    host.advanceClock(minutes * 60_000);
  };

  // The requests that a heartbeat opened in the thread that began with these words.
  const readBeats = (words: string): readonly ModelRequest[] =>
    scripted.requests.filter(
      (request) =>
        JSON.stringify(request.messages).includes(words) &&
        JSON.stringify(request.messages.at(-1)).includes(String.raw`type=\"heartbeat`),
    );

  const send = (message: string, membershipVersion: number) =>
    nixie.you.act('conversation.send', { threadID, message, membershipVersion });

  const readAllTurns = async (inboxID: string) => {
    const result = await nixie.you.act('agent.turns', { threadID: inboxID, sinceMs: 0 });

    invariant(result.kind === 'done', () => `turn read returned ${JSON.stringify(result)}`);

    return result.value;
  };

  const openingTurnIDs = await waitFor(async () => {
    const turns = await readAllTurns(original.inboxID);

    expect(turns.map((turn) => turn.outcome)).toStrictEqual(['finished']);

    return turns.map((turn) => turn.turnID);
  });

  scripted.requests.splice(0);

  // The turns without the one that the opening message woke.
  const readTurns = async (inboxID: string) => {
    const turns = await readAllTurns(inboxID);

    return turns.filter((turn) => !openingTurnIDs.includes(turn.turnID));
  };

  const readTurnsHealth = async () => {
    const result = await nixie.you.act('health.read', {});

    invariant(result.kind === 'done', () => `health read returned ${JSON.stringify(result)}`);

    return result.value.parts.find((part) => part.part === 'turns');
  };

  const readOpenQuestions = async () => {
    const result = await nixie.you.act('kernel.questions', { state: 'open' });

    invariant(result.kind === 'done', 'the open cards are readable');

    return result.value;
  };

  // The action of the only time_now call that the agent of the inbox made.
  const readTimeCall = (inboxID: string) =>
    waitFor(async () => {
      const turns = await readTurns(inboxID);

      const call = turns.flatMap((turn) => turn.tools).find((tool) => tool.name === 'time_now');

      invariant(typeof call?.actionID === 'string', 'the call has yet to end');

      return toTagged<ActionID>(call.actionID);
    });

  const askToForget = (inboxID: string, actionID: string) =>
    nixie.host
      .capability(getTestAgent(nixie), ['conversation.forget'], {
        cause: [{ type: 'threads.thread', id: inboxID }],
      })
      .actByName('conversation.forget', { actionID });

  const restart = async () => {
    await nixie.stop({ graceMs: 0 });

    const started = await startInlineNixie(
      {
        dataPath: join(host.folder, 'nixie.db'),
        rootKeyPath: join(host.folder, 'root.key'),
        homeZone: 'UTC',
      },
      {
        clock: host.clock,
        ids: systemIDs,
        log: throwHookFailure,
        model: host.model,
        ...options,
      },
    );

    invariant(started.kind === 'started', () => `restart returned ${JSON.stringify(started)}`);

    host.replaceHost(started.nixie);

    nixie = started.nixie;
  };

  const asAgent = (inboxID: string) =>
    nixie.host.capability(
      getTestAgent(nixie),
      ['conversation.history', 'conversation.post-thread', 'threads.read'],
      { cause: [{ type: 'threads.thread', id: inboxID }] },
    );

  const postAsAgent = async (inboxID: string, destination: string, words: string) => {
    const asked = await asAgent(inboxID).actByName('conversation.post-thread', {
      threadID: destination,
      message: words,
    });

    invariant(asked.kind === 'asked', () => JSON.stringify(asked));

    const questions = await nixie.you.act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done');

    const question = questions.value.find((item) => item.id === asked.questionID);

    invariant(question?.description.kind === 'drawn');

    const approved = await nixie.you.act('kernel.answer', {
      questionID: question.id,
      choice: 'approve',
      seenDescriptionVersion: question.description.version,
    });

    invariant(approved.kind === 'done', () => JSON.stringify(approved));
  };

  const postAsUser = async (_inboxID: string, destination: string, words: string) => {
    const post = await nixie.you.act('conversation.send', {
      threadID: field.id('conversation.thread').parse(destination),
      membershipVersion: 1,
      message: words,
    });

    invariant(post.kind === 'done', () => JSON.stringify(post));
  };

  const isGuest = (request: ModelRequest) => request.system.includes(`You are ${guestName}.`);
  const isOriginal = (request: ModelRequest) => !isGuest(request);

  return {
    scripted,
    original,
    guestID,
    threadID,
    silent,
    quietNight: {
      on: 'conversation.quiet',
      match: { from: '01:00', to: '05:00', quietMinutes: 30 },
    },
    isOriginal,
    isGuest,
    addGuest,
    removeGuest,
    readRemovalPreview,
    send,
    setHeartbeat,
    openThread,
    readHeartbeatMinutes,
    pass,
    readBeats,
    waitForEndedTurns,
    waitForThreadTurns,
    readThread,
    readTurns,
    readTimeCall,
    askToForget,
    readOpenQuestions,
    readTurnsHealth,
    restart,
    clock: host.clock,
    advanceClock: host.advanceClock,
    readNixie: () => nixie,
    you: nixie.you,
    asAgent,
    postAsAgent,
    postAsUser,

    // The ID of the first message that reached an inbox after this point of the log.
    readDeliveryID: async (afterSeq: number) => {
      for await (const event of nixie.you.follow(afterSeq, AbortSignal.timeout(2000))) {
        if (event.kind === 'threads.delivered' && event.subject.type === 'threads.message') {
          return event.subject.id;
        }
      }

      throw new Error('nothing reached an inbox');
    },
  };
}

test('it replays identical scripts after restart with one nested action for each agent’s inbox', async () => {
  const scriptProcess = await openTestProcess();

  const replayed = new Set<string>();
  const replayedAfterRestart = new Set<string>();

  let isRestarting = false;

  const ctx = await setupTest(['execute', 'time_now'], {
    scripts: {
      runtime: createFakeRuntime().runtime,
      process: {
        ...scriptProcess,
        replay: async (script, heard, signal) => {
          if (heard.some((call) => call.operation === 'time.now' && call.answer.ok)) {
            if (isRestarting) {
              replayedAfterRestart.add(script.seed);
            } else {
              replayed.add(script.seed);
              signal.throwIfAborted();

              await new Promise<void>((resolve) => {
                signal.addEventListener(
                  'abort',
                  () => {
                    resolve();
                  },
                  { once: true },
                );
              });

              signal.throwIfAborted();
            }
          }

          return scriptProcess.replay(script, heard, signal);
        },
      },
    },
  });

  const you = ctx.readNixie().you;

  const allowed = await you.act('rules.change', {
    kind: 'write',
    body: { name: 'Allow time reads', ruling: 'allow', effects: ['time.now'] },
  });

  invariant(allowed.kind === 'done', () => JSON.stringify(allowed));

  const joined = await ctx.addGuest();

  const toolUses = [{ name: 'execute', input: { code: 'return nixie.time.now({})' } }];

  ctx.scripted.push(
    { when: ctx.isOriginal, toolUses },
    { when: ctx.isGuest, toolUses },
    { ...ctx.silent, when: ctx.isOriginal },
    { ...ctx.silent, when: ctx.isGuest },
  );

  await ctx.send('Read the time at the packing bench.', joined.membershipVersion);

  await waitFor(() => {
    expect(replayed.size).toBe(2);
  });

  isRestarting = true;

  await ctx.restart();

  await waitFor(() => {
    expect(replayedAfterRestart).toStrictEqual(replayed);
    expect(ctx.scripted.requests).toHaveLength(4);
  });

  const activity = await ctx.readNixie().you.act('kernel.activity', { limit: 100 });

  invariant(activity.kind === 'done', () => JSON.stringify(activity));

  const reads = activity.value.records.filter((record) => record.operation === 'time.now');
  const scripts = activity.value.records.filter((record) => record.operation === 'scripts.run');

  const expectedInboxes = new Set([ctx.original.inboxID, joined.guest.inboxID]);

  const readInboxes = reads.map(
    (record) =>
      record.cause.find((cause) => cause.type === 'threads.thread' && expectedInboxes.has(cause.id))
        ?.id,
  );

  expect({
    count: reads.length,
    uniqueReads: new Set(reads.map((record) => record.id)).size,
    inboxes: new Set(readInboxes),
    scripts: scripts.length,
  }).toStrictEqual({
    count: 2,
    uniqueReads: 2,
    inboxes: expectedInboxes,
    scripts: 2,
  });
});

test('it stops a departing agent’s trigger across restart and rejoin while a peer’s trigger still fires', async () => {
  const ctx = await setupTest(['triggers_set']);
  const joined = await ctx.addGuest();

  const you = ctx.readNixie().you;
  const agentID = field.id('agents.agent').parse(joined.guest.agentID);
  const nextMinute = Math.ceil(ctx.clock.now() / 60_000) * 60_000 + 60_000;

  const buildTriggers = (named: string) =>
    [nextMinute, nextMinute + 180_000].map((atMs) => ({
      name: 'triggers_set',
      input: {
        when: { on: 'time.at', match: { at: new Date(atMs).toISOString().slice(0, 16) } },
        agentID: named,
      },
    }));

  ctx.scripted.push(
    { when: ctx.isOriginal, toolUses: buildTriggers(ctx.original.agentID).slice(1) },
    { ...ctx.silent, when: ctx.isOriginal },
    {
      when: ctx.isGuest,
      toolUses: buildTriggers(joined.guest.agentID),
    },
    { ...ctx.silent, when: ctx.isGuest },
  );

  await ctx.send('Watch for the two sampling times.', joined.membershipVersion);

  await waitFor(async () => {
    const waits = await you.act('threads.list-waits', {});

    const [guestTurns, originalTurns] = await Promise.all([
      ctx.readTurns(joined.guest.inboxID),
      ctx.readTurns(ctx.original.inboxID),
    ]);

    invariant(waits.kind === 'done', () => JSON.stringify(waits));

    expect(waits.value).toHaveLength(3);
    expect(guestTurns.at(-1)?.outcome).toBe('finished');
    expect(originalTurns.at(-1)?.outcome).toBe('finished');
  });

  ctx.scripted.push({ ...ctx.silent, when: ctx.isGuest });
  ctx.advanceClock(nextMinute + 5000 - ctx.clock.now());

  await waitFor(async () => {
    const turns = await ctx.readTurns(joined.guest.inboxID);

    expect(turns.map((turn) => turn.outcome)).toStrictEqual(['finished', 'finished']);
  });

  const removed = await ctx.removeGuest(joined.guest.membershipID);
  const waits = await you.act('threads.list-waits', {});

  expect(removed).toMatchObject({ kind: 'done' });

  invariant(waits.kind === 'done', () => JSON.stringify(waits));

  expect(waits.value).toHaveLength(1);

  await ctx.restart();

  const rejoined = await ctx.addGuest();

  const restarted = ctx.readNixie().you;

  const scheduled = await restarted.act('conversation.schedule', {
    agentID,
    message: 'Check the next sample rack.',
    when: { at: nextMinute + 180_000 },
  });

  invariant(scheduled.kind === 'done', () => JSON.stringify(scheduled));

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal }, { ...ctx.silent, when: ctx.isGuest });
  ctx.advanceClock(nextMinute + 185_000 - ctx.clock.now());

  await waitFor(async () => {
    const listed = await restarted.act('conversation.list', {});

    invariant(listed.kind === 'done');

    const opened = listed.value.items.find(
      (thread) => thread.subject === 'Check the next sample rack.',
    );

    expect(opened?.participants.map((member) => member.agentID)).toStrictEqual([agentID]);
    expect(ctx.scripted.requests).toHaveLength(7);
  });

  const page = await ctx.readThread();
  const originalTurns = await ctx.readTurns(ctx.original.inboxID);
  const rejoinedTurns = await ctx.readTurns(rejoined.guest.inboxID);

  expect(page.departedParticipants).toStrictEqual([joined.guest]);

  expect(page.messages.map((message) => message.text)).toStrictEqual([
    'Watch for the two sampling times.',
    expect.stringContaining('It is '),
    expect.stringContaining('It is '),
  ]);

  expect(originalTurns).toHaveLength(2);
  expect(rejoinedTurns).toStrictEqual([]);
});

test('it interrupts overlapping drafts at the canonical human and peer posts and never wakes for silence', async () => {
  const ctx = await setupTest(['threads_send']);
  const joined = await ctx.addGuest();

  const guest = joined.guest;

  const originalDraft = ctx.scripted.hold({
    text: 'Discarded original draft.',
    when: ctx.isOriginal,
  });

  const guestDraft = ctx.scripted.hold({ text: 'Discarded guest draft.', when: ctx.isGuest });

  const firstPost = await ctx.send('Choose a trail.', joined.membershipVersion);

  expect(firstPost).toMatchObject({ kind: 'done' });

  await Promise.all([originalDraft.entered, guestDraft.entered]);

  const nextDraft = ctx.scripted.hold({ text: 'Discarded by a peer.', when: ctx.isGuest });

  const keptDraft = ctx.scripted.hold({
    text: 'Take the path by the jetty.',
    when: ctx.isOriginal,
  });

  ctx.scripted.push(ctx.silent);

  const nixie = ctx.readNixie();

  const before = await nixie.host.readHeadSeq();
  const cut = await ctx.send('Choose a sheltered trail.', joined.membershipVersion);

  invariant(cut.kind === 'done', 'the second human post is stored');

  await Promise.all([nextDraft.entered, keptDraft.entered]);

  keptDraft.release();

  await waitFor(async () => {
    const turns = await ctx.readTurns(guest.inboxID);

    expect(
      turns.filter((turn) => turn.endedAtMs !== null).map((turn) => turn.outcome),
    ).toStrictEqual(['interrupted', 'interrupted', 'finished']);
  });

  const page = await ctx.readThread();

  const peerPost = page.messages.find((message) => message.text === 'Take the path by the jetty.');

  invariant(peerPost !== undefined, 'the peer post is public');

  const interrupted = [];

  for await (const event of nixie.you.follow(before, AbortSignal.timeout(2000))) {
    if (event.kind === 'agent.interrupt') {
      interrupted.push(event.clear['post']);
    }

    if (interrupted.length === 3) {
      break;
    }
  }

  expect(interrupted).toStrictEqual([
    { type: 'conversation.message', id: cut.value.messageID },
    { type: 'conversation.message', id: cut.value.messageID },
    { type: 'conversation.message', id: peerPost.messageID },
  ]);

  expect(peerPost.author).toStrictEqual({ kind: 'agent', agentID: ctx.original.agentID });
  expect(peerPost.recipientMembershipIDs).toStrictEqual([guest.membershipID]);

  expect(page.messages.map((message) => message.text)).toStrictEqual([
    'Choose a trail.',
    'Choose a sheltered trail.',
    'Take the path by the jetty.',
  ]);

  expect(ctx.scripted.requests).toHaveLength(5);

  const told = ctx.scripted.requests.find(ctx.isOriginal)?.messages;

  expect(JSON.stringify(told)).toContain(
    'Kestrel joined this thread. The other agent in this thread is Kestrel.',
  );
});

test('it stops the turn of every agent in a thread, and wakes none until you resume it', async () => {
  const ctx = await setupTest(['threads_send']);
  const joined = await ctx.addGuest();

  const you = ctx.readNixie().you;
  const originalDraft = ctx.scripted.hold({ text: 'Discarded weights.', when: ctx.isOriginal });
  const guestDraft = ctx.scripted.hold({ text: 'Discarded labels.', when: ctx.isGuest });

  await ctx.send('Weigh and label the seed trays.', joined.membershipVersion);
  await Promise.all([originalDraft.entered, guestDraft.entered]);

  // What the page does on Stop and on Resume.
  const holds = [
    { type: 'conversation.thread', id: ctx.threadID },
    { type: 'threads.thread', id: ctx.original.inboxID },
    { type: 'threads.thread', id: joined.guest.inboxID },
  ];

  for (const only of holds) {
    await you.act('kernel.pause', { only });
  }

  await you.act('conversation.stop', { threadID: ctx.threadID, sendIDs: [] });

  await waitFor(async () => {
    const turns = await Promise.all([
      ctx.readTurns(ctx.original.inboxID),
      ctx.readTurns(joined.guest.inboxID),
    ]);

    expect(turns.map((read) => read.map((turn) => turn.outcome))).toStrictEqual([
      ['interrupted'],
      ['interrupted'],
    ]);
  });

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal }, { ...ctx.silent, when: ctx.isGuest });

  await ctx.send('Weigh them again.', joined.membershipVersion);

  await waitForQuiet();

  const requestsWhileStopped = ctx.scripted.requests.length;

  for (const only of holds) {
    await you.act('kernel.resume', { only });
  }

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(4);
  });

  expect(requestsWhileStopped).toBe(2);
});

test.each([
  { title: 'both parts of a pause', held: ['conversation.thread', 'threads.thread'] },
  { title: 'the pause of its inbox alone', held: ['threads.thread'] },
  { title: 'the pause of its thread alone', held: ['conversation.thread'] },
  { title: 'a pause pressed twice', held: ['conversation.thread', 'conversation.thread'] },
] as const)('it wakes the original agent again when you resume after $title', async (row) => {
  const ctx = await setupTest([]);

  const you = ctx.readNixie().you;

  const ids = {
    'conversation.thread': ctx.threadID,
    'threads.thread': ctx.original.inboxID,
  };

  for (const type of row.held) {
    await you.act('kernel.pause', { only: { type, id: ids[type] } });
  }

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal });

  await ctx.send('Weigh the seed trays.', 1);

  await waitForQuiet();

  const requestsWhilePaused = ctx.scripted.requests.length;

  // What the page does on Resume.
  const thread = await you.act('kernel.resume', {
    only: { type: 'conversation.thread', id: ctx.threadID },
  });

  const inbox = await you.act('kernel.resume', {
    only: { type: 'threads.thread', id: ctx.original.inboxID },
  });

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(1);
  });

  expect({ thread: thread.kind, inbox: inbox.kind, requestsWhilePaused }).toStrictEqual({
    thread: 'done',
    inbox: 'done',
    requestsWhilePaused: 0,
  });
});

test("it posts each trigger's note once to current agents, leaves drafts running and avoids replay after restart", async () => {
  const ctx = await setupTest([]);
  const leaving = await ctx.addGuest();

  const nixie = ctx.readNixie();
  const nowMs = ctx.clock.now();

  const sooner = await nixie.you.act('threads.wait', {
    threadID: ctx.threadID,
    note: 'Check the clay tiles.',
    when: { on: 'time.at', match: { at: nowMs + 60_000 } },
  });

  const later = await nixie.you.act('threads.wait', {
    threadID: ctx.threadID,
    note: 'Count the fired tiles.',
    when: { on: 'time.at', match: { at: nowMs + 120_000 } },
  });

  invariant(sooner.kind === 'done' && later.kind === 'done');

  const stayingName = 'Alder';

  const created = await nixie.you.act('agents.create', {
    name: stayingName,
    tools: ['notebook_write'],
  });

  invariant(created.kind === 'done');

  const joined = await nixie.you.act('conversation.add-agent', {
    threadID: ctx.threadID,
    agentID: created.value.agentID,
  });

  invariant(joined.kind === 'done');

  const thread = await ctx.readThread();

  const staying = thread.thread.participants.find(
    (participant) => participant.membershipID === joined.value.membershipID,
  );

  invariant(staying !== undefined);

  const removed = await ctx.removeGuest(leaving.guest.membershipID);

  invariant(removed.kind === 'done');

  const isStaying = (request: ModelRequest) => request.system.includes(`You are ${stayingName}.`);
  const isOriginal = (request: ModelRequest) => !isStaying(request) && !ctx.isGuest(request);
  const draft = ctx.scripted.hold({ ...ctx.silent, when: isOriginal });

  ctx.scripted.push(
    { ...ctx.silent, when: isStaying },
    { ...ctx.silent, when: isStaying },
    { ...ctx.silent, when: isOriginal },
  );

  const opened = await ctx.send('Start the kiln log.', removed.value.membershipVersion);

  invariant(opened.kind === 'done');

  await draft.entered;

  await waitFor(async () => {
    const turns = await ctx.readTurns(staying.inboxID);

    expect(turns.map((turn) => turn.outcome)).toStrictEqual(['finished']);
  });

  ctx.advanceClock(60_000);

  const posted = await waitFor(async () => {
    const history = await ctx.readThread();

    const note = history.messages.find((message) => message.author.kind === 'feature');

    invariant(note !== undefined, 'the timer posts its note');

    return note;
  });

  const recipients = [ctx.original.membershipID, staying.membershipID].toSorted();

  expect(posted.recipientMembershipIDs.toSorted()).toStrictEqual(recipients);

  await waitFor(async () => {
    expect(ctx.scripted.requests).toHaveLength(3);

    const turns = await ctx.readTurns(staying.inboxID);

    expect(turns.map((turn) => turn.outcome)).toStrictEqual(['finished', 'finished']);
  });

  const drafting = await ctx.readTurns(ctx.original.inboxID);

  expect(drafting.map((turn) => turn.endedAtMs)).toStrictEqual([null]);

  draft.release();

  await waitFor(async () => {
    expect(ctx.scripted.requests).toHaveLength(4);

    const turns = await ctx.readTurns(ctx.original.inboxID);

    expect(turns.map((turn) => turn.outcome)).toStrictEqual(['finished', 'finished']);
  });

  await ctx.restart();

  ctx.scripted.push(
    {
      when: isOriginal,
      toolUses: [
        { name: 'notebook_write', input: { title: 'Kiln tally', body: 'Count the fired tiles.' } },
      ],
    },
    {
      when: isStaying,
      toolUses: [
        { name: 'notebook_write', input: { title: 'Rack tally', body: 'Count the fired tiles.' } },
      ],
    },
    { ...ctx.silent, when: isOriginal },
    { ...ctx.silent, when: isStaying },
  );

  ctx.advanceClock(60_000);

  await waitFor(async () => {
    expect(ctx.scripted.requests).toHaveLength(8);

    const originalTurns = await ctx.readTurns(ctx.original.inboxID);
    const stayingTurns = await ctx.readTurns(staying.inboxID);

    expect(originalTurns.map((turn) => turn.outcome)).toStrictEqual([
      'finished',
      'finished',
      'finished',
    ]);

    expect(stayingTurns.map((turn) => turn.outcome)).toStrictEqual([
      'finished',
      'finished',
      'finished',
    ]);
  });

  const history = await ctx.readThread();

  const notes = history.messages
    .filter((message) => message.author.kind === 'feature')
    .map((message) => ({
      text: message.text,
      recipients: message.recipientMembershipIDs.toSorted(),
    }));

  const noteRequests = ctx.scripted.requests.slice(2).flatMap((request) => {
    const message = request.messages.at(-1);

    return message?.role === 'user'
      ? [
          {
            agentID: isOriginal(request) ? ctx.original.agentID : staying.agentID,
            text: message.text,
          },
        ]
      : [];
  });

  const notebook = await ctx.readNixie().you.act('notebook.list', {});

  invariant(notebook.kind === 'done');

  expect({
    notes,
    written: notebook.value.notes.map((note) => note.title).toSorted(),
    firstRequests: noteRequests.slice(0, 2),
    laterRequests: noteRequests.slice(2),
    departedTurns: await ctx.readTurns(leaving.guest.inboxID),
  }).toStrictEqual({
    notes: [
      { text: expect.stringContaining('Check the clay tiles.'), recipients },
      { text: expect.stringContaining('Count the fired tiles.'), recipients },
    ],
    written: ['Kiln tally', 'Rack tally'],
    firstRequests: [
      { agentID: staying.agentID, text: expect.stringContaining('Check the clay tiles.') },
      { agentID: ctx.original.agentID, text: expect.stringContaining('Check the clay tiles.') },
    ],
    laterRequests: expect.arrayContaining([
      { agentID: staying.agentID, text: expect.stringContaining('Count the fired tiles.') },
      { agentID: ctx.original.agentID, text: expect.stringContaining('Count the fired tiles.') },
    ]),
    departedTurns: [],
  });
});

test('it excludes a rejoined agent from an existing draft and refuses a stale composer version', async () => {
  const ctx = await setupTest([]);
  const first = await ctx.addGuest();

  const draft = ctx.scripted.hold({
    text: 'The lookout is open.',
    when: ctx.isOriginal,
  });

  ctx.scripted.push({ ...ctx.silent, when: ctx.isGuest });

  const post = await ctx.send('Check the lookout.', first.membershipVersion);

  expect(post).toMatchObject({ kind: 'done' });

  await draft.entered;

  await waitFor(async () => {
    const turns = await ctx.readTurns(first.guest.inboxID);

    expect(turns.at(-1)?.outcome).toBe('finished');
  });

  const removed = await ctx.removeGuest(first.guest.membershipID);

  expect(removed).toMatchObject({ kind: 'done' });

  const second = await ctx.addGuest();
  const stale = await ctx.send('Stale text.', first.membershipVersion);

  expect(second.guest.inboxID).not.toBe(first.guest.inboxID);

  expect(stale).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'membership-changed', membershipVersion: second.membershipVersion },
  });

  draft.release();

  await waitFor(async () => {
    const page = await ctx.readThread();

    expect(page.messages.map((message) => message.text)).toStrictEqual([
      'Check the lookout.',
      'The lookout is open.',
    ]);
  });

  const page = await ctx.readThread();

  const reply = page.messages.at(-1);

  const turns = await ctx.readTurns(second.guest.inboxID);

  expect(reply?.recipientMembershipIDs).toStrictEqual([]);
  expect(turns).toStrictEqual([]);
  expect(ctx.scripted.requests).toHaveLength(2);
});

test('it shares a real attachment by reference without waking the guest or sharing other history', async () => {
  const ctx = await setupTest([]);

  const nixie = ctx.readNixie();

  const bytes = await encodeTestPicture({ width: 8, height: 8 }, 'png');

  const upload = await nixie.you.act('files.upload', {
    mediaType: 'image/png',
    bytes: bytes.length,
  });

  invariant(upload.kind === 'done', 'the trail sketch was uploaded');

  await nixie.files.writeUpload(upload.value.file, { name: 'trail.png', bytes });

  ctx.scripted.push(ctx.silent, ctx.silent);

  const shared = await nixie.you.act('conversation.send', {
    threadID: ctx.threadID,
    membershipVersion: 1,
    message: 'Here is the trail sketch.',
    files: [upload.value.file],
  });

  invariant(shared.kind === 'done', 'the trail sketch was posted');

  await waitFor(async () => {
    const turns = await ctx.readTurns(ctx.original.inboxID);

    expect(turns.at(-1)?.outcome).toBe('finished');
  });

  const unshared = await ctx.send('The bridge code is hazel.', 1);

  expect(unshared).toMatchObject({ kind: 'done' });

  await waitFor(async () => {
    const turns = await ctx.readTurns(ctx.original.inboxID);

    const ended = turns.filter((turn) => turn.endedAtMs !== null);

    expect(ended).toHaveLength(2);
  });

  const joined = await ctx.addGuest([shared.value.messageID]);
  const guestTurns = await ctx.readTurns(joined.guest.inboxID);

  expect(ctx.scripted.requests).toHaveLength(2);
  expect(guestTurns).toStrictEqual([]);

  ctx.scripted.push(ctx.silent, ctx.silent);

  const post = await ctx.send('What route do you suggest?', joined.membershipVersion);

  expect(post).toMatchObject({ kind: 'done' });

  const guestRequest = await waitFor(() => {
    const found = ctx.scripted.requests.find(ctx.isGuest);

    invariant(found !== undefined, 'the guest sent a request');

    return JSON.stringify(found.messages);
  });

  const rendered = await new Bun.Image(bytes).png().toBase64();

  const page = await ctx.readThread();

  expect(guestRequest).toContain('Here is the trail sketch.');
  expect(guestRequest).toContain(rendered);
  expect(guestRequest).not.toContain('The bridge code is hazel.');

  expect(
    page.messages.find((message) => message.messageID === shared.value.messageID)
      ?.recipientMembershipIDs,
  ).toStrictEqual([ctx.original.membershipID]);
});

test('it approves only the original action after restart while the peer keeps its separate card and grant', async () => {
  const ctx = await setupTest(['skills_write']);
  const joined = await ctx.addGuest();

  const guest = joined.guest;

  const rule = await ctx.readNixie().you.act('rules.change', {
    kind: 'write',
    body: { name: 'Ask before changing a skill', ruling: 'ask', effects: ['skills.write'] },
  });

  expect(rule).toMatchObject({ kind: 'done' });

  ctx.scripted.push(
    {
      when: ctx.isOriginal,
      toolUses: [
        {
          name: 'skills_write',
          input: {
            name: 'canoes',
            files: [
              {
                path: 'SKILL.md',
                text: '---\nname: canoes\ndescription: Secures the canoe.\n---\nCheck canoe straps.',
              },
            ],
          },
        },
      ],
    },
    {
      when: (request) =>
        ctx.isGuest(request) && request.tools.some((tool) => tool.name === 'skills_write'),
      toolUses: [
        {
          name: 'skills_write',
          input: {
            name: 'paddles',
            files: [
              {
                path: 'SKILL.md',
                text: '---\nname: paddles\ndescription: Checks the paddle.\n---\nInspect paddle blades.',
              },
            ],
          },
        },
      ],
    },
    ctx.silent,
    ctx.silent,
  );

  const post = await ctx.send('Write the two equipment notes.', joined.membershipVersion);

  expect(post).toMatchObject({ kind: 'done' });

  const questions = await waitFor(
    async () => {
      const cards = await ctx.readOpenQuestions();

      expect(cards).toHaveLength(2);

      return cards;
    },
    {
      timeoutMs: 2000,
      label: 'each agent has a card',
    },
  );

  const originalCard = questions.find((card) => card.actorID === getTestAgent(ctx.readNixie()).id);
  const guestCard = questions.find((card) => card.actorID !== getTestAgent(ctx.readNixie()).id);

  invariant(
    originalCard?.description.kind === 'drawn' && guestCard !== undefined,
    'both actors have a card',
  );

  expect(originalCard.cause).toContainEqual({
    type: 'conversation.membership',
    id: ctx.original.membershipID,
  });

  expect(guestCard.cause).toContainEqual({
    type: 'conversation.membership',
    id: guest.membershipID,
  });

  expect(guestCard.cause.some((cause) => cause.type === 'agents.lifetime')).toBeTrue();

  await ctx.restart();

  const afterRestart = await ctx.readOpenQuestions();

  expect(afterRestart.map((card) => card.actionID).toSorted()).toStrictEqual(
    questions.map((card) => card.actionID).toSorted(),
  );

  ctx.scripted.push(ctx.silent);

  const answered = await ctx.readNixie().you.act('kernel.answer', {
    choice: 'approve',
    questionID: originalCard.id,
    seenDescriptionVersion: originalCard.description.version,
  });

  expect(answered).toMatchObject({ kind: 'done' });

  await waitFor(
    async () => {
      const skill = await ctx.readNixie().you.act('skills.read', { name: 'canoes' });

      expect(skill).toMatchObject({
        kind: 'done',
        value: { kind: 'skill', text: expect.stringContaining('Check canoe straps.') },
      });
    },
    { timeoutMs: 2000, label: 'the approved skill exists' },
  );

  const stillOpen = await ctx.readOpenQuestions();
  const turns = await ctx.readTurns(guest.inboxID);
  const page = await ctx.readThread();
  const preview = await ctx.readRemovalPreview(guest.membershipID);

  expect(stillOpen.map((card) => card.actionID)).toStrictEqual([guestCard.actionID]);

  expect(turns.flatMap((turn) => turn.tools).map((tool) => tool.actionID)).toStrictEqual([
    guestCard.actionID,
  ]);

  expect(page.messages.map((message) => message.text)).toStrictEqual([
    'Write the two equipment notes.',
  ]);

  expect(preview).toMatchObject({ kind: 'done', value: { pendingActions: 1 } });

  const removed = await ctx.removeGuest(guest.membershipID);
  const open = await ctx.readOpenQuestions();
  const withdrawn = await ctx.readNixie().you.act('kernel.questions', { state: 'withdrawn' });

  expect(removed).toMatchObject({ kind: 'done' });
  expect(open).toStrictEqual([]);

  expect(withdrawn).toMatchObject({
    kind: 'done',
    value: [expect.objectContaining({ actionID: guestCard.actionID })],
  });
});

test.each([
  { sender: 'the user', send: 'postAsUser', words: 'Leave the funnel in the top drawer.' },
  { sender: 'an agent', send: 'postAsAgent', words: 'The hand drill is in the cupboard.' },
] as const)(
  'it erases a delivery from $sender in both histories and model lookups',
  async (fixture) => {
    const words = fixture.words;

    const ctx = await setupTest([]);
    const origin = await ctx.you.act('conversation.create-thread', { message: 'Workshop notes' });

    invariant(origin.kind === 'done');

    const originThreadID = field.id('conversation.thread').parse(origin.value.threadID);

    const originHistory = await ctx.you.act('conversation.read-thread', {
      threadID: originThreadID,
    });

    invariant(originHistory.kind === 'done');

    const inboxID = originHistory.value.thread.participants[0]?.inboxID;

    invariant(inboxID !== undefined);

    const sentAtSeq = await ctx.readNixie().host.readHeadSeq();

    await ctx[fixture.send](inboxID, ctx.threadID, words);

    const deliveryID = await ctx.readDeliveryID(sentAtSeq);

    const canonicalBefore = await ctx.you.act('conversation.read-thread', {
      threadID: ctx.threadID,
    });

    invariant(canonicalBefore.kind === 'done');

    const canonicalID = canonicalBefore.value.messages.find(
      (message) => message.text === words,
    )?.messageID;

    invariant(canonicalID !== undefined);

    const canonicalMessageID = field.id('conversation.message').parse(canonicalID);

    invariant(deliveryID !== canonicalID);

    const readingAgent = ctx.asAgent(inboxID);
    const query = { threadID: ctx.threadID, messageID: canonicalMessageID };
    const logQuery = { messageID: canonicalMessageID };

    const before = await readingAgent.actByName('conversation.history', query);
    const logBefore = await readingAgent.actByName('threads.read', logQuery);

    invariant(
      JSON.stringify(before).includes(words) && JSON.stringify(logBefore).includes(words),
      () => JSON.stringify({ before, logBefore }),
    );

    const forget = await ctx.you.act('conversation.forget', { messageID: deliveryID });

    const [canonicalAfter, historyAfter, logAfter] = await Promise.all([
      ctx.you.act('conversation.read-thread', { threadID: ctx.threadID }),
      readingAgent.actByName('conversation.history', query),
      readingAgent.actByName('threads.read', logQuery),
    ]);

    invariant(canonicalAfter.kind === 'done');

    expect({
      forget: forget.kind,
      canonical: canonicalAfter.value.messages.find((message) => message.messageID === canonicalID)
        ?.text,
      history: historyAfter.kind,
      log: logAfter.kind,
      exposesWords: JSON.stringify([historyAfter, logAfter]).includes(words),
    }).toStrictEqual({
      forget: 'done',
      canonical: null,
      history: 'done',
      log: 'done',
      exposesWords: false,
    });
  },
);

test('it renders a model text block for a post from another thread and keeps the owner’s pasted spans', async () => {
  const ctx = await setupTest([]);
  const read = await ctx.you.act('conversation.read-thread', { threadID: ctx.threadID });

  invariant(read.kind === 'done');

  const [reader] = read.value.thread.participants;

  invariant(reader !== undefined);

  const settledOpening = 'The board lists a spare latch.';

  ctx.scripted.push({ toolUses: [{ name: 'turn_end_silently', input: {} }] });

  const opened = await ctx.you.act('conversation.create-thread', {
    message: settledOpening,
    pasted: [{ start: 18, end: 29, source: 'pasted' }],
  });

  invariant(opened.kind === 'done');

  const target = field.id('conversation.thread').parse(opened.value.threadID);

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(1);
  });

  const peerWords = 'The brass latch fits the side gate.';

  ctx.scripted.push({
    when: (request) => JSON.stringify(request.messages).includes(settledOpening),
    toolUses: [{ name: 'turn_end_silently', input: {} }],
  });

  await ctx.postAsAgent(reader.inboxID, target, peerWords);

  const lookup = 'Read the latch discussion.';

  ctx.scripted.push(
    {
      when: (request) => JSON.stringify(request.messages).includes(lookup),
      toolUses: [
        { name: 'threads_read', input: { threadID: target } },
        { name: 'log_read', input: { threadID: target, include: ['user', 'others'] } },
      ],
    },
    {
      when: (request) => JSON.stringify(request.messages).includes(lookup),
      text: 'Read it.',
    },
  );

  await ctx.you.act('conversation.send', {
    threadID: ctx.threadID,
    membershipVersion: 1,
    message: lookup,
  });

  const rendered = await waitFor(() => {
    const messages = ctx.scripted.requests.flatMap((request) => request.messages);

    const history = messages.findLast(
      (message) => message.role === 'result' && message.name === 'threads_read',
    );

    const log = messages.findLast(
      (message) => message.role === 'result' && message.name === 'log_read',
    );

    invariant(history?.role === 'result' && log?.role === 'result');

    return { history: history.text, log: log.text };
  });

  const peerBlock = /<model-text[^>]*>[^<]*The brass latch fits the side gate\.<\/model-text/u;
  const ownerBlock = /<model-text[^>]*>[^<]*The board lists a spare latch\.<\/model-text/u;

  expect(rendered.history).toMatch(peerBlock);
  expect(rendered.log).toMatch(peerBlock);
  expect(rendered.history).not.toMatch(ownerBlock);
  expect(rendered.history).toContain('"source":"pasted"');
});

test('it names each message by the same short ID when an agent reads a thread or the log', async () => {
  const ctx = await setupTest([]);

  ctx.scripted.push({ text: 'Two of them.' });

  await ctx.send('How many oars are left?', 1);

  const answered = await waitFor(async () => {
    const read = await ctx.readThread();

    expect(read.messages).toHaveLength(2);

    return read;
  });

  const [question] = answered.messages;

  invariant(question !== undefined);

  ctx.scripted.push(
    {
      toolUses: [
        { name: 'threads_read', input: { threadID: ctx.threadID } },
        { name: 'log_read', input: { threadID: ctx.threadID, include: ['user'] } },
      ],
    },
    { text: 'Quite sure.' },
  );

  await ctx.you.act('conversation.send', {
    threadID: ctx.threadID,
    membershipVersion: 1,
    message: 'Are you sure?',
    replyTo: field.id('conversation.message').parse(question.messageID),
  });

  const shown = await waitFor(() => {
    const messages = ctx.scripted.requests.flatMap((request) => request.messages);

    // Marked words follow the JSON on lines of their own.
    const readResult = (tool: string): unknown => {
      const result = messages.findLast((one) => one.role === 'result' && one.name === tool);

      invariant(result?.role === 'result', `the model received a result for ${tool}`);

      return JSON.parse(result.text.split('\n')[0] ?? '');
    };

    return { thread: readResult('threads_read'), log: readResult('log_read') };
  });

  const asked = await ctx.readNixie().host.shortIDs.readShortID({
    type: 'conversation.message',
    id: question.messageID,
  });

  expect(shown).toStrictEqual({
    thread: {
      items: [
        expect.objectContaining({ text: 'Good morning.' }),
        expect.objectContaining({ messageID: asked, text: 'How many oars are left?' }),
        expect.objectContaining({
          messageID: expect.stringMatching(/^cvm_/u),
          sourceMessageID: expect.stringMatching(/^msg_/u),
        }),
        expect.objectContaining({ replyTo: asked, text: 'Are you sure?' }),
      ],
      next: null,
    },
    log: {
      entries: [
        expect.objectContaining({ text: 'Good morning.' }),
        expect.objectContaining({ messageID: asked, text: 'How many oars are left?' }),
        expect.objectContaining({ text: 'Are you sure?' }),
      ],
      next: null,
    },
  });
});

test('it keeps an agent’s transcript as other agents join, are renamed and leave, and tells it of each', async () => {
  const ctx = await setupTest([]);

  const work = {
    toolUses: [{ name: 'notebook_write', input: { title: 'Kiln tally', body: 'Four tiles.' } }],
    when: ctx.isOriginal,
  };

  const quietOriginal = { ...ctx.silent, when: ctx.isOriginal };
  const quietGuest = { ...ctx.silent, when: ctx.isGuest };
  const readKept = () => ctx.scripted.requests.filter(ctx.isOriginal);

  const waitForRequests = (count: number) =>
    waitFor(async () => {
      const turns = await ctx.readTurns(ctx.original.inboxID);

      expect(readKept()).toHaveLength(count);
      expect(turns.every((turn) => turn.endedAtMs !== null)).toBe(true);
    });

  ctx.scripted.push(work, quietOriginal);

  const alone = await ctx.readThread();

  await ctx.send('Count the tiles.', alone.thread.membershipVersion);

  await waitForRequests(2);

  const joined = await ctx.addGuest();

  ctx.scripted.push(quietOriginal, quietGuest);

  await ctx.send('Kestrel is here to help.', joined.membershipVersion);

  await waitForRequests(3);

  const renamed = await ctx.readNixie().you.act('agents.edit', {
    agentID: ctx.guestID,
    name: 'Merlin',
  });

  invariant(renamed.kind === 'done', () => JSON.stringify(renamed));

  const quietRenamed = {
    ...ctx.silent,
    when: (request: ModelRequest) => request.system.includes('You are Merlin.'),
  };

  ctx.scripted.push(
    { ...ctx.silent, when: (request) => !quietRenamed.when(request) },
    quietRenamed,
  );

  await ctx.send('Your helper has another name.', joined.membershipVersion);

  await waitFor(() => {
    expect(ctx.scripted.requests.filter(quietRenamed.when)).toHaveLength(1);
  });

  const removed = await ctx.removeGuest(joined.guest.membershipID);

  invariant(removed.kind === 'done', () => JSON.stringify(removed));

  ctx.scripted.push(ctx.silent);

  await ctx.send('Carry on alone.', removed.value.membershipVersion);

  const requests = await waitFor(() => {
    const kept = readKept().filter((request) => !quietRenamed.when(request));

    expect(kept).toHaveLength(5);

    return kept;
  });

  const later = requests.slice(1);

  // The part of each request that the one before it sent, which the provider's cache holds.
  const starts = later.map((request, index) => ({
    system: request.system,
    tools: request.tools,
    cacheKey: request.cacheKey,
    messages: request.messages.slice(0, requests[index]?.messages.length),
  }));

  const told = requests.map((request) => {
    const text = request.messages.flatMap((message) =>
      message.role === 'user' ? [message.text] : [],
    );

    return [...text.join('\n').matchAll(/ · (?<line>[^\n]*(?:Kestrel|Merlin)[^\n]*)$/gmu)].map(
      (match) => match.groups?.['line'],
    );
  });

  const guestStart = ctx.scripted.requests.find(ctx.isGuest)?.messages.at(0);
  const joinedLine = 'Kestrel joined this thread. The other agent in this thread is Kestrel.';
  const renamedLine = 'Kestrel is now called Merlin.';
  const leftLine = 'Merlin left this thread. No other agents are in this thread.';

  expect({ starts, told, guestStart }).toStrictEqual({
    starts: requests.slice(0, -1).map((request) => ({
      system: request.system,
      tools: request.tools,
      cacheKey: request.cacheKey,
      messages: [...request.messages],
    })),
    told: [[], [], [joinedLine], [joinedLine, renamedLine], [joinedLine, renamedLine, leftLine]],
    guestStart: {
      role: 'user',
      text: expect.stringContaining('The other agent in this thread is the assistant.'),
    },
  });
});

test('it tells the others that an agent left and joined again between their turns', async () => {
  const ctx = await setupTest([]);
  const joined = await ctx.addGuest();

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal }, { ...ctx.silent, when: ctx.isGuest });

  await ctx.send('Kestrel is here to help.', joined.membershipVersion);

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(2);
  });

  const removed = await ctx.removeGuest(joined.guest.membershipID);

  invariant(removed.kind === 'done', () => JSON.stringify(removed));

  const rejoined = await ctx.addGuest();

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal }, { ...ctx.silent, when: ctx.isGuest });

  await ctx.send('Kestrel is back.', rejoined.membershipVersion);

  const [first, second] = await waitFor(() => {
    const kept = ctx.scripted.requests.filter(ctx.isOriginal);

    expect(kept).toHaveLength(2);

    return kept;
  });

  invariant(first !== undefined && second !== undefined);

  const added = second.messages
    .slice(first.messages.length)
    .flatMap((message) => (message.role === 'user' ? [message.text] : []));

  expect({
    system: second.system,
    messages: second.messages.slice(0, first.messages.length),
  }).toStrictEqual({ system: first.system, messages: [...first.messages] });

  expect(added.join('\n')).toContain(
    'Kestrel left this thread and joined again, without what it read here before.',
  );
});

test('it names the agent that wrote a reply to the other agents', async () => {
  const ctx = await setupTest([]);
  const joined = await ctx.addGuest();

  ctx.scripted.push(
    { ...ctx.silent, when: ctx.isOriginal },
    { text: 'The egret stayed.', when: ctx.isGuest },
    { ...ctx.silent, when: ctx.isOriginal },
  );

  await ctx.send('Which bird stayed?', joined.membershipVersion);

  const heard = await waitFor(() => {
    const words = ctx.scripted.requests
      .filter(ctx.isOriginal)
      .flatMap((request) => request.messages)
      .flatMap((message) => (message.role === 'user' ? [message.text] : []))
      .find((text) => text.includes('The egret stayed.'));

    expect(words).toBeString();

    return words;
  });

  expect(heard).toMatch(/From agent .*Kestrel.*The egret stayed\./su);
});

test('it tells the others that an agent left once you retire it', async () => {
  const ctx = await setupTest([]);
  const joined = await ctx.addGuest();

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal }, { ...ctx.silent, when: ctx.isGuest });

  await ctx.send('Kestrel is here to help.', joined.membershipVersion);

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(2);
  });

  const retired = await ctx.readNixie().you.act('agents.retire', { agentID: ctx.guestID });

  invariant(retired.kind === 'done', () => JSON.stringify(retired));

  ctx.scripted.push(ctx.silent);

  await ctx.send('Carry on alone.', joined.membershipVersion);

  const last = await waitFor(() => {
    const request = ctx.scripted.requests.at(2);

    invariant(request !== undefined, 'the assistant hears of the message');

    return request;
  });

  const text = last.messages.flatMap((message) => (message.role === 'user' ? [message.text] : []));

  expect(text.join('\n')).toContain(
    'Kestrel left this thread. No other agents are in this thread.',
  );
});

test('it tells an agent with memory and no memory tool that it can read memory', async () => {
  const ctx = await setupTest([]);
  const joined = await ctx.addGuest();

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal }, { ...ctx.silent, when: ctx.isGuest });

  await ctx.send('Kestrel is here to help.', joined.membershipVersion);

  const request = await waitFor(() => {
    const found = ctx.scripted.requests.find(ctx.isGuest);

    invariant(found !== undefined, 'the guest hears the message');

    return found;
  });

  expect(request.system).toContain(
    'You are Kestrel. You can read memory. Your memories, notes and moments are your own, unless they are marked system, which every agent sees.',
  );
});

test('it gives a heartbeat to every agent in a thread', async () => {
  const ctx = await setupTest([], { isClockStill: true });
  const joined = await ctx.addGuest();

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal }, { ...ctx.silent, when: ctx.isGuest });

  await ctx.send('The loom needs a new belt.', joined.membershipVersion);

  await waitFor(async () => {
    const turns = await Promise.all([
      ctx.readTurns(ctx.original.inboxID),
      ctx.readTurns(joined.guest.inboxID),
    ]);

    expect(turns.map((all) => all.map((turn) => turn.outcome))).toStrictEqual([
      ['finished'],
      ['finished'],
    ]);
  });

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal }, { ...ctx.silent, when: ctx.isGuest });

  await ctx.setHeartbeat(ctx.threadID, 60);

  ctx.advanceClock(3_600_000);

  const woken = await waitFor(() => {
    const requests = ctx.scripted.requests.slice(2);

    expect(requests).toHaveLength(2);

    return requests;
  });

  expect({
    guests: woken.filter((request) => ctx.isGuest(request)).length,
    originals: woken.filter((request) => ctx.isOriginal(request)).length,
    words: woken.map((request) => JSON.stringify(request.messages.at(-1))),
  }).toStrictEqual({
    guests: 1,
    originals: 1,
    words: [expect.stringContaining('heartbeat'), expect.stringContaining('heartbeat')],
  });
});

test('it gives the heartbeat to the agent that stays once the first one leaves', async () => {
  const ctx = await setupTest([], { isClockStill: true });
  const joined = await ctx.addGuest();
  const removed = await ctx.removeGuest(ctx.original.membershipID);

  invariant(removed.kind === 'done', () => JSON.stringify(removed));

  ctx.scripted.push(ctx.silent);

  await ctx.send('The loom needs a new belt.', removed.value.membershipVersion);

  await waitFor(async () => {
    const turns = await ctx.readTurns(joined.guest.inboxID);

    expect(turns.map((turn) => turn.outcome)).toStrictEqual(['finished']);
  });

  ctx.scripted.push(ctx.silent);

  await ctx.setHeartbeat(ctx.threadID, 60);

  ctx.advanceClock(3_600_000);

  await waitFor(async () => {
    const turns = await ctx.readTurns(joined.guest.inboxID);

    expect(turns.map((turn) => turn.outcome)).toStrictEqual(['finished', 'finished']);
  });

  const left = await ctx.readTurns(ctx.original.inboxID);

  expect(left).toStrictEqual([]);
});

test('it wakes every agent in a thread once it goes quiet, whichever one set the trigger', async () => {
  const ctx = await setupTest(['triggers_set'], {
    isClockStill: true,
    startAtMs: Date.parse('2027-03-02T23:00:00Z'),
  });

  const joined = await ctx.addGuest();

  ctx.scripted.push(
    { ...ctx.silent, when: ctx.isOriginal },
    { when: ctx.isGuest, toolUses: [{ name: 'triggers_set', input: { when: ctx.quietNight } }] },
    { ...ctx.silent, when: ctx.isGuest },
  );

  await ctx.send('Sort the yarn tonight.', joined.membershipVersion);

  const readOutcomes = async () => {
    const turns = await Promise.all([
      ctx.readTurns(ctx.original.inboxID),
      ctx.readTurns(joined.guest.inboxID),
    ]);

    return turns.map((all) => all.map((turn) => turn.outcome));
  };

  await waitFor(async () => {
    const outcomes = await readOutcomes();

    expect(outcomes).toStrictEqual([['finished'], ['finished']]);
  });

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal }, { ...ctx.silent, when: ctx.isGuest });
  ctx.advanceClock(2 * 3_600_000);

  await waitFor(async () => {
    const outcomes = await readOutcomes();

    expect(outcomes).toStrictEqual([
      ['finished', 'finished'],
      ['finished', 'finished'],
    ]);
  });

  const page = await ctx.readThread();

  expect(page.messages.map((message) => message.text)).toStrictEqual([
    'Sort the yarn tonight.',
    expect.stringContaining('Every thread has been quiet since'),
  ]);
});

test.each([
  {
    how: 'leaves',
    end: (ctx: Awaited<ReturnType<typeof setupTest>>, membershipID: string) =>
      ctx.removeGuest(membershipID),
  },
  {
    how: 'is retired',
    end: (ctx: Awaited<ReturnType<typeof setupTest>>) =>
      ctx.readNixie().you.act('agents.retire', { agentID: ctx.guestID }),
  },
])(
  'it keeps the quiet trigger for the agents that stay once the one that set it $how',
  async (row) => {
    const ctx = await setupTest(['triggers_set'], {
      isClockStill: true,
      startAtMs: Date.parse('2027-03-02T23:00:00Z'),
    });

    const joined = await ctx.addGuest();

    ctx.scripted.push(
      { ...ctx.silent, when: ctx.isOriginal },
      { when: ctx.isGuest, toolUses: [{ name: 'triggers_set', input: { when: ctx.quietNight } }] },
      { ...ctx.silent, when: ctx.isGuest },
    );

    await ctx.send('Sort the yarn tonight.', joined.membershipVersion);

    await waitFor(async () => {
      const turns = await ctx.readTurns(joined.guest.inboxID);

      expect(turns.map((turn) => turn.outcome)).toStrictEqual(['finished']);
    });

    const ended = await row.end(ctx, joined.guest.membershipID);

    expect(ended.kind).toBe('done');

    ctx.scripted.push(ctx.silent);
    ctx.advanceClock(2 * 3_600_000);

    await waitFor(async () => {
      const turns = await ctx.readTurns(ctx.original.inboxID);

      expect(turns.map((turn) => turn.outcome)).toStrictEqual(['finished', 'finished']);
    });

    const guestTurns = await ctx.readTurns(joined.guest.inboxID);

    expect(guestTurns).toHaveLength(1);
  },
);

test('it counts a message to the agent that took over as activity in the thread', async () => {
  const ctx = await setupTest([], {
    isClockStill: true,
    startAtMs: Date.parse('2027-03-02T23:00:00Z'),
  });

  const joined = await ctx.addGuest();
  const removed = await ctx.removeGuest(ctx.original.membershipID);

  invariant(removed.kind === 'done', () => JSON.stringify(removed));

  const set = await ctx.readNixie().you.act('threads.wait', {
    threadID: ctx.threadID,
    when: ctx.quietNight,
  });

  invariant(set.kind === 'done', () => JSON.stringify(set));

  ctx.advanceClock(110 * 60_000);
  ctx.scripted.push(ctx.silent);

  await ctx.send('Still winding yarn.', removed.value.membershipVersion);

  const readOutcomes = async () => {
    const turns = await ctx.readTurns(joined.guest.inboxID);

    return turns.map((turn) => turn.outcome);
  };

  await waitFor(async () => {
    const outcomes = await readOutcomes();

    expect(outcomes).toStrictEqual(['finished']);
  });

  const askedAtMs = ctx.clock.now();

  ctx.scripted.push(ctx.silent);
  ctx.advanceClock(20 * 60_000);

  await waitForQuiet();

  const early = await readOutcomes();

  ctx.advanceClock(10 * 60_000);

  await waitFor(async () => {
    const outcomes = await readOutcomes();

    expect(outcomes).toStrictEqual(['finished', 'finished']);
  });

  expect({
    early,
    last: JSON.stringify(ctx.scripted.requests.at(-1)?.messages.at(-1)),
  }).toStrictEqual({
    early: ['finished'],
    last: expect.stringContaining('2027-03-03'),
  });

  expect(askedAtMs).toBe(Date.parse('2027-03-03T00:50:00Z'));
});

test('it keeps your time zone once the agent you last wrote to leaves', async () => {
  const ctx = await setupTest([]);
  const joined = await ctx.addGuest();

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal }, { ...ctx.silent, when: ctx.isGuest });

  const sent = await ctx.readNixie().you.act('conversation.send', {
    threadID: ctx.threadID,
    message: 'The loom needs a new belt.',
    membershipVersion: joined.membershipVersion,
    zone: 'Asia/Tokyo',
  });

  invariant(sent.kind === 'done', () => JSON.stringify(sent));

  const joinedLater = await ctx.readNixie().you.act('agents.create', { name: 'Alder', tools: [] });

  invariant(joinedLater.kind === 'done', () => JSON.stringify(joinedLater));

  const added = await ctx.readNixie().you.act('conversation.add-agent', {
    threadID: ctx.threadID,
    agentID: joinedLater.value.agentID,
  });

  invariant(added.kind === 'done', () => JSON.stringify(added));

  const left = [
    await ctx.removeGuest(ctx.original.membershipID),
    await ctx.removeGuest(joined.guest.membershipID),
  ];

  expect(left.map((one) => one.kind)).toStrictEqual(['done', 'done']);

  const now = await ctx.readNixie().you.act('time.now', {});

  invariant(now.kind === 'done', () => JSON.stringify(now));

  expect(now.value.timeZone).toBe('Asia/Tokyo');
});

test('it brings each agent one notice when two agents set the same quiet trigger', async () => {
  const ctx = await setupTest(['triggers_set'], {
    isClockStill: true,
    startAtMs: Date.parse('2027-03-02T23:00:00Z'),
  });

  const joined = await ctx.addGuest();

  const setQuiet = { toolUses: [{ name: 'triggers_set', input: { when: ctx.quietNight } }] };

  ctx.scripted.push(
    { ...setQuiet, when: ctx.isOriginal },
    { ...ctx.silent, when: ctx.isOriginal },
    { ...setQuiet, when: ctx.isGuest },
    { ...ctx.silent, when: ctx.isGuest },
  );

  await ctx.send('Sort the yarn tonight.', joined.membershipVersion);

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(4);
  });

  await waitForQuiet();

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal }, { ...ctx.silent, when: ctx.isGuest });
  ctx.advanceClock(2 * 3_600_000);

  const woken = await waitFor(() => {
    const requests = ctx.scripted.requests.slice(4);

    expect(requests).toHaveLength(2);

    return requests;
  });

  const notices = woken.map(
    (request) =>
      JSON.stringify(request.messages).match(/Every thread has been quiet since/gu)?.length,
  );

  expect(notices).toStrictEqual([1, 1]);
});

test('it counts quiet from when you wrote a message, never from when you shared it with a new agent', async () => {
  const ctx = await setupTest([], {
    isClockStill: true,
    startAtMs: Date.parse('2027-03-02T23:00:00Z'),
  });

  ctx.scripted.push(ctx.silent);

  const sent = await ctx.send('Sort the yarn tonight.', 1);

  invariant(sent.kind === 'done', () => JSON.stringify(sent));

  const set = await ctx.readNixie().you.act('threads.wait', {
    threadID: ctx.threadID,
    when: ctx.quietNight,
  });

  invariant(set.kind === 'done', () => JSON.stringify(set));

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(1);
  });

  ctx.advanceClock(110 * 60_000);

  await ctx.addGuest([sent.value.messageID]);

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal }, { ...ctx.silent, when: ctx.isGuest });
  ctx.advanceClock(10 * 60_000);

  const notice = await waitFor(async () => {
    const page = await ctx.readThread();

    const quiet = page.messages.find((message) => message.author.kind === 'feature');

    invariant(quiet !== undefined, 'the thread went quiet');

    return quiet;
  });

  expect(notice.text).toContain('2027-03-02T23:00');
});

test('it stays silent while you write in another thread, and fires once every thread is quiet', async () => {
  const ctx = await setupTest([], {
    isClockStill: true,
    startAtMs: Date.parse('2027-03-02T23:00:00Z'),
  });

  ctx.scripted.push(ctx.silent);

  const opened = await ctx.you.act('conversation.create-thread', { message: 'Wind the wool.' });

  invariant(opened.kind === 'done', () => JSON.stringify(opened));

  const threadID = field.id('conversation.thread').parse(opened.value.threadID);

  // The trigger records an event each time it looks and waits on.
  const waitForLook = async (count: number) => {
    let looks = 0;

    for await (const event of ctx.you.follow(0, new AbortController().signal)) {
      looks += event.kind === 'conversation.quiet-armed' ? 1 : 0;

      if (looks === count) {
        return;
      }
    }
  };

  const set = await ctx.you.act('threads.wait', { threadID: ctx.threadID, when: ctx.quietNight });

  invariant(set.kind === 'done', () => JSON.stringify(set));

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(1);
  });

  ctx.advanceClock(110 * 60_000);

  await waitForLook(2);

  ctx.scripted.push(ctx.silent);

  const sent = await ctx.you.act('conversation.send', {
    threadID,
    message: 'One skein left.',
    membershipVersion: 1,
  });

  invariant(sent.kind === 'done', () => JSON.stringify(sent));

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(2);
  });

  ctx.scripted.push(ctx.silent);
  ctx.advanceClock(25 * 60_000);

  await waitForLook(3);

  const early = await ctx.readThread();

  ctx.advanceClock(5 * 60_000);

  const late = await waitFor(async () => {
    const page = await ctx.readThread();

    expect(page.messages).toHaveLength(1);

    return page;
  });

  expect({
    early: early.messages,
    late: late.messages.map((message) => message.text),
  }).toStrictEqual({
    early: [],
    late: [expect.stringContaining('Every thread has been quiet since 2027-03-03T00:50')],
  });
});

test('it shows a file that an agent sends in the thread the agent works in', async () => {
  const ctx = await setupTest([]);

  const nixie = ctx.readNixie();

  const bytes = await encodeTestPicture({ width: 8, height: 8 }, 'png');

  const upload = await nixie.you.act('files.upload', {
    mediaType: 'image/png',
    bytes: bytes.length,
  });

  invariant(upload.kind === 'done', 'the loom sketch was uploaded');

  const fileID = upload.value.file;

  await nixie.files.writeUpload(fileID, { name: 'loom.png', bytes });

  ctx.scripted.push(ctx.silent);

  const opened = await nixie.you.act('conversation.create-thread', {
    message: 'Here is the loom sketch.',
    files: [fileID],
  });

  invariant(opened.kind === 'done', () => JSON.stringify(opened));

  const threadID = field.id('conversation.thread').parse(opened.value.threadID);

  const readShown = async (id: typeof threadID) => {
    const read = await nixie.you.act('conversation.read-thread', { threadID: id });

    invariant(read.kind === 'done', () => JSON.stringify(read));

    return {
      inboxID: read.value.thread.participants[0]?.inboxID,
      shown: read.value.messages.map((message) => ({
        text: message.text,
        fileIDs: message.fileIDs,
      })),
    };
  };

  const before = await readShown(threadID);

  invariant(before.inboxID !== undefined, 'an agent takes part');

  const sent = await nixie.host
    .capability(getTestAgent(nixie), ['code.send-file'], {
      cause: [{ type: 'threads.thread', id: before.inboxID }],
    })
    .actByName('code.send-file', { fileID, caption: 'The loom, marked up' });

  const there = await readShown(threadID);
  const other = await ctx.readThread();

  expect({ sent: sent.kind, there: there.shown, other: other.messages }).toStrictEqual({
    sent: 'done',
    there: [
      { text: 'Here is the loom sketch.', fileIDs: [fileID] },
      { text: 'The loom, marked up', fileIDs: [fileID] },
    ],
    other: [],
  });
});

test('it gives the quiet trigger to the agent that joins after the only one is retired', async () => {
  const ctx = await setupTest(['triggers_set'], {
    isClockStill: true,
    startAtMs: Date.parse('2027-03-02T23:00:00Z'),
  });

  ctx.scripted.push(
    { toolUses: [{ name: 'triggers_set', input: { when: ctx.quietNight } }] },
    ctx.silent,
  );

  await ctx.send('Sort the yarn tonight.', 1);

  await waitFor(async () => {
    const turns = await ctx.readTurns(ctx.original.inboxID);

    expect(turns.map((turn) => turn.outcome)).toStrictEqual(['finished']);
  });

  const chosen = await ctx.readNixie().you.act('agents.choose-default', { agentID: ctx.guestID });

  invariant(chosen.kind === 'done', () => JSON.stringify(chosen));

  const retired = await ctx.readNixie().you.act('agents.retire', {
    agentID: field.id('agents.agent').parse(ctx.original.agentID),
  });

  invariant(retired.kind === 'done', () => JSON.stringify(retired));

  const joined = await ctx.addGuest();

  ctx.scripted.push(ctx.silent);
  ctx.advanceClock(2 * 3_600_000);

  await waitFor(async () => {
    const turns = await ctx.readTurns(joined.guest.inboxID);

    expect(turns.map((turn) => turn.outcome)).toStrictEqual(['finished']);
  });
});

test('it lets an agent forget its own tool call from any inbox, once you approve', async () => {
  const ctx = await setupTest(['time_now', 'conversation_forget']);
  const joined = await ctx.addGuest();

  ctx.scripted.push(
    { toolUses: [{ name: 'time_now', input: {} }], when: ctx.isOriginal },
    { toolUses: [{ name: 'time_now', input: {} }], when: ctx.isGuest },
    { ...ctx.silent, when: ctx.isOriginal },
    { ...ctx.silent, when: ctx.isGuest },
  );

  await ctx.send('What time is it?', joined.membershipVersion);

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(4);
  });

  const actionID = await ctx.readTimeCall(joined.guest.inboxID);
  const asked = await ctx.askToForget(joined.guest.inboxID, actionID);
  const [card] = await ctx.readOpenQuestions();

  invariant(asked.kind === 'asked' && card?.description.kind === 'drawn', JSON.stringify(asked));

  await ctx.you.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  const kept = await ctx.you.act('kernel.result', { actionID });

  invariant(kept.kind === 'done', () => `the result read returned ${JSON.stringify(kept)}`);

  expect({ fields: card.description.value.fields, input: kept.value.input }).toStrictEqual({
    fields: [
      { label: 'Tool', value: 'time_now' },
      { label: 'Used', value: expect.any(String) },
      { label: 'Stays', value: expect.any(String) },
    ],
    input: { kind: 'forgotten' },
  });
});

test('it refuses to let an agent forget a tool call of another agent', async () => {
  const ctx = await setupTest(['time_now', 'conversation_forget']);
  const joined = await ctx.addGuest();

  ctx.scripted.push(
    { toolUses: [{ name: 'time_now', input: {} }], when: ctx.isOriginal },
    { toolUses: [{ name: 'time_now', input: {} }], when: ctx.isGuest },
    { ...ctx.silent, when: ctx.isOriginal },
    { ...ctx.silent, when: ctx.isGuest },
  );

  await ctx.send('What time is it?', joined.membershipVersion);

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(4);
  });

  const actionID = await ctx.readTimeCall(ctx.original.inboxID);
  const asked = await ctx.askToForget(joined.guest.inboxID, actionID);

  expect(asked).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it tells a client that connects why each agent waits for its model, whatever thread it works in', async () => {
  const ctx = await setupTest([]);
  const joined = await ctx.addGuest();

  ctx.scripted.push(
    { ...ctx.silent, when: ctx.isOriginal },
    { fail: { error: 'overloaded', detail: 'busy' }, when: ctx.isGuest },
  );

  await ctx.send('Who minds the gate?', joined.membershipVersion);

  await waitFor(async () => {
    const previews = await ctx.readNixie().readCurrentPreviews();

    expect(previews).toStrictEqual([
      { kind: 'turn-started', threadID: joined.guest.inboxID, turnID: expect.any(String) },
      {
        kind: 'retry-wait',
        threadID: joined.guest.inboxID,
        reason: 'overloaded',
        nextAtMs: expect.any(Number),
      },
    ]);
  });
});

test.each([
  {
    how: 'leaves its thread',
    end: (ctx: Awaited<ReturnType<typeof setupTest>>, membershipID: string) =>
      ctx.removeGuest(membershipID),
  },
  {
    how: 'is retired',
    end: (ctx: Awaited<ReturnType<typeof setupTest>>) =>
      ctx.readNixie().you.act('agents.retire', { agentID: ctx.guestID }),
  },
])('it reports the failing turn of an agent in health until the agent $how', async (row) => {
  const ctx = await setupTest([]);
  const joined = await ctx.addGuest();

  const busy = { fail: { error: 'overloaded', detail: 'busy' }, when: ctx.isGuest } as const;

  ctx.scripted.push({ ...ctx.silent, when: ctx.isOriginal }, busy, busy, busy);

  await ctx.send('Who minds the gate?', joined.membershipVersion);

  const failing = await waitFor(async () => {
    ctx.advanceClock(60_000);

    const report = await ctx.readTurnsHealth();

    invariant(report?.isReady === false, 'the turn has yet to fail often enough');

    return report;
  });

  const ended = await row.end(ctx, joined.guest.membershipID);

  invariant(ended.kind === 'done', () => JSON.stringify(ended));

  expect(failing).toStrictEqual({
    part: 'turns',
    isReady: false,
    reason: "A thread's model requests keep failing, the last with overloaded.",
  });

  // Health answers from its last check until the next one.
  await waitFor(async () => {
    ctx.advanceClock(60_000);

    const report = await ctx.readTurnsHealth();

    expect(report).toStrictEqual({ part: 'turns', isReady: true });
  });
});

test('it leaves the failing turn of the first agent in a thread out of health once you retire it, a restart included', async () => {
  const ctx = await setupTest([]);
  const joined = await ctx.addGuest();

  const busy = { fail: { error: 'overloaded', detail: 'busy' }, when: ctx.isOriginal } as const;

  ctx.scripted.push({ ...ctx.silent, when: ctx.isGuest }, busy, busy, busy);

  await ctx.send('Who minds the gate?', joined.membershipVersion);

  await waitFor(async () => {
    ctx.advanceClock(60_000);

    const report = await ctx.readTurnsHealth();

    expect(report).toStrictEqual({
      part: 'turns',
      isReady: false,
      reason: "A thread's model requests keep failing, the last with overloaded.",
    });
  });

  const chosen = await ctx.you.act('agents.choose-default', { agentID: ctx.guestID });

  invariant(chosen.kind === 'done', () => JSON.stringify(chosen));

  const retired = await ctx.you.act('agents.retire', {
    agentID: field.id('agents.agent').parse(ctx.original.agentID),
  });

  invariant(retired.kind === 'done', () => JSON.stringify(retired));

  await waitFor(async () => {
    ctx.advanceClock(60_000);

    const report = await ctx.readTurnsHealth();

    expect(report).toStrictEqual({ part: 'turns', isReady: true });
  });

  await ctx.restart();

  await waitFor(async () => {
    ctx.advanceClock(60_000);

    const report = await ctx.readTurnsHealth();

    expect(report).toStrictEqual({ part: 'turns', isReady: true });
  });
});

test('it wakes the agent of a thread with a heartbeat after each wait, and no other thread', async () => {
  const ctx = await setupTest([], { isClockStill: true });

  ctx.scripted.push(...Array.from({ length: 5 }, () => ctx.silent));

  await ctx.send('Sort the yarn.', 1);
  await ctx.waitForEndedTurns(ctx.original.inboxID, 1);

  const loom = await ctx.openThread('Check the loom.');

  await ctx.openThread('Weigh the wool.');
  await ctx.setHeartbeat(loom, 15);

  ctx.pass(15);

  await ctx.waitForThreadTurns(loom, 2);

  ctx.pass(15);

  await ctx.waitForThreadTurns(loom, 3);

  expect({
    loom: ctx.readBeats('Check the loom.').length,
    original: ctx.readBeats('Sort the yarn.'),
    other: ctx.readBeats('Weigh the wool.'),
    words: JSON.stringify(ctx.readBeats('Check the loom.')[0]?.messages.at(-1)),
  }).toStrictEqual({
    loom: 2,
    original: [],
    other: [],
    words: expect.stringContaining(
      '15 minutes have passed. This turn is your own. You can use it however you like, including ending it silently.',
    ),
  });
});

test('it gives a thread a heartbeat once you set one', async () => {
  const ctx = await setupTest([], { isClockStill: true });

  ctx.scripted.push(...Array.from({ length: 2 }, () => ctx.silent));

  await ctx.send('Sort the yarn.', 1);
  await ctx.waitForEndedTurns(ctx.original.inboxID, 1);
  await ctx.setHeartbeat(ctx.threadID, 15);

  ctx.pass(15);

  await waitFor(() => {
    expect(ctx.readBeats('Sort the yarn.')).toHaveLength(1);
  });
});

test('it keeps each thread on its own interval', async () => {
  const ctx = await setupTest([], { isClockStill: true });

  ctx.scripted.push(...Array.from({ length: 6 }, () => ctx.silent));

  const loom = await ctx.openThread('Check the loom.');
  const wool = await ctx.openThread('Weigh the wool.');

  await ctx.setHeartbeat(loom, 15);
  await ctx.setHeartbeat(wool, 40);

  ctx.pass(15);

  await ctx.waitForThreadTurns(loom, 2);

  ctx.pass(15);

  await ctx.waitForThreadTurns(loom, 3);

  const early = [ctx.readBeats('Check the loom.').length, ctx.readBeats('Weigh the wool.').length];

  ctx.pass(10);

  await ctx.waitForThreadTurns(wool, 2);

  expect({
    early,
    wool: ctx.readBeats('Weigh the wool.').length,
    minutes: [await ctx.readHeartbeatMinutes(loom), await ctx.readHeartbeatMinutes(wool)],
  }).toStrictEqual({ early: [2, 0], wool: 1, minutes: [15, 40] });
});

test('it beats at once in a thread that has already sat idle for longer than the heartbeat you set', async () => {
  const ctx = await setupTest([], { isClockStill: true });

  ctx.scripted.push(...Array.from({ length: 2 }, () => ctx.silent));

  const loom = await ctx.openThread('Check the loom.');

  ctx.pass(120);

  await ctx.setHeartbeat(loom, 15);

  await waitFor(() => {
    expect(ctx.readBeats('Check the loom.')).toHaveLength(1);
  });
});

test('it wakes nobody once you turn the heartbeat off before it falls due', async () => {
  const ctx = await setupTest([], { isClockStill: true });

  ctx.scripted.push(...Array.from({ length: 8 }, () => ctx.silent));

  const loom = await ctx.openThread('Check the loom.');
  const wool = await ctx.openThread('Weigh the wool.');

  await ctx.setHeartbeat(loom, 15);
  await ctx.setHeartbeat(wool, 15);

  ctx.pass(10);

  await ctx.setHeartbeat(loom, null);

  // Two beats of the other thread, so the one turned off has had its chance.
  ctx.pass(5);

  await ctx.waitForThreadTurns(wool, 2);

  ctx.pass(15);

  await ctx.waitForThreadTurns(wool, 3);

  expect(ctx.readBeats('Check the loom.')).toStrictEqual([]);
});

test('it waits the longer time when you lengthen a heartbeat before it falls due', async () => {
  const ctx = await setupTest([], { isClockStill: true });

  ctx.scripted.push(...Array.from({ length: 8 }, () => ctx.silent));

  const loom = await ctx.openThread('Check the loom.');
  const wool = await ctx.openThread('Weigh the wool.');

  await ctx.setHeartbeat(loom, 15);
  await ctx.setHeartbeat(wool, 15);

  ctx.pass(10);

  await ctx.setHeartbeat(loom, 60);

  // Two beats of the other thread, so the lengthened one has had its chance at the old time.
  ctx.pass(5);

  await ctx.waitForThreadTurns(wool, 2);

  ctx.pass(15);

  await ctx.waitForThreadTurns(wool, 3);

  const atOldTime = ctx.readBeats('Check the loom.').length;

  ctx.pass(30);

  await waitFor(() => {
    expect(ctx.readBeats('Check the loom.')).toHaveLength(1);
  });

  expect(atOldTime).toBe(0);
});

test('it schedules the heartbeat that an agent sets during its own turn', async () => {
  const ctx = await setupTest([], { isClockStill: true });

  ctx.scripted.push(...Array.from({ length: 1 }, () => ctx.silent));

  const loom = await ctx.openThread('Check the loom.');

  ctx.scripted.push(
    { toolUses: [{ name: 'threads_set_heartbeat', input: { threadID: loom, minutes: 15 } }] },
    ctx.silent,
    ctx.silent,
  );

  await ctx.you.act('conversation.send', {
    threadID: field.id('conversation.thread').parse(loom),
    membershipVersion: 1,
    message: 'Look in on the loom often.',
  });

  await ctx.waitForThreadTurns(loom, 2);

  ctx.pass(15);

  await waitFor(() => {
    expect(ctx.readBeats('Check the loom.')).toHaveLength(1);
  });
});

test('it opens no new transcript when a heartbeat is set', async () => {
  const ctx = await setupTest([], { isClockStill: true });

  ctx.scripted.push(...Array.from({ length: 2 }, () => ctx.silent));

  const loom = await ctx.openThread('Check the loom.');

  await ctx.setHeartbeat(loom, 15);

  ctx.pass(15);

  await waitFor(() => {
    expect(ctx.readBeats('Check the loom.')).toHaveLength(1);
  });

  const [first, beat] = ctx.scripted.requests;

  expect({ system: beat?.system, tools: beat?.tools, cacheKey: beat?.cacheKey }).toStrictEqual({
    system: first?.system,
    tools: first?.tools,
    cacheKey: first?.cacheKey,
  });
});

test('it gives every agent in a thread a heartbeat of its own', async () => {
  const ctx = await setupTest([], { isClockStill: true });

  ctx.scripted.push(...Array.from({ length: 5 }, () => ctx.silent));

  const joined = await ctx.addGuest();

  await ctx.send('Both of you, look at the loom.', joined.membershipVersion);
  await ctx.waitForEndedTurns(ctx.original.inboxID, 1);
  await ctx.waitForEndedTurns(joined.guest.inboxID, 1);
  await ctx.setHeartbeat(ctx.threadID, 15);

  ctx.pass(15);

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(4);
  });

  expect(ctx.scripted.requests.filter((request) => ctx.isGuest(request))).toHaveLength(2);
});

test('it stops giving a heartbeat to an agent that left the thread', async () => {
  const ctx = await setupTest([], { isClockStill: true });

  ctx.scripted.push(...Array.from({ length: 5 }, () => ctx.silent));

  const joined = await ctx.addGuest();

  await ctx.send('Both of you, look at the loom.', joined.membershipVersion);
  await ctx.waitForEndedTurns(ctx.original.inboxID, 1);
  await ctx.waitForEndedTurns(joined.guest.inboxID, 1);
  await ctx.setHeartbeat(ctx.threadID, 15);
  await ctx.removeGuest(joined.guest.membershipID);

  // Two beats of the agent that stays, so the one that left has had its chance.
  ctx.pass(15);

  await ctx.waitForEndedTurns(ctx.original.inboxID, 2);

  ctx.pass(15);

  await ctx.waitForEndedTurns(ctx.original.inboxID, 3);

  expect(ctx.scripted.requests.filter((request) => ctx.isGuest(request))).toHaveLength(1);
});

test('it starts the thread of the agent that calls the start-fresh tool fresh, and no other', async () => {
  const ctx = await setupTest([]);

  ctx.scripted.push(ctx.silent);

  const threadID = await ctx.openThread('Wind the wool.');

  ctx.scripted.push(
    { toolUses: [{ name: 'conversation_start_fresh', input: { threadID } }] },
    ctx.silent,
  );

  await ctx.readNixie().you.act('conversation.send', {
    threadID: field.id('conversation.thread').parse(threadID),
    message: 'Clear your head.',
    membershipVersion: 1,
  });

  await waitFor(async () => {
    const read = await ctx.readNixie().you.act('conversation.read-thread', {
      threadID: field.id('conversation.thread').parse(threadID),
    });

    invariant(read.kind === 'done', () => JSON.stringify(read));

    expect(read.value.messages.map((message) => message.state)).toContain('fresh-start');
  });

  const original = await ctx.readThread();

  expect(original.messages).toStrictEqual([]);
});

test('it holds a paused thread alone, and wakes it when you resume it', async () => {
  const ctx = await setupTest([]);

  ctx.scripted.push(ctx.silent);

  const threadID = await ctx.openThread('Wind the wool.');

  const you = ctx.readNixie().you;
  const only = { type: 'conversation.thread', id: threadID };

  const countRequests = (words: string) =>
    ctx.scripted.requests.filter((request) => JSON.stringify(request.messages).includes(words))
      .length;

  await you.act('kernel.pause', { only });

  ctx.scripted.push(ctx.silent, ctx.silent);

  await you.act('conversation.send', {
    threadID: field.id('conversation.thread').parse(threadID),
    message: 'Count the skeins.',
    membershipVersion: 1,
  });

  await ctx.send('Weigh the seed trays.', 1);

  await waitFor(() => {
    expect(countRequests('Weigh the seed trays.')).toBe(1);
  });

  const whilePaused = countRequests('Count the skeins.');

  await you.act('kernel.resume', { only });

  await waitFor(() => {
    expect(countRequests('Count the skeins.')).toBe(1);
  });

  expect(whilePaused).toBe(0);
});
