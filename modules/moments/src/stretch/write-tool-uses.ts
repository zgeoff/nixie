import type { ThreadToolUse } from '@heynixie/agent';
import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { ACTION_TYPE, TOOL_USE_KEPT_KIND, TOOL_USE_TYPE } from '../constants.ts';
import type { MomentOptions, MomentScope } from '../types.ts';

// Copies each tool use into the moment, but one it has a copy of. The copy names the action, so a
// forget of the action takes its words, and an expiry of the result, which takes only quotes, leaves
// them. One that still runs names no action yet and may turn out private, so it keeps its name alone.
export async function writeToolUses(
  tx: WriteTx<MomentScope>,
  options: Pick<MomentOptions, 'linked'>,
  moment: SubjectRef,
  calls: readonly ThreadToolUse[],
): Promise<void> {
  const kept = await tx.db
    .selectFrom('moments_tool_uses')
    .select('seq')
    .where('moment_id', '=', moment.id)
    .execute();

  const keptSeqs = new Set(kept.map((row) => row.seq));

  for (const call of calls.filter((one) => !keptSeqs.has(one.seq))) {
    await tx.append({
      kind: TOOL_USE_KEPT_KIND,
      subject: tx.newSubject(TOOL_USE_TYPE),
      clear: {
        momentID: moment.id,
        seq: call.seq,
        position: 0,
        atMs: call.atMs,
        actionID: call.actionID,
        name: call.name,
        outcome: call.outcome,
      },
      payload:
        call.outcome === null
          ? { input: null, result: null }
          : {
              input: call.input,
              result: options.linked === null ? call.result : options.linked.cutResult(call),
            },
      copies: [
        moment,
        ...(call.actionID === null ? [] : [{ type: ACTION_TYPE, id: call.actionID }]),
      ],
    });
  }
}
