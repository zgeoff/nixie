import { expect, test } from 'bun:test';
import { collectMandateList } from './collect-mandate-list';

test.each([
  [
    'the retired field definitions',
    { id: 'mandate-m1-1', outcome: 'allow', tools: ['test.send'], definitions: ['inbox-triage'] },
  ],
  [
    'the retired condition variable definition',
    {
      id: 'mandate-m1-1',
      outcome: 'allow',
      tools: ['test.send'],
      cel: 'definition == "inbox-triage"',
      note: 'Triage only.',
    },
  ],
])('it lists a mandate whose sealed rule holds %s with no title or rule', (_title, rule) => {
  const listed = collectMandateList(
    [
      {
        type: 'proposed',
        proposed: {
          proposalID: 'p1',
          shortID: 'S1',
          mandateID: 'm1',
          expires: 2000,
          proposedBy: 'nixie',
        },
        fields: { title: 'Triage sends', rules: [rule] },
      },
    ],
    1000,
  );

  expect(listed).toStrictEqual([
    {
      shortID: 'S1',
      mandateID: 'm1',
      title: null,
      state: 'pending',
      expires: 2000,
      sentences: [],
      conditions: [],
    },
  ]);
});

test('it lists a mandate whose sealed rule holds tasks with its title and rule', () => {
  const listed = collectMandateList(
    [
      {
        type: 'proposed',
        proposed: {
          proposalID: 'p1',
          shortID: 'S1',
          mandateID: 'm1',
          expires: 2000,
          proposedBy: 'nixie',
        },
        fields: {
          title: 'Triage sends',
          rules: [
            { id: 'mandate-m1-1', outcome: 'allow', tools: ['test.send'], tasks: ['inbox-triage'] },
          ],
        },
      },
    ],
    1000,
  );

  expect(listed).toStrictEqual([
    {
      shortID: 'S1',
      mandateID: 'm1',
      title: 'Triage sends',
      state: 'pending',
      expires: 2000,
      sentences: ['**Allow** `test.send` when it runs as a task of the definition `inbox-triage`.'],
      conditions: [],
    },
  ]);
});
