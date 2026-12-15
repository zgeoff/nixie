import type { APIContext } from '@heynixie/api';
import type { JSONObject } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import { writeActionProposal } from '@heynixie/policy/action';
import type { Effect } from '@heynixie/policy/rules';

export interface ActionProposalSeed {
  readonly tool: string;
  readonly effects: readonly Effect[];
  readonly input: JSONObject;
  readonly destinations?: readonly string[];
}

// The proposal that asks the owner about a call, written through the
// action proposal writer, as the decision point's ask is.
export async function seedActionProposal(
  context: APIContext,
  seed: ActionProposalSeed,
): Promise<{ readonly shortID: string }> {
  const shortID = await withWriteTransaction(context.log.writer, (tx) =>
    writeActionProposal(
      tx,
      { log: context.log, clock: context.clock, definitions: context.definitions },
      {
        definitions: context.definitions(),
        thread: 'conversation',
        callSequence: 1,
        tool: seed.tool,
        effects: [...seed.effects],
        cause: 'always_ask',
        input: seed.input,
        destinations: (seed.destinations ?? []).map((value) => ({ value })),
      },
    ),
  );

  return { shortID };
}
