import { expect, test } from 'bun:test';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import { readStarterSkills } from './read-starter-skills';

test('it gives the conversation the skills in force on its list', () => {
  const skills = readStarterSkills(
    {
      conversationSkills: ['knot-tying', 'tide-tables'],
      skills: [
        { name: 'knot-tying', skillHash: 'hash-knots-1', origin: 'definitions' },
        { name: 'tide-tables', skillHash: 'hash-tides-1', origin: 'definitions' },
      ],
    },
    buildMockToolContext({ run: { thread: 'conversation' } }).run,
  );

  expect(skills).toStrictEqual(['knot-tying', 'tide-tables']);
});

test('it leaves out a listed skill that is no longer in force', () => {
  const skills = readStarterSkills(
    {
      conversationSkills: ['knot-tying', 'tide-tables'],
      skills: [{ name: 'tide-tables', skillHash: 'hash-tides-2', origin: 'definitions' }],
    },
    buildMockToolContext({ run: { thread: 'conversation' } }).run,
  );

  expect(skills).toStrictEqual(['tide-tables']);
});

test('it gives a started task only the skills on its own list', () => {
  const skills = readStarterSkills(
    {
      conversationSkills: ['knot-tying', 'tide-tables'],
      skills: [
        { name: 'knot-tying', skillHash: 'hash-knots-1', origin: 'definitions' },
        { name: 'tide-tables', skillHash: 'hash-tides-1', origin: 'definitions' },
      ],
    },
    buildMockToolContext({ run: { thread: 'task-1', skills: ['tide-tables'] } }).run,
  );

  expect(skills).toStrictEqual(['tide-tables']);
});

test('it gives no skill when no definitions are in force', () => {
  const skills = readStarterSkills(
    null,
    buildMockToolContext({ run: { thread: 'conversation' } }).run,
  );

  expect(skills).toStrictEqual([]);
});
