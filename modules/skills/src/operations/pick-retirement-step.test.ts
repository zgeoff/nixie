import { expect, test } from 'bun:test';
import { buildMockListedSkill } from '../test-utils/build-mock-listed-skill.ts';
import { pickRetirementStep } from './pick-retirement-step.ts';

test.each([
  ['retires an active skill', { state: 'active' }, true, 'change'],
  ['cannot retire a retired skill', { state: 'retired' }, true, 'refused'],
  ['cannot reach a skill that is off', { isOn: false }, true, 'not-listed'],
  ['restores a retired skill', { state: 'retired' }, false, 'change'],
  ['cannot restore an active skill', { state: 'active' }, false, 'refused'],
] as const)('#pickRetirementStep %s', (_case, overrides, retired, expected) => {
  const skill = buildMockListedSkill({ name: 'garden', ...overrides });

  const step = pickRetirementStep(
    [skill],
    { isYou: false, listed: 'all' },
    {
      name: 'garden',
      retired,
    },
  );

  const outcome = step.kind === 'refused' ? step.refusal.kind : step.kind;

  expect(outcome).toBe(expected);
});

test('#pickRetirementStep refuses a name that no skill has', () => {
  const step = pickRetirementStep(
    [],
    { isYou: true, listed: 'all' },
    {
      name: 'garden',
      retired: true,
    },
  );

  expect(step).toStrictEqual({ kind: 'refused', refusal: { kind: 'not-listed', skill: 'garden' } });
});
