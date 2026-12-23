import { expect, test } from 'bun:test';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import type { JsonValue } from '@heynixie/kernel';
import { STORY_MARK } from './constants.ts';
import { markTexts } from './mark-texts.ts';

function setupTest() {
  const acted: JsonValue[] = [];
  const answers: ScriptedReply[] = [];

  const nixie = markTexts({
    act: (_operation, input) => {
      acted.push(input);

      return Promise.resolve(null);
    },
    runWorker: () => Promise.resolve(),
    addRead: () => {},
    advance: () => {},
    queueAnswers: (...queued) => {
      answers.push(...queued);
    },
  });

  return { nixie, acted, answers };
}

test('it marks both ends of each text of an input, however deep, and leaves a value with no space in it', async () => {
  const ctx = setupTest();

  await ctx.nixie.act('tasks.create', {
    name: 'Count the slugs',
    zone: 'Europe/London',
    when: { at: 5, notes: ['by the wall', null, true] },
  });

  expect(ctx.acted).toStrictEqual([
    {
      name: `${STORY_MARK} Count the slugs ${STORY_MARK}`,
      zone: 'Europe/London',
      when: { at: 5, notes: [`${STORY_MARK} by the wall ${STORY_MARK}`, null, true] },
    },
  ]);
});

test('it leaves a text that holds the mark already', async () => {
  const ctx = setupTest();
  const text = `---\nname: mulching\n---\n${STORY_MARK} Go slowly.`;

  await ctx.nixie.act('skills.write', { text });

  expect(ctx.acted).toStrictEqual([{ text }]);
});

test('it leaves a model answer that holds the mark already', () => {
  const ctx = setupTest();

  const answer = {
    text: `${STORY_MARK} Kale.`,
    fail: { error: 'overloaded', detail: STORY_MARK },
  } as const;

  ctx.nixie.queueAnswers(answer);

  expect(ctx.answers).toStrictEqual([answer]);
});

test("it marks a model answer's text, its failure and what it gives a tool", () => {
  const ctx = setupTest();

  ctx.nixie.queueAnswers(
    { text: 'Kale.', toolUses: [{ name: 'time_now', input: { why: 'to be sure' } }] },
    { fail: { error: 'overloaded', detail: 'the shed is full' } },
  );

  expect(ctx.answers).toStrictEqual([
    {
      text: `${STORY_MARK} Kale. ${STORY_MARK}`,
      toolUses: [{ name: 'time_now', input: { why: `${STORY_MARK} to be sure ${STORY_MARK}` } }],
    },
    { fail: { error: 'overloaded', detail: `${STORY_MARK} the shed is full ${STORY_MARK}` } },
  ]);
});
