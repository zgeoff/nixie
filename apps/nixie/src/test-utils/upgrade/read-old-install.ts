import type { NixieClient } from '@heynixie/contract';
import invariant from 'tiny-invariant';

// The changes whose actor and cause say where each part of the old installation came from.
const ORIGIN_OPERATIONS = new Set([
  'conversation.post',
  'instructions.edit',
  'notebook.write',
  'rules.grant',
  'tasks.create',
]);

export type OldInstallFacts = Awaited<ReturnType<typeof readOldInstall>>;

// What a signed-in device reads of the old installation through the web contract, with no ID of the
// reads themselves, so two reads of the same store are equal.
export async function readOldInstall(client: NixieClient) {
  const actors = await client.act('kernel.actors', {});
  const conversation = await client.act('conversation.read', {});
  const persona = await client.act('instructions.read', { prompt: 'persona' });
  const tasks = await client.act('tasks.list', { include: 'all' });
  const questions = await client.act('kernel.questions', { state: 'open' });
  const notes = await client.act('notebook.list', {});
  const rules = await client.act('rules.list', {});

  invariant(actors.kind === 'done', `the actors read ended ${actors.kind}`);
  invariant(conversation.kind === 'done', `the conversation read ended ${conversation.kind}`);
  invariant(persona.kind === 'done', `the persona read ended ${persona.kind}`);
  invariant(tasks.kind === 'done', `the task list ended ${tasks.kind}`);
  invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);
  invariant(notes.kind === 'done', `the notes read ended ${notes.kind}`);
  invariant(rules.kind === 'done', `the rules read ended ${rules.kind}`);

  const details = [];

  for (const task of tasks.value.tasks.toSorted((left, right) =>
    left.taskID < right.taskID ? -1 : 1,
  )) {
    const read = await client.act('tasks.read', { taskID: task.taskID });

    invariant(read.kind === 'done', `the task read ended ${read.kind}`);

    details.push(read.value);
  }

  return {
    actors: actors.value,
    conversation: conversation.value,
    persona: persona.value,
    tasks: details,
    questions: questions.value,
    notes: notes.value.notes,
    rule: rules.value.find((rule) => rule.body?.name === 'ask before a note') ?? null,
    origins: await readOrigins(client),
  };
}

async function readOrigins(client: NixieClient) {
  const origins = [];
  let afterSeq = 0;
  let hasMore = true;

  while (hasMore) {
    const page = await client.act('kernel.activity', { afterSeq });

    invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

    for (const record of page.value.records) {
      if (ORIGIN_OPERATIONS.has(record.operation)) {
        origins.push({
          operation: record.operation,
          actorID: record.actorID,
          cause: record.cause,
          atMs: record.atMs,
          result: record.result,
        });
      }
    }

    ({ nextAfterSeq: afterSeq, hasMore } = page.value);
  }

  return origins;
}
