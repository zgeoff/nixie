import type { SubjectRef } from '../core-tier/types.ts';
import { buildFeatureReadTx } from '../host/build-feature-read-tx.ts';
import { buildTxScope } from '../host/build-tx-scope.ts';
import type { KernelReadTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { parseActInput } from './parse-act-input.ts';
import { readActionView } from './read-action-view.ts';
import type { ActDeps } from './types.ts';

// The things a held action would use, from its impact as the store stands. An action whose input is
// gone, or whose impact can't be told any more, names none.
export async function readUses(
  deps: ActDeps,
  ktx: KernelReadTx,
  actionID: ActionID,
): Promise<readonly SubjectRef[]> {
  const view = await readActionView(deps, ktx, actionID);

  const installed = view === null ? undefined : deps.context.operations.get(view.operation);

  if (view?.input.kind !== 'present' || installed === undefined) {
    return [];
  }

  const parsed = parseActInput(installed.operation, view.input.value);

  if (parsed.kind === 'invalid') {
    return [];
  }

  const ftx = buildFeatureReadTx(
    ktx.tx,
    buildTxScope(
      { env: deps.env, log: deps.context.log, ids: deps.context.ids },
      {
        feature: installed.feature,
        actorID: 'kernel',
        nowMs: ktx.nowMs,
        reads: null,
        writes: null,
      },
    ),
  );

  try {
    const impact = await installed.operation.impact(parsed.value, ftx);

    return impact.uses ?? [];
  } catch {
    return [];
  }
}
