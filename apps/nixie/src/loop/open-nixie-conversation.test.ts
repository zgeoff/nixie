import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { clientHeaderName } from '@heynixie/contract';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { createLiveFeeds } from '@heynixie/http-surface';
import { checkNetworkPass, field } from '@heynixie/kernel';
import type { Network } from '@heynixie/network';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { serveWeb } from '../serve/serve-web.ts';
import { openPublicNetwork } from '../start/open-nixie-host.ts';
import { pickNetworkSettings } from '../start/pick-network-settings.ts';
import { systemIDs } from '../start/system-ids.ts';
import { signInDevice } from '../start/test-utils/sign-in-device.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { startTestNixie } from '../start/test-utils/start-test-nixie.ts';
import { buildScriptedModels } from '../test-utils/build-scripted-models.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { startAssistantTestHost } from './test-utils/start-assistant-test-host.ts';

test('it imports a saved wake limit when the conversation has no setting yet', async () => {
  const ctx = await startAssistantTestHost();
  const legacy = await ctx.nixie.you.act('tasks.set-wake-limit', { times: 7 });

  invariant(legacy.kind === 'done');

  await ctx.nixie.stop({ graceMs: 0 });

  const reopened = await startInlineNixie(
    {
      dataPath: join(ctx.folder, 'nixie.db'),
      rootKeyPath: join(ctx.folder, 'root.key'),
      homeZone: 'UTC',
    },
    { clock: ctx.clock, ids: systemIDs, log: throwHookFailure, model: ctx.model },
  );

  invariant(reopened.kind === 'started', () => JSON.stringify(reopened));

  ctx.replaceHost(reopened.nixie);

  const read = await reopened.nixie.you.act('conversation.read-wake-limit', {});

  invariant(read.kind === 'done');

  expect(read.value).toStrictEqual({ times: 7, isDamaged: false });
});

test('it reads each reply with its original name and model after a rename, model change and restart', async () => {
  const ctx = await startAssistantTestHost();

  const you = ctx.nixie.you;

  const agents = await you.act('agents.list', {});

  invariant(agents.kind === 'done' && agents.value.defaultAgentID !== null);

  const agentID = agents.value.defaultAgentID;

  const named = await you.act('agents.edit', { agentID, name: 'Alder' });

  const models = await you.act('models.choose', {
    agentModels: {
      quick: {
        choice: { provider: 'shed', model: 'orchard-small' },
        about: 'Short questions',
      },
    },
  });

  invariant(named.kind === 'done' && models.kind === 'done');

  const firstReply = Promise.withResolvers<void>();

  ctx.scripted.push({ text: 'The north gate is open.', gate: firstReply.promise });

  const opened = await you.act('conversation.create-thread', { message: 'Which gate is open?' });

  invariant(opened.kind === 'done');

  const threadID = field.id('conversation.thread').parse(opened.value.threadID);

  const readReplies = async (reader: typeof you) => {
    const read = await reader.act('conversation.read-thread', { threadID });

    invariant(read.kind === 'done');

    return read.value.messages
      .filter((message) => message.sourceMessageID !== null)
      .map((message) => ({
        author: message.author,
        replyAuthor: message.replyAuthor,
        text: message.text,
      }));
  };

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(1);
  });

  const changed = await you.act('conversation.change-model', { threadID, agentID, model: 'quick' });

  invariant(changed.kind === 'done', () => JSON.stringify(changed));

  firstReply.resolve();

  await waitFor(async () => {
    const replies = await readReplies(you);

    expect(replies).toHaveLength(1);
  });

  const renamed = await you.act('agents.edit', { agentID, name: 'Juniper' });
  const thread = await you.act('conversation.read-thread', { threadID });

  invariant(renamed.kind === 'done' && thread.kind === 'done');

  ctx.scripted.push({ text: 'The marker is blue.' });

  const sent = await you.act('conversation.send', {
    threadID,
    membershipVersion: thread.value.thread.membershipVersion,
    message: 'What color is its marker?',
  });

  invariant(sent.kind === 'done', () => JSON.stringify(sent));

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(2);
  });

  await waitFor(async () => {
    const replies = await readReplies(you);

    expect(replies).toHaveLength(2);
  });

  await ctx.nixie.stop({ graceMs: 0 });

  const reopened = await startInlineNixie(
    {
      dataPath: join(ctx.folder, 'nixie.db'),
      rootKeyPath: join(ctx.folder, 'root.key'),
      homeZone: 'UTC',
    },
    { clock: ctx.clock, ids: systemIDs, log: throwHookFailure, model: ctx.model },
  );

  invariant(reopened.kind === 'started', () => JSON.stringify(reopened));

  ctx.replaceHost(reopened.nixie);

  const replies = await readReplies(reopened.nixie.you);

  expect(replies).toStrictEqual([
    {
      author: { kind: 'agent', agentID },
      replyAuthor: { name: 'Alder', model: 'orchard-large' },
      text: 'The north gate is open.',
    },
    {
      author: { kind: 'agent', agentID },
      replyAuthor: { name: 'Juniper', model: 'orchard-small' },
      text: 'The marker is blue.',
    },
  ]);
});

test('it uses the recorded reply name when inspecting its request after a rename', async () => {
  const ctx = await startAssistantTestHost();

  const you = ctx.nixie.you;

  const agents = await you.act('agents.list', {});

  invariant(agents.kind === 'done' && agents.value.defaultAgentID !== null);

  const agentID = agents.value.defaultAgentID;

  const named = await you.act('agents.edit', { agentID, name: 'Map reader' });

  invariant(named.kind === 'done');

  ctx.scripted.push({ text: 'Take the path past the fountain.' });

  const opened = await you.act('conversation.create-thread', {
    message: 'Which path reaches the market?',
  });

  invariant(opened.kind === 'done');

  const threadID = field.id('conversation.thread').parse(opened.value.threadID);

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(1);
  });

  const reply = await waitFor(async () => {
    const read = await you.act('conversation.read-thread', { threadID });

    invariant(read.kind === 'done');

    const message = read.value.messages.find((entry) => entry.sourceMessageID !== null);

    invariant(message !== undefined);

    return message;
  });

  const renamed = await you.act('agents.edit', { agentID, name: 'Route planner' });

  invariant(renamed.kind === 'done');

  const messageID = field.id('conversation.message').parse(reply.messageID);

  const inspected = await you.act('models.inspect-reply', { messageID });

  invariant(inspected.kind === 'done');

  expect({ reply: reply.replyAuthor?.name, request: inspected.value.agent }).toStrictEqual({
    reply: 'Map reader',
    request: 'Map reader',
  });
});

test('it keeps the name on a silent request after a rename and restart', async () => {
  const ctx = await startAssistantTestHost();

  const you = ctx.nixie.you;

  const agents = await you.act('agents.list', {});

  invariant(agents.kind === 'done' && agents.value.defaultAgentID !== null);

  const agentID = agents.value.defaultAgentID;

  const named = await you.act('agents.edit', { agentID, name: 'Weather watcher' });

  invariant(named.kind === 'done');

  ctx.scripted.push({ toolUses: [{ name: 'turn_end_silently', input: {} }] });

  const opened = await you.act('conversation.create-thread', {
    message: 'Watch for frost. Stay quiet if the temperature is safe.',
  });

  invariant(opened.kind === 'done');

  const threadID = field.id('conversation.thread').parse(opened.value.threadID);

  const read = await you.act('conversation.read-thread', { threadID });

  invariant(read.kind === 'done');

  const [member] = read.value.thread.participants;

  invariant(member !== undefined);

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(1);
  });

  const selected = await waitFor(async () => {
    const turns = await you.act('agent.turns', { threadID: member.inboxID, sinceMs: 0 });

    invariant(turns.kind === 'done');

    const [turn] = turns.value;

    invariant(
      turn?.outcome === 'finished' &&
        turn.replyID === null &&
        typeof turn.lastRequestID === 'string',
    );

    return { turnID: turn.turnID, requestID: turn.lastRequestID };
  });

  const renamed = await you.act('agents.edit', { agentID, name: 'Garden reporter' });

  invariant(renamed.kind === 'done');

  await ctx.nixie.stop({ graceMs: 0 });

  const reopened = await startInlineNixie(
    {
      dataPath: join(ctx.folder, 'nixie.db'),
      rootKeyPath: join(ctx.folder, 'root.key'),
      homeZone: 'UTC',
    },
    { clock: ctx.clock, ids: systemIDs, log: throwHookFailure, model: ctx.model },
  );

  invariant(reopened.kind === 'started');

  ctx.replaceHost(reopened.nixie);

  const inspected = await reopened.nixie.you.act('models.inspect-request', selected);

  invariant(inspected.kind === 'done');

  expect(inspected.value.agent).toBe('Weather watcher');
});

test('it downloads a kept task request through the signed-in owner route', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-task-copy-'));

  registerTestCleanup(() => rm(folder, { recursive: true, force: true }));

  const config = await writeInstalledStore(folder);

  const copies = createOutsideStorage();
  const scripted = buildScriptedProvider([{ text: 'The ceramic kettle was quietest.' }]);
  const origin = 'https://nixie.example';
  const providerOrigin = 'https://models.orchard.test';
  const network = openPublicNetwork(pickNetworkSettings({}));
  const io = { clock: systemClock, log: throwHookFailure };
  const sentBodies: string[] = [];

  const answerModelRequest: Network['fetch'] = (pass, url) => {
    invariant(new URL(url).origin === providerOrigin);
    checkNetworkPass(pass, url).noteHeard();

    return Promise.resolve(new Response(null, { status: 204 }));
  };

  const started = await startTestNixie({
    config: { ...config, homeZone: 'UTC' },
    deps: {
      ...io,
      origin,
      ids: systemIDs,
      requestCopies: { storage: copies.storage, startsOn: true, days: 7, bytes: 1_000_000 },
      model: {
        ...buildScriptedModels(),
        harness: (profile, send) => ({
          async *stream(request, signal) {
            const body = JSON.stringify(request);

            sentBodies.push(body);

            const sent = await send(profile.baseURL, { method: 'POST', body, signal });

            invariant(sent.ok);
            yield* scripted.provider.stream(request, signal);
          },
        }),
      },
    },
    network: {
      ...network,
      fetch: answerModelRequest,
    },
  });

  invariant(started.kind === 'started');

  const nixie = started.nixie;

  registerTestCleanup(() => nixie.stop({ graceMs: 0 }));

  const web = serveWeb(nixie, { ...io, live: createLiveFeeds({ ...io, ids: systemIDs }) });

  registerTestCleanup(web.stop);

  const owner = await signInDevice(nixie, 'Reading desk');

  const task = await nixie.you.act('tasks.create', {
    name: 'Compare kettles',
    brief: 'Compare three kettles and report the quietest.',
    report: 'none',
  });

  invariant(task.kind === 'done' && task.value.kind === 'created');

  const taskID = task.value.taskID;

  const requestID = await waitFor(async () => {
    const read = await nixie.you.act('tasks.read', { taskID });

    invariant(read.kind === 'done' && read.value.threadID !== null);

    const listed = await nixie.you.act('models.read-copies', { threadID: read.value.threadID });

    invariant(listed.kind === 'done' && listed.value[0] !== undefined);

    return listed.value[0].requestID;
  });

  const url = `${origin}/rpc/files/request-copies/${requestID}`;
  const [body] = sentBodies;

  invariant(body !== undefined);

  const signedOut = await web.answerRequest(
    new Request(url, { headers: { [clientHeaderName]: 'copy-test' } }),
  );

  const downloaded = await web.answerRequest(
    new Request(url, {
      headers: { authorization: `Bearer ${owner.token}`, [clientHeaderName]: 'copy-test' },
    }),
  );

  expect({
    signedOut: signedOut.status,
    status: downloaded.status,
    bodyMatches: (await downloaded.text()) === body,
  }).toStrictEqual({ signedOut: 401, status: 200, bodyMatches: true });
});
