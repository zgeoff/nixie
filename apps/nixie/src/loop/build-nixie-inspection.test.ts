import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { field } from '@heynixie/kernel';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { systemIDs } from '../start/system-ids.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { readTestChoice } from '../test-utils/read-test-choice.ts';
import { startAssistantTestHost } from './test-utils/start-assistant-test-host.ts';

test('it keeps each reply’s original name and model after a rename, model change and restart', async () => {
  const ctx = await startAssistantTestHost();

  const you = ctx.nixie.you;

  const agents = await you.act('agents.list', {});

  invariant(agents.kind === 'done' && agents.value.defaultAgentID !== null);

  const agentID = agents.value.defaultAgentID;

  const named = await you.act('agents.edit', { agentID, name: 'Alder' });
  const choice = await readTestChoice(you, 'shed');

  const models = await you.act('models.choose', {
    agentModels: {
      quick: {
        choice,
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

test('it inspects the exact turn and request behind a reply after a rename', async () => {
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
    const [member] = read.value.thread.participants;

    invariant(message !== undefined && member !== undefined);

    return { message, member };
  });

  const turn = await waitFor(async () => {
    const turns = await you.act('agent.turns', { threadID: reply.member.inboxID, sinceMs: 0 });

    invariant(turns.kind === 'done', 'the turns are readable');

    const found = turns.value.find((entry) => entry.replyID === reply.message.sourceMessageID);

    invariant(found?.lastRequestID !== undefined, 'the reply has a completed request');

    return { turnID: found.turnID, requestID: found.lastRequestID };
  });

  const renamed = await you.act('agents.edit', { agentID, name: 'Route planner' });

  invariant(renamed.kind === 'done');

  const messageID = field.id('conversation.message').parse(reply.message.messageID);

  const inspected = await you.act('models.inspect-reply', { messageID });

  invariant(inspected.kind === 'done');

  expect({
    reply: reply.message.replyAuthor?.name,
    request: inspected.value.agent,
    turnID: inspected.value.turnID,
    requestID: inspected.value.requestID,
  }).toStrictEqual({
    reply: 'Map reader',
    request: 'Map reader',
    ...turn,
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
