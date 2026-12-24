import { expect, test } from 'bun:test';
import type { RulingReason } from '@heynixie/kernel';
import { renderHeld } from './render-held.ts';

test.each<[string, RulingReason, string | null]>([
  [
    'an ask rule that outranked a matching allow rule',
    {
      text: 'the rule ask-pruning asks before garden.prune',
      credits: [],
      detail: { held: { by: 'ask-rule', rule: 'ask-pruning', effects: ['garden.prune'] } },
    },
    'Held by the rule `ask-pruning`, which asks for calls with the effects garden.prune; an ask rule outranks any allow rule that also matches.',
  ],
  [
    'a rule whose condition failed',
    {
      text: "the rule spring may decide garden.prune, and can't be checked",
      credits: [],
      detail: {
        held: { by: 'condition-error', rule: 'spring', effects: ['garden.prune', 'garden.dig'] },
      },
    },
    'Held because the condition of the rule `spring` failed to run, so the call asks. Its effects are garden.prune, garden.dig.',
  ],
  [
    'no rule that allows it, beside the rule a card offers',
    {
      text: 'no rule allows garden.prune',
      credits: [],
      detail: {
        held: { by: 'no-rule', effects: ['garden.prune'] },
        always: { name: 'always garden.prune', ruling: 'allow' },
      },
    },
    "Held because no allow rule matched. The call's effects are garden.prune.",
  ],
  [
    'no rule that allows it, beside an allow rule whose condition failed',
    {
      text: 'no rule allows garden.prune',
      credits: [],
      detail: {
        held: { by: 'no-rule', effects: ['garden.prune'] },
        conditionErrors: [
          { rule: 'spring', ruling: 'allow', code: 'no_such_key', missing: 'season' },
        ],
      },
    },
    "Held because no allow rule matched. The call's effects are garden.prune.\nThe rule `spring` could not check its condition (no_such_key). The call omitted `season`.",
  ],
  [
    'a reason of its own, beside a rule whose condition failed',
    {
      text: 'it widens access, so it always asks',
      credits: [],
      detail: { conditionErrors: [{ rule: 'spring', ruling: 'ask', code: 'not_bool' }] },
    },
    'Held because it widens access, so it always asks.\nThe condition of the rule `spring` failed with the error not_bool.',
  ],
  ['a reason that no rule had a part in', { text: 'pruning cuts what grew', credits: [] }, null],
])('it says that an action is held by %s', (_title, reason, text) => {
  expect(renderHeld(reason, 'held', 'Your human')).toBe(text);
});

test('it says that the rules refuse an action', () => {
  const words = renderHeld({ text: 'no digging after dark', credits: [] }, 'denied', 'Your human');

  expect(words).toBe("Your human's rules refuse this call: no digging after dark");
});

test('it says that the rules refuse an action, and which condition failed beside it', () => {
  const words = renderHeld(
    {
      text: 'no digging after dark',
      credits: [],
      detail: { conditionErrors: [{ rule: 'dusk', ruling: 'deny', code: 'no_such_overload' }] },
    },
    'denied',
    'Your human',
  );

  expect(words).toBe(
    "Your human's rules refuse this call: no digging after dark\nThe condition of the rule `dusk` failed with the error no_such_overload.",
  );
});
