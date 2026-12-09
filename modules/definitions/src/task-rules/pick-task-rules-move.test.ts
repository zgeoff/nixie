import { expect, test } from 'bun:test';
import type { TaskRulesFacts, TaskRulesMove } from './pick-task-rules-move';
import { pickTaskRulesMove } from './pick-task-rules-move';

test.each<[string, TaskRulesFacts, TaskRulesMove]>([
  [
    'a create proposes after taking back an older block under the ID',
    { kind: 'define', before: null, after: 'authority-a' },
    { takeBack: 'reused_id', isProposing: true },
  ],
  [
    'a schedule-only redefine keeps the rules and asks nothing',
    { kind: 'define', before: 'authority-a', after: 'authority-a' },
    { takeBack: null, isProposing: false },
  ],
  [
    'a redefine that changes the authority takes the rules back and proposes again',
    { kind: 'define', before: 'authority-a', after: 'authority-b' },
    { takeBack: 'authority_changed', isProposing: true },
  ],
  [
    'an undefine takes the rules back',
    { kind: 'undefine', before: 'authority-a', after: null },
    { takeBack: 'undefine', isProposing: false },
  ],
  [
    'a repo version with another authority takes the rules back without proposing',
    { kind: 'repo_version', before: 'authority-a', after: 'authority-b' },
    { takeBack: 'repo_version', isProposing: false },
  ],
  [
    'a repo version with the same authority keeps the rules',
    { kind: 'repo_version', before: 'authority-a', after: 'authority-a' },
    { takeBack: null, isProposing: false },
  ],
])('it decides that %s', (_name, facts, move) => {
  expect(pickTaskRulesMove(facts)).toStrictEqual(move);
});
