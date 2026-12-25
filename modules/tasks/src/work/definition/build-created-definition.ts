import { pickTaskAccounts } from '../choice/pick-task-accounts.ts';
import type { WholeDefinition } from '../state/stored-definition.ts';
import { buildNewDefinition } from './build-new-definition.ts';
import type { AskedSettings, SettingFacts } from './types.ts';

// What a new task starts from, before what the call names: the accounts its starter could use when the
// task was asked for, held to what the starter is held to. An account that was connected while a card
// waited is none of them, because nobody agreed to it.
export function buildCreatedDefinition(
  asked: Pick<AskedSettings, 'startsOn'>,
  facts: Pick<SettingFacts, 'accounts' | 'onlyUses'>,
  askedAtMs: number,
): WholeDefinition {
  const known = facts.accounts.filter((account) => account.connectedAtMs <= askedAtMs);
  const accounts = pickTaskAccounts(null, known, facts.onlyUses);

  return {
    ...buildNewDefinition(asked.startsOn ?? null),
    accounts: accounts.kind === 'accounts' ? accounts.accounts : [],
    onlyUses: facts.onlyUses.map((limit) => ({ type: limit.type, in: [...limit.in] })),
  };
}
