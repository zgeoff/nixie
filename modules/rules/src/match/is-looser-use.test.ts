import { expect, test } from 'bun:test';
import type { MatchFields, RuleBody } from '../types.ts';
import { isLooserUse } from './is-looser-use.ts';

interface UseRow {
  readonly title: string;
  readonly ruling: RuleBody['ruling'];
  readonly uses?: MatchFields['uses'];
  readonly block?: MatchFields['uses'];
  readonly expected: boolean;
}

test.each<UseRow>([
  {
    title: 'an allow that names the second group alone',
    ruling: 'allow',
    uses: [{ type: 'vault.group', in: ['family'] }],
    expected: true,
  },
  {
    title: 'an allow that names the first group alone',
    ruling: 'allow',
    uses: [{ type: 'vault.group', in: ['work'] }],
    expected: false,
  },
  {
    title: 'an allow that names both',
    ruling: 'allow',
    uses: [{ type: 'vault.group', in: ['work', 'family'] }],
    expected: false,
  },
  {
    title: 'an allow for any group',
    ruling: 'allow',
    uses: [{ type: 'vault.group' }],
    expected: false,
  },
  { title: 'an allow that names no thing', ruling: 'allow', expected: false },
  {
    title: 'an allow with a block on the first group',
    ruling: 'allow',
    block: [{ type: 'vault.group', in: ['work'] }],
    expected: true,
  },
  {
    title: 'an allow with a block on the second group',
    ruling: 'allow',
    block: [{ type: 'vault.group', in: ['family'] }],
    expected: false,
  },
  {
    title: 'a deny on the first group',
    ruling: 'deny',
    uses: [{ type: 'vault.group', in: ['work'] }],
    expected: true,
  },
  {
    title: 'an ask on the second group',
    ruling: 'ask',
    uses: [{ type: 'vault.group', in: ['family'] }],
    expected: false,
  },
  {
    title: 'an ask with a block on the second group',
    ruling: 'ask',
    block: [{ type: 'vault.group', in: ['family'] }],
    expected: true,
  },
])('it reads a move from work to family under $title as looser: $expected', (row) => {
  const rule: RuleBody = {
    name: 'group',
    ruling: row.ruling,
    ...(row.uses === undefined ? {} : { uses: row.uses }),
    ...(row.block === undefined ? {} : { except: [{ uses: row.block }] }),
  };

  const looser = isLooserUse(
    rule,
    { type: 'vault.group', id: 'work' },
    { type: 'vault.group', id: 'family' },
  );

  expect(looser).toBe(row.expected);
});
