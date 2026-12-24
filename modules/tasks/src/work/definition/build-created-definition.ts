import { pickTaskAccounts } from '../choice/pick-task-accounts.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import { buildNewDefinition } from './build-new-definition.ts';
import type { AskedSettings, SettingFacts } from './types.ts';

// What a new task starts from, before what the call names: the accounts its starter may use now, held
// to what the starter is held to.
export function buildCreatedDefinition(
  asked: Pick<AskedSettings, 'startsOn'>,
  facts: SettingFacts,
): TaskDefinition {
  const accounts = pickTaskAccounts(null, facts.accounts, facts.onlyUses);

  return {
    ...buildNewDefinition(asked.startsOn ?? null),
    accounts: accounts.kind === 'accounts' ? accounts.accounts : [],
    onlyUses: facts.onlyUses.map((limit) => ({ type: limit.type, in: [...limit.in] })),
  };
}
