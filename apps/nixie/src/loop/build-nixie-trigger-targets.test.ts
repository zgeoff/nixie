import { expect, test } from 'bun:test';
import type { ModelRequest } from '@heynixie/agent';
import { field } from '@heynixie/kernel';
import { createTestBrowser } from '@heynixie/notifications/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { signInDevice } from '../start/test-utils/sign-in-device.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';
import { startAssistantTestHost } from './test-utils/start-assistant-test-host.ts';

interface Asked {
  readonly note?: string;
  readonly agentID?: string;
}

async function setupTest() {
  const startAtMs = Date.parse('2027-03-02T09:00:00Z');
  const silent = { toolUses: [{ name: 'turn_end_silently', input: {} }] };

  const host = await startAssistantTestHost([{ text: 'Morning.' }], {
    isClockStill: true,
    startAtMs,
  });

  const you = host.nixie.you;

  const desk = await host.openThread();

  await waitFor(() => {
    expect(host.scripted.requests).toHaveLength(1);
  });

  const threadID = field.id('conversation.thread').parse(desk.threadID);

  const created = await you.act('agents.create', { name: 'Kestrel', tools: ['triggers_set'] });

  invariant(created.kind === 'done', () => JSON.stringify(created));

  const guestID = created.value.agentID;

  const readThread = async () => {
    const result = await you.act('conversation.read-thread', { threadID });

    invariant(result.kind === 'done', () => JSON.stringify(result));

    return result.value;
  };

  const readOriginal = async () => {
    const page = await readThread();

    const [original] = page.thread.participants;

    invariant(original !== undefined, 'the first agent takes part');

    return original;
  };

  const addGuest = async () => {
    const added = await you.act('conversation.add-agent', { threadID, agentID: guestID });

    invariant(added.kind === 'done', () => JSON.stringify(added));

    return field.id('conversation.membership').parse(added.value.membershipID);
  };

  // A trigger that comes one hour after the test starts.
  const setLater = async (more: Asked) => {
    const set = await you.act('threads.wait', {
      threadID,
      when: { on: 'time.at', match: { at: startAtMs + 3_600_000 } },
      ...(more.note === undefined ? {} : { note: more.note }),
      ...(more.agentID === undefined
        ? {}
        : { agentID: field.id('agents.agent').parse(more.agentID) }),
    });

    return set;
  };

  // The words of each request that one agent's model got, after the one that opened the thread.
  const readWords = (fromGuest: boolean) =>
    host.scripted.requests
      .slice(1)
      .filter((request) => request.system.includes('You are Kestrel.') === fromGuest)
      .map((request) =>
        request.messages.flatMap((message) => ('text' in message ? [message.text] : [])).join('\n'),
      );

  return {
    threadID,
    host,
    you,
    guestID,
    silent,
    isGuest: (request: ModelRequest) => request.system.includes('You are Kestrel.'),
    isOriginal: (request: ModelRequest) => !request.system.includes('You are Kestrel.'),
    readThread,
    readOriginal,
    addGuest,
    setLater,
    readWords,
    readTriggers: async () => {
      const listed = await you.act('threads.list-waits', {});

      invariant(listed.kind === 'done', () => JSON.stringify(listed));

      return listed.value;
    },
  };
}

test('it keeps a standing trigger when its worker loses an unrelated tool', async () => {
  const ctx = await setupTest();
  const participant = await ctx.readOriginal();

  const worker = ctx.host.nixie.host.capability(getTestAgent(ctx.host.nixie), ['threads.wait'], {
    cause: [
      { type: 'threads.thread', id: participant.inboxID },
      { type: 'conversation.membership', id: participant.membershipID },
    ],
  });

  const set = await worker.act('threads.wait', {
    agentID: field.id('agents.agent').parse(participant.agentID),
    when: { on: 'time.at', match: { at: Date.parse('2027-03-02T10:00:00Z') } },
    note: 'Inspect the seedlings.',
  });

  invariant(set.kind === 'done', () => JSON.stringify(set));

  const changed = await ctx.you.act('agents.edit', {
    agentID: field.id('agents.agent').parse(participant.agentID),
    tools: ['triggers_set'],
  });

  invariant(changed.kind === 'done');

  const [trigger] = await ctx.readTriggers();

  expect(trigger?.canFire).toBe(true);
});

test('it wakes an agent that joined after the trigger was set, and each agent reads the note once', async () => {
  const ctx = await setupTest();

  await ctx.setLater({ note: 'Turn the compost.' });
  await ctx.addGuest();

  ctx.host.scripted.push(
    { ...ctx.silent, when: ctx.isOriginal },
    { ...ctx.silent, when: ctx.isGuest },
  );

  ctx.host.advanceClock(3_600_000);

  await waitFor(() => {
    expect(ctx.host.scripted.requests).toHaveLength(3);
  });

  const page = await ctx.readThread();

  expect({
    original: ctx.readWords(false).map((words) => words.split('Turn the compost.').length - 1),
    guest: ctx.readWords(true).map((words) => words.split('Turn the compost.').length - 1),
    lines: page.messages.slice(2).map((message) => message.text),
  }).toStrictEqual({
    original: [1],
    guest: [1],
    lines: [expect.stringMatching(/The note on this trigger, set by .+: Turn the compost\./u)],
  });
});

test('it sends no notice to a phone when a trigger fires', async () => {
  const ctx = await setupTest();
  const session = await signInDevice(ctx.host.nixie, 'Potting shed phone');

  const turnedOn = await ctx.host.nixie
    .youOn(session.sessionID)
    .act('notifications.turn-on', createTestBrowser('https://push.example.test').registration);

  invariant(turnedOn.kind === 'done', () => JSON.stringify(turnedOn));

  await ctx.setLater({ note: 'Turn the compost.' });

  const afterSeq = await ctx.host.nixie.host.readHeadSeq();

  ctx.host.scripted.push(ctx.silent);
  ctx.host.advanceClock(3_600_000);

  const events: string[] = [];

  const ended = new AbortController();

  for await (const event of ctx.you.follow(afterSeq, ended.signal)) {
    events.push(event.kind);

    if (event.kind === 'agent.turn-ended') {
      ended.abort();
      break;
    }
  }

  expect(events.filter((kind) => kind.startsWith('notifications.'))).toStrictEqual([]);
});

test('it adds its line and wakes nobody once every agent of the thread is retired', async () => {
  const ctx = await setupTest();
  const original = await ctx.readOriginal();

  await ctx.setLater({ note: 'Turn the compost.' });
  await ctx.you.act('agents.choose-default', { agentID: ctx.guestID });

  const retired = await ctx.you.act('agents.retire', {
    agentID: field.id('agents.agent').parse(original.agentID),
  });

  invariant(retired.kind === 'done', () => JSON.stringify(retired));

  ctx.host.advanceClock(3_600_000);

  await waitFor(async () => {
    const page = await ctx.readThread();

    expect(page.messages.map((message) => message.text)).toStrictEqual([
      'Good morning.',
      'Morning.',
      expect.stringContaining('Turn the compost.'),
    ]);
  });

  expect(ctx.host.scripted.requests).toHaveLength(1);
});

test('it adds its line to a thread of its own whose only agent is retired', async () => {
  const ctx = await setupTest();

  ctx.host.scripted.push({ text: 'Noted.' });

  const opened = await ctx.you.act('conversation.create-thread', {
    agentID: ctx.guestID,
    message: 'Keep this thread for the compost.',
  });

  invariant(opened.kind === 'done', () => JSON.stringify(opened));

  const threadID = field.id('conversation.thread').parse(opened.value.threadID);

  const readLines = async () => {
    const page = await ctx.you.act('conversation.read-thread', { threadID });

    invariant(page.kind === 'done', () => JSON.stringify(page));

    return page.value.messages.map((message) => message.text);
  };

  await waitFor(async () => {
    const lines = await readLines();

    expect(lines).toContain('Noted.');
  });

  await ctx.you.act('threads.wait', {
    threadID,
    when: { on: 'time.at', match: { at: Date.parse('2027-03-02T10:00:00Z') } },
    note: 'Turn the compost.',
  });

  await ctx.you.act('agents.retire', { agentID: ctx.guestID });

  ctx.host.advanceClock(3_600_000);

  await waitFor(async () => {
    const lines = await readLines();

    expect(lines.at(-1)).toContain('Turn the compost.');
  });

  expect(ctx.host.scripted.requests).toHaveLength(2);
});

test.each([
  { how: 'leaves the thread', isRetired: false },
  { how: 'is retired', isRetired: true },
])('it stops the trigger of one agent when it $how, and lists it in the result', async (row) => {
  const ctx = await setupTest();
  const membershipID = await ctx.addGuest();

  await ctx.setLater({ note: 'Turn the compost.', agentID: ctx.guestID });

  const ended = row.isRetired
    ? await ctx.you.act('agents.retire', { agentID: ctx.guestID })
    : await ctx.you.act('conversation.remove-agent', {
        threadID: ctx.threadID,
        membershipID,
      });

  invariant(ended.kind === 'done', () => JSON.stringify(ended));

  const triggers = await ctx.readTriggers();

  expect({ stopped: ended.value.stoppedTriggers, triggers }).toStrictEqual({
    stopped: [
      {
        triggerID: expect.any(String),
        threadID: ctx.threadID,
        note: 'Turn the compost.',
      },
    ],
    triggers: [],
  });
});

test('it lists the triggers that removing an agent would stop before it stops them', async () => {
  const ctx = await setupTest();
  const membershipID = await ctx.addGuest();

  await ctx.setLater({ note: 'Turn the compost.', agentID: ctx.guestID });

  const preview = await ctx.you.act('conversation.read-removal-preview', {
    threadID: ctx.threadID,
    membershipID,
  });

  invariant(preview.kind === 'done', () => JSON.stringify(preview));

  expect(preview.value.stoppedTriggers.map((trigger) => trigger.note)).toStrictEqual([
    'Turn the compost.',
  ]);
});

test.each([
  { operation: 'agents.retire', isRemoval: false },
  { operation: 'conversation.remove-agent-from-thread', isRemoval: true },
])('it lists the triggers that would stop on the card of $operation', async (row) => {
  const ctx = await setupTest();
  const membershipID = await ctx.addGuest();

  await ctx.setLater({ note: 'Turn the compost.', agentID: ctx.guestID });

  const assistant = ctx.host.nixie.host.capability(getTestAgent(ctx.host.nixie), [row.operation], {
    cause: [{ type: 'threads.thread', id: 'garden-inbox' }],
  });

  const input = row.isRemoval ? { threadID: ctx.threadID, membershipID } : { agentID: ctx.guestID };

  const asked = await assistant.actByName(row.operation, input);
  const questions = await ctx.you.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', () => JSON.stringify(questions));

  expect({
    kind: asked.kind,
    cards: questions.value.map((question) => question.description),
  }).toMatchObject({
    kind: 'asked',
    cards: [
      {
        value: {
          fields: expect.arrayContaining([
            expect.objectContaining({ label: 'Trigger to stop', value: 'Turn the compost.' }),
          ]),
        },
      },
    ],
  });
});

test('it shows no next time for a repeat that ends before it comes again, and that it cannot fire', async () => {
  const ctx = await setupTest();

  await ctx.you.act('threads.wait', {
    threadID: ctx.threadID,
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'hourly' }, zone: 'UTC' } },
    },
    until: Date.parse('2027-03-02T09:10:00Z'),
  });

  const triggers = await ctx.readTriggers();

  expect(triggers).toStrictEqual([expect.objectContaining({ canFire: false, nextAt: null })]);
});

test('it refuses an agent that is not in the thread, and names the agents that are', async () => {
  const ctx = await setupTest();
  const original = await ctx.readOriginal();
  const set = await ctx.setLater({ agentID: ctx.guestID });

  expect(set).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: ['agentID'],
        message: expect.stringMatching(
          new RegExp(
            `^That agent is not in this thread\\. The agents there are .+ \\(${original.agentID}\\)\\.`,
            'u',
          ),
        ),
      },
    ],
  });
});
