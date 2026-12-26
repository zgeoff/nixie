import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import { buildTxScope } from '../transactions/build-tx-scope.ts';
import { buildActionOrigin } from './build-action-origin.ts';
import { describeError } from './describe-error.ts';
import type { ActDeps, ActionAsker } from './types.ts';

export type Prepared =
  | { readonly kind: 'prepared'; readonly value: unknown; readonly reads: readonly SubjectRef[] }
  | { readonly kind: 'failed'; readonly reason: string; readonly reads: readonly SubjectRef[] }

  // hasBegun is true once prepare was called, or once an approval claimed its question, since
  // either may mean work outside the store ran and nixie will not run it again.
  | { readonly kind: 'stopped'; readonly hasBegun: boolean };

export interface PrepareRequest {
  readonly installed: InstalledOperation;
  readonly asker: ActionAsker;
  readonly value: unknown;
  readonly signal: AbortSignal;

  // An approval that claimed its question before prepare; a stop before prepare then still answers
  // begun, because the claim closed the question.
  readonly isClaimed: boolean;
}

// Runs prepare outside every transaction: it may read the store and wait on the network, never
// write. A stop answers at once, and a stop that came first calls no prepare. The stop check and the
// prepare's tracking run with no await between, so a stop's wait sees every prepare that starts.
export async function runPrepare(deps: ActDeps, request: PrepareRequest): Promise<Prepared> {
  const installed = request.installed;
  const reads: SubjectRef[] = [];

  if (installed.operation.prepare === undefined) {
    return { kind: 'prepared', value: undefined, reads };
  }

  if (request.signal.aborted) {
    return { kind: 'stopped', hasBegun: request.isClaimed };
  }

  let ended = false;
  const stopped = Promise.withResolvers<Prepared>();

  const onStop = () => {
    stopped.resolve({ kind: 'stopped', hasBegun: true });
  };

  request.signal.addEventListener('abort', onStop, { once: true });

  const running = (async (): Promise<Prepared> => {
    try {
      const value: unknown = await installed.operation.prepare?.(request.value, {
        action: buildActionOrigin(deps.context.operations, request.asker),
        signal: request.signal,
        read: (work) => {
          if (ended) {
            return Promise.reject(
              new Error(`a read ran after the prepare of ${installed.name} ended`),
            );
          }

          return deps.context.read((ktx) =>
            work(
              buildFeatureReadTx(
                ktx.tx,
                buildTxScope(
                  { env: deps.env, log: deps.context.log, ids: deps.context.ids },
                  {
                    feature: installed.feature,
                    actorID: request.asker.actor.id,
                    nowMs: ktx.nowMs,
                    reads,
                    writes: null,
                  },
                ),
              ),
            ),
          );
        },
      });

      return { kind: 'prepared', value, reads };
    } catch (error) {
      return { kind: 'failed', reason: `prepare failed: ${describeError(error)}`, reads };
    }
  })();

  deps.context.prepares.track(installed.name, running);

  try {
    return await Promise.race([running, stopped.promise]);
  } finally {
    ended = true;

    request.signal.removeEventListener('abort', onStop);
  }
}
