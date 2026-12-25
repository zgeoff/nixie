import { expect, test } from 'bun:test';
import { buildMockDefinition } from '../test-utils/build-mock-definition.ts';
import { pickGivenChoice } from './pick-given-choice.ts';

test.each([
  {
    title: 'the tools that read memory to a list, and none that writes',
    actions: ['shed.dig'],
    memory: true,
    skills: [],
    choice: { names: ['shed.dig', 'diary.find'], without: ['manual.open', 'names.list'] },
  },
  {
    title: 'nothing to a list with no memory',
    actions: ['shed.dig'],
    memory: false,
    skills: [],
    choice: {
      names: ['shed.dig'],
      without: ['diary.find', 'diary.keep', 'manual.open', 'names.list'],
    },
  },
  {
    title: 'nothing of memory to an empty list',
    actions: [],
    memory: true,
    skills: [],
    choice: { names: [], without: ['manual.open', 'names.list'] },
  },
  {
    title: 'the tool that reads skills to a task that has some',
    actions: ['shed.dig'],
    memory: false,
    skills: ['prune'],
    choice: {
      names: ['shed.dig', 'manual.open'],
      without: ['diary.find', 'diary.keep', 'names.list'],
    },
  },
  {
    title: 'what helps to start a task to one that may start others',
    actions: ['tasks.create'],
    memory: false,
    skills: [],
    choice: {
      names: ['tasks.create', 'names.list'],
      without: ['diary.find', 'diary.keep', 'manual.open'],
    },
  },
  {
    title: 'everything but what its settings leave out to a task with no list',
    actions: null,
    memory: false,
    skills: [],
    choice: { names: null, without: ['diary.find', 'diary.keep', 'manual.open', 'names.list'] },
  },
])('it gives $title', (row) => {
  const definition = buildMockDefinition({
    actions: row.actions?.map((name) => ({ name, source: 'nixie' as const })) ?? null,
    context: { persona: true, memory: row.memory },
    skills: [...row.skills],
  });

  expect(
    pickGivenChoice(definition, {
      memoryReads: ['diary.find'],
      memoryWrites: ['diary.keep'],
      skillReads: ['manual.open'],
      starterReads: ['names.list'],
    }),
  ).toStrictEqual(row.choice);
});
