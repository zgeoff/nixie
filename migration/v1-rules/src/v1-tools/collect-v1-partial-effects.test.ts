import { expect, test } from 'bun:test';
import { collectV1PartialEffects } from './collect-v1-partial-effects.ts';

test.each([
  {
    case: 'an effect the code adds on some calls',
    conditional: new Map([['task.define', ['policy_widen']]]),
    table: new Map([['task.define', ['policy_widen', 'schedule']]]),
    snapshot: new Map([['task.define', ['schedule']]]),
    expected: new Map([['task.define', ['policy_widen']]]),
  },
  {
    case: 'an effect the snapshot in force took off a tool',
    conditional: new Map<string, readonly string[]>(),
    table: new Map([['memory.remember', ['memory_write']]]),
    snapshot: new Map([['memory.remember', ['read']]]),
    expected: new Map([['memory.remember', ['memory_write']]]),
  },
  {
    case: 'a tool the snapshot lists with every effect the table gives it',
    conditional: new Map<string, readonly string[]>(),
    table: new Map([['memory.remember', ['memory_write']]]),
    snapshot: new Map([['memory.remember', ['memory_write', 'send']]]),
    expected: new Map<string, readonly string[]>(),
  },
  {
    case: 'a tool the snapshot leaves out',
    conditional: new Map<string, readonly string[]>(),
    table: new Map([['memory.remember', ['memory_write']]]),
    snapshot: new Map<string, readonly string[]>(),
    expected: new Map<string, readonly string[]>(),
  },
])('it collects $case', (row) => {
  expect(collectV1PartialEffects(row.conditional, row.table, row.snapshot)).toStrictEqual(
    row.expected,
  );
});
