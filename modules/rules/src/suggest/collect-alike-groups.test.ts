import { expect, test } from 'bun:test';
import type { OperationArguments } from '../types.ts';
import { collectAlikeGroups } from './collect-alike-groups.ts';
import type { CountedAnswer } from './types.ts';

function setupTest() {
  const taken: OperationArguments = {
    contentArgs: [],
    pins: { command: 'first-words' },
    argumentNames: ['command'],
    isNamedAlone: false,
  };

  const kept = {
    operation: 'desk.run',
    effects: ['desk.run'],
    actor: { id: 'assistant', label: 'the assistant' },
    causeTypes: [],
    change: { changesData: true, undoable: false, widensAccess: false },
    destinations: [],
    contacts: 'any' as const,
    uses: [],
  };

  const buildAnswer = (
    answerID: string,
    command: string,
    choice: CountedAnswer['choice'] = 'approve',
  ): CountedAnswer => ({
    answerID,
    choice,
    atMs: 0,
    kept: { ...kept, args: { command } },
  });

  return { taken: new Map([['desk.run', taken]]), buildAnswer };
}

test('it puts the commands with the same first words together, and counts the rejected ones', () => {
  const ctx = setupTest();

  const groups = collectAlikeGroups(
    [
      ctx.buildAnswer('a-1', 'git status'),
      ctx.buildAnswer('a-2', 'git push'),
      ctx.buildAnswer('a-3', 'git status --short'),
      ctx.buildAnswer('a-4', 'git status docs', 'reject'),
    ],
    ctx.taken,
  );

  expect(
    groups.map((group) => ({
      approvals: group.approvals.map((answer) => answer.answerID),
      rejectedCount: group.rejectedCount,
    })),
  ).toStrictEqual([
    { approvals: ['a-1', 'a-3'], rejectedCount: 1 },
    { approvals: ['a-2'], rejectedCount: 0 },
  ]);
});

test('it leaves out an answer to an operation that is gone', () => {
  const ctx = setupTest();
  const groups = collectAlikeGroups([ctx.buildAnswer('a-1', 'git status')], new Map());

  expect(groups).toStrictEqual([]);
});

test('it counts a rejection of any use against an operation that a rule names alone', () => {
  const ctx = setupTest();

  const groups = collectAlikeGroups(
    [
      ctx.buildAnswer('a-1', 'git status'),
      ctx.buildAnswer('a-2', 'git push'),
      ctx.buildAnswer('a-3', 'git log', 'reject'),
    ],
    new Map(
      [...ctx.taken].map(([operation, taken]) => [operation, { ...taken, isNamedAlone: true }]),
    ),
  );

  expect(
    groups.map((group) => ({
      approvals: group.approvals.map((answer) => answer.answerID),
      rejectedCount: group.rejectedCount,
    })),
  ).toStrictEqual([{ approvals: ['a-1', 'a-2'], rejectedCount: 1 }]);
});
