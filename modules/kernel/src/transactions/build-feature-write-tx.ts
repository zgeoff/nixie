import invariant from 'tiny-invariant';
import { isSubjectID } from '../authoring/field.ts';
import type { WriteTransaction } from '../core-tier/types.ts';
import type { FeatureTxScope } from '../kernel-parts.ts';
import type { AnyScope, WriteTx } from '../types.ts';
import { buildFeatureReadTx, collectCopied, refuseForeignSource } from './build-feature-read-tx.ts';
import { mintShortID } from './mint-short-id.ts';
import { refuseForeignAction } from './refuse-foreign-action.ts';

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
    append: async (appended) => {
      const { copies = [], ...event } = appended;

      refuseForeign(scope.feature, 'event kind', event.kind);
      refuseForeign(scope.feature, 'subject type', event.subject.type);

      const shortID = await mintShortID(tx, scope, event.subject);

      const references = [
        ...copies.map((subject) => ({
          role: 'copies',
          target: { type: subject.type, id: subject.id },
        })),
        ...(event.references ?? []),
      ];

      scope.writes?.push(event.subject, ...collectCopied(references));
      const eventID = scope.ids.uuid();

      scope.markAppended(eventID, event.kind);

      return scope.log.append(tx, {
        ...event,
        references,
        payload: event.payload ?? {},
        eventID,
        atMs: scope.nowMs,
        actorID: scope.actorID,
        shortID,
      });
    },
    newID: () => scope.ids.uuid(),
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
    rejectHeldApprovals: (cause, note) => {
      const subject = { type: cause.type, id: cause.id };

      refuseForeign(scope.feature, 'subject type', subject.type);

      return scope.rejectHeldApprovals(tx, subject, note);
    },
    stopCause: (cause) => {
      refuseForeign(scope.feature, 'subject type', cause.type);

      return scope.stopCause(tx, cause);
    },
    forget: async (subject) => {
      // The caller keeps its object, so what is checked is a copy, and the same copy is forgotten.
      const target = { type: subject.type, id: subject.id };

      if (target.type === 'kernel.action') {
        await refuseForeignAction(tx, scope, target.id);
      } else {
        refuseForeign(scope.feature, 'subject type', target.type);
      }

      return scope.forget(tx, target);
    },
    dropWords: (subject) => {
      refuseForeign(scope.feature, 'subject type', subject.type);

      return scope.dropWords(tx, subject);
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
  };
}

function refuseForeign(feature: string, what: string, name: string): void {
  if (!name.startsWith(`${feature}.`)) {
    throw new Error(`${feature} may not use the ${what} ${name}, which another owner holds`);
  }
}
