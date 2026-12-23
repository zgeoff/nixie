import { expect, test } from 'bun:test';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import type { JsonValue } from '@heynixie/kernel';
import { STORY_MARK } from './constants.ts';
import { markTexts } from './mark-texts.ts';

function setupTest() {
  const acted: JsonValue[] = [];
  const answers: ScriptedReply[] = [];
  const uploaded: string[] = [];

  const nixie = markTexts({
    act: (_operation, input) => {
      acted.push(input);

      return Promise.resolve(null);
    },
    actAs: (_caller, _operation, input) => {
      acted.push(input);

      return Promise.resolve(null);
    },
    actOn: (_sessionID, _operation, input) => {
      acted.push(input);

      return Promise.resolve(null);
    },
    upload: (file) => {
      uploaded.push(file.name);

      return Promise.resolve('f-1');
    },
    runWorker: () => Promise.resolve(),
    advance: () => {},
    queueAnswers: (...queued) => {
      answers.push(...queued);
    },
  });

  return { nixie, acted, answers, uploaded };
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

test('it marks the texts of the host, the sign-in page and a signed-in device, and the name of a file', async () => {
  const ctx = setupTest();

  await ctx.nixie.actAs('sign-in', 'devices.enrol', { deviceName: 'Shed tablet' });
  await ctx.nixie.actOn('s-1', 'conversation.post', { text: 'Is it wet?' });
  await ctx.nixie.upload({ name: 'bed.png', mediaType: 'image/png', bytes: new Uint8Array() });

  expect({ acted: ctx.acted, uploaded: ctx.uploaded }).toStrictEqual({
    acted: [
      { deviceName: `${STORY_MARK} Shed tablet ${STORY_MARK}` },
      { text: `${STORY_MARK} Is it wet? ${STORY_MARK}` },
    ],
    uploaded: [`${STORY_MARK}-bed.png`],
  });
});
