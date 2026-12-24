import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import { buildContactFields } from '../places/build-contact-fields.ts';
import { parseImpactPlaces } from '../places/parse-impact-places.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import { buildKernelReadTx } from '../transactions/build-kernel-write-tx.ts';
import { buildTxScope } from '../transactions/build-tx-scope.ts';
import type { AnsweredAction, Impact, JudgedImpact } from '../types.ts';
import { buildActionOrigin } from './build-action-origin.ts';
import { describeError } from './describe-error.ts';
import { PrivateReasonError } from './private-reason-error.ts';
import type { HiddenReason } from './private-reason-error.ts';
import type { ActDeps, ActionAsker, CardContacts } from './types.ts';

export interface ImpactRequest {
  readonly installed: InstalledOperation;
  readonly asker: ActionAsker;
  readonly value: unknown;
}

export type ReadImpact =
  | {
      readonly kind: 'read';
      readonly impact: JudgedImpact;
      readonly answers: AnsweredAction | null;

      // It names no destination and leaves its contacts out, so nothing says where a send would go.
      readonly namesNoPlace: boolean;

      // What the card says of where the requests go. A destination that only a contact gave is one
      // that no words of the feature name, so the card names it too.
      readonly cardContacts: CardContacts;
      readonly reads: readonly SubjectRef[];
    }
  | {
      readonly kind: 'failed';
      readonly reason: string;

      // The whole reason, when the reason leaves private words out.
      readonly hidden?: HiddenReason;

      // what the impact read, which the reason can quote
      readonly reads: readonly SubjectRef[];

      // It names a place that no request can go to, which no wait mends.
      readonly hasBadPlace?: true;
    };

// Works out what the action does from the store as it stands in this transaction, and at its time, so
// two reads in one transaction name the same places. The places come parsed.
export async function readImpact(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  request: ImpactRequest,
): Promise<ReadImpact> {
  const installed = request.installed;
  const nowMs = ktx.nowMs;
  const tx = ktx.tx;
  const reads: SubjectRef[] = [];
  let impact: Impact;
  let answers: AnsweredAction | null = null;

  try {
    if (installed.kernelImpact === null) {
      const ftx = buildFeatureReadTx(
        tx,
        buildTxScope(
          { env: deps.env, log: deps.context.log, ids: deps.context.ids },
          {
            feature: installed.feature,
            actorID: request.asker.actor.id,
            nowMs,
            reads,
            writes: null,
          },
        ),
      );

      impact = await installed.operation.impact(request.value, {
        ...ftx,
        action: buildActionOrigin(deps.context.operations, request.asker),
      });
    } else {
      const borrowed = await installed.kernelImpact(
        buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs }),
        request.value,
        reads,
      );

      impact = borrowed.impact;
      answers = borrowed.answers;
    }
  } catch (error) {
    const describeFailure = (words: string): string =>
      `the impact of ${installed.name} failed: ${words}`;

    return {
      kind: 'failed',
      reason: describeFailure(describeError(error)),
      ...(error instanceof PrivateReasonError
        ? { hidden: { ...error.hidden, text: describeFailure(error.hidden.text) } }
        : {}),
      reads,
    };
  }

  // An operation that borrows another action's impact sends nothing itself; that action keeps its
  // own send and is judged with the same destinations at its answer check. One that names contacts
  // alone names the places its feature looks at from then on.
  if (
    installed.kernelImpact === null &&
    impact.destinations.length > 0 &&
    installed.operation.send === undefined
  ) {
    return {
      kind: 'failed',
      reason: `${installed.name} reaches a destination but declares no send`,
      reads,
    };
  }

  const places = parseImpactPlaces(impact);

  if (places.kind === 'invalid') {
    return {
      kind: 'failed',
      reason: `the impact of ${installed.name} failed: ${places.reason}`,
      reads,
      hasBadPlace: true,
    };
  }

  return {
    kind: 'read',
    impact: { ...impact, destinations: places.destinations, contacts: places.contacts },
    answers,
    namesNoPlace: impact.destinations.length === 0 && impact.contacts === undefined,
    cardContacts: {
      fields: buildContactFields({
        destinations: impact.destinations,
        contacts: places.contacts,
      }),
      contacts: places.contacts,
      reads: places.contacts.length === 0 ? [] : reads,
    },
    reads,
  };
}
