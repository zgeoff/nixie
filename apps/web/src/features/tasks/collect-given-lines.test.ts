import { expect, test } from 'bun:test';
import { collectGivenLines } from './collect-given-lines.ts';
import { buildMockWholeTask } from './test-utils/build-mock-whole-task.ts';

test('it says what a task has when it was given nothing by name', () => {
  expect(collectGivenLines(buildMockWholeTask())).toStrictEqual([
    'What starts it: no trigger',
    'Tools: everything a task may use',
    'Places it may send to: none',
    'Turns for each run: the usual limit',
    'Dollars for each run: the usual limit',
    'Model: the usual one',
    'Skills: none',
    'Connected accounts: none',
    'It reads the persona and the pinned memory',
    'Its report waits for the next turn of the conversation',
  ]);
});

test('it names each thing that a task was given', () => {
  const task = buildMockWholeTask({
    when: { on: 'time.repeats', match: { every: 'day' } },
    startsWhen: 'every day at 09:00',
    actions: ['notebook', 'shed_dig'],
    places: ['address sam@shop.example'],
    limits: { turns: 4, dollars: 0.5 },
    model: 'Quick',
    skills: ['pruning'],
    accounts: ['post'],
    ownNotes: true,
    context: { persona: false, memory: false },
    reports: 'none',
  });

  expect(collectGivenLines(task)).toStrictEqual([
    'What starts it: every day at 09:00',
    'Tools: notebook, shed_dig',
    'Places it may send to: address sam@shop.example',
    'Turns for each run: 4',
    'Dollars for each run: $0.50',
    'Model: Quick',
    'Skills: pruning',
    'Connected accounts: post',
    'It reads neither the persona nor the pinned memory',
    "It may write the assistant's own notes about itself",
    'Its report stays here',
  ]);
});
