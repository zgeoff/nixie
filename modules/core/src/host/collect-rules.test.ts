import { expect, test } from 'bun:test';
import { collectRules } from './collect-rules.ts';

test('it collects the rule of each operation and skips an operation left undefined', () => {
  const rules = { 'garden.sow': () => ({ kind: 'allow' }), 'garden.count': undefined };
  const collected = collectRules(rules, ['garden.sow', 'garden.count']);
  const names = collected.kind === 'collected' ? [...collected.rules.keys()] : [];

  expect(names).toStrictEqual(['garden.sow']);
});

interface GardenPolicy {
  readonly answer: unknown;
}

test('it collects an inherited method as a rule that runs with its policy as this', () => {
  const methods = {
    'garden.sow'(this: GardenPolicy) {
      return this.answer;
    },
  };

  const policy = { answer: { kind: 'allow' } };

  Reflect.setPrototypeOf(policy, methods);

  const collected = collectRules(policy, ['garden.sow']);
  const rule = collected.kind === 'collected' ? collected.rules.get('garden.sow') : undefined;

  expect(
    rule?.({
      actor: { actorID: 'a', role: 'owner' },
      operation: 'garden.sow',
      input: {},
      nowMs: 0,
      context: {},
    }),
  ).toStrictEqual({
    kind: 'allow',
  });
});

test('it refuses a rule that is not a function', () => {
  expect(collectRules({ 'garden.sow': 'allow' }, ['garden.sow'])).toStrictEqual({
    kind: 'refused',
    issue: 'make the policy rule for garden.sow a function',
  });
});
