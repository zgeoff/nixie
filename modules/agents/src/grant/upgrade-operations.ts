import invariant from 'tiny-invariant';
import { AGENT_SUBJECT_TYPE } from '../constants.ts';
import type { AgentsParts } from '../operations/types.ts';
import { readAgents } from '../state/read-agents.ts';
import type { AgentsWriteTx } from '../state/types.ts';

export type ConvertOperations = (operations: readonly string[]) => {
  readonly operations: readonly string[];
  readonly withheld: readonly string[];
};

export async function upgradeOperations(
  tx: AgentsWriteTx,
  parts: AgentsParts,
  convert: ConvertOperations,
) {
  const whole = await tx.readIsWhole(['agent-versions', 'agent-identities']);

  invariant(whole, 'Cannot upgrade incomplete agent history.');

  const all = await readAgents(tx, parts, { kind: 'all' });

  for (const agent of all) {
    const previous = agent.body;

    if (
      previous === null ||
      agent.version === null ||
      previous.usesDefaultTools === true ||
      agent.read.kind !== 'active'
    ) {
      continue;
    }

    const result = convert(previous.operations);

    const changed =
      result.operations.length !== previous.operations.length ||
      result.operations.some((operation, index) => operation !== previous.operations[index]);

    if (!changed) {
      continue;
    }

    const item = { type: AGENT_SUBJECT_TYPE, id: agent.row.agent_id };

    const body = {
      ...previous,
      operations: result.operations,
      ...(result.withheld.length === 0 ? {} : { withheldOperations: result.withheld }),
    };

    const written = await parts.versions.edit(
      tx,
      item,
      { base: agent.version, body },
      { clear: { lifetimeID: tx.newID() } },
    );

    invariant(written.kind === 'applied', 'Could not update an agent grant.');

    await tx.stopCause({ type: 'agents.lifetime', id: agent.row.lifetime_id });
  }
}
