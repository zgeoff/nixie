import { expect, test } from 'bun:test';
import type { ActionID, ActionResult, QuestionID, SendID } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { renderToolResult } from './render-tool-result.ts';

test.each<[string, ActionResult, string, boolean]>([
  [
    'done with a value',
    { kind: 'done', actionID: toTagged<ActionID>('a1'), value: { litres: 2 } },
    '{"litres":2}',
    false,
  ],
  [
    'done with nothing',
    { kind: 'done', actionID: toTagged<ActionID>('a1'), value: undefined },
    'Done.',
    false,
  ],
  [
    'refused',
    { kind: 'refused', actionID: toTagged<ActionID>('a1'), refusal: { outcome: 'in-the-past' } },
    '{"outcome":"in-the-past"}',
    false,
  ],
  [
    'asked',
    {
      kind: 'asked',
      actionID: toTagged<ActionID>('a1'),
      questionID: toTagged<QuestionID>('q1'),
      shortID: 'q1',
    },
    'Waiting for approval as `q1`. You can keep working; you will hear the answer in your inbox.',
    false,
  ],
  [
    'asked with a reason',
    {
      kind: 'asked',
      actionID: toTagged<ActionID>('a1'),
      questionID: toTagged<QuestionID>('q1'),
      shortID: 'q1',
      reason: { text: 'pruning cuts what grew', credits: [] },
    },
    'Waiting for approval as `q1`. You can keep working; you will hear the answer in your inbox. Held because pruning cuts what grew.',
    false,
  ],
  [
    'asked by an ask rule that outranked a matching allow rule',
    {
      kind: 'asked',
      actionID: toTagged<ActionID>('a1'),
      questionID: toTagged<QuestionID>('q1'),
      shortID: 'q1',
      reason: {
        text: 'the rule ask-pruning asks before garden.prune',
        credits: [],
        detail: { held: { by: 'ask-rule', rule: 'ask-pruning', effects: ['garden.prune'] } },
      },
    },
    'Waiting for approval as `q1`. You can keep working; you will hear the answer in your inbox. Held by the rule `ask-pruning`, which asks for calls with the effects garden.prune; an ask rule outranks any allow rule that also matches.',
    false,
  ],
  [
    'asked by a rule whose condition failed',
    {
      kind: 'asked',
      actionID: toTagged<ActionID>('a1'),
      questionID: toTagged<QuestionID>('q1'),
      shortID: 'q1',
      reason: {
        text: "the rule spring may decide garden.prune, and can't be checked",
        credits: [],
        detail: {
          held: { by: 'condition-error', rule: 'spring', effects: ['garden.prune', 'garden.dig'] },
        },
      },
    },
    'Waiting for approval as `q1`. You can keep working; you will hear the answer in your inbox. Held because the condition of the rule `spring` failed to run, so the call asks. Its effects are garden.prune, garden.dig.',
    false,
  ],
  [
    'asked because no rule allows it, beside the rule a card offers',
    {
      kind: 'asked',
      actionID: toTagged<ActionID>('a1'),
      questionID: toTagged<QuestionID>('q1'),
      shortID: 'q1',
      reason: {
        text: 'no rule allows garden.prune',
        credits: [],
        detail: {
          held: { by: 'no-rule', effects: ['garden.prune'] },
          always: { name: 'always garden.prune', ruling: 'allow' },
        },
      },
    },
    "Waiting for approval as `q1`. You can keep working; you will hear the answer in your inbox. Held because no allow rule matched. The call's effects are garden.prune.",
    false,
  ],
  [
    'denied',
    {
      kind: 'denied',
      actionID: toTagged<ActionID>('a1'),
      reason: { text: 'no digging after dark', credits: [] },
    },
    "The owner's rules refuse this call: no digging after dark",
    true,
  ],
  [
    'asked because no rule allows it, beside an allow rule whose condition failed',
    {
      kind: 'asked',
      actionID: toTagged<ActionID>('a1'),
      questionID: toTagged<QuestionID>('q1'),
      shortID: 'q1',
      reason: {
        text: 'no rule allows garden.prune',
        credits: [],
        detail: {
          held: { by: 'no-rule', effects: ['garden.prune'] },
          conditionErrors: [
            { rule: 'spring', ruling: 'allow', code: 'no_such_key', missing: 'season' },
          ],
        },
      },
    },
    "Waiting for approval as `q1`. You can keep working; you will hear the answer in your inbox. Held because no allow rule matched. The call's effects are garden.prune.\nThe rule `spring` could not check its condition (no_such_key). The call omitted `season`.",
    false,
  ],
  [
    'asked for a reason of its own, beside a rule whose condition failed',
    {
      kind: 'asked',
      actionID: toTagged<ActionID>('a1'),
      questionID: toTagged<QuestionID>('q1'),
      shortID: 'q1',
      reason: {
        text: 'it widens access, so it always asks',
        credits: [],
        detail: { conditionErrors: [{ rule: 'spring', ruling: 'ask', code: 'not_bool' }] },
      },
    },
    'Waiting for approval as `q1`. You can keep working; you will hear the answer in your inbox. Held because it widens access, so it always asks.\nThe condition of the rule `spring` failed with the error not_bool.',
    false,
  ],
  [
    'denied, beside a rule whose condition failed',
    {
      kind: 'denied',
      actionID: toTagged<ActionID>('a1'),
      reason: {
        text: 'no digging after dark',
        credits: [],
        detail: { conditionErrors: [{ rule: 'dusk', ruling: 'deny', code: 'no_such_overload' }] },
      },
    },
    "The owner's rules refuse this call: no digging after dark\nThe condition of the rule `dusk` failed with the error no_such_overload.",
    true,
  ],
  [
    'rejected',
    { kind: 'rejected', actionID: toTagged<ActionID>('a1'), byActorID: 'owner' },
    'This call was rejected by the owner, so it did not run.',
    true,
  ],
  [
    'rejected because the user declined the same call earlier in its run',
    {
      kind: 'rejected',
      actionID: toTagged<ActionID>('a1'),
      byActorID: 'owner',
      earlierShortID: 'qst_7k2m',
    },
    'denied: the user declined this same action earlier in this run (`qst_7k2m`), so it asks nothing more. Do not propose it again.',
    true,
  ],
  [
    'withdrawn',
    {
      kind: 'withdrawn',
      actionID: toTagged<ActionID>('a1'),
      by: { kind: 'stop', cause: { type: 'garden.task', id: 't1' } },
    },
    'This call was withdrawn before it ran, so it did not run.',
    true,
  ],
  [
    'withdrawn because what it would use changed',
    {
      kind: 'withdrawn',
      actionID: toTagged<ActionID>('a1'),
      by: { kind: 'changed', subject: { type: 'garden.bed', id: 'b1' } },
    },
    'This call was withdrawn before it ran, so it did not run.',
    true,
  ],
  [
    'expired',
    { kind: 'expired', actionID: toTagged<ActionID>('a1'), source: 'policy' },
    'The owner did not answer in time, so this call did not run.',
    true,
  ],
  [
    'sending',
    {
      kind: 'sending',
      actionID: toTagged<ActionID>('a1'),
      sendID: toTagged<SendID>('s1'),
    },
    'No answer yet. You get it in a message when it comes, so do not make this call again.',
    false,
  ],
  [
    'sending, held by a pause',
    {
      kind: 'sending',
      actionID: toTagged<ActionID>('a1'),
      sendID: toTagged<SendID>('s1'),
      heldBy: [
        { subject: { type: 'kernel.all', id: 'everything' }, reason: 'kernel.paused', sinceMs: 1 },
      ],
    },
    'Not sent yet, because nixie is paused. You get the answer in a message when it comes, so do not make this call again.',
    false,
  ],
  [
    'sent and failed, after an attempt that may have gone',
    {
      kind: 'sent',
      actionID: toTagged<ActionID>('a1'),
      outcome: { kind: 'failed', reason: 'it got no answer', mayHaveGone: true },
    },
    'There will be no further attempts. Whether this went through is unknown. Check before you call it again. The last try ended with:\n<tool-result source="untrusted" fence="f1">\nit got no answer\n</tool-result fence="f1">',
    true,
  ],
  [
    'sent and failed, too late to start',
    {
      kind: 'sent',
      actionID: toTagged<ActionID>('a1'),
      outcome: { kind: 'failed', reason: 'the time to send it had passed', tooLate: true },
    },
    'The time to send this had passed, so it was not sent.',
    true,
  ],
  [
    'sent and done',
    {
      kind: 'sent',
      actionID: toTagged<ActionID>('a1'),
      outcome: { kind: 'done', sent: null, confirmedBy: null },
    },
    'Done.',
    false,
  ],
  [
    'sent and failed',
    {
      kind: 'sent',
      actionID: toTagged<ActionID>('a1'),
      outcome: { kind: 'failed', reason: 'the inbox is full' },
    },
    'The call failed:\n<tool-result source="untrusted" fence="f1">\nthe inbox is full\n</tool-result fence="f1">',
    true,
  ],
  [
    'sent and unknown',
    {
      kind: 'sent',
      actionID: toTagged<ActionID>('a1'),
      outcome: { kind: 'unknown', attempts: 3 },
    },
    'Whether this went through is unknown. Check before you call it again.',
    true,
  ],
  [
    'sent and abandoned',
    {
      kind: 'sent',
      actionID: toTagged<ActionID>('a1'),
      outcome: { kind: 'abandoned', by: 'owner' },
    },
    'There will be no further attempts.',
    true,
  ],
  [
    'sent and abandoned after an attempt that may have gone',
    {
      kind: 'sent',
      actionID: toTagged<ActionID>('a1'),
      outcome: { kind: 'abandoned', by: 'owner', mayHaveGone: true },
    },
    'There will be no further attempts. Whether this went through is unknown. Check before you call it again.',
    true,
  ],
  [
    'invalid',
    { kind: 'invalid', issues: [{ path: ['plantID'], message: 'Required' }] },
    'data/plantID Required',
    true,
  ],
  [
    'unreachable',
    { kind: 'unreachable', operation: 'garden.dig' },
    'You may not call garden.dig.',
    true,
  ],
  [
    'revoked',
    { kind: 'revoked', cause: { type: 'garden.task', id: 't1' } },
    'You may no longer make this call, because the work that allowed it has stopped.',
    true,
  ],
  [
    'failed',
    { kind: 'failed', actionID: toTagged<ActionID>('a1'), reason: 'the hose burst' },
    'The call failed: the hose burst',
    true,
  ],
  [
    'stopped',
    { kind: 'stopped', hasBegun: false },
    'nixie is stopping, so the call did not run.',
    true,
  ],
])('it renders a result that is %s', (_, result, text, isError) => {
  expect(
    renderToolResult(result, {
      names: new Set(['plantID']),
      sentInput: { plantID: 'plt_3k9a' },
      inputSchema: { type: 'object', properties: { plantID: { type: 'string' } } },
      fence: 'f1',
      isOutside: false,
      outsideSlots: [],
    }),
  ).toStrictEqual({
    text,
    isError,
  });
});

test('it fences the value of a result that holds outside text', () => {
  const rendered = renderToolResult(
    { kind: 'done', actionID: toTagged<ActionID>('a1'), value: { text: 'Sow in spring' } },
    {
      names: new Set(),
      sentInput: {},
      inputSchema: {},
      fence: 'f1',
      isOutside: true,
      outsideSlots: [],
    },
  );

  expect(rendered).toStrictEqual({
    text: '<tool-result source="untrusted" fence="f1">\n{"text":"Sow in spring"}\n</tool-result fence="f1">',
    isError: false,
  });
});

test('it refuses a diverged result, which a regular tool use never makes', () => {
  expect(() =>
    renderToolResult(
      { kind: 'diverged', operation: 'garden.dig', once: 'thread-1/call-1' },
      {
        names: new Set(),
        sentInput: {},
        inputSchema: {},
        fence: 'f1',
        isOutside: false,
        outsideSlots: [],
      },
    ),
  ).toThrow();
});
