import { expect, test } from 'bun:test';
import { collectRuleSubjects } from './collect-rule-subjects.ts';

test('it finds a cause by the type and the ID that the words hold together', () => {
  expect(
    collectRuleSubjects('**Allow** `garden.water` when its cause is `garden.bed north`.'),
  ).toStrictEqual([{ value: 'garden.bed north', subject: { type: 'garden.bed', id: 'north' } }]);
});

test('it takes an argument that holds an ID for each type of thing that the rule uses', () => {
  const gate = '4db99b0b-55c3-4491-bd9f-5315149310d7';
  const shed = '9f0c11aa-02d4-4c1e-8a55-7b0d3e6f2c18';

  const found = collectRuleSubjects('**Allow** `garden.water`.', {
    checks: [
      { arg: 'bedID', op: 'eq', value: gate },
      { arg: 'others', op: 'in', value: [shed, gate] },
      { arg: 'version', op: 'eq', value: 1 },
      { arg: 'mood', op: 'eq', value: 'dry' },
    ],
    uses: [{ type: 'garden.bed', in: ['bed_4k2p'] }, { type: 'garden.tool' }],
  });

  expect(found).toStrictEqual([
    { value: gate, subject: { type: 'garden.bed', id: gate } },
    { value: gate, subject: { type: 'garden.tool', id: gate } },
    { value: shed, subject: { type: 'garden.bed', id: shed } },
    { value: shed, subject: { type: 'garden.tool', id: shed } },
  ]);
});

test('it finds nothing in an argument when the rule names no type of thing', () => {
  expect(
    collectRuleSubjects('**Allow** `garden.water`.', {
      checks: [{ arg: 'bedID', op: 'eq', value: '4db99b0b-55c3-4491-bd9f-5315149310d7' }],
    }),
  ).toStrictEqual([]);
});
