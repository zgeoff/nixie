import { expect, test } from 'bun:test';
import { pickRepeatSentence } from './pick-repeat-sentence.ts';

test.each([
  { title: 'nothing else', asked: {} },
  {
    title: 'what the task has',
    asked: {
      isOngoing: true,
      turns: 5,
      dollars: 2,
      actions: ['web', 'notebook'],
      persona: false,
    } as const,
  },
])('it says nothing to a repeat that gives $title', (row) => {
  const sentence = pickRepeatSentence(
    {
      isOngoing: true,
      turns: 5,
      dollars: 2,
      actions: ['notebook', 'web'],
      persona: false,
      memory: true,
    },
    row.asked,
  );

  expect(sentence).toBeNull();
});

test.each([
  { asked: { turns: 3 }, named: 'its limit of turns' },
  { asked: { dollars: 1 }, named: 'its dollar limit' },
  { asked: { actions: ['web'] }, named: 'its tools' },
  { asked: { persona: false } as const, named: 'whether it reads the persona' },
  { asked: { memory: false } as const, named: 'whether it reads the memory' },
  { asked: { isOngoing: false }, named: 'whether it is ongoing' },
  { asked: { turns: 3, dollars: 1 }, named: 'its limit of turns or its dollar limit' },
  {
    asked: { isOngoing: false, turns: 3, actions: [] },
    named: 'whether it is ongoing, its tools or its limit of turns',
  },
])('it names $named to a repeat that gives $asked', (row) => {
  const sentence = pickRepeatSentence(
    { isOngoing: true, turns: null, dollars: 2, actions: null, persona: true, memory: true },
    row.asked,
  );

  expect(sentence).toBe(
    `This task was already there, and this call did not change ${row.named}. To change that, stop the task with tasks_stop, then create it again.`,
  );
});
