import { expect, test } from 'bun:test';
import type { MandateInput } from './mandate-input-schema';
import type { VaultGroupRulesPick } from './pick-vault-group-rules';
import { pickVaultGroupRules } from './pick-vault-group-rules';

interface PickRow {
  readonly case: string;
  readonly rules: MandateInput['rules'];
  readonly shortIDs: ReadonlyMap<string, string>;
  readonly expected: VaultGroupRulesPick;
}

test.each<PickRow>([
  {
    case: 'a rule with no vault group',
    rules: [{ outcome: 'allow', tools: ['account.sign_in'] }],
    shortIDs: new Map(),
    expected: { status: 'ok', rules: [{ outcome: 'allow', tools: ['account.sign_in'] }] },
  },
  {
    case: 'each known name',
    rules: [{ outcome: 'allow', vaultGroups: ['household', 'club'] }],
    shortIDs: new Map([
      ['household', 'k3m9q2x7wa'],
      ['club', 'p8d4r6t1zn'],
    ]),
    expected: {
      status: 'ok',
      rules: [{ outcome: 'allow', vaultGroups: ['k3m9q2x7wa', 'p8d4r6t1zn'] }],
    },
  },
  {
    case: 'an unknown name, once across the rules',
    rules: [
      { outcome: 'allow', vaultGroups: ['household', 'garden'] },
      { outcome: 'allow', vaultGroups: ['garden'] },
    ],
    shortIDs: new Map([['household', 'k3m9q2x7wa']]),
    expected: { status: 'unknown', names: ['garden'] },
  },
  {
    case: 'a known name in an except block',
    rules: [
      {
        outcome: 'allow',
        tools: ['account.sign_in'],
        except: [{ vaultGroups: ['household'] }, { tools: ['account.sign_out'] }],
      },
    ],
    shortIDs: new Map([['household', 'k3m9q2x7wa']]),
    expected: {
      status: 'ok',
      rules: [
        {
          outcome: 'allow',
          tools: ['account.sign_in'],
          except: [{ vaultGroups: ['k3m9q2x7wa'] }, { tools: ['account.sign_out'] }],
        },
      ],
    },
  },
  {
    case: 'an unknown name in an except block',
    rules: [{ outcome: 'allow', except: [{ vaultGroups: ['garden'] }] }],
    shortIDs: new Map(),
    expected: { status: 'unknown', names: ['garden'] },
  },
])('#pickVaultGroupRules picks for $case', (row) => {
  expect(pickVaultGroupRules(row.rules, row.shortIDs)).toStrictEqual(row.expected);
});
