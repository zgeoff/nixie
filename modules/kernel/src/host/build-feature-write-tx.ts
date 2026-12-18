import invariant from 'tiny-invariant';
import { buildTextDigest } from '../act/build-text-digest.ts';
import { isSubjectID } from '../authoring/meaning.ts';
import type { WriteTransaction } from '../core-tier/types.ts';
import type { FeatureTxScope } from '../kernel-parts.ts';
import type { AnyScope, WriteTx } from '../types.ts';
import { buildFeatureReadTx, collectCopied, refuseForeignSource } from './build-feature-read-tx.ts';
import { mintShortID } from './mint-short-id.ts';

export function buildFeatureWriteTx(
  tx: WriteTransaction,
  scope: FeatureTxScope,
): WriteTx<AnyScope> {
  const readTx = buildFeatureReadTx(tx, scope);

  return {
    ...readTx,
    derived: {
      ...readTx.derived,
      put: async (draft) => {
        await refuseForeignSource(tx, scope, draft.eventID);

        return scope.log.derived.put(tx, draft);
      },
    },
    append: async (event) => {
      refuseForeign(scope.feature, 'event kind', event.kind);
      refuseForeign(scope.feature, 'subject type', event.subject.type);

      const shortID = await mintShortID(tx, scope, event.subject);

      scope.writes?.push(event.subject, ...collectCopied(event.references ?? []));

      return scope.log.append(tx, {
        ...event,
        payload: event.payload ?? {},
        eventID: scope.ids.uuid(),
        atMs: scope.nowMs,
        actorID: scope.actorID,
        shortID,
      });
    },
    newID: () => scope.ids.uuid(),
    fingerprint: (value) => buildTextDigest(scope.fingerprint, scope.feature, value),
    newSubject: (type) => {
      refuseForeign(scope.feature, 'subject type', type);

      const id = scope.ids.uuid();

      invariant(isSubjectID(id, type), 'the ID source returned an empty ID');

      return { type, id };
    },
    afterCommit: (hook) => {
      tx.queueCommitHook(hook);
    },
    wired: scope.wire(tx),
    stopCause: (cause) => {
      refuseForeign(scope.feature, 'subject type', cause.type);

      return scope.stopCause(tx, cause);
    },
    withdrawQuestions: (subject) => {
      refuseForeign(scope.feature, 'subject type', subject.type);

      return scope.withdrawQuestions(tx, subject);
    },
    hold: async (subject, reason) => {
      refuseForeign(scope.feature, 'subject type', subject.type);

      await scope.writeHold(tx, { kind: 'held', subject, reason: `${scope.feature}.${reason}` });
    },
    release: async (subject, reason) => {
      refuseForeign(scope.feature, 'subject type', subject.type);

      await scope.writeHold(tx, {
        kind: 'released',
        subject,
        reason: `${scope.feature}.${reason}`,
      });
    },
    forget: (subject) => {
      refuseForeign(scope.feature, 'subject type', subject.type);

      return scope.forget(tx, subject);
    },
  };
}

function refuseForeign(feature: string, what: string, name: string): void {
  if (!name.startsWith(`${feature}.`)) {
    throw new Error(`${feature} may not use the ${what} ${name}, which another owner holds`);
  }
}
