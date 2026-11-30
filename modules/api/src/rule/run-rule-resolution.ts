import type { DefinitionsContext, RuleResolution } from '@heynixie/definitions';
import { writeRuleResolutionInTransaction } from '@heynixie/definitions';
import { withWriteTransaction } from '@heynixie/log/records';
import type { APIContext, Identity } from '../types';
import { probeLiveIdentity } from '../utils/probe-live-identity';

export type RuleResolutionRun =
  | { readonly status: 'resolved' }
  | { readonly status: 'unauthorized' }
  | { readonly status: 'refused'; readonly code: 'NOT_FOUND' | 'CHANGED' };

// A device that is revoked before the transaction starts, or while it waits, resolves nothing: the
// check runs inside the transaction that writes the choice and its seed.
export function runRuleResolution(
  context: APIContext,
  definitions: DefinitionsContext,
  caller: Identity,
  resolution: RuleResolution,
): Promise<RuleResolutionRun> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<RuleResolutionRun> => {
    if (!(await probeLiveIdentity(tx, context, caller.identityID))) {
      return { status: 'unauthorized' };
    }

    const resolved = await writeRuleResolutionInTransaction(
      tx,
      {
        log: context.log,
        clock: context.clock,
        definitions: context.definitions,
        inForceSeed: definitions.inForceSeed,
        onSeeded: definitions.onSeeded,
        wakeExport: definitions.wakeExport,
      },
      resolution,
    );

    return resolved.status === 'refused'
      ? { status: 'refused', code: resolved.code }
      : { status: 'resolved' };
  });
}
