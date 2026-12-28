import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestStack } from '../create-test-stack.ts';
import { writeOldInstall } from './write-old-install.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-old-install-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  return { old: await writeOldInstall(folder) };
}

test('it captures who said, asked and was asked what in the old installation', async () => {
  const ctx = await setupTest();

  const seen = ctx.old.seen;

  const roles = new Map(seen.actors.map((actor) => [actor.id, actor.role]));

  const readRole = (actorID: string) => roles.get(actorID) ?? actorID;

  expect({
    actors: seen.actors.map((actor) => actor.role).toSorted(),
    conversation: seen.conversation.map((message) => ({
      from:
        message.author.kind === 'actor'
          ? readRole(message.author.actorID)
          : message.author.kind === 'sender' && message.author.sender,
      text: message.state === 'present' ? message.text : null,
    })),
    persona: seen.persona,
    rule: seen.rule?.body,
    tasks: seen.tasks.map((task) => ({
      name: task.name,
      state: task.state,
      actions: task.actions,
      tools: task.tools,
      startsWhen: task.startsWhen,
      nextAtMs: task.nextAtMs,
      report: task.report,
    })),
    questions: seen.questions.map((question) => ({
      operation: question.operation,
      actor: readRole(question.actorID),
      cause: question.cause.map((subject) => subject.type),
      state: question.state.kind,
    })),
    notes: seen.notes,
    origins: seen.origins.map((origin) => ({
      operation: origin.operation,
      actor: readRole(origin.actorID),
      cause: origin.cause.map((subject) => subject.type),
      result: origin.result,
    })),
  }).toStrictEqual({
    actors: ['assistant', 'host', 'owner', 'reader', 'screen', 'sign-in'],
    conversation: [
      { from: 'owner', text: 'When do the beans want water?' },
      { from: 'assistant', text: 'Water the beans tonight.' },
      { from: 'tasks', text: 'Report from the task "Seed count":\n\nTwelve packets.' },
      { from: 'assistant', text: 'Twelve packets of seed.' },
      { from: 'owner', text: 'Check the greenhouse each evening.' },
      { from: 'assistant', text: 'I will check each evening.' },
    ],
    persona: {
      prompt: 'persona',
      version: 1,
      text: 'You are brisk, and you name the bed you mean.',
    },
    rule: { name: 'ask before a note', ruling: 'ask', effects: ['notebook.write'] },
    tasks: [
      {
        name: 'Seed count',
        state: 'done',
        actions: [],
        tools: [],
        startsWhen: null,
        nextAtMs: null,
        report: 'Twelve packets.',
      },
      {
        name: 'Greenhouse check',
        state: 'waiting',
        actions: ['notebook.write'],
        tools: ['notebook_write', 'memory_recall', 'memory_list_unused'],
        startsWhen: 'every day at 19:00 (UTC)',
        nextAtMs: Date.parse('2026-03-03T19:00:00Z'),
        report: null,
      },
    ],
    questions: [
      {
        operation: 'rules.grant',
        actor: 'system/rules',
        cause: ['threads.thread'],
        state: 'open',
      },
      {
        operation: 'notebook.write',
        actor: 'assistant',
        cause: ['threads.thread', 'tasks.task', 'tasks.run'],
        state: 'open',
      },
    ],
    notes: [],
    origins: [
      {
        operation: 'instructions.edit',
        actor: 'owner',
        cause: ['devices.session'],
        result: 'done',
      },
      {
        operation: 'conversation.post',
        actor: 'owner',
        cause: ['devices.session'],
        result: 'done',
      },
      { operation: 'tasks.create', actor: 'owner', cause: ['devices.session'], result: 'done' },
      {
        operation: 'conversation.post',
        actor: 'owner',
        cause: ['devices.session'],
        result: 'done',
      },
      { operation: 'tasks.create', actor: 'assistant', cause: ['threads.thread'], result: 'done' },
      {
        operation: 'rules.grant',
        actor: 'system/rules',
        cause: ['threads.thread'],
        result: 'asked',
      },
      {
        operation: 'notebook.write',
        actor: 'assistant',
        cause: ['threads.thread', 'tasks.task', 'tasks.run'],
        result: 'asked',
      },
    ],
  });
});
