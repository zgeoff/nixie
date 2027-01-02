import { isPatternMatch } from '@heynixie/rules';
import { FORMER_ACCOUNTS } from './former-accounts.ts';

const moved = new Map<string, readonly string[]>();

for (const account of FORMER_ACCOUNTS) {
  const permission = account.feature === 'calls' ? 'calls.allow' : 'models.allow';

  moved.set(`${account.feature}.connect`, ['models.connect', 'models.replace', permission]);
  moved.set(`${account.feature}.disconnect`, ['models.disconnect', 'models.revoke']);
}

// Each listed tool grants the entire operation. A grant for just one use cannot
// authorise replacement or disconnection of an account shared with another use.
export function convertModelGrant(given: readonly string[]) {
  const operations: string[] = [];

  const blocked = new Set<string>();

  const withheld: string[] = [];

  for (const name of given) {
    const matched = [...moved].filter(([previous]) => isPatternMatch(name, previous));

    if (matched.length === 0) {
      operations.push(name);
      blocked.add(name);
      continue;
    }

    withheld.push(name);

    for (const [previous, next] of matched) {
      if (previous === 'calls.connect' && name === previous) {
        operations.push('calls.allow');
      }

      for (const operation of next) {
        blocked.add(operation);
      }
    }
  }

  return { operations: [...new Set(operations)], withheld, blocked: [...blocked] };
}
