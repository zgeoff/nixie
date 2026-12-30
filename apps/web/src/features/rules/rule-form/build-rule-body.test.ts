import { expect, test } from 'bun:test';
import { buildEmptyRuleDraft } from './build-empty-rule-draft.ts';
import { buildRuleBody } from './build-rule-body.ts';
import type { RuleDraft } from './types.ts';

test('it leaves out each field that is empty, a check with nothing in it too', () => {
  const built = buildRuleBody(
    {
      ...buildEmptyRuleDraft(),
      name: ' notes ',
      effects: ' \n ',
      checks: [{ arg: ' ', op: 'eq', value: ' ' }],
    },
    'UTC',
    null,
  );

  expect(built).toStrictEqual({ kind: 'built', body: { name: 'notes', ruling: 'allow' } });
});

test('it reads a type alone and a type with an ID, and joins the places of one kind', () => {
  const built = buildRuleBody(
    {
      ...buildEmptyRuleDraft(),
      name: 'seeds',
      partOf: 'tasks.run\ntasks.task seed-order',
      places: 'address sam@shop.example\nhost seeds.example\naddress  ines@shop.example',
    },
    'UTC',
    null,
  );

  expect(built).toStrictEqual({
    kind: 'built',
    body: {
      name: 'seeds',
      ruling: 'allow',
      cause: ['tasks.run'],
      subjects: [{ type: 'tasks.task', id: 'seed-order' }],
      impact: {
        destinations: [
          { kind: 'address', in: ['sam@shop.example', 'ines@shop.example'] },
          { kind: 'host', in: ['seeds.example'] },
        ],
      },
    },
  });
});

test('it reads an edited value as a number or as true or false when its text is one', () => {
  const built = buildRuleBody(
    {
      ...buildEmptyRuleDraft(),
      name: 'codes',
      checks: [
        { arg: 'code', op: 'eq', value: '13', original: { arg: 'code', op: 'eq', value: '0012' } },
        { arg: 'urgent', op: 'eq', value: 'true' },
        { arg: 'label', op: 'eq', value: 'twelve' },
      ],
    },
    'UTC',
    null,
  );

  expect(built).toMatchObject({
    body: {
      checks: [
        { arg: 'code', op: 'eq', value: 13 },
        { arg: 'urgent', op: 'eq', value: true },
        { arg: 'label', op: 'eq', value: 'twelve' },
      ],
    },
  });
});

test.each(['+61412345678', '0412', '1e5', '1.0', 'Infinity', 'NaN'])(
  'it keeps %s as text, which a number would not print as',
  (value) => {
    const built = buildRuleBody(
      {
        ...buildEmptyRuleDraft(),
        name: 'codes',
        checks: [
          { arg: 'code', op: 'eq', value },
          { arg: 'code', op: 'in', value },
        ],
      },
      'UTC',
      null,
    );

    expect(built).toMatchObject({
      body: {
        checks: [
          { arg: 'code', op: 'eq', value },
          { arg: 'code', op: 'in', value: [value] },
        ],
      },
    });
  },
);

test.each<[string, Partial<RuleDraft>, string]>([
  ['no name', { name: ' ' }, 'Give the rule a name.'],
  [
    'a check with a value and no argument',
    { checks: [{ arg: ' ', op: 'eq', value: 'x' }] },
    'Say which argument each check looks at, or remove the check.',
  ],
  [
    'a check for left-out with no argument',
    { checks: [{ arg: '', op: 'left-out', value: '' }] },
    'Say which argument each check looks at, or remove the check.',
  ],
  ['JSON that is no object', { rest: '[1]' }, 'Everything else must be a JSON object.'],
  ['JSON that does not parse', { rest: '{' }, 'Everything else must be a JSON object.'],
  ['a price that is no number', { price: 'ten' }, 'Write the price as a number of dollars.'],
  ['an end that is no time', { ends: 'soon' }, 'Pick a date and a time for the end.'],
  [
    'an ID with no type',
    { partOf: 'seed-order' },
    'Start each line of Part of with a type, as in threads.thread.',
  ],
  [
    'a comparison with a word',
    { checks: [{ arg: 'pages', op: 'lt', value: 'ten' }] },
    'A check for lt or gt compares a number.',
  ],
  [
    'a field that the JSON holds too',
    { effects: 'mail.send', rest: '{"effects":["mail.*"]}' },
    'Everything else also holds effects. Say it in one place.',
  ],
  [
    'places that the JSON holds too',
    { places: 'nowhere', rest: '{"impact":{"destinations":"none"}}' },
    'Everything else also holds destinations. Say it in one place.',
  ],
])('it says what is wrong with %s', (_name, changed, message) => {
  const built = buildRuleBody({ ...buildEmptyRuleDraft(), name: 'notes', ...changed }, 'UTC', null);

  expect(built).toStrictEqual({ kind: 'invalid', message });
});

test('it says that a line may be one ID when a type is implied', () => {
  const draft = { ...buildEmptyRuleDraft(), name: 'notes', partOf: 'seed order' };

  expect(buildRuleBody(draft, 'UTC', 'tasks.task')).toStrictEqual({
    kind: 'invalid',
    message: 'Write each line of Part of as a type, as in threads.thread, or as one ID.',
  });
});
