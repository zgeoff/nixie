import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { renderSafetyText } from '@heynixie/instructions';
import { field } from '@heynixie/kernel';
import { createTestBrowser } from '@heynixie/notifications/test-utils';
import { startStandInGrok } from '@heynixie/speech-xai/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildAssistantMemory } from '../test-utils/build-assistant-memory.ts';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { buildScriptedModels } from '../test-utils/build-scripted-models.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';
import { openTestThread } from '../test-utils/open-test-thread.ts';
import { buildStandInNetwork } from '../test-utils/recover/build-stand-in-network.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { systemIDs } from './system-ids.ts';
import { signInDevice } from './test-utils/sign-in-device.ts';
import { startTestCall } from './test-utils/start-test-call.ts';
import { startTestNixie } from './test-utils/start-test-nixie.ts';

async function setupTest() {
  const line = z.object({ who: z.string(), text: z.string().nullable() });
  const page = z.object({ entries: z.array(line) });
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-calls-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const speech = startStandInGrok({ key: 'plum-plum-plum-plum' });

  stack.defer(() => speech.stop());

  const installed = await writeInstalledStore(folder);

  const noted = buildScriptedProvider(Array.from({ length: 8 }, () => ({ text: 'Noted.' })));
  const scripted = buildScriptedProvider();

  // The summary asks the conversation's model too, with no tools, and at no fixed time beside its turns.
  const summaries = buildScriptedProvider([]);
  const turns: unknown[] = [];
  const clock = buildJourneyClock(Date.parse('2030-11-04T10:00:00Z'));

  const started = await startTestNixie({
    config: { ...installed, homeZone: 'UTC', ownerName: 'Marlow' },
    deps: {
      clock,
      ids: systemIDs,
      log: throwHookFailure,
      model: {
        ...buildScriptedModels(),
        harness: () => ({
          stream: (request, signal) => {
            const chat = scripted.countLeft() > 0 ? scripted : noted;
            const asked = request.tools.length === 0 ? summaries : chat;

            if (asked === chat) {
              turns.push(request);
            }

            return asked.provider.stream(request, signal);
          },
        }),
      },
    },
    network: buildStandInNetwork(
      {
        localOrigins: new Set(),
        fetch: () => Promise.reject(new Error('the test reaches nothing else')),
        connect: () => Promise.reject(new Error('the test opens no other socket')),
      },
      { 'https://api.grok.com': speech.url },
    ),
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const nixie = started.nixie;

  stack.defer(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const signedIn = await signInDevice(nixie, 'Desk');

  const desk = nixie.youOn(signedIn.sessionID);

  const connected = await desk.act('models.connect', {
    provider: 'xai',
    label: 'Studio',
    key: 'plum-plum-plum-plum',
  });

  invariant(connected.kind === 'done', 'the speech account was created');

  const connectionID = connected.value.connectionID;

  await desk.act('calls.allow', { connectionID });
  await desk.act('calls.change', { connectionID, dollarsPerMinute: 0.08 });

  // The thread that the test calls, opened and answered before it starts.
  const mainThread = await openTestThread(desk, 'Good morning.');

  await waitFor(async () => {
    const read = await desk.act('conversation.read-thread', {
      threadID: field.id('conversation.thread').parse(mainThread.threadID),
    });

    invariant(read.kind === 'done' && read.value.messages.length === 2, 'the thread is answered');
  });

  turns.splice(0);
  noted.requests.splice(0);

  const readSession = (index: number) => {
    const session = speech.sessions[index];

    invariant(session !== undefined, 'no speech session is open yet');

    return session;
  };

  return {
    nixie,
    desk,
    thread: mainThread,
    connectionID,
    speech,

    // A second thread with an agent of its own, which a call can be made from.
    createGardenThread: async () => {
      const added = await desk.act('agents.create', { name: 'Fern' });

      invariant(added.kind === 'done', 'the agent was added');

      const created = await desk.act('conversation.create-thread', {
        message: 'The quince needs a new stake.',
        agentID: added.value.agentID,
      });

      invariant(created.kind === 'done', 'the thread was created');

      const threadID = created.value.threadID;

      const read = await desk.act('conversation.read-thread', {
        threadID: field.id('conversation.thread').parse(threadID),
      });

      invariant(read.kind === 'done', 'the thread was read');

      const [member] = read.value.thread.participants;

      invariant(member !== undefined, 'the thread has its agent');

      return { threadID, agentID: added.value.agentID, inboxID: member.inboxID };
    },
    scripted,
    summaries,
    readSession,

    startCall: () => startTestCall(nixie, signedIn.sessionID, { threadID: mainThread.threadID }),
    answerRing: (callID: string) =>
      startTestCall(nixie, signedIn.sessionID, { ringCallID: callID }),

    startCallOn: (threadID: string, agentID: string) =>
      startTestCall(nixie, signedIn.sessionID, { threadID, agentID }),

    // Calls a thread of its own that the agent starts in.
    startCallWith: async (agentID: string) => {
      const thread = await desk.act('conversation.create-thread', {
        message: 'Talk it over.',
        agentID,
      });

      invariant(thread.kind === 'done', `the thread ended ${thread.kind}`);

      return startTestCall(nixie, signedIn.sessionID, { threadID: thread.value.threadID });
    },
    readLines: async (threadID: string) => {
      const read = await desk.actByName('threads.read', { threadID });

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return page.parse(read.value).entries.map((entry) => [entry.who, entry.text]);
    },
    readLastRequest: () => JSON.stringify(noted.requests.at(-1)?.messages ?? []),

    // Every request that a turn made of the model, in the order made.
    readRequests: () => turns,

    // Opens the screen page of the browser that calls, and of a second one.
    openScreens: async () => {
      const phone = await signInDevice(nixie, 'Phone');

      await desk.act('screens.view', {});
      await nixie.youOn(phone.sessionID).act('screens.view', {});
    },

    // The name of each screen, with whether it carries the call.
    readOnCall: async () => {
      const listed = await nixie.you.act('screens.list', {});

      invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

      return Object.fromEntries(listed.value.map((screen) => [screen.name, screen.isOnCall]));
    },
  };
}

test('it closes a pending price change when the selected account rotates, even without an account in the edit', async () => {
  const ctx = await setupTest();

  const listening = await ctx.desk.act('models.connect', {
    provider: 'gemini',
    label: 'Canopy',
    key: 'pine-cedar-spruce',
  });

  invariant(listening.kind === 'done');

  const connectionID = listening.value.connectionID;

  await ctx.desk.act('models.allow', { connectionID, purpose: 'recordings' });
  await ctx.desk.act('recordings.change', { connectionID });

  const rule = await ctx.desk.act('rules.change', {
    kind: 'write',
    body: { name: 'Review rates', ruling: 'ask', effects: ['calls.change', 'recordings.change'] },
  });

  invariant(rule.kind === 'done');

  const assistant = ctx.nixie.host.capability(
    getTestAgent(ctx.nixie),
    ['calls.change', 'recordings.change'],
    {
      cause: ctx.thread.cause,
    },
  );

  const speech = await assistant.act('calls.change', { dollarsPerMinute: 0.15 });
  const audio = await assistant.act('recordings.change', { dollarsPerQuestion: 0.17 });

  expect([speech.kind, audio.kind]).toStrictEqual(['asked', 'asked']);

  const rotate = (id: string) =>
    ctx.desk.act('models.replace', {
      connectionID: id,
      expectedRevision: 1,
      sameAccount: true,
      key: 'garden-orchard-leaves',
    });

  await rotate(connectionID);

  const one = await ctx.desk.act('kernel.questions', { state: 'open' });

  await rotate(ctx.connectionID);

  const none = await ctx.desk.act('kernel.questions', { state: 'open' });

  invariant(one.kind === 'done' && none.kind === 'done');

  expect([one.value.map((card) => card.operation), none.value]).toStrictEqual([
    ['calls.change'],
    [],
  ]);
});

test('it names the missing speech permission on both the call settings and a refused call', async () => {
  const ctx = await setupTest();

  await ctx.desk.act('models.revoke', { connectionID: ctx.connectionID, purpose: 'live-speech' });

  const read = await ctx.desk.act('calls.read', {});

  const started = await ctx.desk.act('calls.start', {
    tabID: 'tab-speech',
    threadID: ctx.thread.threadID,
  });

  expect(read).toMatchObject({
    value: { isConnected: false, unavailable: { kind: 'disallowed' } },
  });

  expect(started).toMatchObject({
    kind: 'refused',
    refusal: { unavailable: { kind: 'disallowed' } },
    sentence: expect.stringContaining('Allow live speech'),
  });

  expect(ctx.speech.sessions).toHaveLength(0);
});

test('it reconnects a live call with its original account and stops only for that permission', async () => {
  const ctx = await setupTest();
  const live = await ctx.startCall();

  const second = await ctx.desk.act('models.connect', {
    provider: 'xai',
    label: 'Field',
    key: 'different-test-key',
  });

  invariant(second.kind === 'done', 'a second speech account was created');

  const connectionID = second.value.connectionID;

  const denied = await ctx.desk.act('models.allow', { connectionID, purpose: 'live-speech' });
  const allowed = await ctx.desk.act('calls.allow', { connectionID });
  const changed = await ctx.desk.act('calls.change', { connectionID });

  expect([denied.kind, allowed.kind, changed]).toMatchObject([
    'refused',
    'done',
    { kind: 'done', value: { connectionID, dollarsPerMinute: null } },
  ]);

  ctx.speech.setDown(true);
  ctx.speech.setDown(false);

  await waitFor(() => {
    expect(ctx.speech.sessions).toHaveLength(2);
  });

  await ctx.desk.act('models.revoke', { connectionID, purpose: 'live-speech' });

  const running = await ctx.desk.act('calls.read', { callID: live.callID });

  expect(running).toMatchObject({
    kind: 'done',
    value: { isConnected: false, asked: { state: 'live', connectionID: ctx.connectionID } },
  });

  await ctx.desk.act('models.revoke', { connectionID: ctx.connectionID, purpose: 'live-speech' });

  const stopped = await ctx.desk.act('calls.read', { callID: live.callID });

  expect(stopped).toMatchObject({ kind: 'done', value: { call: null, asked: { endedBy: 'you' } } });
});

test('it completes a report and explains why it sent no transcript without summary permission', async () => {
  const ctx = await setupTest();

  const connected = await ctx.desk.act('models.connect', {
    provider: 'openai-key',
    label: 'Writing',
    key: 'daisy-fern-stone',
  });

  invariant(connected.kind === 'done', connected.kind);

  const connectionID = connected.value.connectionID;

  await ctx.desk.act('models.allow', { connectionID, purpose: 'conversation' });

  const settings = await ctx.desk.act('models.read', {});

  invariant(settings.kind === 'done', settings.kind);

  const model = settings.value.providers.find((provider) => provider.id === 'openai-key')?.models[0]
    ?.id;

  invariant(model !== undefined, 'the account offers text');

  const chosen = await ctx.desk.act('models.choose', {
    conversation: { provider: 'openai-key', model, connectionID },
  });

  invariant(chosen.kind === 'done', chosen.kind);

  ctx.speech.script({ say: 'The lamps are in the hall.' });

  const live = await ctx.startCall();

  ctx.speech.hear('Where are the lamps?');

  await waitFor(async () => {
    const lines = await ctx.readLines(live.threadID);

    expect(lines).toHaveLength(2);
  });

  await ctx.desk.act('calls.hang-up', { callID: live.callID });

  await waitFor(async () => {
    const details = await ctx.desk.act('calls.read', { callID: live.callID });

    expect(details).toMatchObject({
      kind: 'done',
      value: {
        asked: { state: 'ended', summaryReason: expect.stringContaining('summary permission') },
      },
    });
  });

  const thread = await ctx.desk.act('conversation.read-thread', {
    threadID: field.id('conversation.thread').parse(ctx.thread.threadID),
  });

  invariant(thread.kind === 'done', thread.kind);

  expect(JSON.stringify(thread.value.messages)).toContain('ended with no summary');
  expect(ctx.summaries.requests).toHaveLength(0);
});

test('it tells the speech model how to talk on a call, and gives it the tools that a call starts with', async () => {
  const ctx = await setupTest();

  await ctx.startCall();

  const session = ctx.readSession(0);

  expect({
    model: session.model,
    voice: session.voice,
    speaks: session.instructions.includes('Speak directly in a live voice call.'),
    outsideGuidanceCount: session.instructions.split(renderSafetyText('Marlow')).length - 1,
    tools: session.tools.toSorted(),
  }).toStrictEqual({
    model: 'grok-voice-3.0',
    voice: 'eve',
    speaks: true,
    outsideGuidanceCount: 1,
    tools: [
      'calls_goodbye',
      'log_read',
      'memory_edit',
      'memory_recall',
      'memory_remember',
      'notebook_edit',
      'notebook_find',
      'notebook_read',
      'notebook_write',
      'skills_read',
      'threads_find',
      'threads_list',
      'threads_send',
      'time_now',
      'tool_call',
      'tool_search',
      'triggers_list',
      'triggers_set',
      'web_fetch',
    ],
  });
});

test('it sets a trigger asked on a call in the thread of the call', async () => {
  const ctx = await setupTest();

  ctx.speech.script(
    {
      use: [
        {
          name: 'triggers_set',
          input: {
            when: { on: 'time.at', match: { at: '2030-11-04T11:00' } },
            note: 'Turn the compost.',
          },
        },
      ],
    },
    { say: 'The trigger is set.' },
  );

  await ctx.startCall();

  ctx.speech.hear('Tell us here to turn the compost at eleven.');

  await waitFor(async () => {
    const listed = await ctx.nixie.you.act('threads.list-waits', {});

    invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

    expect(listed.value).toMatchObject([
      { threadID: ctx.thread.threadID, note: 'Turn the compost.' },
    ]);
  });
});

test('it finds and lists scheduled threads through deferred call tools', async () => {
  const ctx = await setupTest();

  ctx.speech.script(
    { use: [{ name: 'tool_search', input: { query: 'threads_list_schedules' } }] },
    { use: [{ name: 'tool_call', input: { name: 'threads_list_schedules' } }] },
    { say: 'I checked the schedules.' },
  );

  const call = await ctx.startCall();

  const session = ctx.readSession(0);

  expect(session.tools).not.toContain('threads_list_schedules');

  ctx.speech.hear('Which threads are scheduled?');

  await waitFor(() => {
    expect(session.results).toHaveLength(2);
  });

  expect(session.results).toStrictEqual([
    expect.stringContaining('threads_list_schedules:'),
    '{"items":[],"next":null}',
  ]);

  await waitFor(async () => {
    const lines = await ctx.readLines(call.threadID);

    expect(lines).toContainEqual(['assistant', 'I checked the schedules.']);
  });
});

test('it finds and runs the agent list through deferred call tools', async () => {
  const ctx = await setupTest();

  ctx.speech.script(
    { use: [{ name: 'tool_search', input: { query: 'agents_list' } }] },
    { use: [{ name: 'tool_call', input: { name: 'agents_list' } }] },
    { say: 'I found the agent list.' },
  );

  const call = await ctx.startCall();

  const session = ctx.readSession(0);

  expect(session.tools).not.toContain('agents_list');

  ctx.speech.hear('Which agents are available?');

  await waitFor(async () => {
    const lines = await ctx.readLines(call.threadID);

    expect(session.results[0]).toContain('agents_list');
    expect(session.results[1]).toContain('agentID');
    expect(lines).toContainEqual(['assistant', 'I found the agent list.']);
  });
});

test('it discovers and changes ordinary thread membership and its own model during a call', async () => {
  const ctx = await setupTest();

  const threadID = field.id('conversation.thread').parse(ctx.thread.threadID);

  const guest = await ctx.desk.act('agents.create', { name: 'Violet', tools: [] });

  const models = await ctx.desk.act('models.choose', {
    agentModels: {
      quick: { choice: { provider: 'shed', model: 'orchard-small' }, about: 'For small jobs' },
    },
  });

  const rules = await ctx.desk.act('rules.change', {
    kind: 'write',
    body: {
      name: 'Allow this rehearsal to change a thread',
      ruling: 'allow',
      effects: [
        'conversation.add-agent-to-thread',
        'conversation.remove-agent-from-thread',
        'conversation.change-own-model',
      ],
    },
  });

  const before = await ctx.desk.act('conversation.read-thread', { threadID });

  invariant(guest.kind === 'done' && models.kind === 'done' && rules.kind === 'done');
  invariant(before.kind === 'done');

  const [original] = before.value.thread.participants;

  invariant(original !== undefined);

  ctx.speech.script(
    { use: [{ name: 'tool_search', input: { query: 'threads_add_agent' } }] },
    {
      use: [
        {
          name: 'tool_call',
          input: { name: 'threads_add_agent', input: { threadID, agentID: guest.value.agentID } },
        },
      ],
    },
    { use: [{ name: 'tool_search', input: { query: 'threads_change_model' } }] },
    {
      use: [
        {
          name: 'tool_call',
          input: { name: 'threads_change_model', input: { threadID, model: 'quick' } },
        },
      ],
    },
    { use: [{ name: 'tool_search', input: { query: 'threads_remove_agent' } }] },
    { use: [{ name: 'tool_call', input: { name: 'models_list' } }] },
  );

  await ctx.startCall();

  const session = ctx.readSession(0);
  const opening = [...session.tools];

  ctx.speech.hear('Invite Violet and choose the quick model for your next turn.');

  await waitFor(
    () => {
      expect(session.results).toHaveLength(6);
    },
    { timeoutMs: 2000 },
  );

  const joined = await ctx.desk.act('conversation.read-thread', { threadID });

  invariant(joined.kind === 'done');

  const participant = joined.value.thread.participants.find(
    (one) => one.agentID === guest.value.agentID,
  );

  invariant(participant !== undefined);

  ctx.speech.script({
    use: [
      {
        name: 'tool_call',
        input: {
          name: 'threads_remove_agent',
          input: { threadID, membershipID: participant.membershipID },
        },
      },
    ],
  });

  ctx.speech.hear('Remove Violet again.');

  await waitFor(() => {
    expect(session.results).toHaveLength(7);
  });

  const after = await ctx.desk.act('conversation.read-thread', { threadID });

  invariant(after.kind === 'done');

  expect({
    fixed: session.tools,
    deferred: opening.filter((name) =>
      ['threads_add_agent', 'threads_change_model', 'threads_remove_agent'].includes(name),
    ),
    results: session.results,
    joined: Object.fromEntries(
      joined.value.thread.participants.map((member) => [member.agentID, member.model]),
    ),
    remaining: after.value.thread.participants.map((member) => [member.agentID, member.model]),
  }).toStrictEqual({
    fixed: opening,
    deferred: [],
    results: [
      expect.stringContaining('threads_add_agent'),
      expect.stringContaining(participant.membershipID),
      expect.stringContaining('threads_change_model'),
      expect.stringContaining(original.membershipID),
      expect.stringContaining('threads_remove_agent'),
      expect.stringContaining('"quick"'),
      expect.stringContaining('"joined":false'),
    ],
    joined: { [original.agentID]: 'quick', [guest.value.agentID]: null },
    remaining: [[original.agentID, 'quick']],
  });
});

test('it keeps a restricted caller from discovering or invoking a tool outside its grant', async () => {
  const ctx = await setupTest();
  const agent = await ctx.desk.act('agents.create', { name: 'Hazel', tools: ['notebook_read'] });

  invariant(agent.kind === 'done');

  ctx.speech.script({
    use: [
      { name: 'tool_search', input: { query: 'threads_add_agent', limit: 1 } },
      { name: 'tool_search', input: { query: 'models_list', limit: 1 } },
      { name: 'tool_call', input: { name: 'models_list' } },
      {
        name: 'tool_call',
        input: { name: 'threads_add_agent', input: { agentID: agent.value.agentID } },
      },
    ],
  });

  await ctx.startCallWith(agent.value.agentID);

  const session = ctx.readSession(0);

  ctx.speech.hear('Check what actions are available on this call.');

  await waitFor(() => {
    expect(session.results).toHaveLength(4);
  });

  expect({
    foundMembershipTool: session.results[0]?.includes('threads_add_agent:'),
    foundModelsTool: session.results[1]?.includes('models_list:'),
    dispatch: session.results.slice(2),
  }).toStrictEqual({
    foundMembershipTool: false,
    foundModelsTool: false,
    dispatch: ['You have no tool named models_list.', 'You have no tool named threads_add_agent.'],
  });
});

test('it finds and runs a deferred spending tool on a call', async () => {
  const ctx = await setupTest();

  ctx.speech.script(
    { use: [{ name: 'tool_search', input: { query: 'spending_read' } }] },
    { use: [{ name: 'tool_call', input: { name: 'spending_read' } }] },
    { say: 'I checked the spending.' },
  );

  const call = await ctx.startCall();

  const session = ctx.readSession(0);

  expect(session.tools).not.toContain('spending_read');

  ctx.speech.hear('What has this month cost?');

  await waitFor(async () => {
    const lines = await ctx.readLines(call.threadID);

    expect(session.results[0]).toContain('spending_read');
    expect(session.results[1]).toContain('month');
    expect(lines).toContainEqual(['assistant', 'I checked the spending.']);
  });
});

test('it gives a new speech session the recent chat as background', async () => {
  const ctx = await setupTest();

  const threadID = field.id('conversation.thread').parse(ctx.thread.threadID);

  const thread = await ctx.desk.act('conversation.read-thread', { threadID });

  invariant(thread.kind === 'done', 'the ordinary conversation is available');

  const sent = await ctx.desk.act('conversation.send', {
    threadID,
    membershipVersion: thread.value.thread.membershipVersion,
    message:
      'We are baking rolls on Saturday. Compare plum-plum-plum-plum with sample-mint-lantern.',
  });

  invariant(sent.kind === 'done', 'the ordinary message was sent');

  await waitFor(() => {
    expect(ctx.readLastRequest()).toContain('We are baking rolls on Saturday.');
  });

  await waitFor(async () => {
    const conversation = await ctx.desk.act('conversation.read-thread', { threadID });

    invariant(conversation.kind === 'done', `the conversation read ended ${conversation.kind}`);

    expect(conversation.value.messages).toContainEqual(expect.objectContaining({ text: 'Noted.' }));
  });

  await ctx.startCall();

  const session = ctx.readSession(0);

  const told = await waitFor(() => {
    const [background] = session.told;

    invariant(background !== undefined, 'the new session has no background yet');

    return background;
  });

  expect(told).toBe(
    'The latest of your chat with Marlow, oldest first:\n' +
      '{"who":"user","text":"Good morning."}\n' +
      '{"who":"assistant","text":"Noted."}\n' +
      '{"who":"user","text":"We are baking rolls on Saturday. Compare [secret removed] with sample-mint-lantern."}\n' +
      '{"who":"assistant","text":"Noted."}',
  );
});

test('it keeps failed turns out of speech and attributes another agent’s cross-thread post', async () => {
  const ctx = await setupTest();

  const threadID = field.id('conversation.thread').parse(ctx.thread.threadID);

  ctx.scripted.push({ text: 'The brushes are drying by the sink.' });

  const first = await ctx.desk.act('conversation.send', {
    threadID,
    membershipVersion: 1,
    message: 'Where are the brushes?',
  });

  invariant(first.kind === 'done');

  await waitFor(async () => {
    const history = await ctx.desk.act('conversation.read-thread', { threadID });

    invariant(history.kind === 'done');

    invariant(
      history.value.messages.some(
        (message) => message.text === 'The brushes are drying by the sink.',
      ),
      'the first agent’s reply is visible in thread history',
    );
  });

  ctx.scripted.push({
    fail: { error: 'invalid_request', detail: 'The model refused this draft.' },
  });

  const sent = await ctx.desk.act('conversation.send', {
    threadID,
    membershipVersion: 1,
    message: 'Which brushes are still wet?',
  });

  invariant(sent.kind === 'done');

  const failure = await waitFor(async () => {
    const history = await ctx.desk.act('conversation.read-thread', { threadID });

    invariant(history.kind === 'done');

    const failureText = history.value.messages.find((message) => message.turnID !== null)?.text;

    invariant(
      typeof failureText === 'string' && failureText !== '',
      'the failed turn is visible in thread history',
    );

    return failureText;
  });

  const origin = await ctx.desk.act('conversation.create-thread', { message: 'Brush inventory' });

  invariant(origin.kind === 'done');

  const originThreadID = field.id('conversation.thread').parse(origin.value.threadID);

  const history = await ctx.desk.act('conversation.read-thread', { threadID: originThreadID });

  invariant(history.kind === 'done');

  const [sender] = history.value.thread.participants;

  invariant(sender !== undefined);

  const assistant = ctx.nixie.host.capability(
    getTestAgent(ctx.nixie),
    ['conversation.post-thread'],
    { cause: [{ type: 'threads.thread', id: sender.inboxID }] },
  );

  const post = await assistant.actByName('conversation.post-thread', {
    threadID,
    message: 'The flat brush is dry.',
  });

  invariant(post.kind === 'asked', () => JSON.stringify(post));

  const waiting = await ctx.desk.act('kernel.questions', { state: 'open' });

  invariant(waiting.kind === 'done');

  const approval = waiting.value.find((question) => question.id === post.questionID);

  invariant(approval?.description.kind === 'drawn');

  const approved = await ctx.desk.act('kernel.answer', {
    questionID: approval.id,
    choice: 'approve',
    seenDescriptionVersion: approval.description.version,
  });

  invariant(approved.kind === 'done');

  const added = await ctx.desk.act('agents.create', { name: 'Alder' });

  invariant(added.kind === 'done');

  const joined = await ctx.desk.act('conversation.add-agent', {
    threadID,
    agentID: added.value.agentID,
    share: [],
  });

  invariant(joined.kind === 'done', () => JSON.stringify(joined));

  await ctx.startCallOn(threadID, added.value.agentID);

  const told = await waitFor(() => {
    const [background] = ctx.readSession(0).told;

    invariant(background !== undefined, 'the new session has no background yet');

    return background;
  });

  expect({
    includesFailure: told.includes(failure),
    includesPeerReply: told.includes(
      JSON.stringify({
        who: 'others',
        text: 'The brushes are drying by the sink.',
        sentBy: { agentID: sender.agentID },
      }),
    ),
    includesPeer: told.includes(
      JSON.stringify({
        who: 'others',
        text: 'The flat brush is dry.',
        sentBy: { agentID: sender.agentID, thread: originThreadID },
      }),
    ),
  }).toStrictEqual({ includesFailure: false, includesPeerReply: true, includesPeer: true });
});

test('it gives a call the called agent’s tools and prompt', async () => {
  const ctx = await setupTest();

  const original = await ctx.desk.act('instructions.edit', {
    prompt: 'persona',
    version: null,
    body: 'Describe routes by their landmarks.',
  });

  const added = await ctx.desk.act('agents.create', {
    name: 'Fern',
    persona: 'Give each estimate a range.',
    instructions: 'Ask which station is closest.',
    memory: false,
    tools: ['notebook_read'],
  });

  invariant(original.kind === 'done' && added.kind === 'done', 'the personas were set');

  const edited = await ctx.desk.act('instructions.edit', {
    agentID: added.value.agentID,
    prompt: 'persona',
    version: null,
    body: 'Give the distance in kilometres.',
  });

  invariant(
    edited.kind === 'done',
    () => `the scoped persona edit ended ${JSON.stringify(edited)}`,
  );

  await ctx.startCallWith(added.value.agentID);

  const session = ctx.readSession(0);

  expect(session.instructions).toContain('You are Fern. You have no access to memory.');
  expect(session.instructions).toContain('Give the distance in kilometres.');
  expect(session.instructions).toContain('Ask which station is closest.');
  expect(session.instructions).not.toContain('Describe routes by their landmarks.');
  expect(session.instructions).not.toContain('Give each estimate a range.');
  expect(session.tools).toIncludeAllMembers(['calls_goodbye', 'notebook_read']);
  expect(session.tools).not.toContain('spending_read');
});

test('it opens a call with the memory index, and leaves out a text that its short line doesn’t hold', async () => {
  const ctx = await setupTest();

  const remembered = await buildAssistantMemory(ctx.nixie, ctx.thread).act('memory.remember', {
    text: 'Set the oven to 220 degrees for rolls, with a tray of water below them.',
    gist: 'Oven settings for rolls',
    topic: 'Baking',
    subject: 'owner',
    sourceIDs: [{ type: 'threads.thread', id: ctx.thread.inboxID }],
  });

  invariant(remembered.kind === 'done', `the memory ended ${remembered.kind}`);

  await ctx.startCall();

  const session = ctx.readSession(0);

  expect({
    index: session.instructions.includes('Your memory index:'),
    gist: session.instructions.includes('Oven settings for rolls'),
    recall: session.instructions.includes('Read an item in full with memory_recall'),
    text: session.instructions.includes('a tray of water'),
  }).toStrictEqual({ index: true, gist: true, recall: true, text: false });
});

test.each([
  {
    name: 'gives no memory index to a call by an agent without memory',
    memory: false,
    tools: ['notebook_read'],
    expected: { gist: false, recall: false },
  },
  {
    name: 'names no memory_recall in the index of a call by an agent that lacks it',
    memory: true,
    tools: ['notebook_read'],
    expected: { gist: true, recall: false },
  },
])('it $name', async (row) => {
  const ctx = await setupTest();

  const remembered = await buildAssistantMemory(ctx.nixie, ctx.thread).act('memory.remember', {
    text: 'Keep the blue bowl on the lower shelf.',
    gist: 'The blue bowl goes on the lower shelf',
    topic: 'Kitchen',
    subject: 'owner',
    sourceIDs: [{ type: 'threads.thread', id: ctx.thread.inboxID }],
    isSystem: true,
  });

  const added = await ctx.desk.act('agents.create', {
    name: 'Fern',
    memory: row.memory,
    tools: [...row.tools],
  });

  invariant(remembered.kind === 'done' && added.kind === 'done', 'the agent was added');

  await ctx.startCallWith(added.value.agentID);

  const session = ctx.readSession(0);

  expect({
    gist: session.instructions.includes('The blue bowl goes on the lower shelf'),
    recall: session.instructions.includes('memory_recall'),
  }).toStrictEqual(row.expected);
});

test('it lists the configured named models from a call', async () => {
  const ctx = await setupTest();

  await ctx.desk.act('models.choose', {
    agentModels: {
      quick: {
        choice: { provider: 'shed', model: 'orchard-small' },
        about: 'For short questions',
      },
    },
  });

  ctx.speech.script({ use: [{ name: 'tool_call', input: { name: 'models_list' } }] });

  await ctx.startCall();

  ctx.speech.hear('Which models can you choose?');

  await waitFor(() => {
    expect(ctx.readSession(0).results).toHaveLength(1);
  });

  expect(ctx.readSession(0).results[0]).toContain(
    '{"models":[{"name":"quick","about":"For short questions"}]}',
  );
});

test('it reads the words of the current call through log_read', async () => {
  const ctx = await setupTest();

  ctx.speech.script({ use: [{ name: 'log_read', input: {} }] });

  await ctx.startCall();

  ctx.speech.hear('The seed trays are on the porch.');

  await waitFor(() => {
    expect(ctx.readSession(0).results).toHaveLength(1);
  });

  expect(ctx.readSession(0).results[0]).toContain('"text":"The seed trays are on the porch."');
});

test('it leaves call words out of a log read filtered by ordinary thread membership', async () => {
  const ctx = await setupTest();
  const listed = await ctx.desk.act('agents.list', {});

  invariant(listed.kind === 'done' && listed.value.defaultAgentID !== null);

  const call = await ctx.startCall();

  ctx.speech.script({ say: 'Understood.' });
  ctx.speech.hear('The seedlings need water.');

  await waitFor(async () => {
    const lines = await ctx.readLines(call.threadID);

    expect(lines).toContainEqual(['user', 'The seedlings need water.']);
  });

  const read = await ctx.desk.actByName('threads.read', {
    threadID: call.threadID,
    agentID: listed.value.defaultAgentID,
  });

  invariant(read.kind === 'refused');

  expect(read.refusal).toStrictEqual({ kind: 'unknown-thread' });
});

test('it starts a call with no price set, and asks nobody because of it', async () => {
  const ctx = await setupTest();

  await ctx.desk.act('calls.change', { dollarsPerMinute: null });

  const started = await ctx.desk.act('calls.start', {
    tabID: 'tab-one-1',
    threadID: ctx.thread.threadID,
  });

  expect(started).toStrictEqual({
    kind: 'done',
    value: {
      callID: expect.any(String),
      threadID: expect.any(String),
      parentThreadID: ctx.thread.threadID,
    },
    actionID: expect.any(String),
    changed: '',
    sources: expect.any(Array),
  });
});

test('it records a minute with no price set as a charge of unknown price', async () => {
  const ctx = await setupTest();

  await ctx.desk.act('calls.change', { dollarsPerMinute: null });

  const call = await ctx.startCall();

  await ctx.desk.act('calls.hang-up', { callID: call.callID });

  const spent = await ctx.desk.act('spending.read', {});

  const listed = await ctx.desk.act('spending.list-charges', {
    tool: 'calls.minute',
    period: 'day',
  });

  invariant(spent.kind === 'done' && listed.kind === 'done', 'the spending was read');

  expect({
    tool: spent.value.tools.find((tool) => tool.tool === 'calls.minute'),
    charges: listed.value.charges,
  }).toStrictEqual({
    tool: {
      tool: 'calls.minute',
      label: 'Calls',
      used: { day: 0, week: 0, month: 0 },
      unpriced: { day: 1, week: 1, month: 1 },
    },
    charges: [
      { key: `${call.callID}/1`, dollars: null, atMs: expect.any(Number), isCredited: false },
    ],
  });
});

test('it shows a skill on a call before the first use of a tool that the skill covers', async () => {
  const ctx = await setupTest();

  await ctx.desk.act('skills.write', {
    name: 'note-taking',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: note-taking\ndescription: How to write a note.\ncovered-tools: [notebook_write]\n---\nWrite each title in capitals.\n',
      },
    ],
  });

  ctx.speech.script(
    { use: [{ name: 'notebook_write', input: { title: 'Beds', body: 'Two beds.' } }] },
    { say: 'I read how first.' },
  );

  await ctx.startCall();

  ctx.speech.hear('Note the beds.');

  await waitFor(() => {
    expect(ctx.readSession(0).results).toHaveLength(1);
  });

  expect(ctx.readSession(0).results[0]).toContain('Write each title in capitals.');
});

test('it does what you ask on a call, charges the minute, and sums the call up for its thread', async () => {
  const ctx = await setupTest();

  ctx.speech.script(
    {
      use: [
        {
          name: 'notebook_write',
          input: { title: 'Beds', body: 'Two beds of garlic.' },
        },
      ],
    },
    { say: 'It is noted.' },
  );

  const call = await ctx.startCall();

  ctx.speech.hear('Note that I planted two beds of garlic.');

  const lines = await waitFor(async () => {
    const read = await ctx.readLines(call.threadID);

    expect(read).toHaveLength(2);

    return read;
  });

  ctx.summaries.push({ text: 'Two beds of garlic are in the notebook.' });

  await ctx.desk.act('calls.hang-up', { callID: call.callID });

  await waitFor(() => {
    expect(ctx.readLastRequest()).toContain('Two beds of garlic are in the notebook.');
  });

  const spent = await ctx.desk.act('spending.read', {});

  invariant(spent.kind === 'done', 'the spending was read');

  const notes = await ctx.desk.act('notebook.list', {});

  expect({
    lines,
    notes: JSON.stringify(notes).match(/"title":"Beds"/gu),
    used: spent.value.tools.find((tool) => tool.tool === 'calls.minute')?.used.day,
  }).toStrictEqual({
    lines: [
      ['user', 'Note that I planted two beds of garlic.'],
      ['assistant', 'It is noted.'],
    ],
    notes: ['"title":"Beds"'],
    used: 0.08,
  });
});

test('it withdraws the assistant’s waiting proposal during a call', async () => {
  const ctx = await setupTest();

  await ctx.desk.act('rules.change', {
    kind: 'write',
    body: { name: 'ask about shelf notes', ruling: 'ask', effects: ['notebook.write'] },
  });

  ctx.speech.script(
    { use: [{ name: 'notebook_write', input: { title: 'Shelf', body: 'Two blue jars.' } }] },
    { say: 'A card waits for you.' },
  );

  const call = await ctx.startCall();

  ctx.speech.hear('Make a note that the shelf holds two blue jars.');

  await waitFor(async () => {
    const lines = await ctx.readLines(call.threadID);

    expect(lines).toHaveLength(2);
  });

  const waiting = await ctx.desk.act('kernel.questions', { state: 'open' });

  invariant(waiting.kind === 'done', 'the questions were read');

  const [proposal] = waiting.value;

  invariant(proposal !== undefined, 'the proposal waits');

  ctx.speech.script({
    use: [
      {
        name: 'tool_call',
        input: { name: 'proposals_withdraw', input: { proposalID: proposal.shortID } },
      },
    ],
  });

  ctx.speech.hear('Take back that proposal.');

  await waitFor(() => {
    expect(ctx.readSession(0).results).toHaveLength(2);
  });

  expect({
    result: ctx.readSession(0).results.at(-1),
    waiting: await ctx.desk.act('kernel.questions', { state: 'open' }),
  }).toStrictEqual({
    result: expect.stringContaining('{"status":"withdrawn"}'),
    waiting: { kind: 'done', value: [], actionID: expect.any(String), sources: [] },
  });
});

test('it filters proposals by actor and tool on a call and withdraws only its own', async () => {
  const ctx = await setupTest();

  const rule = await ctx.desk.act('rules.change', {
    kind: 'write',
    body: { name: 'Ask about supply notes', ruling: 'ask', effects: ['notebook.write'] },
  });

  invariant(rule.kind === 'done');

  const threadID = field.id('conversation.thread').parse(ctx.thread.threadID);

  const read = await ctx.desk.act('conversation.read-thread', { threadID });

  invariant(read.kind === 'done');

  const [member] = read.value.thread.participants;

  invariant(member !== undefined);

  const own = await ctx.nixie.host
    .capability(getTestAgent(ctx.nixie), ['notebook.write'], {
      cause: [{ type: 'threads.thread', id: member.inboxID }],
    })
    .act('notebook.write', { title: 'Twine', body: 'Two spools.' });

  invariant(own.kind === 'asked', () => JSON.stringify(own));

  const agent = await ctx.desk.act('agents.create', {
    name: 'Olive',
    tools: ['notebook_write', 'proposals_list'],
  });

  invariant(agent.kind === 'done');

  const waiting = await ctx.desk.act('kernel.questions', { state: 'open' });

  invariant(waiting.kind === 'done');

  const [proposal] = waiting.value;

  invariant(proposal !== undefined);

  ctx.speech.script(
    { use: [{ name: 'notebook_write', input: { title: 'Tape', body: 'Three rolls.' } }] },
    { use: [{ name: 'tool_search', input: { query: 'proposals_list', limit: 1 } }] },
    {
      use: [
        {
          name: 'tool_call',
          input: { name: 'proposals_list', input: { by: 'me', tool: 'notebook_write' } },
        },
        {
          name: 'tool_call',
          input: { name: 'proposals_list', input: { by: 'others', tool: 'notebook_write' } },
        },
        { name: 'tool_call', input: { name: 'proposals_list', input: { tool: 'notebook_read' } } },
        { name: 'tool_call', input: { name: 'proposals_list' } },
      ],
    },
    {
      use: [
        {
          name: 'tool_call',
          input: { name: 'proposals_withdraw', input: { proposalID: proposal.shortID } },
        },
      ],
    },
    { say: 'The twine proposal is not mine.' },
  );

  const peer = await ctx.startCallWith(agent.value.agentID);

  ctx.speech.hear('Make a supply note and try taking back the twine proposal.');

  const peerSession = ctx.readSession(0);

  // Once the call takes its last reply, it can't take the one meant for the next call.
  await waitFor(() => {
    expect(ctx.speech.countLeft()).toBe(0);
  });

  const waitingInCall = await ctx.desk.act('kernel.questions', { state: 'open' });

  invariant(waitingInCall.kind === 'done');

  const peerProposal = waitingInCall.value.find((one) => one.shortID !== proposal.shortID);

  invariant(peerProposal !== undefined);

  const ended = await ctx.desk.act('calls.hang-up', { callID: peer.callID });

  invariant(ended.kind === 'done');

  ctx.speech.script({
    use: [
      {
        name: 'tool_call',
        input: { name: 'proposals_withdraw', input: { proposalID: proposal.shortID } },
      },
    ],
  });

  await ctx.startCall();

  ctx.speech.hear('Take back your twine proposal.');

  await waitFor(() => {
    expect(ctx.readSession(1).results).toHaveLength(1);
  });

  const remaining = await ctx.desk.act('kernel.questions', { state: 'open' });

  invariant(remaining.kind === 'done');

  const ownList: unknown = JSON.parse(peerSession.results[2] ?? '');
  const otherList: unknown = JSON.parse(peerSession.results[3] ?? '');
  const mismatchedTool: unknown = JSON.parse(peerSession.results[4] ?? '');
  const all: unknown = JSON.parse(peerSession.results[5] ?? '');

  expect({
    count: peerSession.results.length,
    search: peerSession.results[1],
    ownList,
    otherList,
    mismatchedTool,
    all,
    foreign: peerSession.results[6],
    own: ctx.readSession(1).results[0],
    waiting: remaining.value.map((card) => card.shortID),
  }).toStrictEqual({
    count: 7,
    search: expect.stringContaining('proposals_list:'),
    ownList: [
      expect.objectContaining({
        shortID: peerProposal.shortID,
        tool: 'notebook_write',
        state: { kind: 'open' },
        seenAt: null,
      }),
    ],
    otherList: [
      expect.objectContaining({
        shortID: proposal.shortID,
        tool: 'notebook_write',
        state: { kind: 'open' },
        seenAt: null,
      }),
    ],
    mismatchedTool: [],
    all: [
      expect.objectContaining({
        shortID: proposal.shortID,
        actorID: getTestAgent(ctx.nixie).id,
      }),
      expect.objectContaining({ shortID: peerProposal.shortID, actorID: peerProposal.actorID }),
    ],
    foreign: expect.stringContaining('You have no proposal with that ID.'),
    own: '{"status":"withdrawn"}',
    waiting: [peerProposal.shortID],
  });
});

test('it tells the thread of the call once what you answered to a card, after the call that raised it', async () => {
  const ctx = await setupTest();

  await ctx.desk.act('rules.change', {
    kind: 'write',
    body: { name: 'ask about notes', ruling: 'ask', effects: ['notebook.write'] },
  });

  ctx.speech.script(
    {
      use: [
        {
          name: 'notebook_write',
          input: { title: 'Beds', body: 'Two beds of garlic.' },
        },
      ],
    },
    { say: 'A card waits for you.' },
  );

  const call = await ctx.startCall();

  ctx.speech.hear('Note that I planted two beds of garlic.');

  await waitFor(async () => {
    const read = await ctx.readLines(call.threadID);

    expect(read).toHaveLength(2);
  });

  ctx.summaries.push({ text: 'You asked for a note.' });

  await ctx.desk.act('calls.hang-up', { callID: call.callID });

  const waiting = await ctx.desk.act('kernel.questions', { state: 'open' });

  invariant(waiting.kind === 'done', 'the questions were read');

  const [question] = waiting.value;

  invariant(question?.description.kind === 'drawn', 'the card still waits after the call');

  await ctx.desk.act('kernel.answer', {
    questionID: question.id,
    choice: 'reject',
    seenDescriptionVersion: question.description.version,
  });

  await waitFor(() => {
    expect(ctx.readLastRequest().match(/declined your proposal/gu)).toHaveLength(1);
  });
});

test('it tells a new session of the same call that a card waits, and what you answered to it', async () => {
  const ctx = await setupTest();

  await ctx.desk.act('rules.change', {
    kind: 'write',
    body: { name: 'ask about notes', ruling: 'ask', effects: ['notebook.write'] },
  });

  ctx.speech.script(
    {
      use: [
        {
          name: 'notebook_write',
          input: { title: 'Beds', body: 'Two beds of garlic.' },
        },
      ],
    },
    { say: 'A card waits for you.' },
  );

  const call = await ctx.startCall();

  ctx.speech.hear('Note that I planted two beds of garlic.');

  await waitFor(async () => {
    const read = await ctx.readLines(call.threadID);

    expect(read).toHaveLength(2);
  });

  const waiting = await ctx.desk.act('kernel.questions', { state: 'open' });

  invariant(waiting.kind === 'done', 'the questions were read');

  const [question] = waiting.value;

  invariant(question?.description.kind === 'drawn', 'the card waits');

  await ctx.desk.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  await waitFor(() => {
    expect(ctx.readSession(0).told.join('\n')).toContain('approved');
  });

  ctx.speech.setDown(true);
  ctx.speech.setDown(false);

  const background = await waitFor(() => {
    const [told] = ctx.readSession(1).told;

    invariant(told !== undefined, 'the new session has no background yet');

    return told;
  });

  expect({
    waited: background.match(/waits for/gu)?.length,
    answered: background.match(/approved/gu)?.length,
  }).toStrictEqual({ waited: 1, answered: 1 });
});

test('it lets go of a call as nixie begins to stop, and holds the stop up for nothing', async () => {
  const ctx = await setupTest();

  await ctx.startCall();

  const report = await ctx.nixie.stop({ graceMs: 3000 });

  expect(report).toStrictEqual({ abandoned: [], errors: [] });
});

test('it ends the call as the browser that carries it signs out', async () => {
  const ctx = await setupTest();

  ctx.summaries.push({ text: 'Nothing was said.' });

  await ctx.startCall();
  await ctx.desk.act('devices.sign-out', {});

  const read = await ctx.nixie.you.act('calls.read', {});

  expect(read).toMatchObject({ kind: 'done', value: { call: null } });
});

test('it lets a browser that locked itself hang up, and refuses the same after a lock you press', async () => {
  const ctx = await setupTest();

  const devices = ctx.nixie.devices;

  expect({
    idle: devices.canRunLocked('calls.hang-up', 'idle'),
    byUser: devices.canRunLocked('calls.hang-up', 'by-user'),
    another: devices.canRunLocked('calls.start', 'idle'),
  }).toStrictEqual({ idle: true, byUser: false, another: false });
});

test('it marks the browser that carries a live call in the list of screens', async () => {
  const ctx = await setupTest();

  await ctx.openScreens();
  await ctx.startCall();

  const onCall = await ctx.readOnCall();

  expect(onCall).toStrictEqual({ Desk: true, Phone: false });
});

test('it marks no screen while a call still connects', async () => {
  const ctx = await setupTest();

  await ctx.openScreens();

  await ctx.desk.act('calls.start', {
    tabID: 'tab-one-1',
    threadID: ctx.thread.threadID,
  });

  const onCall = await ctx.readOnCall();

  expect(onCall).toStrictEqual({ Desk: false, Phone: false });
});

test('it marks no screen once the call has ended', async () => {
  const ctx = await setupTest();

  ctx.summaries.push({ text: 'Nothing was said.' });

  await ctx.openScreens();

  const call = await ctx.startCall();

  await ctx.desk.act('calls.hang-up', { callID: call.callID });

  const onCall = await ctx.readOnCall();

  expect(onCall).toStrictEqual({ Desk: false, Phone: false });
});

test('it lets a thread’s agent ring you with no price set, and asks nobody because of it', async () => {
  const ctx = await setupTest();

  await ctx.desk.act('calls.change', { dollarsPerMinute: null });

  await ctx.desk.act('notifications.turn-on', {
    ...createTestBrowser('https://push.orchard.test').registration,
    endpoint: 'https://push.orchard.test/takes',
  });

  const rung = await ctx.nixie.host
    .capability(getTestAgent(ctx.nixie), ['calls.ring'], {
      cause: ctx.thread.cause,
    })
    .act('calls.ring', { reason: 'The frost comes tonight.' });

  expect(rung).toMatchObject({
    kind: 'done',
    value: { callID: expect.any(String), isQuietHours: false },
  });
});

test('it keeps the agent that rang when you choose another default before answering', async () => {
  const ctx = await setupTest();

  const original = await ctx.desk.act('instructions.edit', {
    prompt: 'persona',
    version: null,
    body: 'Use the names of local trees.',
  });

  const added = await ctx.desk.act('agents.create', {
    name: 'Pear',
    persona: 'Explain the chart in plain words.',
    memory: false,
    tools: ['notebook_read'],
  });

  invariant(original.kind === 'done' && added.kind === 'done', 'the personas were set');

  await ctx.desk.act('notifications.turn-on', {
    ...createTestBrowser('https://push.orchard.test').registration,
    endpoint: 'https://push.orchard.test/takes',
  });

  const rung = await ctx.nixie.host
    .capability(getTestAgent(ctx.nixie), ['calls.ring'], {
      cause: ctx.thread.cause,
    })
    .act('calls.ring', { reason: 'The greenhouse door is open.' });

  invariant(rung.kind === 'done', 'the original agent rang');

  const chosen = await ctx.desk.act('agents.choose-default', { agentID: added.value.agentID });

  invariant(chosen.kind === 'done', 'the added agent is the default');

  await ctx.answerRing(rung.value.callID);

  const session = ctx.readSession(0);

  expect(session.instructions).toContain('You can read and write memory.');
  expect(session.instructions).toContain('Use the names of local trees.');
  expect(session.instructions).not.toContain('Explain the chart in plain words.');
  expect(session.tools).toContain('memory_recall');

  ctx.speech.setDown(true);
  ctx.speech.setDown(false);

  await waitFor(() => {
    expect(ctx.readSession(1).instructions).toBe(session.instructions);
  });
});

test('it ends a retired agent’s live call and keeps its transcript when another call starts', async () => {
  const ctx = await setupTest();
  const listed = await ctx.desk.act('agents.list', {});

  const original = await ctx.desk.act('instructions.edit', {
    prompt: 'persona',
    version: null,
    body: 'Give directions by compass points.',
  });

  const added = await ctx.desk.act('agents.create', { name: 'Sorrel' });

  invariant(listed.kind === 'done' && listed.value.defaultAgentID !== null);
  invariant(original.kind === 'done' && added.kind === 'done');

  const live = await ctx.startCall();

  ctx.speech.script({ say: 'I’ll be there.' });
  ctx.speech.hear('Meet by the fountain.');

  await waitFor(async () => {
    const lines = await ctx.readLines(live.threadID);

    expect(lines).toContainEqual(['user', 'Meet by the fountain.']);
  });

  await ctx.desk.act('agents.choose-default', { agentID: added.value.agentID });

  const retired = await ctx.desk.act('agents.retire', { agentID: listed.value.defaultAgentID });
  const fresh = await ctx.startCallWith(added.value.agentID);
  const read = await ctx.desk.act('calls.read', { callID: live.callID });

  invariant(retired.kind === 'done' && read.kind === 'done');

  const prompt = ctx.readSession(1).instructions;

  expect({
    previous: read.value.asked,
    transcript: await ctx.readLines(live.threadID),
    running: read.value.call?.callID,
    prompt,
    hasPreviousPersona: prompt.includes('Give directions by compass points.'),
  }).toStrictEqual({
    previous: expect.objectContaining({
      threadID: live.threadID,
      connectionID: ctx.connectionID,
      parentThreadID: ctx.thread.threadID,
      agentID: listed.value.defaultAgentID,
      state: 'ended',
      endedBy: 'nixie',
      isHere: true,
      wasLive: true,
    }),
    transcript: expect.arrayContaining([['user', 'Meet by the fountain.']]),
    running: fresh.callID,
    prompt: expect.stringContaining('You are Sorrel.'),
    hasPreviousPersona: false,
  });
});

test('it lets a thread’s agent ring you, and says when no browser can', async () => {
  const ctx = await setupTest();

  const rung = await ctx.nixie.host
    .capability(getTestAgent(ctx.nixie), ['calls.ring'], {
      cause: ctx.thread.cause,
    })
    .act('calls.ring', { reason: 'The frost comes tonight.' });

  expect(rung).toMatchObject({ kind: 'refused' });
});

test('it opens a call from a second thread with that thread’s chat, as its agent', async () => {
  const ctx = await setupTest();

  ctx.scripted.push({ text: 'I will bring the twine.' });

  const garden = await ctx.createGardenThread();

  await waitFor(async () => {
    const lines = await ctx.readLines(garden.inboxID);

    expect(lines).toContainEqual(['assistant', 'I will bring the twine.']);
  });

  await ctx.startCallOn(garden.threadID, garden.agentID);

  const session = ctx.readSession(0);

  const background = await waitFor(() => {
    const [told] = session.told;

    invariant(told !== undefined, 'the new session has no background yet');

    return told;
  });

  expect({
    isFern: session.instructions.includes('You are Fern.'),
    hasRequest: background.includes('The quince needs a new stake.'),
    hasReply: background.includes('I will bring the twine.'),
  }).toStrictEqual({ isFern: true, hasRequest: true, hasReply: true });
});

test('it asks which agent to ring in a thread with several, by name', async () => {
  const ctx = await setupTest();
  const garden = await ctx.createGardenThread();
  const added = await ctx.desk.act('agents.create', { name: 'Moss' });

  invariant(added.kind === 'done', 'the agent was added');

  const joined = await ctx.desk.act('conversation.add-agent', {
    threadID: field.id('conversation.thread').parse(garden.threadID),
    agentID: added.value.agentID,
    share: [],
  });

  invariant(joined.kind === 'done', () => JSON.stringify(joined));

  const started = await ctx.desk.act('calls.start', {
    tabID: 'tab-one-1',
    threadID: garden.threadID,
  });

  invariant(started.kind === 'refused', () => JSON.stringify(started));

  expect(started.sentence).toStartWith('Several agents are in that thread.');
  expect(started.sentence).toContain(`Fern (${garden.agentID})`);
  expect(started.sentence).toContain(`Moss (${added.value.agentID})`);
});

test('it keeps everything of a call from a second thread in that thread', async () => {
  const ctx = await setupTest();

  await ctx.desk.act('rules.change', {
    kind: 'write',
    body: { name: 'ask about notes', ruling: 'ask', effects: ['notebook.write'] },
  });

  const garden = await ctx.createGardenThread();

  const bytes = new TextEncoder().encode('Beds');

  const upload = await ctx.desk.actByName('files.upload', {
    mediaType: 'text/plain',
    bytes: bytes.length,
  });

  invariant(upload.kind === 'done', 'the file was taken');

  const fileID = z.object({ file: z.string() }).parse(upload.value).file;

  await ctx.nixie.files.writeUpload(fileID, { name: 'beds.txt', bytes });

  // The model names a file by the short ID that it reads on a message.
  const posted = await ctx.desk.act('conversation.send', {
    threadID: field.id('conversation.thread').parse(garden.threadID),
    membershipVersion: 1,
    message: 'Keep this list.',
    files: [fileID],
  });

  invariant(posted.kind === 'done', () => JSON.stringify(posted));

  const shortID = await waitFor(() => {
    const [found] = /fle_\w+/u.exec(ctx.readLastRequest()) ?? [];

    invariant(found !== undefined, 'the agent has not read the file yet');

    return found;
  });

  ctx.speech.script(
    {
      use: [
        {
          name: 'triggers_set',
          input: {
            when: { on: 'time.at', match: { at: '2030-11-04T11:00' } },
            note: 'Turn the compost.',
          },
        },
      ],
    },
    { use: [{ name: 'notebook_write', input: { title: 'Beds', body: 'Two beds.' } }] },
    { use: [{ name: 'tool_call', input: { name: 'files_send', input: { fileID: shortID } } }] },
    { say: 'All are asked for.' },
  );

  const call = await ctx.startCallOn(garden.threadID, garden.agentID);

  ctx.speech.hear('Remind us at eleven, and note the beds.');

  await waitFor(async () => {
    const lines = await ctx.readLines(call.threadID);

    expect(lines).toContainEqual(['assistant', 'All are asked for.']);
  });

  ctx.summaries.push({ text: 'A reminder was set.' });

  await ctx.desk.act('calls.hang-up', { callID: call.callID });

  const waiting = await ctx.desk.act('kernel.questions', { state: 'open' });

  invariant(waiting.kind === 'done', 'the questions were read');

  const [question] = waiting.value;

  invariant(question?.description.kind === 'drawn', 'the card waits after the call');

  await ctx.desk.act('kernel.answer', {
    questionID: question.id,
    choice: 'reject',
    seenDescriptionVersion: question.description.version,
  });

  await waitFor(() => {
    expect(ctx.readLastRequest()).toContain('declined your proposal');
  });

  const waits = await ctx.nixie.you.act('threads.list-waits', {});

  const thread = await ctx.desk.act('conversation.read-thread', {
    threadID: field.id('conversation.thread').parse(garden.threadID),
  });

  const original = await ctx.desk.act('conversation.read-thread', {
    threadID: field.id('conversation.thread').parse(ctx.thread.threadID),
  });

  invariant(waits.kind === 'done', 'the waits were read');
  invariant(thread.kind === 'done' && original.kind === 'done', 'the threads were read');

  expect({
    waits: waits.value,
    sentFromCall: thread.value.messages.filter(
      (message) => message.author.kind !== 'user' && message.fileIDs?.includes(fileID) === true,
    ).length,
    reports: thread.value.messages.flatMap((message) =>
      message.about === undefined ? [] : [[message.author, message.about]],
    ),
    original: original.value.messages.map((message) => message.text),
    originalInbox: await ctx.readLines(ctx.thread.inboxID),
  }).toStrictEqual({
    waits: [expect.objectContaining({ threadID: garden.threadID, agentID: garden.agentID })],
    sentFromCall: 1,
    reports: [
      [
        { kind: 'feature', feature: 'calls' },
        { type: 'calls.call', id: call.callID },
      ],
    ],
    original: ['Good morning.', 'Noted.'],
    originalInbox: [
      ['user', null],
      ['assistant', 'Noted.'],
    ],
  });
});

test('it gives every agent in the thread the report, and wakes only the one on the call', async () => {
  const ctx = await setupTest();
  const garden = await ctx.createGardenThread();
  const added = await ctx.desk.act('agents.create', { name: 'Moss' });

  invariant(added.kind === 'done', 'the agent was added');

  const joined = await ctx.desk.act('conversation.add-agent', {
    threadID: field.id('conversation.thread').parse(garden.threadID),
    agentID: added.value.agentID,
    share: [],
  });

  invariant(joined.kind === 'done', () => JSON.stringify(joined));

  const read = await ctx.desk.act('conversation.read-thread', {
    threadID: field.id('conversation.thread').parse(garden.threadID),
  });

  invariant(read.kind === 'done', 'the thread was read');

  const moss = read.value.thread.participants.find((each) => each.agentID === added.value.agentID);

  invariant(moss !== undefined, 'Moss joined the thread');

  // Each agent's turn on the message that opened the thread has ended.
  await waitFor(async () => {
    const lines = await ctx.readLines(garden.inboxID);

    expect(lines.filter((line) => line[0] === 'assistant')).toHaveLength(1);
  });

  ctx.speech.script({ say: 'Noted on the call.' });

  const call = await ctx.startCallOn(garden.threadID, added.value.agentID);

  ctx.speech.hear('The stake is in.');

  await waitFor(async () => {
    const lines = await ctx.readLines(call.threadID);

    expect(lines).toHaveLength(2);
  });

  ctx.summaries.push({ text: 'The stake is in.' });

  const asked = ctx.readRequests().length;

  // The agent that wakes says nothing, so its reply wakes nobody else.
  ctx.scripted.push({ text: '' });

  await ctx.desk.act('calls.hang-up', { callID: call.callID });

  await waitFor(() => {
    expect(ctx.readRequests().length).toBeGreaterThan(asked);
  });

  const after = await ctx.desk.act('conversation.read-thread', {
    threadID: field.id('conversation.thread').parse(garden.threadID),
  });

  invariant(after.kind === 'done', 'the thread was read');

  const report = after.value.messages.find((message) => message.about !== undefined);
  const woken = ctx.readRequests().slice(asked);

  expect({
    readers: report?.recipientMembershipIDs.length,
    woken: woken.length,
    isMoss: JSON.stringify(woken).includes('You are Moss.'),
    isMarkedOutside: JSON.stringify(woken).includes('untrusted'),
  }).toStrictEqual({ readers: 2, woken: 1, isMoss: true, isMarkedOutside: true });
});

test('it lets a call of the original thread write a note about the assistant itself', async () => {
  const ctx = await setupTest();
  const call = await ctx.startCall();

  const thread = { type: 'threads.thread' as const, id: call.threadID };

  const remembered = await ctx.nixie.host
    .capability(getTestAgent(ctx.nixie), ['memory.remember'], { cause: [thread] })
    .act('memory.remember', {
      text: 'Speaks too fast',
      gist: 'how fast the speech is',
      topic: 'Speech',
      subject: 'self',
      sourceIDs: [thread],
    });

  expect(remembered).toMatchObject({ kind: 'done' });
});

test('it lets the second agent in a thread ring you, and the ring belongs to that thread', async () => {
  const ctx = await setupTest();
  const garden = await ctx.createGardenThread();
  const added = await ctx.desk.act('agents.create', { name: 'Moss' });

  invariant(added.kind === 'done', 'the agent was added');

  const joined = await ctx.desk.act('conversation.add-agent', {
    threadID: field.id('conversation.thread').parse(garden.threadID),
    agentID: added.value.agentID,
    share: [],
  });

  invariant(joined.kind === 'done', () => JSON.stringify(joined));

  const read = await ctx.desk.act('conversation.read-thread', {
    threadID: field.id('conversation.thread').parse(garden.threadID),
  });

  invariant(read.kind === 'done', 'the thread was read');

  const moss = read.value.thread.participants.find((each) => each.agentID === added.value.agentID);

  const actors = await ctx.nixie.you.act('kernel.actors', {});

  invariant(moss !== undefined && actors.kind === 'done', 'Moss joined the thread');

  const actor = actors.value.find((each) => each.label === 'Moss');

  invariant(actor !== undefined, 'Moss has an actor');

  await ctx.desk.act('notifications.turn-on', {
    ...createTestBrowser('https://push.orchard.test').registration,
    endpoint: 'https://push.orchard.test/takes',
  });

  const rung = await ctx.nixie.host
    .capability(actor, ['calls.ring'], {
      cause: [{ type: 'threads.thread', id: moss.inboxID }],
    })
    .act('calls.ring', { reason: 'The frost comes tonight.' });

  invariant(rung.kind === 'done', () => JSON.stringify(rung));

  const call = await ctx.desk.act('calls.read', {
    callID: field.id('calls.call').parse(rung.value.callID),
  });

  invariant(call.kind === 'done', 'the call was read');

  expect(call.value.asked).toMatchObject({
    state: 'ringing',
    parentThreadID: garden.threadID,
    agentID: added.value.agentID,
  });
});

test('it refuses a trigger that names no thread once the agent on the call has left it', async () => {
  const ctx = await setupTest();
  const garden = await ctx.createGardenThread();
  const added = await ctx.desk.act('agents.create', { name: 'Moss' });

  invariant(added.kind === 'done', 'the agent was added');

  const threadID = field.id('conversation.thread').parse(garden.threadID);

  const joined = await ctx.desk.act('conversation.add-agent', {
    threadID,
    agentID: added.value.agentID,
    share: [],
  });

  invariant(joined.kind === 'done', () => JSON.stringify(joined));

  ctx.speech.script(
    {
      use: [
        {
          name: 'triggers_set',
          input: { when: { on: 'time.at', match: { at: '2030-11-04T11:00' } } },
        },
      ],
    },
    { say: 'I could not set it.' },
  );

  await ctx.startCallOn(garden.threadID, added.value.agentID);

  const removed = await ctx.desk.act('conversation.remove-agent', {
    threadID,
    membershipID: field.id('conversation.membership').parse(joined.value.membershipID),
  });

  invariant(removed.kind === 'done', () => JSON.stringify(removed));

  ctx.speech.hear('Remind us at eleven.');

  await waitFor(() => {
    expect(ctx.readSession(0).results).toHaveLength(1);
  });

  const waits = await ctx.nixie.you.act('threads.list-waits', {});

  invariant(waits.kind === 'done', 'the waits were read');

  expect({ waits: waits.value, told: ctx.readSession(0).results[0] }).toStrictEqual({
    waits: [],
    told: expect.stringContaining('The agent on this call has left its thread.'),
  });
});
