import { expect, test } from 'bun:test';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { createTestStaging } from '@heynixie/backups/test-utils';
import { createStandInService } from '@heynixie/coding/test-utils';
import { createDevices } from '@heynixie/devices';
import type { JsonValue } from '@heynixie/kernel';
import { createFastmailMailbox } from '@heynixie/mailhost-fastmail/test-utils';
import { createGrokStandIn } from '@heynixie/speech-xai/test-utils';
import { STORY_MARK } from './constants.ts';
import { markTexts } from './mark-texts.ts';

function setupTest() {
  const uploads: string[] = [];
  const acted: JsonValue[] = [];
  const answers: ScriptedReply[] = [];
  const failures: string[] = [];

  const recordInput = (input: JsonValue) => {
    acted.push(input);

    return Promise.resolve(null);
  };

  const nixie = markTexts({
    act: (_operation, input) => recordInput(input),
    actAs: (_caller, _operation, input) => recordInput(input),
    actOn: (_sessionID, _operation, input) => recordInput(input),
    checkToken: () => Promise.resolve(),
    upload: (file) => {
      uploads.push(file.name);

      return Promise.resolve('file-1');
    },
    devices: () =>
      createDevices({
        sessionKinds: [{ name: 'app', actor: { id: 'gardener', label: 'Gardener' } }],
        origin: null,
        transport: 'http',
      }),
    finishSignIn: () => Promise.resolve({ kind: 'finished', to: '/garden' }),
    openLiveView: () => Promise.resolve('connection-1'),
    followScreen: () => ({ readShownID: () => Promise.resolve('shown-1'), close: () => {} }),
    runWorker: () => Promise.resolve(),
    failWorker: (_name, reason) => {
      failures.push(reason);

      return Promise.resolve();
    },
    openSound: () => {},
    speech: createGrokStandIn(),
    addRead: () => {},
    restart: () => Promise.resolve(),
    loseSandboxes: () => {},
    finishWrites: () => Promise.resolve(),
    coding: createStandInService(),
    mailbox: createFastmailMailbox(() => 0),
    backupJob: createTestStaging(),
    restoreBackup: () => Promise.resolve(),
    advance: () => {},
    queueAnswers: (...queued) => {
      answers.push(...queued);
    },
    readLastSeen: () => '',
  });

  return { nixie, acted, answers, uploads, failures };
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

test('it marks the reason that a worker failed for', async () => {
  const ctx = setupTest();

  await ctx.nixie.failWorker('timers.due-timers', 'the potting shed is locked');

  expect(ctx.failures).toStrictEqual([`${STORY_MARK} the potting shed is locked ${STORY_MARK}`]);
});

test('it marks a text that the sign-in page writes', async () => {
  const ctx = setupTest();

  await ctx.nixie.actAs('sign-in', 'devices.enrol', { deviceName: 'Shed phone' });

  expect(ctx.acted).toStrictEqual([{ deviceName: `${STORY_MARK} Shed phone ${STORY_MARK}` }]);
});

test('it marks a text that a signed-in device writes', async () => {
  const ctx = setupTest();

  await ctx.nixie.actOn('laptop', 'devices.sign-out', { why: 'to be sure' });

  expect(ctx.acted).toStrictEqual([{ why: `${STORY_MARK} to be sure ${STORY_MARK}` }]);
});

test.each([
  ['hedge.png', `${STORY_MARK}-hedge.png`],
  ['garden/spring/hedge.png', `garden/spring/${STORY_MARK}-hedge.png`],
  [`garden/${STORY_MARK}.png`, `garden/${STORY_MARK}.png`],
])('it uploads the file %s as %s', async (name, marked) => {
  const ctx = setupTest();

  await ctx.nixie.upload({ name, mediaType: 'image/png', bytes: new Uint8Array() });

  expect(ctx.uploads).toStrictEqual([marked]);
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

test('it marks what the model thinks, and leaves a part that shows no text', () => {
  const ctx = setupTest();

  ctx.nixie.queueAnswers({
    reasoning: [
      { type: 'reasoning', text: 'The frost first.', signature: 'signed-1' },
      { type: 'reasoning', text: '', signature: 'signed-2', isRedacted: true },
    ],
  });

  expect(ctx.answers).toStrictEqual([
    {
      reasoning: [
        {
          type: 'reasoning',
          text: `${STORY_MARK} The frost first. ${STORY_MARK}`,
          signature: 'signed-1',
        },
        { type: 'reasoning', text: '', signature: 'signed-2', isRedacted: true },
      ],
    },
  ]);
});

test('it leaves a text that holds the mark already', async () => {
  const ctx = setupTest();
  const text = `---\nname: hoeing\n---\n${STORY_MARK} Hoe between the rows.`;

  await ctx.nixie.act('skills.write', { text });

  expect(ctx.acted).toStrictEqual([{ text }]);
});
