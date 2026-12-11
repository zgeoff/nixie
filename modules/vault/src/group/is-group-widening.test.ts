import { expect, test } from 'bun:test';
import type { RuleForm } from '@heynixie/policy/rules';
import { isGroupWidening } from './is-group-widening';

interface Row {
  readonly title: string;
  readonly rules: RuleForm[];
  readonly expected: boolean;
}

function setupTest() {
  return { nowMs: Date.parse('2026-10-16T09:00:00Z') };
}

test.each<Row>([
  {
    title: 'an allow rule names the new group alone',
    rules: [
      { tools: ['account.sign_in'], id: 'allow-club', outcome: 'allow', vaultGroups: ['club'] },
    ],
    expected: true,
  },
  {
    title: 'an allow rule names both groups',
    rules: [
      {
        tools: ['account.sign_in'],
        id: 'allow-club',
        outcome: 'allow',
        vaultGroups: ['club', 'harbour'],
      },
    ],
    expected: false,
  },
  {
    title: 'an allow rule names no group, so it covers every group',
    rules: [{ tools: ['account.sign_in'], id: 'allow-club', outcome: 'allow' }],
    expected: false,
  },
  {
    title: 'an allow rule names only the old group',
    rules: [
      { tools: ['account.sign_in'], id: 'allow-club', outcome: 'allow', vaultGroups: ['harbour'] },
    ],
    expected: false,
  },
  {
    title: 'an ask rule names the new group',
    rules: [{ tools: ['account.sign_in'], id: 'ask-club', outcome: 'ask', vaultGroups: ['club'] }],
    expected: false,
  },
  {
    title: 'a deny rule names the new group',
    rules: [
      { tools: ['account.sign_in'], id: 'deny-club', outcome: 'deny', vaultGroups: ['club'] },
    ],
    expected: false,
  },
  {
    title: 'an allow rule that expired names the new group',
    rules: [
      {
        tools: ['account.sign_in'],
        id: 'allow-club',
        outcome: 'allow',
        vaultGroups: ['club'],
        expires: '2026-10-16T08:59:59Z',
      },
    ],
    expected: false,
  },
  {
    title: 'an allow rule that has not expired names the new group',
    rules: [
      {
        tools: ['account.sign_in'],
        id: 'allow-club',
        outcome: 'allow',
        vaultGroups: ['club'],
        expires: '2026-10-16T09:00:01Z',
      },
    ],
    expected: true,
  },
  {
    title: 'one rule names both groups and another names the new group alone',
    rules: [
      {
        tools: ['account.sign_in'],
        id: 'allow-both',
        outcome: 'allow',
        vaultGroups: ['club', 'harbour'],
      },
      { tools: ['account.sign_in'], id: 'allow-club', outcome: 'allow', vaultGroups: ['club'] },
    ],
    expected: true,
  },
  {
    title: 'an allow rule names no group and excepts the old group',
    rules: [
      {
        tools: ['account.sign_in'],
        id: 'allow-all',
        outcome: 'allow',
        except: [{ vaultGroups: ['harbour'] }],
      },
    ],
    expected: true,
  },
  {
    title: 'an allow rule names the new group and excepts it',
    rules: [
      {
        tools: ['account.sign_in'],
        id: 'allow-club',
        outcome: 'allow',
        vaultGroups: ['club'],
        except: [{ vaultGroups: ['club'] }],
      },
    ],
    expected: false,
  },
  {
    title: 'an allow rule names the new group and excepts the old group',
    rules: [
      {
        tools: ['account.sign_in'],
        id: 'allow-both',
        outcome: 'allow',
        vaultGroups: ['club', 'harbour'],
        except: [{ vaultGroups: ['harbour'] }],
      },
    ],
    expected: true,
  },
  {
    title: 'an allow rule names the new group and excepts one tool in it',
    rules: [
      {
        tools: ['account.sign_in'],
        id: 'allow-club',
        outcome: 'allow',
        vaultGroups: ['club'],
        except: [{ vaultGroups: ['club'], tools: ['account.sign_up'] }],
      },
    ],
    expected: true,
  },
  {
    title: 'an allow rule names both groups and excepts its own tool in the old group',
    rules: [
      {
        tools: ['account.sign_in'],
        id: 'allow-both',
        outcome: 'allow',
        vaultGroups: ['club', 'harbour'],
        except: [{ vaultGroups: ['harbour'], tools: ['account.sign_in'] }],
      },
    ],
    expected: true,
  },
  {
    title: 'an allow rule names both groups and excepts its own tool in the new group',
    rules: [
      {
        tools: ['account.sign_in'],
        id: 'allow-both',
        outcome: 'allow',
        vaultGroups: ['club', 'harbour'],
        except: [{ vaultGroups: ['club'], tools: ['account.sign_in'] }],
      },
    ],
    expected: false,
  },
  {
    title: 'an allow rule names both groups and excepts a context in every group',
    rules: [
      {
        tools: ['account.sign_in'],
        id: 'allow-both',
        outcome: 'allow',
        vaultGroups: ['club', 'harbour'],
        except: [{ contexts: ['task'] }],
      },
    ],
    expected: false,
  },
  { title: 'no rule is in force', rules: [], expected: false },
])('#isGroupWidening returns $expected when $title', (row) => {
  const ctx = setupTest();

  const isWidening = isGroupWidening(
    row.rules,
    { fromShortID: 'harbour', toShortID: 'club' },
    ctx.nowMs,
  );

  expect(isWidening).toBe(row.expected);
});

test('#isGroupWidening returns false for a move to the same group', () => {
  const ctx = setupTest();

  const isWidening = isGroupWidening(
    [{ id: 'allow-club', tools: ['account.sign_in'], outcome: 'allow', vaultGroups: ['club'] }],
    { fromShortID: 'club', toShortID: 'club' },
    ctx.nowMs,
  );

  expect(isWidening).toBe(false);
});
