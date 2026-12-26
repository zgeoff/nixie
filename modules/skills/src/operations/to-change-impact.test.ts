import { expect, test } from 'bun:test';
import type { Actor, PolicyInput, Ruling } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { skills } from '../skills.ts';

async function setupTest() {
  const options = {
    isOwner: (actor: Pick<Actor, 'id'>) => actor.id === 'owner',
    readListed: () => Promise.resolve('all' as const),
    renderOutsideText: (text: string) => `<outside>\n${text}\n</outside>`,
  };

  const skilling = skills(options);

  // What the policy was asked about each skill write the assistant made.
  const assistantWrites: PolicyInput[] = [];

  const testHost = await startTestHost({
    features: [skilling.feature],
    services: [buildSubjectsService('threads', ['thread'])],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'assistant', label: 'Assistant' },
    ],

    // The owner approves each skill the assistant writes under a name that starts with held-, and
    // the approval runs it.
    policy: (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
      const name = isRecord(input.input) ? input.input['name'] : null;
      const isHeld = typeof name === 'string' && name.startsWith('held-');

      if (input.actor.id === 'assistant' && input.operation === 'skills.write') {
        assistantWrites.push(input);
      }

      const ruling: Ruling =
        input.actor.id === 'assistant' &&
        input.operation === 'skills.write' &&
        input.check.kind === 'new' &&
        isHeld
          ? {
              kind: 'ask',
              reason: { text: 'the owner approves each skill you write', credits: [] },
            }
          : { kind: 'allow', reason: { text: 'allowed', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  return {
    assistantWrites,
    owner: testHost.capability(),
    assistant: testHost.host.capability(
      { id: 'assistant', label: 'Assistant' },
      ['skills.read', 'skills.write', 'skills.edit', 'skills.retire', 'skills.restore'],
      { cause: [{ type: 'threads.thread', id: 'conversation' }] },
    ),
  };
}

test("it gives the assistant's held write the same impact at its check, its approval and its attempt", async () => {
  const ctx = await setupTest();

  const files = [
    {
      path: 'SKILL.md',
      text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
    },
  ];

  await ctx.assistant.act('skills.write', { name: 'held-compost', files });

  const questions = await ctx.owner.act('kernel.questions', { state: 'open' });

  const [question] = questions.kind === 'done' ? questions.value : [];

  invariant(question?.description.kind === 'drawn', 'the held write has a question');

  await ctx.owner.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  const uses = ctx.assistantWrites[0]?.impact.uses;

  expect(uses).toStrictEqual([{ type: 'skills.skill', id: expect.any(String) }]);

  expect(ctx.assistantWrites.map((input) => [input.check.kind, input.impact.uses])).toStrictEqual([
    ['new', uses],
    ['answer', uses],
    ['answer', uses],
  ]);
});

test('it asks nobody about a write from a version the skill never had', async () => {
  const ctx = await setupTest();

  const refused = await ctx.assistant.act('skills.write', {
    name: 'held-compost',
    version: 'v-1',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  expect({ refused, judged: ctx.assistantWrites }).toStrictEqual({
    refused: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'stale', name: 'held-compost', version: null },
      sentence:
        'There is no skill with that name, so nothing was written. Leave out version to write a new one.',
    },
    judged: [],
  });
});
