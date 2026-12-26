import { expect, test } from 'bun:test';
import { collectGivenLines } from './collect-given-lines.ts';
import { buildMockWholeTask } from './test-utils/build-mock-whole-task.ts';

test('it says what a task has when it was given nothing by name', () => {
  expect(collectGivenLines(buildMockWholeTask())).toStrictEqual([
    'What starts it: no trigger',
    'Tools: everything a task may use',
    'Places it may send to: none',
    'Model: the usual one',
    'Skills: none',
    'Connected accounts: none',
    'It reads the persona and the pinned memory',
    'Its report waits for the next turn of the conversation. If a forgotten task started this one, the report stays here.',
  ]);
});

test('it names each thing that a task was given', () => {
  const task = buildMockWholeTask({
    when: { on: 'time.repeats', match: { every: 'day' } },
    startsWhen: 'every day at 09:00',
    actions: ['notebook', 'shed_dig'],
    places: ['address sam@shop.example'],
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
    'Model: Quick',
    'Skills: pruning',
    'Connected accounts: post',
    'It reads neither the persona nor the pinned memory',
    "It may write the assistant's own notes about itself",
    'Its report stays here',
  ]);
});

test.each([
  ['wake', 'Its report starts a turn of Garden while it is open. Otherwise the report stays here.'],
  [
    'next-turn',
    'Its report waits for the next turn of Garden while it is open. Otherwise the report stays here.',
  ],
  ['none', 'Its report stays here'],
] as const)('it names the report destination for a child task with %s', (reports, line) => {
  const task = buildMockWholeTask({ reports, startedBy: { taskID: 'garden', name: 'Garden' } });

  expect(collectGivenLines(task)).toContain(line);
});
