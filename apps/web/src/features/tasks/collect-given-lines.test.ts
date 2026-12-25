import { expect, test } from 'bun:test';
import { collectGivenLines } from './collect-given-lines.ts';
import { buildMockWholeTask } from './test-utils/build-mock-whole-task.ts';

test('it says what a task has when it was given nothing by name', () => {
  expect(collectGivenLines(buildMockWholeTask())).toStrictEqual([
    'Tools: everything a task may use',
    'Places it may send to: none',
    'Turns for each run: the usual limit',
    'Dollars for each run: the usual limit',
    'Model: the usual one',
    'Skills: every skill',
    'Connected accounts: none',
    'Its report waits for the next turn of the conversation',
  ]);
});

test('it names each thing that a task was given', () => {
  const task = buildMockWholeTask({
    actions: ['notebook', 'shed_dig'],
    places: ['address sam@shop.example'],
    limits: { turns: 4, dollars: 0.5, uses: { shed_dig: 2 } },
    model: 'Quick',
    skills: [],
    accounts: ['post'],
    ownNotes: true,
    context: { persona: false, memory: false },
    reports: 'none',
  });

  expect(collectGivenLines(task)).toStrictEqual([
    'Tools: notebook, shed_dig',
    'Places it may send to: address sam@shop.example',
    'Turns for each run: 4',
    'Dollars for each run: $0.50',
    'Most uses in a run: shed_dig 2',
    'Model: Quick',
    'Skills: none',
    'Connected accounts: post',
    'It works without the persona and the pinned memory',
    "It may write the assistant's own notes about itself",
    'Its report stays here',
  ]);
});
