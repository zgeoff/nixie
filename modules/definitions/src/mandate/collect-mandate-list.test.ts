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

test.each([
  {
    title: 'a task filter',
    rule: { id: 'mandate-m1-1', outcome: 'allow', tools: ['test.send'], tasks: ['inbox-triage'] },
    sentence: '**Allow** `test.send` when it runs as a task of the definition `inbox-triage`.',
  },
  {
    title: 'a retired effect',
    rule: { id: 'mandate-m1-1', outcome: 'allow', effects: ['note'] },
    sentence: '**Allow** a call when every effect it has is `note`.',
  },
])('it shows the mandate title and rule for $title in history', (row) => {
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
          rules: [row.rule],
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
      sentences: [row.sentence],
      conditions: [],
    },
  ]);
});
