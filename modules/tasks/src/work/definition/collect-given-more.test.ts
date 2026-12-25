import { expect, test } from 'bun:test';
import type { TaskDefinition } from '../state/stored-definition.ts';
import { buildMockDefinition } from '../test-utils/build-mock-definition.ts';
import { collectGivenMore } from './collect-given-more.ts';
import type { ChangedField } from './types.ts';

test.each<[string, Partial<TaskDefinition>, Partial<TaskDefinition>, readonly ChangedField[]]>([
  [
    'another tool',
    { actions: [{ name: 'shed.dig', source: 'nixie' }] },
    {
      actions: [
        { name: 'shed.dig', source: 'nixie' },
        { name: 'shed.sow', source: 'nixie' },
      ],
    },
    ['actions'],
  ],
  [
    'fewer tools',
    {
      actions: [
        { name: 'shed.dig', source: 'nixie' },
        { name: 'shed.sow', source: 'nixie' },
      ],
    },
    { actions: [{ name: 'shed.dig', source: 'nixie' }] },
    [],
  ],
  ['another place', { places: [] }, { places: ['host seeds.example'] }, ['places']],
  ['a place less', { places: ['host seeds.example'] }, { places: [] }, []],
  ['no list of skills', { skills: ['prune'] }, { skills: null }, ['skills']],
  ['a list of skills', { skills: null }, { skills: ['prune'] }, []],
  [
    'another account',
    { accounts: [] },
    { accounts: [{ type: 'mail.account', id: 'quay' }] },
    ['accounts'],
  ],
  [
    'more accounts to give',
    { onlyUses: [{ type: 'mail.account', in: ['quay'] }] },
    { onlyUses: [] },
    ['accounts'],
  ],
  [
    'a higher limit',
    { limits: { turns: 4, dollars: 2, uses: {} } },
    { limits: { turns: 5, dollars: 1, uses: {} } },
    ['turns'],
  ],
  [
    'the default in place of a lower limit',
    { limits: { turns: 4, dollars: null, uses: {} } },
    { limits: { turns: null, dollars: null, uses: {} } },
    ['turns'],
  ],
  [
    'the default in place of the same limit',
    { limits: { turns: 30, dollars: null, uses: {} } },
    { limits: { turns: null, dollars: null, uses: {} } },
    [],
  ],
  [
    'no cap where there was one',
    { limits: { turns: null, dollars: null, uses: { 'shed.dig': 3 } } },
    { limits: { turns: null, dollars: null, uses: {} } },
    ['uses'],
  ],
  [
    'no cap on a tool that goes too',
    {
      actions: [
        { name: 'shed.dig', source: 'nixie' },
        { name: 'shed.sow', source: 'nixie' },
      ],
      limits: { turns: null, dollars: null, uses: { 'shed.sow': 3 } },
    },
    {
      actions: [{ name: 'shed.dig', source: 'nixie' }],
      limits: { turns: null, dollars: null, uses: {} },
    },
    [],
  ],
  ['a new model and way to report', {}, { model: 'heron', report: 'none' }, []],
])('it names what %s gives', (_title, before, after, more) => {
  const given = collectGivenMore(buildMockDefinition(before), buildMockDefinition(after), {
    toLimits: (definition) => ({
      turns: definition.limits.turns ?? 30,
      dollars: definition.limits.dollars,
    }),
    collectWiderPlaces: (asked, had) => asked.filter((place) => !had.includes(place)),
  });

  expect(given).toStrictEqual([...more]);
});
