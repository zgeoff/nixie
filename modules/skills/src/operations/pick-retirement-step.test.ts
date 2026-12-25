import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { pickRetirementStep } from './pick-retirement-step.ts';

test.each([
  ['retires its own', { layer: 'assistant' }, true, 'change'],
  ['cannot retire yours', { layer: 'yours' }, true, 'refused'],
  ['cannot retire your words', { layer: 'assistant', isUserWorded: true }, true, 'refused'],
  ['cannot retire a retired one', { layer: 'assistant', state: 'retired' }, true, 'refused'],
  ['cannot reach one that is off', { layer: 'assistant', isOn: false }, true, 'not-listed'],
  ['restores its own', { layer: 'assistant', state: 'retired' }, false, 'change'],
  [
    'cannot restore what you retired',
    { layer: 'assistant', state: 'retired', isRetiredByYou: true },
    false,
    'refused',
  ],
  ['cannot restore an active one', { layer: 'assistant' }, false, 'refused'],
] as const)('#pickRetirementStep says the assistant %s', (_case, fields, retired, kind) => {
  const step = pickRetirementStep(
    [buildMockListedSkill({ name: 'garden', ...fields })],
    { isYou: false, listed: 'all' },
    { name: 'garden', retired },
  );

  const answered = step.kind === 'change' ? 'change' : step.refusal.kind;

  expect(answered).toBe(kind);
});

test.each([
  ['refuses the assistant its own version of an active skill of yours', 'active', 'refused'],
  [
    'retires for the assistant its own skill over one of yours that is retired',
    'retired',
    'change',
  ],
] as const)('#pickRetirementStep %s', (_case, state, kind) => {
  const step = pickRetirementStep(
    [
      buildMockListedSkill({ name: 'garden', layer: 'assistant' }),
      buildMockListedSkill({ name: 'garden', layer: 'yours', state }),
    ],
    { isYou: false, listed: 'all' },
    { name: 'garden', retired: true },
  );

  expect(step.kind).toBe(kind);
});

test('#pickRetirementStep refuses a restore for the assistant while a skill of yours has the name', () => {
  const step = pickRetirementStep(
    [
      buildMockListedSkill({ name: 'garden', layer: 'assistant', state: 'retired' }),
      buildMockListedSkill({ name: 'garden', layer: 'yours' }),
    ],
    { isYou: false, listed: 'all' },
    { name: 'garden', retired: false },
  );

  expect(step.kind).toBe('refused');
});

test('#pickRetirementStep retires the skill in force for you, in either layer', () => {
  const written = buildMockListedSkill({ name: 'garden', layer: 'assistant', isUserWorded: true });

  const step = pickRetirementStep(
    [written, buildMockListedSkill({ name: 'garden', layer: 'yours' })],
    { isYou: true, listed: null },
    { name: 'garden', retired: true },
  );

  expect(step).toStrictEqual({ kind: 'change', skill: written });
});

test.each([
  ["yours before the assistant's", 'retired', 'yours'],
  ["the assistant's while yours is active", 'active', 'assistant'],
] as const)('#pickRetirementStep restores for you %s', (_case, state, layer) => {
  const step = pickRetirementStep(
    [
      buildMockListedSkill({ name: 'garden', layer: 'assistant', state: 'retired' }),
      buildMockListedSkill({ name: 'garden', layer: 'yours', state }),
    ],
    { isYou: true, listed: null },
    { name: 'garden', retired: false },
  );

  expect(step).toMatchObject({ kind: 'change', skill: { layer } });
});

test('#pickRetirementStep refuses to restore yours for you while an active skill of yours has the name', () => {
  const step = pickRetirementStep(
    [buildMockListedSkill({ name: 'garden', layer: 'yours' })],
    { isYou: true, listed: null },
    { name: 'garden', retired: false },
  );

  expect(step.kind).toBe('refused');
});
