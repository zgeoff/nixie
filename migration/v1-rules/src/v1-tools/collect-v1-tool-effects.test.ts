import { expect, test } from 'bun:test';
import { collectV1ToolEffects } from './collect-v1-tool-effects.ts';

type Effects = [string, string[]][];

test.each<[string, Effects, Effects, Effects]>([
  ['a tool only the table names', [['time.now', ['read']]], [], [['time.now', ['read']]]],
  ['a tool only the snapshot names', [], [['web.fetch', ['fetch']]], [['web.fetch', ['fetch']]]],
  [
    'an effect the snapshot adds to a tool the table names',
    [['memory.recall', ['read']]],
    [['memory.recall', ['read', 'send']]],
    [['memory.recall', ['read', 'send']]],
  ],
  [
    'an effect the table names that the snapshot left out',
    [['task.define', ['policy_widen', 'schedule']]],
    [['task.define', ['schedule']]],
    [['task.define', ['policy_widen', 'schedule']]],
  ],
])('it keeps every effect of %s', (_case, table, snapshot, effects) => {
  expect([...collectV1ToolEffects(new Map(table), new Map(snapshot))]).toStrictEqual(effects);
});
