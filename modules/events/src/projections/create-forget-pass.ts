import type { WriteTransaction } from '@heynixie/storage';
import { isStoreFailure } from '@heynixie/storage';
import type {
  BoundProjection,
  EventEnvelope,
  JsonObject,
  KeyRing,
  MarkedProjection,
} from '../types.ts';
import { forgetInProjection } from './forget-in-projections.ts';
import { rebuildProjection } from './rebuild-projection.ts';
import { writeAbsentProjectionsStale } from './write-absent-projections-stale.ts';

export interface ForgetPassDeps {
  readonly keyRing: KeyRing;
  readonly projections: readonly BoundProjection[];

  // Runs in a commit hook, so it only changes memory and never throws.
  readonly onMarked: (marked: MarkedProjection) => void;
}

export interface ForgetPass {
  readonly forget: (tx: WriteTransaction, envelope: EventEnvelope) => Promise<void>;

  // Gives the log's own record of the erasure to the projections that list it.
  readonly apply: (
    tx: WriteTransaction,
    envelope: EventEnvelope,
    payload: JsonObject,
  ) => Promise<void>;

  // Rebuilds each projection that threw, once every event is erased, and marks those that aren't
  // installed or that the rebuild couldn't make whole.
  readonly finish: (tx: WriteTransaction) => Promise<void>;
}

// One erasure's way through the table projections. A fault in one of a feature undoes its rows alone,
// and the others go on.
export function createForgetPass(deps: ForgetPassDeps): ForgetPass {
  const broken = new Set<BoundProjection>();
  const kinds = new Set<string>();

  const run = async (
    tx: WriteTransaction,
    envelope: EventEnvelope,
    work: (inner: WriteTransaction, projection: BoundProjection) => Promise<void>,
  ): Promise<void> => {
    kinds.add(envelope.kind);

    const listening = deps.projections.filter((projection) =>
      projection.kinds.includes(envelope.kind),
    );

    for (const projection of listening) {
      if (projection.mustForget) {
        await work(tx, projection);
      } else if (!broken.has(projection)) {
        const hasThrown = await probeThrows(tx, (inner) => work(inner, projection));

        if (hasThrown) {
          broken.add(projection);
        }
      }
    }
  };

  return {
    forget: (tx, envelope) =>
      run(tx, envelope, (inner, projection) =>
        projection.mustForget
          ? forgetInProjection(inner, projection, envelope)
          : projection.forget(inner, envelope),
      ),
    apply: (tx, envelope, payload) =>
      run(tx, envelope, (inner, projection) =>
        projection.apply(inner, { ...envelope, data: payload }),
      ),
    finish: async (tx) => {
      const marked: MarkedProjection[] = [];

      for (const projection of broken) {
        const rebuilt = await rebuildProjection(tx, deps.keyRing, projection, 'skipping');

        if (rebuilt.skipped !== null) {
          marked.push({
            name: `${projection.owner}.${projection.name}`,
            reason: rebuilt.skipped,
          });
        }
      }

      for (const absent of await writeAbsentProjectionsStale(tx, deps.projections, [...kinds])) {
        marked.push({
          name: `${absent.owner}.${absent.name}`,
          reason: 'it is not installed, so its rows are rebuilt at the start that brings it back',
        });
      }

      for (const mark of marked) {
        tx.queueCommitHook(() => {
          deps.onMarked(mark);
        });
      }
    },
  };
}

// Runs the work in a savepoint. A failure of the store still throws.
async function probeThrows(
  tx: WriteTransaction,
  work: (inner: WriteTransaction) => Promise<void>,
): Promise<boolean> {
  try {
    await tx.withSavepoint(work);

    return false;
  } catch (error) {
    if (isStoreFailure(error)) {
      throw error;
    }

    return true;
  }
}
