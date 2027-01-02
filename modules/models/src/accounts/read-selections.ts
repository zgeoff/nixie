import type { ModelChoice } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import { readChoices } from '../choices/read-choices.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import { isInstalled } from './is-installed.ts';
import type { Selection } from './types.ts';

export async function readSelections(tx: ReadTx<ModelsScope>, deps: ModelsDeps<unknown>) {
  const saved = await readChoices(tx, deps);

  const choices = saved.choices;
  const selections: Selection[] = [];

  const append = (name: string, purpose: string, choice: ModelChoice | null) => {
    if (choice?.connectionID === undefined) {
      return;
    }

    const product = deps.products.find((item) => item.id === choice.provider);
    const use = product?.purposes.find((item) => item.id === purpose);

    if (use !== undefined && isInstalled(tx.wired, use)) {
      selections.push({
        connectionID: choice.connectionID,
        name,
        purpose,
        model: choice.model,
        rates: [],
      });
    }
  };

  append('Conversation', 'conversation', choices.conversation);
  append('Call summaries', 'call-summary', choices.conversation);
  append('Activity lines', 'activity', choices.small);

  for (const [name, item] of Object.entries(choices.agentModels)) {
    append(name, 'conversation', item.choice);
  }

  const others = await deps.readSelections?.(tx.wired);

  return [...selections, ...(others ?? [])];
}
